import { boundLogResult, formatLineRef, parseLineRef, parseLogResultSchema } from "@vera/shared";
import type { WebSource } from "../web/provider.js";

/** Tools offered only when the host composes a program host. */
export const programToolNames: readonly string[] = [
  "run_program",
  "run_command",
  "program_output",
  "program_stop",
];

/** The default Tool result size; sessions resolve their own (REQ-FUNC-f6f79cd2). */
export const TOOL_RESULT_CAP = 32000;

// Leave visible credentials whole so a later masking policy can still recognize them.
function resultPrefix(text: string, limit: number, tokens: readonly string[]): string {
  let cut = limit;
  let previous: number;
  do {
    previous = cut;
    for (const token of tokens) {
      const at = text.indexOf(token, Math.max(0, cut - token.length + 1));
      if (at >= 0 && at < cut) cut = at;
    }
  } while (cut < previous);
  return text.slice(0, cut);
}

function resultSuffix(text: string, limit: number, tokens: readonly string[]): string {
  let cut = text.length - limit;
  let previous: number;
  do {
    previous = cut;
    for (const token of tokens) {
      const at = text.indexOf(token, Math.max(0, cut - token.length + 1));
      if (at >= 0 && at < cut) cut = at + token.length;
    }
  } while (cut > previous);
  return text.slice(cut).replace(/^[\uDC00-\uDFFF]/, "");
}

/**
 * The length one shortening round keeps: only the excess (plus room for the truncation marker),
 * but never less than half, so that several large fields share the cut instead of one losing all.
 */
function keptLength(length: number, size: number, excess: number): number {
  const proportional = Math.floor((length * (size - excess - 64)) / size);
  return Math.min(length - 1, Math.max(Math.floor(length / 2), proportional));
}

function jsonExcerpt(content: string, budget: number, tokens: readonly string[], side: "start" | "end") {
  if (content.length <= budget && JSON.stringify(content).length - 2 <= budget) return content;
  let low = 0;
  let high = Math.min(content.length, budget);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const excerpt = side === "start" ? content.slice(0, middle) : content.slice(-middle);
    if (JSON.stringify(excerpt).length - 2 <= budget) low = middle;
    else high = middle - 1;
  }
  return side === "start"
    ? resultPrefix(content, low, tokens).replace(/[\uD800-\uDBFF]$/, "")
    : resultSuffix(content, low, tokens);
}

/** Reserve space for complete citations before distributing the remaining budget to excerpts. */
function capWebResult(
  result: Record<string, unknown>,
  limit: number,
  tokens: readonly string[],
  page: boolean,
) {
  if (
    !Array.isArray(result.sources) ||
    !result.sources.length ||
    !result.sources.every(
      (source) =>
        typeof source?.url === "string" &&
        typeof source.title === "string" &&
        typeof source.content === "string",
    )
  )
    return undefined;
  const sources: WebSource[] = result.sources;
  const excerpts = sources.map((source) => {
    const content = source.content;
    source.content = "";
    return content;
  });
  // A page window cut here continues where the kept text ends, not where the provider's window ended.
  const start = typeof result.offset === "number" ? result.offset : 0;
  const window = page ? (excerpts[0] ?? "").length : 0;
  const next = result.nextOffset;
  if (page) result.nextOffset = start + window;
  let metadata = JSON.stringify(result);
  while (metadata.length > limit && sources.length > 1) {
    sources.pop();
    metadata = JSON.stringify(result);
  }
  if (metadata.length > limit)
    return '{"truncated":true,"isError":true,"error":"The web citation exceeds the tool result limit."}';
  let remaining = limit - metadata.length;
  for (const [index, source] of sources.entries()) {
    source.content = jsonExcerpt(
      excerpts[index] ?? "",
      Math.floor(remaining / (sources.length - index)),
      tokens,
      "start",
    );
    remaining -= JSON.stringify(source.content).length - 2;
  }
  if (page) {
    const kept = sources[0]?.content.length ?? 0;
    if (kept < window) result.nextOffset = start + kept;
    else if (next === undefined) delete result.nextOffset;
    else result.nextOffset = next;
  }
  return JSON.stringify(result);
}

function capDelegatedReply(result: Record<string, unknown>, limit: number, tokens: readonly string[]) {
  const reply = result.reply;
  if (typeof reply !== "string") return undefined;
  const marker = "\n[truncated]\n";
  const budget = limit - JSON.stringify({ ...result, reply: marker }).length;
  if (budget < 0) return undefined;
  const head = jsonExcerpt(reply, Math.floor(budget / 2), tokens, "start");
  const tail = jsonExcerpt(reply, budget - (JSON.stringify(head).length - 2), tokens, "end");
  return JSON.stringify({ ...result, reply: `${head}${marker}${tail}` });
}

