// @vitest-environment jsdom
// REQ-UX-c28dde55 REQ-UX-795a7f61 REQ-UX-775eb693 REQ-UX-9f16abf2 REQ-UX-2d9cdf43 REQ-UX-fdd495b8
// REQ-UX-541a5bee REQ-UX-4d1b3324 REQ-UX-ed65cbbc REQ-UX-2504362b REQ-UX-d455531b
// REQ-UX-25c814e1 REQ-UX-89cdb49d REQ-UX-3a3d67c1 REQ-UX-ef3e2304 REQ-UX-b5edf930
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getByRole, queryByRole } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import type { GitDiffResult, GitHistoryResult, GitStatus, Request, WorkbenchEvent } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../api/index.js";
import { mockAppInfo } from "../../mocks/fixtures.js";
import { type Attachments, AttachmentsContext } from "../session/attachments.js";
import { DocsTab } from "./docs-tab.js";
import { folderSummaries } from "./docs-tree.js";
import { DocumentTabs } from "./document-tabs.js";
import { GitDiffView } from "./git-diff-view.js";
import { closeKeptGitStatus, GIT_VIEW_KEEP_MS } from "./git-status.js";
import { DocumentViewerProvider } from "./viewer-context.js";
import "../../i18n.js";

vi.mock("../../api/index.js", async () => {
  const { createMockApi } = await import("../../mocks/mockApi.js");
  return { api: createMockApi(undefined, "chat").api };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
const id = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 300));
  });
let root: Root;
let container: HTMLDivElement;
async function mount(workbenchId = id, attachments?: Attachments, gitEnabled = false) {
  const { indexLease } = await api.invoke("workbench.config.get", {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          DocumentViewerProvider,
          { workbenchId, gitLease: gitEnabled ? indexLease : undefined },
          attachments
            ? createElement(
                AttachmentsContext.Provider,
                { value: attachments },
                createElement(DocsTab, { workbenchId, indexLease, readOnly: false, gitEnabled }),
              )
            : createElement(DocsTab, { workbenchId, indexLease, readOnly: false, gitEnabled }),
          createElement(DocumentTabs, { chat: null }),
        ),
      ),
    ),
  );
  await settle();
}
async function unmount() {
  await act(async () => root.unmount());
  container.remove();
}
beforeEach(async () => {
  localStorage.clear();
  await api.invoke("workbench.open", { folder: "/mock/demo-board" });
});
afterEach(async () => {
  vi.restoreAllMocks();
  if (container?.isConnected) await unmount();
  // A Git view outlives its Files tab for a while; each test starts without one.
  closeKeptGitStatus();
});
const row = (path: string) =>
  container.querySelector<HTMLElement>(`[role="treeitem"][data-tree-path="${path}"]`);
const visible = () =>
  [...container.querySelectorAll<HTMLElement>('[role="treeitem"]')].map((item) => item.dataset.treePath);
const click = (element: Element | null) => act(async () => (element as HTMLElement).click());
const key = (element: Element | null, name: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    (element as HTMLElement).dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }),
    );
  });
/** Types into the Docs tab's single search box. */
const type = (value: string) =>
  act(async () => {
    const input = container.querySelector<HTMLInputElement>("[data-docs-search]") as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const contextMenu = (element: Element | null) =>
  act(async () => {
    (element as HTMLElement).dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }),
    );
  });
const menu = () => container.querySelector<HTMLElement>('[role="menu"][data-tree-menu]');
/** The main menu's own items, without those of an open submenu. */
const menuItems = () =>
  [...(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"][data-menu-depth="0"]') ?? [])].map(
    (item) => item.dataset.menuAction,
  );
const submenu = (action: string) =>
  menu()?.querySelector<HTMLElement>(`[role="menu"][data-submenu="${action}"]`);

function mockGit(
  read: () => GitStatus,
  diff?: (comparison: Request<"git.diff">["comparison"]) => GitDiffResult,
  history?: (path: string) => GitHistoryResult | undefined,
) {
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  const originalSubscription = api.subscribe.bind(api);
  vi.spyOn(api, "subscribe").mockImplementation(((...args: unknown[]) => {
    const off = Reflect.apply(originalSubscription, undefined, args);
    if (args[0] !== "workbench") return off;
    const listener = args[2] as (event: WorkbenchEvent) => void;
    listeners.add(listener);
    return () => {
      off();
      listeners.delete(listener);
    };
  }) as typeof api.subscribe);
  const original = api.invoke.bind(api);
  return vi.spyOn(api, "invoke").mockImplementation((async (channel: string, input: unknown) => {
    if (channel === "git.diff" && diff) {
      const request = input as Request<"git.diff">;
      return { ...request, displayPath: request.path, result: diff(request.comparison) };
    }
    if (channel === "git.historyEligibility" && history) {
      const request = input as Request<"git.historyEligibility">;
      return { ...request, eligibility: history(request.path) ? "tracked" : "untracked" };
    }
    if (channel === "git.history" && history) {
      const request = input as Request<"git.history">;
      return { ...request, displayPath: request.path, result: history(request.path) };
    }
    if (channel !== "git.status") return original(channel as never, input as never);
    const { action, ...owner } = input as Request<"git.status">;
    if (action !== "close")
      for (const listener of listeners)
        listener({ type: "git.status", update: { ...owner, status: read(), watchLimited: false } });
    return {};
  }) as typeof api.invoke);
}

// REQ-UX-d3f4505a REQ-UX-7656913e
it("voices comparison and folder counts and gives virtual deletions only Git actions", async () => {
  const invoke = mockGit(() => ({
    state: "ready",
    branch: { kind: "named", name: "main" },
    changed: 2,
    conflicts: 0,
    entries: [
      { path: "board.txt", staged: "M", unstaged: "M", conflict: false, virtual: false },
      { path: "gone/deleted.txt", staged: "D", unstaged: null, conflict: false, virtual: true },
    ],
  }));
  await mount(id, undefined, true);
  expect(getByRole(container, "treeitem", { name: /board.txt.*Staged: Modified.*Unstaged: Modified/ })).toBe(
    row("board.txt"),
  );
  expect(
    getByRole(container, "treeitem", { name: /gone.*Changed paths in folder: 1/ }).getAttribute(
      "aria-expanded",
    ),
  ).toBe("false");
  expect(container.querySelector(".git-info")?.textContent).toContain("Branch main");
  expect(container.querySelector(".git-info")?.textContent).toContain("Changed paths: 2");
  expect(row("docs")?.querySelector("[data-git-badge]")).toBeNull();
  const filter = getByRole(container, "button", { name: "Git changes only" });
  await act(async () => filter.focus());
  await act(async () => userEvent.setup().keyboard("{Enter}"));
  expect(filter.getAttribute("aria-pressed")).toBe("true");
  expect(visible()).toEqual(["gone", "board.txt"]);
  await key(row("gone"), "ArrowRight");
  const deleted = getByRole(container, "treeitem", {
    name: /deleted.txt.*Staged: Deleted.*Absent from the working tree/,
  });
  await act(async () => deleted.focus());
  await key(deleted, "Enter");
  await key(deleted, "F10", { shiftKey: true });
  expect(menuItems()).toEqual(["git"]);
  await key(menuItem("git"), "ArrowRight");
  expect(subItems("git")).toEqual(["git-diff-staged"]);
  await key(document.activeElement, "Escape");
  await key(document.activeElement, "Escape");
  expect(container.querySelector("[data-document-tab]")).toBeNull();
  expect(invoke.mock.calls.some(([channel]) => channel === "docs.open" || channel === "docs.stat")).toBe(
    false,
  );
  await click(getByRole(container, "button", { name: "Refresh Git status" }));
  expect(invoke.mock.calls).toContainEqual(["git.status", expect.objectContaining({ action: "refresh" })]);
});

it("keeps the Git view of a hidden Files tab for a minute, so coming back does not read it again", async () => {
  const invoke = mockGit(() => ({
    state: "ready",
    branch: { kind: "named", name: "main" },
    changed: 0,
    conflicts: 0,
    entries: [],
  }));
  const actions = () =>
    invoke.mock.calls
      .filter(([channel]) => channel === "git.status")
      .map(([, request]) => (request as Request<"git.status">).action);
  await mount(id, undefined, true);
  expect(actions()).toEqual(["open"]);
  await unmount();
  await mount(id, undefined, true);
  // Shown at once from the kept view: no second open, no close in between.
  expect(actions()).toEqual(["open"]);
  expect(container.querySelector(".git-info")?.textContent).toContain("Branch main");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await unmount();
    await act(async () => vi.advanceTimersByTime(GIT_VIEW_KEEP_MS - 1));
    expect(actions()).toEqual(["open"]);
    await act(async () => vi.advanceTimersByTime(1));
    expect(actions()).toEqual(["open", "close"]);
  } finally {
    vi.useRealTimers();
  }
});

