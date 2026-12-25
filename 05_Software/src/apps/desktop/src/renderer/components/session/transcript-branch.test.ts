// @vitest-environment jsdom

import userEvent from "@testing-library/user-event";
import {
  applySessionEvent,
  type ChatDetail,
  emptySessionState,
  foldSessionEvents,
  type SessionEvent,
} from "@vera/shared";
import { act, createElement, use } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import i18n from "../../i18n.js";
import { Transcript } from "./transcript.js";

vi.mock("../../api/index.js", () => ({ api: { invoke: vi.fn().mockResolvedValue({}) } }));
/** While set, new message texts wait, so that React has rendered more rows than it shows. */
let waiting: Promise<void> | undefined;
vi.mock("./markdown.js", async (load) => {
  const actual = await load<typeof import("./markdown.js")>();
  const { memo } = await import("react");
  return {
    ...actual,
    Markdown: memo((props: Parameters<typeof actual.Markdown>[0]) => {
      if (waiting) use(waiting);
      return createElement(actual.Markdown, props);
    }),
  };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const original = "ses_00000000000000000000000001";
let root: Root;
let container: HTMLDivElement;
let props: Parameters<typeof Transcript>[0];
const create = vi.fn<(beforeTurnId: string | null, takeMessage: boolean) => Promise<boolean>>();
/** Each row is 100 px high, in a view of 300 px. */
function stubLayout() {
  const tops = new WeakMap<Element, number>();
  const isView = (node: Element) => node.matches("[data-transcript]");
  const rows = (view: Element) => [...(view.querySelector(".transcript-content")?.children ?? [])];
  const height = (view: Element) => rows(view).length * 100;
  const property = (name: "clientHeight" | "scrollHeight" | "scrollTop") =>
    vi.spyOn(Element.prototype, name, "get");
  property("clientHeight").mockImplementation(function (this: Element) {
    return isView(this) ? 300 : 0;
  });
  property("scrollHeight").mockImplementation(function (this: Element) {
    return isView(this) ? height(this) : 0;
  });
  property("scrollTop").mockImplementation(function (this: Element) {
    return tops.get(this) ?? 0;
  });
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (this: Element, value: number) {
    tops.set(this, Math.max(0, Math.min(value, height(this) - 300)));
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const view = this.closest("[data-transcript]");
    const index = view && !isView(this) ? rows(view).findIndex((row) => row.contains(this)) : -1;
    const top = index < 0 ? 0 : index * 100 - (view?.scrollTop ?? 0);
    const height = index < 0 ? 300 : 100;
    return { top, bottom: top + height, height, left: 0, right: 100, width: 100 } as DOMRect;
  });
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  create.mockReset().mockResolvedValue(true);
  props = {
    state: emptySessionState(),
    reasoning: {},
    updates: {},
    retry: () => {},
    search: "",
    sessionId: "session",
    branching: { create, disabled: false, busy: false },
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const render = (patch: Partial<typeof props>) => {
  props = { ...props, ...patch };
  return act(async () => root.render(createElement(Transcript, props)));
};
const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("[data-branch]")];
const names = () => buttons().map((button) => button.getAttribute("aria-label"));
const line = () => container.querySelector<HTMLElement>("[data-branch-origin]");

const user = (messageId: string, text = messageId): SessionEvent => ({
  type: "message.user",
  messageId,
  text,
});
const reply = (messageId: string, text = messageId): SessionEvent => ({
  type: "message.done",
  messageId,
  text,
  citations: [],
});
const started = (turnId: string, messageId: string, history?: number): SessionEvent => ({
  type: "turn.started",
  turnId,
  messageId,
  ...(history !== undefined && { history }),
});
const done = (turnId: string, stopReason: "end" | "error" | "aborted" = "end"): SessionEvent => ({
  type: "turn.done",
  turnId,
  stopReason,
});
const turn = (number: number, ...events: SessionEvent[]) => [
  user(`question ${number}`),
  started(`t${number}`, `question ${number}`, number),
  ...events,
  done(`t${number}`),
];

it("offers a branch before the messages that start a branchable turn, with their message", async () => {
  const state = foldSessionEvents([
    user("imported"),
    reply("imported reply"),
    ...turn(1, reply("answer 1")),
    user("old"),
    started("told", "old"),
    done("told"),
    {
      type: "message.user",
      messageId: "parent",
      text: "parent",
      parentSessionId: original,
    } as SessionEvent,
    started("tparent", "parent", 3),
    done("tparent"),
    ...turn(2, { type: "message.queued", messageId: "waiting", text: "waiting", timestamp: 1 }),
  ]);
  const review = structuredClone(state);
  const plan = review.items.find((item) => item.id === "question 2");
  if (plan?.kind === "user") plan.reviewId = "review";
  await render({ state });
  expect(names().filter((name) => name?.startsWith("Branch from here"))).toEqual([
    "Branch from here: question 1",
    "Branch from here: question 2",
  ]);
  await render({ state: review });
  expect(names().filter((name) => name?.startsWith("Branch from here"))).toEqual([
    "Branch from here: question 1",
  ]);
  await act(async () =>
    userEvent.click(buttons().find((b) => b.dataset.branch === "message") as HTMLElement),
  );
  expect(create.mock.calls).toEqual([["t1", true]]);
});

it("offers a branch after the last reply of a finished turn", async () => {
  const events = [
    user("imported"),
    reply("imported reply"),
    ...turn(1, reply("first step"), reply("answer 1"), reply("empty", "")),
    ...turn(2),
    ...turn(3, reply("answer 3")),
    user("old"),
    started("told", "old"),
    reply("answer old"),
    done("told"),
    user("question 4"),
    started("t4", "question 4", 9),
    reply("answer 4"),
  ];
  const replies = () => names().filter((name) => name?.startsWith("Branch after this reply"));
  await render({ state: foldSessionEvents(events) });
  // Turn 2 has no reply, the turn after "answer 3" has no history position, and turn 4 still runs.
  expect(replies()).toEqual([
    "Branch after this reply: imported reply",
    "Branch after this reply: answer 1",
    "Branch after this reply: answer old",
  ]);
  await render({ state: foldSessionEvents([...events, done("t4", "aborted")]) });
  expect(replies().at(-1)).toBe("Branch after this reply: answer 4");
  const clicks = buttons().filter((button) => button.dataset.branch === "reply");
  for (const button of clicks) await act(async () => userEvent.click(button));
  expect(create.mock.calls).toEqual([
    ["t1", false],
    ["t2", false],
    ["t4", false],
    [null, false],
  ]);
});

it("offers no branch after a reply when the next turn has none, also in turns recorded without their message", async () => {
  const old = (number: number, ...events: SessionEvent[]): SessionEvent[] => [
    user(`old question ${number}`),
    { type: "turn.started", turnId: `old ${number}` },
    ...events,
    done(`old ${number}`),
  ];
  const events = [...old(1, reply("old answer 1")), ...old(2)];
  await render({ state: foldSessionEvents(events) });
  expect(names()).toEqual([]);
  await render({ state: foldSessionEvents([...events, ...old(3, reply("old answer 3"))]) });
  expect(names()).toEqual(["Branch after this reply: old answer 3"]);
  await render({ state: foldSessionEvents([...events, ...turn(3, reply("answer 3"))]) });
  expect(names()).toEqual(["Branch from here: question 3", "Branch after this reply: answer 3"]);
});

it("offers a branch only before the first message and after the last reply of a steered turn", async () => {
  const events = turn(
    1,
    reply("first part"),
    { type: "message.queued", messageId: "steer", text: "steer", timestamp: 1 },
    { type: "message.delivered", messageIds: ["steer"] },
    reply("second part"),
  );
  await render({ state: foldSessionEvents(events) });
  expect(names()).toEqual(["Branch from here: question 1", "Branch after this reply: second part"]);
});

it("names a button without text by its action, and shows none without a branch action", async () => {
  const long = `Why does   the reset\nline stay low ${"after power up ".repeat(20)}`;
  await render({
    state: foldSessionEvents([
      user("empty", ""),
      started("t1", "empty", 0),
      done("t1"),
      user("long", long),
      started("t2", "long", 1),
      done("t2"),
    ]),
  });
  expect(names()[0]).toBe("Branch from here");
  expect(names()[1]).toMatch(/^Branch from here: Why does the reset line stay low after .*…$/);
  expect(buttons().map((button) => button.title)).toEqual(["Branch from here", "Branch from here"]);
  await render({ branching: undefined });
  expect(buttons()).toEqual([]);
});

it("disables the buttons in a read-only workbench and keeps their focus while an operation runs", async () => {
  const branching = { create, disabled: false, busy: false };
  await render({ state: foldSessionEvents(turn(1, reply("answer 1"))), disabled: true });
  expect(buttons().map((button) => button.disabled)).toEqual([false, false]);
  const [first] = buttons();
  first?.focus();
  await render({ branching: { ...branching, busy: true } });
  expect(document.activeElement).toBe(first);
  expect(buttons().map((button) => button.getAttribute("aria-disabled"))).toEqual(["true", "true"]);
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(create).not.toHaveBeenCalled();
  await render({ branching: { ...branching, disabled: true } });
  expect(buttons().map((button) => button.disabled)).toEqual([true, true]);
  await act(async () => userEvent.click(first as HTMLElement));
  expect(create).not.toHaveBeenCalled();
});

it("shows progress on the used button and ignores the second click of a double click", async () => {
  let finish = (_opened: boolean) => {};
  create.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
  await render({ state: foldSessionEvents(turn(1, reply("answer 1"))) });
  const [message, answer] = buttons();
  await act(async () => message?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 })));
  expect(create).not.toHaveBeenCalled();
  message?.focus();
  await act(async () => userEvent.keyboard(" "));
  expect(create.mock.calls).toEqual([["t1", true]]);
  expect(message?.getAttribute("aria-busy")).toBe("true");
  expect(answer?.hasAttribute("aria-busy")).toBe(false);
  const status = () =>
    [...container.querySelectorAll("[data-branch-status]")].map((node) => node.textContent);
  expect(status()).toEqual(["Creating the branch…"]);
  await act(async () => finish(false));
  expect(message?.hasAttribute("aria-busy")).toBe(false);
  expect(status()).toEqual([]);
});

