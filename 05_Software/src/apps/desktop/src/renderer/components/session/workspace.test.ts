// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import {
  type AppEvent,
  applySessionEvent,
  type DocumentIndexStatus,
  emptySessionState,
  type SessionEvent,
  type WorkbenchEvent,
} from "@vera/shared";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { App } from "../../App.js";
import { api } from "../../api/index.js";
import { useSessionEvents } from "../../hooks/use-session-events.js";
import i18n from "../../i18n.js";
import { WorkbenchNavigation } from "../workbench-navigation.js";
import { AttachmentsContext } from "./attachments.js";
import { Composer, type ComposerState } from "./composer.js";
import { Markdown } from "./markdown.js";
import { SessionInspector } from "./session-inspector.js";
import { SessionList } from "./session-list.js";
import { Transcript } from "./transcript.js";
import { SessionWorkspace } from "./workspace.js";

const appEvents = vi.hoisted(() => ({ emit: (_event: AppEvent) => {} }));
vi.mock("../../api/index.js", async () => {
  const { createMockApi } = await import("../../mocks/mockApi.js");
  const mock = createMockApi(undefined, "chat");
  appEvents.emit = mock.emitAppEvent;
  return { api: mock.api, usingMocks: true };
});
let root: Root;
let container: HTMLDivElement;
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
  this.querySelector<HTMLElement>("[autofocus]")?.focus();
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
};
async function answerConfirmation(accepted: boolean) {
  const matches = container.querySelectorAll<HTMLDialogElement>("dialog[data-confirmation][open]");
  expect(matches).toHaveLength(1);
  const target = matches[0]?.querySelector<HTMLButtonElement>(
    accepted ? "[data-confirmation-accept]" : "[data-confirmation-cancel]",
  );
  expect(target).toBeTruthy();
  await act(async () => target?.click());
  await settle();
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}
async function expandAll() {
  for (const toggle of container.querySelectorAll<HTMLButtonElement>(
    '.disclosure-toggle[aria-expanded="false"]',
  ))
    await act(async () => toggle.click());
}
function button(text: string) {
  const node = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent === text,
  );
  expect(node, text).toBeTruthy();
  return node as HTMLButtonElement;
}
async function mount(
  child: ReactElement = createElement(App),
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(QueryClientProvider, { client }, child)));
  await settle();
}
afterEach(async () => {
  vi.restoreAllMocks();
  if (root) await act(async () => root.unmount());
  container?.remove();
  await api.invoke("workbench.close", {});
  localStorage.clear();
});

test("sidebar action menus are exclusive across session and workbench triggers, with outside and Escape dismissal", async () => {
  await api.invoke("workbench.create", { folder: "/mock/exclusive-menus", name: "Menus" });
  await api.invoke("session.create", {});
  await api.invoke("session.create", {});
  await mount();
  const user = userEvent.setup();
  await vi.waitFor(() => expect(container.querySelectorAll(".session-options")).toHaveLength(2));
  const menus = [...container.querySelectorAll<HTMLDetailsElement>(".session-options")];
  const bench = container.querySelector<HTMLDetailsElement>(".workbench-menu") as HTMLDetailsElement;
  const trigger = (menu: HTMLDetailsElement) => menu.querySelector("summary") as HTMLElement;
  await act(async () => user.click(trigger(menus[0] as HTMLDetailsElement)));
  await act(async () => user.click(trigger(menus[1] as HTMLDetailsElement)));
  expect(menus[0]?.open).toBe(false);
  expect(menus[1]?.open).toBe(true);
  await act(async () => user.click(trigger(bench)));
  expect(menus[1]?.open).toBe(false);
  expect(bench.open).toBe(true);
  await act(async () => user.keyboard("{Escape}"));
  expect(bench.open).toBe(false);
  expect(document.activeElement).toBe(trigger(bench));
  await act(async () => user.click(trigger(bench)));
  expect(bench.open).toBe(true);
  await act(async () => user.click(container.querySelector("main") as HTMLElement));
  expect(bench.open).toBe(false);
});
test("Move up and Move down reorder workbenches within their pinned group and sessions, by menu and Alt+Shift+Arrow", async () => {
  for (const name of ["A", "B", "C"])
    await api.invoke("workbench.create", { folder: `/mock/order-${name}`, name: `Order ${name}` });
  await api.invoke("workbench.recent", { pin: { folder: "/mock/order-A", value: true } });
  const created: string[] = [];
  for (const title of ["First", "Second", "Third", "Stored"]) {
    const session = await api.invoke("session.create", {});
    await api.invoke("session.rename", { sessionId: session.id, title });
    created.push(session.id);
  }
  await api.invoke("session.archive.set", { sessionId: created[3] as string, archived: true });
  await mount();
  const user = userEvent.setup();
  const keys = (key: string) => user.keyboard(`{Alt>}{Shift>}{${key}}{/Shift}{/Alt}`);
  const benches = () =>
    [...container.querySelectorAll(".workbench-group-name")]
      .map((b) => (b.textContent ?? "").replace(/^📌\s*/, ""))
      .filter((n) => n.startsWith("Order "));
  const heading = (name: string) =>
    [...container.querySelectorAll<HTMLElement>(".workbench-group-heading")].find((h) =>
      h.querySelector(".workbench-group-name")?.textContent?.endsWith(name),
    ) as HTMLElement;
  const item = (scope: Element, text: string) =>
    [...scope.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text);
  const sessions = () =>
    [...container.querySelectorAll(".session-list > .session-entry [data-session] strong")].map(
      (s) => s.textContent,
    );
  const entry = (title: string) =>
    [...container.querySelectorAll<HTMLElement>(".session-entry")].find(
      (e) => e.querySelector("[data-session] strong")?.textContent === title,
    ) as HTMLElement;
  expect(benches().slice(0, 3)).toEqual(["Order A", "Order C", "Order B"]);
  expect(item(heading("Order A"), "Move up")?.disabled).toBe(true);
  expect(item(heading("Order A"), "Move down")?.disabled).toBe(true);
  expect(item(heading("Order C"), "Move up")?.disabled).toBe(true);
  const benchMenu = heading("Order C").querySelector(".workbench-menu") as HTMLDetailsElement;
  await act(async () => user.click(benchMenu.querySelector("summary") as HTMLElement));
  await act(async () => user.click(item(benchMenu, "Move down") as HTMLButtonElement));
  await settle();
  expect(benches().slice(0, 3)).toEqual(["Order A", "Order B", "Order C"]);
  expect(heading("Order C").contains(document.activeElement)).toBe(true);
  const name = heading("Order C").querySelector<HTMLButtonElement>(
    ".workbench-group-name",
  ) as HTMLButtonElement;
  name.focus();
  await act(async () => keys("ArrowUp"));
  await settle();
  expect(benches().slice(0, 3)).toEqual(["Order A", "Order C", "Order B"]);
  expect(document.activeElement?.textContent).toBe("Order C");
  expect((await api.invoke("workbench.recent", {})).map((e) => e.name).slice(0, 3)).toEqual([
    "Order C",
    "Order B",
    "Order A",
  ]);

  expect(sessions()).toEqual(["First", "Second", "Third"]);
  expect(item(entry("First"), "Move up")?.disabled).toBe(true);
  expect(item(entry("Third"), "Move down")?.disabled).toBe(true);
  expect(item(entry("Stored"), "Move up")).toBeUndefined();
  const sessionMenu = entry("Third").querySelector(".session-options") as HTMLDetailsElement;
  await act(async () => user.click(sessionMenu.querySelector("summary") as HTMLElement));
  await act(async () => user.click(item(sessionMenu, "Move up") as HTMLButtonElement));
  await settle();
  expect(sessions()).toEqual(["First", "Third", "Second"]);
  expect(entry("Third").contains(document.activeElement)).toBe(true);
  const row = entry("Third").querySelector<HTMLButtonElement>("[data-session]") as HTMLButtonElement;
  row.focus();
  await act(async () => keys("ArrowUp"));
  await settle();
  expect(sessions()).toEqual(["Third", "First", "Second"]);
  expect(document.activeElement?.getAttribute("data-session")).toBe(created[2]);
  await act(async () => keys("ArrowUp"));
  await settle();
  expect(sessions()).toEqual(["Third", "First", "Second"]);
  expect((await api.invoke("session.list", {})).map((s) => s.title)).toEqual([
    "Third",
    "First",
    "Second",
    "Stored",
  ]);
});
test("search results get no move items or shortcut, and row menu triggers take Alt+Shift+Arrow, even for a missing workbench", async () => {
  const bench = await api.invoke("workbench.create", { folder: "/mock/order-search", name: "Order search" });
  const first = await api.invoke("session.create", { workbenchId: bench.config.id });
  const second = await api.invoke("session.create", { workbenchId: bench.config.id });
  await api.invoke("session.rename", { sessionId: first.id, title: "Matching first" });
  await api.invoke("session.rename", { sessionId: second.id, title: "Matching second" });
  const user = userEvent.setup();
  const keys = (key: string) => user.keyboard(`{Alt>}{Shift>}{${key}}{/Shift}{/Alt}`);
  const move = vi.fn(async () => true);
  await mount(
    createElement(SessionList, {
      workbenchId: bench.config.id,
      sessions: [first, second],
      select: vi.fn(),
      create: vi.fn(),
      rename: vi.fn(),
      remove: vi.fn(),
      archive: vi.fn(),
      move,
      disabled: false,
    }),
  );
  const search = container.querySelector<HTMLButtonElement>(".session-search-toggle") as HTMLButtonElement;
  await act(async () => user.click(search));
  const searches = vi.spyOn(api, "invoke");
  await act(async () => user.keyboard("Matching"));
  await vi.waitFor(() =>
    expect(searches.mock.calls.filter(([name]) => name === "session.search")).toEqual([
      ["session.search", { query: "Matching", workbenchId: bench.config.id }],
    ]),
  );
  await settle();
  searches.mockRestore();
  expect(container.querySelectorAll("[data-session]")).toHaveLength(2);
  expect(container.querySelector('[data-action^="move-session"]')).toBeNull();
  (container.querySelector(`[data-session="${second.id}"]`) as HTMLButtonElement).focus();
  await act(async () => keys("ArrowUp"));
  const summary = () =>
    container
      .querySelector(`[data-session="${second.id}"]`)
      ?.closest(".session-entry")
      ?.querySelector<HTMLElement>(".session-options > summary") as HTMLElement;
  summary().focus();
  await act(async () => keys("ArrowUp"));
  expect(move).not.toHaveBeenCalled();
  await act(async () => user.click(search));
  summary().focus();
  await act(async () => keys("ArrowUp"));
  expect(move).toHaveBeenCalledWith(second.id, -1);
  await act(async () => root.unmount());
  container.remove();
  const moveBench = vi.fn(async () => true);
  const entries = [
    {
      folder: "/mock/kept",
      id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FA1",
      name: "Kept",
      lastOpened: new Date(0).toISOString(),
      missing: false,
    },
    {
      folder: "/mock/gone",
      id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FA2",
      name: "Gone",
      lastOpened: new Date(0).toISOString(),
      missing: true,
    },
  ];
  const navigation = {
    entries,
    activeId: undefined,
    disabled: false,
    settingsLoading: false,
    open: vi.fn(async () => true),
    pin: vi.fn(),
    move: moveBench,
    edit: vi.fn(),
    reveal: vi.fn(),
    remove: vi.fn(),
    children: null,
  };
  await mount(createElement(WorkbenchNavigation, navigation));
  const gone = container.querySelector(
    '[data-workbench-entry="wb_01ARZ3NDEKTSV4RRFFQ69G5FA2"]',
  ) as HTMLElement;
  expect(gone.querySelector<HTMLButtonElement>(".workbench-group-name")?.disabled).toBe(true);
  (gone.querySelector(".workbench-menu > summary") as HTMLElement).focus();
  await act(async () => keys("ArrowUp"));
  expect(moveBench).toHaveBeenCalledWith("/mock/gone", -1);
});
test("New session reuses a renamed empty session, preserves its draft and focuses the composer", async () => {
  await api.invoke("workbench.create", { folder: "/mock/reuse-empty", name: "Reuse" });
  const empty = await api.invoke("session.create", {});
  await api.invoke("session.rename", { sessionId: empty.id, title: "Named unused" });
  await mount();
  await act(async () => button("New session").click());
  await settle();
  expect(container.querySelector('[data-session][aria-current="page"]')?.getAttribute("data-session")).toBe(
    empty.id,
  );
  const editor = container.querySelector<HTMLTextAreaElement>("#chat-message") as HTMLTextAreaElement;
  expect(document.activeElement).toBe(editor);
  const user = userEvent.setup();
  await act(async () => user.type(editor, "Unsent draft"));
  await act(async () => {
    for (let i = 0; i < 15; i++) button("New session").click();
  });
  await settle();
  expect(await api.invoke("session.list", {})).toHaveLength(1);
  expect(editor.value).toBe("Unsent draft");
  expect(document.activeElement).toBe(editor);
});
test("New session guards an in-flight failure against rapid clicks and allows a successful retry", async () => {
  await api.invoke("workbench.create", { folder: "/mock/slow-new-session", name: "Slow create" });
  const archived = await api.invoke("session.create", {});
  await api.invoke("session.archive.set", { sessionId: archived.id, archived: true });
  await mount();
  const original = api.invoke.bind(api);
  let attempts = 0;
  let fail = true;
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const invoke: typeof api.invoke = async (channel, request) => {
    if (channel === "session.create") {
      attempts++;
      await gate;
      if (fail) throw { code: "BUSY", messageKey: "errors.BUSY" };
    }
    return original(channel, request);
  };
  vi.spyOn(api, "invoke").mockImplementation(invoke);
  await act(async () => {
    for (let i = 0; i < 15; i++) button("New session").click();
  });
  expect(attempts).toBe(1);
  await act(async () => release?.());
  await settle();
  expect(container.querySelector('[role="alert"]')).toBeTruthy();
  expect(button("New session").disabled).toBe(false);
  fail = false;
  await act(async () => {
    for (let i = 0; i < 15; i++) button("New session").click();
  });
  await settle();
  expect(attempts).toBe(2);
  const sessions = await original("session.list", {});
  expect(sessions).toHaveLength(2);
  expect(sessions.filter((session) => !session.archived)).toHaveLength(1);
  expect(document.activeElement?.id).toBe("chat-message");
});
test("removing the only selected session leaves New session usable without a stale composer focus request", async () => {
  await api.invoke("workbench.create", { folder: "/mock/delete-only-session", name: "Delete only" });
  const session = await api.invoke("session.create", {});
  await mount();
  await act(async () =>
    container.querySelector<HTMLButtonElement>(`[data-session="${session.id}"]`)?.click(),
  );
  await settle();
  const row = container.querySelector(`[data-session="${session.id}"]`)?.parentElement as HTMLElement;
  await act(async () => row.querySelector<HTMLElement>("summary")?.click());
  await act(async () => row.querySelector<HTMLButtonElement>('button[aria-label^="Delete"]')?.click());
  await settle();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="confirm-delete"]')?.click(),
  );
  await settle();
  expect((await api.invoke("session.list", {})).some((row) => row.id === session.id)).toBe(false);
  expect(container.querySelector('[data-action="new-session"]')).toBeTruthy();
  await act(async () => button("New session").click());
  await settle();
  expect(
    container.querySelector('[data-session][aria-current="page"]')?.getAttribute("data-session"),
  ).not.toBe(session.id);
  expect(document.activeElement?.id).toBe("chat-message");
});
test("Welcome offers workbench creation without starting a session", async () => {
  const observed = vi.spyOn(api, "invoke");
  await mount();
  expect(container.querySelector(".metadata")).toBeNull();
  expect(container.querySelector('[data-action="choose-create"]')).toBeTruthy();
  expect(container.querySelector('[data-action="create-workbench"]')).toBeTruthy();
  expect(
    observed.mock.calls.some(([channel]) => channel === "session.create" || channel === "session.send"),
  ).toBe(false);
});

test("Back from Help and Plugins reopens the same chat", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  await act(async () => button("New session").click());
  await settle();
  const active = container.querySelector('[data-session][aria-current="page"]')?.getAttribute("data-session");
  expect(active).toBeTruthy();

  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "F1" })));
  expect(container.querySelector("[data-help-view]")).toBeTruthy();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="leave-detour"]')?.click());
  expect(container.querySelector("[data-help-view]")).toBeNull();
  expect(container.querySelector("[data-transcript]")).toBeTruthy();

  const plugins = container.querySelector<HTMLButtonElement>('[data-action="plugins-nav"]');
  await act(async () => plugins?.click());
  expect(plugins?.getAttribute("aria-current")).toBe("page");
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="leave-detour"]')?.click());
  expect(plugins?.hasAttribute("aria-current")).toBe(false);
  expect(container.querySelector("[data-transcript]")).toBeTruthy();
  expect(container.querySelector('[data-session][aria-current="page"]')?.getAttribute("data-session")).toBe(
    active,
  );
});

