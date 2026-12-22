import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dueTime,
  nextTime,
  type ScheduledTaskInput,
  scheduledTaskInputSchema,
  scheduledTaskSchema,
  type TaskWhen,
  taskRunSchema,
  taskWhenSchema,
} from "./scheduled-tasks.js";

const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const winterOffset = () => new Date(2026, 0, 1).getTimezoneOffset();
const systemOffset = winterOffset();

function useZone(name: "Europe/Bucharest" | "America/Nuuk") {
  vi.stubEnv("TZ", name);
  expect(winterOffset()).toBe(name === "Europe/Bucharest" ? -120 : 120);
}

afterEach(() => {
  // Removing TZ alone would keep the last zone in this process.
  vi.stubEnv("TZ", systemZone);
  vi.unstubAllEnvs();
  expect(winterOffset()).toBe(systemOffset);
});

const everyDay = [0, 1, 2, 3, 4, 5, 6];
const days = (time: string, chosen = everyDay): TaskWhen => ({ kind: "days", time, days: chosen });
const once = (date: string, time: string): TaskWhen => ({ kind: "once", date, time });
const interval = (minutes: number, from: string): TaskWhen => ({ kind: "interval", minutes, from });
const next = (when: TaskWhen, after: string) => nextTime(when, new Date(after))?.toISOString();
const due = (when: TaskWhen, handledUntil: string, now: string) =>
  dueTime(when, new Date(handledUntil), new Date(now))?.toISOString();

describe("next time", () => {
  it("gives a one-time task its local time once", () => {
    useZone("Europe/Bucharest");
    const when = once("2026-12-24", "18:30");
    expect(next(when, "2026-12-22T00:00:00Z")).toBe("2026-12-24T16:30:00.000Z");
    expect(next(when, "2026-12-24T16:29:59.999Z")).toBe("2026-12-24T16:30:00.000Z");
    expect(next(when, "2026-12-24T16:30:00Z")).toBeUndefined();
    expect(next(once("2028-02-29", "08:00"), "2028-01-01T00:00:00Z")).toBe("2028-02-29T06:00:00.000Z");
    expect(next(once("2026-03-29", "03:30"), "2026-03-01T00:00:00Z")).toBe("2026-03-29T01:30:00.000Z");
    expect(next(once("2026-10-25", "03:30"), "2026-10-01T00:00:00Z")).toBe("2026-10-25T00:30:00.000Z");
  });

  it("repeats an interval in real minutes on both sides of the moment it counts from", () => {
    useZone("Europe/Bucharest");
    const when = interval(90, "2026-03-28T23:00:00Z");
    expect(next(when, "2026-03-28T23:00:00Z")).toBe("2026-03-29T00:30:00.000Z");
    expect(next(when, "2026-03-29T00:29:59.999Z")).toBe("2026-03-29T00:30:00.000Z");
    expect(next(when, "2026-03-29T00:30:00Z")).toBe("2026-03-29T02:00:00.000Z");
    expect(next(when, "2026-03-28T22:59:59Z")).toBe("2026-03-28T23:00:00.000Z");
    expect(next(when, "2026-03-28T20:00:00Z")).toBe("2026-03-28T21:30:00.000Z");
    const daily = interval(1440, "2026-10-24T00:30:00Z");
    expect(next(daily, "2026-10-24T12:00:00Z")).toBe("2026-10-25T00:30:00.000Z");
    expect(next(daily, "2026-10-25T00:30:00Z")).toBe("2026-10-26T00:30:00.000Z");
  });

  it("finds the chosen days across the end of a week, a month and a year", () => {
    useZone("Europe/Bucharest");
    const workdays = days("02:00", [1, 2, 3, 4, 5]);
    expect(next(workdays, "2026-12-23T23:59:59Z")).toBe("2026-12-24T00:00:00.000Z");
    expect(next(workdays, "2026-12-24T00:00:00Z")).toBe("2026-12-25T00:00:00.000Z");
    expect(next(workdays, "2026-12-25T00:00:00Z")).toBe("2026-12-28T00:00:00.000Z");
    expect(next(days("02:00"), "2026-12-31T12:00:00Z")).toBe("2027-01-01T00:00:00.000Z");
    expect(next(days("02:00"), "2026-04-30T12:00:00Z")).toBe("2026-04-30T23:00:00.000Z");
    expect(next(days("10:00", [4]), "2026-12-31T08:00:00Z")).toBe("2027-01-07T08:00:00.000Z");
  });

  it("carries a one-time task and an interval over the end of a month and a year", () => {
    useZone("Europe/Bucharest");
    expect(next(once("2027-01-01", "00:15"), "2026-12-31T21:00:00Z")).toBe("2026-12-31T22:15:00.000Z");
    expect(next(once("2026-04-30", "23:45"), "2026-04-30T12:00:00Z")).toBe("2026-04-30T20:45:00.000Z");
    expect(next(interval(90, "2026-12-31T21:00:00Z"), "2026-12-31T22:30:00Z")).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(next(interval(1440, "2028-02-28T10:00:00Z"), "2028-02-28T10:00:00Z")).toBe(
      "2028-02-29T10:00:00.000Z",
    );
    expect(next(interval(1440, "2028-02-28T10:00:00Z"), "2028-02-29T10:00:00Z")).toBe(
      "2028-03-01T10:00:00.000Z",
    );
  });

  it("counts 29 February only in a leap year", () => {
    useZone("Europe/Bucharest");
    expect(next(days("12:00"), "2028-02-28T10:00:00Z")).toBe("2028-02-29T10:00:00.000Z");
    expect(next(days("12:00"), "2028-02-29T10:00:00Z")).toBe("2028-03-01T10:00:00.000Z");
    expect(next(days("12:00"), "2027-02-28T10:00:00Z")).toBe("2027-03-01T10:00:00.000Z");
  });

  it("keeps the local time across both clock changes", () => {
    useZone("Europe/Bucharest");
    const nightly = days("03:30");
    expect(next(nightly, "2026-03-28T00:00:00Z")).toBe("2026-03-28T01:30:00.000Z");
    expect(next(nightly, "2026-03-28T01:30:00Z")).toBe("2026-03-29T01:30:00.000Z");
    expect(next(nightly, "2026-03-29T01:30:00Z")).toBe("2026-03-30T00:30:00.000Z");
    expect(next(nightly, "2026-10-24T00:30:00Z")).toBe("2026-10-25T00:30:00.000Z");
    expect(next(nightly, "2026-10-25T00:30:00Z")).toBe("2026-10-26T01:30:00.000Z");
  });

  it("finds a skipped time that moves past midnight", () => {
    useZone("America/Nuuk");
    const saturdays = days("23:30", [6]);
    expect(next(saturdays, "2026-03-29T01:15:00Z")).toBe("2026-03-29T01:30:00.000Z");
    expect(due(saturdays, "2026-03-20T00:00:00Z", "2026-03-29T01:15:00Z")).toBe("2026-03-22T01:30:00.000Z");
  });
});