const branched = (title = "Reset circuit"): SessionEvent => ({
  type: "session.branched",
  sessionId: original,
  title,
  cacheKey: original,
});
const rowsAround = () => {
  const node = line();
  return [node?.previousElementSibling?.textContent ?? null, node?.nextElementSibling?.textContent ?? null];
};

it("draws one dividing line where the branch begins, at every detail level", async () => {
  const tool = (callId: string): SessionEvent[] => [
    { type: "tool.started", callId, name: "read", args: { path: "board.txt" } },
    { type: "tool.done", callId, ok: true, summary: "2 lines", durationMs: 1 },
  ];
  const copied = [user("question 1"), started("t1", "question 1", 0), reply("answer 1"), ...tool("c1")];
  const hidden = [...copied, reply("hidden", ""), done("t1"), branched()];
  const after = [user("question 2"), started("t2", "question 2", 2), ...tool("c2"), done("t2")];
  for (const detail of ["minimal", "normal", "verbose"] satisfies ChatDetail[]) {
    await render({ detail, state: foldSessionEvents(hidden) });
    expect(container.querySelectorAll("[data-branch-origin]")).toHaveLength(1);
    expect(rowsAround()[1]).toBeNull();
    expect(line()?.textContent).toBe("Branched from Reset circuit. Files keep their current content.");
    await render({ state: foldSessionEvents([...hidden, ...after]) });
    expect(container.querySelectorAll("[data-branch-origin]")).toHaveLength(1);
    expect(rowsAround()[1]).toContain("question 2");
  }
  const live = foldSessionEvents([...copied.slice(0, 2), done("t1"), branched(), ...tool("c3")]);
  await render({ detail: "normal", state: live });
  expect(rowsAround()[0]).toContain("question 1");
  await render({ state: foldSessionEvents([branched("")]) });
  expect(rowsAround()).toEqual([null, "Start by sending a message."]);
  expect(line()?.textContent).toBe("Branched from Untitled session. Files keep their current content.");
  await render({ state: applySessionEvent(foldSessionEvents([branched()]), user("question 1")) });
  expect(rowsAround()[0]).toBeNull();
  expect(rowsAround()[1]).toContain("question 1");
  await render({ state: foldSessionEvents(copied) });
  expect(line()).toBeNull();
});