test("an ordinary composer starts empty and accepts user text without sending automatically", async () => {
  const send = vi.fn(async () => true);
  await mount(
    createElement(Composer, {
      state: emptySessionState(),
      disabled: false,
      send,
      stop: vi.fn(),
      setModel: vi.fn(),
      setMode: vi.fn(),
    }),
  );
  const input = container.querySelector<HTMLTextAreaElement>("textarea") as HTMLTextAreaElement;
  expect(input.value).toBe("");
  expect(container.querySelector("[data-chat-working]")).toBeNull();
  await typeText(input, "My project question");
  expect(input.value).toBe("My project question");
  expect(send).not.toHaveBeenCalled();
});

test("shows elapsed wait time until the first streamed reply", async () => {
  const { config } = await api.invoke("workbench.create", { folder: "/mock/wait-time", name: "Wait time" });
  const session = await api.invoke("session.create", { workbenchId: config.id });
  const subscription = vi
    .spyOn(api, "subscribe")
    .mockImplementation((() => () => {}) as typeof api.subscribe);
  await mount(
    createElement(SessionWorkspace, {
      id: session.id,
      workbenchId: config.id,
      changed: () => {},
      readOnly: false,
    }),
  );
  const receive = subscription.mock.calls.find(([topic]) => topic === "session")?.[3];
  if (typeof receive !== "function") throw new Error("Session callback required");
  const waitTime = () => container.querySelector("[data-chat-working] [aria-hidden=true]")?.textContent;
  expect(waitTime()).toBeUndefined();
  vi.useFakeTimers({
    toFake: ["setInterval", "clearInterval", "performance", "requestAnimationFrame", "cancelAnimationFrame"],
  });
  try {
    await act(async () => receive({ type: "turn.started", turnId: "waiting-turn" }));
    expect(waitTime()).toContain("0 s");
    await act(async () => vi.advanceTimersByTime(1000));
    expect(waitTime()).toContain("1 s");
    await act(async () => {
      receive({ type: "message.delta", messageId: "reply", text: "Hello" });
      vi.advanceTimersByTime(20);
    });
    expect(waitTime()).toBeUndefined();
    expect(container.querySelector("[data-chat-working]")?.textContent).toContain("VERA is working");
  } finally {
    vi.useRealTimers();
  }
});

test("running composer accepts unchanged steering and keeps the model picker editable", async () => {
  const state = emptySessionState();
  state.activeTurnId = "turn";
  state.status = "running";
  const send = vi.fn(async () => true);
  await mount(
    createElement(Composer, {
      state,
      disabled: false,
      send,
      stop: vi.fn(),
      setModel: vi.fn(),
      setMode: vi.fn(),
    }),
  );
  const input = container.querySelector<HTMLTextAreaElement>("textarea") as HTMLTextAreaElement;
  expect(input.disabled).toBe(false);
  expect(container.querySelectorAll("[data-chat-working]")).toHaveLength(1);
  expect(container.querySelector("[data-chat-working]")?.textContent).toContain("VERA is working");
  expect(container.querySelector<HTMLSelectElement>('select[aria-label="Model"]')?.disabled).toBe(false);
  expect(button("Stop").disabled).toBe(false);
  await typeText(input, "Steer with Enter");
  await act(async () => key(input, "Enter"));
  await settle();
  await typeText(input, "Steer with Send");
  await act(async () => button("Send").click());
  await settle();
  expect(send.mock.calls).toEqual([["Steer with Enter"], ["Steer with Send"]]);
  expect(input.value).toBe("");
});

test("composer role control shows the effective role, applies it when idle and stages it during a reply", async () => {
  const original = api.invoke.bind(api);
  const roleSet = vi.fn(async (_request: unknown) => ({}));
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "session.role.set") return roleSet(request);
    if (channel === "session.reasoning.get") return { modelRef: "replay/test", options: [], selected: null };
    if (channel === "workbench.config.get") return { config: { agent: { prompt_role: "architect" } } };
    return original(channel as never, request as never);
  }) as typeof api.invoke);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const send = vi.fn(async () => true);
  const props = (state: ComposerState, extra: Partial<Parameters<typeof Composer>[0]> = {}) =>
    createElement(Composer, {
      state,
      disabled: false,
      sessionId: "ses_role",
      workbenchId: "wb_role",
      send,
      stop: vi.fn(),
      setModel: vi.fn(),
      setMode: vi.fn(),
      ...extra,
    });
  const idle: ComposerState = { mode: "ask", modelRef: null, status: "idle", activeTurnId: null };
  const role = () =>
    container.querySelector<HTMLSelectElement>("select[data-role-picker]") as HTMLSelectElement;
  const rerender = async (element: ReactElement) => {
    await act(async () => root.render(createElement(QueryClientProvider, { client }, element)));
    await settle();
  };
  const placeholder = () => container.querySelector("textarea")?.placeholder;
  await mount(props(idle), client);
  expect(role().value).toBe("architect");
  expect(placeholder()).toBe("System architect: ask about your project…");
  await rerender(props({ ...idle, promptRoles: ["tester"] }));
  expect(role().value).toBe("tester");
  expect(placeholder()).toBe("Tester: ask about your project…");
  await rerender(props({ ...idle, promptRoles: [] }));
  expect(role().value).toBe("");
  expect(placeholder()).toBe("Ask VERA about your project…");
  await act(async () => {
    role().value = "writer";
    role().dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
  expect(roleSet).toHaveBeenCalledWith({ sessionId: "ses_role", role: "writer" });

  const running: ComposerState = {
    ...idle,
    promptRoles: ["tester"],
    status: "running",
    activeTurnId: "turn",
  };
  await rerender(props(running));
  await act(async () => {
    role().value = "reviewer";
    role().dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
  expect(roleSet).toHaveBeenCalledTimes(1);
  expect(role().value).toBe("reviewer");
  await rerender(props({ ...idle, promptRoles: ["tester"] }));
  const input = container.querySelector<HTMLTextAreaElement>("textarea") as HTMLTextAreaElement;
  await typeText(input, "Review the board");
  await act(async () => button("Send").click());
  await settle();
  expect(send).toHaveBeenLastCalledWith(
    "Review the board",
    undefined,
    expect.objectContaining({ modelRef: null, role: "reviewer" }),
  );

  await rerender(props({ ...idle, promptRoles: ["tester"] }, { archived: true }));
  expect(role().disabled).toBe(true);
});

test("composer role control lists custom roles and shows the workbench's role for a deleted one (REQ-UX-b774047e, REQ-FUNC-69f5fa9e)", async () => {
  const original = api.invoke.bind(api);
  const settings = {
    customRoles: [
      {
        id: "custom.release-notes",
        name: "Release notes",
        description: "Writes short release notes.",
        identity: "a release note writer",
        instructions: [],
      },
    ],
  };
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "app.settings.get") return { settings };
    if (channel === "session.reasoning.get") return { modelRef: "replay/test", options: [], selected: null };
    if (channel === "workbench.config.get") return { config: { agent: { prompt_role: "architect" } } };
    return original(channel as never, request as never);
  }) as typeof api.invoke);
  vi.spyOn(api, "getSettings").mockImplementation((async () => ({ settings })) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = (state: ComposerState) =>
    createElement(Composer, {
      state,
      disabled: false,
      sessionId: "ses_custom_role",
      workbenchId: "wb_role",
      send: vi.fn(async () => true),
      stop: vi.fn(),
      setModel: vi.fn(),
      setMode: vi.fn(),
    });
  const idle: ComposerState = { mode: "ask", modelRef: null, status: "idle", activeTurnId: null };
  const role = () =>
    container.querySelector<HTMLSelectElement>("select[data-role-picker]") as HTMLSelectElement;
  await mount(props({ ...idle, promptRoles: ["custom.release-notes"] }), client);
  await settle();
  const last = [...role().options].at(-1);
  expect(last?.value).toBe("custom.release-notes");
  expect(last?.textContent).toBe("Release notes");
  expect(last?.title).toBe("Writes short release notes.");
  expect(role().value).toBe("custom.release-notes");
  expect(role().closest("label")?.title).toBe("Writes short release notes.");
  expect(container.querySelector("textarea")?.placeholder).toBe("Release notes: ask about your project…");
  settings.customRoles = [];
  await act(async () => client.invalidateQueries({ queryKey: ["app.settings"] }));
  await settle();
  expect(role().value).toBe("architect");
  expect(container.querySelector("textarea")?.placeholder).toBe("System architect: ask about your project…");
});

test("composer role control saves a selected custom role and drops a staged one deleted before sending (REQ-UX-b774047e, REQ-FUNC-ae1a789b)", async () => {
  const original = api.invoke.bind(api);
  const roleSet = vi.fn(async (_request: unknown) => ({}));
  const settings = {
    customRoles: [
      {
        id: "custom.release-notes",
        name: "Release notes",
        description: "Writes short release notes.",
        identity: "a release note writer",
        instructions: [],
      },
    ],
  };
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "app.settings.get") return { settings };
    if (channel === "session.role.set") return roleSet(request);
    if (channel === "session.reasoning.get") return { modelRef: "replay/test", options: [], selected: null };
    if (channel === "workbench.config.get") return { config: { agent: { prompt_role: "architect" } } };
    return original(channel as never, request as never);
  }) as typeof api.invoke);
  vi.spyOn(api, "getSettings").mockImplementation((async () => ({ settings })) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const send = vi.fn(async () => true);
  const props = (state: ComposerState) =>
    createElement(Composer, {
      state,
      disabled: false,
      sessionId: "ses_custom_staged",
      workbenchId: "wb_role",
      send,
      stop: vi.fn(),
      setModel: vi.fn(),
      setMode: vi.fn(),
    });
  const idle: ComposerState = {
    mode: "ask",
    modelRef: null,
    status: "idle",
    activeTurnId: null,
    promptRoles: ["tester"],
  };
  const role = () =>
    container.querySelector<HTMLSelectElement>("select[data-role-picker]") as HTMLSelectElement;
  const choose = async (value: string) => {
    await act(async () => {
      role().value = value;
      role().dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
  };
  const rerender = async (state: ComposerState) => {
    await act(async () => root.render(createElement(QueryClientProvider, { client }, props(state))));
    await settle();
  };
  await mount(props(idle), client);
  await settle();
  await choose("custom.release-notes");
  expect(roleSet).toHaveBeenCalledWith({ sessionId: "ses_custom_staged", role: "custom.release-notes" });

  await rerender({ ...idle, status: "running", activeTurnId: "turn" });
  await choose("custom.release-notes");
  expect(role().value).toBe("custom.release-notes");
  settings.customRoles = [];
  await act(async () => client.invalidateQueries({ queryKey: ["app.settings"] }));
  await settle();
  expect(role().value).toBe("tester");
  await rerender(idle);
  const input = container.querySelector<HTMLTextAreaElement>("textarea") as HTMLTextAreaElement;
  await typeText(input, "Write the notes");
  await act(async () => button("Send").click());
  await settle();
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(send.mock.calls.at(-1))).not.toContain("custom.release-notes");
  expect(roleSet).toHaveBeenCalledTimes(1);
});

test("composer role control follows recorded turns, keeps a staged role with a model change and reports a failed save", async () => {
  const original = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "session.role.set") throw { code: "BUSY", messageKey: "errors.BUSY" };
    if (channel === "session.reasoning.get") return { modelRef: "replay/test", options: [], selected: null };
    if (channel === "workbench.config.get") return { config: { agent: { prompt_role: "architect" } } };
    return original(channel as never, request as never);
  }) as typeof api.invoke);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const send = vi.fn(async () => true);
  const props = (state: ComposerState) =>
    createElement(Composer, {
      state,
      disabled: false,
      sessionId: "ses_role_more",
      workbenchId: "wb_role",
      send,
      stop: vi.fn(),
      setModel: vi.fn(),
      setMode: vi.fn(),
    });
  const idle: ComposerState = { mode: "ask", modelRef: null, status: "idle", activeTurnId: null };
  const role = () =>
    container.querySelector<HTMLSelectElement>("select[data-role-picker]") as HTMLSelectElement;
  const model = () => container.querySelector<HTMLSelectElement>("[data-model-picker]") as HTMLSelectElement;
  const choose = async (select: HTMLSelectElement, value: string) => {
    await act(async () => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
  };
  const rerender = async (element: ReactElement) => {
    await act(async () => root.render(createElement(QueryClientProvider, { client }, element)));
    await settle();
  };
  await mount(props({ ...idle, hasTurns: false }), client);
  expect(role().value).toBe("architect");
  await rerender(props({ ...idle, hasTurns: true }));
  expect(role().value).toBe("electronics");

  await choose(role(), "writer");
  expect(container.textContent).toContain(i18n.t("errors.BUSY"));
  expect(role().value).toBe("electronics");
  expect(role().disabled).toBe(false);

  const saved = { ...idle, modelRef: "replay/test", promptRoles: ["tester" as const] };
  await rerender(props({ ...saved, status: "running", activeTurnId: "turn" }));
  expect(model().value).toBe("replay/test");
  await choose(role(), "reviewer");
  await choose(model(), "");
  expect(role().value).toBe("reviewer");
  await choose(model(), "replay/test");
  expect(role().value).toBe("reviewer");
  await choose(model(), "");
  await rerender(props(saved));
  const input = container.querySelector<HTMLTextAreaElement>("textarea") as HTMLTextAreaElement;
  await typeText(input, "Check the docs");
  await act(async () => button("Send").click());
  await settle();
  expect(send).toHaveBeenLastCalledWith(
    "Check the docs",
    undefined,
    expect.objectContaining({ modelRef: null, role: "reviewer" }),
  );
});

