// @vitest-environment jsdom

import userEvent from "@testing-library/user-event";
import { applySessionEvent, emptySessionState, type SessionEvent, type SessionState } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import i18n from "../../i18n.js";
import type { Branching } from "./branch-button.js";
import { Transcript } from "./transcript.js";
import { streamingBlocks } from "./transcript-projection.js";

const renders = vi.hoisted(() => new Map<string, number>());
const buttonRows = vi.hoisted(() => new Map<string, number>());
vi.mock("./markdown.js", async () => {
  const { memo } = await import("react");
  return {
    Markdown: memo(({ text }: { text: string }) => {
      renders.set(text, (renders.get(text) ?? 0) + 1);
      return createElement("div", { className: "markdown" }, text);
    }),
  };
});
/** Counts the redraws of the message rows with a branch button: the button's own state does not redraw this. */
vi.mock("./branch-button.js", async (original) => {
  const { BranchButton, ...rest } = await original<typeof import("./branch-button.js")>();
  return {
    ...rest,
    BranchButton: (props: Parameters<typeof BranchButton>[0]) => {
      buttonRows.set(props.text, (buttonRows.get(props.text) ?? 0) + 1);
      return createElement(BranchButton, props);
    },
  };
});
vi.mock("../../api/index.js", () => ({ api: { invoke: vi.fn().mockResolvedValue({}) } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

let root: Root;
let container: HTMLDivElement;
const retry = () => {};
const reasoning = {};
beforeEach(async () => {
  await i18n.changeLanguage("en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  renders.clear();
  buttonRows.clear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
async function render(
  state: SessionState,
  updates: Record<string, string> = {},
  search = "",
  branching?: Branching,
) {
  await act(async () =>
    root.render(
      createElement(Transcript, {
        state,
        detail: "verbose",
        reasoning,
        updates,
        retry,
        search,
        sessionId: "session",
        branching,
      }),
    ),
  );
}

it("builds collapsed tool details only when opened, keeping aria-controls resolvable", async () => {
  const state = emptySessionState();
  state.items.push({
    kind: "tool",
    id: "call",
    turnId: "turn",
    name: "read",
    args: { path: "board-notes.txt" },
    status: "ok",
    preview: "very large preview body",
  });
  await render(state);
  const toggle = container.querySelector<HTMLButtonElement>("[data-tool-row] button") as HTMLButtonElement;
  const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
  expect(panel?.hidden).toBe(true);
  expect(panel?.childElementCount).toBe(0);
  expect(container.textContent).not.toContain("very large preview body");
  toggle.focus();
  await act(async () => userEvent.setup().keyboard("{Enter}"));
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(panel?.hidden).toBe(false);
  expect(panel?.textContent).toContain("very large preview body");
  await act(async () => container.querySelector<HTMLButtonElement>(".tool-technical > button")?.click());
  expect(panel?.textContent).toContain('"path": "board-notes.txt"');
  toggle.focus();
  await act(async () => userEvent.setup().keyboard(" "));
  expect(panel?.hidden).toBe(true);
  expect(container.textContent).not.toContain("very large preview body");
});

it("caps the collapsed tool title argument summary", async () => {
  const state = emptySessionState();
  state.items.push({
    kind: "tool",
    id: "call",
    turnId: "turn",
    name: "write",
    args: { text: "x".repeat(100_000) },
    status: "running",
  });
  await render(state);
  const toggle = container.querySelector("[data-tool-row] button");
  expect(toggle?.textContent?.length).toBeLessThan(200);
});

it("a live delta to a 200-item transcript re-renders only the touched message row", async () => {
  let state = emptySessionState();
  for (let i = 0; i < 100; i++)
    state.items.push(
      { kind: "user", id: `u${i}`, text: `question ${i}` },
      {
        kind: "assistant",
        id: `a${i}`,
        turnId: `t${i}`,
        text: `answer ${i}`,
        streaming: i === 99,
        citations: [],
      },
    );
  await render(state, {}, "answer");
  expect(renders.size).toBe(200);
  expect(container.querySelectorAll("[data-search-match=true]")).toHaveLength(100);
  renders.clear();
  state = applySessionEvent(state, { type: "message.delta", messageId: "a99", text: " more" });
  await render(state, {}, "answer");
  expect([...renders.entries()]).toEqual([["answer 99 more", 1]]);
  expect(container.querySelectorAll("[data-search-match=true]")).toHaveLength(100);
});
it("redraws no message row with a branch button for streamed text or a running session operation", async () => {
  const turn = (i: number): SessionEvent[] => [
    { type: "message.user", messageId: `u${i}`, text: `question ${i}` },
    { type: "turn.started", turnId: `t${i}`, messageId: `u${i}`, history: i * 2 },
    { type: "message.delta", messageId: `a${i}`, text: `answer ${i}` },
  ];
  const end = (i: number): SessionEvent[] => [
    { type: "message.done", messageId: `a${i}`, text: `answer ${i}`, citations: [] },
    { type: "turn.done", turnId: `t${i}`, stopReason: "end" },
  ];
  let state = emptySessionState();
  for (let i = 0; i < 99; i++) state = [...turn(i), ...end(i)].reduce(applySessionEvent, state);
  state = turn(99).reduce(applySessionEvent, state);
  const branching = { create: async () => true, disabled: false, busy: false };
  await render(state, {}, "e", branching);
  expect(container.querySelectorAll("[data-branch]")).toHaveLength(199);
  buttonRows.clear();
  renders.clear();
  state = applySessionEvent(state, { type: "message.delta", messageId: "a99", text: " more" });
  await render(state, {}, "e", branching);
  expect([...renders.entries()]).toEqual([["answer 99 more", 1]]);
  expect(buttonRows.size).toBe(0);
  await render(state, {}, "e", { ...branching, busy: true });
  expect(container.querySelectorAll("[data-branch][aria-disabled=true]")).toHaveLength(199);
  expect(buttonRows.size).toBe(0);
  state = end(99).reduce(applySessionEvent, state);
  await render(state, {}, "e", branching);
  expect([...buttonRows.keys()]).toEqual(["answer 99"]);
});
it("re-parses only the growing last block of a streaming answer", async () => {
  expect(streamingBlocks("One\n\n\nTwo\n```c\nx\n\ny\n```\n\nTail")).toEqual([
    "One",
    "Two\n```c\nx\n\ny\n```",
    "Tail",
  ]);
  expect(streamingBlocks("Steps:\n1. One\n\n2. Two\n\n   more\n\n- Three\n\nAfter\n\n- New")).toEqual([
    "Steps:\n1. One\n\n2. Two\n\n   more\n\n- Three",
    "After",
    "- New",
  ]);
  let state = emptySessionState();
  state = applySessionEvent(state, { type: "message.delta", messageId: "live", text: "First block\n\nSec" });
  await render(state);
  expect([...renders.keys()]).toEqual(["First block", "Sec"]);
  renders.clear();
  state = applySessionEvent(state, { type: "message.delta", messageId: "live", text: "ond\n\nThird" });
  await render(state);
  expect([...renders.entries()]).toEqual([
    ["Second", 1],
    ["Third", 1],
  ]);
  renders.clear();
  state = applySessionEvent(state, { type: "message.done", messageId: "live", text: "Final", citations: [] });
  await render(state);
  expect([...renders.entries()]).toEqual([["Final", 1]]);
});