it("links the original where it still exists, in every language", async () => {
  const openOriginal = vi.fn();
  const state = foldSessionEvents([...turn(1, reply("answer 1")), branched("R7 {{title}} $& <b>")]);
  await render({ state, openOriginal });
  const link = () => line()?.querySelector("button");
  expect(link()?.textContent).toBe("R7 {{title}} $& <b>");
  await act(async () => userEvent.click(link() as HTMLElement));
  link()?.focus();
  await act(async () => userEvent.keyboard("{Enter}"));
  expect(openOriginal).toHaveBeenCalledTimes(2);
  for (const language of ["ro", "de", "fr"]) {
    await act(async () => i18n.changeLanguage(language));
    expect(line()?.textContent).toMatch(/^\p{Lu}.+ R7 \{\{title\}\} \$& <b>\. \p{Lu}.+\.$/u);
    expect(link()?.textContent).toBe("R7 {{title}} $& <b>");
  }
  await act(async () => i18n.changeLanguage("en"));
  await render({ openOriginal: undefined });
  expect(link()).toBeNull();
  expect(line()?.textContent).toBe("Branched from R7 {{title}} $& <b>. Files keep their current content.");
});

it("keeps the dividing line out of the search and the message navigator", async () => {
  stubLayout();
  onTestFinished(() => void vi.restoreAllMocks());
  const state = foldSessionEvents([...turn(1, reply("answer 1")), branched("question"), ...turn(2)]);
  await render({ state, search: "Branched" });
  expect(container.querySelectorAll("[data-search-match]")).toHaveLength(0);
  await render({ search: "question" });
  expect(container.querySelectorAll("[data-search-match]")).toHaveLength(2);
  expect(line()?.closest("[data-message-kind]")).toBeNull();
  await vi.waitFor(() =>
    expect(
      [...container.querySelectorAll("[role=toolbar] > button")].map((marker) =>
        marker.getAttribute("aria-label"),
      ),
    ).toEqual(["Message 1", "Message 2"]),
  );
});

