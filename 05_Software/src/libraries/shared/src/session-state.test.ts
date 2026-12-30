import { describe, expect, it } from "vitest";
import * as shared from "./index.js";

it("projects the latest exact memory proposal and its outcome across replay", () => {
  const proposalId = "95153db7-c6e9-46e6-97dc-07ab3757de03";
  const olderId = "15153db7-c6e9-46e6-97dc-07ab3757de03";
  const proposed = {
    type: "memory.proposed",
    proposalId,
    turnId: "turn",
    callId: "call",
  } as const;
  const receipt = { status: "rejected" } as const;
  const pending = shared.applySessionEvent(shared.emptySessionState(), proposed);
  expect(pending.memoryReview).toEqual({ proposalId, turnId: "turn", receipt: null });
  expect(shared.applySessionEvent(pending, { type: "memory.settled", proposalId: olderId, receipt })).toEqual(
    pending,
  );
  expect(
    shared.foldSessionEvents([proposed, { type: "memory.settled", proposalId, receipt }]).memoryReview,
  ).toEqual({
    proposalId,
    turnId: "turn",
    receipt,
  });
  expect(pending.memoryReview?.receipt).toBeNull();
});

it("removes the memory proposal card when its turn ends and keeps one from a later turn", () => {
  const proposalId = "95153db7-c6e9-46e6-97dc-07ab3757de03";
  const proposed = { type: "memory.proposed", proposalId, turnId: "turn", callId: "call" } as const;
  const settled = { type: "memory.settled", proposalId, receipt: { status: "rejected" } } as const;
  const done = (turnId: string) => ({ type: "turn.done", turnId, stopReason: "end" }) as const;
  expect(shared.foldSessionEvents([proposed, settled, done("turn")]).memoryReview).toBeUndefined();
  expect(shared.foldSessionEvents([proposed, done("turn")]).memoryReview).toBeUndefined();
  expect(shared.foldSessionEvents([proposed, done("older")]).memoryReview).toMatchObject({ proposalId });
});

it("projects bookmark membership for known users without mutating prior snapshots", () => {
  const events: shared.SessionEvent[] = [
    { type: "message.bookmarked", messageId: "unknown", bookmarked: true },
    { type: "message.user", messageId: "u", text: "Remember" },
    { type: "message.queued", messageId: "q", text: "Next", timestamp: 1 },
    { type: "message.done", messageId: "a", text: "Answer", citations: [] },
    { type: "message.bookmarked", messageId: "a", bookmarked: true },
    { type: "message.bookmarked", messageId: "u", bookmarked: true },
    { type: "message.bookmarked", messageId: "u", bookmarked: true },
    { type: "message.bookmarked", messageId: "q", bookmarked: true },
  ];
  const state = shared.foldSessionEvents(events);
  expect(state.bookmarkedMessageIds).toEqual(["u", "q"]);
  expect(shared.sessionStateSchema.parse(state)).toEqual(state);
  let live = shared.emptySessionState();
  for (const event of events) live = shared.applySessionEvent(live, event);
  expect(live).toEqual(state);
  const cleared = shared.applySessionEvent(state, {
    type: "message.bookmarked",
    messageId: "u",
    bookmarked: false,
  });
  expect(cleared.bookmarkedMessageIds).toEqual(["q"]);
  expect(state.bookmarkedMessageIds).toEqual(["u", "q"]);
  expect(cleared.items).toBe(state.items);
  const ignored = shared.applySessionEvent(state, {
    type: "message.bookmarked",
    messageId: "missing",
    bookmarked: false,
  });
  expect(ignored).toEqual(state);
  expect(ignored.bookmarkedMessageIds).toBe(state.bookmarkedMessageIds);
  expect(
    shared.foldSessionEvents([
      ...events,
      {
        type: "message.bookmarked",
        messageId: "u",
        bookmarked: false,
      },
    ]),
  ).toEqual(cleared);
});

it("replays queued and delivered markers without duplicating users or clearing undelivered messages", () => {
  let state = shared.emptySessionState();
  const queued = shared.sessionEventSchema.parse({
    type: "message.queued",
    messageId: "q",
    text: "Steer",
    timestamp: 1,
  });
  state = shared.applySessionEvent(state, queued);
  state = shared.applySessionEvent(state, queued);
  state = shared.applySessionEvent(state, { type: "turn.done", turnId: "t", stopReason: "aborted" });
  expect(shared.sessionStateSchema.parse(state).items).toEqual([
    { kind: "user", id: "q", text: "Steer", timestamp: 1, pending: true },
  ]);
  state = shared.applySessionEvent(state, { type: "message.delivered", messageIds: ["q"] });
  state = shared.applySessionEvent(state, { type: "message.delivered", messageIds: ["q"] });
  expect(state.items).toEqual([{ kind: "user", id: "q", text: "Steer", timestamp: 1 }]);
  expect(
    shared.sessionStateSchema.parse({ ...state, items: [{ kind: "user", id: "old", text: "Old" }] }).items,
  ).toHaveLength(1);
});

it("projects compaction status and request view size while retaining actual provider usage", () => {
  let state = shared.emptySessionState();
  for (const compactionStatus of ["none", "running", "completed", "unavailable", "failed"] as const) {
    const event = shared.sessionEventSchema.parse({
      type: "usage.updated",
      inputTokens: 17,
      outputTokens: 3,
      contextTokens: 1200,
      requestViewTokens: 1200,
      compactionStatus,
      estimated: true,
    });
    state = shared.applySessionEvent(state, event);
    expect(state.usage).toMatchObject({ compactionStatus, requestViewTokens: 1200, inputTokens: 17 });
  }
  state = shared.applySessionEvent(state, { type: "usage.updated", inputTokens: 34, outputTokens: 6 });
  expect(shared.sessionStateSchema.parse(state).usage).toMatchObject({
    inputTokens: 34,
    outputTokens: 6,
    compactionStatus: "failed",
    requestViewTokens: 1200,
  });
});

