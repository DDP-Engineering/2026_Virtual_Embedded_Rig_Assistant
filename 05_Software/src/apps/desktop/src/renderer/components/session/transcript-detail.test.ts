// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { emptySessionState, foldSessionEvents, type SessionState } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../api/index.js";
import i18n from "../../i18n.js";
import { Transcript } from "./transcript.js";

vi.mock("../../api/index.js", () => ({ api: { invoke: vi.fn().mockResolvedValue({}) } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
const tool = (id: string, turnId: string | null = "turn1", status: "ok" | "running" | "error" = "ok") =>
  ({
    kind: "tool",
    id,
    turnId,
    name: "read",
    args: { path: `${id}.txt` },
    status,
    preview: `output-${id}`,
  }) as const;
const fixture = (): SessionState => ({
  ...emptySessionState(),
  items: [
    { kind: "user", id: "u", text: "Question" },
    tool("one"),
    tool("two"),
    { kind: "assistant", id: "a", turnId: "turn1", text: "Answer", streaming: false, citations: [] },
    tool("three", "turn2"),
  ],
});
async function render(
  state: SessionState,
  detail: "verbose" | "normal" | "minimal",
  retry = vi.fn(),
  continueTurn?: () => void,
) {
  await act(async () => i18n.changeLanguage("en"));
  if (!container) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    client = new QueryClient();
  }
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Transcript, {
          state,
          detail,
          reasoning: { turn1: "Live reasoning" },
          updates: { two: "Live update" },
          retry,
          ...(continueTurn ? { continueTurn } : {}),
          search: "Answer",
          sessionId: "session",
        }),
      ),
    ),
  );
}
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  container = undefined as never;
  vi.clearAllMocks();
  client?.clear();
});
it("normal groups consecutive same-turn tools without moving conversation, keyboard expands details", async () => {
  const state = fixture();
  state.items.splice(2, 0, {
    kind: "assistant",
    id: "empty-tool-step",
    turnId: "turn1",
    text: "",
    streaming: false,
    citations: [],
  });
  state.items.splice(2, 0, tool("running", "turn1", "running"));
  await render(state, "normal");
  const groups = container.querySelectorAll("[data-tool-group]");
  expect(groups).toHaveLength(2);
  const toggle = groups[0]?.querySelector("button") as HTMLButtonElement;
  expect(toggle.textContent).toContain("Operations: 3");
  expect(toggle.textContent).toContain("Running");
  expect(toggle.textContent).not.toContain("one.txt");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  toggle.focus();
  await act(async () => userEvent.setup().keyboard("{Enter}"));
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(groups[0]?.textContent).toContain("one.txt");
  expect(
    [
      ...container.querySelectorAll(
        "[data-message-kind=user] .markdown, [data-message-kind=assistant] .markdown",
      ),
    ].map((n) => n.textContent),
  ).toEqual(["Question", "Answer"]);
  expect(container.querySelector("[data-search-match=true]")).not.toBeNull();
  expect(container.querySelector(".reasoning")).toBeNull();
});
it("groups consecutive completed external calls without hiding pending approvals or errors", async () => {
  const state = emptySessionState();
  state.items = [
    { ...tool("first"), name: "run_command", args: { command: "echo unique", cwd: "/repo" } },
    { ...tool("second"), name: "run_program" },
    { ...tool("pending", "turn1", "running"), name: "run_command" },
    { ...tool("failed", "turn1", "error"), name: "run_command" },
  ];
  for (const [callId, decision] of [
    ["first", "approved"],
    ["second", "approved"],
    ["pending", null],
    ["failed", "denied"],
  ] as const)
    state.approvals.push({
      approvalId: `approval-${callId}`,
      callId,
      requestSha256: "a".repeat(64),
      tool: "run_command",
      path: callId,
      diff: "",
      bytes: 0,
      decision,
      ...(callId === "first"
        ? {
            program: {
              pluginId: "vera",
              trial: false,
              program: "shell",
              programVersion: null,
              executable: "/bin/bash",
              args: ["echo unique"],
              cwd: "/repo",
              risk: "safe" as const,
              confirm: null,
              files: [],
              notes: [],
            },
          }
        : {}),
    });
  await render(state, "normal");
  const toggle = container.querySelector<HTMLButtonElement>("[data-external-tool-group] .disclosure-toggle");
  expect(toggle?.textContent).toContain("Operations: 2");
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector('[data-approval-card="approval-pending"]')).not.toBeNull();
  expect(container.querySelector('[data-tool-row="run_command"]')).not.toBeNull();
  await act(async () => toggle?.click());
  expect(container.querySelectorAll("[data-external-tool-group] [data-tool-row]")).toHaveLength(2);
  expect(container.querySelector("[data-completed-approval-details]")).toBeNull();
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[data-external-tool-group] [data-tool-row="run_command"] button')
      ?.click(),
  );
  const detail = container.querySelector("[data-completed-approval-details]");
  expect(detail?.textContent).toContain("/bin/bash");
  expect(detail?.textContent).toContain("/repo");
  expect(
    container.querySelectorAll("[data-completed-approval-details] [data-approval-command]"),
  ).toHaveLength(1);
  expect(container.querySelector("[data-external-tool-group] .tool-command")).toBeNull();
  await render(state, "verbose");
  expect(container.querySelector("[data-external-tool-group]")).toBeNull();
});
it.each(["normal", "minimal"] as const)(
  "shows a program that exited nonzero as its own failed row in %s detail",
  async (detail) => {
    const state = emptySessionState();
    const compile = (id: string, exitCode: number) => ({
      kind: "tool" as const,
      id,
      turnId: "turn1",
      name: "run_program",
      args: { program: "arduino-tool", args: ["compile"] },
      status: "ok" as const,
      summary: JSON.stringify({ exitCode, durationMs: 1, risk: "safe", output: "{}", truncated: false }),
    });
    state.items = [compile("failed", 3), compile("passed", 0)];
    await render(state, detail);
    const rows = container.querySelectorAll('[data-message-kind="tool"] [data-tool-status]');
    expect([...rows].map((row) => row.getAttribute("data-tool-status"))).toEqual(["error"]);
    if (detail === "minimal") {
      expect(rows[0]?.textContent).toBe("Error");
      await act(async () => rows[0]?.closest("button")?.click());
      expect(rows[0]?.closest("[data-tool-row]")?.textContent).toContain("Exit code: 3");
    } else expect(rows[0]?.textContent).toContain("Exit code: 3");
  },
);