describe("due time", () => {
  it("gives only the latest time after a week of missed times", () => {
    useZone("Europe/Bucharest");
    const [handledUntil, now] = ["2026-12-15T09:00:00Z", "2026-12-22T09:00:00Z"] as const;
    expect(due(days("02:00"), handledUntil, now)).toBe("2026-12-22T00:00:00.000Z");
    expect(due(days("02:00", [3]), handledUntil, now)).toBe("2026-12-16T00:00:00.000Z");
    expect(due(interval(15, "2026-12-01T00:10:00Z"), handledUntil, now)).toBe("2026-12-22T08:55:00.000Z");
    expect(due(once("2026-12-17", "10:00"), handledUntil, now)).toBe("2026-12-17T08:00:00.000Z");
  });

  it("counts a time equal to now and no time that is handled or still to come", () => {
    useZone("Europe/Bucharest");
    const time = "2026-12-22T00:00:00.000Z";
    for (const when of [days("02:00"), once("2026-12-22", "02:00"), interval(1440, time)]) {
      expect(due(when, "2026-12-21T12:00:00Z", time)).toBe(time);
      expect(due(when, time, "2026-12-22T12:00:00Z")).toBeUndefined();
      expect(due(when, "2026-12-21T12:00:00Z", "2026-12-21T23:59:59.999Z")).toBeUndefined();
    }
  });

  it("gives nothing while the handled moment is later than now", () => {
    useZone("Europe/Bucharest");
    for (const when of [days("02:00"), once("2026-12-21", "02:00"), interval(15, "2026-12-01T00:00:00Z")])
      expect(due(when, "2026-12-22T12:00:00Z", "2026-12-22T09:00:00Z")).toBeUndefined();
  });
});