it("keeps the last chat request's context figures while the history summary runs", () => {
  const contextWindow = 500_000;
  const chat = (tokens: number, compactionStatus: "none" | "completed") =>
    ({
      type: "usage.updated",
      inputTokens: 0,
      outputTokens: 0,
      contextTokens: tokens,
      requestViewTokens: tokens,
      contextWindow,
      compactionStatus,
      estimated: true,
    }) as const;
  let state = (
    [
      { type: "turn.started", turnId: "t1" },
      chat(455_000, "none"),
      { type: "usage.updated", inputTokens: 95_907, outputTokens: 900 },
      { type: "turn.done", turnId: "t1", stopReason: "end" },
      { type: "turn.started", turnId: "t2" },
    ] satisfies shared.SessionEvent[]
  ).reduce(shared.applySessionEvent, shared.emptySessionState());
  expect(state.usage).toEqual({
    inputTokens: 0,
    outputTokens: 0,
    contextTokens: 455_000,
    requestViewTokens: 455_000,
    contextWindow,
    estimated: true,
  });
  state = shared.applySessionEvent(state, {
    type: "usage.updated",
    inputTokens: 0,
    outputTokens: 0,
    contextTokens: 195_000,
    requestViewTokens: 195_000,
    contextWindow,
    compactionStatus: "running",
    estimated: true,
  });
  expect(state.usage).toMatchObject({
    compactionStatus: "running",
    contextTokens: 455_000,
    requestViewTokens: 455_000,
  });
  state = shared.applySessionEvent(state, {
    ...chat(350_000, "completed"),
    inputTokens: 40_000,
    outputTokens: 2_000,
  });
  expect(state.usage).toMatchObject({
    compactionStatus: "completed",
    requestViewTokens: 350_000,
    inputTokens: 40_000,
    outputTokens: 2_000,
  });
});

it("leaves no running summary status behind when the turn stops during it", () => {
  const state = (
    [
      { type: "turn.started", turnId: "t" },
      {
        type: "usage.updated",
        inputTokens: 0,
        outputTokens: 0,
        contextTokens: 900,
        compactionStatus: "running",
      },
      { type: "turn.done", turnId: "t", stopReason: "aborted" },
    ] satisfies shared.SessionEvent[]
  ).reduce(shared.applySessionEvent, shared.emptySessionState());
  expect(state.usage.compactionStatus).toBeUndefined();
  expect(state.status).toBe("idle");
});

it("folds terminal events identically with or without live deltas", () => {
  expect(typeof shared.applySessionEvent).toBe("function");
  const events: shared.SessionEvent[] = [
    { type: "session.updated", title: "Board", status: "idle", mode: "ask" },
    { type: "message.user", messageId: "u", text: "Read" },
    { type: "turn.started", turnId: "t" },
    { type: "message.delta", messageId: "m", text: "partial" },
    { type: "reasoning.delta", messageId: "m", text: "transient" },
    { type: "message.done", messageId: "m", text: "Reading", citations: [] },
    { type: "tool.started", callId: "c", name: "read", args: { path: "a" } },
    { type: "tool.update", callId: "c", text: "progress" },
    { type: "tool.done", callId: "c", ok: true, summary: "a", durationMs: 1 },
    {
      type: "message.done",
      messageId: "a",
      text: "Answer [[a#L1-L1]]",
      citations: [{ ref: "a#L1-L1", valid: true }],
    },
    { type: "usage.updated", inputTokens: 4, outputTokens: 2, contextTokens: 100, estimated: true },
    { type: "usage.updated", inputTokens: 8, outputTokens: 3 },
    { type: "turn.done", turnId: "t", stopReason: "end" },
  ];
  const initial = shared.emptySessionState();
  const live = events.reduce(shared.applySessionEvent, initial);
  const saved = events.filter((e) => !shared.isLiveSessionEvent(e)).reduce(shared.applySessionEvent, initial);
  expect(live).toEqual(saved);
  expect(initial.items).toEqual([]);
  expect(live.items.map((i) => i.kind)).toEqual(["user", "assistant", "tool", "assistant"]);
  expect(live.usage).toMatchObject({ inputTokens: 8, outputTokens: 3, contextTokens: 100 });
  expect(live.turns).toEqual([
    { turnId: "t", steps: 1, stopReason: "end", recordedUsage: { inputTokens: 8, outputTokens: 3 } },
  ]);
  expect(shared.sessionStateSchema.parse(live)).toEqual(live);
});
it("projects reserved approval, change, artifact, todo, interruption and error events", () => {
  const events: shared.SessionEvent[] = [
    { type: "session.updated", modelRef: "openai/test", mode: "auto-edit" },
    { type: "turn.started", turnId: "t" },
    {
      type: "approval.requested",
      approvalId: "a",
      callId: "c",
      requestSha256: "sha",
      tool: "edit",
      path: "board.txt",
      diff: "+line",
      bytes: 5,
    },
    { type: "approval.decided", approvalId: "missing", decision: "denied", by: "user" },
    { type: "approval.decided", approvalId: "a", decision: "approved", by: "mode" },
    { type: "change.recorded", changeId: 1, path: "board.txt", added: 1, removed: 0 },
    { type: "artifact.saved", artifactId: "report", name: "report.txt", bytes: 5 },
    { type: "artifact.saved", artifactId: "copy", name: "copy.txt", bytes: 5, turnId: "t" },
    { type: "todo.updated", items: [{ text: "check", status: "done" }] },
    { type: "error", code: "INTERNAL", messageKey: "errors.INTERNAL", retryable: false },
    { type: "session.interrupted", turnId: "t" },
    { type: "turn.done", turnId: "t", stopReason: "aborted" },
    { type: "session.updated", modelRef: null },
  ];
  for (const event of events) expect(shared.sessionEventSchema.parse(event)).toEqual(event);
  const state = events.reduce(shared.applySessionEvent, shared.emptySessionState());
  expect(state).toMatchObject({
    status: "idle",
    modelRef: null,
    mode: "auto-edit",
    activeTurnId: null,
    interrupted: ["t"],
    approvals: [{ approvalId: "a", decision: "approved", by: "mode" }],
    changes: [{ changeId: 1 }],
    artifacts: [{ artifactId: "report" }, { artifactId: "copy", name: "copy.txt", bytes: 5 }],
    todos: [{ text: "check", status: "done" }],
    items: [{ kind: "error", code: "INTERNAL" }],
  });
  expect(shared.sessionStateSchema.parse(state)).toEqual(state);
});
it("drops unfinalized live text at an aborted boundary and detaches event-owned data", () => {
  const durable: shared.SessionEvent[] = [
    { type: "turn.started", turnId: "t" },
    { type: "turn.done", turnId: "t", stopReason: "aborted" },
  ];
  const live: shared.SessionEvent[] = [
    durable[0] as shared.SessionEvent,
    { type: "message.delta", messageId: "m", text: "unfinalized" },
    durable[1] as shared.SessionEvent,
  ];
  expect(live.reduce(shared.applySessionEvent, shared.emptySessionState())).toEqual(
    durable.reduce(shared.applySessionEvent, shared.emptySessionState()),
  );
  const event: shared.SessionEvent = { type: "todo.updated", items: [{ text: "read", status: "pending" }] };
  const state = shared.applySessionEvent(shared.emptySessionState(), event);
  event.items[0]!.text = "mutated";
  expect(state.todos[0]?.text).toBe("read");
});

