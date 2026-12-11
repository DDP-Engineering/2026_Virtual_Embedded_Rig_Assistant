import { devNull } from "node:os";
import { stripVTControlCharacters } from "node:util";
import {
  Container,
  Editor,
  matchesKey,
  ProcessTerminal,
  replaceControlCharacters,
  type Terminal,
  Text,
  TuiMainScreen,
} from "@earendil-works/pi-tui";
import type { CliSession } from "./session-host.js";
import { type PreviewLanguage, previewCopy } from "./terminal-copy.js";

const plain = (value: string) => value;

function displayText(value: string): string {
  return stripVTControlCharacters(value)
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .replaceAll("\t", "    ")
    .split("\n")
    .map(replaceControlCharacters)
    .join("\n");
}

class PreviewScreen extends TuiMainScreen {
  // Pi schedules frames on its own timers. Return render errors to the command's cleanup path.
  onRenderError?: (error: unknown) => void;

  protected override doRender() {
    try {
      super.doRender();
    } catch (error) {
      if (!this.onRenderError) throw error;
      this.onRenderError(error);
    }
  }
}

/** Own the terminal for a sample or workbench-backed session. */
export async function runPreview(
  language: PreviewLanguage,
  signal: AbortSignal,
  terminal?: Terminal,
  session?: CliSession,
) {
  if (signal.aborted) return;
  // Pi's developer traces include the draft. VERA's offline preview keeps it in memory.
  delete process.env.PI_TUI_WRITE_LOG;
  delete process.env.PI_TUI_DEBUG;
  delete process.env.PI_TUI_DEBUG_REDRAW;
  const screen = new PreviewScreen(terminal ?? new ProcessTerminal(), true, devNull);
  const copy = previewCopy[language];
  const accent = (text: string) =>
    process.stdout.hasColors?.() && process.env.NO_COLOR === undefined ? `\x1b[36m${text}\x1b[39m` : text;
  const editor = new Editor(screen, {
    borderColor: accent,
    selectList: {
      selectedPrefix: plain,
      selectedText: plain,
      description: plain,
      scrollInfo: plain,
      noMatch: plain,
    },
  });
  const history = new Container();
  screen.addChild(new Text(accent(`VERA  ·  ${session ? copy.liveTitle : copy.title}`), 0, 0));
  screen.addChild(
    new Text(
      session
        ? `${session.id}  ${displayText(session.model)}`
        : `${copy.intro}\n${copy.live}: vera-cli chat --help`,
      0,
      0,
    ),
  );
  screen.addChild(history);
  const status = new Text("", 0, 0);
  if (session) screen.addChild(status);
  screen.addChild(editor);
  screen.addChild(new Text(session ? copy.liveKeys : copy.keys, 0, 0));
  screen.setFocus(editor);

  let stop = () => {};
  let ticker: NodeJS.Timeout | undefined;
  function endReplay() {
    clearInterval(ticker);
    ticker = undefined;
    editor.disableSubmit = false;
  }
  let closed = false;
  let reply: Text | undefined;
  let messageId: string | undefined;
  let text = "";
  const off = session?.subscribe((_seq, event) => {
    switch (event.type) {
      case "message.user":
        history.addChild(new Text(`\n${copy.you} › ${displayText(event.text)}`, 0, 0));
        break;
      case "message.delta":
      case "message.done":
        if (!reply || event.messageId !== messageId) {
          messageId = event.messageId;
          text = "";
          reply = new Text("", 0, 0);
          history.addChild(reply);
        }
        text = event.type === "message.done" ? event.text : text + event.text;
        reply.setText(`VERA › ${displayText(text)}`);
        break;
      case "approval.requested":
      case "question.requested":
        status.setText(copy.waiting);
        break;
      case "approval.decided":
      case "question.settled":
      case "turn.started":
        status.setText(copy.working);
        break;
      default:
        return;
    }
    screen.requestRender();
  });
  async function send(input: string) {
    if (!session) return;
    editor.disableSubmit = true;
    try {
      session.send(input);
      const result = await session.waitIdle();
      if (!closed) {
        const reason = result?.stopReason;
        status.setText(
          reason === "end"
            ? ""
            : reason === "aborted"
              ? copy.cancelled
              : reason === "limit"
                ? copy.limit
                : copy.turnFailed,
        );
      }
    } catch {
      if (!closed) status.setText(copy.turnFailed);
    } finally {
      if (!closed) {
        editor.disableSubmit = false;
        screen.requestRender();
      }
    }
  }
  editor.onSubmit = (input) => {
    if (!input.trim()) return;
    if (session) {
      void send(input);
      return;
    }
    history.addChild(new Text(`\n${copy.you} › ${displayText(input)}`, 0, 0));
    const reply = new Text(`${copy.sample} ›`, 0, 0);
    history.addChild(reply);
    let offset = 0;
    editor.disableSubmit = true;
    ticker = setInterval(() => {
      offset += 3;
      reply.setText(`${copy.sample} › ${copy.reply.slice(0, offset)}`);
      if (offset >= copy.reply.length) endReplay();
      screen.requestRender();
    }, 40);
    screen.requestRender();
  };
  screen.addInputListener((data) => {
    if (data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~")) {
      return { data: `\x1b[200~${displayText(data.slice(6, -6))}\x1b[201~` };
    }
    if (matchesKey(data, "ctrl+c")) {
      stop();
      return { consume: true };
    }
    if (session && editor.disableSubmit && matchesKey(data, "escape")) {
      session.stop();
      return { consume: true };
    }
    if (ticker && matchesKey(data, "escape")) {
      endReplay();
      history.addChild(new Text(copy.stopped, 0, 0));
      screen.requestRender();
      return { consume: true };
    }
    return undefined;
  });
  try {
    await new Promise<void>((resolve, reject) => {
      stop = resolve;
      screen.onRenderError = reject;
      signal.addEventListener("abort", stop, { once: true });
      screen.start();
    });
  } finally {
    closed = true;
    off?.();
    signal.removeEventListener("abort", stop);
    endReplay();
    screen.stop();
  }
}
