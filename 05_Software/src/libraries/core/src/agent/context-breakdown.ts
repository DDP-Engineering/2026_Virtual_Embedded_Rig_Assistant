import type { Message } from "@earendil-works/pi-ai";
import type { ContextBreakdown, ContextCategory } from "@vera/shared";
import { derivedHistoryHeader } from "./compaction.js";
import { type ContextInput, estimatedImageTokens } from "./context.js";
import { imagePaths } from "./message-images.js";
import type { PromptSection, PromptSectionKind } from "./prompt.js";

const sectionCategory: Record<PromptSectionKind, ContextCategory> = {
  rules: "system",
  bypass: "system",
  workbench: "workbench",
  skills: "skills",
  programs: "programs",
  environment: "environment",
  machine: "environment",
};
const toolGroups: Record<string, ContextCategory> = {
  read: "files",
  read_doc: "files",
  list: "files",
  glob: "files",
  grep: "files",
  write: "files",
  edit: "files",
  view_image: "files",
  search_docs: "search",
  memory_search: "search",
  run_command: "shell",
  program_output: "shell",
  program_stop: "shell",
  run_program: "shell",
};
function toolCategory(name: string): ContextCategory {
  return toolGroups[name] ?? (name.startsWith("web_") || name.startsWith("browser") ? "web" : "otherTools");
}
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");

function messageCategory(message: Message): ContextCategory {
  if (message.role === "assistant") return "assistant";
  if (message.role === "toolResult") return toolCategory(message.toolName);
  const first = typeof message.content === "string" ? message.content : message.content[0];
  const text = typeof first === "string" ? first : first?.type === "text" ? first.text : "";
  return text.startsWith(derivedHistoryHeader) ? "checkpoint" : "user";
}

/**
 * Split a request's counted context into categories (REQ-FUNC-d1ba52d3). Each part is sized like the
 * conservative counter sizes it (UTF-8 JSON bytes plus framing, a fixed estimate per image), then the
 * sizes are scaled so the categories add up exactly to `totalTokens`, the request's own count.
 */
export function contextBreakdown(
  input: ContextInput,
  sections: readonly PromptSection[] | undefined,
  totalTokens: number,
  vision = true,
): ContextBreakdown {
  const raw = new Map<ContextCategory, number>();
  const add = (category: ContextCategory, size: number) => {
    if (size > 0) raw.set(category, (raw.get(category) ?? 0) + size);
  };

  // The system prompt and the request framing; text outside every section is role wording.
  let covered = 0;
  for (const section of sections ?? []) {
    if (section.start < covered || section.end > input.system.length) continue;
    add("system", bytes(input.system.slice(covered, section.start)));
    add(sectionCategory[section.kind], bytes(input.system.slice(section.start, section.end)));
    covered = section.end;
  }
  add("system", bytes(input.system.slice(covered)) + 32 + 16);

  for (const tool of input.tools) add("tools", bytes(tool) + 32);

  for (const message of input.messages) {
    const main = messageCategory(message);
    const parts = Array.isArray(message.content) ? message.content : [];
    add(
      main,
      bytes({ ...message, content: [] }) + 16 + (Array.isArray(message.content) ? parts.length * 8 : 8),
    );
    if (typeof message.content === "string") add(main, bytes(message.content));
    for (const part of parts) {
      if (part.type === "image") add("images", bytes({ ...part, data: "" }) + estimatedImageTokens);
      else if (part.type === "thinking") add("thinking", bytes(part));
      else add(main, bytes(part));
    }
    if (vision) add("images", imagePaths(message).length * estimatedImageTokens);
  }

  // Largest-remainder rounding keeps the sum equal to the counted total.
  const sum = [...raw.values()].reduce((n, size) => n + size, 0);
  if (totalTokens <= 0 || sum <= 0) return {};
  const shares = [...raw.entries()].map(([category, size]) => {
    const exact = (size / sum) * totalTokens;
    return { category, tokens: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = totalTokens - shares.reduce((n, share) => n + share.tokens, 0);
  for (const share of [...shares].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    share.tokens++;
    left--;
  }
  const breakdown: ContextBreakdown = {};
  for (const share of shares) if (share.tokens > 0) breakdown[share.category] = share.tokens;
  return breakdown;
}