it("links a turn to the message that started it, also when another message was queued in between", () => {
  const events: shared.SessionEvent[] = [
    { type: "message.user", messageId: "first", text: "Read the board" },
    { type: "message.queued", messageId: "waiting", text: "Also the log", timestamp: 1 },
    { type: "message.delivered", messageIds: ["waiting"] },
    { type: "turn.started", turnId: "t1", messageId: "first", history: 0 },
    { type: "turn.done", turnId: "t1", stopReason: "end" },
    { type: "message.user", messageId: "second", text: "Without a recorded start" },
    { type: "turn.started", turnId: "t2" },
  ];
  const state = shared.foldSessionEvents(events);
  expect(state.items).toEqual([
    { kind: "user", id: "first", text: "Read the board", turnId: "t1" },
    { kind: "user", id: "waiting", text: "Also the log", timestamp: 1 },
    { kind: "user", id: "second", text: "Without a recorded start" },
  ]);
  expect(state.turns).toEqual([
    { turnId: "t1", steps: 0, stopReason: "end", history: 0 },
    { turnId: "t2", steps: 0, stopReason: null },
  ]);
  expect(events.reduce(shared.applySessionEvent, shared.emptySessionState())).toEqual(state);
  expect(shared.sessionStateSchema.parse(state)).toEqual(state);
});

it("names the origin of a branch and drops the recorded usage, but keeps the context meter", () => {
  const sessionId = "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const summary = (inputTokens: number, compactionStatus: "running" | "completed"): shared.SessionEvent => ({
    type: "usage.updated",
    inputTokens,
    outputTokens: 0,
    compactionStatus,
  });
  const copied: shared.SessionEvent[] = [
    { type: "message.user", messageId: "u", text: "Read" },
    { type: "turn.started", turnId: "t1", messageId: "u", history: 0 },
    { type: "usage.updated", inputTokens: 40, outputTokens: 5, contextTokens: 900, contextWindow: 8000 },
    { type: "message.done", messageId: "a", text: "Answer", citations: [] },
    { type: "turn.done", turnId: "t1", stopReason: "end" },
    summary(40, "running"),
    summary(90, "completed"),
    summary(90, "running"),
  ];
  const before = shared.foldSessionEvents(copied);
  expect(before.recordedCompactionUsage).toEqual({ inputTokens: 50, outputTokens: 0 });
  const branched: shared.SessionEvent = {
    type: "session.branched",
    sessionId,
    title: "Board",
    cacheKey: sessionId,
  };
  const state = shared.foldSessionEvents([...copied, branched]);
  expect(state.branchedFrom).toEqual({ sessionId, title: "Board", afterItemId: "a" });
  expect(state.turns).toEqual([{ turnId: "t1", steps: 0, stopReason: "end", history: 0 }]);
  expect(state.recordedCompactionUsage).toBeUndefined();
  expect(state.compactionUsageBaseline).toBeUndefined();
  expect(state.usage).toMatchObject({ contextTokens: 900, contextWindow: 8000 });
  expect(state.usage.compactionStatus).toBeUndefined();
  expect(shared.applySessionEvent(before, branched)).toEqual(state);
  expect(before.turns[0]?.recordedUsage).toEqual({ inputTokens: 40, outputTokens: 5 });
  expect(shared.sessionStateSchema.parse(state)).toEqual(state);
  const own = (
    [
      { type: "turn.started", turnId: "t2", history: 2 },
      { type: "usage.updated", inputTokens: 7, outputTokens: 1 },
    ] satisfies shared.SessionEvent[]
  ).reduce(shared.applySessionEvent, state);
  expect(own.turns.map((turn) => turn.recordedUsage)).toEqual([
    undefined,
    { inputTokens: 7, outputTokens: 1 },
  ]);
  expect(shared.foldSessionEvents([branched]).branchedFrom?.afterItemId).toBeNull();
});

function originalProjection(state: shared.SessionState): shared.SessionState {
  const {
    recordedCompactionUsage: _compaction,
    compactionUsageBaseline: _baseline,
    contextPending: _pending,
    memoryReview: _memoryReview,
    ...original
  } = state;
  return {
    ...original,
    turns: state.turns.map(({ recordedUsage: _, ...turn }) => turn),
    items: state.items.map((item) => {
      if (item.kind !== "assistant") return item;
      const copy = { ...item };
      delete copy.replyToMessageIds;
      return copy;
    }),
  };
}

