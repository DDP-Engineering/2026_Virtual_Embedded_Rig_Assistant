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

/** Own the terminal for one offline sample session; the host supplies signals and locale. */
export async function runPreview(language: PreviewLanguage, signal: AbortSignal, terminal?: Terminal) {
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
  screen.addChild(new Text(accent(`VERA  ·  ${copy.title}`), 0, 0));
  screen.addChild(new Text(copy.intro, 0, 0));
  screen.addChild(history);
  screen.addChild(editor);
  screen.addChild(new Text(copy.keys, 0, 0));
  screen.setFocus(editor);

  let stop = () => {};
  let ticker: NodeJS.Timeout | undefined;
  function endReplay() {
    clearInterval(ticker);
    ticker = undefined;
    editor.disableSubmit = false;
  }
  editor.onSubmit = (input) => {
    if (!input) return;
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
    signal.removeEventListener("abort", stop);
    endReplay();
    screen.stop();
  }
}