test("approval waits allow drafting, block sending and delivery removes only the pending marker", async () => {
  const state = emptySessionState();
  state.activeTurnId = "turn";
  state.status = "awaiting_approval";
  await mount(
    createElement(Composer, {
      state,
      disabled: false,
      send: vi.fn(),
      stop: vi.fn(),
      setModel: vi.fn(),
      setMode: vi.fn(),
    }),
  );
  expect(container.querySelector<HTMLTextAreaElement>("textarea")?.disabled).toBe(false);
  expect(button("Send").disabled).toBe(true);
  expect(button("Stop").disabled).toBe(false);
  const queued = applySessionEvent(state, {
    type: "message.queued",
    messageId: "q",
    text: "Use 3.3V",
    timestamp: 1,
  });
  const render = (state: typeof queued) =>
    createElement(Transcript, { state, reasoning: {}, updates: {}, retry: vi.fn(), search: "" });
  await act(async () => root.render(render(queued)));
  expect(container.querySelectorAll("[data-message-pending]")).toHaveLength(1);
  expect(container.textContent).toContain("Pending delivery");
  await act(async () =>
    root.render(render(applySessionEvent(queued, { type: "message.delivered", messageIds: ["q"] }))),
  );
  expect(container.querySelectorAll("[data-message-pending]")).toHaveLength(0);
  expect(container.querySelectorAll('[data-message-kind="user"]')).toHaveLength(1);
  expect(container.textContent).toContain("Use 3.3V");
});
test.each(["unchanged", "appended", "rewritten"] as const)(
  "typing stays enabled during send and remount preserves only unsent text (%s)",
  async (editDraft) => {
    await api.invoke("workbench.create", { folder: `/mock/send-draft-${editDraft}`, name: "Drafts" });
    for (const title of ["Origin", "Other"]) {
      const session = await api.invoke("session.create", {});
      await api.invoke("session.rename", { sessionId: session.id, title });
    }
    let finish = () => {};
    const wait = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const invoke = api.invoke.bind(api);
    vi.spyOn(api, "invoke").mockImplementation(async (channel, args) => {
      if (channel === "session.send") await wait;
      return invoke(channel, args);
    });
    await mount();
    const user = userEvent.setup();
    const choose = async (title: string) => {
      const entry = [...container.querySelectorAll<HTMLButtonElement>("[data-session]")].find((item) =>
        item.textContent?.includes(title),
      );
      expect(entry).toBeDefined();
      await act(async () => entry?.click());
      await settle();
    };
    const editor = () =>
      container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]') as HTMLTextAreaElement;
    const model = () => container.querySelector<HTMLSelectElement>("[data-model-picker]");
    await choose("Origin");
    await act(async () => user.type(editor(), "First{Enter}"));
    expect(editor().disabled).toBe(false);
    expect(model()?.disabled).toBe(true);
    expect(document.activeElement).toBe(editor());
    expect(button("Send").disabled).toBe(true);
    await choose("Other");
    await choose("Origin");
    expect(editor().value).toBe("First");
    expect(model()?.disabled).toBe(true);
    expect(button("Send").disabled).toBe(true);
    if (editDraft === "appended") await act(async () => user.type(editor(), " more"));
    if (editDraft === "rewritten") {
      await act(async () => user.clear(editor()));
      await act(async () => user.type(editor(), "Rewritten"));
    }
    await act(async () => finish());
    await settle();
    expect(editor().value).toBe({ unchanged: "", appended: "more", rewritten: "Rewritten" }[editDraft]);
    expect(model()?.disabled).toBe(false);
  },
);
test("renderer reload of a read-only workbench disables session mutations", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  const config = await api.invoke("workbench.config.get", {});
  const invoke = api.invoke.bind(api);
  const observed = vi
    .spyOn(api, "invoke")
    .mockImplementation((channel, request) =>
      channel === "workbench.config.get"
        ? Promise.resolve({ ...config, readOnly: true })
        : invoke(channel, request),
    );
  await mount();
  expect(observed).toHaveBeenCalledWith("workbench.config.get", {});
  expect(button("New session").disabled).toBe(true);
});
test("Welcome creation draft survives Settings navigation while viewer scope changes", async () => {
  await mount();
  const user = userEvent.setup();
  await act(async () => button("New Workbench").click());
  const name = container.querySelector<HTMLInputElement>("#workbench-name");
  if (!name) throw Error("Missing workbench form");
  await act(async () => user.type(name, "Unsaved board draft"));
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await act(async () => button("Settings").click());
  await act(async () => button("New Workbench").click());
  expect(container.querySelector<HTMLInputElement>("#workbench-name")?.value).toBe("Unsaved board draft");
  expect(container.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.disabled).toBe(
    false,
  );
});
test("New Workbench creates only and submits the configured draft with prefilled name", async () => {
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  expect(container.querySelector('[data-action="open-workbench"], [data-action="open-recent"]')).toBeNull();
  expect(
    [...page.querySelectorAll<HTMLButtonElement>("[data-project-section]:not(:disabled)")].map(
      (b) => b.dataset.projectSection,
    ),
  ).toEqual(["general"]);
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  expect(page.querySelector<HTMLInputElement>("#workbench-name")?.value).toBe("new-board");
  expect(
    [...page.querySelectorAll("[data-project-section]")].map((b) => b.getAttribute("data-project-section")),
  ).toEqual([
    "general",
    "interface",
    "instructions",
    "documents",
    "embeddings",
    "agent",
    "skills",
    "tools",
    "plugins",
  ]);
  await act(async () => page.querySelector<HTMLButtonElement>('[data-project-section="tools"]')?.click());
  for (let step = 0; step < 10 && !page.querySelector('[data-tool-toggle="web_search"]'); step++)
    await act(async () =>
      page.querySelector<HTMLButtonElement>(".workbench-tools [data-pager-next]")?.click(),
    );
  await act(async () => page.querySelector<HTMLInputElement>('[data-tool-toggle="web_search"]')?.click());
  await act(async () =>
    page.querySelector<HTMLButtonElement>('[data-project-section="instructions"]')?.click(),
  );
  const instructions = page.querySelector<HTMLTextAreaElement>("#pinned-content");
  expect(instructions?.value).toContain("# new-board");
  const user = userEvent.setup();
  if (instructions) await act(async () => user.type(instructions, "STM32G474 bench"));
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.click());
  await settle();
  const created = await api.invoke("workbench.config.get", {});
  expect(created.config.name).toBe("new-board");
  expect(created.config.tools.disabled).toEqual(["web_search"]);
  expect((await api.invoke("workbench.pinned.get", {})).content).toContain("STM32G474 bench");
  expect(container.querySelector('[data-workbench="active"] h3')?.textContent).toBe("new-board");
});
function pickFolder(folder: string, skills: { name: string; description: string }[] = []) {
  const invoke = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "app.chooseFolder") return { folder };
    const value = await invoke(channel as "app.info", request as never);
    if (channel !== "workbench.inspect") return value;
    const found = value as unknown as { skills: object[] };
    return {
      ...found,
      skills: [...found.skills, ...skills.map((s) => ({ ...s, source: "user", enabled: true }))],
    };
  }) as typeof api.invoke);
}
async function keyDown(target: Element, key: string) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}
test("New Workbench keeps a typed name and offers Open for an existing workbench folder", async () => {
  await api.invoke("workbench.create", { folder: "/mock/existing-board", name: "Existing board" });
  await api.invoke("workbench.close", {});
  pickFolder("/mock/existing-board");
  await mount();
  await act(async () => button("New Workbench").click());
  const user = userEvent.setup();
  const name = container.querySelector<HTMLInputElement>("#workbench-name");
  if (!name) throw Error("Missing name field");
  await act(async () => user.type(name, "Typed"));
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  expect(name.value).toBe("Typed");
  expect(container.querySelector("[data-existing-workbench]")).toBeTruthy();
  expect(
    container.querySelectorAll("[data-workbench-create] [data-project-section]:not(:disabled)"),
  ).toHaveLength(1);
  expect(container.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.disabled).toBe(true);
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="open-existing"]')?.click());
  await settle();
  expect(container.querySelector('[data-workbench="active"] h3')?.textContent).toBe("Existing board");
});
test("New Workbench prefills Instructions from the folder's agent instructions file and names it", async () => {
  const invoke = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "app.chooseFolder") return { folder: "/mock/agent-rules" };
    const value = await invoke(channel as "app.info", request as never);
    if (channel !== "workbench.inspect") return value;
    return {
      ...(value as object),
      agentInstructions: { file: "AGENTS.md", text: "# Bench rules\nUse 3V3.\n" },
    };
  }) as typeof api.invoke);
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  await act(async () =>
    page.querySelector<HTMLButtonElement>('[data-project-section="instructions"]')?.click(),
  );
  const instructions = page.querySelector<HTMLTextAreaElement>("#pinned-content");
  expect(instructions?.value).toBe("# Bench rules\nUse 3V3.\n");
  expect(instructions?.readOnly).toBe(false);
  expect(page.querySelector("[data-agent-instructions]")?.textContent).toContain("AGENTS.md");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.click());
  await settle();
  expect((await api.invoke("workbench.pinned.get", {})).content).toBe("# Bench rules\nUse 3V3.\n");
});
test("New Workbench says when the agent instructions are larger than the model gets", async () => {
  const invoke = api.invoke.bind(api);
  const large = `# Bench rules\n${"Use 3V3 on every rail.\n".repeat(1_000)}`;
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "app.chooseFolder") return { folder: "/mock/large-rules" };
    const value = await invoke(channel as "app.info", request as never);
    if (channel !== "workbench.inspect") return value;
    return { ...(value as object), agentInstructions: { file: "AGENTS.md", text: large } };
  }) as typeof api.invoke);
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  expect(page.querySelector("[data-instructions-oversized]")?.textContent).toContain("16");
});
test("New Workbench drops instructions edited from one folder's agent file when another folder is chosen", async () => {
  const invoke = api.invoke.bind(api);
  const folders = ["/mock/board-a", "/mock/board-b"];
  const agentFiles: Record<string, { file: string; text: string }> = {
    "/mock/board-a": { file: "AGENTS.md", text: "Board A rules\n" },
    "/mock/board-b": { file: "CLAUDE.md", text: "Board B rules\n" },
  };
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "app.chooseFolder") return { folder: folders.shift() };
    const value = await invoke(channel as "app.info", request as never);
    if (channel !== "workbench.inspect") return value;
    const found = value as unknown as { folder: string };
    return { ...found, agentInstructions: agentFiles[found.folder] ?? null };
  }) as typeof api.invoke);
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  const section = (name: string) =>
    act(async () => page.querySelector<HTMLButtonElement>(`[data-project-section="${name}"]`)?.click());
  const choose = async () => {
    await section("general");
    await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
    await settle();
    await section("instructions");
  };
  const field = () => page.querySelector<HTMLTextAreaElement>("#pinned-content");
  await choose();
  const user = userEvent.setup();
  const first = field();
  if (!first) throw Error("Missing instructions field");
  await act(async () => user.type(first, "edited for A"));
  expect(first.value).toBe("Board A rules\nedited for A");
  await choose();
  expect(field()?.value).toBe("Board B rules\n");
  expect(page.querySelector("[data-agent-instructions]")?.textContent).toContain("CLAUDE.md");
});
test("New Workbench drafts skills, keeps existing instructions, ignores Enter and resets after Create", async () => {
  pickFolder("/mock/with-notes", [{ name: "flash-esp32", description: "Flash ESP32 boards" }]);
  await api.invoke("providers.save", { provider: "openai", apiKey: "fixture-key", model: "mock-openai" });
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  await act(async () => page.querySelector<HTMLButtonElement>('[data-project-section="skills"]')?.click());
  const skill = page.querySelector<HTMLInputElement>('[data-create-skill="flash-esp32"] input');
  expect(skill?.checked).toBe(true);
  await act(async () => skill?.click());
  expect(skill?.checked).toBe(false);
  await act(async () =>
    page.querySelector<HTMLButtonElement>('[data-project-section="instructions"]')?.click(),
  );
  const instructions = page.querySelector<HTMLTextAreaElement>("#pinned-content");
  expect(instructions?.value).toBe("Existing bench notes\n");
  expect(instructions?.readOnly).toBe(true);
  await act(async () => page.querySelector<HTMLButtonElement>('[data-project-section="agent"]')?.click());
  const model = page.querySelector<HTMLSelectElement>("[data-project-model]");
  if (!model) throw Error("Missing model field");
  const user = userEvent.setup();
  await expect.poll(() => model.querySelector('option[value="openai/mock-openai"]')).not.toBeNull();
  await act(async () => user.selectOptions(model, "openai/mock-openai"));
  await act(async () => user.keyboard("{Enter}"));
  await settle();
  expect(container.querySelector('[data-workbench="active"]')).toBeNull();
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.click());
  await settle();
  const created = await api.invoke("workbench.config.get", {});
  expect(created.config.skills.disabled).toEqual(["flash-esp32"]);
  expect(created.config.agent.model).toBe("openai/mock-openai");
  expect((await api.invoke("workbench.pinned.get", {})).content).toBe("Existing bench notes\n");
  await act(async () => button("New Workbench").click());
  const fresh = container.querySelector<HTMLElement>("[data-workbench-create]");
  expect(fresh?.querySelector<HTMLInputElement>("#workbench-name")?.value).toBe("");
  expect(fresh?.querySelector("[data-selected-folder]")).toBeNull();
  expect(fresh?.querySelectorAll("[data-project-section]:not(:disabled)")).toHaveLength(1);
});
function pickFolders(...folders: string[]) {
  const invoke = api.invoke.bind(api);
  const requests: unknown[] = [];
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel !== "app.chooseFolder") return invoke(channel as "app.info", request as never);
    requests.push(request);
    return { folder: folders.shift() ?? null };
  }) as typeof api.invoke);
  return requests;
}
async function openDocuments(page: HTMLElement) {
  await act(async () => page.querySelector<HTMLButtonElement>('[data-project-section="documents"]')?.click());
  await settle();
}
const docsFolder = (page: HTMLElement, path: string) =>
  page.querySelector<HTMLInputElement>(`[data-docs-folder="${path}"] input[type="checkbox"]`);
test("New Workbench preselects detected documentation folders and previews what they index", async () => {
  pickFolders("/mock/docs-board");
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  await openDocuments(page);
  expect(docsFolder(page, "datasheets")?.checked).toBe(true);
  expect(docsFolder(page, "notes")?.checked).toBe(true);
  expect(page.querySelector('[data-docs-folder="src"]')).toBeNull();
  expect(page.querySelector('[data-docs-folder="datasheets"]')?.textContent).toContain("2 PDF");
  expect(page.querySelector('[data-docs-folder="datasheets"]')?.textContent).toContain("MB");
  expect(docsFolder(page, "Manuals (RM0440)")?.checked).toBe(true);
  expect(page.querySelector("[data-docs-preview]")?.textContent).toContain("Documents to index: 5 (");
  expect(page.querySelector("[data-docs-preview]")?.textContent).toContain(
    "Legacy Office and RTF files are not indexed: 1",
  );
  const advanced = page.querySelector<HTMLDetailsElement>("[data-docs-advanced]");
  expect(advanced?.open).toBe(false);
  const includeField = advanced?.querySelector<HTMLTextAreaElement>("[data-project-include]");
  expect(includeField?.value).toBe("Manuals [(]RM0440[)]/**\ndatasheets/**\nnotes/**");
  await act(async () => docsFolder(page, "datasheets")?.click());
  expect(docsFolder(page, "datasheets")?.checked).toBe(false);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
  await settle();
  expect(page.querySelector("[data-docs-preview]")?.textContent).toContain("Documents to index: 3 (");
  await act(async () => docsFolder(page, "datasheets")?.click());
  expect(docsFolder(page, "datasheets")?.checked).toBe(true);
  await act(async () => {
    if (advanced) advanced.open = true;
  });
  if (!includeField) throw Error("Missing include field");
  await act(async () => {
    await userEvent.setup().clear(includeField);
    await userEvent.setup().type(includeField, "datasheets/**");
  });
  await settle();
  expect(docsFolder(page, "notes")?.checked).toBe(false);
  expect(docsFolder(page, "Manuals (RM0440)")?.checked).toBe(false);
  expect(docsFolder(page, "datasheets")?.checked).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await settle();
  expect(page.querySelector("[data-docs-preview]")?.textContent).toContain("Documents to index: 2 (");
  const excludeField = advanced?.querySelectorAll<HTMLTextAreaElement>("textarea")[1];
  if (!excludeField) throw Error("Missing exclude field");
  await act(async () => userEvent.setup().type(excludeField, "datasheets/old/**"));
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.click());
  await settle();
  const saved = (await api.invoke("workbench.config.get", {})).config.docs;
  expect(saved.include).toEqual(["datasheets/**"]);
  expect(saved.exclude).toEqual(["datasheets/old/**"]);
});
test("Documents keeps defaults without detections and adds picked folders inside the workbench only", async () => {
  const picks = pickFolders("/mock/empty-board", "/mock/empty-board/manuals/st", "/mock/elsewhere");
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  await openDocuments(page);
  const include = () => page.querySelector<HTMLTextAreaElement>("[data-project-include]")?.value;
  expect(include()).toBe("docs/**");
  expect(page.querySelector("[data-docs-none]")).toBeTruthy();
  await act(async () => docsFolder(page, "docs")?.click());
  expect(include()).toBe("");
  expect(docsFolder(page, "docs")?.checked).toBe(false);
  await act(async () => docsFolder(page, "docs")?.click());
  expect(include()).toBe("docs/**");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="add-docs-folder"]')?.click());
  await settle();
  expect(docsFolder(page, "manuals/st")?.checked).toBe(true);
  expect(include()).toBe("docs/**\nmanuals/st/**");
  expect(picks.slice(0, 2)).toEqual([{}, { start: "/mock/empty-board" }]);
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="add-docs-folder"]')?.click());
  await settle();
  expect(page.querySelector('[data-docs] [data-i18n="errors.DENIED"]')).toBeTruthy();
  expect(include()).toBe("docs/**\nmanuals/st/**");
});
test("a failing documentation scan keeps the defaults and still allows creation", async () => {
  pickFolders("/mock/locked-board");
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  expect(page.querySelector('[data-workbench-create] > [role="alert"]')).toBeNull();
  await openDocuments(page);
  expect(page.querySelector<HTMLTextAreaElement>("[data-project-include]")?.value).toBe("docs/**");
  expect(page.querySelector('[data-docs] [data-i18n="errors.DENIED"]')).toBeTruthy();
  expect(page.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.disabled).toBe(false);
});
test("Indexing offers retrieval defaults that New Workbench creates and the editor saves", async () => {
  pickFolders("/mock/retrieval-board");
  await mount();
  await act(async () => button("New Workbench").click());
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  if (!page) throw Error("Missing creation page");
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="choose-create"]')?.click());
  await settle();
  await act(async () =>
    page.querySelector<HTMLButtonElement>('[data-project-section="embeddings"]')?.click(),
  );
  const results = page.querySelector<HTMLInputElement>("[data-retrieval-results]");
  const mode = page.querySelector<HTMLSelectElement>("[data-retrieval-mode]");
  if (!results || !mode) throw Error("Missing retrieval controls");
  expect(results.value).toBe("8");
  expect(results.min).toBe("1");
  expect(results.max).toBe("20");
  expect(mode.value).toBe("hybrid");
  expect([...mode.options].map((o) => o.value)).toEqual(["hybrid", "keyword", "semantic"]);
  const user = userEvent.setup();
  await act(async () => {
    await user.clear(results);
    await user.type(results, "12");
    await user.selectOptions(mode, "keyword");
  });
  await act(async () => page.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.click());
  await settle();
  expect((await api.invoke("workbench.config.get", {})).config.retrieval).toEqual({
    results: 12,
    mode: "keyword",
  });
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="edit-workbench-overview"]')?.click(),
  );
  await settle();
  const editor = container.querySelector<HTMLElement>(".workbench-editor");
  if (!editor) throw Error("Missing editor");
  await act(async () =>
    editor.querySelector<HTMLButtonElement>('[data-project-section="embeddings"]')?.click(),
  );
  const editMode = editor.querySelector<HTMLSelectElement>("[data-retrieval-mode]");
  expect(editMode?.value).toBe("keyword");
  if (editMode) await act(async () => user.selectOptions(editMode, "semantic"));
  await act(async () => editor.querySelector<HTMLButtonElement>("[data-project-save]")?.click());
  await settle();
  expect((await api.invoke("workbench.config.get", {})).config.retrieval).toEqual({
    results: 12,
    mode: "semantic",
  });
});
test("workbench editor shows the creation page's sections and the open workbench's documentation folders", async () => {
  await api.invoke("workbench.create", { folder: "/mock/docs-editor", name: "Docs board" });
  await api.invoke("workbench.config.update", { patch: { docs: { include: ["datasheets/**"] } } });
  await mount();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="edit-workbench-overview"]')?.click(),
  );
  await settle();
  const editor = container.querySelector<HTMLElement>(".workbench-editor");
  if (!editor) throw Error("Missing editor");
  expect(
    [...editor.querySelectorAll("[data-project-section]")].map((b) => b.getAttribute("data-project-section")),
  ).toEqual([
    "general",
    "interface",
    "instructions",
    "documents",
    "embeddings",
    "agent",
    "skills",
    "tools",
    "plugins",
  ]);
  await act(async () => editor.querySelector<HTMLButtonElement>('[data-project-section="agent"]')?.click());
  await settle();
  const memory = editor.querySelector<HTMLElement>(".workbench-editor-content")?.lastElementChild;
  expect(memory?.querySelector("h4")?.textContent).toBe("Memory");
  expect(memory?.querySelector("select")?.value).toBe("inherit");
  await openDocuments(editor);
  expect(docsFolder(editor, "datasheets")?.checked).toBe(true);
  expect(docsFolder(editor, "notes")?.checked).toBe(false);
  expect(editor.querySelector("[data-docs-preview]")?.textContent).toContain("Documents to index: 2 (");
});
test("sidebar Edit of another workbench loads its own values and Close asks before dropping edits", async () => {
  await api.invoke("workbench.create", { folder: "/mock/edit-a", name: "Edit A" });
  await api.invoke("workbench.pinned.update", { content: "Context A" });
  const b = await api.invoke("workbench.create", { folder: "/mock/edit-b", name: "Edit B" });
  await api.invoke("workbench.pinned.update", { content: "Context B" });
  await api.invoke("workbench.open", { folder: "/mock/edit-a" });
  await mount();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="edit-workbench-overview"]')?.click(),
  );
  await settle();
  expect(container.querySelector<HTMLInputElement>("[data-project-name]")?.value).toBe("Edit A");
  const entry = () => container.querySelector<HTMLElement>(`[data-workbench-entry="${b.config.id}"]`);
  const menuButton = (text: string) =>
    [...(entry()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((n) => n.textContent === text);
  await act(async () => menuButton("Edit workbench")?.click());
  await settle();
  expect(container.querySelector<HTMLInputElement>("[data-project-name]")?.value).toBe("Edit B");
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-project-section="instructions"]')?.click(),
  );
  await settle();
  expect(container.querySelector<HTMLTextAreaElement>("#pinned-content")?.value).toBe("Context B");
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-project-section="general"]')?.click(),
  );
  const name = container.querySelector<HTMLInputElement>("[data-project-name]");
  if (!name) throw Error("Missing name field");
  await act(async () => userEvent.setup().type(name, " changed"));
  await act(async () => menuButton("Close workbench")?.click());
  await settle();
  await answerConfirmation(false);
  expect(container.querySelector<HTMLInputElement>("[data-project-name]")?.value).toBe("Edit B changed");
  await act(async () => menuButton("Close workbench")?.click());
  await answerConfirmation(true);
  expect(container.querySelector(".workbench-editor")).toBeNull();
  expect(container.querySelector('[data-workbench="active"]')).toBeNull();
});
test("workbench editor page closes on Escape with focus restored and guards unsaved edits", async () => {
  await api.invoke("workbench.create", { folder: "/mock/editor-page", name: "Editor page" });
  await mount();
  const edit = () => container.querySelector<HTMLButtonElement>('[data-action="edit-workbench-overview"]');
  await act(async () => edit()?.focus());
  await act(async () => edit()?.click());
  await settle();
  const editor = container.querySelector<HTMLElement>(".workbench-editor");
  if (!editor) throw Error("Missing editor page");
  expect(editor.closest("dialog")).toBeNull();
  await keyDown(editor, "Escape");
  await settle();
  expect(container.querySelector(".workbench-editor")).toBeNull();
  expect(document.activeElement).toBe(edit());
  await act(async () => edit()?.click());
  await settle();
  await act(async () => button("Settings").click());
  expect(container.querySelector("[data-confirmation]")).toBeNull();
  expect(container.querySelector(".workbench-editor")).toBeNull();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="leave-settings"]')?.click(),
  );
  await settle();
  await act(async () => edit()?.click());
  await settle();
  const user = userEvent.setup();
  const name = container.querySelector<HTMLInputElement>("[data-project-name]");
  if (!name) throw Error("Missing name field");
  await act(async () => user.type(name, " revised"));
  await act(async () => button("Settings").click());
  await answerConfirmation(false);
  expect(container.querySelector<HTMLInputElement>("[data-project-name]")?.value).toBe("Editor page revised");
  await act(async () => button("Settings").click());
  await answerConfirmation(true);
  expect(container.querySelector(".workbench-editor")).toBeNull();
  expect(container.querySelector(".page-title")?.textContent).toBe("App settings");
});
test("Ctrl+/ asks once and keeps the workbench draft when cancelled", async () => {
  await api.invoke("workbench.create", { folder: "/mock/editor-shortcuts", name: "Editor shortcuts" });
  await mount();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="edit-workbench-overview"]')?.click(),
  );
  await settle();
  const name = container.querySelector<HTMLInputElement>("[data-project-name]");
  if (!name) throw Error("Missing name field");
  await act(async () => userEvent.setup().type(name, " draft"));
  const shortcuts = () =>
    act(async () => {
      name.dispatchEvent(
        new KeyboardEvent("keydown", { key: "/", code: "Slash", ctrlKey: true, bubbles: true }),
      );
    });

  await shortcuts();
  await answerConfirmation(false);
  expect(container.querySelector<HTMLInputElement>("[data-project-name]")?.value).toBe(
    "Editor shortcuts draft",
  );
  expect(container.querySelector("#settings-panel")).toBeNull();

  await shortcuts();
  await answerConfirmation(true);
  expect(container.querySelector(".workbench-editor")).toBeNull();
  expect(container.querySelector("#settings-tab-shortcuts")?.getAttribute("aria-selected")).toBe("true");
});