function oracleApply(state: shared.SessionState, input: shared.SessionEvent): shared.SessionState {
  const event: shared.SessionEvent = JSON.parse(JSON.stringify(input));
  const s: shared.SessionState = JSON.parse(JSON.stringify(state));
  const turnId = s.activeTurnId;
  switch (event.type) {
    case "session.updated": {
      const { type: _, ...fields } = event;
      if (event.modelRef !== undefined && event.modelRef !== s.modelRef) {
        delete s.usage.contextWindow;
        delete s.usage.inputBudgetTokens;
        delete s.usage.reservedOutputTokens;
        delete s.usage.safetyMarginTokens;
      }
      Object.assign(s, fields);
      break;
    }
    case "session.interrupted":
      s.interrupted.push(event.turnId);
      break;
    case "turn.started": {
      const { inputTokens: _i, outputTokens: _o, promptIds: _p, compactionStatus: _c, ...context } = s.usage;
      s.activeTurnId = event.turnId;
      s.usage = { inputTokens: 0, outputTokens: 0, ...context };
      s.status = "running";
      s.turns.push({
        turnId: event.turnId,
        steps: 0,
        stopReason: null,
        ...(event.history !== undefined && { history: event.history }),
      });
      for (const item of s.items)
        if (item.kind === "user" && item.id === event.messageId) item.turnId = event.turnId;
      break;
    }
    case "session.branched":
      s.branchedFrom = {
        sessionId: event.sessionId,
        title: event.title,
        afterItemId: s.items.at(-1)?.id ?? null,
      };
      if (s.usage.compactionStatus === "running") delete s.usage.compactionStatus;
      break;
    case "turn.done": {
      s.activeTurnId = null;
      const question = s.questions.at(-1);
      if (question?.turnId === event.turnId && question.outcome === null)
        question.outcome = { kind: "cancelled", source: "stopped" };
      s.status = event.stopReason === "error" ? "error" : "idle";
      if (s.usage.compactionStatus === "running") delete s.usage.compactionStatus;
      for (const t of s.turns) if (t.turnId === event.turnId) t.stopReason = event.stopReason;
      s.items = s.items.filter((item) => item.kind !== "assistant" || !item.streaming);
      for (const i of s.items) {
        if (i.kind === "assistant") i.streaming = false;
        if (i.kind === "tool" && i.status === "running") {
          i.status = "error";
          i.summary = "Interrupted.";
        }
      }
      break;
    }
    case "message.user":
      if (!s.items.some((i) => i.id === event.messageId))
        s.items.push({ kind: "user", id: event.messageId, text: event.text });
      break;
    case "message.queued":
      if (!s.items.some((i) => i.id === event.messageId))
        s.items.push({
          kind: "user",
          id: event.messageId,
          text: event.text,
          pending: true,
          timestamp: event.timestamp,
        });
      break;
    case "message.delivered":
      for (const item of s.items)
        if (item.kind === "user" && event.messageIds.includes(item.id)) delete item.pending;
      break;
    case "message.withdrawn":
      s.items = s.items.filter(
        (item) => !(item.kind === "user" && item.pending && event.messageIds.includes(item.id)),
      );
      s.bookmarkedMessageIds = s.bookmarkedMessageIds.filter((id) => !event.messageIds.includes(id));
      break;
    case "reasoning.delta":
      break;
    case "message.delta": {
      let i = s.items.find((i) => i.kind === "assistant" && i.id === event.messageId);
      if (!i) {
        i = { kind: "assistant", id: event.messageId, turnId, text: "", streaming: true, citations: [] };
        s.items.push(i);
      }
      if (i.kind === "assistant") i.text += event.text;
      break;
    }
    case "message.done": {
      const item = {
        kind: "assistant" as const,
        id: event.messageId,
        turnId,
        text: event.text,
        streaming: false,
        citations: event.citations,
      };
      const index = s.items.findIndex((i) => i.kind === "assistant" && i.id === event.messageId);
      if (index < 0) s.items.push(item);
      else s.items[index] = item;
      break;
    }
    case "tool.started":
      s.items.push({
        kind: "tool",
        id: event.callId,
        turnId,
        name: event.name,
        args: event.args,
        status: "running",
      });
      for (const t of s.turns) if (t.turnId === turnId) t.steps++;
      break;
    case "tool.input":
    case "tool.update":
      break;
    case "tool.done": {
      const i = s.items.find((i) => i.kind === "tool" && i.id === event.callId);
      if (i?.kind === "tool") {
        i.status = event.ok ? "ok" : "error";
        i.summary = event.summary;
        i.durationMs = event.durationMs;
        if (event.preview !== undefined) i.preview = event.preview;
      }
      break;
    }
    case "question.requested":
      s.questions.push({ ...event.question, outcome: null });
      break;
    case "question.settled": {
      const question = s.questions.find(
        (item) => item.questionId === event.questionId && item.turnId === event.turnId,
      );
      if (question?.outcome === null) question.outcome = event.outcome;
      break;
    }
    case "approval.requested": {
      const { type: _, ...a } = event;
      s.approvals.push({ ...a, decision: null });
      s.status = "awaiting_approval";
      break;
    }
    case "approval.decided": {
      const a = s.approvals.find((a) => a.approvalId === event.approvalId);
      if (a) {
        a.decision = event.decision;
        a.by = event.by;
      }
      s.status = s.activeTurnId ? "running" : "idle";
      break;
    }
    case "change.recorded": {
      const { type: _, ...c } = event;
      s.changes.push(c);
      break;
    }
    case "artifact.saved": {
      const { type: _, ...a } = event;
      s.artifacts.push(a);
      break;
    }
    case "todo.updated":
      s.todos = event.items;
      s.planRevision++;
      for (const comment of s.planComments) comment.stale = true;
      break;
    case "plan.comments.saved":
    case "plan.review.restored":
      s.planFeedbackRevision++;
      for (const comment of event.comments) {
        const index = s.planComments.findIndex((c) => c.id === comment.id);
        const previous = s.planComments[index];
        const view = {
          ...comment,
          stale:
            comment.target.revision !== s.planRevision ||
            !!(previous?.stale && JSON.stringify(previous.target) === JSON.stringify(comment.target)),
        };
        if (index < 0) s.planComments.push(view);
        else s.planComments[index] = view;
      }
      break;
    case "plan.comment.removed":
      s.planFeedbackRevision++;
      s.planComments = s.planComments.filter((c) => c.id !== event.commentId);
      break;
    case "plan.review.submitted":
      s.planFeedbackRevision++;
      s.planComments = s.planComments.filter((c) => !event.review.comments.some((r) => r.id === c.id));
      s.planReviews.push(event.review);
      break;
    case "usage.updated": {
      const input = Math.max(0, event.inputTokens - s.usage.inputTokens);
      const output = Math.max(0, event.outputTokens - s.usage.outputTokens);
      const owners = new Set(event.promptIds);
      for (const item of s.items) {
        if (item.kind !== "user" || item.pending || !owners.has(item.id)) continue;
        const usage = item.usage ?? {};
        if (input || output) {
          usage.inputTokens = (usage.inputTokens ?? 0) + input;
          usage.outputTokens = (usage.outputTokens ?? 0) + output;
        }
        if (
          usage.contextTokens === undefined &&
          event.contextTokens !== undefined &&
          event.compactionStatus !== "running"
        ) {
          usage.contextTokens = event.requestViewTokens ?? event.contextTokens;
          if (event.contextWindow) usage.contextWindow = event.contextWindow;
          usage.estimated = event.estimated ?? true;
        }
        if (owners.size > 1) usage.shared = true;
        item.usage = usage;
      }
      const { type: _, ...u } = event;
      s.usage =
        event.compactionStatus === "running"
          ? {
              ...s.usage,
              inputTokens: u.inputTokens,
              outputTokens: u.outputTokens,
              compactionStatus: "running",
            }
          : { ...s.usage, ...u };
      break;
    }
    case "error": {
      const { type: _, ...e } = event;
      s.items.push({ kind: "error", id: `error-${s.items.filter((i) => i.kind === "error").length}`, ...e });
      break;
    }
  }
  return s;
}