it("checks tracking only for the open menu and reuses an inert central history tab", async () => {
  const invoke = mockGit(
    () => ({
      state: "ready",
      branch: { kind: "named", name: "main" },
      changed: 1,
      conflicts: 0,
      entries: [{ path: "gone.txt", staged: "D", unstaged: null, conflict: false, virtual: true }],
    }),
    undefined,
    (path) =>
      path === "board.txt"
        ? {
            state: "ready",
            commits: [
              {
                hash: "123456789abc",
                author: "<b>Author</b>",
                date: "2026-01-01T00:00:00.000Z",
                subject: "<img src=x onerror=alert(1)>",
              },
            ],
            capped: true,
            scopeBoundary: false,
          }
        : path === "gone.txt"
          ? { state: "empty", scopeBoundary: true }
          : undefined,
  );
  await mount(id, undefined, true);
  const lookups = () => invoke.mock.calls.filter(([channel]) => channel === "git.historyEligibility");
  expect(lookups()).toHaveLength(0);
  const openMenu = async (path: string) => {
    await act(async () => row(path)?.focus());
    await key(row(path), "F10", { shiftKey: true });
    await settle();
  };
  const openHistory = async () => {
    await key(document.activeElement, "End");
    expect(document.activeElement).toBe(menuItem("git"));
    await key(document.activeElement, "ArrowRight");
    await key(document.activeElement, "End");
    expect(document.activeElement).toBe(menuItem("git-history"));
    await key(document.activeElement, "Enter");
    await settle();
  };
  await openMenu("board.txt");
  expect(menuItems()).toContain("open");
  expect(menuItems()).toContain("git");
  expect(lookups()).toHaveLength(1);
  await openHistory();
  const panel = container.querySelector("[data-source-current]");
  expect(panel?.textContent).toContain("<img src=x onerror=alert(1)>");
  expect(panel?.textContent).toContain("<b>Author</b>");
  expect(panel?.querySelector("img, b")).toBeNull();
  expect(panel?.textContent).toContain("50");
  await openMenu("board.txt");
  await openHistory();
  expect(container.querySelectorAll('[data-document-tabs] [role="tab"]')).toHaveLength(2);
  await openMenu("gone.txt");
  await key(document.activeElement, "ArrowRight");
  expect(subItems("git")).toEqual(["git-diff-staged", "git-history"]);
  await key(document.activeElement, "Escape");
  await openHistory();
  expect(container.querySelector("[data-source-current]")?.textContent).toContain("No reachable commits");
  await key(row("docs"), "ArrowRight");
  await settle();
  await openMenu("docs/a.pdf");
  expect(menuItems()).toContain("open");
  expect(menuItems()).not.toContain("git");
  expect(lookups().map(([, request]) => request)).toEqual(
    ["board.txt", "board.txt", "gone.txt", "docs/a.pdf"].map((path) => expect.objectContaining({ path })),
  );
});