export function capToolResult(
  value: Record<string, unknown>,
  protectedStrings: readonly string[] = [],
  limit = TOOL_RESULT_CAP,
  toolName?: string,
) {
  const result = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  let text = JSON.stringify(result);
  let truncated = result.truncated === true;
  if (text.length > limit) {
    if (toolName === "parse_log" && result.isError !== true) {
      const log = parseLogResultSchema.safeParse(result);
      if (log.success) {
        const bounded = JSON.stringify(boundLogResult(log.data, limit));
        if (bounded.length <= limit) return { text: bounded, truncated: true };
      }
      return {
        text: '{"isError":true,"code":"INVALID","reason":"result_too_large","error":"The log result metadata exceeds the tool result limit."}',
        truncated: true,
      };
    }
    if (toolName === "decode_register" && result.isError !== true)
      return {
        text: '{"isError":true,"code":"INVALID","reason":"result_too_large","error":"The complete register decode exceeds the tool result limit. Increase the tool result size in Advanced settings or shorten the definition labels."}',
        truncated: true,
      };
    truncated = true;
    result.truncated = true;
    const tokens = protectedStrings
      .flatMap((token) => [token, JSON.stringify(token).slice(1, -1)])
      .filter((token) => token.length > 1);
    if (toolName === "web_search" || toolName === "web_read") {
      const web = capWebResult(result, limit, tokens, toolName === "web_read");
      if (web !== undefined) return { text: web, truncated };
    }
    if (toolName === "session_status" || toolName === "session_wait") {
      const reply = capDelegatedReply(result, limit, tokens);
      if (reply !== undefined) return { text: reply, truncated };
    }
    const tailKey =
      toolName === "terminal_read"
        ? "text"
        : toolName && programToolNames.includes(toolName)
          ? "output"
          : undefined;
    const browserSnapshot = toolName === "browser_snapshot";
    for (let round = 0; text.length > limit && round < 100; round++) {
      type Candidate = { owner: Record<string, unknown>; key: string; size: number };
      let best: Candidate | undefined;
      // A one-element array is shortened inside its element, not emptied: one very long grep match keeps
      // its path, line and the start of its text (H4). Emptying it is the last resort.
      let single: Candidate | undefined;
      const visit = (owner: Record<string, unknown>) => {
        for (const [key, item] of Object.entries(owner)) {
          const shrinkable =
            (typeof item === "string" &&
              item.length > 32 &&
              key !== "ref" &&
              key !== "path" &&
              (!browserSnapshot || key === "title" || key === "text")) ||
            (Array.isArray(item) && item.length > 1);
          const size = shrinkable ? JSON.stringify(item).length : 0;
          if (size > (best?.size ?? 0)) best = { owner, key, size };
          if (Array.isArray(item) && item.length === 1) {
            const size = JSON.stringify(item).length;
            if (size > (single?.size ?? 0)) single = { owner, key, size };
          }
          if (item && typeof item === "object" && (!Array.isArray(item) || item.length === 1))
            visit(item as Record<string, unknown>);
        }
      };
      visit(result);
      best ??= single;
      if (!best) {
        text = JSON.stringify({
          truncated: true,
          isError: true,
          error: "Tool result exceeds the output limit. Narrow the request.",
        });
        break;
      }
      const item = best.owner[best.key];
      const kept = keptLength((item as string | unknown[]).length, best.size, text.length - limit);
      if (best.owner === result && best.key === tailKey && typeof item === "string") {
        result[tailKey] = `[truncated]\n${resultSuffix(item, kept, tokens)}`;
        text = JSON.stringify(result);
        continue;
      }
      if (toolName === "read" && best.owner === result && best.key === "text" && typeof item === "string") {
        const prefix = resultPrefix(item, kept, tokens);
        const boundary = item[prefix.length] === "\n" ? prefix.length : prefix.lastIndexOf("\n");
        const page = boundary < 0 ? prefix.replace(/[\uD800-\uDBFF]$/, "") : prefix.slice(0, boundary);
        result.text = page;
        if (boundary < 0) result.lineClipped = true;
        else delete result.lineClipped;
        const last = /^([0-9]+): /.exec(page.slice(page.lastIndexOf("\n") + 1));
        if (last && typeof result.totalLines === "number") {
          const end = Number(last[1]);
          if (end < result.totalLines) result.nextOffset = end + 1;
          else delete result.nextOffset;
          const ref = typeof result.ref === "string" ? parseLineRef(result.ref) : undefined;
          if (ref) result.ref = formatLineRef({ ...ref, end });
        }
        text = JSON.stringify(result);
        continue;
      }
      if (Array.isArray(item)) {
        best.owner[best.key] = item.slice(0, kept);
        // The model is told how many elements it does not see, e.g. "matchesOmitted": 312.
        if (!Array.isArray(best.owner)) {
          const counter = `${best.key}Omitted`;
          const before = best.owner[counter];
          best.owner[counter] = (typeof before === "number" ? before : 0) + item.length - kept;
        }
      } else best.owner[best.key] = `${resultPrefix(String(item), kept, tokens)}\n[truncated]`;
      if (typeof result.ref === "string" && typeof result.text === "string") {
        const ref = parseLineRef(result.ref);
        const last = [...result.text.matchAll(/(?:^|\n)(\d+): /g)].at(-1);
        if (ref && last) result.ref = formatLineRef({ ...ref, end: Number(last[1]) });
      }
      text = JSON.stringify(result);
    }
    if (text.length > limit) text = '{"truncated":true,"isError":true,"error":"Narrow the request."}';
  }
  return { text, truncated };
}

/** The stable refusal of an analysis tool's arguments, with the argument and its problem named. */