const mixed: shared.SessionEvent[] = [
  {
    type: "session.updated",
    title: "Board",
    status: "idle",
    mode: "ask",
    modelRef: "openai/test",
    reasoning: "high",
  },
  { type: "message.bookmarked", messageId: "unknown", bookmarked: true },
  {
    type: "context.compacted",
    covered: 2,
    fingerprint: "abc",
    note: "[Derived historical context]",
    refs: [],
    images: [],
  },
  { type: "message.user", messageId: "u1", text: "Read the board" },
  { type: "message.user", messageId: "u1", text: "duplicate" },
  { type: "turn.started", turnId: "t1", messageId: "u1", history: 0 },
  { type: "message.queued", messageId: "q1", text: "Steer", timestamp: 5 },
  { type: "message.queued", messageId: "q1", text: "Steer again", timestamp: 6 },
  { type: "reasoning.delta", messageId: "m1", text: "thinking" },
  { type: "message.delta", messageId: "m1", text: "Hel" },
  { type: "message.delta", messageId: "m1", text: "lo" },
  { type: "tool.input", messageId: "m1", index: 0, chars: 12 },
  { type: "message.done", messageId: "m1", text: "Hello", citations: [{ ref: "a#L1-L1", valid: true }] },
  { type: "tool.started", callId: "c1", name: "read", args: { path: "a", lines: [1, 2] } },
  { type: "tool.update", callId: "c1", text: "progress" },
  { type: "tool.done", callId: "c1", ok: true, summary: "read a", preview: "x".repeat(300), durationMs: 3 },
  { type: "tool.done", callId: "missing", ok: false, summary: "ignored", durationMs: 1 },
  { type: "tool.started", callId: "c2", name: "grep", args: { pattern: "GPIO" } },
  {
    type: "approval.requested",
    approvalId: "a1",
    callId: "c3",
    requestSha256: "sha",
    tool: "edit",
    path: "board.txt",
    diff: "+line",
    bytes: 5,
  },
  { type: "approval.decided", approvalId: "missing", decision: "denied", by: "user" },
  { type: "approval.decided", approvalId: "a1", decision: "approved", by: "mode" },
  { type: "change.recorded", changeId: 1, path: "board.txt", added: 1, removed: 0 },
  { type: "artifact.saved", artifactId: "report", name: "report.txt", bytes: 5 },
  { type: "todo.updated", items: [{ text: "check", status: "in_progress" }] },
  { type: "todo.updated", items: [{ text: "check", status: "done" }] },
  {
    type: "plan.comments.saved",
    comments: [
      {
        id: "feedback",
        text: "Check again",
        target: { revision: 2, stepIndex: 0, stepText: "check", range: null },
      },
    ],
  },
  {
    type: "plan.review.submitted",
    review: {
      id: "review",
      expectedPlanRevision: 2,
      expectedFeedbackRevision: 1,
      plan: [{ text: "check", status: "done" }],
      comments: [
        {
          id: "feedback",
          text: "Check again",
          target: { revision: 2, stepIndex: 0, stepText: "check", range: null },
        },
      ],
      turnId: "review-turn",
      messageId: "review-message",
      submittedAt: "2026-11-19T00:00:00.000Z",
      stopReason: null,
    },
  },
  {
    type: "plan.review.restored",
    reviewId: "review",
    expectedFeedbackRevision: 2,
    comments: [
      {
        id: "retry-feedback",
        text: "Check again",
        target: { revision: 2, stepIndex: 0, stepText: "check", range: null },
      },
    ],
  },
  { type: "plan.comment.removed", commentId: "retry-feedback" },
  {
    type: "usage.updated",
    inputTokens: 10,
    outputTokens: 2,
    promptIds: ["u1", "q1"],
    contextTokens: 900,
    contextWindow: 8000,
    estimated: false,
  },
  { type: "message.delivered", messageIds: ["q1", "unknown"] },
  { type: "message.withdrawn", messageIds: ["q1", "unknown"] },
  { type: "usage.updated", inputTokens: 14, outputTokens: 4, promptIds: ["u1", "q1"], contextTokens: 950 },
  { type: "error", code: "INTERNAL", messageKey: "errors.INTERNAL", retryable: false },
  { type: "message.delta", messageId: "m2", text: "unfinalized" },
  {
    type: "memory.proposed",
    proposalId: "00000000-0000-4000-8000-000000000001",
    callId: "memory-call",
    turnId: "t1",
  },
  {
    type: "memory.settled",
    proposalId: "00000000-0000-4000-8000-000000000001",
    receipt: { status: "expired" },
  },
  {
    type: "question.requested",
    question: {
      questionId: "q_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
      callId: "qcall",
      turnId: "t1",
      question: "Which board?",
      choices: ["A", "B"],
      recommended: 1,
      deadline: null,
    },
  },
  {
    type: "question.settled",
    questionId: "q_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    turnId: "t1",
    outcome: { kind: "choice", choice: 1, answer: "A", source: "user" },
  },
  { type: "error", code: "RATE", messageKey: "errors.RATE", retryable: true },
  { type: "session.interrupted", turnId: "t1" },
  { type: "turn.done", turnId: "t1", stopReason: "aborted" },
  { type: "turn.started", turnId: "t2" },
  { type: "message.user", messageId: "m1", text: "collides with an assistant id" },
  { type: "message.delta", messageId: "u1", text: "assistant reusing a user id" },
  { type: "message.done", messageId: "u1", text: "assistant reusing a user id, done", citations: [] },
  { type: "tool.started", callId: "u1", name: "list", args: { all: true } },
  { type: "tool.done", callId: "u1", ok: false, summary: "failed", durationMs: 2 },
  { type: "usage.updated", inputTokens: 3, outputTokens: 1, compactionStatus: "running", contextTokens: 10 },
  { type: "error", code: "PROVIDER", messageKey: "errors.PROVIDER", retryable: true },
  { type: "turn.done", turnId: "t2", stopReason: "error" },
  { type: "session.updated", status: "idle", modelRef: null, reasoning: null },
  { type: "session.imported", key: "a".repeat(64) },
  {
    type: "session.branched",
    sessionId: "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    title: "Board",
    cacheKey: "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
  },
];

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
const owned = (events: shared.SessionEvent[]): shared.SessionEvent[] => JSON.parse(JSON.stringify(events));