it("opens applicable Git comparisons by keyboard as distinct reusable central tabs", async () => {
  const invoke = mockGit(
    () => ({
      state: "ready",
      branch: { kind: "named", name: "main" },
      changed: 2,
      conflicts: 1,
      entries: [
        { path: "board.txt", staged: "M", unstaged: "M", conflict: false, virtual: false },
        { path: "docs/a.pdf", staged: null, unstaged: null, conflict: true, virtual: false },
      ],
    }),
    (comparison) =>
      comparison === "staged"
        ? { base: "head", state: "patch", patch: "@@ -1 +1 @@\\n-old\\n+<img src=x onerror=alert(1)>\\n" }
        : { base: "index", state: "binary" },
  );
  await mount(id, undefined, true);
  const selected = () => container.querySelector('[data-document-tabs] [aria-selected="true"]');
  async function compare(action: string) {
    await key(row("board.txt"), "F10", { shiftKey: true });
    expect(menuItems()).toContain("open");
    await key(document.activeElement, "End");
    await key(document.activeElement, "ArrowRight");
    expect(subItems("git")).toEqual(["git-diff-unstaged", "git-diff-staged"]);
    expect(document.activeElement).toBe(menuItem("git-diff-unstaged"));
    if (action === "git-diff-staged") await key(document.activeElement, "ArrowDown");
    await key(document.activeElement, "Enter");
    await settle();
  }
  await key(row("board.txt"), "Enter");
  await settle();
  await compare("git-diff-staged");
  expect(selected()?.textContent).toContain("Staged");
  const patch = getByRole(container, "region", { name: "Unified diff" });
  expect(patch.textContent).toContain("<img src=x onerror=alert(1)>");
  expect(patch.querySelector("img")).toBeNull();
  await compare("git-diff-unstaged");
  expect(selected()?.textContent).toContain("Unstaged");
  expect(container.textContent).toContain("Binary file");
  await compare("git-diff-staged");
  expect(container.querySelectorAll('[data-document-tabs] [role="tab"]')).toHaveLength(4);
  expect(invoke).toHaveBeenCalledWith(
    "git.diff",
    expect.objectContaining({
      workbenchId: id,
      path: "board.txt",
      comparison: "staged",
      indexLease: expect.any(Number),
    }),
  );
  await key(row("docs"), "ArrowRight");
  await settle();
  await key(row("docs/a.pdf"), "F10", { shiftKey: true });
  await key(document.activeElement, "End");
  await key(document.activeElement, "ArrowRight");
  expect(subItems("git")).toEqual(["git-diff-unstaged", "git-diff-staged"]);
});

it("keeps a Git deletion action when a tracked file is replaced by a folder", async () => {
  mockGit(() => ({
    state: "ready",
    branch: { kind: "named", name: "main" },
    changed: 1,
    conflicts: 0,
    entries: [{ path: "docs", staged: "D", unstaged: null, conflict: false, virtual: true }],
  }));
  await mount(id, undefined, true);
  await key(row("docs"), "F10", { shiftKey: true });
  expect(menuItems()).toContain("open");
  expect(menuItems()).toContain("git");
  await key(document.activeElement, "End");
  await key(document.activeElement, "ArrowRight");
  expect(subItems("git")).toEqual(["git-diff-staged"]);
});

it("displays content-free notices with the selected comparison context", async () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const notices = [
    ["empty", "No text changes in this comparison."],
    ["binary", "Binary file. A text diff is unavailable."],
    ["too-large", "This change exceeds the preview limit."],
    ["conflict", "Resolve the merge conflict to view this comparison."],
    ["unavailable", "This Git comparison could not be read."],
  ] as const;
  for (const [state, notice] of notices) {
    await act(async () =>
      root.render(
        createElement(GitDiffView, {
          identity: "staged:example",
          response: {
            workbenchId: id,
            indexLease: 1,
            path: "example",
            comparison: "staged",
            displayPath: "example",
            result: { state, base: "empty-tree" },
          },
        }),
      ),
    );
    expect(getByRole(container, "status").textContent).toBe(notice);
    expect(container.textContent).toContain("index vs empty base");
    expect(container.querySelector("pre")).toBeNull();
  }
});

it("keeps Git-visible ignored search matches inert until ordinary Files metadata is known", async () => {
  const path = "node_modules/pkg/index.js";
  const invoke = mockGit(() => ({
    state: "ready",
    branch: { kind: "named", name: "main" },
    changed: 1,
    conflicts: 0,
    entries: [{ path, staged: null, unstaged: "?", conflict: false, virtual: false }],
  }));
  await mount(id, undefined, true);
  await click(getByRole(container, "button", { name: "Git changes only" }));
  await type("node_modules/pkg");
  await settle();
  const match = getByRole(container, "treeitem", { name: /index.js.*Unstaged: Untracked/ });
  await key(match, "F10", { shiftKey: true });
  await key(match, "Enter");
  expect(menu()).toBeNull();
  expect(invoke.mock.calls.some(([name]) => name === "docs.stat" || name === "docs.open")).toBe(false);
  await type("");
  await settle();
  await key(row("node_modules"), "ArrowRight");
  await settle();
  await key(row("node_modules/pkg"), "ArrowRight");
  await settle();
  expect(row(path)?.dataset.ignored).toBe("true");
  await key(row(path), "F10", { shiftKey: true });
  expect(menuItems()).toContain("open");
});

