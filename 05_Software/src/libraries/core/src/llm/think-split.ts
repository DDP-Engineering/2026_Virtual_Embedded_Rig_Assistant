import type { AssistantMessage } from "@earendil-works/pi-ai";

const open = "<think>";
const close = "</think>";

/**
 * Separates `<think>…</think>` from streamed reply text: a local model whose server does not move its
 * reasoning to a field of its own writes it inline, and it is shown and stored as the answer (M16).
 * A tag split across deltas is held until the next one; a block never closed is reasoning to the end.
 */
export function createThinkSplitter() {
  let inside = false;
  let pending = "";
  // The answer after a closing tag usually starts with blank lines that only separated it from the reasoning.
  let trimAnswer = false;
  const answer = (text: string) => {
    if (!trimAnswer) return text;
    const trimmed = text.trimStart();
    if (trimmed) trimAnswer = false;
    return trimmed;
  };
  return {
    push(delta: string): { text: string; thinking: string } {
      let buffer = pending + delta;
      pending = "";
      let text = "";
      let thinking = "";
      for (;;) {
        const tag = inside ? close : open;
        const at = buffer.indexOf(tag);
        if (at >= 0) {
          if (inside) thinking += buffer.slice(0, at);
          else text += answer(buffer.slice(0, at));
          inside = !inside;
          if (!inside) trimAnswer = true;
          buffer = buffer.slice(at + tag.length);
          continue;
        }
        // The longest end of the text that may still become the tag waits for the next delta.
        let keep = Math.min(tag.length - 1, buffer.length);
        while (keep > 0 && !tag.startsWith(buffer.slice(buffer.length - keep))) keep--;
        const settled = buffer.slice(0, buffer.length - keep);
        pending = buffer.slice(buffer.length - keep);
        if (inside) thinking += settled;
        else text += answer(settled);
        return { text, thinking };
      }
    },
    flush(): { text: string; thinking: string } {
      const rest = pending;
      pending = "";
      return inside ? { text: "", thinking: rest } : { text: answer(rest), thinking: "" };
    },
  };
}

/**
 * The finished message with each text block's `<think>` content moved to a thinking block before it.
 * `index` maps a content index of the original message to the same block in the new one.
 */
export function splitInlineThinking(message: AssistantMessage): {
  message: AssistantMessage;
  index: (original: number) => number;
} {
  if (!message.content.some((part) => part.type === "text" && part.text.includes(open)))
    return { message, index: (original) => original };
  const content: AssistantMessage["content"] = [];
  const positions: number[] = [];
  for (const part of message.content) {
    if (part.type !== "text" || !part.text.includes(open)) {
      positions.push(content.length);
      content.push(part);
      continue;
    }
    const splitter = createThinkSplitter();
    const first = splitter.push(part.text);
    const last = splitter.flush();
    const thinking = first.thinking + last.thinking;
    const text = first.text + last.text;
    if (thinking) content.push({ type: "thinking", thinking });
    positions.push(content.length);
    content.push({ ...part, text });
  }
  return { message: { ...message, content }, index: (original) => positions[original] ?? original };
}