it("shows only Error for a timed-out shell command until its details are expanded in Minimal", async () => {
  const state = emptySessionState();
  const command = "npm run typecheck";
  state.items.push({
    ...tool("timeout"),
    name: "run_command",
    args: { command, cwd: "/repo" },
    preview: JSON.stringify({ timedOut: true, exitCode: 1, output: "partial output" }),
  });
  state.approvals.push({
    approvalId: "approval-timeout",
    callId: "timeout",
    requestSha256: "a".repeat(64),
    tool: "run_command",
    path: command,
    diff: "",
    bytes: 0,
    by: "mode",
    decision: "approved",
  });
  await render(state, "minimal");
  const row = container.querySelector('[data-message-kind="tool"]');
  const toggle = row?.querySelector("button");
  expect(row?.textContent).toBe("Error");
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  toggle?.focus();
  const user = userEvent.setup();
  await act(async () => user.keyboard("{Enter}"));
  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  for (const text of [command, "Timed out", "partial output", "Approved"])
    expect(row?.textContent).toContain(text);
  await act(async () => user.keyboard("{Enter}"));
  expect(row?.textContent).toBe("Error");
});

it("treats calls the mode approved automatically as routine, but keeps user decisions visible", async () => {
  const state = fixture();
  const approval = (callId: string, by: "mode" | "user") => ({
    approvalId: `grant-${callId}`,
    callId,
    requestSha256: "a".repeat(64),
    tool: "run_program" as const,
    path: "",
    diff: "",
    bytes: 0,
    decision: "approved" as const,
    by,
  });
  state.approvals.push(approval("one", "mode"), approval("two", "user"));
  await render(state, "minimal");
  expect(container.querySelectorAll('[data-message-kind="tool"]')).toHaveLength(1);
  expect(container.querySelectorAll(".completed-approval .disclosure-toggle")).toHaveLength(1);
  await render(state, "normal");
  expect(container.querySelectorAll("[data-tool-group]").length).toBeGreaterThan(0);
  expect(container.querySelectorAll('[data-message-kind="tool"]')).toHaveLength(1);
  await render(state, "verbose");
  expect(container.querySelectorAll('[data-message-kind="tool"]')).toHaveLength(3);
});
it("keeps an irreversible program approved by the mode visible at every detail level", async () => {
  const state = fixture();
  state.items = state.items.map((item) => (item.id === "one" ? { ...item, name: "run_program" } : item));
  state.approvals.push({
    approvalId: "grant-one",
    callId: "one",
    requestSha256: "a".repeat(64),
    tool: "run_program",
    path: "scpi",
    diff: "",
    bytes: 0,
    decision: "approved",
    by: "mode",
    program: {
      pluginId: "scpi-instruments",
      trial: false,
      program: "scpi",
      programVersion: "0.2.0",
      executable: "/opt/uv",
      args: ["output", "--hold", "60"],
      cwd: ".",
      risk: "irreversible",
      confirm: "output",
      notes: ["Turns on a physical output."],
      files: [],
    },
  } as unknown as SessionState["approvals"][number]);
  for (const detail of ["minimal", "normal"] as const) {
    await render(state, detail);
    const toggle = container.querySelector<HTMLButtonElement>(".completed-approval .disclosure-toggle");
    expect(toggle).not.toBeNull();
    if (toggle?.getAttribute("aria-expanded") === "false") await act(async () => toggle.click());
    expect(container.querySelectorAll('[data-approval-card][data-risk="irreversible"]')).toHaveLength(1);
  }
});
it("shows per-question usage only at the verbose detail level", async () => {
  const state = fixture();
  state.items[0] = {
    kind: "user",
    id: "u",
    text: "Question",
    usage: { inputTokens: 7077, outputTokens: 435, contextTokens: 20, contextWindow: 1000, estimated: true },
  };
  for (const detail of ["minimal", "normal"] as const) {
    await render(state, detail);
    expect(container.querySelector("[data-prompt-usage]")).toBeNull();
  }
  await render(state, "verbose");
  expect(container.querySelectorAll("[data-prompt-usage]")).toHaveLength(1);
  expect(container.querySelector("[data-prompt-usage]")?.textContent).toContain("7,077");
});
it.each(["en", "ro"])("shows the send date and time to the minute at verbose in %s", async (language) => {
  const sent = new Date(2026, 10, 20, 17, 54, 37).getTime();
  const state = fixture();
  state.items = [
    { kind: "user", id: "u1", text: "Timed", timestamp: sent, usage: { inputTokens: 10, outputTokens: 2 } },
    { kind: "user", id: "u2", text: "Just sent", timestamp: sent + 60_000 },
    { kind: "user", id: "u3", text: "Recorded before send times", usage: { inputTokens: 5 } },
  ];
  for (const detail of ["minimal", "normal"] as const) {
    await render(state, detail);
    expect(container.querySelector("[data-prompt-usage]")).toBeNull();
    expect(container.querySelector("[data-prompt-time]")).toBeNull();
  }
  await render(state, "verbose");
  await act(async () => {
    await i18n.changeLanguage(language);
  });
  const format = new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" });
  const users = [...container.querySelectorAll('[data-message-kind="user"]')];
  const time = (id: string) => users[Number(id.slice(1)) - 1]?.querySelector("[data-prompt-time]");
  expect(users).toHaveLength(3);
  expect(time("u1")?.textContent).toBe(format.format(sent));
  expect(time("u1")?.getAttribute("datetime")).toBe(new Date(sent).toISOString());
  expect(time("u1")?.textContent).not.toContain("37");
  expect(time("u2")?.textContent).toBe(format.format(sent + 60_000));
  expect(time("u3")).toBeNull();
  expect(container.querySelectorAll("[data-prompt-usage]")).toHaveLength(3);
  await act(async () => i18n.changeLanguage("en"));
});
it("lets the latest provider size refusal resend only the checked attachments", async () => {
  const state = emptySessionState();
  state.items.push(
    { kind: "user", id: "u", text: "Inspect", images: ["keep.png", "remove.png"] },
    { kind: "error", id: "e", code: "PROVIDER", messageKey: "provider.requestTooLarge", retryable: true },
  );
  const retry = vi.fn();
  await render(state, "normal", retry);
  const user = userEvent.setup();
  const button = (text: string) =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === text)!;
  await act(async () => user.click(button("Change images and retry")));
  const inputs = [...container.querySelectorAll<HTMLInputElement>(".image-retry-list input")];
  expect(inputs.map(({ checked }) => checked)).toEqual([true, true]);
  await act(async () => user.click(inputs[1]!));
  await act(async () => user.click(button("Resend message")));
  expect(retry).toHaveBeenCalledWith(["keep.png"]);
});

