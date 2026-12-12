import { devNull } from "node:os";
import { stripVTControlCharacters } from "node:util";
import {
  Container,
  Editor,
  isKeyRelease,
  matchesKey,
  ProcessTerminal,
  replaceControlCharacters,
  type Terminal,
  Text,
  TuiMainScreen,
} from "@earendil-works/pi-tui";
import { type TerminalStatus, terminalStatusSchema } from "@vera/shared";
import type { CliSession } from "./session-host.js";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { commandCompletion, type TerminalMenu, terminalControl } from "./terminal-controls.js";
import { type PreviewLanguage, previewCopy } from "./terminal-copy.js";
import { decisionId, decisionText, submitDecision, type TerminalDecision } from "./terminal-decisions.js";
import type { TerminalPanel } from "./terminal-settings.js";
import { statusLine } from "./terminal-status.js";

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
  const makeEditor = () =>
    new Editor(screen, {
      borderColor: accent,
      selectList: {
        selectedPrefix: plain,
        selectedText: plain,
        description: plain,
        scrollInfo: plain,
        noMatch: plain,
      },
    });
  const editor = makeEditor();
  const response = makeEditor();
  const copyControl = terminalControlCopy[language];
  const history = new Container();
  screen.addChild(new Text(accent(`VERA  ·  ${session ? copy.liveTitle : copy.title}`), 0, 0));
  let model = session?.model ?? "";
  const heading = new Text(
    session
      ? session.control
        ? session.id
        : `${session.id}  ${displayText(model)}`
      : `${copy.intro}\n${copy.live}: vera-cli chat --help`,
    0,
    0,
  );
  screen.addChild(heading);
  const hint = new Text("", 0, 0);
  if (session?.control) screen.addChild(hint);
  screen.addChild(history);
  const status = new Text("", 0, 0);
  const panel = new Text("", 0, 0);
  const inputBox = new Container();
  if (session) {
    screen.addChild(status);
    screen.addChild({
      invalidate: () => panel.invalidate(),
      render(width) {
        if (menu && "input" in menu && !reviewing) panel.setText(displayText(menu.render(width)));
        return panel.render(width);
      },
    });
  }
  inputBox.addChild(editor);
  screen.addChild(inputBox);
  let footer: TerminalStatus | undefined;
  let revision = 0;
  if (session?.control)
    screen.addChild({
      invalidate() {},
      render(width) {
        return [accent(footer ? statusLine(footer, copyControl.status, width) : "—")];
      },
    });
  screen.addChild(new Text(session ? `${copy.liveKeys}  ·  /help` : copy.keys, 0, 0));
  screen.setFocus(editor);

  let stop = () => {};
  let ticker: NodeJS.Timeout | undefined;
  function endReplay() {
    clearInterval(ticker);
    ticker = undefined;
    editor.disableSubmit = false;
  }
  let closed = false;
  function refreshStatus() {
    if (!session?.control || closed) return;
    const request = ++revision;
    void session
      .control({ op: "status" })
      .then((value) => {
        if (closed || request !== revision) return;
        footer = terminalStatusSchema.parse(value);
        introduction();
        screen.requestRender();
      })
      .catch(() => {
        if (!closed && request === revision) {
          footer = undefined;
          screen.requestRender();
        }
      });
  }
  refreshStatus();
  let reply: Text | undefined;
  let messageId: string | undefined;
  let text = "";
  const pending = new Map<string, TerminalDecision>();
  const calls = new Map<string, { name: string; view: Text }>();
  let reviewing: TerminalDecision | undefined;
  let menu: TerminalMenu | TerminalPanel | undefined;
  let applying = false;
  if (session)
    editor.setAutocompleteProvider(
      commandCompletion(session, () => !editor.disableSubmit && !menu && !reviewing),
    );
  let focusRevision = 0;
  function paintPanel() {
    if (reviewing) panel.setText(displayText(decisionText(reviewing, copyControl)));
    else if (menu && "input" in menu) panel.invalidate();
    else if (menu) {
      const first = Math.max(0, menu.index - 3);
      const selected = menu.index;
      panel.setText(
        displayText(
          [
            `${menu.title}   ↑/↓ · Enter · Esc`,
            ...menu.labels.slice(first, first + 7).map((s, i) => (first + i === selected ? "› " : "  ") + s),
          ].join("\n"),
        ),
      );
    } else panel.setText(pending.size ? copyControl.decision : "");
    screen.requestRender();
  }
  function focusDecision(next?: TerminalDecision) {
    focusRevision++;
    reviewing = next;
    menu = undefined;
    inputBox.clear();
    response.setText("");
    inputBox.addChild(next ? response : editor);
    screen.setFocus(next ? response : editor);
    paintPanel();
  }
  function settled(id: string) {
    pending.delete(id);
    if (reviewing && decisionId(reviewing) === id) focusDecision();
    else paintPanel();
  }
  function clearDecisions() {
    pending.clear();
    // Desktop can finish a turn while a local panel owns hidden credential input.
    if (reviewing) focusDecision();
    else paintPanel();
  }
  function show(value: string) {
    history.addChild(new Text(displayText(value), 0, 0));
    screen.requestRender();
  }
  async function command(action: () => Promise<string | TerminalMenu | TerminalPanel>) {
    if (applying) return;
    const revision = focusRevision;
    applying = true;
    editor.disableSubmit = true;
    try {
      const result = await action();
      if (closed) return;
      if (typeof result === "string") {
        if (result) show(result);
      } else if (revision === focusRevision && !reviewing) {
        menu = result;
        paintPanel();
      }
    } catch {
      if (!closed) show(copyControl.failed);
    } finally {
      applying = false;
      if (!closed) {
        editor.disableSubmit = false;
        screen.requestRender();
      }
    }
  }
  response.onSubmit = (input) => {
    const target = reviewing;
    if (!target || !session || !input.trim() || response.disableSubmit) return;
    response.disableSubmit = true;
    void submitDecision(target, input.trim(), session)
      .then(() => {
        if (!closed && reviewing === target) settled(decisionId(target));
      })
      .catch(() => {
        if (!closed && reviewing === target) {
          show(copyControl.invalid);
          paintPanel();
        }
      })
      .finally(() => {
        response.disableSubmit = false;
      });
  };
  function introduction() {
    hint.setText(model || footer?.model ? "" : copyControl.navigation.start);
  }
  introduction();
  const offBinding = session?.onBinding?.(() => {
    model = session.model;
    heading.setText(session.id);
    history.clear();
    status.setText("");
    pending.clear();
    calls.clear();
    reply = undefined;
    messageId = undefined;
    text = "";
    footer = undefined;
    focusDecision();
    introduction();
    refreshStatus();
  });
  const off = session?.subscribe((_seq, event) => {
    if (
      [
        "session.updated",
        "turn.started",
        "turn.done",
        "tool.started",
        "usage.updated",
        "session.interrupted",
      ].includes(event.type)
    ) {
      if (
        event.type === "turn.started" ||
        (event.type === "session.updated" && event.modelRef !== undefined) ||
        (event.type === "usage.updated" && event.compactionStatus === "running")
      )
        footer = undefined;
      refreshStatus();
    }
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
        pending.set(decisionId(event), event);
        paintPanel();
        break;
      case "approval.decided":
        settled(event.approvalId);
        break;
      case "question.settled":
        settled(event.questionId);
        break;
      case "turn.done":
      case "session.interrupted":
        clearDecisions();
        calls.clear();
        break;
      case "session.updated":
        if (event.modelRef) {
          model = event.modelRef;
          introduction();
          if (!session.control) heading.setText(`${session.id}  ${displayText(model)}`);
        }
        break;
      case "tool.started": {
        const name = displayText(event.name);
        const view = new Text(`› ${name}…`, 0, 0);
        calls.set(event.callId, { name, view });
        history.addChild(view);
        break;
      }
      case "tool.done": {
        const previous = calls.get(event.callId);
        const summary = displayText(event.summary).split("\n")[0]?.slice(0, 240) ?? "";
        const line =
          (event.ok ? copyControl.completed : copyControl.toolFailed) +
          "  " +
          (previous?.name ?? "") +
          "  " +
          summary;
        if (previous) previous.view.setText(line);
        else show(line);
        calls.delete(event.callId);
        break;
      }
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
        clearDecisions();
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
      if (input.startsWith("/") && !input.includes("\n")) {
        if (input === "/exit") stop();
        else void command(() => terminalControl(input, session, model, copyControl, paintPanel));
      } else if (session.control && !model && !footer?.model) introduction();
      else void send(input);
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
    // Raw listeners run before pi-tui filters key releases for the focused editor.
    if (isKeyRelease(data)) return { consume: true };
    if (!menu && data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~")) {
      return { data: `\x1b[200~${displayText(data.slice(6, -6))}\x1b[201~` };
    }
    if (matchesKey(data, "ctrl+c")) {
      stop();
      return { consume: true };
    }
    if (session && !menu && matchesKey(data, "f2") && pending.size) {
      focusDecision(pending.values().next().value);
      return { consume: true };
    }
    if (reviewing && matchesKey(data, "escape")) {
      focusDecision();
      return { consume: true };
    }
    if (menu) {
      if ("input" in menu) {
        const selected = menu;
        const result = selected.input(data);
        if (result === "close") menu = undefined;
        else if (result)
          void result
            .catch(() => {
              if (!closed) show(copyControl.failed);
            })
            .finally(() => {
              if (!closed && menu === selected) {
                if (selected.closed) {
                  if (selected.result) show(selected.result);
                  menu = undefined;
                  refreshStatus();
                }
                paintPanel();
              }
            });
        paintPanel();
      } else if (matchesKey(data, "escape")) {
        menu = undefined;
        paintPanel();
      } else if (matchesKey(data, "up") || matchesKey(data, "down")) {
        const n = menu.values.length;
        menu.index = (menu.index + (matchesKey(data, "down") ? 1 : -1) + n) % n;
        paintPanel();
      } else if (matchesKey(data, "enter")) {
        const selected = menu;
        menu = undefined;
        paintPanel();
        const value = selected.values[selected.index];
        if (value !== undefined) void command(() => selected.choose(value));
      }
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
    offBinding?.();
    signal.removeEventListener("abort", stop);
    endReplay();
    screen.stop();
  }
}
