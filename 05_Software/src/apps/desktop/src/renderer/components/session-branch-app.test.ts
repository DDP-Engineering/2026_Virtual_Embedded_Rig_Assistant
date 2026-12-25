// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { type SessionSummary, veraError, type WorkbenchSnapshot } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../App.js";
import { api } from "../api/index.js";
import "../i18n.js";

vi.mock("../api/index.js", async () => {
  const { createMockApi } = await import("../mocks/mockApi.js");
  return { ...createMockApi(undefined, "chat"), usingMocks: true };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1, close() {} }));
URL.createObjectURL = () => "blob:thumbnail";
URL.revokeObjectURL = () => {};
HTMLCanvasElement.prototype.getContext = (() => null) as never;
HTMLCanvasElement.prototype.toDataURL = () => `data:image/png;base64,${png}`;
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFqkAAAAASUVORK5CYII=";

let root: Root;
let container: HTMLDivElement;
let bench: WorkbenchSnapshot;
let id: string;
let pasted: string;
const user = userEvent.setup();
const invoke = api.invoke.bind(api);
const settle = (ms = 30) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const snapshot = async (sessionId: string) => (await invoke("session.get", { sessionId })).snapshot;
const send = async (sessionId: string, text: string, images?: string[]) => {
  await invoke("session.send", { sessionId, text, ...(images && { images }) });
  await vi.waitFor(async () => expect((await snapshot(sessionId)).activeTurnId).toBeNull());
};
/** A session "Reset circuit" with two finished turns; the second message has a pasted image and one from Files. */
beforeEach(async () => {
  bench = await invoke("workbench.create", { folder: `/mock/${crypto.randomUUID()}`, name: "Rig" });
  const workbenchId = bench.config.id;
  ({ id } = await invoke("session.create", { workbenchId }));
  await invoke("session.rename", { sessionId: id, title: "Reset circuit" });
  const source = { name: "scope.png", data: png };
  ({ path: pasted } = await invoke("session.image.attach", { workbenchId, sessionId: id, source }));
  await send(id, "Check R7");
  await send(id, "And the capacitor?", [pasted, "manuals/chat-scope.png"]);
  localStorage.setItem(`vera.session.${workbenchId}`, id);
  await render();
});
async function render() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(App),
      ),
    ),
  );
  await settle();
  await open(id);
}
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => root.unmount());
  container.remove();
  await invoke("workbench.close", {});
  localStorage.clear();
});
const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const one = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = find<T>(selector);
  expect(found, selector).not.toBeNull();
  return found as T;
};
const click = async (node: HTMLElement) => {
  await act(async () => user.click(node));
  await settle();
};
const open = (sessionId: string) => click(one(`[data-session="${sessionId}"]`));
const shown = () => one(".session-heading h2").textContent;
const box = () => one<HTMLTextAreaElement>("#chat-message");
const buttons = (kind: "message" | "reply") => [
  ...container.querySelectorAll<HTMLButtonElement>(`[data-branch="${kind}"]`),
];
const branchButton = (kind: "message" | "reply", index: number) => {
  const button = buttons(kind).at(index);
  expect(button).toBeDefined();
  return button as HTMLButtonElement;
};
const sessions = () => invoke("session.list", { workbenchId: bench.config.id });
const calls = (channel: string) =>
  vi.mocked(api.invoke).mock.calls.flatMap(([name, input]) => (name === channel ? [input] : []));
/** Lets `session.branch` wait for the returned function; every other channel answers as usual. */
function hold(result: () => unknown = () => undefined) {
  let release = () => {};
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.spyOn(api, "invoke").mockImplementation((async (channel: never, input: never) => {
    if ((channel as string) !== "session.branch") return invoke(channel, input);
    await waiting;
    result();
    return invoke(channel, input);
  }) as typeof api.invoke);
  return async () => {
    release();
    await settle();
  };
}

test("branching from a message opens a session with its text and images in the box and sends nothing", async () => {
  const before = JSON.stringify(await snapshot(id));
  vi.spyOn(api, "invoke");
  await click(branchButton("message", 1));
  expect(shown()).toBe("Reset circuit (2)");
  expect(box().value).toBe("And the capacitor?");
  expect(document.activeElement).toBe(box());
  const thumbnails = () => container.querySelectorAll(".composer-attachments img");
  await vi.waitFor(() => expect(thumbnails()).toHaveLength(2));
  expect(calls("session.send")).toEqual([]);
  const branch = (await sessions()).find(({ title }) => title === "Reset circuit (2)") as SessionSummary;
  expect((await snapshot(branch.id)).items).toHaveLength(2);
  expect(JSON.stringify(await snapshot(id))).toBe(before);
  expect(container.querySelectorAll("[data-branch-origin]")).toHaveLength(1);

  await act(async () => user.type(box(), " And C4?"));
  await act(async () => user.keyboard("{Enter}"));
  await settle();
  expect(calls("session.send")).toEqual([
    { sessionId: branch.id, text: "And the capacitor? And C4?", images: [pasted, "manuals/chat-scope.png"] },
  ]);
});