describe("PERF-02 reducer without full-state copies (REQ-FUNC-5e2438d5)", () => {
  it("covers every session event type in the mixed sequence", () => {
    const all: Record<shared.SessionEvent["type"], true> = {
      "session.updated": true,
      "session.imported": true,
      "session.branched": true,
      "session.interrupted": true,
      "turn.started": true,
      "turn.done": true,
      "message.user": true,
      "message.bookmarked": true,
      "context.compacted": true,
      "message.queued": true,
      "message.delivered": true,
      "message.withdrawn": true,
      "message.delta": true,
      "reasoning.delta": true,
      "message.done": true,
      "tool.started": true,
      "tool.update": true,
      "tool.input": true,
      "tool.done": true,
      "question.requested": true,
      "memory.proposed": true,
      "memory.settled": true,
      "question.settled": true,
      "approval.requested": true,
      "approval.decided": true,
      "change.recorded": true,
      "artifact.saved": true,
      "todo.updated": true,
      "plan.comments.saved": true,
      "plan.comment.removed": true,
      "plan.review.submitted": true,
      "plan.review.restored": true,
      "usage.updated": true,
      error: true,
    };
    expect(new Set(mixed.map((e) => e.type))).toEqual(new Set(Object.keys(all)));
    for (const event of mixed) expect(shared.sessionEventSchema.parse(event)).toEqual(event);
  });

  it("folds every prefix like the old reducer, with and without live events", () => {
    const durable = mixed.filter((e) => !shared.isLiveSessionEvent(e));
    for (const events of [mixed, durable])
      for (let n = 0; n <= events.length; n++) {
        const prefix = events.slice(0, n);
        expect(originalProjection(shared.foldSessionEvents(owned(prefix)))).toEqual(
          prefix.reduce(oracleApply, shared.emptySessionState()),
        );
      }
    const folded = shared.foldSessionEvents(owned(mixed));
    expect(folded.items.map((i) => `${i.kind}:${i.id}`)).toEqual([
      "user:u1",
      "user:q1",
      "assistant:m1",
      "tool:c1",
      "tool:c2",
      "error:error-0",
      "error:error-1",
      "assistant:u1",
      "tool:u1",
      "error:error-2",
    ]);
    expect(shared.sessionStateSchema.parse(folded)).toEqual(folded);
  });

  it("never writes to the events it folds", () => {
    const events = deepFreeze(owned(mixed));
    expect(originalProjection(shared.foldSessionEvents(events))).toEqual(
      mixed.reduce(oracleApply, shared.emptySessionState()),
    );
  });

  it("applies every event like the old reducer without mutating the input state or event", () => {
    let state = deepFreeze(shared.emptySessionState());
    let oracle = shared.emptySessionState();
    for (const input of mixed) {
      const next = shared.applySessionEvent(state, deepFreeze(owned([input])[0] as shared.SessionEvent));
      oracle = oracleApply(oracle, input);
      expect(originalProjection(next)).toEqual(oracle);
      expect(next).not.toBe(state);
      state = deepFreeze(next);
    }
  });

  it("copies only the collection and item an applied event touches", () => {
    const base = deepFreeze(shared.foldSessionEvents(owned(mixed.slice(0, 15))));
    const delta = shared.applySessionEvent(base, { type: "message.delta", messageId: "m9", text: "new" });
    expect(delta.items).not.toBe(base.items);
    base.items.forEach((item, index) => {
      expect(delta.items[index]).toBe(item);
    });
    for (const key of [
      "turns",
      "approvals",
      "changes",
      "artifacts",
      "todos",
      "interrupted",
      "usage",
    ] as const)
      expect(delta[key]).toBe(base[key]);

    const streamed = deepFreeze(delta);
    const more = shared.applySessionEvent(streamed, { type: "message.delta", messageId: "m9", text: "er" });
    const last = more.items.length - 1;
    expect(more.items[last]).toMatchObject({ text: "newer", streaming: true });
    expect(more.items[last]).not.toBe(streamed.items[last]);
    streamed.items.slice(0, last).forEach((item, index) => {
      expect(more.items[index]).toBe(item);
    });

    const live: shared.SessionEvent[] = [
      { type: "reasoning.delta", messageId: "m9", text: "t" },
      { type: "tool.update", callId: "c2", text: "p" },
    ];
    for (const event of live) {
      const same = shared.applySessionEvent(base, event);
      expect(same.items).toBe(base.items);
      expect(same).toEqual(base);
    }

    const done = shared.applySessionEvent(base, {
      type: "tool.done",
      callId: "c2",
      ok: true,
      summary: "ok",
      durationMs: 1,
    });
    const c2 = base.items.findIndex((i) => i.id === "c2");
    base.items.forEach((item, index) => {
      if (index === c2) expect(done.items[index]).not.toBe(item);
      else expect(done.items[index]).toBe(item);
    });
    expect(done.turns).toBe(base.turns);
  });
});

