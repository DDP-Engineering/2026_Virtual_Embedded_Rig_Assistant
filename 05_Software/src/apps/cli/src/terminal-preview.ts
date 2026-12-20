import { devNull } from "node:os";
import { stripVTControlCharacters } from "node:util";
import {
  Container,
  Editor,
  isKeyRelease,
  isKeyRepeat,
  matchesKey,
  ProcessTerminal,
  replaceControlCharacters,
  type Terminal,
  Text,
  TuiMainScreen,
  truncateToWidth,
} from "@earendil-works/pi-tui";
import { type TerminalStatus, terminalPromptMax, terminalStatusSchema } from "@vera/shared";
import type { CliSession } from "./session-host.js";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { commandCompletion, commandLabel, type TerminalMenu, terminalControl } from "./terminal-controls.js";
import { type PreviewLanguage, previewCopy, type TurnFailure, turnFailureText } from "./terminal-copy.js";
import { decisionId, decisionText, submitDecision, type TerminalDecision } from "./terminal-decisions.js";
import { highlights, releases } from "./terminal-experience.js";
import { TerminalHistory } from "./terminal-history.js";
import type { TerminalPanel } from "./terminal-settings.js";
import { statusLine } from "./terminal-status.js";
import { cliVersion } from "./version.js";

const plain = (value: string) => value;

