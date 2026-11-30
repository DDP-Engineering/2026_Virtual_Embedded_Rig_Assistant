// REQ-UX-0165dafe REQ-UX-84087df1
import type { ChatDetail, SessionState } from "@vera/shared";

type Item = SessionState["items"][number];
export type ToolItem = Extract<Item, { kind: "tool" }>;

const record = (value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
/** Presentation hints are optional: excerpts and unfamiliar results stay available in technical details. */
export function resultRecord(item: ToolItem) {
  for (const text of [item.preview, item.summary]) {
    if (!text || text.length > 64 * 1024) continue;
    try {
      const result = record(JSON.parse(text));
      if (result) return result;
    } catch {}
  }
  return undefined;
}
export const PROGRAM_TOOLS = ["run_command", "run_program", "program_output", "program_stop"];
const failures = new WeakMap<ToolItem, boolean>();
/** A program call that completed as a tool but whose run timed out, did not start or exited nonzero. */
export function programFailed(item: ToolItem): boolean {
  if (item.status !== "ok" || !PROGRAM_TOOLS.includes(item.name)) return false;
  let failed = failures.get(item);
  if (failed === undefined) {
    const result = resultRecord(item);
    const exitCode = result?.exitCode;
    failed =
      result?.timedOut === true ||
      !!result?.error ||
      (result?.stopped !== true && typeof exitCode === "number" && exitCode !== 0);
    failures.set(item, failed);
  }
  return failed;
}

/** Lower-cased message text per item object; an unchanged item keeps its identity (PERF-02). */
const lowered = new WeakMap<Item, string>();
/** Whether a user or assistant message contains `needle`, which the caller has lower-cased. */
export function searchMatch(item: Item, needle: string): boolean {
  if (!needle || (item.kind !== "user" && item.kind !== "assistant")) return false;
  let text = lowered.get(item);
  if (text === undefined) {
    text = item.text.toLocaleLowerCase();
    lowered.set(item, text);
  }
  return text.includes(needle);
}
export type RetrievalLimitation =
  | "partial"
  | "unknown"
  | "embedding-rebuild"
  | "semantic-unavailable"
  | "semantic-budget"
  | "revision-conflict"
  | "unavailable"
  | "index-not-ready";
type NoticeRow = {
  kind: "retrieval-notice";
  id: string;
  turnId: string | null;
  limitations: Set<RetrievalLimitation>;
};
type Row =
  | { kind: "item"; item: Item }
  | { kind: "group"; id: string; tools: ToolItem[] }
  | { kind: "external-group"; id: string; tools: ToolItem[] }
  | NoticeRow;

/** A presentation projection only. Essential interactions split groups and never disappear. */
export function transcriptRows(state: SessionState, detail: ChatDetail): Row[] {
  const rows: Row[] = [];
  // A call stays essential while its approval is pending, refused, aborted or answered by the user.
  // One the session mode approved automatically (auto-edit, bypass) is routine only when it is low risk:
  // a device-write or irreversible program, a plugin install or an applied candidate stays visible.
  const routineByMode = (a: SessionState["approvals"][number]) =>
    a.by === "mode" &&
    a.decision === "approved" &&
    a.tool !== "plugin_install" &&
    a.tool !== "apply_candidate" &&
    a.program?.risk !== "device-write" &&
    a.program?.risk !== "irreversible";
  const approvals = new Set(state.approvals.filter((a) => !routineByMode(a)).map((a) => a.callId));
  const questions = new Set(state.questions.map(({ callId }) => callId));
  const externalApprovals = new Map<string, SessionState["approvals"]>();
  for (const approval of state.approvals) {
    const entries = externalApprovals.get(approval.callId) ?? [];
    entries.push(approval);
    externalApprovals.set(approval.callId, entries);
  }
  let externalGroup: Extract<Row, { kind: "external-group" }> | undefined;
  let group: Extract<Row, { kind: "group" }> | undefined;
  let turnNotices: Map<string, NoticeRow> | undefined;
  for (const item of state.items) {
    // Tool-only model steps can persist an empty final assistant message. It has no text to present.
    if (
      detail !== "verbose" &&
      item.kind === "assistant" &&
      !item.streaming &&
      !item.text &&
      !item.citations.length
    )
      continue;
    // Verbose keeps every call as its own row. A device-write or irreversible plugin program the mode
    // approved stays visible; shell commands always carry device-write risk and still group.
    const decided = item.kind === "tool" ? externalApprovals.get(item.id) : undefined;
    const external =
      detail !== "verbose" &&
      item.kind === "tool" &&
      item.status === "ok" &&
      (item.name === "run_program" || item.name === "run_command") &&
      !programFailed(item) &&
      !questions.has(item.id) &&
      !!decided?.length &&
      decided.every(
        (approval) =>
          approval.decision !== null &&
          (approval.tool !== "run_program" || approval.by !== "mode" || routineByMode(approval)),
      );
    if (external && item.kind === "tool") {
      group = undefined;
      if (externalGroup && item.turnId !== null && externalGroup.tools[0]?.turnId === item.turnId)
        externalGroup.tools.push(item);
      else {
        externalGroup = { kind: "external-group", id: item.id, tools: [item] };
        rows.push(externalGroup);
      }
      continue;
    }
    externalGroup = undefined;
    const routine =
      item.kind === "tool" &&
      item.status !== "error" &&
      !programFailed(item) &&
      !approvals.has(item.id) &&
      !questions.has(item.id) &&
      !(item.name === "web_download" && item.status === "ok");
    if (!routine || detail === "verbose") {
      rows.push({ kind: "item", item });
      group = undefined;
    } else if (detail === "normal" && item.kind === "tool") {
      // A null turn has no reliable grouping identity. Do not merge unrelated historical calls.
      if (group && item.turnId !== null && group.tools[0]?.turnId === item.turnId) group.tools.push(item);
      else {
        group = { kind: "group", id: item.id, tools: [item] };
        rows.push(group);
      }
    }
    if (item.kind !== "tool" || item.name !== "search_docs" || !item.documentSearch) continue;
    const { coverage, usage } = item.documentSearch;
    const fallback = usage.mode === "keyword" ? usage.fallbackReason : undefined;
    const unavailable = usage.mode === null && usage.reason !== "no-candidates" ? usage.reason : undefined;
    if (coverage === "complete" && !fallback && !unavailable) continue;
    const key = item.turnId === null ? `call/${item.id}` : `turn/${item.turnId}`;
    turnNotices ??= new Map();
    let notice = turnNotices.get(key);
    if (!notice) {
      notice = { kind: "retrieval-notice", id: item.id, turnId: item.turnId, limitations: new Set() };
      turnNotices.set(key, notice);
      rows.push(notice);
    }
    if (coverage !== "complete" && (coverage !== "unknown" || !unavailable)) notice.limitations.add(coverage);
    if (fallback) notice.limitations.add(fallback);
    if (unavailable)
      notice.limitations.add(unavailable === "revision-conflict" ? "unavailable" : unavailable);
  }
  return rows;
}

const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])\s/;
const INDENTED = /^(?: {2,}|\t)\S/;
/**
 * Streaming text split at blank lines outside code fences (PERF-04). A completed block keeps its
 * string, so its memoized Markdown is not parsed again while the last block grows.
 */
export function streamingBlocks(text: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fenced = false;
  let list = false;
  let gap = false;
  for (const line of text.split("\n")) {
    if (/^ {0,3}(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && !line.trim()) {
      gap = current.length > 0;
      continue;
    }
    if (gap) {
      // A list goes on past a blank line; split there and it renders as several lists, then
      // reflows into one when the message completes.
      if (list && (LIST_ITEM.test(line) || INDENTED.test(line))) current.push("");
      else {
        blocks.push(current.join("\n"));
        current = [];
        list = false;
      }
      gap = false;
    }
    list ||= LIST_ITEM.test(line);
    current.push(line);
  }
  if (current.length) blocks.push(current.join("\n"));
  return blocks;
}