it("binds reply ownership at request time and preserves it across delivery, completion and replay", () => {
  const events: shared.SessionEvent[] = [
    { type: "message.user", messageId: "u", text: "Original" },
    { type: "turn.started", turnId: "t" },
    { type: "usage.updated", inputTokens: 0, outputTokens: 0, promptIds: ["u"] },
    { type: "message.queued", messageId: "q", text: "Queued", timestamp: 1 },
    { type: "message.delta", messageId: "a", text: "Original" },
    { type: "message.done", messageId: "a", text: "Original reply", citations: [] },
    { type: "message.delivered", messageIds: ["q"] },
    { type: "usage.updated", inputTokens: 0, outputTokens: 0, promptIds: ["q"] },
    { type: "message.done", messageId: "b", text: "Queued reply", citations: [] },
  ];
  const replay = shared.foldSessionEvents(events);
  let live = shared.emptySessionState();
  for (const event of events) live = shared.applySessionEvent(live, event);
  expect(live).toEqual(replay);
  expect(shared.foldSessionEvents(events.filter((event) => !shared.isLiveSessionEvent(event)))).toEqual(
    replay,
  );
  expect(replay.items.find((item) => item.id === "a")).toMatchObject({ replyToMessageIds: ["u"] });
  expect(replay.items.find((item) => item.id === "b")).toMatchObject({ replyToMessageIds: ["q"] });
  expect(shared.sessionStateSchema.parse(replay)).toEqual(replay);
});

it("associates a shared reply with every admitted prompt while excluding pending or unknown owners", () => {
  const state = shared.foldSessionEvents([
    { type: "message.user", messageId: "u", text: "Original" },
    { type: "message.queued", messageId: "q", text: "Admitted steering", timestamp: 1 },
    { type: "message.queued", messageId: "pending", text: "Still waiting", timestamp: 2 },
    { type: "message.delivered", messageIds: ["q"] },
    { type: "usage.updated", inputTokens: 0, outputTokens: 0, promptIds: ["u", "q", "pending", "unknown"] },
    { type: "message.done", messageId: "a", text: "Shared reply", citations: [] },
  ]);
  expect(state.items.at(-1)).toMatchObject({ replyToMessageIds: ["u", "q"] });
});

it("binds current usage-absent events to the admitted user at reply creation", () => {
  const state = shared.foldSessionEvents([
    { type: "message.user", messageId: "u", text: "Original" },
    { type: "message.queued", messageId: "q", text: "Queued", timestamp: 1 },
    { type: "message.done", messageId: "a", text: "Original reply", citations: [] },
    { type: "message.delivered", messageIds: ["q"] },
    { type: "message.done", messageId: "b", text: "Queued reply", citations: [] },
  ]);
  expect(state.items.find((item) => item.id === "a")).toMatchObject({ replyToMessageIds: ["u"] });
  expect(state.items.find((item) => item.id === "b")).toMatchObject({ replyToMessageIds: ["q"] });
});

it("keeps recovered queue ownership identical in live and replay after a newer normal prompt", () => {
  const events: shared.SessionEvent[] = [
    { type: "message.user", messageId: "old", text: "Original" },
    { type: "turn.started", turnId: "first" },
    { type: "message.queued", messageId: "q", text: "Recovered", timestamp: 1 },
    { type: "turn.done", turnId: "first", stopReason: "aborted" },
    { type: "message.user", messageId: "u", text: "New instruction" },
    { type: "turn.started", turnId: "next" },
    { type: "message.delivered", messageIds: ["q"] },
    { type: "message.done", messageId: "a", text: "Current reply", citations: [] },
  ];
  const replay = shared.foldSessionEvents(events);
  let live = shared.emptySessionState();
  for (const event of events) live = shared.applySessionEvent(live, event);
  expect(replay).toEqual(live);
  expect(replay.items.at(-1)).toMatchObject({ replyToMessageIds: ["u"] });
});

it("keeps admitted reply ownership after an interrupted streaming row is removed", () => {
  const events: shared.SessionEvent[] = [
    { type: "message.user", messageId: "u", text: "Original" },
    { type: "turn.started", turnId: "first" },
    { type: "message.delta", messageId: "partial", text: "Interrupted" },
    { type: "message.queued", messageId: "q", text: "Admitted", timestamp: 1 },
    { type: "message.delivered", messageIds: ["q"] },
    { type: "turn.done", turnId: "first", stopReason: "aborted" },
    { type: "turn.started", turnId: "next" },
    { type: "message.done", messageId: "a", text: "Current reply", citations: [] },
  ];
  const replay = shared.foldSessionEvents(events);
  let live = shared.emptySessionState();
  for (const event of events) live = shared.applySessionEvent(live, event);
  expect(replay).toEqual(live);
  expect(replay.items.at(-1)).toMatchObject({ replyToMessageIds: ["q"] });
});