it("switches levels reversibly without mutating history", async () => {
  const state = fixture(),
    before = JSON.stringify(state);
  await render(state, "minimal");
  expect(container.querySelector("[data-tool-row]")).toBeNull();
  expect(container.querySelector("[data-tool-group]")).toBeNull();
  expect(container.textContent).not.toContain("one.txt");
  await render(state, "verbose");
  expect(container.querySelectorAll("[data-tool-row]")).toHaveLength(3);
  expect(container.querySelector(".reasoning")).not.toBeNull();
  await render(state, "normal");
  expect(container.querySelectorAll("[data-tool-group]")).toHaveLength(2);
  expect(JSON.stringify(state)).toBe(before);
});
it.each(["minimal", "normal", "verbose"] as const)(
  "keeps approvals, failed tools, Retry and stopped status visible in %s",
  async (detail) => {
    const state = fixture(),
      retry = vi.fn();
    state.items.push(tool("failed", "turn2", "error"), {
      kind: "error",
      id: "e",
      code: "CONTEXT_LIMIT",
      messageKey: "errors.CONTEXT_LIMIT",
      retryable: true,
    });
    state.approvals.push({
      approvalId: "grant",
      callId: "one",
      requestSha256: "a".repeat(64),
      tool: "write",
      path: "one.txt",
      diff: "+exact change",
      bytes: 12,
      decision: null,
    });
    state.turns.push({ turnId: "turn2", steps: 2, stopReason: "aborted" });
    await render(state, detail, retry);
    expect(container.querySelector("[data-approval-card]")?.closest("[hidden]")).toBeNull();
    const failed = container.querySelector('[data-tool-row="read"]:has([data-tool-status="error"])');
    expect(failed).not.toBeNull();
    if (detail === "minimal") expect(failed?.textContent).toBe("Error");
    else expect(failed?.textContent).toContain("failed.txt");
    expect(failed?.closest("[data-tool-group]")).toBeNull();
    await act(async () => userEvent.setup().click(failed?.querySelector("button") as HTMLButtonElement));
    expect(failed?.textContent).toContain("output-failed");
    expect(container.textContent).toContain("Stopped");
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")];
    await act(async () =>
      userEvent.setup().click(buttons.find((b) => b.textContent === "Retry") as HTMLButtonElement),
    );
    expect(retry).toHaveBeenCalledOnce();
    await act(async () =>
      userEvent.setup().click(buttons.find((b) => b.textContent === "Approve") as HTMLButtonElement),
    );
    expect(vi.mocked(api.invoke).mock.calls[0]).toEqual([
      "session.approval.decide",
      expect.objectContaining({ requestSha256: "a".repeat(64), approvalId: "grant" }),
    ]);
  },
);
it.each(["minimal", "normal"] as const)("keeps downloads directly actionable in %s", async (detail) => {
  const state = fixture();
  state.items.push({
    ...tool("download"),
    name: "web_download",
    preview: JSON.stringify({
      download: {
        downloadId: "abcdef01-1234-4321-8123-0123456789ab",
        sessionId: "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
        callId: "download",
        name: "manual.txt",
        path: ".vera/downloads/abcdef01-1234-4321-8123-0123456789ab/manual.txt",
        sourceUrl: "https://example.com/manual.txt",
        finalUrl: "https://example.com/manual.txt",
        mime: "text/plain",
        bytes: 12,
        sha256: "a".repeat(64),
        createdAt: "2026-11-04T00:00:00Z",
      },
    }),
  });
  await render(state, detail);
  const download = container.querySelector("[data-download]");
  expect(download).not.toBeNull();
  expect(download?.closest("[hidden]")).toBeNull();
  await act(async () => userEvent.setup().click(download?.querySelector("button") as HTMLButtonElement));
  expect(vi.mocked(api.invoke)).toHaveBeenCalledWith("downloads.reveal", {
    downloadId: "abcdef01-1234-4321-8123-0123456789ab",
  });
});
it("normal never groups unknown or distinct turns and separates errors", async () => {
  const state = emptySessionState();
  state.items.push(tool("one", null), tool("two", null), tool("three", "t1"), tool("four", "t2"));
  await render(state, "normal");
  expect(container.querySelectorAll("[data-tool-group]")).toHaveLength(4);
});
it("shows a cut tool output as an excerpt and loads the full text on request", async () => {
  const full = "y".repeat(65536);
  vi.mocked(api.invoke).mockResolvedValue({ text: full });
  const state = fixture();
  state.items[1] = { ...tool("one"), preview: full.slice(0, 8192), truncated: { preview: 65536 } };
  await render(state, "verbose");
  for (const toggle of container.querySelectorAll<HTMLButtonElement>(".disclosure-toggle"))
    await act(async () => toggle.click());
  const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("button[data-show-full]")];
  expect(buttons().map((b) => b.textContent)).toEqual(["Show full output (64 KB)"]);
  expect(container.textContent).toContain(full.slice(0, 8192));
  expect(container.textContent).not.toContain(full);
  await act(async () => buttons()[0]?.click());
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith("session.item.detail", {
    sessionId: "session",
    itemId: "one",
    field: "preview",
  });
  expect(container.textContent).toContain(full);
  expect(buttons()).toHaveLength(0);
});

