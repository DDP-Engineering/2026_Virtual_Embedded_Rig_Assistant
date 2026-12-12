import { stripVTControlCharacters } from "node:util";
import { matchesKey, sliceByColumn, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import {
  compactFields,
  detailedFields,
  type StatusField,
  statusFields,
  statusLayout,
  type TerminalCall,
  type TerminalLayout,
  type TerminalScope,
  type TerminalStatus,
  terminalScopeSchema,
  terminalStatusSchema,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import type { TerminalPanel } from "./terminal-settings.js";

type Copy = ControlCopy["status"];
const missing = "—";
const clean = (value: string) => stripVTControlCharacters(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");

/** Match the Desktop meter, including small overruns that round to 100. */
function values(s: TerminalStatus, c: Copy) {
  const u = s.usage;
  const mark = u.estimated ? "~" : "";
  function ratio(limit: number | undefined) {
    if (u.tokens === undefined || !limit) return missing;
    const n = Math.round((u.tokens / limit) * 100);
    return `${mark + (u.tokens > limit ? Math.max(n, 101) : n)}%`;
  }
  const i = s.model.indexOf("/");
  return {
    model: clean(s.model.slice(i + 1)),
    provider: i < 0 ? "" : clean(s.model.slice(0, i)),
    reference: clean(s.model),
    reasoning: s.reasoning === null ? "" : clean(s.reasoning || c.default),
    context: ratio(u.window),
    budget: ratio(u.budget),
    mode: c[s.mode],
    workbench: clean(s.workbench),
    session: clean(s.title),
    tokens: `${u.tokens === undefined ? missing : mark + u.tokens}/${u.window ?? missing}`,
    input: String(u.input ?? missing),
    output: String(u.output ?? missing),
    turns: String(s.turns),
    tools: String(s.tools),
  };
}
export function contextDetails(state: TerminalStatus, c: Copy) {
  const data = values(state, c);
  const budget = state.usage.budget;
  return [
    `${c.reference}  ${data.reference || missing}`,
    `${c.context}  ${data.context}`,
    `${c.tokens}  ${data.tokens}`,
    `${c.budget}  ${data.budget}${budget ? `  ·  ${budget}` : ""}`,
    `${c.input}  ${data.input}`,
    `${c.output}  ${data.output}`,
    c.ratios,
  ].join("\n");
}
export function statusDetails(state: TerminalStatus, c: Copy) {
  const data = values(state, c);
  return [
    ...statusFields.options
      .filter((k) => data[k] && k !== "provider" && k !== "model")
      .map((k) => `${c[k]}  ${data[k]}`),
    c.ratios,
  ].join("\n");
}

/** Make room for core fields before shortening the model. Clip in terminal cells. */
export function statusLine(
  state: TerminalStatus,
  c: Copy,
  width: number,
  fields = statusLayout(state.layouts).layout.fields,
) {
  const data = values(state, c);
  const text = {
    ...data,
    context: `${width < 80 ? c.shortContext : c.context} ${data.context}`,
    budget: `${c.shortBudget} ${data.budget}`,
    input: `↑${data.input}`,
    output: `↓${data.output}`,
    turns: `${c.turns} ${data.turns}`,
    tools: `${c.shortTools} ${data.tools}`,
  };
  const keys = fields.filter((k) => !!text[k]);
  const join = () => keys.map((k) => text[k]).join(" · ");
  for (const k of [...keys].reverse()) {
    if (visibleWidth(join()) <= width) break;
    if (keys.length > 1 && !compactFields.includes(k) && k !== "reference") keys.splice(keys.indexOf(k), 1);
  }
  if (visibleWidth(join()) > width && keys.includes("workbench") && keys.length > 1)
    keys.splice(keys.indexOf("workbench"), 1);
  if (visibleWidth(join()) > width && keys.includes("reference") && keys.includes("model"))
    keys.splice(keys.indexOf("reference"), 1);
  if (visibleWidth(join()) > width) text.context = `${c.shortContext} ${data.context}`;
  const key = keys.includes("model") ? "model" : "reference";
  if (keys.includes(key)) {
    const value = text[key];
    const size = visibleWidth(value);
    const room = width - visibleWidth(join()) + size;
    if (room < size) {
      const count = Math.max(1, room - 1);
      text[key] = `…${sliceByColumn(value, Math.max(0, size - count), count, true)}`;
    }
  }
  return truncateToWidth(join(), Math.max(width, 0));
}

type Call = (request: TerminalCall) => Promise<unknown>;

export async function statusEditor(
  call: Call,
  copy: ControlCopy,
  scope: TerminalScope,
): Promise<TerminalPanel> {
  const c = copy.status;
  const settings = copy.settings;
  const scopes = terminalScopeSchema.options;
  let state = terminalStatusSchema.parse(await call({ op: "status" }));
  let index = 0;
  let working = false;
  let closed = false;
  let error = "";
  let layout: TerminalLayout | null = null;
  let order: StatusField[] = [];
  function choose(value: TerminalLayout | null) {
    layout = value;
    const fields = preview().fields;
    order = [...fields, ...statusFields.options.filter((k) => !fields.includes(k))];
    index = 0;
  }
  function preview() {
    return layout ?? statusLayout({ ...state.layouts, [scope]: undefined }, scope).layout;
  }
  function reset() {
    choose(statusLayout(state.layouts, scope).layout);
  }
  reset();
  async function save() {
    working = true;
    try {
      await call({ op: "setLayout", scope, layout, expected: state.layouts });
      closed = true;
    } catch (e) {
      error = copy.failed;
      if (e && typeof e === "object" && "code" in e && e.code === "CONFLICT") {
        state = terminalStatusSchema.parse(await call({ op: "status" }));
        reset();
        error = settings.conflict;
      }
    } finally {
      working = false;
    }
  }
  function render(width = 80) {
    const next = preview();
    const first = Math.max(0, Math.min(index - 3, order.length - 7));
    const rows = order
      .slice(first, first + 7)
      .map(
        (field, i) =>
          (first + i === index ? "› " : "  ") + (next.fields.includes(field) ? "[×] " : "[ ] ") + c[field],
      );
    return [
      c.title +
        "  ·  ← " +
        scopes.map((s) => (scope === s ? `[${settings[s]}]` : settings[s])).join("  ") +
        " →",
      (["compact", "detailed", "custom"] as const)
        .map((k, i) => `${i + 1} ${k === next.preset ? `[${c[k]}]` : c[k]}`)
        .join("   "),
      ...rows,
      `${c.preview}  ·  ${layout ? settings[scope] : c.restore}`,
      statusLine(state, c, width, next.fields) || c.empty,
      `↑/↓  ·  ${c.toggle}  ·  +/− ${c.move}`,
      `Del ${c.restore}  ·  Enter ${settings.save}  ·  Esc ${settings.cancel}`,
      working ? "…" : error,
    ]
      .filter(Boolean)
      .join("\n");
  }
  function input(data: string): ReturnType<TerminalPanel["input"]> {
    if (working) return;
    error = "";
    if (matchesKey(data, "escape")) return "close";
    if (matchesKey(data, "enter")) return save();
    if (matchesKey(data, "left") || matchesKey(data, "right")) {
      scope =
        scopes[
          (scopes.indexOf(scope) + (matchesKey(data, "left") ? -1 : 1) + scopes.length) % scopes.length
        ] ?? scope;
      reset();
    } else if (matchesKey(data, "delete")) choose(null);
    else if (data === "1") choose({ preset: "compact", fields: compactFields });
    else if (data === "2") choose({ preset: "detailed", fields: detailedFields });
    else if (data === "3") choose({ preset: "custom", fields: preview().fields });
    else if (matchesKey(data, "up") || matchesKey(data, "down"))
      index = (index + (matchesKey(data, "up") ? -1 : 1) + order.length) % order.length;
    else if (matchesKey(data, "space") || data === "+" || data === "-") {
      const field = order[index];
      if (!field) return;
      const selected = new Set(preview().fields);
      if (matchesKey(data, "space")) {
        if (selected.has(field)) selected.delete(field);
        else selected.add(field);
      } else {
        const to = index + (data === "+" ? 1 : -1);
        if (to < 0 || to >= order.length) return;
        order.splice(index, 1);
        order.splice(to, 0, field);
        index = to;
      }
      layout = { preset: "custom", fields: order.filter((k) => selected.has(k)) };
    }
  }
  return {
    render,
    input,
    get closed() {
      return closed;
    },
  };
}

export async function openStatusEditor(call: Call, copy: ControlCopy, argument?: string) {
  const scope = terminalScopeSchema.safeParse(argument || "profile");
  return scope.success ? statusEditor(call, copy, scope.data) : copy.invalid;
}
