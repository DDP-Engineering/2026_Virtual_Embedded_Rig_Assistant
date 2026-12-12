import { isAbsolute } from "node:path";
import { matchesKey } from "@earendil-works/pi-tui";
import {
  type SessionExportFormat,
  sessionExportFormatSchema,
  terminalCompactionSchema,
  terminalExportOptionsSchema,
  terminalStatusSchema,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import { type ControlCall, editLine, nextRow } from "./terminal-navigation.js";
import type { TerminalPanel } from "./terminal-settings.js";
import { contextDetails } from "./terminal-status.js";

function failure(e: unknown, copy: ControlCopy, compact: boolean) {
  const code = e && typeof e === "object" && "code" in e ? e.code : undefined;
  const c = copy.context;
  if (code === "BUSY") return c.busy;
  if (code === "DENIED") return c.denied;
  if (!compact && code === "CONFLICT") return c.conflict;
  return copy.failed;
}

export async function openContext(
  call: ControlCall,
  copy: ControlCopy,
  command: string,
  argument?: string,
): Promise<TerminalPanel | string> {
  if (command !== "/export" && argument) return copy.invalid;
  if (command === "/context")
    return contextDetails(terminalStatusSchema.parse(await call({ op: "status" })), copy.status);
  const c = copy.context;
  const s = copy.settings;
  const compact = command === "/compact";
  const formats = sessionExportFormatSchema.options;
  const labels = ["Markdown", "JSON"];
  let index = 0;
  let phase: "format" | "path" | "review" = compact ? "review" : "format";
  let path = "";
  let masking = false;
  let busy = false;
  let result: string | undefined;
  let error = "";
  const format = (): SessionExportFormat => formats[index] ?? "md";
  function valid() {
    return (
      isAbsolute(path) &&
      !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path) &&
      path.toLowerCase().endsWith(`.${format()}`)
    );
  }
  if (!compact) {
    if (argument) {
      const match = /^(\S+)(?:\s+(.+))?$/.exec(argument);
      const type = sessionExportFormatSchema.safeParse(match?.[1]);
      if (!type.success) return copy.invalid;
      index = formats.indexOf(type.data);
      path = match?.[2] ?? "";
      if (path && !valid()) return c.invalid;
      phase = path ? "review" : "path";
    }
    masking = terminalExportOptionsSchema.parse(await call({ op: "exportOptions" })).masking;
  }
  function render() {
    if (busy) return compact ? c.running : "…";
    const lines: string[] = [
      compact ? c.compact : phase === "review" ? `${copy.setup.review}  ·  ${c.export}` : c.export,
    ];
    if (!compact) {
      if (phase === "format") lines.push(...labels.map((label, i) => (i === index ? "› " : "  ") + label));
      else
        lines.push(
          `${c.path}  ·  ${labels[index]}`,
          path + (phase === "path" ? "▏" : ""),
          `${c.masking}  ·  ${masking ? s.on : s.off}`,
        );
    }
    if (error) lines.push(error);
    lines.push(`${phase === "format" ? "↑/↓  ·  " : ""}Enter ${s.confirm}  ·  Esc ${s.cancel}`);
    return lines.join("\n");
  }
  async function confirm() {
    busy = true;
    try {
      if (compact) {
        const outcome = terminalCompactionSchema.parse(await call({ op: "compact" }));
        result =
          c[outcome.status] +
          (outcome.status === "unavailable" ? `  ·  ${c[outcome.reason ?? "unknown"]}` : "");
      } else {
        await call({ op: "export", format: format(), path, masking });
        result = `${s.saved}  ·  ${path}`;
      }
    } catch (e) {
      result = failure(e, copy, compact);
    } finally {
      busy = false;
    }
  }
  function input(data: string): ReturnType<TerminalPanel["input"]> {
    if (busy || result) return;
    if (matchesKey(data, "escape")) return "close";
    error = "";
    if (matchesKey(data, "enter")) {
      if (phase === "format") phase = "path";
      else if (phase === "path") {
        if (valid()) phase = "review";
        else error = c.invalid;
      } else return confirm();
    } else if (phase === "format") index = nextRow(data, index, formats.length);
    else if (phase === "path") path = editLine(data, path, 32768);
  }
  return {
    input,
    render,
    get closed() {
      return result !== undefined;
    },
    get result() {
      return result;
    },
  };
}
