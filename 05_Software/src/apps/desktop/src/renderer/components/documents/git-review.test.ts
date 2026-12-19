// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Channel, GitStatusOwner, Request, WorkbenchEvent } from "@vera/shared";
import { act, createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "../../api/index.js";
import "../../i18n.js";
import { DocumentTabs } from "./document-tabs.js";
import { GitReview } from "./git-review.js";
import { GitStatusProvider, useGitStatus } from "./git-status.js";
import { DocumentViewerProvider, useDocumentTabs } from "./viewer-context.js";

vi.mock("../../api/index.js", async () => {
  const { createMockApi } = await import("../../mocks/mockApi.js");
  return { api: createMockApi(undefined, "chat").api, usingMocks: true };
});
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));

it("keeps live local and comparison previews responsive, scoped, and pinnable", async () => {
  const workbenchId = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const indexLease = 1;
  const branchId = "00000000-0000-4000-8000-000000000001";
  const refId = "e".repeat(64);
  const reviewId = "00000000-0000-4000-8000-000000000002";
  const head = { label: "refs/heads/main", oid: "a".repeat(40) };
  const base = { label: "refs/remotes/origin/other", oid: "b".repeat(40) };
  let branchRefresh = false;
  let branchMasked = false;
  const refreshedReviewId = "00000000-0000-4000-8000-000000000006";
  const refreshedBranchId = "00000000-0000-4000-8000-000000000007";
  const date = "2026-12-17T10:00:00.000Z";
  let owner: GitStatusOwner | undefined;
  let localPatch = "+initial unstaged";
  let finishStaged!: (patch: string) => void;
  const slowStaged = new Promise<string>((resolve) => {
    finishStaged = resolve;
  });
  const firstCommit = {
    oid: "c".repeat(40),
    commitId: "00000000-0000-4000-8000-000000000003",
    subject: "Previous board",
    date,
  };
  const secondCommit = {
    oid: "d".repeat(40),
    commitId: "00000000-0000-4000-8000-000000000004",
    subject: "Update board",
    date,
  };
  const commitReviewId = "00000000-0000-4000-8000-000000000005";
  const commitBase = { label: firstCommit.oid.slice(0, 12), oid: firstCommit.oid };
  const commitTarget = { label: secondCommit.oid.slice(0, 12), oid: secondCommit.oid };
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  const originalSubscribe = api.subscribe.bind(api);
  const subscribe = vi.spyOn(api, "subscribe").mockImplementation(((...args: unknown[]) => {
    const off = Reflect.apply(originalSubscribe, undefined, args);
    if (args[0] !== "workbench") return off;
    const listener = args[2] as (event: WorkbenchEvent) => void;
    listeners.add(listener);
    return () => {
      off();
      listeners.delete(listener);
    };
  }) as typeof api.subscribe);
  const original = api.invoke.bind(api);
  const invoke = vi.spyOn(api, "invoke").mockImplementation((async (
    channel: Channel,
    request: Request<Channel>,
  ) => {
    if (channel === "git.status") {
      const { action, ...identity } = request as Request<"git.status">;
      owner = identity;
      if (action !== "close" && identity.indexLease === indexLease)
        for (const listener of listeners)
          listener({
            type: "git.status",
            update: {
              ...identity,
              watchLimited: false,
              status: {
                state: "ready",
                branch: { kind: "named", name: "main" },
                changed: 25,
                conflicts: 0,
                entries: [
                  {
                    path: "board.md",
                    displayPath: "board.md",
                    staged: "M",
                    unstaged: "M",
                    conflict: false,
                    virtual: false,
                  },
                  // A new, untracked file is listed as unstaged.
                  { path: "new-notes.md", staged: null, unstaged: "?", conflict: false, virtual: false },
                  ...Array.from({ length: 23 }, (_, at) => ({
                    path: `extra-${at}.md`,
                    staged: "M" as const,
                    unstaged: null,
                    conflict: false,
                    virtual: false,
                  })),
                ],
              },
            },
          });
      return {};
    }
    if (channel === "git.branchTips")
      return {
        state: "ready",
        head,
        branches: [{ ...base, branchId: branchRefresh ? refreshedBranchId : branchId, refId, remote: true }],
      };
    if (channel === "git.branchChanges")
      return {
        state: "ready",
        head,
        base,
        reviewId: branchRefresh ? refreshedReviewId : reviewId,
        files: [{ row: 0, label: "board.md", fileId: "a".repeat(64) }],
      };
    if (channel === "git.commitTips") return { state: "ready", commits: [secondCommit, firstCommit] };
    if (channel === "git.commitChanges")
      return {
        state: "ready",
        head: commitTarget,
        base: commitBase,
        reviewId: commitReviewId,
        files: [{ row: 0, label: "earlier.md", fileId: "b".repeat(64) }],
      };
    if (channel === "git.branchPatch" && (request as Request<"git.branchPatch">).reviewId === commitReviewId)
      return {
        ...request,
        comparison: "commits",
        head: commitTarget,
        base: commitBase,
        displayPath: "earlier.md",
        result: { base: "branch", state: "patch", patch: "@@ -1 +1 @@\n-earlier\n+historical" },
      };
    if (channel === "git.branchPatch")
      return {
        ...request,
        head,
        base: branchMasked ? { ...base, label: "[REDACTED]" } : base,
        displayPath: "board.md",
        result: {
          base: "branch",
          state: "patch",
          patch: branchRefresh ? "+refreshed branch patch" : "+original branch patch",
        },
      };
    if (channel === "git.diff") {
      const diff = request as Request<"git.diff">;
      return {
        ...diff,
        displayPath: "board.md",
        result: {
          state: "patch",
          base: diff.comparison === "staged" ? "head" : "index",
          patch: diff.comparison === "staged" ? await slowStaged : localPatch,
        },
      };
    }
    return original(channel, request);
  }) as typeof api.invoke);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const button = (label: string) => {
    const found = [...container.querySelectorAll("button")].find(
      (item) => item.textContent?.trim() === label && !item.closest("[hidden]"),
    );
    expect(found).toBeDefined();
    return found as HTMLButtonElement;
  };
  const choose = async (label: string, value: string) => {
    const control = [...container.querySelectorAll("label")].find(
      (item) => item.textContent === label,
    )?.control;
    if (!(control instanceof HTMLSelectElement)) throw Error(`Missing selector: ${label}`);
    await act(async () => {
      control.value = value;
      control.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return control;
  };
  let tabState: ReturnType<typeof useDocumentTabs>;
  function ObserveTabs() {
    tabState = useDocumentTabs();
    return null;
  }
  try {
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(
            DocumentViewerProvider,
            { workbenchId, gitLease: indexLease },
            createElement(
              "aside",
              { id: "panel-changes" },
              createElement(GitReview, { workbenchId, indexLease }),
            ),
            createElement("div", { role: "tree" }, "Files tree"),
            createElement(DocumentTabs, { chat: "Chat transcript" }),
            createElement(ObserveTabs),
          ),
        ),
      ),
    );
    const side = container.querySelector("#panel-changes");
    await vi.waitFor(() => expect(side?.textContent).toContain("Unstaged (2)"));
    expect(side?.querySelector('[data-git-local="unstaged"]')?.textContent).toContain("new-notes.md");
    expect(side?.textContent).toContain("Staged (24)");
    expect(side?.querySelector(".git-review-modes [aria-pressed='true']")?.textContent).toBe("Local changes");
    expect(invoke).not.toHaveBeenCalledWith("git.branchTips", expect.anything());
    const local = (kind: string) =>
      side?.querySelector<HTMLButtonElement>(`[data-git-local="${kind}"] .git-review-files button`);
    const patch = () => container.querySelector(".patch-document pre")?.textContent;
    const chat = () => container.querySelector<HTMLButtonElement>('[role="tab"][data-tab-key="chat"]');
    await act(async () => local("staged")?.click());
    expect(invoke).toHaveBeenCalledWith(
      "git.diff",
      expect.objectContaining({ comparison: "staged", path: "board.md" }),
    );
    await act(async () => chat()?.click());
    expect(container.textContent).toContain("Chat transcript");
    await act(async () => local("unstaged")?.click());
    await vi.waitFor(() => expect(patch()).toContain("initial unstaged"));
    await act(async () => finishStaged("+slow staged"));
    expect(patch()).toContain("initial unstaged");
    expect(tabState?.tabs).toHaveLength(1);
    expect(local("unstaged")?.getAttribute("aria-pressed")).toBe("true");

    localPatch = "+live edit";
    expect(owner).toBeDefined();
    await act(async () => {
      if (owner) for (const listener of listeners) listener({ type: "git.status.checked", owner });
    });
    await vi.waitFor(() => expect(patch()).toContain("live edit"));
    localPatch = "+manual edit";
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Refresh Git status"]')?.click(),
    );
    await vi.waitFor(() => expect(patch()).toContain("manual edit"));
    await act(async () => {
      if (tabState) tabState.togglePin(tabState.active);
    });

    await act(async () => button("Compare…").click());
    expect(button("Compare…").getAttribute("aria-pressed")).toBe("true");
    expect(local("staged")).toBeNull();
    await vi.waitFor(() =>
      expect(side?.querySelector("form")?.textContent).toContain("refs/remotes/origin/other"),
    );
    await choose("Base branch", refId);
    await act(async () => button("Compare").click());
    expect(side?.querySelector("form")).toBeNull();
    expect(side?.textContent).toContain("Branch comparison");
    await vi.waitFor(() => expect(side?.textContent).toContain("origin/other → main"));
    const comparisonRow = () =>
      side?.querySelector<HTMLButtonElement>("[data-git-comparison] .git-review-files button");
    await act(async () => comparisonRow()?.click());
    await vi.waitFor(() => expect(patch()).toContain("original branch patch"));
    expect(tabState?.tabs).toHaveLength(2);
    branchRefresh = true;
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Refresh comparison"]')?.click(),
    );
    await vi.waitFor(() => expect(patch()).toContain("refreshed branch patch"));
    expect(comparisonRow()?.getAttribute("aria-pressed")).toBe("true");
    expect(invoke).toHaveBeenCalledWith("git.branchChanges", {
      workbenchId,
      indexLease,
      branchId: refreshedBranchId,
    });
    expect(invoke).toHaveBeenCalledWith("git.branchPatch", {
      workbenchId,
      indexLease,
      reviewId: refreshedReviewId,
      row: 0,
    });
    await act(async () => button("Local changes").click());
    expect(local("staged")).not.toBeNull();
    expect(comparisonRow()).toBeNull();
    expect(tabState?.tabs).toHaveLength(1);
    expect(tabState?.tabs[0]?.pinned).toBe(true);
    await act(async () => button("Compare…").click());
    expect(side?.textContent).toContain("origin/other → main");
    await act(async () => comparisonRow()?.click());
    await vi.waitFor(() => expect(patch()).toContain("refreshed branch patch"));
    await act(async () => {
      if (tabState) tabState.togglePin(tabState.active);
    });
    await act(async () => comparisonRow()?.click());
    expect(tabState?.tabs).toHaveLength(2);
    const activeTab = () => container.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
    await vi.waitFor(() => expect(activeTab()).toContain("origin/other"));
    branchMasked = true;
    await act(async () => {
      await api.invoke("app.settings.update", { privacy: { mask: { display: true } } });
    });
    await vi.waitFor(() => expect(activeTab()).toContain("[REDACTED]"));
    expect(container.querySelector("[data-document-tabs]")?.textContent).not.toContain("origin/other");

    await act(async () => button("Compare…").click());
    await choose("Comparison type", "commits");
    await vi.waitFor(() => expect(side?.querySelector("form")?.textContent).toContain("Previous board"));
    await choose("Base commit", firstCommit.commitId);
    await act(async () => button("Compare").click());
    await vi.waitFor(() => expect(comparisonRow()?.textContent).toBe("earlier.md"));
    expect(side?.textContent).toContain("Commit comparison");
    await act(async () => comparisonRow()?.click());
    await vi.waitFor(() => expect(patch()).toContain("historical"));
    expect(tabState?.tabs).toHaveLength(3);
    expect(side?.querySelector('[aria-label="Refresh comparison"]')).toBeNull();
    expect(container.querySelector("[role=tree]")?.textContent).toBe("Files tree");
    const rendered: { lease: number; statusLease: number | undefined }[] = [];
    function Probe({ lease }: { lease: number }) {
      const { current } = useGitStatus(workbenchId, lease, true);
      useLayoutEffect(() => {
        rendered.push({ lease, statusLease: current?.indexLease });
      });
      return null;
    }
    const probe = (lease: number) =>
      act(async () =>
        root.render(
          createElement(
            GitStatusProvider,
            { workbenchId, indexLease: lease },
            createElement(Probe, { lease }),
          ),
        ),
      );
    await probe(indexLease);
    expect(rendered.at(-1)?.statusLease).toBe(indexLease);
    await probe(indexLease + 1);
    expect(
      rendered.filter(({ lease }) => lease === indexLease + 1).map(({ statusLease }) => statusLease),
    ).not.toContain(indexLease);
    expect(rendered.at(-1)?.statusLease).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    client.clear();
    invoke.mockRestore();
    subscribe.mockRestore();
  }
});