describe("the place of the reader", () => {
  const turns = Array.from({ length: 80 }, (_, index) => turn(index + 1, reply(`answer ${index + 1}`)));
  const state = foldSessionEvents(turns.flat());
  const view = () => container.querySelector("[data-transcript]") as HTMLElement;
  const row = (text: string) =>
    [...container.querySelectorAll<HTMLElement>("[data-message-kind]")].find((node) =>
      node.textContent?.endsWith(text),
    );
  const topOf = (text: string) => row(text)?.getBoundingClientRect().top;
  const atEnd = () => view().scrollTop === view().scrollHeight - 300;
  const mountAll = async () => {
    while (!row("question 1")) await act(async () => vi.runAllTimers());
  };
  const leave = () => act(async () => root.render(null));
  const reopen = async () => {
    await leave();
    await render({ state });
  };
  const scrollTo = (text: string, below: number) =>
    act(async () => {
      view().scrollTop += (topOf(text) ?? 0) + below;
      view().dispatchEvent(new Event("scroll", { bubbles: true }));
    });
  const branch = (text: string) =>
    act(async () => row(text)?.querySelector<HTMLButtonElement>("[data-branch]")?.click());
  beforeEach(async () => {
    stubLayout();
    vi.useFakeTimers();
    await render({ state });
  });
  afterEach(async () => {
    waiting = undefined;
    await leave();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is shown once after branching; otherwise the session opens at its end", async () => {
    await mountAll();
    expect(atEnd()).toBe(true);
    await scrollTo("question 7", 30);
    expect(atEnd()).toBe(false);
    await branch("question 7");
    expect(create).toHaveBeenLastCalledWith("t7", true);
    await reopen();
    expect(topOf("question 7")).toBe(-30);
    await reopen();
    expect(atEnd()).toBe(true);

    await branch("answer 80");
    await reopen();
    expect(atEnd()).toBe(true);

    create.mockResolvedValue(false);
    await mountAll();
    await scrollTo("question 7", 30);
    await branch("question 7");
    await reopen();
    expect(atEnd()).toBe(true);
  });

  it("is kept when the conversation is shown again before the branch opens", async () => {
    let finish = (_opened: boolean) => {};
    create.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await mountAll();
    await scrollTo("question 7", 30);
    await branch("question 7");
    await reopen();
    expect(atEnd()).toBe(true);
    await act(async () => finish(true));
    await reopen();
    expect(topOf("question 7")).toBe(-30);
  });

  it("is the row in view while older rows are being mounted", async () => {
    let resume = () => {};
    waiting = new Promise((resolve) => {
      resume = resolve;
    });
    const mounted = container.querySelectorAll("[data-message-kind]").length;
    await act(async () => vi.runAllTimers());
    expect(container.querySelectorAll("[data-message-kind]")).toHaveLength(mounted);
    await scrollTo("question 75", 30);
    await branch("question 75");
    await act(async () => resume());
    await reopen();
    expect(topOf("question 75")).toBe(-30);
  });
});
