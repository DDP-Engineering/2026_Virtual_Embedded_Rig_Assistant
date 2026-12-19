import { existsSync } from "node:fs";
import { createMaskingResolver, scrub } from "@vera/core";
import { emptySessionState, eventEnvelopeSchema, sessionStateSchema, workbenchSchema } from "@vera/shared";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import * as sessionOutput from "./events.js";

let createEventEmitter: typeof import("./events.js").createEventEmitter;
let createDeltaCoalescer: typeof import("./events.js").createDeltaCoalescer;
beforeAll(async () => {
  expect(existsSync(new URL("./events.ts", import.meta.url)), "event emitter and coalescer exist").toBe(true);
  ({ createEventEmitter, createDeltaCoalescer } = await import("./events.js"));
});
afterEach(() => vi.useRealTimers());
it("scrubs nested Plan feedback in snapshots and every feedback event without changing identities", () => {
  const state = emptySessionState();
  const comment = {
    id: "on",
    text: "sensitive",
    target: {
      revision: 1,
      stepIndex: 0,
      stepText: "sensitive",
      range: { start: 0, end: 9, quote: "sensitive" },
    },
  };
  const review = {
    id: "error",
    expectedPlanRevision: 1,
    expectedFeedbackRevision: 1,
    plan: [{ id: "sensitive", text: "sensitive", status: "pending" as const }],
    comments: [comment],
    turnId: "on",
    messageId: "error",
    submittedAt: "2026-11-19T00:00:00.000Z",
    stopReason: null,
  };
  state.planComments = [{ ...comment, stale: true }];
  state.planReviews = [review];
  const redact = (text: string) => scrub(text, ["sensitive", "on", "error", "pending"]);
  const output = sessionOutput.sanitizeSessionSnapshot(state, redact);
  expect(output.planComments[0]).toMatchObject({
    id: "on",
    text: "[REDACTED]",
    stale: true,
    target: { ...comment.target, stepText: "[REDACTED]", range: { start: 0, end: 9, quote: "[REDACTED]" } },
  });
  expect(output.planReviews[0]).toMatchObject({
    id: "error",
    turnId: "on",
    messageId: "error",
    plan: [{ id: "[REDACTED]", text: "[REDACTED]", status: "pending" }],
  });
  expect(sessionStateSchema.parse(output)).toEqual(output);
  for (const event of [
    { type: "plan.comments.saved", comments: [comment] },
    { type: "plan.review.submitted", review },
    { type: "plan.review.restored", reviewId: "error", expectedFeedbackRevision: 2, comments: [comment] },
  ]) {
    const envelope = eventEnvelopeSchema.parse({
      topic: "session",
      id: "ses_00000000000000000000000001",
      seq: 3,
      event,
    });
    const sanitized = sessionOutput.sanitizeEvent(envelope, redact);
    expect(JSON.stringify(sanitized)).not.toContain("sensitive");
    expect(eventEnvelopeSchema.parse(sanitized)).toEqual(sanitized);
  }
  expect(state.planComments[0]?.text).toBe("sensitive");
});
it("transports ingest progress and redacts document paths while preserving status/hash/reason", () => {
  const send = vi.fn();
  const emit = createEventEmitter(
    () => ({ isDestroyed: () => false, send }),
    (text) => text.replaceAll("secret", "[REDACTED]"),
  );
  const document = {
    id: 1,
    path: "docs/secret.pdf",
    kind: "pdf" as const,
    sha256: "a".repeat(64),
    bytes: 5,
    mtime: "2026-10-12T00:00:00.000Z",
    pages: null,
    status: "unsupported" as const,
    error: "SIZE_LIMIT" as const,
    indexedAt: null,
  };
  emit({
    topic: "workbench",
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    event: { type: "index.document", path: document.path, document },
  });
  emit({
    topic: "workbench",
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    event: { type: "index.progress", pending: 0, done: 1, failed: 0 },
  });
  expect(send.mock.calls[0]?.[1].event.document).toEqual({ ...document, path: "docs/[REDACTED].pdf" });
  expect(send.mock.calls[0]?.[1].event.path).toBe("docs/[REDACTED].pdf");
  expect(send.mock.calls[1]?.[1].event).toEqual({ type: "index.progress", pending: 0, done: 1, failed: 0 });
  // REQ-FUNC-9a05625c: the count guard's folder paths are redacted like document paths.
  for (const guard of [{ files: 12, limit: 10, folders: [{ path: "docs/secret", files: 12 }] }, null])
    emit({ topic: "workbench", id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", event: { type: "index.guard", guard } });
  expect(send.mock.calls[2]?.[1].event.guard).toEqual({
    files: 12,
    limit: 10,
    folders: [{ path: "docs/[REDACTED]", files: 12 }],
  });
  expect(send.mock.calls[3]?.[1].event).toEqual({ type: "index.guard", guard: null });
  const workbenchId = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const status = {
    workbenchId,
    indexLease: 42,
    revision: 7,
    state: "count-guard" as const,
    searchable: 5,
    progress: null,
    volume: { files: 12, bytes: 100 },
    guard: { files: 12, limit: 10, folders: [{ path: "docs/secret", files: 12 }] },
  };
  emit({ topic: "workbench", id: workbenchId, event: { type: "index.status", status } });
  expect(send.mock.calls[4]?.[1].event).toEqual({
    type: "index.status",
    status: {
      ...status,
      guard: { ...status.guard, folders: [{ path: "docs/[REDACTED]", files: 12 }] },
    },
  });

  for (const call of send.mock.calls) expect(eventEnvelopeSchema.safeParse(call[1]).success).toBe(true);
});
it("emits a terminal output notification without treating it as a workbench configuration", () => {
  const send = vi.fn();
  const emit = sessionOutput.createEventEmitter(
    () => ({ isDestroyed: () => false, send }),
    () => {
      throw Error("A terminal output notification only carries routing identities");
    },
  );
  const event = {
    topic: "workbench",
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    event: { type: "terminal.output.changed", id: "00000000-0000-4000-8000-000000000001" },
  } as const;
  expect(emit(event)).toBe(true);
  expect(send).toHaveBeenCalledExactlyOnceWith("vera:event", event);
});

// REQ-FUNC-2e8a54c7 REQ-DATA-d968385c
it("keeps Plan snapshot and replay schemas valid when late redaction expands 200-character text", () => {
  const state = emptySessionState();
  state.todos = [{ text: "x".repeat(200), status: "done" }];
  const redact = (text: string) => scrub(text, ["x"]);
  const output = sessionOutput.sanitizeSessionSnapshot(state, redact);
  expect(output.todos[0]?.text.length).toBeLessThanOrEqual(200);
  expect(sessionStateSchema.safeParse(output).success).toBe(true);
  const send = vi.fn();
  const emit = createEventEmitter(() => ({ isDestroyed: () => false, send }), redact);
  expect(() =>
    emit({
      topic: "session",
      id: "ses_00000000000000000000000001",
      seq: 5,
      event: { type: "todo.updated", items: state.todos },
    }),
  ).not.toThrow();
  expect(send.mock.calls[0]?.[1].event.items).toEqual(output.todos);
});
// REQ-FUNC-2e8a54c7 REQ-DATA-d968385c
it("redacts todo IDs and bounds snapshot/replay text when a secret becomes known after persistence", () => {
  const state = emptySessionState();
  state.todos = [{ id: "later-private-key", text: "x".repeat(200), status: "pending" }];
  const original = structuredClone(state.todos);
  const secrets: string[] = [];
  const redact = (text: string) => scrub(text, secrets);
  expect(sessionOutput.sanitizeSessionSnapshot(state, redact).todos).toEqual(original);
  // Stored fields can precede credential registration; both output boundaries must use current secrets.
  secrets.push("later-private-key", "x", "pending");
  const output = sessionOutput.sanitizeSessionSnapshot(state, redact);
  expect(JSON.stringify(output.todos)).not.toContain("later-private-key");
  expect(output.todos[0]?.text).not.toContain("x");
  expect(output.todos[0]?.text.length).toBeLessThanOrEqual(200);
  expect(sessionStateSchema.safeParse(output).success).toBe(true);
  const send = vi.fn();
  const emit = createEventEmitter(() => ({ isDestroyed: () => false, send }), redact);
  expect(
    emit({
      topic: "session",
      id: "ses_00000000000000000000000001",
      seq: 4,
      event: { type: "todo.updated", items: original },
    }),
  ).toBe(true);
  const envelope = send.mock.calls[0]?.[1];
  expect(eventEnvelopeSchema.safeParse(envelope).success).toBe(true);
  expect(envelope.event.items).toEqual(output.todos);
  expect(envelope).toMatchObject({
    topic: "session",
    id: "ses_00000000000000000000000001",
    seq: 4,
    event: { type: "todo.updated", items: [{ id: "[REDACTED]", status: "pending" }] },
  });
  expect(state.todos).toEqual(original);
});
it("scrubs get/list session user fields without altering schema identities", () => {
  const privateKey = "fake-session-output-private";
  const redact = (text: string) => scrub(text, [privateKey, "assistant", "ask", "type"]);
  const state = emptySessionState();
  state.title = privateKey;
  state.items.push({
    kind: "assistant",
    id: "m",
    turnId: "t",
    text: privateKey,
    streaming: false,
    citations: [{ ref: `${privateKey}#L1-L1`, valid: false }],
  });
  state.items.push({
    kind: "tool",
    id: "c",
    turnId: "t",
    name: "read",
    args: { [privateKey]: privateKey },
    status: "ok",
    summary: privateKey,
  });
  expect(typeof sessionOutput.sanitizeSessionSnapshot).toBe("function");
  const output = sessionOutput.sanitizeSessionSnapshot(state, redact);
  expect(JSON.stringify(output)).not.toContain(privateKey);
  expect(output).toMatchObject({
    mode: "ask",
    items: [
      { kind: "assistant", id: "m" },
      { kind: "tool", id: "c" },
    ],
  });
  expect(state.title).toBe(privateKey);
});
// REQ-FUNC-2b462360 (PERF-05: one scrub pass, no full snapshot clone)
it("scrubs every user string of a snapshot in one pass without deep-cloning it", () => {
  const privateKey = "fake-snapshot-private";
  const redact = (text: string) => scrub(text, [privateKey]);
  const state = emptySessionState();
  state.title = privateKey;
  state.modelRef = `openai/${privateKey}`;
  state.items.push(
    { kind: "user", id: "u", text: privateKey },
    {
      kind: "assistant",
      id: "m",
      turnId: "t",
      text: privateKey,
      streaming: false,
      citations: [{ ref: `${privateKey}#L1-L1`, valid: true }],
    },
    {
      kind: "tool",
      id: "c",
      turnId: "t",
      name: privateKey,
      args: { nested: [{ [privateKey]: privateKey }] },
      status: "ok",
      summary: privateKey,
      preview: privateKey,
    },
  );
  state.changes = [{ changeId: 1, path: `src/${privateKey}.c`, added: 1, removed: 0 }];
  state.artifacts = [{ artifactId: "a", name: privateKey, bytes: 1 }];
  state.todos = [{ id: privateKey, text: privateKey, status: "pending" }];
  const before = structuredClone(state);
  const clone = vi.spyOn(globalThis, "structuredClone");
  const output = sessionOutput.sanitizeSessionSnapshot(state, redact);
  expect(clone).not.toHaveBeenCalled();
  clone.mockRestore();
  expect(JSON.stringify(output)).not.toContain(privateKey);
  expect(output.items.map((item) => item.kind)).toEqual(["user", "assistant", "tool"]);
  expect(state).toEqual(before);
});
it("keeps session protocol fields and bounded titles when redaction expands short secrets", () => {
  const send = vi.fn();
  const emit = createEventEmitter(
    () => ({ isDestroyed: () => false, send }),
    (text) => scrub(text, ["x", "type", "ask"]),
  );
  expect(
    emit({
      topic: "session",
      id: "ses_00000000000000000000000001",
      seq: 1,
      event: { type: "session.updated", title: "x".repeat(60), mode: "ask", status: "idle" },
    }),
  ).toBe(true);
  expect(send.mock.calls[0]?.[1].event).toMatchObject({
    type: "session.updated",
    mode: "ask",
    status: "idle",
  });
  expect(send.mock.calls[0]?.[1].event.title.length).toBeLessThanOrEqual(60);
});
it("emits validated envelopes only to a live target", () => {
  const send = vi.fn();
  let dead = false;
  const emit = createEventEmitter(() => ({ isDestroyed: () => dead, send }));
  const envelope = {
    topic: "app" as const,
    id: "app" as const,
    seq: 2,
    event: { type: "settings.changed" as const },
  };
  expect(emit(envelope)).toBe(true);
  expect(send).toHaveBeenCalledExactlyOnceWith("vera:event", envelope);
  dead = true;
  expect(emit(envelope)).toBe(false);
  expect(createEventEmitter(() => undefined)(envelope)).toBe(false);
  expect(() => emit({ ...envelope, seq: -1 })).toThrow();
});
it("scrubs event user text while short secrets preserve protocol fields and discriminants", () => {
  const privateKey = "fake-event-private-WP08";
  const config = workbenchSchema.parse({
    format: 1,
    id: "wb_01J00000000000000000000000",
    name: `Board ${privateKey}`,
    description: privateKey,
    docs: { include: [`docs/${privateKey}/**`] },
    agent: {
      permission_mode: "ask",
      model: "provider/model",
      allowed_commands: ["npm test", `npm ${privateKey}`],
    },
    chat: { detail: "minimal", extension: privateKey },
    interface: {
      right_panel_tabs: ["context", "terminal"],
      file_open_mode: "preview",
      extension: privateKey,
    },
    [privateKey]: { detail: privateKey },
  });
  for (const short of [
    "t",
    "type",
    "config",
    "warnings",
    "name",
    "/",
    "ask",
    "UNKNOWN_KEY",
    "chat",
    "detail",
    "minimal",
    "interface",
    "right_panel_tabs",
    "file_open_mode",
    "preview",
    "context",
    "terminal",
  ]) {
    const send = vi.fn();
    const emit = createEventEmitter(
      () => ({ isDestroyed: () => false, send }),
      (text) => scrub(text, [short, privateKey]),
    );
    expect(emit({ topic: "app", id: "app", event: { type: "settings.changed" } })).toBe(true);
    for (const event of [
      {
        type: "config.changed" as const,
        config,
        warnings: [{ code: "UNKNOWN_KEY" as const, path: privateKey }],
      },
      {
        type: "opened" as const,
        workbench: { config, indexLease: 1, folder: `/data/${privateKey}`, readOnly: false, warnings: [] },
      },
    ])
      expect(emit({ topic: "workbench", id: config.id, event })).toBe(true);
    for (const [, envelope] of send.mock.calls) {
      expect(eventEnvelopeSchema.safeParse(envelope).success).toBe(true);
      expect(JSON.stringify(envelope)).not.toContain(privateKey);
    }
    expect(send.mock.calls[1]?.[1].event.config.chat.detail).toBe("minimal");
    expect(send.mock.calls[1]?.[1].event.config.interface.right_panel_tabs).toEqual(["context", "terminal"]);
    expect(send.mock.calls[1]?.[1].event.config.interface.file_open_mode).toBe("preview");
    expect(send.mock.calls[0]?.[1]).toEqual({ topic: "app", id: "app", event: { type: "settings.changed" } });
  }
});
it("merges keyed deltas at 50ms with first-key order and isolates streams", () => {
  vi.useFakeTimers();
  type Delta = { stream: string; message: string; text: string; seq: number };
  const send = vi.fn<(delta: Delta) => void>();
  const queue = createDeltaCoalescer<Delta>({
    key: (value) => JSON.stringify([value.stream, value.message]),
    merge: (previous, next) => ({ ...next, text: previous.text + next.text }),
    emit: send,
  });
  queue.push({ stream: "a", message: "m", text: "hel", seq: 1 });
  queue.push({ stream: "b", message: "m", text: "other", seq: 1 });
  vi.advanceTimersByTime(49);
  queue.push({ stream: "a", message: "m", text: "lo", seq: 2 });
  expect(send).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(send.mock.calls).toEqual([
    [{ stream: "a", message: "m", text: "hello", seq: 2 }],
    [{ stream: "b", message: "m", text: "other", seq: 1 }],
  ]);
  queue.push({ stream: "a", message: "m", text: "!", seq: 3 });
  vi.advanceTimersByTime(50);
  expect(send).toHaveBeenCalledTimes(3);
  queue.dispose();
  expect(vi.getTimerCount()).toBe(0);
});
it("keeps delivering a timed batch when one delta cannot be emitted, and reports it", () => {
  vi.useFakeTimers();
  const output: string[] = [];
  const failed = vi.fn();
  const queue = createDeltaCoalescer<{ id: string; value: string }>({
    key: (value) => value.id,
    merge: (_previous, next) => next,
    emit: (value) => {
      if (value.id === "bad") throw Error("invalid envelope");
      output.push(value.value);
    },
    failed,
  });
  queue.push({ id: "bad", value: "x" });
  queue.push({ id: "good", value: "kept" });
  // Before the guard the throw escaped the timer as an uncaught exception and dropped "kept".
  expect(() => vi.advanceTimersByTime(50)).not.toThrow();
  expect(output).toEqual(["kept"]);
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: "invalid envelope" }));
  queue.dispose();
});
it("retains latest tool update, flushes before terminal and cancels on dispose", () => {
  vi.useFakeTimers();
  const output: string[] = [];
  const queue = createDeltaCoalescer<{ id: string; value: string }>({
    key: (value) => value.id,
    merge: (_previous, next) => next,
    emit: (value) => output.push(value.value),
  });
  queue.push({ id: "tool", value: "working" });
  queue.push({ id: "tool", value: "done" });
  queue.flush();
  output.push("terminal");
  expect(output).toEqual(["done", "terminal"]);
  expect(vi.getTimerCount()).toBe(0);
  queue.push({ id: "tool", value: "discard" });
  queue.dispose();
  queue.push({ id: "tool", value: "after disposal" });
  vi.advanceTimersByTime(100);
  expect(output).toEqual(["done", "terminal"]);
});
// REQ-SEC-cf3aa5a4 REQ-UX-9744e270
it("redacts known credentials from program approval payloads in events and snapshots", () => {
  const redact = (text: string) => scrub(text, ["s3cr"]);
  const program = {
    pluginId: "esp32-efuse",
    trial: false,
    program: "espefuse",
    programVersion: "5.1.0",
    executable: "/home/s3cr/espefuse",
    args: ["--token=s3cr", "burn-key", "k"],
    cwd: "s3cr",
    risk: "irreversible" as const,
    confirm: "burn-key",
    notes: ["Uses s3cr."],
    files: [{ arg: 2, path: "s3cr/key.bin", sha256: "b".repeat(64) }],
    directories: [{ arg: 1, path: "/outside/s3cr" }],
  };
  const requested = {
    type: "approval.requested" as const,
    approvalId: "a",
    callId: "c",
    requestSha256: "a".repeat(64),
    tool: "run_program" as const,
    path: "espefuse",
    diff: "",
    bytes: 0,
    program,
  };
  const event = sessionOutput.sanitizeEvent(
    { topic: "session", id: `ses_${"0".repeat(26)}`, event: requested },
    redact,
  ).event as typeof requested;
  const completed = sessionOutput.sanitizeEvent(
    {
      topic: "session",
      id: `ses_${"0".repeat(26)}`,
      event: { type: "tool.done", callId: "c", ok: true, summary: "done", durationMs: 1, program },
    },
    redact,
  ).event;
  expect(JSON.stringify(completed)).not.toContain("s3cr");
  expect(completed).toMatchObject({ program: { directories: [{ arg: 1, path: "/outside/[REDACTED]" }] } });
  const state = sessionOutput.sanitizeSessionSnapshot(
    {
      ...emptySessionState(),
      approvals: [{ ...requested, type: undefined, decision: null }].map(({ type: _, ...a }) => a),
    },
    redact,
  );
  for (const output of [event.program, state.approvals[0]?.program]) {
    expect(JSON.stringify(output)).not.toContain("s3cr");
    expect(output).toMatchObject({
      confirm: "burn-key",
      risk: "irreversible",
      args: ["--token=[REDACTED]", "burn-key", "k"],
    });
  }
  expect(sessionStateSchema.safeParse(state).success).toBe(true);
});
// REQ-FUNC-a8ca0721
it("bounds the renderer snapshot after scrubbing, so no part of a secret survives the cut", () => {
  const privateKey = "fake-bounded-private-key";
  const redact = (text: string) => scrub(text, [privateKey]);
  const state = emptySessionState();
  const preview = `${"a".repeat(8185)}${privateKey}${"b".repeat(60000)}`;
  state.items.push(
    { kind: "tool", id: "big", turnId: null, name: "read", args: {}, status: "ok", preview },
    { kind: "tool", id: "small", turnId: null, name: "read", args: {}, status: "ok", preview: "ok" },
  );
  const output = sessionStateSchema.parse(sessionOutput.rendererSessionSnapshot(state, redact));
  const [big, small] = output.items;
  const scrubbed = redact(preview);
  expect(big).toMatchObject({ preview: scrubbed.slice(0, 8192), truncated: { preview: scrubbed.length } });
  expect(JSON.stringify(output)).not.toContain(privateKey.slice(0, 7));
  expect(small).toEqual(state.items[1]);
  expect(state.items[0]).toMatchObject({ preview });
});
it("sends large session events to the renderer bounded", () => {
  const send = vi.fn();
  const emit = createEventEmitter(
    () => ({ isDestroyed: () => false, send }),
    (text) => text,
  );
  const event = {
    type: "tool.done",
    callId: "c",
    ok: true,
    summary: "s",
    preview: "x".repeat(20000),
    durationMs: 1,
  };
  emit({ topic: "session", id: "ses_00000000000000000000000001", seq: 3, event } as never);
  expect(send.mock.calls[0]?.[1]).toMatchObject({
    seq: 3,
    event: { preview: "x".repeat(8192), truncated: { preview: 20000 } },
  });
});

