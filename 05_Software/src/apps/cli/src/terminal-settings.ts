import { matchesKey } from "@earendil-works/pi-tui";
import {
  advancedSettings,
  dictationLanguageSchema,
  dictationRecordingModeSchema,
  isTerminalProfileKey,
  permissionModeSchema,
  settingsSchema,
  type TerminalCall,
  type TerminalRow,
  type TerminalScope,
  terminalBypassSchema,
  terminalChoicesSchema,
  terminalRowsSchema,
  terminalScopeSchema,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import { changelog, releases, shortcuts } from "./terminal-experience.js";
import { editLine } from "./terminal-navigation.js";
import { preferenceCopy } from "./terminal-preferences-copy.js";
import { openProviders } from "./terminal-providers.js";
import { statusEditor } from "./terminal-status.js";

export interface TerminalPanel {
  render(width?: number, height?: number): string;
  readonly closed?: boolean;
  readonly result?: string | undefined;
  input(data: string): void | "close" | Promise<void>;
}

type Call = (request: TerminalCall) => Promise<unknown>;
type Value = TerminalRow["value"];
type Editor =
  | { kind: "shell"; value: string }
  | { kind: "number"; digits: string; min: number; max: number }
  | { kind: "choice"; options: readonly Value[]; index: number }
  | {
      kind: "confirm";
      picker: Extract<Editor, { kind: "choice" }>;
      rules: string[];
      token: string;
      index: number;
    };

function step(data: string) {
  return matchesKey(data, "up") || matchesKey(data, "left")
    ? -1
    : matchesKey(data, "down") || matchesKey(data, "right")
      ? 1
      : 0;
}
function list(values: string[], index: number) {
  const first = Math.max(0, index - 3);
  return values
    .slice(first, first + 7)
    .map((text, i) => (first + i === index ? "› " : "  ") + text)
    .join("\n");
}

export async function openSettings(
  call: Call,
  control: ControlCopy,
  argument: string | undefined,
  command: "/settings" | "/advanced" | "/permissions",
  redraw?: () => void,
): Promise<TerminalPanel | string> {
  const permissions = command === "/permissions";
  const advanced = command === "/advanced";
  const prefs = preferenceCopy[control.experience.language];
  const parsed = terminalScopeSchema.safeParse(
    argument || (permissions ? "session" : advanced ? "workbench" : "profile"),
  );
  if (!parsed.success || (permissions && argument)) return control.invalid;
  const text = control.settings;
  const scopes = terminalScopeSchema.options;
  let scope: TerminalScope = parsed.data;
  let rows: TerminalRow[] = [];
  let index = 0;
  let filter = "";
  let editor: Editor | undefined;
  let layout: TerminalPanel | undefined;
  let message = "";
  let working = false;
  const languages: Record<string, string> = {
    system: prefs.system,
    en: "English",
    ro: "Română",
    de: "Deutsch",
    fr: "Français",
  };
  function format(v: Value, key?: TerminalRow["key"]): string {
    if (key === "language" && typeof v === "string") return languages[v] ?? v;
    if (key === "textScale" && typeof v === "number") return v * 100 + "%";
    if (key === "shell" && typeof v === "string") return v || prefs.system;
    if (typeof v === "boolean") return v ? text.on : text.off;
    if (v === null) return text.unset;
    if (v === "bypass") return text.bypass.option;
    if (typeof v === "string" && Object.hasOwn(prefs.values, v))
      return (prefs.values as Record<string, string>)[v] ?? v;
    return String(v);
  }
  const label = ({ key }: TerminalRow) =>
    isTerminalProfileKey(key)
      ? prefs[key]
      : key === "statusline"
        ? control.status.title
        : key === "permissions" || key === "defaultModel"
          ? text[key]
          : text.labels[key];
  const visible = () =>
    rows.filter((r) => `${r.key} ${label(r)}`.toLowerCase().includes(filter.toLowerCase()));
  function choices(row: TerminalRow, options: readonly Value[]): Editor {
    return { kind: "choice", options, index: Math.max(0, options.indexOf(row.value)) };
  }
  async function load(target = scope) {
    const next = terminalRowsSchema.parse(await call({ op: "settings", scope: target }));
    if (scope !== target) {
      index = 0;
      filter = "";
    }
    scope = target;
    rows = next.filter((r) =>
      permissions ? r.key === "permissions" : Object.hasOwn(advancedSettings, r.key) === advanced,
    );
    index = Math.min(index, Math.max(0, visible().length - 1));
    editor = permissions && rows[0] ? choices(rows[0], permissionModeSchema.options) : undefined;
  }
  await load();
  function details(row: TerminalRow) {
    const { key } = row;
    if (isTerminalProfileKey(key)) {
      if (key === "language") return prefs.restart;
      if (key === "webAccess" || key === "webProvider") return prefs.desktop;
      if (key === "shell") return prefs.path;
      if (key === "shortcuts" || key === "dictationLanguage" || key === "dictationRecordingMode")
        return prefs.media;
      if (key === "theme" || key === "chatFontSize" || key === "codeFontSize" || key === "textScale")
        return prefs.appearance;
      return prefs.shared;
    }
    if (key === "statusline") return control.status.local;
    if (key === "defaultModel" || key === "permissions")
      return scope === "session" ? text.timing.live : text.newSessions;
    const def = advancedSettings[key];
    const range =
      def.kind === "int"
        ? `${def.min}–${def.max}`
        : def.kind === "switch"
          ? `${text.on} / ${text.off}`
          : def.options.join(" / ");
    return `${range}  ·  ${text.timing[def.applies]}`;
  }
  function resettable(row: TerminalRow) {
    return row.origin === scope && (row.key === "defaultModel" || advanced);
  }
  function render(width?: number, height?: number) {
    if (layout) return layout.render(width, height);
    const items = visible();
    const row = items[index];
    const title =
      (permissions ? text.permissions : advanced ? prefs.advanced : text.title) +
      "  ·  " +
      (editor
        ? text[scope]
        : `← ${scopes.map((s) => (s === scope ? `[${text[s]}]` : text[s])).join("  ")} →`);
    const lines = [title];
    if (!editor)
      lines.push(
        `${text.filter}  ${filter}▏`,
        items.length
          ? list(
              items.map((r) => `${advanced ? r.key : label(r)}  ·  ${format(r.value, r.key)}`),
              index,
            )
          : text.noResults,
      );
    if (row)
      lines.push(`${label(row)}  ·  ${format(row.value, row.key)}  (${text[row.origin]})`, details(row));
    if (editor?.kind === "confirm") {
      const mask = row?.key === "maskAgent";
      lines.push(mask ? prefs.warning : text.bypass.warning);
      if (editor.rules.length) lines.push(text.bypass.irreversible, ...editor.rules);
      lines.push(list([text.cancel, mask ? text.confirm : text.bypass.confirm], editor.index));
    } else if (editor?.kind === "choice")
      lines.push(
        list(
          editor.options.map((v) => format(v, row?.key)),
          editor.index,
        ),
      );
    else if (editor?.kind === "shell") lines.push(`› ${editor.value}▏`);
    else if (editor?.kind === "number") lines.push(`› ${editor.digits}▏`);
    if (working) lines.push("…");
    else if (message) lines.push(message);
    lines.push(
      [
        editor?.kind === "number" ? "" : "↑/↓",
        row?.key === "webProvider" || row?.key === "webAccess"
          ? ""
          : `Enter ${editor ? (editor.kind === "confirm" ? text.confirm : text.save) : text.edit}`,
        !editor && row && resettable(row) ? `Del ${text.reset}` : "",
        !editor ? `F5 ${text.refresh}` : "",
        `Esc ${text.back}`,
      ]
        .filter(Boolean)
        .join("  ·  "),
    );
    return lines.join("\n");
  }
  async function task(action: () => Promise<void>) {
    working = true;
    try {
      await action();
    } catch (error) {
      message =
        error && typeof error === "object" && "code" in error && error.code === "CONFLICT"
          ? text.conflict
          : control.failed;
      await load();
    } finally {
      working = false;
    }
  }
  function save(expected: TerminalRow, value: Value, confirmation?: string) {
    return task(async () => {
      await call({
        op: "setSetting",
        scope,
        expected,
        value,
        ...(confirmation ? { confirmation } : {}),
        ...(expected.key === "maskAgent" && value === false ? { confirmMaskOff: true as const } : {}),
      });
      await load();
      message = text.saved;
    });
  }
  function edit(row: TerminalRow) {
    const { key } = row;
    if (isTerminalProfileKey(key)) {
      const schema = settingsSchema.shape;
      switch (key) {
        case "providers":
          return task(async () => {
            const result = await openProviders(call, control, undefined, redraw);
            if (typeof result === "string") message = result;
            else layout = result;
          });
        case "shortcuts":
          layout = shortcuts(control);
          return;
        case "about":
          return task(async () => {
            layout = changelog(await releases(call, control), control);
          });
        case "webProvider":
        case "webAccess":
          return;
        case "shell":
          editor = { kind: "shell", value: String(row.value) };
          return;
        case "language":
          editor = choices(row, schema.language.options);
          return;
        case "theme":
          editor = choices(row, schema.theme.options);
          return;
        case "textScale":
          editor = choices(
            row,
            schema.textScale.options.map((opt) => opt.value),
          );
          return;
        case "chatFontSize":
        case "codeFontSize":
          editor = choices(
            row,
            schema[key].unwrap().options.map((opt) => opt.value),
          );
          return;
        case "dictationLanguage":
          editor = choices(row, dictationLanguageSchema.options);
          return;
        case "dictationRecordingMode":
          editor = choices(row, dictationRecordingModeSchema.options);
          return;
        case "turnCompletion":
          editor = choices(row, schema.notifications.shape.turnCompletion.options);
          return;
        case "updateMode":
          editor = choices(row, schema.updates.shape.mode.options);
          return;
        case "updateChannel":
          editor = choices(row, schema.updates.shape.channel.options);
          return;
        default:
          editor = choices(row, [true, false]);
          return;
      }
    }
    if (key === "statusline")
      return task(async () => {
        layout = await statusEditor(call, control, scope);
      });
    if (key === "defaultModel")
      return task(async () => {
        const options = terminalChoicesSchema.parse(await call({ op: "models" }));
        if (options.length) editor = choices(row, options);
        else message = text.empty;
      });
    if (key === "permissions") editor = choices(row, permissionModeSchema.options);
    else {
      const def = advancedSettings[key];
      editor =
        def.kind === "int"
          ? { kind: "number", min: def.min, max: def.max, digits: "" }
          : choices(row, def.kind === "choice" ? def.options : [true, false]);
    }
  }
  function input(data: string): ReturnType<TerminalPanel["input"]> {
    if (working) return;
    if (layout) {
      const result = layout.input(data);
      if (result === "close") {
        layout = undefined;
        return;
      }
      return result;
    }
    message = "";
    if (matchesKey(data, "escape")) {
      if (editor?.kind === "confirm") editor = editor.picker;
      else if (!editor || permissions) return "close";
      else editor = undefined;
      return;
    }
    const items = visible();
    const row = items[index];
    const enter = matchesKey(data, "enter");
    const pasted = data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~") ? data.slice(6, -6) : data;
    if (!editor) {
      if (matchesKey(data, "left") || matchesKey(data, "right")) {
        const next = scopes[(scopes.indexOf(scope) + step(data) + scopes.length) % scopes.length];
        if (next) return task(() => load(next));
      } else if (matchesKey(data, "f5")) return task(() => load());
      else if (step(data) && items.length) index = (index + step(data) + items.length) % items.length;
      else if (enter && row) return edit(row);
      else if (matchesKey(data, "delete") && row && resettable(row)) return save(row, null);
      else if (matchesKey(data, "backspace")) {
        filter = filter.slice(0, -1);
        index = 0;
      } else if (/^[\p{L}\d -]+$/u.test(pasted)) {
        filter = (filter + pasted).slice(0, 80);
        index = 0;
      }
      return;
    }
    if (!row) return;
    if (editor.kind === "shell") {
      if (enter) return save(row, editor.value.trim());
      editor.value = editLine(data, editor.value, 4096);
      return;
    }
    if (editor.kind === "number") {
      if (matchesKey(data, "backspace")) editor.digits = editor.digits.slice(0, -1);
      else if (/^\d+$/.test(pasted) && editor.digits.length + pasted.length <= 10) editor.digits += pasted;
      else if (enter) {
        const n = Number(editor.digits);
        if (!editor.digits || n < editor.min || n > editor.max) message = text.bad;
        else return save(row, n);
      }
      return;
    }
    const n = editor.kind === "confirm" ? 2 : editor.options.length;
    editor.index = (editor.index + step(data) + n) % n;
    if (!enter) return;
    if (editor.kind === "confirm") {
      if (editor.index === 1)
        return row.key === "maskAgent" ? save(row, false) : save(row, "bypass", editor.token);
      editor = editor.picker;
      return;
    }
    const picker = editor;
    const value = picker.options[picker.index];
    if (row.key === "maskAgent" && value === false && row.value === true) {
      editor = { kind: "confirm", picker, rules: [], token: "", index: 0 };
      return;
    }
    if (value === "bypass" && row.key === "permissions")
      return task(async () => {
        const review = terminalBypassSchema.parse(await call({ op: "bypassRules" }));
        editor = { kind: "confirm", picker, ...review, index: 0 };
      });
    if (value !== undefined) return save(row, value);
  }
  return {
    render,
    input,
    get closed() {
      return !!layout?.closed;
    },
    get result() {
      return layout?.result;
    },
  };
}