test("New session with unsaved editor edits confirms once and creates nothing when declined", async () => {
  await api.invoke("workbench.create", { folder: "/mock/editor-session", name: "Editor session" });
  await mount();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="edit-workbench-overview"]')?.click(),
  );
  await settle();
  const name = container.querySelector<HTMLInputElement>("[data-project-name]");
  if (!name) throw Error("Missing name field");
  await act(async () => userEvent.setup().type(name, " draft"));
  const before = (await api.invoke("session.list", {})).length;
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="new-session"]')?.click());
  await settle();
  await answerConfirmation(false);
  expect((await api.invoke("session.list", {})).length).toBe(before);
  expect(container.querySelector<HTMLInputElement>("[data-project-name]")?.value).toBe(
    "Editor session draft",
  );
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="new-session"]')?.click());
  await settle();
  await answerConfirmation(true);
  expect(container.querySelector(".workbench-editor")).toBeNull();
  expect(container.querySelector('[data-session][aria-current="page"]')).toBeTruthy();
});
test("global Plugins detour retains the owner draft, section and hidden selections on return", async () => {
  const reviewed = await api.invoke("plugins.review", { path: "/mock/plugins/detour-tools" });
  await api.invoke("plugins.install", { path: reviewed.path, sha256: reviewed.sha256 });
  await api.invoke("workbench.create", { folder: "/mock/plugin-detour", name: "Plugin detour" });
  await mount();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="edit-workbench-overview"]')?.click(),
  );
  await settle();
  const owner = container.querySelector(".workbench-editor");
  await act(async () =>
    userEvent.setup().type(container.querySelector("[data-project-name]") as HTMLInputElement, " draft"),
  );
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-project-section="plugins"]')?.click(),
  );
  await settle();
  await act(async () =>
    container.querySelector<HTMLInputElement>('[data-workbench-plugin="detour-tools"] input')?.click(),
  );
  await act(async () =>
    userEvent
      .setup()
      .type(container.querySelector("[data-library-search]") as HTMLInputElement, "hidden selection"),
  );
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="plugins-nav"]')?.click());
  await settle();
  expect(container.querySelector("[data-plugins]")).not.toBeNull();
  expect(container.querySelector("[data-confirmation]")).toBeNull();
  expect(container.querySelector(".workbench-editor")).toBe(owner);
  expect(container.querySelector(".workbench-editor")?.hasAttribute("inert")).toBe(true);
  expect(container.querySelectorAll("[data-library-search]")).toHaveLength(1);
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="plugin-install-folder"]')?.click(),
  );
  await settle();
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[data-plugin-review] [data-action="plugin-install"]')
      ?.click(),
  );
  await settle();
  await act(async () => button("Plugin detour").click());
  await settle();
  expect(container.querySelector("[data-plugins]")).toBeNull();
  expect(container.querySelector(".workbench-editor")).toBe(owner);
  expect(container.querySelector<HTMLInputElement>("[data-library-search]")?.value).toBe("hidden selection");
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="library-clear"]')?.click());
  expect(
    container.querySelector<HTMLInputElement>('[data-workbench-plugin="detour-tools"] input')?.checked,
  ).toBe(true);
  expect(
    container.querySelector<HTMLInputElement>('[data-workbench-plugin="echo-tools"] input')?.checked,
  ).toBe(false);
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-project-section="general"]')?.click(),
  );
  expect(container.querySelector<HTMLInputElement>("[data-project-name]")?.value).toBe("Plugin detour draft");
  expect((await api.invoke("workbench.config.get", {})).config.name).toBe("Plugin detour");
  expect((await api.invoke("workbench.config.get", {})).config.plugins.enabled).toEqual([]);
});
test("Welcome restores the active workbench and follows sidebar switches through editor and close", async () => {
  await api.invoke("workbench.create", { folder: "/mock/switch-a", name: "Switch A" });
  await api.invoke("workbench.create", { folder: "/mock/switch-b", name: "Switch B" });
  await api.invoke("workbench.pinned.update", { content: "Context B" });
  await api.invoke("workbench.open", { folder: "/mock/switch-a" });
  await mount();
  await act(async () => button("Switch A").click());
  expect(container.querySelector('[data-workbench="active"] h3')?.textContent).toBe("Switch A");
  expect(container.querySelector('[data-action="close-workbench"]')).toBeTruthy();
  await act(async () => button("Switch B").click());
  await settle();
  expect(container.querySelector('[data-workbench="active"] h3')?.textContent).toBe("Switch B");
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="edit-workbench-overview"]')?.click(),
  );
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-project-section="instructions"]')?.click(),
  );
  await settle();
  expect(container.querySelector<HTMLTextAreaElement>("#pinned-content")?.value).toBe("Context B");
  await act(async () => container.querySelector<HTMLButtonElement>("[data-project-cancel]")?.click());
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="close-workbench"]')?.click(),
  );
  await settle();
  expect(container.querySelector('[data-workbench="active"]')).toBeNull();
  expect(container.querySelector('[data-action="new-session"]')).toBeNull();
});
test("obsolete snapshots and detached session callbacks cannot replace the selected session", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  const [a, b] = await api.invoke("session.list", {});
  if (!a || !b) throw new Error("Two fixtures required");
  const first = await api.invoke("session.get", { sessionId: a.id });
  const second = await api.invoke("session.get", { sessionId: b.id });
  let release: (value: typeof first) => void = () => {};
  const delayed = new Promise<typeof first>((resolve) => {
    release = resolve;
  });
  const invoke = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((channel, request) =>
    channel === "session.get" && "sessionId" in request && request.sessionId === a.id
      ? (delayed as ReturnType<typeof api.invoke>)
      : invoke(channel, request),
  );
  const off = vi.fn();
  const subscription = vi
    .spyOn(api, "subscribe")
    .mockImplementation(((...args: unknown[]) =>
      args[0] === "session" ? off : () => {}) as typeof api.subscribe);
  const changed = () => {};
  function Projection({ id }: { id: string }) {
    const { view } = useSessionEvents(id, changed);
    return createElement("output", {}, view?.id);
  }
  await mount(createElement(Projection, { id: a.id }));
  await act(async () => root.render(createElement(Projection, { id: b.id })));
  await settle();
  expect(container.textContent).toBe(b.id);
  expect(subscription).toHaveBeenCalledWith("session", b.id, second.seq, expect.any(Function));
  await act(async () => release(first));
  expect(container.textContent).toBe(b.id);
  const sessionSubscriptions = subscription.mock.calls.filter(([topic]) => topic === "session");
  expect(sessionSubscriptions).toHaveLength(1);
  const detached = sessionSubscriptions[0]?.[3];
  if (typeof detached !== "function") throw new Error("Session callback required");
  await act(async () => root.render(createElement(Projection, { id: a.id })));
  await settle();
  expect(off).toHaveBeenCalledTimes(1);
  expect(container.textContent).toBe(a.id);
  await act(async () => detached({ type: "message.delta", messageId: "obsolete", text: "stale" }));
  expect(container.textContent).toBe(a.id);
});
async function typeText(node: HTMLTextAreaElement | HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function key(node: HTMLElement, value: string, shiftKey = false) {
  const event = new KeyboardEvent("keydown", { key: value, shiftKey, bubbles: true, cancelable: true });
  node.dispatchEvent(event);
  return event;
}
test("an open workbench offers keyboard New session and a usable composer", async () => {
  await api.invoke("workbench.create", { folder: "/mock/chat-board", name: "Chat Board" });
  await mount();
  await act(async () => button("New session").click());
  await settle();
  expect(container.querySelector('textarea[aria-label="Message"]')).toBeTruthy();
  expect(container.querySelector('textarea[aria-label="Message"]')?.hasAttribute("disabled")).toBe(false);
});
test("chat fixtures render tool arguments, invalid citations, provider Retry and estimated usage", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  const list = await api.invoke("session.list", {});
  expect(list.map((s) => s.title)).toEqual(
    expect.arrayContaining([
      "Empty session",
      "Streaming answer",
      "Tool rows",
      "Invalid citation",
      "Provider error",
      "Context limit",
    ]),
  );
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(`[data-session="${list.find((s) => s.title === "Tool rows")?.id}"]`)
      ?.click(),
  );
  await settle();
  await expandAll();
  expect(container.querySelectorAll("[data-tool-row]")).toHaveLength(2);
  expect(container.querySelectorAll("[data-citation]")).toHaveLength(1);
  await act(async () => container.querySelector<HTMLElement>("[data-tool-row] button")?.click());
  await act(async () => container.querySelector<HTMLElement>(".tool-technical > button")?.click());
  expect(container.textContent).toContain('"path": "board.txt"');
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        `[data-session="${list.find((s) => s.title === "Invalid citation")?.id}"]`,
      )
      ?.click(),
  );
  await settle();
  expect(container.querySelector('[data-citation="invalid"]')).toBeTruthy();
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        `[data-session="${list.find((s) => s.title === "Provider error")?.id}"]`,
      )
      ?.click(),
  );
  await settle();
  expect(button("Retry").disabled).toBe(false);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Providers");
  await act(async () => button("Retry").click());
  await settle();
  expect(container.querySelectorAll('[data-message-kind="user"]')).toHaveLength(2);
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        `[data-session="${list.find((s) => s.title === "Context limit")?.id}"]`,
      )
      ?.click(),
  );
  await settle();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="show-context"]')?.click());
  expect(container.textContent).toContain("Estimated");
  expect(container.textContent).toContain("27,033");
  expect(container.textContent).toContain("4,096");
  expect(container.textContent).toContain("FULL HISTORY");
  expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')?.disabled).toBe(
    false,
  );
}, 15_000);
test("composer completes paths with keyboard, preserves Shift+Enter and Stop restores usability", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await api.invoke("workbench.config.update", { patch: { chat: { detail: "verbose" } } });
  await mount();
  const sessions = await api.invoke("session.list", {});
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        `[data-session="${sessions.find((s) => s.title === "Empty session")?.id}"]`,
      )
      ?.click(),
  );
  await settle();
  const input = container.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Message"]',
  ) as HTMLTextAreaElement;
  input.focus();
  const invoke = vi.spyOn(api, "invoke");
  for (const prefix of ["@", "@W", "@WO", "@WOR", "@WORK"]) await typeText(input, `Read ${prefix}`);
  await vi.waitFor(() => expect(container.querySelector('[role="listbox"]')).toBeTruthy());
  expect(invoke.mock.calls.filter(([name]) => name === "workbench.files")).toEqual([
    ["workbench.files", { query: "WORK" }],
  ]);
  expect(container.querySelector("[data-path-more]")).toBeNull();
  await act(async () => {
    key(input, "ArrowDown");
    key(input, "Enter");
  });
  expect(input.value).toContain(".vera/WORKBENCH.md");
  const typed = input.value;
  invoke.mockImplementationOnce(async () => ({ paths: ["docs/pinout.csv"], truncated: true }) as never);
  await typeText(input, `${typed} @pin`);
  await vi.waitFor(() =>
    expect(container.querySelector("[data-path-more]")?.textContent).toBe(
      "More files match. Type more of the name to narrow the list.",
    ),
  );
  await typeText(input, typed);
  await vi.waitFor(() => expect(container.querySelector("[data-path-more]")).toBeNull());
  expect(key(input, "Enter", true).defaultPrevented).toBe(false);
  await act(async () => userEvent.setup().keyboard("{Shift>}{Enter}{/Shift}"));
  expect(input.value).toContain("\n");
  await act(async () => key(input, "Enter"));
  await settle();
  expect(container.querySelectorAll('[data-message-kind="user"]')).toHaveLength(1);
  expect(container.querySelector('select[aria-label="Model"]')).toBeTruthy();
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        `[data-session="${sessions.find((s) => s.title === "Streaming answer")?.id}"]`,
      )
      ?.click(),
  );
  await settle();
  expect(container.textContent).toContain("Streaming mock answer");
  expect(document.activeElement?.id).toBe("chat-message");
  expect(container.querySelector(".reasoning button")).toBeTruthy();
  expect(button("Stop").disabled).toBe(false);
  const user = userEvent.setup();
  const reasoning = container.querySelector<HTMLButtonElement>(".reasoning button") as HTMLButtonElement;
  reasoning.focus();
  await act(async () => user.keyboard(" "));
  expect(reasoning.getAttribute("aria-expanded")).toBe("true");
  container.querySelector<HTMLSelectElement>("[data-model-picker]")?.focus();
  await act(async () => user.keyboard("{Escape}"));
  expect(container.querySelector("dialog[open]")).toBeNull();
  button("Stop").focus();
  await act(async () => user.keyboard("{Escape}"));
  expect(container.querySelector("dialog[open]")).toBeTruthy();
  await act(async () => user.tab({ shift: true }));
  await act(async () => user.keyboard("{Enter}"));
  expect(button("Stop")).toBe(document.activeElement);
  await act(async () => user.keyboard("{Escape}"));
  await act(async () => user.keyboard("{Enter}"));
  await settle();
  expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')?.disabled).toBe(
    false,
  );
});
test("transcript search marks rows once typing pauses, and Enter applies what was typed at once", async () => {
  await api.invoke("workbench.create", { folder: "/mock/transcript-search", name: "Search" });
  await mount();
  const user = userEvent.setup();
  button("New session").click();
  await settle();
  const message = container.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Message"]',
  ) as HTMLTextAreaElement;
  await act(async () => user.type(message, "Needle note{Enter}"));
  await vi.waitFor(() =>
    expect(container.querySelector('[data-message-kind="user"]')?.textContent).toContain("Needle"),
  );
  await vi.waitFor(() => expect(button("Send")).toBeTruthy(), { timeout: 5000 });
  await settle();
  const scrolled = vi.fn(function (this: Element) {
    return this;
  });
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scrolled;
  const highlights = new Map<string, { ranges: Range[] }>();
  const globals = globalThis as Record<string, unknown>;
  const saved = { CSS: globals.CSS, Highlight: globals.Highlight };
  globals.CSS = { highlights };
  globals.Highlight = class {
    ranges: Range[];
    constructor(...ranges: Range[]) {
      this.ranges = ranges;
    }
  };
  onTestFinished(() => {
    Element.prototype.scrollIntoView = original;
    Object.assign(globals, saved);
  });
  await act(async () => user.keyboard("{Control>}f{/Control}"));
  const box = container.querySelector<HTMLInputElement>(
    '.transcript-search input[type="search"]',
  ) as HTMLInputElement;
  const marked = () => container.querySelectorAll('[data-search-match="true"]').length;
  await act(async () => user.type(box, "Needle"));
  expect(marked()).toBe(0);
  await vi.waitFor(() => expect(marked()).toBeGreaterThan(0));
  await act(async () => user.type(box, " zzz"));
  await vi.waitFor(() => expect(marked()).toBe(0));
  await act(async () => user.clear(box));
  await act(async () => user.type(box, "Needle{Enter}"));
  expect(marked()).toBeGreaterThan(0);
  const ranges = highlights.get("transcript-search")?.ranges ?? [];
  expect(ranges.map((range) => range.toString())).toContain("Needle");
  const target = scrolled.mock.contexts.at(-1) as Element;
  expect(target.closest("[data-search-match]")).toBeTruthy();
  expect(target.hasAttribute("data-search-match")).toBe(false);
  await act(async () => user.keyboard("{Escape}"));
  expect(highlights.has("transcript-search")).toBe(false);
});
test("a failed rename shows its error in the session list, above the rows", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  const invoke = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation(async (channel, args) => {
    if (channel === "session.rename") throw { code: "BUSY", messageKey: "errors.BUSY" };
    return invoke(channel, args);
  });
  await mount();
  const user = userEvent.setup();
  const row = container.querySelector("[data-session]")?.parentElement as HTMLElement;
  (row.querySelector("summary") as HTMLElement).focus();
  await act(async () => user.keyboard("{Enter}"));
  row.querySelector<HTMLButtonElement>('[aria-label^="Rename"]')?.focus();
  await act(async () => user.keyboard("{Enter}"));
  await act(async () => user.keyboard("{Control>}a{/Control}Renamed{Enter}"));
  await settle();
  const alert = container.querySelector('.session-list [role="alert"]');
  expect(alert?.getAttribute("data-i18n")).toBe("errors.BUSY");
  const first = container.querySelector(".session-list [data-session]") as Node;
  expect((alert as Node).compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(container.querySelector('.workbench-navigation ~ [role="alert"]')).toBeNull();
});
test("session list creation, rename, confirmed delete and tool details work by keyboard alone", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  const user = userEvent.setup();
  button("New session").focus();
  await act(async () => user.keyboard("{Enter}"));
  await settle();
  expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')?.disabled).toBe(
    false,
  );
  const id = container.querySelector('[data-session][aria-current="page"]')?.getAttribute("data-session");
  const row = container.querySelector(`[data-session="${id}"]`)?.parentElement as HTMLElement;
  const actions = row.querySelector("summary") as HTMLElement;
  actions.focus();
  await act(async () => user.keyboard("{Enter}"));
  row.querySelector<HTMLButtonElement>('[aria-label^="Rename"]')?.focus();
  await act(async () => user.keyboard("{Enter}"));
  expect(document.activeElement?.tagName).toBe("INPUT");
  await act(async () => user.keyboard("{Control>}a{/Control}"));
  await act(async () => user.keyboard("Keyboard Session{Enter}"));
  await settle();
  expect((await api.invoke("session.list", {})).find((s) => s.id === id)?.title).toBe("Keyboard Session");
  actions.focus();
  await act(async () => user.keyboard("{Enter}"));
  const deletion = row.querySelector<HTMLButtonElement>('[aria-label^="Delete"]') as HTMLButtonElement;
  deletion.focus();
  await act(async () => user.keyboard("{Enter}"));
  expect(container.querySelector("dialog[open]")).toBeTruthy();
  await act(async () => user.keyboard("{Enter}"));
  expect((await api.invoke("session.list", {})).some((s) => s.id === id)).toBe(true);
  expect(document.activeElement).toBe(actions);
  await act(async () => user.keyboard("{Enter}"));
  deletion.focus();
  await act(async () => user.keyboard("{Enter}"));
  await act(async () => user.tab());
  expect(document.activeElement?.getAttribute("data-action")).toBe("confirm-delete");
  await act(async () => user.keyboard("{Enter}"));
  await settle();
  expect((await api.invoke("session.list", {})).some((s) => s.id === id)).toBe(false);
  const toolsId = (await api.invoke("session.list", {})).find((s) => s.title === "Tool rows")?.id;
  container.querySelector<HTMLButtonElement>(`[data-session="${toolsId}"]`)?.focus();
  await act(async () => user.keyboard("{Enter}"));
  await settle();
  const group = container.querySelector<HTMLButtonElement>("[data-tool-group] > section > button");
  if (group?.getAttribute("aria-expanded") === "false") {
    group.focus();
    await act(async () => user.keyboard(" "));
  }
  const summary = container.querySelector<HTMLElement>("[data-tool-row] button") as HTMLElement;
  summary.focus();
  await act(async () => user.keyboard(" "));
  expect(summary.getAttribute("aria-expanded") === "true").toBe(true);
  expect(summary.parentElement?.textContent).toContain("Source line");
}, 15_000);
test("context-limit retains full history and accepts another instruction; Context and Markdown are safe", async () => {
  const { config } = await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await api.invoke("workbench.config.update", {
    workbenchId: config.id,
    patch: { interface: { right_panel_tabs: [...config.interface.right_panel_tabs, "context"] } },
  });
  await mount();
  const list = await api.invoke("session.list", {}),
    id = list.find((s) => s.title === "Context limit")?.id as string;
  container.querySelector<HTMLButtonElement>(`[data-session="${id}"]`)?.focus();
  const user = userEvent.setup();
  await act(async () => user.keyboard("{Enter}"));
  await settle();
  const full = (await api.invoke("session.get", { sessionId: id })).snapshot.items.find(
    (i) => i.kind === "user",
  ) as { text: string };
  expect(container.querySelector('[data-message-kind="user"] .markdown')?.textContent).toBe(
    full.text.trimEnd(),
  );
  const input = container.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Message"]',
  ) as HTMLTextAreaElement;
  input.focus();
  await act(async () => user.keyboard("Short instruction{Enter}"));
  await settle();
  expect(
    (await api.invoke("session.get", { sessionId: id })).snapshot.items
      .filter((i) => i.kind === "user")
      .at(-1),
  ).toMatchObject({ text: "Short instruction" });
  expect(container.querySelector('[data-message-kind="user"] .markdown')?.textContent).toBe(
    full.text.trimEnd(),
  );
  if (!container.querySelector('[data-panel="right"]')) {
    await act(async () => container.querySelector<HTMLButtonElement>('[data-toggle="right"]')?.click());
  }
  await act(async () => container.querySelector<HTMLButtonElement>("#tab-context")?.click());
  await vi.waitFor(() => {
    const context = container.querySelector(".context-tab")?.textContent;
    expect(context).toContain(".vera/WORKBENCH.md");
    expect(context).toContain("create-plugin");
  });
  const code = container.querySelector("code.language-c .hljs-type");
  expect(code?.textContent).toBe("int");
});
test("model picker offers only the ticked models of a provider", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  const profile = (id: string) => ({
    id,
    name: id,
    contextWindow: 32768,
    maxOutputTokens: 4096,
    reasoningOptions: [],
  });
  await api.invoke("providers.save", {
    provider: "custom",
    config: {
      name: "Ticked bench",
      baseUrl: "http://127.0.0.1:8001/v1",
      model: "first-model",
      contextWindow: 32768,
      maxOutputTokens: 4096,
      protocol: "lmstudio",
      models: [profile("first-model"), profile("second-model")],
    },
  });
  await mount();
  await act(async () => button("New session").click());
  await settle();
  const values = [
    ...(container.querySelector<HTMLSelectElement>('select[aria-label="Model"]') as HTMLSelectElement)
      .options,
  ].map((option) => option.value);
  expect(values).toContain("custom:ticked-bench/first-model");
  expect(values).not.toContain("custom:ticked-bench/second-model");
});
test("model picker uses configured catalogs and confirms the session model", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await api.invoke("providers.save", {
    provider: "custom",
    config: {
      name: "Bench model",
      baseUrl: "http://127.0.0.1:8000/v1",
      model: "bench-chat",
      contextWindow: 32768,
      maxOutputTokens: 4096,
    },
  });
  await mount();
  await act(async () => button("New session").click());
  await settle();
  const picker = container.querySelector<HTMLSelectElement>(
    'select[aria-label="Model"]',
  ) as HTMLSelectElement;
  expect([...picker.options].map((o) => o.value)).toContain("custom:bench-model/bench-chat");
  const user = userEvent.setup();
  await act(async () => user.selectOptions(picker, "custom:bench-model/bench-chat"));
  await settle();
  const id = container
    .querySelector('[data-session][aria-current="page"]')
    ?.getAttribute("data-session") as string;
  expect((await api.invoke("session.get", { sessionId: id })).snapshot.modelRef).toBe(
    "custom:bench-model/bench-chat",
  );
  expect(picker.value).toBe("custom:bench-model/bench-chat");
  const invoke = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((channel, request) =>
    channel === "session.model.set" || channel === "session.send"
      ? Promise.reject({ code: "BUSY" })
      : invoke(channel, request),
  );
  await act(async () => user.selectOptions(picker, ""));
  await settle();
  expect(picker.value).toBe("custom:bench-model/bench-chat");
  const input = container.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Message"]',
  ) as HTMLTextAreaElement;
  input.focus();
  await act(async () => user.keyboard("Preserved draft{Enter}"));
  await settle();
  expect(input.value).toBe("Preserved draft");
  expect(container.querySelectorAll('[data-message-kind="user"]')).toHaveLength(0);
});
test("Markdown keeps remote content inert and citation syntax in code unmodified", async () => {
  await mount(
    createElement(Markdown, {
      text: "**Grounded** [[board.txt#L1-L2]]\n\n```text\n[[inside-code]]\n```\n\n[Remote](https://example.com/) ![External image](https://example.com/image.png) <script>attack()</script>",
      citations: [{ ref: "board.txt#L1-L2", valid: true }],
    }),
  );
  expect(container.querySelectorAll("[data-citation]")).toHaveLength(1);
  expect(container.querySelector("code")?.textContent).toContain("[[inside-code]]");
  expect(container.querySelector("strong")?.textContent).toBe("Grounded");
  expect(container.querySelector("script,img,a[href]")).toBeNull();
});
test("permission picker confirms mode and new sessions inherit the workbench default", async () => {
  await api.invoke("workbench.create", {
    folder: "/mock/new-default-permissions",
    name: "Default permissions",
  });
  await api.invoke("workbench.config.update", { patch: { agent: { permission_mode: "auto-edit" } } });
  await mount();
  await act(async () => button("New session").click());
  await settle();
  const picker = container.querySelector<HTMLSelectElement>('select[aria-label="Permission mode"]');
  expect(picker, container.innerHTML).toBeTruthy();
  if (!picker) throw Error("Permission picker is missing.");
  expect(picker?.value).toBe("auto-edit");
  await act(async () => userEvent.setup().selectOptions(picker, "read-only"));
  await settle();
  expect(picker?.value).toBe("read-only");
});
test("approval card renders exact inline diff, byte count and keyboard controls", async () => {
  const state = emptySessionState();
  state.activeTurnId = "turn";
  state.status = "awaiting_approval";
  state.items.push({ kind: "tool", id: "call", turnId: "turn", name: "edit", args: {}, status: "running" });
  state.approvals.push({
    approvalId: `apv_${"0".repeat(26)}`,
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "edit",
    path: "f.txt",
    diff: "--- f.txt\n+++ f.txt\n@@ -1 +1 @@\n-old\n+new",
    bytes: 4,
    decision: null,
  });
  await mount(createElement(Transcript, { state, reasoning: {}, updates: {}, retry: () => {}, search: "" }));
  expect(container.querySelector("[data-approval-card]")).toBeTruthy();
  expect(container.querySelector(".diff-added")?.textContent).toBe("+new\n");
  expect(button("Approve")).toBeTruthy();
  expect(button("Deny")).toBeTruthy();
  expect(container.textContent).toContain("4 bytes");
});
test.each(["a", "d"])(
  "focused approval %s locks composer, records digest and updates sidebar",
  async (key) => {
    await api.invoke("workbench.open", { folder: "/mock/demo-board" });
    await api.invoke("workbench.config.update", { patch: { agent: { permission_mode: "ask" } } });
    await mount();
    await act(async () => button("New session").click());
    await settle();
    const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]');
    expect(input).toBeTruthy();
    if (!input) throw Error("Message input is missing.");
    const user = userEvent.setup();
    input.focus();
    await act(async () => user.keyboard("Edit notes{Enter}"));
    await settle();
    const card = container.querySelector<HTMLElement>("[data-approval-card]");
    expect(card).toBeTruthy();
    if (!card) throw Error("Approval card is missing.");
    expect(input.disabled).toBe(false);
    expect(button("Send").disabled).toBe(true);
    expect(
      container.querySelector('[aria-current="page"] [data-session-status="awaiting_approval"]'),
    ).toBeTruthy();
    const id = container.querySelector('[data-session][aria-current="page"]')?.getAttribute("data-session");
    if (!id) throw Error("Session identity is missing.");
    const expected = (await api.invoke("session.get", { sessionId: id })).snapshot.approvals.at(-1);
    expect(expected).toBeDefined();
    if (!expected) throw Error("Approval identity is missing.");
    const invoke = api.invoke.bind(api),
      spy = vi.spyOn(api, "invoke").mockImplementation(invoke);
    card.focus();
    await act(async () => user.keyboard(key));
    await settle();
    expect(spy).toHaveBeenCalledWith("session.approval.decide", {
      sessionId: id,
      approvalId: expected.approvalId,
      requestSha256: expected.requestSha256,
      decision: key === "a" ? "approved" : "denied",
    });
    expect((await api.invoke("session.get", { sessionId: id })).snapshot.approvals.at(-1)?.decision).toBe(
      key === "a" ? "approved" : "denied",
    );
    expect(input.disabled).toBe(false);
  },
);