it("keeps original document search metadata in live events and restored items after redaction", () => {
  const state = emptySessionState();
  const documentSearch = { coverage: "partial", usage: { mode: "keyword" } } as const;
  const summary = JSON.stringify({ ...documentSearch, results: [{ snippet: "fake-search-secret" }] });
  const redact = (text: string) => scrub(text, ["usage", "partial", "keyword", "fake-search-secret"]);
  const send = vi.fn();
  const emit = createEventEmitter(() => ({ isDestroyed: () => false, send }), redact);
  emit({
    topic: "session",
    id: "ses_00000000000000000000000001",
    event: { type: "tool.done", callId: "call", ok: true, summary, durationMs: 1, documentSearch },
  });
  expect(send.mock.calls[0]?.[1].event.documentSearch).toEqual(documentSearch);
  expect(send.mock.calls[0]?.[1].event.summary).not.toContain("fake-search-secret");
  state.items.push({
    kind: "tool",
    id: "call",
    turnId: null,
    name: "search_docs",
    args: {},
    status: "ok",
    summary,
    documentSearch,
  });
  const snapshot = sessionStateSchema.parse(sessionOutput.rendererSessionSnapshot(state, redact));
  expect(snapshot.items[0]).toMatchObject({ documentSearch, summary: redact(summary) });
});