// REQ-REL-3cbc93f2
it("keeps ordinary Files available when Git is missing and invokes nothing when disabled", async () => {
  const invoke = mockGit(() => ({ state: "missing-git" }));
  await mount();
  expect(queryByRole(container, "button", { name: "Refresh Git status" })).toBeNull();
  expect(invoke.mock.calls.some(([channel]) => channel === "git.status")).toBe(false);
  await unmount();
  await mount(id, undefined, true);
  expect(container.querySelector(".git-info")?.textContent).toBe("Git 2.40 or later was not found.");
  expect(row("board.txt")).not.toBeNull();
  expect((getByRole(container, "button", { name: "Git changes only" }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

it("distinguishes unavailable, partial and complete empty Files searches", async () => {
  const original = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, input: { query: string }) => {
    if (channel === "docs.search") {
      const result = { workbenchId: id, results: [] };
      if (input.query === "conflict")
        return { ...result, coverage: "unknown", usage: { mode: null, reason: "revision-conflict" } };
      if (input.query === "waiting")
        return { ...result, coverage: "partial", usage: { mode: null, reason: "index-not-ready" } };
      return { ...result, coverage: input.query, usage: { mode: "keyword" } };
    }
    return original(channel as never, input as never);
  }) as typeof api.invoke);
  await mount();
  for (const [query, message] of [
    ["conflict", "The document index is changing. Try searching again."],
    ["waiting", "Document search is unavailable until documents are indexed."],
    ["partial", "No matches in indexed documents."],
    ["complete", "No matching documents."],
  ] as const) {
    await type(query);
    await settle();
    await settle();
    expect(container.querySelector("[data-docs-hits] [role=status]")?.textContent).toBe(message);
  }
});

it("opens indexed ordinary text through byte windows without fetching its complete extraction", async () => {
  const original = api.invoke.bind(api);
  const invoke = vi.spyOn(api, "invoke").mockImplementation((async (
    channel: string,
    input: { path?: string; offset: number; length: number },
  ) => {
    if (input.path === "board.txt" && channel === "docs.stat")
      return {
        workbenchId: id,
        properties: {
          path: input.path,
          extension: ".txt",
          rendered: false,
          type: "file",
          size: 200 * 1024 * 1024,
          modified: "2026-11-17T00:00:00.000Z",
        },
      };
    if (input.path === "board.txt" && channel === "docs.readBytes")
      return {
        workbenchId: id,
        path: input.path,
        size: 200 * 1024 * 1024,
        offset: input.offset,
        data: btoa("x".repeat(input.length)),
      };
    return original(channel as never, input as never);
  }) as typeof api.invoke);
  await mount();
  await click(row("board.txt"));
  await settle();
  expect(
    invoke.mock.calls.filter(
      ([channel, input]) => channel === "docs.open" && "path" in input && input.path === "board.txt",
    ),
  ).toHaveLength(0);
  expect(container.querySelector("[data-large-text]")).not.toBeNull();
});
const subItems = (action: string) =>
  [...(submenu(action)?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])].map(
    (item) => item.dataset.menuAction,
  );
const hover = (element: Element | null) =>
  act(async () => {
    (element as HTMLElement).dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  });
const menuItem = (action: string) =>
  menu()?.querySelector<HTMLElement>(`[role="menuitem"][data-menu-action="${action}"]`) ?? null;

it("shows the workbench as a lazily expanded tree with document status and dimmed other files", async () => {
  await mount();
  expect(container.querySelector('[role="tree"]')).not.toBeNull();
  expect(container.querySelector(".documents-list")).toBeNull();
  // Folders first, then files, top level only while folders are collapsed.
  expect(visible()).toEqual([
    ".git",
    ".vera",
    "docs",
    "firmware",
    "manuals",
    "node_modules",
    "text-samples",
    "board.txt",
  ]);
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("false");
  await click(row("docs"));
  await settle();
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("true");
  expect(row("docs/a.pdf")?.dataset.status).toBe("indexed");
  expect(row("docs/failed.pdf")?.textContent).toContain("Failed");
  const failed = row("docs/failed.pdf")?.querySelector("[data-doc-status]");
  expect(failed?.getAttribute("title")).toBe("Failed · Processing failed");
  expect(failed?.textContent).toBe("Failed · Processing failed");
  expect(failed?.querySelector("svg")).not.toBeNull();
  await click(row("firmware"));
  await settle();
  expect(row("firmware/main.c")?.dataset.indexed).toBe("false");
  expect(row("firmware/drivers")?.dataset.treeType).toBe("folder");
  const invoke = vi.spyOn(api, "invoke");
  // The search box narrows the tree to name matches instead of the whole folder.
  await type("main");
  await vi.waitFor(() => expect(visible()).toEqual(["firmware", "firmware/main.c"]), { timeout: 3000 });
  invoke.mockClear();
  await click(container.querySelector('[data-action="refresh-file-filter"]'));
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("docs.find", { workbenchId: id, query: "main" }),
  );
  expect(invoke).not.toHaveBeenCalledWith("docs.reindex", expect.anything());
  expect(container.querySelector('[role="tree"]')).not.toBeNull();
});

it("lists document matches under the filtered tree from the same search box", async () => {
  await mount();
  expect(container.querySelectorAll("[data-docs-search]")).toHaveLength(1);
  expect(container.querySelector("[data-tree-filter]")).toBeNull();
  expect(container.querySelector("[data-docs-hits]")).toBeNull();
  await type("power");
  await vi.waitFor(() => expect(container.querySelector("[data-docs-hits] li")).not.toBeNull(), {
    timeout: 3000,
  });
  const hits = container.querySelector("[data-docs-hits]") as HTMLElement;
  expect(hits.querySelector("h3")?.textContent).toBe("In documents");
  expect(hits.textContent).toContain("docs/a.md#h=power");
  expect(hits.textContent).toContain("3.3 V supply");
  // The hits come after the tree.
  expect(container.querySelector('[role="tree"]')?.compareDocumentPosition(hits) ?? 0).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  // No file is named after the query, and the tree says so while the hits still show.
  expect(container.querySelector('[role="tree"]')).not.toBeNull();
  expect(visible()).toEqual([]);
  expect(container.textContent).toContain("No files match.");
  await click(hits.querySelector("button"));
  await settle();
  expect(container.querySelector('[data-heading="power"]')?.textContent).toContain("3.3 V");
  // A name match without document hits.
  await type("rm0440");
  await vi.waitFor(() => expect(visible()).toEqual(["manuals", "manuals/rm0440-reference.txt"]), {
    timeout: 3000,
  });
  await vi.waitFor(() =>
    expect(container.querySelector("[data-docs-hits]")?.textContent).toContain("No matching documents."),
  );
  await type("");
  await vi.waitFor(() => expect(container.querySelector("[data-docs-hits]")).toBeNull());
});