test("a page opened while a workbench closes stays open when the close completes", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  const original = api.invoke.bind(api);
  let finish: () => void = () => {};
  const closing = new Promise<void>((done) => {
    finish = done;
  });
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "workbench.close") await closing;
    return original(channel as never, request as never);
  }) as typeof api.invoke);
  await mount();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="close-workbench"]')?.click(),
  );
  const shown = () => {
    const page = container.querySelector("[data-workbench-create]");
    return !!page && !page.closest("[hidden]");
  };
  await act(async () => button("New Workbench").click());
  expect(shown()).toBe(true);
  await act(async () => finish());
  await settle();
  expect(shown()).toBe(true);
  await expect(api.invoke("workbench.config.get", {})).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("Settings selects one page with vertical tabs, including placeholders and keyboard navigation", async () => {
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-toggle="sidebar"]')?.click());
  await act(async () => container.querySelector<HTMLButtonElement>('[data-i18n="nav.settings"]')?.click());
  await settle();
  expect(container.querySelector("#sidebar")?.getAttribute("data-collapsed")).toBe("false");
  const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tablist"] [role="tab"]')];
  expect(tabs.map((tab) => tab.dataset.section)).toEqual([
    "providers",
    "web",
    "appearance",
    "commands",
    "roles",
    "dictation",
    "shortcuts",
    "updates",
    "data",
    "import-chats",
    "advanced",
    "about",
  ]);
  function visibleSections() {
    return [...container.querySelectorAll<HTMLElement>("[data-settings-section]")]
      .filter((node) => !node.closest("[hidden]"))
      .map((node) => node.dataset.settingsSection);
  }
  expect(visibleSections()).toEqual(["appearance"]);
  for (const tab of tabs) {
    const main = container.querySelector<HTMLElement>("#main-content");
    if (main) main.scrollTop = 120;
    await act(async () => tab.click());
    expect(main?.scrollTop).toBe(0);
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(visibleSections()).toEqual([tab.dataset.section]);
    expect(container.querySelectorAll('[role="tab"][tabindex="0"]')).toHaveLength(1);
  }
  const last = tabs.at(-1);
  await act(async () => {
    last?.focus();
    last?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  expect(document.activeElement).toBe(tabs[0]);
  expect(visibleSections()).toEqual(["providers"]);
  await act(async () => tabs[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(document.activeElement).toBe(last);
  expect(visibleSections()).toEqual(["about"]);
});

test("session context details stay closed until requested and editor grows and shrinks", async () => {
  const bench = await api.invoke("workbench.create", { folder: "/mock/compact-session", name: "Compact" });
  const session = await api.invoke("session.create", { workbenchId: bench.config.id });
  await mount(
    createElement(SessionWorkspace, {
      id: session.id,
      workbenchId: bench.config.id,
      changed: () => {},
      readOnly: false,
    }),
  );
  expect(container.querySelector("[data-usage]")).toBeNull();
  expect(container.querySelector('[data-action="show-context"]')).toBeTruthy();
  expect(container.querySelector('[data-action="show-activity"]')).toBeNull();
  expect(container.textContent).not.toContain("Export Markdown");
  const input = container.querySelector<HTMLTextAreaElement>("textarea") as HTMLTextAreaElement;
  Object.defineProperty(input, "scrollHeight", { configurable: true, get: () => (input.value ? 160 : 40) });
  await typeText(input, "Line one\nLine two");
  expect(input.style.height).toBe("160px");
  await typeText(input, "");
  expect(input.style.height).toBe("40px");
  const ring = container.querySelector<HTMLButtonElement>('[data-action="show-context"]');
  const user = userEvent.setup();
  ring?.focus();
  await act(async () => user.keyboard("{Enter}"));
  const dialog = container.querySelector("dialog[open]");
  expect(dialog?.querySelector("h2")?.textContent).toBe("Usage and Limits");
  expect(Array.from(dialog?.querySelectorAll("h3") ?? [], (heading) => heading.textContent)).toEqual([
    "Model context",
    "Usage in this session",
    "Provider limits · None",
  ]);
  expect(dialog?.querySelector("[data-usage]")).toBeTruthy();
  dialog?.querySelector<HTMLButtonElement>("header button")?.focus();
  await act(async () => dialog?.dispatchEvent(new Event("cancel", { cancelable: true })));
  expect(container.querySelector("dialog[open]")).toBeNull();
  expect(document.activeElement).toBe(ring);
  await act(async () => user.keyboard("{Enter}"));
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="close-inspector"]')?.click(),
  );
  expect(container.querySelector("[data-usage]")).toBeNull();
  expect(document.activeElement).toBe(ring);
});

test.each([false, true])(
  "keeps an invalid composer reply in the draft while a question is pending (image %s)",
  async (image) => {
    const bench = await api.invoke("workbench.create", {
      folder: `/mock/question-reply-${image}`,
      name: "Question",
    });
    const session = await api.invoke("session.create", { workbenchId: bench.config.id });
    const view = await api.invoke("session.get", { sessionId: session.id });
    const question = {
      questionId: "q_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
      callId: "ask",
      turnId: "turn",
      question: "Choose a profile",
      choices: ["Quiet", "Fast"],
      recommended: null,
      deadline: null,
    };
    const snapshot = applySessionEvent(
      applySessionEvent(view.snapshot, { type: "turn.started", turnId: question.turnId }),
      { type: "question.requested", question },
    );
    const invoke = api.invoke.bind(api);
    const observed = vi.spyOn(api, "invoke").mockImplementation((async (channel, request) => {
      if (channel === "session.get") return { ...view, snapshot };
      if (channel === "session.question.answer") return {};
      return invoke(channel, request);
    }) as typeof api.invoke);
    if (image) {
      const original = globalThis.URL;
      onTestFinished(() => {
        globalThis.URL = original;
      });
      vi.stubGlobal(
        "URL",
        Object.assign(class extends URL {}, {
          createObjectURL: () => "blob:test",
          revokeObjectURL: () => {},
        }),
      );
    }
    await mount(
      createElement(
        AttachmentsContext.Provider,
        {
          value: {
            full: false,
            list: () => [],
            remove: () => {},
            clear: () => {},
            imageDraft: () => ({
              pending: false,
              images: image ? [{ name: "board.png", path: "board.png", thumbnail: "AAAA" }] : [],
            }),
          },
        },
        createElement(SessionWorkspace, {
          id: session.id,
          workbenchId: bench.config.id,
          changed: () => {},
          readOnly: false,
        }),
      ),
    );
    const input = container.querySelector<HTMLTextAreaElement>("#chat-message")!;
    const submit = container.querySelector<HTMLButtonElement>('[data-action="send-message"]')!;
    const draft = image ? "Photo of the board" : "x".repeat(2001);
    await typeText(input, draft);
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    await act(async () => submit.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      image ? "Remove the images" : "Shorten your answer to 2000 characters",
    );
    expect(input.value).toBe(draft);
    expect(
      observed.mock.calls.some(
        ([channel]) => channel === "session.send" || channel === "session.question.answer",
      ),
    ).toBe(false);
    if (!image) {
      await typeText(input, "Quiet please");
      await act(async () => submit.click());
      expect(observed).toHaveBeenCalledWith("session.question.answer", {
        workbenchId: bench.config.id,
        sessionId: session.id,
        questionId: question.questionId,
        reply: { kind: "text", text: "Quiet please" },
      });
      expect(input.value).toBe("");
    }
  },
);

test("session ellipsis exports its own row and archives/restores without duplicate workspace actions", async () => {
  await api.invoke("workbench.create", { folder: "/mock/menu-board", name: "Menu board" });
  const first = await api.invoke("session.create", {});
  const target = await api.invoke("session.create", {});
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>(`[data-session="${first.id}"]`)?.click());
  await settle();
  const observed = vi.spyOn(api, "invoke");
  const row = () => container.querySelector(`[data-session="${target.id}"]`)?.parentElement as HTMLElement;
  const menu = row().querySelector("details") as HTMLDetailsElement;
  await act(async () => {
    menu.open = true;
  });
  const exportButton = [...row().querySelectorAll("button")].find((b) => b.textContent === "Export Markdown");
  await act(async () => exportButton?.click());
  await settle();
  expect(observed.mock.calls).toContainEqual(["session.export", { sessionId: target.id, format: "md" }]);
  expect(container.querySelector(".session-workspace")?.textContent).not.toContain("Export Markdown");
  await act(async () => row().querySelector<HTMLButtonElement>('[data-action="archive-session"]')?.click());
  await settle();
  expect((await api.invoke("session.list", {})).find((s) => s.id === target.id)?.archived).toBe(true);
  expect(container.querySelector(`.archived-sessions [data-session="${target.id}"]`)).toBeTruthy();
  await act(async () => row().querySelector<HTMLButtonElement>('[data-action="restore-session"]')?.click());
  await settle();
  expect((await api.invoke("session.list", {})).find((s) => s.id === target.id)?.archived).toBe(false);
});