it("keeps validated privacy protocol choices when a stored secret equals an enum spelling", () => {
  const send = vi.fn();
  const emit = createEventEmitter(
    () => ({ isDestroyed: () => false, send }),
    (text) => scrub(text, ["on", "off", "default"]),
  );
  const config = workbenchSchema.parse({
    format: 1,
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    name: "Privacy",
    privacy: { mask: { display: "on", runs: "off", agent: "default" } },
  });
  expect(() =>
    emit({ topic: "workbench", id: config.id, event: { type: "config.changed", config, warnings: [] } }),
  ).not.toThrow();
  expect(send.mock.calls[0]?.[1].event.config.privacy).toEqual(config.privacy);
});

it("keeps safe retry hints in live and restored rate errors", () => {
  const error = {
    type: "error",
    code: "PROVIDER",
    messageKey: "provider.rateLimit",
    retryable: false,
    retryAfter: "12",
  } as const;
  const envelope = { topic: "session", id: "session-1", event: error } as const;
  const identity = (text: string) => text;
  const redact = (text: string) => scrub(text, ["12"]);
  const live = sessionOutput.sanitizeEvent(envelope, identity);
  expect(live).toMatchObject({ event: { retryAfter: "12" } });
  expect(sessionOutput.sanitizeEvent(envelope, identity, redact)).not.toHaveProperty("event.retryAfter");
  const state = emptySessionState();
  const { type: _, ...fields } = error;
  state.items.push({ kind: "error", id: "error-0", ...fields });
  expect(sessionOutput.sanitizeSessionSnapshot(state, identity).items[0]).toHaveProperty("retryAfter", "12");
  expect(
    sessionOutput.rendererSessionSnapshot(state, identity, identity, redact).items[0],
  ).not.toHaveProperty("retryAfter");
});