it("collapses expanded folders with the accessible icon beside search and preserves filtering", async () => {
  await mount();
  const collapse = () => container.querySelector<HTMLButtonElement>('[data-action="collapse-all"]');
  expect(collapse()?.disabled).toBe(true);
  await click(row("docs"));
  await settle();
  expect(collapse()?.disabled).toBe(false);
  // Matches show expanded while searching, so Collapse all waits for the box to be cleared.
  await type("main");
  expect(collapse()?.disabled).toBe(true);
  await type("");
  expect(collapse()?.disabled).toBe(false);
  const toolbar = container.querySelector(".docs-toolbar") as HTMLElement;
  expect(toolbar.querySelector("[data-docs-search]")).not.toBeNull();
  for (const [action, label] of [
    ["reindex", "Reindex"],
    ["collapse-all", "Collapse all"],
  ]) {
    const button = toolbar.querySelector(`[data-action="${action}"]`);
    expect(button?.getAttribute("aria-label")).toBe(label);
    expect(button?.getAttribute("title")).toContain(label);
    expect(button?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  }
  await click(collapse() ?? null);
  await settle();
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("false");
  expect(collapse()?.disabled).toBe(true);
  expect(localStorage.getItem(`vera.docs.tree.${id}`)).toBeNull();
});

it("shows entries ignored by VERA in italic with faded icons, announced, expandable and readable", async () => {
  const invoke = vi.spyOn(api, "invoke");
  await mount();
  for (const path of [".git", ".vera", "node_modules"]) {
    expect(row(path)?.dataset.ignored, path).toBe("true");
    expect(row(path)?.textContent, path).toContain("Ignored by VERA");
  }
  expect(row("docs")?.dataset.ignored).toBeUndefined();
  await click(row(".git"));
  await settle();
  expect(row(".git/config")?.dataset.ignored).toBe("true");
  expect(row(".git/config")?.textContent).not.toContain("Not indexed");
  await click(row(".git/config"));
  await settle();
  expect(invoke).toHaveBeenCalledWith(
    "docs.readBytes",
    expect.objectContaining({ workbenchId: id, path: ".git/config", offset: 0 }),
  );
  expect(container.querySelector("[data-source-current]")?.textContent).toContain(".git/config");
  // An ignored allowlisted file has no Open in default app, in the menu or in its document tab.
  await click(row("node_modules"));
  await settle();
  await click(row("node_modules/pkg"));
  await settle();
  await contextMenu(row("node_modules/pkg/README.md"));
  await click(menuItem("open-in"));
  expect(subItems("open-in")).not.toContain("open-external");
  await click(menuItem("open"));
  await settle();
  const source = container.querySelector("[data-source-current]");
  expect(source?.textContent).toContain("node_modules/pkg/README.md");
  expect(source?.querySelector('[data-action="open-external"]')).toBeNull();
  // The name filter stays outside ignored folders.
  await type("config");
  await vi.waitFor(() => expect(container.textContent).toContain("No files match."), { timeout: 3000 });
  expect(row(".git/config")).toBeNull();
});

it("counts indexed documents beneath each folder and marks problems", async () => {
  expect(
    folderSummaries([
      { path: "a/x.md", status: "indexed" },
      { path: "a/b/y.pdf", status: "failed" },
      { path: "a/b/z.pdf", status: "indexed" },
      { path: "c/w.md", status: "indexed" },
    ]),
  ).toEqual(
    new Map([
      ["a", { count: 3, problems: true }],
      ["a/b", { count: 2, problems: true }],
      ["c", { count: 1, problems: false }],
    ]),
  );
  await mount();
  expect(row("docs")?.querySelector("[data-folder-count]")?.textContent).toBe("9");
  expect(row("docs")?.querySelector("[data-folder-problems]")).not.toBeNull();
  expect(row("firmware")?.querySelector("[data-folder-count]")).toBeNull();
  expect(row("firmware")?.querySelector("[data-folder-problems]")).toBeNull();
});

it("opens indexed documents and other text files in a document tab", async () => {
  const invoke = vi.spyOn(api, "invoke");
  await mount();
  await click(row("docs"));
  await settle();
  await click(row("docs/a.md"));
  await settle();
  expect(invoke).toHaveBeenCalledWith(
    "docs.open",
    expect.objectContaining({ workbenchId: id, path: "docs/a.md", requestId: expect.any(String) }),
  );
  expect(container.querySelector('[data-heading="power"]')?.textContent).toContain("3.3 V");
  await click(row("firmware"));
  await settle();
  (row("firmware/main.c") as HTMLElement).focus();
  await key(row("firmware/main.c"), "Enter");
  await settle();
  expect(invoke).toHaveBeenCalledWith(
    "docs.readBytes",
    expect.objectContaining({ workbenchId: id, path: "firmware/main.c", offset: 0 }),
  );
  expect(
    container.querySelector('[data-document-tabs] [role="tab"][aria-selected="true"]')?.getAttribute("title"),
  ).toBe("firmware/main.c");
  expect(container.textContent).toContain("int main(void)");
});

it("filters the whole workbench by name, expands matching folders and restores the tree afterwards", async () => {
  await mount();
  // One search box drives the filter; the Docs tab has no other text input.
  expect(container.querySelectorAll("input")).toHaveLength(1);
  await click(row("docs"));
  await settle();
  await type("rm0440");
  // Debounced, then searched: wait for the filtered rows.
  await vi.waitFor(() => expect(visible()).toEqual(["manuals", "manuals/rm0440-reference.txt"]), {
    timeout: 3000,
  });
  expect(row("manuals")?.getAttribute("aria-expanded")).toBe("true");
  expect(container.querySelector("[data-tree-more]")).toBeNull();
  const original = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) =>
    channel === "docs.find"
      ? { workbenchId: id, paths: ["firmware/main.c"], truncated: true }
      : original(channel as never, request as never)) as typeof api.invoke);
  await type("main");
  await vi.waitFor(() => expect(visible()).toEqual(["firmware", "firmware/main.c"]), { timeout: 3000 });
  expect(container.querySelector("[data-tree-more]")).not.toBeNull();
  await type("");
  await vi.waitFor(() => expect(row("docs/a.pdf")).not.toBeNull(), { timeout: 3000 });
  // The expansion from before the filter comes back.
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("true");
  expect(row("docs/a.pdf")).not.toBeNull();
});

it("remembers expanded folders per workbench and collapses them all", async () => {
  // Another workbench's memory is neither applied nor touched.
  const other = "vera.docs.tree.wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0D";
  localStorage.setItem(other, JSON.stringify(["firmware"]));
  await mount();
  expect(row("firmware")?.getAttribute("aria-expanded")).toBe("false");
  await click(row("docs"));
  await settle();
  await unmount();
  await mount();
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("true");
  expect(row("docs/a.pdf")).not.toBeNull();
  await click(container.querySelector('[data-action="collapse-all"]'));
  await settle();
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("false");
  await unmount();
  await mount();
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("false");
  await click(row("docs"));
  await settle();
  expect(localStorage.getItem(`vera.docs.tree.${id}`)).toContain("docs");
  expect(localStorage.getItem(other)).toBe('["firmware"]');
});

it("drops saved folders that are gone and says when the top listing is cut off", async () => {
  localStorage.setItem(`vera.docs.tree.${id}`, JSON.stringify(["docs", "old", "old/sub"]));
  const original = api.invoke.bind(api);
  vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: { path?: string }) =>
    channel === "docs.tree" && request.path === ""
      ? { ...(await original("docs.tree", request as never)), truncated: true }
      : original(channel as never, request as never)) as typeof api.invoke);
  await mount();
  await settle();
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(JSON.parse(localStorage.getItem(`vera.docs.tree.${id}`) ?? "null")).toEqual(["docs"]);
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("true");
  expect(container.querySelector("[data-tree-truncated]")?.textContent).toBe(
    "Only the first 5,000 entries are shown.",
  );
});