test("workbench session disclosure is a visible icon button with translated state tooltip", async () => {
  const bench = await api.invoke("workbench.create", {
    folder: "/mock/disclosure-bench",
    name: "Disclosure bench",
  });
  await mount();
  const group = container.querySelector(`[data-workbench-entry="${bench.config.id}"]`) as HTMLElement;
  const toggle = group.querySelector<HTMLButtonElement>(".workbench-sessions-toggle");
  expect(toggle).toBeTruthy();
  expect(toggle?.querySelector("svg")).toBeTruthy();
  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(toggle?.title).toBe("Hide sessions: Disclosure bench");
  await act(async () => toggle?.click());
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(toggle?.title).toBe("Show sessions: Disclosure bench");
  expect(document.getElementById(toggle?.getAttribute("aria-controls") ?? "")?.hidden).toBe(true);
  await act(async () => toggle?.click());
  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(group.querySelector<HTMLButtonElement>(".workbench-group-name")?.textContent).toContain(
    "Disclosure bench",
  );
});

test.each([false, true])(
  "composer stages model-declared reasoning during a turn (read-only=%s)",
  async (disabled) => {
    const bench = await api.invoke("workbench.create", {
      folder: `/mock/reasoning-${disabled}`,
      name: "Reasoning",
    });
    const original = api.invoke;
    let selected: string | null = null;
    const invoke: typeof api.invoke = async (channel, request) => {
      if (channel === "session.reasoning.get" || channel === "session.reasoning.set") {
        if (channel === "session.reasoning.set")
          selected = (request as { reasoning: string | null }).reasoning;
        return { modelRef: "chatgpt/future", options: ["low", "high", "ultra"], selected } as never;
      }
      return original(channel, request);
    };
    vi.spyOn(api, "invoke").mockImplementation(invoke);
    const state = {
      ...emptySessionState(),
      modelRef: "chatgpt/future",
      activeTurnId: "turn-live",
      status: "running" as const,
    };
    const send = vi.fn(async () => false);
    const render = (next: typeof state | ReturnType<typeof emptySessionState>, controlsDisabled = false) =>
      createElement(Composer, {
        sessionId: "session_reasoning",
        workbenchId: bench.config.id,
        state: next,
        disabled,
        controlsDisabled,
        send,
        stop: () => {},
        setModel: async () => {},
        setMode: async () => {},
      });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await mount(render(state), client);
    const picker = container.querySelector<HTMLSelectElement>("[data-reasoning-picker]");
    expect(picker).toBeTruthy();
    if (!picker) throw Error("Missing reasoning picker");
    expect([...picker.options].map((o) => o.value)).toEqual(["", "low", "high", "ultra"]);
    expect(picker?.disabled).toBe(disabled);
    if (disabled) return;
    await act(async () => userEvent.selectOptions(picker, "high"));
    await settle();
    expect(selected).toBeNull();
    expect(picker?.value).toBe("high");
    const input = container.querySelector("textarea") as HTMLTextAreaElement;
    await typeText(input, "Try this with high reasoning");
    const rerender = (next: Parameters<typeof render>[0], controlsDisabled = false) =>
      act(async () =>
        root.render(createElement(QueryClientProvider, { client }, render(next, controlsDisabled))),
      );
    const held = () => container.querySelector("[data-next-turn-send]");
    expect(button("Send").disabled).toBe(false);
    await act(async () => button("Send").click());
    expect(send).not.toHaveBeenCalled();
    expect(held()?.textContent).toBe(i18n.t("chat.nextTurnSendHeld"));
    expect(button("Send").disabled).toBe(true);
    await act(async () => button(i18n.t("chat.nextTurnSendCancel")).click());
    expect(held()).toBeNull();
    expect(button("Send").disabled).toBe(false);
    await act(async () => button("Send").click());
    expect(held()).toBeTruthy();
    await rerender(state, true);
    await rerender({ ...state, activeTurnId: null, status: "idle" });
    await settle();
    expect(send).not.toHaveBeenCalled();
    expect(held()).toBeNull();
    await rerender(state);
    await act(async () => userEvent.selectOptions(picker, ""));
    expect(selected).toBeNull();
    expect(button("Send").disabled).toBe(false);
    await act(async () => userEvent.selectOptions(picker, "high"));
    await act(async () => button("Send").click());
    expect(send).not.toHaveBeenCalled();
    await rerender({ ...state, activeTurnId: null, status: "idle" });
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("Try this with high reasoning", undefined, {
      modelRef: "chatgpt/future",
      reasoning: "high",
    });
    expect(held()).toBeNull();
    expect(input.value).toBe("Try this with high reasoning");
    expect(picker.value).toBe("high");
    send.mockResolvedValueOnce(true);
    await act(async () => button("Send").click());
    expect(input.value).toBe("");
    expect(picker.value).toBe("");
  },
);

test("citations and Files rows open documents as tabs of the chat area, never in the right panel", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  const list = await api.invoke("session.list", {});
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(`[data-session="${list.find((s) => s.title === "Tool rows")?.id}"]`)
      ?.click(),
  );
  await settle();
  const panel = () => container.querySelector<HTMLElement>("#right-panel");
  const tabs = () =>
    [...container.querySelectorAll<HTMLElement>('[data-document-tabs] [role="tab"]')].map((tab) => [
      tab.textContent,
      tab.getAttribute("aria-selected"),
    ]);
  const chip = () => container.querySelector<HTMLButtonElement>('[data-citation="valid"]');
  expect(tabs()).toEqual([["Chat", "true"]]);
  chip()?.focus();
  await act(async () => chip()?.click());
  await settle();
  expect(container.querySelector("dialog[open], .document-dialog")).toBeNull();
  expect(panel()).toBeNull();
  expect(tabs()).toEqual([
    ["Chat", "false"],
    ["board.txt", "true"],
  ]);
  expect(container.querySelector('[data-source-current] [data-line="1"]')?.getAttribute("aria-current")).toBe(
    "true",
  );
  expect(container.querySelector("[data-source-current]")?.contains(document.activeElement)).toBe(true);
  await act(async () =>
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await settle();
  expect(tabs()[0]).toEqual(["Chat", "true"]);
  expect(container.querySelector('textarea[aria-label="Message"]')?.hasAttribute("disabled")).toBe(false);
  expect(document.activeElement).toBe(chip());
  await act(async () => button("New Workbench").click());
  expect(container.querySelector("[data-document-tabs]")).toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-toggle="right"]')?.click());
  expect(container.querySelector("#tab-source")).toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>("#tab-docs")?.click());
  await settle();
  const docsFolder = container.querySelector<HTMLElement>('[role="treeitem"][data-tree-path="docs"]');
  if (docsFolder?.getAttribute("aria-expanded") === "false") {
    await act(async () => docsFolder.click());
    await settle();
  }
  await act(async () => container.querySelector<HTMLElement>('[data-document="docs/a.md"]')?.click());
  await settle();
  expect(tabs()).toEqual([
    ["Chat", "false"],
    ["board.txt", "false"],
    ["a.md", "true"],
  ]);
  expect(container.querySelector('[data-source-current] [data-heading="power"]')).not.toBeNull();
});

test("each session keeps its own document tabs while the user moves between sessions", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  const list = await api.invoke("session.list", {});
  const openSession = async (title: string) => {
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(`[data-session="${list.find((s) => s.title === title)?.id}"]`)
        ?.click(),
    );
    await settle();
  };
  const tabs = () =>
    [...container.querySelectorAll<HTMLElement>('[data-document-tabs] [role="tab"]')].map(
      (tab) => tab.textContent,
    );
  await openSession("Tool rows");
  await act(async () => container.querySelector<HTMLButtonElement>('[data-citation="valid"]')?.click());
  await settle();
  expect(tabs()).toEqual(["Chat", "board.txt"]);
  await openSession("Invalid citation");
  expect(tabs()).toEqual(["Chat"]);
  await openSession("Tool rows");
  expect(tabs()).toEqual(["Chat", "board.txt"]);
  expect(
    container.querySelector('[data-document-tabs] [role="tab"][aria-selected="true"]')?.textContent,
  ).toBe("board.txt");
});

