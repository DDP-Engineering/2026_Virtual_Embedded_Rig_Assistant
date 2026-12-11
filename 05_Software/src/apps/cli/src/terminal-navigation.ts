import { resolve } from "node:path";
import { matchesKey } from "@earendil-works/pi-tui";
import { sessionIdSchema, type TerminalCall, terminalSessions, terminalWorkbenches } from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import type { TerminalPanel } from "./terminal-settings.js";

export type ControlCall = (request: TerminalCall) => Promise<unknown>;

export function nextRow(data: string, index: number, count: number) {
  const step = matchesKey(data, "up") ? -1 : matchesKey(data, "down") ? 1 : 0;
  return count ? (index + step + count) % count : 0;
}
export function rows(labels: string[], index: number) {
  const from = Math.max(0, Math.min(index - 3, labels.length - 7));
  return labels
    .slice(from, from + 7)
    .map((text, i) => (from + i === index ? "› " : "  ") + text)
    .join("\n");
}
/** Pasted control sequences must never drive an action in a panel. */
export function editLine(data: string, current: string, limit = 2048) {
  if (matchesKey(data, "backspace")) return Array.from(current).slice(0, -1).join("");
  if (matchesKey(data, "ctrl+u")) return "";
  const text = data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~") ? data.slice(6, -6) : data;
  return /[\p{Cc}\p{Zl}\p{Zp}]/u.test(text) || current.length + text.length > limit
    ? current
    : current + text;
}
export async function openNavigation(
  call: ControlCall,
  copy: ControlCopy,
  command: string,
  argument: string | undefined,
  current: string,
): Promise<TerminalPanel | string> {
  const n = copy.navigation,
    s = copy.settings;
  const change = async (request: TerminalCall) => {
    await call(request);
    return request.op === "archive" ? n.archived : request.op === "rename" ? s.saved : "";
  };
  if (command === "/new") return argument ? copy.invalid : change({ op: "navigate" });
  if (argument) {
    if (command === "/workbench") return change({ op: "navigate", folder: resolve(argument) });
    if (command === "/rename" && argument.length <= 60) return change({ op: "rename", title: argument });
    if (command === "/resume" && sessionIdSchema.safeParse(argument).success)
      return change({ op: "navigate", session: argument });
    return copy.invalid;
  }
  const bench = command === "/workbench",
    resume = command === "/resume",
    archive = command === "/archive";
  const choices = bench
    ? terminalWorkbenches
        .parse(await call({ op: "workbenches" }))
        .map(({ folder, name }) => ({ value: folder, label: name + "  ·  " + folder }))
    : resume
      ? terminalSessions
          .parse(await call({ op: "sessions" }))
          .map(({ id, title }) => ({ value: id, label: title + "  " + id }))
      : [];
  if (bench) choices.push({ value: "", label: n.path + "…" });
  let title = bench ? n.workbench : resume ? n.resume : archive ? n.archive : n.rename;
  let typing = !bench && !resume && !archive,
    index = 0,
    value = "",
    closed = false,
    busy = false,
    result = "",
    error = "";
  const shown = () => choices.filter((x) => x.label.toLowerCase().includes(value.toLowerCase()));
  function render() {
    const items = shown();
    return [
      title + "  ·  " + current,
      archive ? "" : (typing ? "› " : s.filter + "  ") + value + "▏",
      !typing && !archive
        ? rows(
            items.map((x) => x.label),
            index,
          ) || copy.empty
        : "",
      busy ? "…" : error,
      (typing || archive ? "" : "↑/↓  ·  ") + "Enter " + s.confirm + "  ·  Esc " + s.cancel,
    ]
      .filter(Boolean)
      .join("\n");
  }
  async function submit(request: TerminalCall) {
    busy = true;
    try {
      result = await change(request);
      closed = true;
    } catch {
      error = copy.failed;
    } finally {
      busy = false;
    }
  }
  function input(data: string): ReturnType<TerminalPanel["input"]> {
    if (busy) return;
    if (matchesKey(data, "escape")) return "close";
    error = "";
    const items = shown();
    if (matchesKey(data, "enter")) {
      if (archive) return submit({ op: "archive" });
      if (typing) {
        if (!value.trim()) {
          error = copy.invalid;
          return;
        }
        return submit(
          bench ? { op: "navigate", folder: resolve(value.trim()) } : { op: "rename", title: value.trim() },
        );
      }
      const item = items[index];
      if (!item) return;
      if (!item.value) {
        typing = true;
        value = "";
        title = n.path;
        return;
      }
      return submit(bench ? { op: "navigate", folder: item.value } : { op: "navigate", session: item.value });
    }
    if (archive) return;
    const next = editLine(data, value, typing && !bench ? 60 : 32768);
    index = next === value ? nextRow(data, index, items.length) : 0;
    value = next;
  }
  return {
    render,
    input,
    get closed() {
      return closed;
    },
    get result() {
      return result;
    },
  };
}