describe("scheduled task contract", () => {
  const input: ScheduledTaskInput = {
    name: "Nightly build",
    enabled: true,
    workbench: { folder: "C:\\rig", id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Rig" },
    prompt: "Build the firmware.\nSummarize the failures.",
    modelRef: null,
    reasoning: null,
    role: null,
    mode: "auto-edit",
    when: days("02:00", [1, 2, 3, 4, 5]),
    runMissed: true,
  };
  const accepts = (patch: Record<string, unknown>) =>
    scheduledTaskInputSchema.safeParse({ ...input, ...patch }).success;

  it("accepts a task at its limits", () => {
    expect(accepts({})).toBe(true);
    expect(accepts({ name: "x" })).toBe(true);
    expect(accepts({ name: "x".repeat(40), prompt: "x".repeat(100_000) })).toBe(true);
    expect(accepts({ prompt: "x", modelRef: "openai/gpt-5", reasoning: "high", role: "tester" })).toBe(true);
    expect(accepts({ when: interval(15, "2026-12-22T10:00:00.000Z") })).toBe(true);
    expect(accepts({ when: interval(1440, "2026-12-22T10:00:00.000Z") })).toBe(true);
    expect(accepts({ when: once("2028-02-29", "23:59") })).toBe(true);
    expect(accepts({ when: days("00:00", [0]) })).toBe(true);
  });

  it("refuses a task outside its limits", () => {
    const invalid: Record<string, unknown>[] = [
      { name: "" },
      { name: "   " },
      { name: "x".repeat(41) },
      { prompt: "" },
      { prompt: " \n" },
      { prompt: "x".repeat(100_001) },
      { mode: "full" },
      { role: "chef" },
      { modelRef: "gpt-5" },
      { workbench: { ...input.workbench, id: "rig" } },
      { workbench: { ...input.workbench, lastOpened: "2026-12-22T10:00:00.000Z" } },
      { runMissed: undefined },
      { note: "x" },
    ];
    for (const patch of invalid) expect(accepts(patch), JSON.stringify(patch).slice(0, 80)).toBe(false);
  });

  it("refuses a time that does not exist or repeats", () => {
    const from = "2026-12-22T10:00:00.000Z";
    const invalid: unknown[] = [
      interval(14, from),
      interval(1441, from),
      interval(15.5, from),
      interval(15, "2026-12-22T10:00"),
      once("2027-02-29", "10:00"),
      once("2026-13-01", "10:00"),
      once("2026-12-24", "24:00"),
      once("2026-12-24", "10:00:00"),
      once("2026-12-24", "10:00Z"),
      days("2:00"),
      days("02:00", []),
      days("02:00", [7]),
      days("02:00", [1, 1]),
      days("02:00", [2, 1]),
      { ...days("02:00"), minutes: 15 },
      { kind: "cron", time: "02:00" },
    ];
    for (const when of invalid)
      expect(taskWhenSchema.safeParse(when).success, JSON.stringify(when)).toBe(false);
  });

  it("holds the handled moment and at most twenty runs", () => {
    const run = {
      id: "7a0a8c8e-3f8e-4bb0-9a35-0a3cb9a9f001",
      sessionId: null,
      reason: "missed",
      startedAt: "2026-12-22T00:00:30.000Z",
      finishedAt: "2026-12-22T00:00:31.000Z",
      result: "failed",
      error: { code: "NOT_FOUND", messageKey: "errors.NOT_FOUND" },
    };
    const task = { ...input, id: run.id, handledUntil: "2026-12-22T00:00:30.000Z", runs: [run] };
    expect(scheduledTaskSchema.parse(task)).toEqual(task);
    expect(taskRunSchema.safeParse({ ...run, finishedAt: null, result: "running" }).success).toBe(true);
    expect(taskRunSchema.safeParse({ ...run, sessionId: "ses_1" }).success).toBe(false);
    expect(taskRunSchema.safeParse({ ...run, result: "done" }).success).toBe(false);
    expect(scheduledTaskSchema.safeParse({ ...task, runs: Array(20).fill(run) }).success).toBe(true);
    expect(scheduledTaskSchema.safeParse({ ...task, runs: Array(21).fill(run) }).success).toBe(false);
    expect(scheduledTaskSchema.safeParse({ ...task, handledUntil: "2026-12-22" }).success).toBe(false);
    expect(scheduledTaskSchema.safeParse({ ...task, id: undefined }).success).toBe(false);
  });
});