/** "Message too long" with the limit written for the chat's language. */
function promptTooLongText(language: PreviewLanguage) {
  return previewCopy[language].promptTooLong.replace("{{limit}}", terminalPromptMax.toLocaleString(language));
}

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
  const history = new TerminalHistory();
  const header = new Container();
  const controls = new Container();
  const details = copyControl.experience;
  const color = process.stdout.hasColors?.() && process.env.NO_COLOR === undefined;
  const highlight = (value: string) => (color ? `\x1b[33m${value}\x1b[39m` : value);
  const title = accent(`VERA ${cliVersion}  ·  ${session ? copy.liveTitle : copy.title}`);
  header.addChild(new Text(title + (session?.control ? "  ·  /changelog  /hotkeys" : ""), 0, 0));
  const welcome = new Text("", 0, 0);
  const update = new Text("", 0, 0);
  if (session?.control) {
    header.addChild({
      invalidate: () => welcome.invalidate(),
      render: (width) => (history.children.length ? [] : welcome.render(width)),
    });
    header.addChild(update);
  }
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
  header.addChild(heading);
  const hint = new Text("", 0, 0);
  if (session?.control) header.addChild(hint);
  const status = new Text("", 0, 0);
  const panel = new Text("", 0, 0);
  const inputBox = new Container();
  if (session) {
    controls.addChild(status);
    controls.addChild({
      invalidate: () => panel.invalidate(),
      render(width) {
        if (menu && "input" in menu && !reviewing)
          panel.setText(displayText(menu.render(width, Math.max(3, screen.terminal.rows - 10))));
        const lines = panel.render(width);
        if (!menu || reviewing) return lines;
        const title = "── " + activeCommand + " ";
        return [
          accent(truncateToWidth(title + "─".repeat(Math.max(0, width - title.length)), width)),
          ...lines,
        ];
      },
    });
  }
  inputBox.addChild(editor);
  controls.addChild(inputBox);
  let footer: TerminalStatus | undefined;
  let revision = 0;
  if (session?.control)
    controls.addChild({
      invalidate() {},
      render(width) {
        return [accent(footer ? statusLine(footer, copyControl.status, width) : "—")];
      },
    });
  controls.addChild(new Text(session ? `${copy.liveKeys}  ·  /help` : copy.keys, 0, 0));
  screen.addChild({
    invalidate() {
      header.invalidate();
      controls.invalidate();
      history.invalidate();
    },
    render(width) {
      const bottom = controls.render(width);
      const available = Math.max(0, screen.terminal.rows - bottom.length);
      const intro = header.render(width).slice(0, Math.max(0, available - 2));
      const cue = highlight("↓ Ctrl+End  ·  " + details.jump);
      return [...intro, ...history.viewport(width, available - intro.length, cue), ...bottom];
    },
  });
  screen.setFocus(editor);

  let stop = () => {};
  let ticker: NodeJS.Timeout | undefined;
  function endReplay() {
    clearInterval(ticker);
    ticker = undefined;
    editor.disableSubmit = false;
  }
  let closed = false;
  if (session?.control) {
    const call = session.control.bind(session);
    void releases(call, copyControl)
      .then((changes) => {
        if (closed) return;
        welcome.setText(highlights(changes).join("\n"));
        screen.requestRender();
      })
      .catch(() => {});
    void call({ op: "update" })
      .then((version) => {
        if (closed || typeof version !== "string" || !version) return;
        update.setText(highlight("  ↑ " + details.update + "  ·  " + displayText(version)));
        screen.requestRender();
      })
      .catch(() => {});
  }
  let activity: NodeJS.Timeout | undefined;
  function endActivity() {
    clearInterval(activity);
    activity = undefined;
    status.setText("");
  }
  function working() {
    endActivity();
    const started = Date.now();
    const paint = () => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      status.setText(accent("● " + copy.working + "  " + seconds + " s"));
      screen.requestRender();
    };
    paint();
    activity = setInterval(paint, 1000);
  }
  let statusLoading = false;
  /**
   * One status request at a time: a burst of events (a step with many parallel tool calls) marks the
   * status stale and asks once more when the request in flight returns, instead of once per event.
   */
  function refreshStatus() {
    if (!session?.control || closed) return;
    const request = ++revision;
    if (statusLoading) return;
    statusLoading = true;
    let reply: Promise<unknown>;
    try {
      reply = session.control({ op: "status" });
    } catch (error) {
      reply = Promise.reject(error);
    }
    void reply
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
      })
      .finally(() => {
        statusLoading = false;
        if (request !== revision) refreshStatus();
      });
  }
  refreshStatus();
  let reply: Text | undefined;
  let messageId: string | undefined;
  let text = "";
  /** The current turn's last error event, for the status line when it ends. */
  let failure: TurnFailure | undefined;
  const pending = new Map<string, TerminalDecision>();
  const calls = new Map<string, { name: string; view: Text }>();
  let reviewing: TerminalDecision | undefined;
  let menu: TerminalMenu | TerminalPanel | undefined;
  let activeCommand = "";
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
  function show(value: string, label?: string) {
    const text = displayText(value);
    const prefix = !label
      ? ""
      : text.includes("\n")
        ? accent("── " + label + " ──") + "\n"
        : accent("◆ " + label + "  →  ");
    history.addChild(new Text(prefix + text, 0, 0));
    screen.requestRender();
  }
  async function command(label: string, action: () => Promise<string | TerminalMenu | TerminalPanel>) {
    if (applying) return;
    const revision = focusRevision;
    applying = true;
    editor.disableSubmit = true;
    try {
      const result = await action();
      if (closed) return;
      if (typeof result === "string") {
        if (result) show(result, label);
      } else if (revision === focusRevision && !reviewing) {
        activeCommand = label;
        menu = result;
        paintPanel();
      }
    } catch {
      if (!closed) show(copyControl.failed, label);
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
  /** The status line asks for a model because a prompt was kept back. */
  let awaitingModel = false;
  function introduction() {
    const ready = Boolean(model || footer?.model);
    hint.setText(ready ? "" : copyControl.navigation.start);
    if (ready && awaitingModel) status.setText("");
    awaitingModel = !ready && awaitingModel;
  }
  introduction();
  function restoreHistory() {
    history.clear();
    for (const entry of session?.history ?? []) {
      const label = entry.role === "user" ? "\n" + copy.you : "VERA";
      history.addChild(new Text(accent(label + " › ") + displayText(entry.text), 0, 0));
    }
  }
  restoreHistory();
  const offBinding = session?.onBinding?.(() => {
    model = session.model;
    heading.setText(session.id);
    restoreHistory();
    endActivity();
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
        history.addChild(new Text(accent(`\n${copy.you} › `) + displayText(event.text), 0, 0));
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
        reply.setText(accent("VERA › ") + displayText(text));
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
        endActivity();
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
        failure = undefined;
        working();
        break;
      case "error":
        // Kept for the status line when the turn ends: the reason, not just "Turn failed".
        failure = event;
        return;
      default:
        return;
    }
    screen.requestRender();
  });
  async function send(input: string) {
    if (!session) return;
    editor.disableSubmit = true;
    awaitingModel = false;
    try {
      working();
      await session.send(input);
      const result = await session.waitIdle();
      if (!closed) {
        endActivity();
        clearDecisions();
        const reason = result?.stopReason;
        status.setText(
          reason === "end"
            ? ""
            : reason === "aborted"
              ? copy.cancelled
              : reason === "limit"
                ? copy.limit
                : displayText(turnFailureText(language, failure)),
        );
      }
    } catch (error) {
      endActivity();
      const failure: TurnFailure | undefined = error && typeof error === "object" ? error : undefined;
      if (!closed)
        status.setText(
          failure?.messageKey === "terminal.promptTooLong"
            ? promptTooLongText(language)
            : displayText(turnFailureText(language, failure)),
        );
    } finally {
      if (!closed) {
        editor.disableSubmit = false;
        screen.requestRender();
      }
    }
  }
  editor.onSubmit = (input) => {
    if (!input.trim()) return;
    history.follow();
    if (session) {
      if (input.startsWith("/") && !input.includes("\n")) {
        if (input.trim() === "/exit" || (session.control && input.trim() === "/quit")) stop();
        else
          void command(commandLabel(input), async () => {
            const result = await terminalControl(input, session, model, copyControl, paintPanel);
            if (input.trim() === "/reload") refreshStatus();
            return result;
          });
      } else if (session.control && !model && !footer?.model) {
        // Nothing can answer yet: keep the prompt in the composer to send once a model is selected.
        editor.setText(input);
        introduction();
        status.setText(copyControl.navigation.start);
        awaitingModel = true;
        screen.requestRender();
      } else if (session.control && input.length > terminalPromptMax) {
        editor.setText(input);
        status.setText(promptTooLongText(language));
        screen.requestRender();
      } else void send(input);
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
    if (!menu && history.navigate(data)) {
      screen.requestRender();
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
      // Holding Enter to open a picker must not confirm the next page.
      if (isKeyRepeat(data) && (matchesKey(data, "enter") || matchesKey(data, "space")))
        return { consume: true };
      if ("input" in menu) {
        const selected = menu;
        const result = selected.input(data);
        if (result === "close") menu = undefined;
        else if (result)
          void result
            .catch(() => {
              if (!closed) show(copyControl.failed, activeCommand);
            })
            .finally(() => {
              if (!closed && menu === selected) {
                if (selected.closed) {
                  if (selected.result) show(selected.result, activeCommand);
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
        if (value !== undefined) void command(activeCommand, () => selected.choose(value));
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
    endActivity();
    off?.();
    offBinding?.();
    signal.removeEventListener("abort", stop);
    endReplay();
    screen.stop();
  }
}