const chat = (overrides: Partial<Attachments> = {}): Attachments => ({
  list: () => [],
  remove: () => {},
  clear: () => {},
  attach: vi.fn(),
  full: false,
  ...overrides,
});

it("offers file actions in a keyboard-accessible context menu instead of row buttons", async () => {
  const invoke = vi.spyOn(api, "invoke");
  await mount(id, chat());
  await click(row("docs"));
  await settle();
  expect(container.querySelector('[role="tree"] button')).toBeNull();
  await contextMenu(row("docs/a.pdf"));
  expect(menuItems()).toEqual([
    "open",
    "open-preview",
    "open-hex",
    "attach",
    "open-in",
    "reveal",
    "copy",
    "properties",
  ]);
  expect(menu()?.getAttribute("aria-label")).toContain("a.pdf");
  expect(document.activeElement).toBe(menuItem("open"));
  await key(document.activeElement, "ArrowDown");
  expect(document.activeElement).toBe(menuItem("open-preview"));
  await key(document.activeElement, "ArrowDown");
  expect(document.activeElement).toBe(menuItem("open-hex"));
  await key(document.activeElement, "ArrowDown");
  expect(document.activeElement).toBe(menuItem("attach"));
  await key(document.activeElement, "Escape");
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(row("docs/a.pdf"));
  // Open expands a folder and opens a file in a document tab.
  await contextMenu(row("manuals"));
  await click(menuItem("open"));
  await settle();
  expect(row("manuals")?.getAttribute("aria-expanded")).toBe("true");
  await contextMenu(row("docs/a.md"));
  await click(menuItem("open"));
  await settle();
  expect(invoke).toHaveBeenCalledWith(
    "docs.open",
    expect.objectContaining({ workbenchId: id, path: "docs/a.md", requestId: expect.any(String) }),
  );
  // Shift+F10 and the context menu key open it from the keyboard; keys wrap and Tab closes.
  (row("board.txt") as HTMLElement).focus();
  await key(row("board.txt"), "F10", { shiftKey: true });
  expect(document.activeElement).toBe(menuItem("open"));
  await key(document.activeElement, "ArrowUp");
  expect(document.activeElement).toBe(menuItem("properties"));
  await key(document.activeElement, "Home");
  expect(document.activeElement).toBe(menuItem("open"));
  await key(document.activeElement, "End");
  expect(document.activeElement).toBe(menuItem("properties"));
  await key(document.activeElement, "ArrowDown");
  expect(document.activeElement).toBe(menuItem("open"));
  await key(document.activeElement, "Tab");
  expect(menu()).toBeNull();
  await key(row("board.txt"), "ContextMenu");
  expect(menu()).not.toBeNull();
  // A pointer press outside closes it.
  await act(async () => {
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  expect(menu()).toBeNull();
});

it("attaches an entry to the chat unless VERA ignores it, the chat is full or none can take it", async () => {
  const attach = vi.fn();
  await mount(id, chat({ attach }));
  await contextMenu(row("board.txt"));
  expect(menuItem("attach")?.textContent).toBe("Attach as context");
  expect(menuItem("attach")?.hasAttribute("aria-disabled")).toBe(false);
  await click(menuItem("attach"));
  expect(attach).toHaveBeenCalledWith("board.txt");
  expect(menu()).toBeNull();
  // An ignored entry: the item is shown disabled, stays focusable and does nothing.
  await contextMenu(row("node_modules"));
  expect(menuItem("attach")?.getAttribute("aria-disabled")).toBe("true");
  await click(menuItem("attach"));
  (menuItem("attach") as HTMLElement).focus();
  await key(document.activeElement, "Enter");
  await key(document.activeElement, " ");
  expect(attach).toHaveBeenCalledTimes(1);
  expect(menu()).not.toBeNull();
  await unmount();
  for (const state of [chat({ full: true }), chat({ attach: undefined })]) {
    await mount(id, state);
    await contextMenu(row("board.txt"));
    expect(menuItem("attach")?.getAttribute("aria-disabled")).toBe("true");
    await unmount();
  }
});

it("operates the Open in and Copy submenus by keys and pointer", async () => {
  await mount();
  await contextMenu(row("board.txt"));
  await key(document.activeElement, "End");
  await key(document.activeElement, "ArrowUp");
  expect(document.activeElement).toBe(menuItem("copy"));
  expect(menuItem("copy")?.getAttribute("aria-haspopup")).toBe("menu");
  expect(menuItem("copy")?.getAttribute("aria-expanded")).toBe("false");
  await key(document.activeElement, "ArrowRight");
  expect(subItems("copy")).toEqual(["copy-absolute", "copy-relative", "copy-name"]);
  expect(menuItem("copy")?.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(menuItem("copy-absolute"));
  await key(document.activeElement, "ArrowDown");
  expect(document.activeElement).toBe(menuItem("copy-relative"));
  await key(document.activeElement, "End");
  expect(document.activeElement).toBe(menuItem("copy-name"));
  await key(document.activeElement, "ArrowDown");
  expect(document.activeElement).toBe(menuItem("copy-absolute"));
  await key(document.activeElement, "ArrowLeft");
  expect(submenu("copy")).toBeNull();
  expect(document.activeElement).toBe(menuItem("copy"));
  await key(document.activeElement, "ArrowUp");
  await key(document.activeElement, "ArrowUp");
  expect(document.activeElement).toBe(menuItem("open-in"));
  await key(document.activeElement, "Enter");
  expect(document.activeElement).toBe(submenu("open-in")?.querySelector('[role="menuitem"]'));
  // Escape in a submenu closes only the submenu.
  await key(document.activeElement, "Escape");
  expect(submenu("open-in")).toBeNull();
  expect(menu()).not.toBeNull();
  expect(document.activeElement).toBe(menuItem("open-in"));
  // Space opens it too, with focus on its first item.
  await key(document.activeElement, " ");
  expect(document.activeElement).toBe(submenu("open-in")?.querySelector('[role="menuitem"]'));
  await key(document.activeElement, "ArrowLeft");
  expect(submenu("open-in")).toBeNull();
  // A pointer hovers before it clicks: the click keeps the submenu that hover opened.
  await hover(menuItem("copy"));
  await click(menuItem("copy"));
  expect(submenu("copy")).not.toBeNull();
  await click(menuItem("copy"));
  expect(submenu("copy")).not.toBeNull();
  // Hovering an item with a submenu opens it; only one submenu is open at a time.
  await hover(menuItem("copy"));
  expect(submenu("copy")).not.toBeNull();
  await hover(menuItem("open-in"));
  expect(submenu("open-in")).not.toBeNull();
  expect(submenu("copy")).toBeNull();
  await hover(menuItem("properties"));
  expect(submenu("open-in")).toBeNull();
  (menuItem("open") as HTMLElement).focus();
  await key(document.activeElement, "Escape");
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(row("board.txt"));
});

it("opens Docs tree items in the default app and the detected programs from Open in", async () => {
  // The real invoke, taken before the spy replaces it.
  const original = api.invoke.bind(api);
  const invoke = vi.spyOn(api, "invoke");
  await mount();
  await click(row("docs"));
  await click(row("firmware"));
  await settle();
  await contextMenu(row("docs/a.pdf"));
  await click(menuItem("open-in"));
  expect(subItems("open-in")).toEqual(["open-external", "open-in-vscode", "open-in-notepadpp"]);
  expect(menuItem("open-external")?.textContent).toBe("Default app");
  expect(menuItem("open-external")?.getAttribute("aria-label")).toBe("Open in default app: docs/a.pdf");
  expect(menuItem("open-in-vscode")?.textContent).toBe("VS Code");
  (menuItem("open-external") as HTMLElement).focus();
  await key(document.activeElement, "Enter");
  await settle();
  expect(invoke).toHaveBeenCalledWith("app.openPath", { path: "docs/a.pdf" });
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(row("docs/a.pdf"));
  await contextMenu(row("firmware/main.c"));
  await click(menuItem("open-in"));
  expect(subItems("open-in")).toEqual(["open-in-vscode", "open-in-notepadpp"]);
  await click(menuItem("open-in-vscode"));
  await settle();
  expect(invoke).toHaveBeenCalledWith("docs.openWith", {
    workbenchId: id,
    path: "firmware/main.c",
    app: "vscode",
  });
  await contextMenu(row("firmware"));
  await click(menuItem("open-in"));
  expect(subItems("open-in")).toEqual(["open-in-vscode", "open-in-terminal"]);
  expect(menuItem("open-in-terminal")?.textContent).toBe("Terminal");
  // An ignored document has editors but no default application.
  await act(async () => {
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
  await click(row("node_modules"));
  await settle();
  await click(row("node_modules/pkg"));
  await settle();
  await contextMenu(row("node_modules/pkg/README.md"));
  await click(menuItem("open-in"));
  expect(subItems("open-in")).toEqual(["open-in-vscode", "open-in-notepadpp"]);
  // A failure shows under the tree.
  invoke.mockImplementation((async (channel: string, request: unknown) =>
    channel === "docs.openWith"
      ? Promise.reject({ code: "INTERNAL", messageKey: "errors.INTERNAL" })
      : original(channel as never, request as never)) as typeof api.invoke);
  await click(menuItem("open-in-notepadpp"));
  await settle();
  expect(container.querySelector('.docs-tree [data-i18n="errors.INTERNAL"]')).not.toBeNull();
  // With no detected programs, a file outside the allowlist has no Open in.
  invoke.mockImplementation((async (channel: string, request: unknown) =>
    channel === "docs.openers"
      ? { apps: [] }
      : original(channel as never, request as never)) as typeof api.invoke);
  await unmount();
  await mount();
  await contextMenu(row("firmware/main.c"));
  expect(menuItems()).toEqual(["open", "open-preview", "open-hex", "reveal", "copy", "properties"]);
});

it("lists the system's applications for a file on Linux and Other app on Windows, only for files", async () => {
  const original = api.invoke.bind(api);
  const invoke = vi.spyOn(api, "invoke");
  await mount();
  await click(row("manuals"));
  await settle();
  // The mock reports linux and two applications registered for PNG files.
  await contextMenu(row("manuals/scope-capture.png"));
  await click(menuItem("open-in"));
  await settle();
  expect(subItems("open-in")).toEqual([
    "open-in-vscode",
    "open-in-notepadpp",
    "system-org.gnome.eog.desktop",
    "system-gimp.desktop",
  ]);
  expect(menuItem("system-gimp.desktop")?.textContent).toBe("GNU Image Manipulation Program");
  await click(menuItem("system-gimp.desktop"));
  await settle();
  expect(invoke).toHaveBeenCalledWith("docs.openSystemApp", {
    workbenchId: id,
    path: "manuals/scope-capture.png",
    app: "gimp.desktop",
  });
  // Folders get neither system applications nor Other app.
  await contextMenu(row("manuals"));
  await click(menuItem("open-in"));
  await settle();
  expect(subItems("open-in")).toEqual(["open-in-vscode", "open-in-terminal"]);
  await unmount();
  // Windows: Other app comes last for files; no system application list is asked for.
  invoke.mockClear();
  invoke.mockImplementation((async (channel: string, request: unknown) =>
    channel === "docs.openers"
      ? { apps: ["vscode", "other"] }
      : original(channel as never, request as never)) as typeof api.invoke);
  vi.spyOn(api, "getAppInfo").mockResolvedValue({ ...mockAppInfo, platform: "win32" });
  await mount();
  // The expansion is remembered from before the remount.
  expect(row("manuals")?.getAttribute("aria-expanded")).toBe("true");
  await contextMenu(row("manuals/scope-capture.png"));
  await click(menuItem("open-in"));
  await settle();
  expect(subItems("open-in")).toEqual(["open-in-vscode", "open-in-other"]);
  expect(menuItem("open-in-other")?.textContent).toBe("Other app…");
  await click(menuItem("open-in-other"));
  await settle();
  expect(invoke).toHaveBeenCalledWith("docs.openWith", {
    workbenchId: id,
    path: "manuals/scope-capture.png",
    app: "other",
  });
  expect(invoke.mock.calls.some(([channel]) => channel === "docs.systemApps")).toBe(false);
  await contextMenu(row("manuals"));
  await click(menuItem("open-in"));
  expect(subItems("open-in")).toEqual(["open-in-vscode"]);
});

it("copies a Docs tree item's path from the Copy submenu and says so", async () => {
  // The real invoke, taken before the spy replaces it.
  const original = api.invoke.bind(api);
  const invoke = vi.spyOn(api, "invoke");
  await mount();
  await click(row("firmware"));
  await settle();
  for (const form of ["absolute", "relative", "name"] as const) {
    await contextMenu(row("firmware/main.c"));
    await click(menuItem("copy"));
    await click(menuItem(`copy-${form}`));
    await settle();
    expect(invoke).toHaveBeenCalledWith("docs.copyPath", { workbenchId: id, path: "firmware/main.c", form });
    expect(menu()).toBeNull();
  }
  expect(container.querySelector(".docs-tree [data-tree-notice]")?.textContent).toBe(
    "Copied to the clipboard.",
  );
  invoke.mockImplementation((async (channel: string, request: unknown) =>
    channel === "docs.copyPath"
      ? Promise.reject({ code: "INTERNAL", messageKey: "errors.INTERNAL" })
      : original(channel as never, request as never)) as typeof api.invoke);
  await contextMenu(row("firmware"));
  await click(menuItem("copy"));
  await click(menuItem("copy-name"));
  await settle();
  expect(container.querySelector('.docs-tree [data-i18n="errors.INTERNAL"]')).not.toBeNull();
  expect(container.querySelector(".docs-tree [data-tree-notice]")).toBeNull();
});

it("shows a Docs tree item in the file manager under the platform's name", async () => {
  // The real invoke, taken before the spy replaces it.
  const original = api.invoke.bind(api);
  const invoke = vi.spyOn(api, "invoke");
  await mount();
  await contextMenu(row("docs"));
  // The mock reports linux.
  expect(menuItem("reveal")?.textContent).toBe("Show in folder");
  await click(menuItem("reveal"));
  await settle();
  expect(invoke).toHaveBeenCalledWith("docs.reveal", { workbenchId: id, path: "docs" });
  for (const [platform, label] of [
    ["win32", "Show in Explorer"],
    ["darwin", "Show in Finder"],
  ] as const) {
    await unmount();
    vi.spyOn(api, "getAppInfo").mockResolvedValue({ ...mockAppInfo, platform });
    await mount();
    await contextMenu(row("docs"));
    expect(menuItem("reveal")?.textContent).toBe(label);
  }
  invoke.mockImplementation((async (channel: string, request: unknown) =>
    channel === "docs.reveal"
      ? Promise.reject({ code: "INTERNAL", messageKey: "errors.INTERNAL" })
      : original(channel as never, request as never)) as typeof api.invoke);
  await click(menuItem("reveal"));
  await settle();
  expect(container.querySelector('.docs-tree [data-i18n="errors.INTERNAL"]')).not.toBeNull();
});

it("shows the properties of documents, other files and folders", async () => {
  await mount();
  await click(row("docs"));
  await click(row("firmware"));
  await settle();
  const dialog = () => container.querySelector<HTMLDialogElement>("dialog[data-tree-properties]");
  const prop = (name: string) => dialog()?.querySelector(`[data-prop="${name}"]`)?.textContent ?? null;
  const properties = async (path: string) => {
    await contextMenu(row(path));
    await click(menuItem("properties"));
    await settle();
  };
  await properties("docs/a.pdf");
  expect(dialog()?.hasAttribute("open")).toBe(true);
  expect(prop("path")).toBe("docs/a.pdf");
  expect(prop("type")).toBe("File");
  expect(prop("size")).toMatch(/4/);
  expect(prop("modified")).toMatch(/2026/);
  expect(prop("status")).toBe("Indexed");
  expect(prop("pages")).toBe("2");
  await click(dialog()?.querySelector('[data-action="close-properties"]') ?? null);
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(row("docs/a.pdf"));
  await properties("docs/failed.pdf");
  expect(prop("status")).toBe("Failed · Processing failed");
  await act(async () => {
    dialog()?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(row("docs/failed.pdf"));
  await properties("firmware/main.c");
  expect(prop("status")).toBe("Not indexed");
  expect(prop("pages")).toBeNull();
  await click(dialog()?.querySelector('[data-action="close-properties"]') ?? null);
  await click(row(".git"));
  await settle();
  await properties(".git/config");
  expect(prop("status")).toBe("Ignored by VERA");
  await click(dialog()?.querySelector('[data-action="close-properties"]') ?? null);
  await properties("docs");
  expect(prop("type")).toBe("Folder");
  expect(prop("size")).toBeNull();
  expect(prop("count")).toBe("9");
  expect(prop("status")).toBeNull();
});

it("navigates the tree with ARIA roles, one tab stop and arrow keys", async () => {
  await mount();
  const tabStops = () => container.querySelectorAll('[role="treeitem"][tabindex="0"]');
  expect(tabStops()).toHaveLength(1);
  expect(row("docs")?.getAttribute("aria-level")).toBe("1");
  const docs = row("docs") as HTMLElement;
  docs.focus();
  await key(docs, "ArrowDown");
  expect(document.activeElement).toBe(row("firmware"));
  await key(document.activeElement, "ArrowUp");
  expect(document.activeElement).toBe(row("docs"));
  await key(document.activeElement, "ArrowUp");
  expect(document.activeElement).toBe(row(".vera"));
  await key(document.activeElement, "Home");
  expect(document.activeElement).toBe(row(".git"));
  await key(document.activeElement, "ArrowUp");
  expect(document.activeElement).toBe(row(".git"));
  await key(document.activeElement, "End");
  expect(document.activeElement).toBe(row("board.txt"));
  (row("docs") as HTMLElement).focus();
  await key(document.activeElement, "ArrowRight");
  await settle();
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("true");
  await key(document.activeElement, "ArrowRight");
  expect(document.activeElement).toBe(row("docs/a.html"));
  expect(row("docs/a.html")?.getAttribute("aria-level")).toBe("2");
  await key(document.activeElement, "ArrowLeft");
  expect(document.activeElement).toBe(row("docs"));
  await key(document.activeElement, "ArrowLeft");
  expect(row("docs")?.getAttribute("aria-expanded")).toBe("false");
  expect(tabStops()).toHaveLength(1);
  expect(tabStops()[0]).toBe(row("docs"));
});