it("carries the send time of a user prompt and keeps the queue time of a delivered queued prompt", () => {
  const sent = shared.sessionEventSchema.parse({
    type: "message.user",
    messageId: "u",
    text: "Read the board",
    timestamp: 1_763_657_640_000,
  });
  const state = shared.foldSessionEvents([
    sent,
    { type: "message.queued", messageId: "q", text: "Next", timestamp: 5 },
    { type: "message.delivered", messageIds: ["q"] },
    { type: "message.user", messageId: "q", text: "Next", timestamp: 9 },
    { type: "message.user", messageId: "old", text: "Recorded before send times" },
  ]);
  expect(shared.sessionStateSchema.parse(state).items).toEqual([
    { kind: "user", id: "u", text: "Read the board", timestamp: 1_763_657_640_000 },
    { kind: "user", id: "q", text: "Next", timestamp: 5 },
    { kind: "user", id: "old", text: "Recorded before send times" },
  ]);
});

it("removes a withdrawn queued message and keeps a delivered one", () => {
  let state = shared.emptySessionState();
  const queue = (messageId: string): shared.SessionEvent => ({
    type: "message.queued",
    messageId,
    text: messageId,
    timestamp: 1,
  });
  state = shared.applySessionEvent(state, queue("sent"));
  state = shared.applySessionEvent(state, queue("waiting"));
  state = shared.applySessionEvent(state, { type: "message.delivered", messageIds: ["sent"] });
  state = shared.applySessionEvent(state, { type: "message.withdrawn", messageIds: ["sent", "waiting"] });
  expect(state.items.map((item) => item.id)).toEqual(["sent"]);
});

it("keeps the latest request breakdown until the next chat request", () => {
  const first = { system: 100, tools: 50, user: 10 };
  const events = [
    { type: "turn.started", turnId: "t1" },
    {
      type: "usage.updated",
      inputTokens: 0,
      outputTokens: 0,
      contextTokens: 160,
      requestViewTokens: 160,
      estimated: true,
      breakdown: first,
    },
    { type: "usage.updated", inputTokens: 40, outputTokens: 5 },
    { type: "usage.updated", inputTokens: 80, outputTokens: 9, compactionStatus: "running" },
    { type: "turn.done", turnId: "t1", stopReason: "end" },
    { type: "turn.started", turnId: "t2" },
  ].map((event) => shared.sessionEventSchema.parse(event));
  let state = shared.foldSessionEvents(events);
  expect(state.usage.breakdown).toEqual(first);
  expect(shared.sessionStateSchema.parse(JSON.parse(JSON.stringify(state))).usage.breakdown).toEqual(first);
  state = shared.applySessionEvent(state, {
    type: "usage.updated",
    inputTokens: 0,
    outputTokens: 0,
    contextTokens: 200,
    requestViewTokens: 200,
    estimated: true,
    breakdown: { system: 100, tools: 50, user: 20, files: 30 },
  });
  expect(state.usage.breakdown).toEqual({ system: 100, tools: 50, user: 20, files: 30 });
  expect(() =>
    shared.sessionEventSchema.parse({
      type: "usage.updated",
      inputTokens: 0,
      outputTokens: 0,
      breakdown: { bogus: 1 },
    }),
  ).toThrow();
});

it("projects the latest recorded prompt roles and keeps the other prompt choices out of the session state", () => {
  const update = (event: Record<string, unknown>) =>
    shared.sessionEventSchema.parse({ type: "session.updated", ...event });
  let state = shared.applySessionEvent(
    shared.emptySessionState(),
    update({ title: "Board", promptRoles: ["electronics"], environmentContext: false }),
  );
  expect(state.title).toBe("Board");
  expect(state.promptRoles).toEqual(["electronics"]);
  for (const key of ["promptProfile", "environmentContext", "environment"])
    expect(state).not.toHaveProperty(key);
  state = shared.applySessionEvent(state, update({ promptRoles: [] }));
  expect(state.promptRoles).toEqual([]);
  state = shared.applySessionEvent(state, update({ title: "Board 2" }));
  expect(state.promptRoles).toEqual([]);
  expect(() => shared.sessionStateSchema.parse(JSON.parse(JSON.stringify(state)))).not.toThrow();
  const older = shared.applySessionEvent(shared.emptySessionState(), update({ promptProfile: "core" }));
  expect(older.promptRoles).toEqual([]);
});

it("drops the limits of the previous model on a model change and keeps the measured size", () => {
  const limits = {
    contextWindow: 500_000,
    inputBudgetTokens: 347_000,
    reservedOutputTokens: 128_000,
    safetyMarginTokens: 25_000,
  };
  const measured = { inputTokens: 9, outputTokens: 3, contextTokens: 31_838, requestViewTokens: 31_838 };
  const before = shared.foldSessionEvents([
    { type: "session.updated", modelRef: "chatgpt/gpt" },
    { type: "usage.updated", ...measured, ...limits },
  ]);
  expect(before.usage).toMatchObject(limits);
  expect(
    shared.applySessionEvent(before, { type: "session.updated", modelRef: "chatgpt/gpt" }).usage,
  ).toMatchObject(limits);
  const after = shared.applySessionEvent(before, { type: "session.updated", modelRef: "custom:lab/qwen" });
  expect(after.usage).toMatchObject(measured);
  for (const limit of Object.keys(limits)) expect(after.usage).not.toHaveProperty(limit);
  const next = { type: "usage.updated", ...measured, inputBudgetTokens: 45_875 } as const;
  expect(shared.applySessionEvent(after, next).usage.inputBudgetTokens).toBe(45_875);
});

it("keeps the place of each summary once, without its note (REQ-UX-1d5e9dc1)", () => {
  const summary: shared.SessionEvent = {
    type: "context.compacted",
    covered: 2,
    fingerprint: "abc",
    note: "[Derived historical context]",
    refs: [],
    images: [],
  };
  const state = shared.foldSessionEvents([
    summary,
    { type: "message.user", messageId: "u1", text: "Read" },
    summary,
    summary,
    { type: "message.user", messageId: "u2", text: "Again" },
    summary,
  ]);
  expect(state.compactedAfter).toEqual(["u1", "u2"]);
  expect(JSON.stringify(state)).not.toContain("Derived historical context");
});