test("keeps a provider and its key on Cancel and removes them after confirmation", async () => {
  await api.invoke("providers.save", { provider: "openai", apiKey: "fixture-key", model: "mock-openai" });
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-i18n="nav.settings"]')?.click());
  await act(async () => container.querySelector<HTMLButtonElement>("#settings-tab-providers")?.click());
  const remove = await vi.waitFor(() => {
    const node = container.querySelector<HTMLButtonElement>(
      '[data-provider="openai"] button[aria-label^="Remove"]',
    );
    expect(node).toBeTruthy();
    return node;
  });
  await act(async () => remove?.click());
  await answerConfirmation(false);
  expect((await api.invoke("providers.list", {})).openai.configured).toBe(true);
  await act(async () => remove?.click());
  await answerConfirmation(true);
  expect((await api.invoke("providers.list", {})).openai.configured).toBe(false);
});

test("confirms and saves the global delegated Full Access setting", async () => {
  await api.invoke("workbench.create", { folder: "/mock/delegation-settings", name: "Delegation settings" });
  const session = await api.invoke("session.create", {});
  await api.invoke("session.mode.set", { sessionId: session.id, mode: "bypass", acknowledged: true });
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-i18n="nav.settings"]')?.click());
  const data = await vi.waitFor(() => {
    const node = container.querySelector<HTMLButtonElement>("#settings-tab-data");
    expect(node).toBeTruthy();
    return node;
  });
  await act(async () => data?.click());
  const toggle = () => container.querySelector<HTMLInputElement>("#delegated-full-access");
  const press = async (selector: string) =>
    act(async () => container.querySelector<HTMLButtonElement>(selector)?.click());
  await vi.waitFor(() => expect(toggle()?.disabled).toBe(false));
  expect(toggle()?.checked).toBe(false);
  await act(async () => toggle()?.click());
  expect((await api.invoke("app.settings.delegatedFullAccess.get", {})).enabled).toBe(false);
  await press("[data-settings-save]");
  expect(container.querySelector("dialog[open]")?.textContent).toContain(
    "Allow Full Access for delegated tasks",
  );
  await press("[data-confirmation-cancel]");
  expect(toggle()?.checked).toBe(true);
  expect((await api.invoke("app.settings.delegatedFullAccess.get", {})).enabled).toBe(false);
  await press("[data-settings-save]");
  await press("[data-confirmation-accept]");
  await vi.waitFor(async () =>
    expect((await api.invoke("app.settings.delegatedFullAccess.get", {})).enabled).toBe(true),
  );
  await act(async () => toggle()?.click());
  expect((await api.invoke("app.settings.delegatedFullAccess.get", {})).enabled).toBe(true);
  await press("[data-settings-save]");
  await vi.waitFor(async () =>
    expect((await api.invoke("app.settings.delegatedFullAccess.get", {})).enabled).toBe(false),
  );
});

test("enables and saves the question timeout from one settings row", async () => {
  await api.invoke("workbench.create", { folder: "/mock/question-timeout", name: "Question timeout" });
  await mount();
  const click = async (selector: string) => {
    const target = await vi.waitFor(() => {
      const node = container.querySelector<HTMLButtonElement>(selector);
      expect(node).toBeTruthy();
      return node;
    });
    await act(async () => target?.click());
    await settle();
  };
  await click('.workbench-group-name[aria-current="page"]');
  await click('[data-action="edit-workbench-overview"]');
  await click('[data-project-section="agent"]');
  const row = container.querySelector(".workbench-question-setting");
  expect(row?.textContent).toBe("Use recommended answers after a timeout (min)");
  for (const language of ["en", "ro", "de", "fr"]) {
    const question = i18n.getResourceBundle(language, "translation").question as Record<string, string>;
    expect(question.timeoutEnabled, language).toMatch(/ \([^)]+\)$/);
    expect(question, language).not.toHaveProperty("timeoutUnit");
  }
  const toggle = row?.querySelector<HTMLInputElement>('input[role="switch"]');
  const minutes = row?.querySelector<HTMLInputElement>('input[type="number"]');
  expect(toggle?.checked).toBe(false);
  expect(minutes?.disabled).toBe(true);
  await act(async () => toggle?.click());
  expect(minutes?.disabled).toBe(false);
  expect(minutes?.value).toBe("5");
  await act(async () => toggle?.click());
  expect(minutes?.disabled).toBe(true);
  await act(async () => toggle?.click());
  const user = userEvent.setup();
  await act(async () => {
    if (!minutes) throw new Error("Question timeout input missing");
    await user.clear(minutes);
    await user.type(minutes, "9");
    button("Save").click();
  });
  await vi.waitFor(async () => {
    expect((await api.invoke("workbench.config.get", {})).config.agent.question_timeout_minutes).toBe(9);
  });
});

test("index updates and late snapshots stay inside the sidebar, Files and overview status consumers", async () => {
  const { config, indexLease } = await api.invoke("workbench.create", {
    folder: "/mock/status-lease",
    name: "Status lease",
  });
  const { id } = await api.invoke("session.create", {});
  const scope = { workbenchId: config.id, indexLease };
  const delegates = new Set<(event: WorkbenchEvent) => void>();
  const subscribe = api.subscribe.bind(api);
  vi.spyOn(api, "subscribe").mockImplementation(((topic: string, ...args: unknown[]) => {
    const off = (subscribe as (...args: unknown[]) => () => void)(topic, ...args);
    if (topic !== "workbench" || args[0] !== config.id) return off;
    const handler = args[1] as (event: WorkbenchEvent) => void;
    delegates.add(handler);
    return () => {
      delegates.delete(handler);
      off();
    };
  }) as typeof api.subscribe);
  const indexing = (revision: number, processed: number): DocumentIndexStatus => ({
    ...scope,
    revision,
    state: "indexing",
    searchable: processed,
    progress: { total: 250, processed, exceptions: 0 },
    guard: null,
    volume: null,
  });
  let late: (status: DocumentIndexStatus) => void = () => {};
  const response = new Promise<DocumentIndexStatus>((resolve) => {
    late = resolve;
  });
  const original = api.invoke.bind(api);
  const invoke = vi
    .spyOn(api, "invoke")
    .mockImplementation(((channel: string, request: unknown) =>
      channel === "docs.status"
        ? response
        : original(channel as never, request as never)) as typeof api.invoke);
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>(`[data-session="${id}"]`)?.click());
  await vi.waitFor(() => expect(container.querySelector("[data-transcript]")).toBeTruthy());
  const reads = invoke.mock.calls.filter(([key]) => key === "session.get").length;
  expect(reads).toBeGreaterThan(0);
  const transcript = container.querySelector("[data-transcript]");
  const badge = () => container.querySelector<HTMLButtonElement>(".workbench-index-status");
  await act(async () => {
    for (let revision = 1; revision <= 120; revision++) {
      for (const on of delegates) on({ type: "index.status", status: indexing(revision, revision) });
    }
    for (const on of delegates)
      on({
        type: "index.status",
        status: {
          ...indexing(240, 240),
          indexLease: indexLease + 1,
        },
      });
    late(indexing(1, 1));
  });
  await settle();
  expect(badge()?.querySelector(".workbench-index-tooltip")?.textContent).toContain("120 of 250 processed");
  expect(container.querySelector("[data-transcript]")).toBe(transcript);
  expect(invoke.mock.calls.filter(([key]) => key === "session.get")).toHaveLength(reads);
  await act(async () => badge()?.click());
  await settle();
  expect(container.querySelector('#panel-docs [data-action="reindex"]')?.getAttribute("aria-busy")).toBe(
    "true",
  );
  expect(container.querySelector("[data-transcript]")).toBe(transcript);
  expect(invoke.mock.calls.filter(([key]) => key === "session.get")).toHaveLength(reads);
  expect(container.querySelector(".workbench-overview .docs-index-status")).toBeNull();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('.workbench-group-name[aria-current="page"]')?.click(),
  );
  await settle();
  const details = container.querySelector(".workbench-overview .docs-index-status");
  expect(details?.textContent).toContain("120 of 250 processed");
  expect(details?.textContent).toContain("120 searchable documents");
  await act(async () => {
    const updated = indexing(121, 117);
    if (!updated.progress) throw new Error("Expected index progress");
    for (const on of delegates)
      on({
        type: "index.status",
        status: { ...updated, progress: { ...updated.progress, processed: 121, exceptions: 4 } },
      });
  });
  await settle();
  expect(container.querySelector(".workbench-overview .docs-index-failures")?.textContent).toContain(
    "File details are unavailable.",
  );
});

test("index status leads to panel settings when the workbench has hidden Files", async () => {
  await api.invoke("workbench.create", {
    folder: "/mock/status-with-files-hidden",
    name: "Files hidden",
    config: { interface: { right_panel_tabs: ["context"] } },
  });
  await mount();
  const badge = container.querySelector<HTMLButtonElement>(".workbench-index-status");
  expect(badge).toBeTruthy();
  badge?.focus();
  await act(async () => userEvent.setup().keyboard("{Enter}"));
  await settle();
  expect(container.querySelector("#tab-docs")).toBeNull();
  expect(document.activeElement).toBe(container.querySelector("[data-configure-panel-tabs]"));
});

test("adopts the edited folder lease and discards Files results from a copied workbench ID", async () => {
  const first = await api.invoke("workbench.create", {
    folder: "/mock/index-original",
    name: "Original index",
  });
  const clone = {
    ...first,
    folder: "/mock/index-clone",
    indexLease: first.indexLease + 1,
    config: { ...first.config, name: "Copied index" },
  };
  const entries = [first, clone].map(({ folder, config: { id, name } }) => ({
    folder,
    id,
    name,
    lastOpened: "2026-11-21T00:00:00Z",
    missing: false,
  }));
  const original = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "workbench.recent") return entries;
    if (channel === "workbench.open") return clone;
    if (channel === "docs.status") {
      const { indexLease } = request as { indexLease: number };
      return {
        workbenchId: first.config.id,
        indexLease,
        revision: 1,
        searchable: 0,
        volume: null,
        guard: null,
        state: indexLease === first.indexLease ? "empty" : "scanning",
        progress: indexLease === first.indexLease ? { total: 0, processed: 0, exceptions: 0 } : null,
      };
    }
    return original(channel as never, request as never);
  }) as typeof api.invoke);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const search = ["docs.search", first.config.id, "private result"];
  const tree = ["docs.tree", first.config.id, "private folder"];
  client.setQueryData(search, { results: [{ path: "original.txt" }] });
  client.setQueryData(tree, { entries: [{ path: "original.txt" }] });
  await mount(createElement(App), client);
  const activeRow = () => container.querySelector('.workbench-group-name[aria-current="page"]');
  expect(activeRow()?.textContent).toBe("Original index");
  const group = [...container.querySelectorAll(".workbench-group")].find(
    (row) => row.querySelector(".workbench-group-name")?.textContent === "Copied index",
  );
  const edit = [...(group?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent === i18n.t("projects.edit"),
  );
  expect(edit).toBeTruthy();
  await act(async () => edit?.click());
  await settle();
  expect(activeRow()?.textContent).toBe("Copied index");
  expect(container.querySelector(".workbench-index-status")?.getAttribute("data-index-state")).toBe(
    "scanning",
  );
  expect(client.getQueryData(search)).toBeUndefined();
  expect(client.getQueryData(tree)).toBeUndefined();
});

test("keeps the Settings guard after a confirmed leave that does not happen, and on keyboard tab moves", async () => {
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-i18n="nav.settings"]')?.click());
  await settle();
  const tab = (id: string) =>
    container.querySelector<HTMLButtonElement>(`[data-section="${id}"]`) as HTMLButtonElement;
  await act(async () => tab("updates").click());
  await settle();
  const channel = container.querySelector<HTMLSelectElement>("#update-channel") as HTMLSelectElement;
  const other = [...channel.options].find((option) => option.value !== channel.value) as HTMLOptionElement;
  await act(async () => userEvent.setup().selectOptions(channel, other.value));
  pickFolders();
  await act(async () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "o", code: "KeyO", ctrlKey: true, bubbles: true }),
    );
  });
  await settle();
  await answerConfirmation(true);
  expect(tab("updates").getAttribute("aria-selected")).toBe("true");
  tab("updates").focus();
  await act(async () => {
    tab("updates").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  await answerConfirmation(false);
  expect(tab("updates").getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(tab("updates"));
  expect((container.querySelector("#update-channel") as HTMLSelectElement).value).toBe(other.value);
});

test("keeps a Settings save error on the page that submitted it", async () => {
  vi.spyOn(api, "updateSettings").mockRejectedValueOnce({ code: "DENIED", messageKey: "errors.DENIED" });
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-i18n="nav.settings"]')?.click());
  await settle();
  const tab = (section: string) => container.querySelector<HTMLButtonElement>(`[data-section="${section}"]`)!;
  await act(async () => tab("updates").click());
  const channel = container.querySelector<HTMLSelectElement>("#update-channel")!;
  await act(async () =>
    userEvent.setup().selectOptions(channel, channel.value === "latest" ? "beta" : "latest"),
  );
  await act(async () => container.querySelector<HTMLButtonElement>("[data-settings-save]")?.click());
  await settle();
  const error = () => container.querySelector('#settings-panel [data-i18n="errors.DENIED"]');
  expect(error()).not.toBeNull();
  await act(async () => tab("appearance").click());
  await answerConfirmation(true);
  expect(tab("appearance").getAttribute("aria-selected")).toBe("true");
  expect(error()).toBeNull();
});

test("asks before leaving a Settings page with unsaved changes and keeps the draft on Stay", async () => {
  await mount();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-i18n="nav.settings"]')?.click());
  await settle();
  const tab = (id: string) =>
    container.querySelector<HTMLButtonElement>(`[data-section="${id}"]`) as HTMLButtonElement;
  await act(async () => tab("updates").click());
  await act(async () => tab("appearance").click());
  expect(container.querySelector("[data-confirmation]")).toBeNull();
  await act(async () =>
    userEvent.setup().selectOptions(container.querySelector<HTMLSelectElement>("#appearance-theme")!, "dark"),
  );
  await act(async () => tab("updates").click());
  await answerConfirmation(false);
  expect(tab("appearance").getAttribute("aria-selected")).toBe("true");
  expect(container.querySelector<HTMLSelectElement>("#appearance-theme")?.value).toBe("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
  await act(async () => container.querySelector<HTMLButtonElement>('[data-i18n="nav.settings"]')?.click());
  expect(container.querySelector("[data-confirmation]")).toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="show-help"]')?.click());
  await answerConfirmation(false);
  expect(container.querySelector('[data-action="leave-settings"]')).not.toBeNull();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="leave-settings"]')?.click(),
  );
  await answerConfirmation(false);
  expect(container.querySelector('[data-action="leave-settings"]')).not.toBeNull();
  await act(async () => tab("updates").click());
  await answerConfirmation(true);
  expect(tab("updates").getAttribute("aria-selected")).toBe("true");
  await act(async () => tab("appearance").click());
  expect(container.querySelector<HTMLSelectElement>("#appearance-theme")?.value).toBe("system");
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(container.querySelector("[data-confirmation]")).toBeNull();
});

test("Stop returns focus to the draft, and a settling action keeps the draft editable", async () => {
  const state = emptySessionState();
  state.activeTurnId = "turn";
  state.status = "running";
  const stop = vi.fn();
  const composer = (controlsDisabled: boolean) =>
    createElement(Composer, {
      state,
      disabled: false,
      controlsDisabled,
      send: vi.fn(async () => true),
      stop,
      setModel: vi.fn(),
      setMode: vi.fn(),
    });
  await mount(composer(false));
  const textarea = () => container.querySelector<HTMLTextAreaElement>("textarea") as HTMLTextAreaElement;
  await act(async () => button("Stop").click());
  expect(stop).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(textarea());
  await act(async () => root.unmount());
  container.remove();
  await mount(composer(true));
  expect(textarea().disabled).toBe(false);
  expect(button("Stop").disabled).toBe(true);
  expect(container.querySelector<HTMLSelectElement>('select[aria-label="Model"]')?.disabled).toBe(true);
  expect(container.querySelector<HTMLSelectElement>('select[aria-label="Permission mode"]')?.disabled).toBe(
    true,
  );
  await typeText(textarea(), "Typed after Stop");
  expect(textarea().value).toBe("Typed after Stop");
});

test("the draft stays editable and keeps what is typed while a model change reloads the session", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  await act(async () => button("New session").click());
  await settle();
  const id = container
    .querySelector('[data-session][aria-current="page"]')
    ?.getAttribute("data-session") as string;
  const textarea = () => container.querySelector<HTMLTextAreaElement>("#chat-message") as HTMLTextAreaElement;
  const sendButton = () =>
    container.querySelector<HTMLButtonElement>('[data-action="send-message"]') as HTMLButtonElement;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const invoke = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation(async (channel, request) => {
    if (channel === "session.get") await held;
    return invoke(channel, request);
  });
  await act(async () => {
    await invoke("session.model.set", { sessionId: id, modelRef: "replay/other" });
  });
  await settle();
  expect(textarea().disabled).toBe(false);
  const user = userEvent.setup();
  await act(async () => user.type(textarea(), "Typed during the reload"));
  expect(textarea().value).toBe("Typed during the reload");
  expect(sendButton().disabled).toBe(true);
  await act(async () => release());
  await settle();
  expect(textarea().value).toBe("Typed during the reload");
  expect(sendButton().disabled).toBe(false);
});