it("renders rate-limit errors with and without a Retry-After hint", async () => {
  const error = {
    type: "error",
    code: "PROVIDER",
    messageKey: "provider.rateLimit",
    retryable: false,
  } as const;
  const state = foldSessionEvents([error, { ...error, retryAfter: "12" }]);
  await render(state, "normal");
  expect([...container.querySelectorAll('[role="alert"]')].map((node) => node.textContent)).toEqual([
    "Provider rate limit.",
    "Provider rate limit. Retry after: 12.",
  ]);
});

it.each(["minimal", "normal", "verbose"] as const)(
  "keeps a single saved document search notice on the affected turn in %s detail",
  async (detail) => {
    const state = fixture();
    state.items.splice(
      2,
      0,
      {
        ...tool("partial"),
        name: "search_docs",
        documentSearch: {
          coverage: "partial",
          usage: { mode: "keyword", fallbackReason: "embedding-rebuild" },
        },
      },
      {
        ...tool("no-matches"),
        name: "search_docs",
        documentSearch: {
          coverage: "partial",
          usage: { mode: null, reason: "no-candidates" },
        },
      },
      {
        ...tool("timed-out"),
        name: "search_docs",
        documentSearch: {
          coverage: "partial",
          usage: { mode: "keyword", fallbackReason: "semantic-budget" },
        },
      },
      {
        ...tool("later-complete", "turn2"),
        name: "search_docs",
        documentSearch: {
          coverage: "complete",
          usage: { mode: null, reason: "no-candidates" },
        },
      },
    );
    state.items.push({
      ...tool("unavailable", "turn3"),
      name: "search_docs",
      documentSearch: {
        coverage: "unknown",
        usage: { mode: null, reason: "revision-conflict" },
      },
    });
    await render(state, detail);
    const notices = Array.from(container.querySelectorAll("[data-retrieval-notice]"));
    expect(notices.map((notice) => notice.getAttribute("data-retrieval-notice"))).toEqual(["turn1", "turn3"]);
    expect(notices[0]?.textContent).toMatch(/pending or excluded sources/i);
    expect(notices[0]?.textContent).toMatch(/keyword/i);
    expect(notices[0]?.textContent).toContain("semantic ranking took too long");
    expect(notices[1]?.textContent).toMatch(/unavailable/i);
  },
);