it("scrubs credential material from the scoped OpenAI limit app event before sending", () => {
  const secret = "fictional-model-shaped-credential";
  const send = vi.fn();
  const emit = createEventEmitter(
    () => ({ isDestroyed: () => false, send }),
    (text) => scrub(text, [secret]),
  );
  const event = { type: "provider.openaiRateLimits.changed" as const, modelRef: `openai/${secret}` };
  const envelope = { topic: "app" as const, id: "app" as const, event };
  expect(emit(envelope)).toBe(true);
  expect(send).toHaveBeenCalledExactlyOnceWith("vera:event", {
    ...envelope,
    event: { ...event, modelRef: "openai/[REDACTED]" },
  });
});

it("masks a whole session with one masking decision and the same output as one decision per string (V2)", () => {
  const secret = "fake-v2-masking-secret";
  const redact = (text: string) => scrub(text, [secret]);
  const state = emptySessionState();
  state.title = `title ${secret}`;
  for (let index = 0; index < 2500; index++)
    state.items.push(
      index % 2
        ? { kind: "user", id: `u${index}`, text: `ask ${index} ${secret}` }
        : {
            kind: "tool",
            id: `t${index}`,
            turnId: null,
            name: "read",
            args: { path: secret },
            status: "ok",
            preview: `${secret} ${index}`,
          },
    );
  for (const agent of [true, false]) {
    const settings = vi.fn(() => ({ privacy: { mask: { agent } } }) as never);
    const maskingFor = createMaskingResolver(settings);
    const perString = (text: string) => (maskingFor({}, "agent") ? redact(text) : text);
    const expected = sessionOutput.rendererSessionSnapshot(state, perString);
    settings.mockClear();
    const content = sessionOutput.sessionMasker(() => maskingFor({}, "agent"), redact);
    const output = sessionOutput.rendererSessionSnapshot(state, content);
    expect(settings).toHaveBeenCalledTimes(1);
    expect(output).toEqual(expected);
    expect(JSON.stringify(output).includes(secret)).toBe(!agent);
  }
});