test("the box takes the text and the images of the reply, not those of the conversation", async () => {
  const draft = { text: "And the capacitor C4?", images: ["manuals/chat-scope.png"] };
  vi.spyOn(api, "invoke").mockImplementation((async (channel: never, input: never) => {
    const value = await invoke(channel, input);
    return (channel as string) === "session.branch" ? { ...(value as object), draft } : value;
  }) as typeof api.invoke);
  await click(branchButton("message", 1));
  expect(box().value).toBe(draft.text);
  const images = () =>
    [...container.querySelectorAll<HTMLElement>("[data-image-attachment]")].map(
      (image) => image.dataset.imageAttachment,
    );
  await vi.waitFor(() => expect(images()).toEqual(draft.images));
});

test("branching after a reply opens an empty box, and the original keeps its draft", async () => {
  await act(async () => user.type(box(), "Unsent question"));
  await click(branchButton("reply", 0));
  expect(shown()).toBe("Reset circuit (2)");
  expect(box().value).toBe("");
  expect(document.activeElement).toBe(box());
  expect(one("[data-transcript]").textContent).not.toContain("And the capacitor?");

  const link = one<HTMLButtonElement>("[data-branch-origin] button");
  expect(link.textContent).toBe("Reset circuit");
  link.focus();
  await act(async () => user.keyboard("{Enter}"));
  await settle();
  expect(shown()).toBe("Reset circuit");
  expect(box().value).toBe("Unsent question");

  await click(branchButton("reply", -1));
  expect(shown()).toBe("Reset circuit (3)");
  expect(one("[data-transcript]").textContent).toContain("And the capacitor?");
  await act(async () => invoke("session.delete", { sessionId: id }));
  await vi.waitFor(() => expect(find("[data-branch-origin] button")).toBeNull(), { timeout: 4000 });
  expect(one("[data-branch-origin]").textContent).toContain("Reset circuit");
}, 15_000);

test("a running turn of the original goes on after a branch", async () => {
  await act(async () => invoke("session.send", { sessionId: id, text: "edit notes" }));
  await vi.waitFor(async () => expect((await snapshot(id)).status).toBe("awaiting_approval"));
  await settle();
  const { activeTurnId } = await snapshot(id);
  expect(buttons("reply")).toHaveLength(2);
  await click(branchButton("message", 2));
  expect(shown()).toBe("Reset circuit (2)");
  expect(box().value).toBe("edit notes");
  expect(await snapshot(id)).toMatchObject({ status: "awaiting_approval", activeTurnId });
});

test("two quick clicks create one branch, and the button shows progress until then", async () => {
  const release = hold();
  const button = branchButton("message", 0);
  await act(async () => user.dblClick(button));
  button.focus();
  await act(async () => user.keyboard("{Enter}"));
  expect(calls("session.branch")).toEqual([
    { sessionId: id, beforeTurnId: (await snapshot(id)).turns[0]?.turnId, takeMessage: true },
  ]);
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(document.activeElement).toBe(button);
  expect(branchButton("reply", 0).getAttribute("aria-disabled")).toBe("true");
  expect(shown()).toBe("Reset circuit");
  await release();
  expect(shown()).toBe("Reset circuit (2)");
  expect(await sessions()).toHaveLength(2);
});

test("a held Enter key opens a branch and does not send its message", async () => {
  vi.spyOn(api, "invoke");
  branchButton("message", 0).focus();
  await act(async () => user.keyboard("{Enter>}"));
  await settle();
  expect(document.activeElement).toBe(box());
  expect(box().value).toBe("Check R7");
  const held = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
  await act(async () => box().dispatchEvent(held));
  await settle();
  expect(calls("session.send")).toEqual([]);
  expect(box().value).toBe("Check R7");
  await act(async () => user.keyboard("{/Enter}{Enter}"));
  await settle();
  expect(calls("session.send")).toHaveLength(1);
});

