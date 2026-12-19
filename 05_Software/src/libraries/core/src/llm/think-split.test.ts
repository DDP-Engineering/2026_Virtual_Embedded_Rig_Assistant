import type { AssistantMessage } from "@earendil-works/pi-ai";
import { expect, it } from "vitest";
import { createThinkSplitter, splitInlineThinking } from "./think-split.js";

function run(deltas: string[]) {
  const splitter = createThinkSplitter();
  let text = "";
  let thinking = "";
  for (const part of [...deltas.map((delta) => splitter.push(delta)), splitter.flush()]) {
    text += part.text;
    thinking += part.thinking;
  }
  return { text, thinking };
}

// M16 of the 2026-12-19 review.
it("separates think blocks anywhere in the text, with tags split at every position", () => {
  const whole = "Intro <think>step one</think>\nmiddle <think>step two</think> end";
  for (let cut = 0; cut <= whole.length; cut++)
    expect(run([whole.slice(0, cut), whole.slice(cut)]), `cut at ${cut}`).toEqual({
      text: "Intro middle end",
      thinking: "step onestep two",
    });
  // One character at a time.
  expect(run([...whole])).toEqual({ text: "Intro middle end", thinking: "step onestep two" });
});

it("leaves text without tags, and a lone less-than sign, unchanged", () => {
  expect(run(["if (a <", " b) return <thing>;"])).toEqual({
    text: "if (a < b) return <thing>;",
    thinking: "",
  });
  expect(run(["ends with <th"])).toEqual({ text: "ends with <th", thinking: "" });
});

it("keeps an unclosed block as reasoning", () => {
  expect(run(["<think>never", " closed</thi"])).toEqual({ text: "", thinking: "never closed</thi" });
});

it("moves think content of the final message before its text and maps content indices", () => {
  const message = {
    role: "assistant",
    content: [
      { type: "text", text: "<think>plan</think>\n\nAnswer" },
      { type: "toolCall", id: "c", name: "read", arguments: {} },
    ],
  } as unknown as AssistantMessage;
  const { message: split, index } = splitInlineThinking(message);
  expect(split.content).toEqual([
    { type: "thinking", thinking: "plan" },
    { type: "text", text: "Answer" },
    { type: "toolCall", id: "c", name: "read", arguments: {} },
  ]);
  expect(index(1)).toBe(2);
  // A message without tags is returned as it is.
  const plain = { ...message, content: [{ type: "text", text: "a < b" }] } as AssistantMessage;
  expect(splitInlineThinking(plain).message).toBe(plain);
});
