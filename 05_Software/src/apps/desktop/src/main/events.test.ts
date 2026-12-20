import { existsSync } from "node:fs";
import { emptySessionState, eventEnvelopeSchema, sessionStateSchema } from "@vera/shared";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import * as sessionOutput from "./events.js";

let createEventEmitter: typeof import("./events.js").createEventEmitter;
let createDeltaCoalescer: typeof import("./events.js").createDeltaCoalescer;
beforeAll(async () => {
  expect(existsSync(new URL("./events.ts", import.meta.url)), "event emitter and coalescer exist").toBe(true);
  ({ createEventEmitter, createDeltaCoalescer } = await import("./events.js"));
});
afterEach(() => vi.useRealTimers());
it("keeps nested Plan feedback verbatim in snapshots and every feedback event", () => {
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
  const output = sessionOutput.mapSessionImages(state);
  expect(output.planComments).toEqual(state.planComments);
  expect(output.planReviews).toEqual(state.planReviews);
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
    const projected = sessionOutput.rendererEvent(envelope);
    expect(projected).toEqual(envelope);
    expect(eventEnvelopeSchema.parse(projected)).toEqual(projected);
  }
  expect(state.planComments[0]?.text).toBe("sensitive");
});
it("transports ingest progress and document paths as they are, with status/hash/reason", () => {
  const send = vi.fn();
  const emit = createEventEmitter(() => ({ isDestroyed: () => false, send }));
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
  expect(send.mock.calls[0]?.[1].event.document).toEqual(document);
  expect(send.mock.calls[0]?.[1].event.path).toBe("docs/secret.pdf");
  expect(send.mock.calls[1]?.[1].event).toEqual({ type: "index.progress", pending: 0, done: 1, failed: 0 });
  // REQ-FUNC-9a05625c: the count guard reaches the renderer with its folder paths.
  for (const guard of [{ files: 12, limit: 10, folders: [{ path: "docs/secret", files: 12 }] }, null])
    emit({ topic: "workbench", id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", event: { type: "index.guard", guard } });
  expect(send.mock.calls[2]?.[1].event.guard).toEqual({
    files: 12,
    limit: 10,
    folders: [{ path: "docs/secret", files: 12 }],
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
  expect(send.mock.calls[4]?.[1].event).toEqual({ type: "index.status", status });

  for (const call of send.mock.calls) expect(eventEnvelopeSchema.safeParse(call[1]).success).toBe(true);
});
it("emits a terminal output notification as it is", () => {
  const send = vi.fn();
  const emit = sessionOutput.createEventEmitter(() => ({ isDestroyed: () => false, send }));
  const event = {
    topic: "workbench",
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    event: { type: "terminal.output.changed", id: "00000000-0000-4000-8000-000000000001" },
  } as const;
  expect(emit(event)).toBe(true);
  expect(send).toHaveBeenCalledExactlyOnceWith("vera:event", event);
});

it("keeps get/list session user fields verbatim", () => {
  const privateKey = "fake-session-output-private";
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
  const output = sessionOutput.mapSessionImages(state);
  expect(output).toEqual(state);
  expect(sessionStateSchema.parse(output)).toEqual(output);
});
// REQ-FUNC-2b462360 (PERF-05: one pass, no full snapshot clone)
it("builds the renderer snapshot in one pass without deep-cloning it, mapping only message images", () => {
  const privateKey = "fake-snapshot-private";
  const state = emptySessionState();
  state.title = privateKey;
  state.modelRef = `openai/${privateKey}`;
  state.items.push(
    { kind: "user", id: "u", text: privateKey, images: ["image-a.png"] },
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
  const output = sessionOutput.mapSessionImages(state, (path) => `identity:${path}`);
  expect(clone).not.toHaveBeenCalled();
  clone.mockRestore();
  expect(output).toEqual({
    ...before,
    items: [{ ...before.items[0], images: ["identity:image-a.png"] }, ...before.items.slice(1)],
  });
  // Unchanged parts are shared with the input, which is never written to.
  expect(output.items[1]).toBe(state.items[1]);
  expect(output.items[2]).toBe(state.items[2]);
  expect(output.todos).toBe(state.todos);
  expect(state).toEqual(before);
});
it("passes session events through unchanged, mapping only message images", () => {
  const send = vi.fn();
  const emit = createEventEmitter(() => ({ isDestroyed: () => false, send }));
  const envelope = {
    topic: "session" as const,
    id: "ses_00000000000000000000000001",
    seq: 1,
    event: {
      type: "session.updated" as const,
      title: "x".repeat(60),
      mode: "ask" as const,
      status: "idle" as const,
    },
  };
  expect(emit(envelope)).toBe(true);
  expect(send).toHaveBeenCalledExactlyOnceWith("vera:event", envelope);
  const user = {
    topic: "session" as const,
    id: "ses_00000000000000000000000001",
    event: { type: "message.user" as const, messageId: "m", text: "x ask", images: ["image-a.png"] },
  };
  expect(sessionOutput.rendererEvent(user, (path) => `identity:${path}`)).toEqual({
    ...user,
    event: { ...user.event, images: ["identity:image-a.png"] },
  });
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
it("keeps program approval payloads verbatim in events and snapshots", () => {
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
  const event = sessionOutput.rendererEvent({
    topic: "session",
    id: `ses_${"0".repeat(26)}`,
    event: requested,
  }).event as typeof requested;
  const completed = sessionOutput.rendererEvent({
    topic: "session",
    id: `ses_${"0".repeat(26)}`,
    event: { type: "tool.done", callId: "c", ok: true, summary: "done", durationMs: 1, program },
  }).event;
  expect(completed).toMatchObject({ program });
  const state = sessionOutput.mapSessionImages({
    ...emptySessionState(),
    approvals: [{ ...requested, type: undefined, decision: null }].map(({ type: _, ...a }) => a),
  });
  for (const output of [event.program, state.approvals[0]?.program]) expect(output).toEqual(program);
  expect(sessionStateSchema.safeParse(state).success).toBe(true);
});
// REQ-FUNC-a8ca0721
it("bounds the renderer snapshot and keeps small items as they are", () => {
  const privateKey = "fake-bounded-private-key";
  const state = emptySessionState();
  const preview = `${"a".repeat(8185)}${privateKey}${"b".repeat(60000)}`;
  state.items.push(
    { kind: "tool", id: "big", turnId: null, name: "read", args: {}, status: "ok", preview },
    { kind: "tool", id: "small", turnId: null, name: "read", args: {}, status: "ok", preview: "ok" },
  );
  const output = sessionStateSchema.parse(sessionOutput.rendererSessionSnapshot(state));
  const [big, small] = output.items;
  expect(big).toMatchObject({ preview: preview.slice(0, 8192), truncated: { preview: preview.length } });
  expect(small).toEqual(state.items[1]);
  expect(state.items[0]).toMatchObject({ preview });
});
it("sends large session events to the renderer bounded", () => {
  const send = vi.fn();
  const emit = createEventEmitter(() => ({ isDestroyed: () => false, send }));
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

it("keeps document search metadata and summaries verbatim in live events and restored items", () => {
  const state = emptySessionState();
  const documentSearch = { coverage: "partial", usage: { mode: "keyword" } } as const;
  const summary = JSON.stringify({ ...documentSearch, results: [{ snippet: "fake-search-secret" }] });
  const send = vi.fn();
  const emit = createEventEmitter(() => ({ isDestroyed: () => false, send }));
  emit({
    topic: "session",
    id: "ses_00000000000000000000000001",
    event: { type: "tool.done", callId: "call", ok: true, summary, durationMs: 1, documentSearch },
  });
  expect(send.mock.calls[0]?.[1].event).toMatchObject({ documentSearch, summary });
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
  const snapshot = sessionStateSchema.parse(sessionOutput.rendererSessionSnapshot(state));
  expect(snapshot.items[0]).toMatchObject({ documentSearch, summary });
});

it("keeps retry hints and message keys in live and restored rate errors", () => {
  const error = {
    type: "error",
    code: "PROVIDER",
    messageKey: "provider.rateLimit",
    retryable: false,
    retryAfter: "12",
  } as const;
  const envelope = { topic: "session", id: "session-1", event: error } as const;
  const live = sessionOutput.rendererEvent(envelope);
  expect(live).toMatchObject({ event: { retryAfter: "12", messageKey: "provider.rateLimit" } });
  const state = emptySessionState();
  const { type: _, ...fields } = error;
  state.items.push({ kind: "error", id: "error-0", ...fields });
  expect(sessionOutput.rendererSessionSnapshot(state).items[0]).toMatchObject({
    retryAfter: "12",
    messageKey: "provider.rateLimit",
  });
});