test("inspector identifies the selected connection and reports only recorded session tokens", async () => {
  const invoke = vi.spyOn(api, "invoke");
  let state = emptySessionState();
  const render = (modelRef: string | null) =>
    createElement(SessionInspector, {
      state: { ...state, modelRef },
      defaultModelRef: "chatgpt/test-model",
      close: () => {},
    });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await mount(render(null), client);
  expect(container.textContent).toContain("Recorded usage unavailable");
  const providerHeading = container.querySelector(".provider-limits-heading");
  expect(providerHeading?.querySelector("h3")?.textContent).toContain("ChatGPT subscription");
  const viewUsage = button("View usage in ChatGPT");
  expect(viewUsage.parentElement).toBe(providerHeading);
  await act(async () => viewUsage.click());
  expect(invoke).toHaveBeenCalledExactlyOnceWith("app.openExternal", {
    url: "https://chatgpt.com/settings/usage",
    confirmed: true,
  });

  const events: SessionEvent[] = [
    { type: "turn.started", turnId: "first" },
    { type: "usage.updated", inputTokens: 10, outputTokens: 0 },
    { type: "turn.done", turnId: "first", stopReason: "end" },
    { type: "turn.started", turnId: "second" },
    { type: "usage.updated", inputTokens: 5, outputTokens: 0 },
    { type: "turn.done", turnId: "second", stopReason: "end" },
    { type: "turn.started", turnId: "unmeasured" },
    { type: "usage.updated", inputTokens: 0, outputTokens: 0, contextTokens: 99, estimated: true },
  ];
  state = events.reduce(applySessionEvent, state);
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client }, render("openai/test-model"))),
  );
  expect(container.textContent).toContain("OpenAI API key");
  expect(container.textContent).toContain("Provider limits unavailable");
  expect(container.textContent).not.toContain("View usage in ChatGPT");
  expect(container.textContent).not.toContain("Recorded usage unavailable");
  expect(
    [...container.querySelectorAll("section")]
      .find((section) => section.querySelector("h3")?.textContent === "Usage in this session")
      ?.querySelector("dl")?.textContent,
  ).toBe("Input tokens15Output tokens0");
  expect(container.textContent).toContain("Latest turnTurn usage unavailable");
});

test("inspector loads only the MiniMax plan quota, retries and drops results after key or connection changes", async () => {
  const fixture = "quota";
  const config = {
    name: "Quota test plan",
    baseUrl: "https://api.minimax.io/anthropic",
    model: "MiniMax-M3.1-Flash",
    preset: { id: "minimax-m-plan", binding: "international" },
  };
  const payg = {
    ...config,
    name: "Quota test pay as you go",
    preset: { ...config.preset, id: "minimax-api" },
  };
  await api.invoke("providers.save", { provider: "custom", config, apiKey: `sk-cp-${fixture}-test-only` });
  await api.invoke("providers.save", {
    provider: "custom",
    config: payg,
    apiKey: `sk-api-${fixture}-test-only`,
  });
  const connections = (await api.invoke("providers.list", {})).custom;
  const id = connections.find(({ name }) => name === config.name)!.id;
  const paygId = connections.find(({ name }) => name === payg.name)!.id;
  const requests: { resolve: (value: unknown) => void; reject: (reason?: unknown) => void }[] = [];
  const observations: string[] = [];
  let failList = true;
  const original = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel, request) => {
    if (channel === "providers.list" && failList) {
      failList = false;
      throw new Error("untrusted list failure text");
    }
    if (channel === "providers.minimaxQuota") {
      expect(request).toMatchObject({ id });
      const { observationId } = request as { observationId: string };
      expect(observationId).toMatch(/^[a-f0-9-]{36}$/);
      observations.push(observationId);
      return new Promise<unknown>((resolve, reject) => requests.push({ resolve, reject }));
    }
    return original(channel, request);
  }) as typeof api.invoke);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const inspector = (connection: string) =>
    createElement(SessionInspector, {
      state: { ...emptySessionState(), modelRef: `${connection}/${config.model}` },
      close: () => {},
    });
  const switchTo = async (connection: string) => {
    await act(async () => root.render(createElement(QueryClientProvider, { client }, inspector(connection))));
    await settle();
  };
  await mount(inspector(id), client);
  expect(container.textContent).not.toContain("untrusted list failure text");
  expect(container.textContent).toContain("Could not load the provider connection.");
  expect(requests).toHaveLength(0);
  await act(async () => button("Retry").click());
  await settle();
  expect(container.textContent).toContain("Loading MiniMax quota");
  expect(requests).toHaveLength(1);
  await act(async () => requests[0]?.reject(new Error("untrusted failure text")));
  expect(container.textContent).not.toContain("untrusted failure text");
  expect(container.textContent).toContain("Could not load MiniMax quota");
  await act(async () => button("Retry").click());
  expect(requests).toHaveLength(2);
  await act(async () => {
    await original("providers.save", {
      provider: "custom",
      id,
      config,
      apiKey: `sk-cp-${fixture}-replacement`,
    });
  });
  await settle();
  expect(requests).toHaveLength(3);
  const time = 1_800_000_000_000;
  const quota = (usedPercent: number) => ({
    status: "loaded",
    fiveHour: { status: "active", usedPercent, resetsAt: time },
    weekly: { status: "unlimited" },
  });
  await act(async () => requests[1]?.resolve(quota(97)));
  expect(container.textContent).not.toContain("97%");
  await act(async () => requests[2]?.resolve(quota(8)));
  expect(container.textContent).toContain("8% used");
  expect(container.textContent).toContain(
    new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(time),
  );
  expect(container.textContent).toContain("WeeklyNo limit");
  expect(container.textContent).toContain("Recorded usage unavailable");
  await act(async () => {
    await original("providers.save", {
      provider: "custom",
      id: paygId,
      config: payg,
      apiKey: `sk-api-${fixture}-replacement`,
    });
  });
  expect(requests).toHaveLength(3);
  expect(container.textContent).toContain("8% used");
  await act(async () => {
    await original("providers.save", {
      provider: "custom",
      id,
      config,
      apiKey: `sk-cp-${fixture}-replacement-again`,
    });
  });
  expect(container.textContent).not.toContain("8% used");
  expect(requests).toHaveLength(4);
  await switchTo(paygId);
  expect(container.textContent).toContain("Provider limits unavailable");
  expect(requests).toHaveLength(4);
  await switchTo(id);
  expect(requests).toHaveLength(5);
  expect(observations[4]).not.toBe(observations[3]);
  await act(async () => requests[3]?.resolve(quota(98)));
  expect(container.textContent).not.toContain("98%");
  expect(container.textContent).toContain("Loading MiniMax quota");
  const week = time + 400_000_000;
  await act(async () =>
    requests[4]?.resolve({
      status: "loaded",
      fiveHour: { status: "active", usedPercent: null, resetsAt: null },
      weekly: { status: "exhausted", usedPercent: 100, resetsAt: week },
    }),
  );
  expect(container.textContent).toContain("Usage unavailableReset time unavailable");
  expect(container.textContent).toContain("WeeklyExhausted100% used");
  expect(container.textContent).toContain(
    new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(week),
  );
});

test("inspector shows only the active model's last observed OpenAI API limits and marks groups stale", async () => {
  const time = 1_800_000_000_000;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(time);
  try {
    const first = "openai/gpt-5.4";
    const second = "openai/gpt-4.1";
    const original = api.invoke.bind(api);
    const invoke = vi.spyOn(api, "invoke").mockImplementation((async (channel, request) => {
      if (channel === "providers.openaiRateLimits") {
        return (request as { modelRef: string }).modelRef === first
          ? {
              observedAt: time,
              requests: { limit: 50, remaining: 0, resetsAt: time + 1000 },
              tokens: { limit: 400, remaining: 100, resetsAt: time + 30000 },
              projectTokens: { limit: 250, remaining: 5, resetsAt: time + 60000 },
            }
          : null;
      }
      return original(channel, request);
    }) as typeof api.invoke);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const render = (modelRef: string) =>
      createElement(SessionInspector, {
        state: { ...emptySessionState(), modelRef },
        close: () => {},
      });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(QueryClientProvider, { client }, render(first))));
    expect(container.textContent).toContain("Last observed API rate limit");
    expect(container.textContent).toContain("OpenAI API key");
    expect(container.textContent).toContain("gpt-5.4");
    const display = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "medium" });
    expect(container.textContent).toContain(display.format(time));
    expect(container.textContent).toContain("Remaining0");
    const textOfGroup = (title: string) =>
      [...container.querySelectorAll(".usage-group")].find(
        (group) => group.querySelector("h5")?.textContent === title,
      )?.textContent;
    expect(textOfGroup("Requests")).toBe(`RequestsLimit50Remaining0Reset time${display.format(time + 1000)}`);
    expect(textOfGroup("Tokens")).toBe(`TokensLimit400Remaining100Reset time${display.format(time + 30000)}`);
    expect(textOfGroup("Project tokens")).toBe(
      `Project tokensLimit250Remaining5Reset time${display.format(time + 60000)}`,
    );
    expect(container.textContent).not.toContain("Stale");
    await act(async () => vi.advanceTimersByTime(1000));
    expect(container.textContent).toContain("Stale");
    expect(container.textContent).toContain("Remaining0");
    expect(container.textContent?.match(/Stale/g)).toHaveLength(1);
    await act(async () => root.render(createElement(QueryClientProvider, { client }, render(second))));
    expect(invoke).toHaveBeenCalledWith("providers.openaiRateLimits", { modelRef: second });
    expect(container.textContent).toContain("Provider limits unavailable");
    expect(container.textContent).not.toContain("Remaining0");
  } finally {
    vi.useRealTimers();
  }
});

test("inspector discards stale OpenAI limit reads on credential invalidation and model switches", async () => {
  const reference = "openai/gpt-5.4";
  const other = "openai/gpt-4.1";
  const pending: ((response: unknown) => void)[] = [];
  const original = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel, request) =>
    channel === "providers.openaiRateLimits"
      ? new Promise<unknown>((resolve) => pending.push(resolve))
      : original(channel, request)) as typeof api.invoke);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const render = (modelRef: string) =>
    createElement(SessionInspector, {
      state: { ...emptySessionState(), modelRef },
      close: () => {},
    });
  const snapshot = { observedAt: Date.now(), tokens: { remaining: 321 } };
  await mount(render(reference), client);
  expect(pending).toHaveLength(1);
  await act(async () =>
    original("providers.save", { provider: "openai", apiKey: "fictional-replacement-key" }),
  );
  expect(pending).toHaveLength(2);
  await act(async () => pending[0]?.(snapshot));
  expect(container.textContent).not.toContain("Remaining321");
  await act(async () => root.render(createElement(QueryClientProvider, { client }, render(other))));
  expect(pending).toHaveLength(3);
  await act(async () => pending[1]?.(snapshot));
  expect(container.textContent).not.toContain("Remaining321");
  await act(async () => pending[2]?.(snapshot));
  expect(container.textContent).toContain("Remaining321");
  await act(async () => appEvents.emit({ type: "provider.openaiRateLimits.changed", modelRef: reference }));
  expect(pending).toHaveLength(3);
  expect(container.textContent).toContain("Remaining321");
  await act(async () => appEvents.emit({ type: "provider.openaiRateLimits.changed", modelRef: other }));
  expect(pending).toHaveLength(4);
  expect(container.textContent).toContain("Remaining321");
  await act(async () => original("providers.remove", { id: "openai" }));
  expect(container.textContent).not.toContain("Remaining321");
  expect(pending).toHaveLength(5);
  await act(async () => pending[3]?.(snapshot));
  expect(container.textContent).not.toContain("Remaining321");
  await act(async () => pending[4]?.(null));
  expect(container.textContent).toContain("Provider limits unavailable");
});

async function restart() {
  await act(async () => root.unmount());
  container.remove();
  await api.invoke("workbench.close", {});
  await mount();
}
test("a start reopens the workbench open at the last run, expanded, on its last session; Close forgets it (F9)", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  const list = await api.invoke("session.list", {});
  const target = list.find((s) => s.title === "Tool rows");
  if (!target) throw Error("Missing fixture session");
  await act(async () => container.querySelector<HTMLButtonElement>(`[data-session="${target.id}"]`)?.click());
  await settle();
  await restart();
  await vi.waitFor(() =>
    expect(container.querySelector(".session-workspace h2")?.textContent).toBe("Tool rows"),
  );
  expect(container.querySelector("[data-empty-workbench]")).toBeNull();
  expect(container.querySelector(`[data-session="${target.id}"]`)?.getAttribute("aria-current")).toBe("page");
  const heading = container
    .querySelector('.workbench-group-name[aria-current="page"]')
    ?.closest(".workbench-group-heading");
  expect(heading?.textContent).toContain("VERA-DEMO-01");
  expect(heading?.querySelector(".workbench-sessions-toggle")?.getAttribute("aria-expanded")).toBe("true");
  expect((await api.invoke("workbench.config.get", {})).folder).toBe("/mock/demo-board");
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="close-workbench"]')?.click(),
  );
  await settle();
  await restart();
  await vi.waitFor(() => expect(container.querySelector("[data-empty-workbench]")).toBeTruthy());
  await settle();
  await expect(api.invoke("workbench.config.get", {})).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("Settings, Help and Plugins hide the chat without unmounting it: search and disclosures survive (F9)", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  const user = userEvent.setup();
  const list = await api.invoke("session.list", {});
  const target = list.find((s) => s.title === "Tool rows");
  await act(async () =>
    container.querySelector<HTMLButtonElement>(`[data-session="${target?.id}"]`)?.click(),
  );
  await settle();
  await expandAll();
  const expanded = () => container.querySelectorAll('.disclosure-toggle[aria-expanded="true"]').length;
  const opened = expanded();
  expect(opened).toBeGreaterThan(0);
  await act(async () => user.keyboard("{Control>}f{/Control}"));
  const box = () => container.querySelector<HTMLInputElement>('.transcript-search input[type="search"]');
  await act(async () => user.type(box() as HTMLInputElement, "board"));
  const workspace = container.querySelector(".session-workspace");
  const chatHidden = () => !!workspace?.closest('[style*="display: none"]');
  const detours: [string, () => Promise<void>, string][] = [
    [
      "Settings",
      () =>
        act(async () => container.querySelector<HTMLButtonElement>('[data-i18n="nav.settings"]')?.click()),
      "leave-settings",
    ],
    [
      "Help",
      () =>
        act(async () => {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "F1" }));
        }),
      "leave-detour",
    ],
    [
      "Plugins",
      () =>
        act(async () => container.querySelector<HTMLButtonElement>('[data-action="plugins-nav"]')?.click()),
      "leave-detour",
    ],
  ];
  for (const [page, open, leave] of detours) {
    (container.querySelector("[data-transcript]") as HTMLElement).focus();
    await open();
    await settle();
    expect(workspace?.isConnected, page).toBe(true);
    expect(chatHidden(), page).toBe(true);
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => user.keyboard("{Control>}f{/Control}"));
    expect(workspace?.contains(document.activeElement), page).toBe(false);
    await act(async () => container.querySelector<HTMLButtonElement>(`[data-action="${leave}"]`)?.click());
    await settle();
    expect(container.querySelector(".session-workspace"), page).toBe(workspace);
    expect(chatHidden(), page).toBe(false);
    expect(box()?.value, page).toBe("board");
    expect(expanded(), page).toBe(opened);
  }
});

test("sidebar menu triggers and icon-only buttons have names; summaries carry theirs as text (F9)", async () => {
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  await mount();
  await vi.waitFor(() => expect(container.querySelector(".session-options")).toBeTruthy());
  const text = (node: Element) =>
    [...node.childNodes]
      .map((child) =>
        child instanceof Element && child.getAttribute("aria-hidden") === "true" ? "" : child.textContent,
      )
      .join("")
      .trim();
  const summaries = [
    ...container.querySelectorAll<HTMLElement>(
      "#sidebar .workbench-menu > summary, #sidebar .session-options > summary",
    ),
  ];
  expect(summaries.length).toBeGreaterThan(2);
  for (const summary of summaries) {
    const label = summary.getAttribute("aria-label");
    expect(label).toBeTruthy();
    expect(text(summary)).toBe(label);
    expect(summary.title).toBe(label);
  }
  for (const control of container.querySelectorAll<HTMLButtonElement>("#sidebar button"))
    expect(control.getAttribute("aria-label") || text(control), control.outerHTML).toBeTruthy();
});
test("New Workbench starts empty after a workbench created from Open Workbench's folder", async () => {
  pickFolder("/mock/u7-plain");
  await mount();
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="open-workbench-nav"]')?.click(),
  );
  await settle();
  const page = container.querySelector<HTMLElement>("[data-workbench-create]");
  expect(page?.querySelector("[data-selected-folder]")?.textContent).toBe("/mock/u7-plain");
  await act(async () => page?.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.click());
  await settle();
  expect(container.querySelector('[data-workbench="active"] h3')?.textContent).toBe("u7-plain");
  await act(async () => button("New Workbench").click());
  await settle();
  expect(container.querySelector("[data-workbench-create] [data-selected-folder]")).toBeNull();
  expect(container.querySelector<HTMLInputElement>("#workbench-name")?.value).toBe("");
});