test.each([
  ["BUSY", veraError("BUSY"), "The application is busy."],
  ["an ordinary system error", veraError("INTERNAL"), "An internal application error occurred. Retry."],
])("%s is shown as a session error and the original stays open", async (_name, error, text) => {
  await act(async () => user.type(box(), "Unsent question"));
  const release = hold(() => {
    throw error;
  });
  const button = branchButton("message", 1);
  await click(button);
  await release();
  expect(one('#sidebar [role="alert"]').textContent).toContain(text);
  expect(shown()).toBe("Reset circuit");
  expect(box().value).toBe("Unsent question");
  expect(await sessions()).toHaveLength(1);
  vi.restoreAllMocks();
  await click(button);
  expect(shown()).toBe("Reset circuit (2)");
  expect(find('#sidebar [role="alert"]')).toBeNull();
});

test("a finished branch asks before it replaces an unsaved scheduled task", async () => {
  for (const [answer, number] of [
    ["cancel", 2],
    ["accept", 3],
  ] as const) {
    const release = hold();
    await click(branchButton("message", 0));
    await click(one('[data-action="schedule-nav"]'));
    await click(one('[data-action="new-task"]'));
    await act(async () => user.type(one('[data-task-field="name"]'), "Smoke test"));
    await release();
    await click(one(`[data-confirmation-${answer}]`));
    vi.restoreAllMocks();
    const branch = (await sessions()).find(({ title }) => title === `Reset circuit (${number})`);
    expect(branch).toBeDefined();
    if (answer === "accept") break;
    expect(one<HTMLInputElement>('[data-task-field="name"]').value).toBe("Smoke test");
    await click(one('[data-action="schedule-nav"]'));
    await open(branch?.id as string);
    await click(one("[data-confirmation-accept]"));
    expect(box().value).toBe("Check R7");
    await open(id);
  }
  expect(find(".schedule-page")).toBeNull();
  expect(shown()).toBe("Reset circuit (3)");
});

test("a finished branch asks before it leaves unsaved settings", async () => {
  const release = hold();
  await click(branchButton("message", 0));
  await click(one('#sidebar [data-i18n="nav.settings"]'));
  const theme = await vi.waitFor(
    () => one<HTMLSelectElement>('[data-settings-section="appearance"] select'),
    { timeout: 4000 },
  );
  const changed = theme.options[theme.selectedIndex === 0 ? 1 : 0]?.value ?? "";
  await act(async () => user.selectOptions(theme, changed));
  await release();
  await click(one("[data-confirmation-cancel]"));
  expect(one<HTMLSelectElement>('[data-settings-section="appearance"] select').value).toBe(changed);
  await click(one('[data-action="leave-settings"]'));
  await click(one("[data-confirmation-accept]"));
  await open((await sessions()).find(({ title }) => title === "Reset circuit (2)")?.id as string);
  expect(shown()).toBe("Reset circuit (2)");
  expect(box().value).toBe("Check R7");
}, 15_000);

test.each([
  ["Scheduled tasks", '[data-action="schedule-nav"]'],
  ["Settings", '#sidebar [data-i18n="nav.settings"]'],
])("a finished branch leaves %s without a question when nothing is unsaved", async (_name, page) => {
  const release = hold();
  await click(branchButton("reply", 0));
  await click(one(page));
  await vi.waitFor(() => expect(find(".schedule-page") ?? find("[data-settings-section]")).not.toBeNull(), {
    timeout: 4000,
  });
  await release();
  expect(find("[data-confirmation]")).toBeNull();
  expect(find(".schedule-page")).toBeNull();
  expect(find("[data-settings-section]")).toBeNull();
  expect(shown()).toBe("Reset circuit (2)");
});

test("an archived session can be branched; a delegated child session and a read-only workbench cannot", async () => {
  await act(async () => invoke("session.archive.set", { sessionId: id, archived: true }));
  await vi.waitFor(() => expect(box().disabled).toBe(true), { timeout: 4000 });
  await click(branchButton("message", 1));
  expect(shown()).toBe("Reset circuit (2)");
  await vi.waitFor(() => expect(box().disabled).toBe(false));
  expect(box().value).toBe("And the capacitor?");

  vi.spyOn(api, "invoke").mockImplementation((async (channel: never, input: never) => {
    const value = await invoke(channel, input);
    if ((channel as string) === "workbench.config.get") return { ...(value as object), readOnly: true };
    if ((channel as string) !== "session.list") return value;
    return (value as SessionSummary[]).map((row) =>
      row.id === id ? row : { ...row, delegation: { parentSessionId: id, turnId: "t", status: "completed" } },
    );
  }) as typeof api.invoke);
  await act(async () => root.unmount());
  container.remove();
  await render();
  expect(buttons("message").map((button) => button.disabled)).toEqual([true, true]);
  expect(buttons("reply").map((button) => button.disabled)).toEqual([true, true]);
  await open((await sessions()).find((row) => row.id !== id)?.id as string);
  expect(shown()).toBe("Reset circuit (2)");
  expect(container.querySelectorAll("[data-branch]")).toHaveLength(0);
});
