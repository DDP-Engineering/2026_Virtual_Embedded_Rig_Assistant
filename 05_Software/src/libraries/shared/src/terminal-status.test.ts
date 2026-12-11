import { expect, it } from "vitest";
import * as shared from "./index.js";

it("ignores an older model's compaction result but retains recorded usage and later measurements", () => {
  const running = {
    type: "usage.updated",
    inputTokens: 0,
    outputTokens: 0,
    compactionStatus: "running",
  } as const;
  const completed = {
    ...running,
    inputTokens: 234,
    outputTokens: 12,
    compactionStatus: "completed",
    contextTokens: 240,
    contextWindow: 1200,
  } as const;
  const events: shared.SessionEvent[] = [
    { type: "session.updated", modelRef: "custom:lab/a" },
    running,
    { type: "session.updated", modelRef: "custom:lab/b" },
    completed,
  ];
  const replay = shared.foldSessionEvents(events);
  expect(replay).toEqual(events.reduce(shared.applySessionEvent, shared.emptySessionState()));
  expect(replay.contextPending).toBe(true);
  expect(replay.recordedCompactionUsage).toEqual({ inputTokens: 234, outputTokens: 12 });
  expect(shared.foldSessionEvents([...events, running, completed]).contextPending).toBeUndefined();
  expect(
    shared.foldSessionEvents([
      ...events,
      { type: "usage.updated", contextTokens: 12, inputTokens: 0, outputTokens: 0 },
    ]).contextPending,
  ).toBeUndefined();
});

it("keeps a layout in the local profile, rejecting malformed scopes and duplicate fields", () => {
  const settings = shared.defaultSettings("7469180f-b370-4d0b-9618-d20afd8aedfd");
  const layout = { preset: "custom", fields: ["mode", "model"] };
  const id = "ses_00000000000000000000000000";
  const terminalStatus = { profile: layout, sessions: { [id]: layout } };
  expect(shared.settingsSchema.safeParse({ ...settings, terminalStatus }).success).toBe(true);
  expect(
    shared.settingsSchema.safeParse({ ...settings, terminalStatus: { sessions: { bad: layout } } }).success,
  ).toBe(false);
  expect(
    shared.settingsSchema.safeParse({
      ...settings,
      terminalStatus: { profile: { ...layout, fields: ["model", "model"] } },
    }).success,
  ).toBe(false);
  expect(shared.settingsPatchSchema.safeParse({ terminalStatus }).success).toBe(false);
});

it("invalidates old context on turn, model and compaction boundaries in live and replayed status", () => {
  const usage = {
    type: "usage.updated",
    contextTokens: 30,
    contextWindow: 100,
    inputTokens: 0,
    outputTokens: 0,
  } as const;
  const recorded = { ...usage, requestViewTokens: 31, inputBudgetTokens: 75 };
  const prior = shared.foldSessionEvents([recorded]);
  for (const event of [
    { type: "turn.started", turnId: "turn" },
    { type: "session.updated", modelRef: "custom:lab/two" },
    { ...usage, compactionStatus: "running" },
  ] satisfies shared.SessionEvent[]) {
    const next = shared.applySessionEvent(prior, event);
    expect(next).toMatchObject({ contextPending: true });
    expect(shared.foldSessionEvents([recorded, event])).toEqual(next);
    const partial = shared.applySessionEvent(next, {
      type: "usage.updated",
      contextTokens: 10,
      inputTokens: 0,
      outputTokens: 0,
    });
    expect(partial.usage).toEqual({ contextTokens: 10, inputTokens: 0, outputTokens: 0 });
    const done = shared.applySessionEvent(next, {
      ...usage,
      contextTokens: 10,
      compactionStatus: "completed",
    });
    expect(done).not.toHaveProperty("contextPending");
    expect(done.usage.contextTokens).toBe(10);
  }
});
