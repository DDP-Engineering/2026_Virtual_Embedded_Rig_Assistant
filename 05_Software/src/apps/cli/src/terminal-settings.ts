import { matchesKey } from "@earendil-works/pi-tui";
import {
  advancedSettings,
  permissionModeSchema,
  type TerminalCall,
  type TerminalRow,
  type TerminalScope,
  terminalBypassSchema,
  terminalChoicesSchema,
  terminalRowsSchema,
  terminalScopeSchema,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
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
  permissions: boolean,
): Promise<TerminalPanel | string> {
  const parsed = terminalScopeSchema.safeParse(argument || (permissions ? "session" : "workbench"));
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
  const format = (v: Value) =>
    v === true
      ? text.on
      : v === false
        ? text.off
        : v === null
          ? text.unset
          : v === "bypass"
            ? text.bypass.option
            : String(v);
  const label = ({ key }: TerminalRow) =>
    key === "statusline"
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
    rows = permissions ? next.filter((r) => r.key === "permissions") : next;
    index = Math.min(index, Math.max(0, visible().length - 1));
    editor = permissions && rows[0] ? choices(rows[0], permissionModeSchema.options) : undefined;
  }
  await load();
  function details(row: TerminalRow) {
    const { key } = row;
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
  function render(width?: number) {
    if (layout) return layout.render(width);
    const items = visible();
    const row = items[index];
    const title =
      (permissions ? text.permissions : text.title) +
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
              items.map((r) => `${r.key}  ${format(r.value)}`),
              index,
            )
          : text.noResults,
      );
    if (row) lines.push(`${label(row)}  ·  ${format(row.value)}  (${text[row.origin]})`, details(row));
    if (editor?.kind === "confirm") {
      lines.push(text.bypass.warning);
      if (editor.rules.length) lines.push(text.bypass.irreversible, ...editor.rules);
      lines.push(list([text.cancel, text.bypass.confirm], editor.index));
    } else if (editor?.kind === "choice") lines.push(list(editor.options.map(format), editor.index));
    else if (editor?.kind === "number") lines.push(`› ${editor.digits}▏`);
    if (working) lines.push("…");
    else if (message) lines.push(message);
    lines.push(
      [
        editor?.kind === "number" ? "" : "↑/↓",
        `Enter ${editor ? (editor.kind === "confirm" ? text.confirm : text.save) : text.edit}`,
        !editor && row && row.origin === scope && row.key !== "permissions" && row.key !== "statusline"
          ? `Del ${text.reset}`
          : "",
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
      await call({ op: "setSetting", scope, expected, value, ...(confirmation ? { confirmation } : {}) });
      await load();
      message = text.saved;
    });
  }
  function edit(row: TerminalRow) {
    const { key } = row;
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
      else if (
        matchesKey(data, "delete") &&
        row?.origin === scope &&
        row.key !== "permissions" &&
        row.key !== "statusline"
      )
        return save(row, null);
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
      if (editor.index === 1) return save(row, "bypass", editor.token);
      editor = editor.picker;
      return;
    }
    const picker = editor;
    const value = picker.options[picker.index];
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
  };
}