it("offers Continue after a turn stopped at its tool-call limit, and only then", async () => {
  const continueTurn = vi.fn();
  const state = fixture();
  const notice = () => container.querySelector("[data-turn-limit]");
  state.turns = [{ turnId: "turn1", steps: 1, stopReason: "limit", limit: "toolCalls" }];
  await render(state, "normal", vi.fn(), continueTurn);
  expect(notice()?.textContent).toContain("tool-call limit");
  await act(async () => container.querySelector<HTMLButtonElement>('[data-action="continue-turn"]')?.click());
  expect(continueTurn).toHaveBeenCalledTimes(1);
  await render(
    { ...state, turns: [{ turnId: "turn1", steps: 1, stopReason: "limit" }] },
    "normal",
    vi.fn(),
    continueTurn,
  );
  expect(notice()).toBeNull();
  await render({ ...state, activeTurnId: "turn2" }, "normal", vi.fn(), continueTurn);
  expect(notice()).toBeNull();
  await render(
    { ...state, turns: [...state.turns, { turnId: "turn2", steps: 1, stopReason: "end" }] },
    "normal",
    vi.fn(),
    continueTurn,
  );
  expect(notice()).toBeNull();
});

it("names the remedy when the model stops at its output limit twice in a row, and still offers Continue", async () => {
  const state = fixture();
  const notice = () => container.querySelector("[data-turn-limit]");
  const output = (turnId: string) => ({
    turnId,
    steps: 1,
    stopReason: "limit" as const,
    limit: "output" as const,
  });
  state.turns = [output("turn1")];
  await render(state, "normal", vi.fn(), vi.fn());
  expect(notice()?.textContent).toContain("Continue to finish the answer.");
  await render({ ...state, turns: [output("turn1"), output("turn2")] }, "normal", vi.fn(), vi.fn());
  expect(notice()?.textContent).toContain("Raise Maximum output in this model's settings under Providers");
  expect(container.querySelector('[data-action="continue-turn"]')).not.toBeNull();
  await render(
    {
      ...state,
      turns: [{ turnId: "turn1", steps: 1, stopReason: "limit", limit: "toolCalls" }, output("turn2")],
    },
    "normal",
    vi.fn(),
    vi.fn(),
  );
  expect(notice()?.textContent).toContain("Continue to finish the answer.");
});
it("counts the seconds beside Thinking… and starts again for the next reasoning", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  try {
    const state = { ...fixture(), activeTurnId: "turn2" };
    const status = () => container.querySelector("[data-reasoning-status]");
    const show = (reasoning: Record<string, string>, detail: "normal" | "verbose" = "normal") =>
      act(async () =>
        root.render(
          createElement(
            QueryClientProvider,
            { client },
            createElement(Transcript, { state, detail, reasoning, updates: {}, retry: vi.fn(), search: "" }),
          ),
        ),
      );
    await render(state, "normal");
    expect(status()?.textContent).toBe("Thinking… (0 s)");
    await act(async () => vi.advanceTimersByTime(61_000));
    expect(status()?.textContent).toBe("Thinking… (61 s)");
    expect(status()?.querySelector("[aria-hidden=true]")?.textContent).toBe("(61 s)");
    await show({ turn1: "Live reasoning", next: "More reasoning" });
    expect(status()?.textContent).toBe("Thinking… (0 s)");
    await show({ turn1: "Live reasoning", next: "More reasoning" }, "verbose");
    expect(status()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
it("names what a request refused by VERA's budget needs, and offers Compact now only with a history", async () => {
  const error = {
    kind: "error",
    id: "error-0",
    code: "CONTEXT_LIMIT",
    messageKey: "context.budget_exceeded",
    retryable: false,
  } as const;
  const figures = { neededTokens: 6400, inputBudgetTokens: 6144, contextWindow: 8192, earlierMessages: 0 };
  const advice = () => container.querySelector('[data-message-kind="error"] [role="alert"]:last-of-type');
  const compact = () => container.querySelector('[data-action="compact-session"]');
  const session = (items: SessionState["items"]) => ({ ...emptySessionState(), items });

  // The part VERA sends with every message is alone above the input budget: no message can fit.
  await render(session([{ ...error, params: { ...figures, fixedTokens: 6300 } }]), "normal");
  expect(advice()?.textContent).toBe(
    "This request needs about 6,400 tokens. The part VERA sends with every message (the system prompt, which includes WORKBENCH.md, and the tool definitions) needs 6,300 of them, more than the 6,144 tokens this model leaves for input (context window: 8,192). Set a larger context window for the custom model in Providers settings; a local model must also be loaded with that context.",
  );
  expect(compact()).toBeNull();
  // A fixed part that takes the whole budget leaves no room for any message either.
  await render(session([{ ...error, params: { ...figures, fixedTokens: 6144 } }]), "normal");
  expect(advice()?.textContent).toContain("Set a larger context window");

  // The fixed part fits and the request holds this one message: the message is what is too long.
  await render(session([{ ...error, params: { ...figures, fixedTokens: 3000 } }]), "normal");
  expect(advice()?.textContent).toBe(
    "This request needs about 6,400 tokens, 3,000 of them for the part VERA sends with every message (the system prompt, which includes WORKBENCH.md, and the tool definitions). This model leaves 6,144 tokens for input (context window: 8,192). Shorten the message or adjust the custom model context window in Providers settings.",
  );
  expect(compact()).toBeNull();

  // A budget below zero is shown as no room, and the figures follow the interface language.
  await render(
    session([{ ...error, params: { ...figures, fixedTokens: 6300, inputBudgetTokens: -120 } }]),
    "normal",
  );
  await act(async () => i18n.changeLanguage("de"));
  expect(advice()?.textContent).toContain("etwa 6.400 Tokens");
  expect(advice()?.textContent).toContain("mehr als die 0 Tokens");
  expect(advice()?.textContent).toContain("(Kontextfenster: 8.192)");

  // The model server refused a request that fitted VERA's budget: there are no figures to name.
  await render(
    {
      ...session([error]),
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        contextTokens: 5200,
        inputBudgetTokens: 22938,
        contextWindow: 32768,
        breakdown: { system: 2000, tools: 3100, user: 100 },
      },
    },
    "normal",
  );
  expect(advice()?.textContent).toBe(
    "Reduce the input or adjust the custom model context window in Providers settings. The full transcript is retained.",
  );
  expect(compact()).toBeNull();

  // The refused request held earlier messages: the general advice applies, without figures, and so does Compact now.
  const general =
    "Reduce the input or adjust the custom model context window in Providers settings. The full transcript is retained.";
  const history = { ...error, params: { ...figures, fixedTokens: 3000, earlierMessages: 4 } };
  await render({ ...fixture(), items: [...fixture().items, history] }, "normal");
  expect(advice()?.textContent).toBe(general);
  expect(compact()).not.toBeNull();

  // A tool call alone, with no reply yet, is already something to summarize.
  const tool = fixture().items.find((item) => item.kind === "tool");
  if (!tool) throw new Error("the fixture holds a tool call");
  await render(session([tool, history]), "normal");
  expect(compact()).not.toBeNull();

  // Each refusal keeps its own figures; only the latest one offers Compact now.
  await render(
    session([{ ...error, params: { ...figures, fixedTokens: 6300 } }, tool, { ...history, id: "error-1" }]),
    "normal",
  );
  const rows = [...container.querySelectorAll('[data-message-kind="error"]')];
  expect(rows[0]?.textContent).toContain("needs 6,300 of them");
  expect(rows[0]?.querySelector('[data-action="compact-session"]')).toBeNull();
  expect(rows[1]?.textContent).toContain("Reduce the input");
  expect(rows[1]?.textContent).not.toContain("6,400");
  expect(rows[1]?.querySelector('[data-action="compact-session"]')).not.toBeNull();
});

it.each(["minimal", "normal", "verbose"] as const)(
  "marks at %s detail where earlier messages were summarized (REQ-UX-1d5e9dc1)",
  async (detail) => {
    await render({ ...fixture(), compactedAfter: ["one", "a"] }, detail);
    const rows = [...container.querySelectorAll<HTMLElement>(".transcript-content > *")];
    const marks = rows.filter((row) => row.hasAttribute("data-compacted"));
    expect(marks.map((mark) => mark.textContent)).toEqual([
      "VERA summarized earlier messages to fit the model’s context.",
      "VERA summarized earlier messages to fit the model’s context.",
    ]);
    const answer = rows.findIndex((row) => row.textContent?.includes("Answer"));
    expect(rows.indexOf(marks[0] as HTMLElement)).toBeLessThan(answer);
    expect(rows.indexOf(marks[1] as HTMLElement)).toBe(answer + 1);
  },
);
