import { randomUUID } from "node:crypto";
import { ScheduledTaskStore } from "@vera/core";
import { type ScheduledTask, type TaskRun, type TaskWhen, type VeraError, veraError } from "@vera/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type RunEnd, TaskScheduler, type TaskWorkbench } from "./task-scheduler.js";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
/** A Monday, local time. */
const noon = new Date(2026, 11, 21, 12, 0);
const at = (offset: number) => new Date(noon.getTime() + offset).toISOString();
const hourly: TaskWhen = { kind: "interval", minutes: 60, from: at(0) };
const daily: TaskWhen = { kind: "days", time: "13:00", days: [0, 1, 2, 3, 4, 5, 6] };
const once: TaskWhen = { kind: "once", date: "2026-12-21", time: "13:00" };
const session = (n: number) => `ses_${String(n).padStart(26, "0")}`;

function task(changes: Partial<ScheduledTask> = {}): ScheduledTask {
  return {
    id: randomUUID(),
    name: "Nightly build",
    enabled: true,
    workbench: { folder: "/work/rig", id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Rig" },
    prompt: "Build the firmware.",
    modelRef: null,
    reasoning: null,
    role: null,
    mode: "ask",
    when: hourly,
    runMissed: true,
    handledUntil: at(0),
    runs: [],
    ...changes,
  };
}
const pastRun = (n: number, result: TaskRun["result"] = "completed"): TaskRun => ({
  id: randomUUID(),
  sessionId: result === "skipped" ? null : session(n),
  reason: "time",
  startedAt: at(-day),
  finishedAt: result === "running" ? null : at(-day),
  result,
});

/** The file of the tasks, which outlives a scheduler as it outlives a VERA process. */
function taskFile(tasks: ScheduledTask[]) {
  const file = { content: JSON.stringify({ schemaVersion: 1, tasks }), broken: false, writes: 0 };
  const access = {
    read: async () => {
      if (file.broken) throw new Error("disk");
      return file.content;
    },
    writeAtomic: async (_path: string, content: string) => {
      file.writes++;
      file.content = content;
    },
  };
  const store = new ScheduledTaskStore({
    files: access,
    userData: "/data",
    now: () => new Date(),
    changed: () => {},
  });
  const stored = (id = tasks[0]?.id): ScheduledTask =>
    JSON.parse(file.content).tasks.find((entry: ScheduledTask) => entry.id === id);
  const results = (id?: string) => stored(id).runs.map(({ reason, result }) => [reason, result]);
  return { file, access, store, stored, results };
}

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

function harness(tasks: ScheduledTask[], file = taskFile(tasks)) {
  const turns = { active: 0, limit: 4 };
  const started: { task: ScheduledTask; title: string; sessionId: string; end: (end: RunEnd) => void }[] = [];
  const archived: string[][] = [];
  const released = vi.fn(async () => {});
  const refusals: { open: unknown[]; start: unknown[] } = { open: [], start: [] };
  const open = vi.fn(async (_target: ScheduledTask["workbench"]): Promise<TaskWorkbench> => {
    if (refusals.open.length) throw refusals.open.shift();
    return {
      start: async (current, title) => {
        if (refusals.start.length) throw refusals.start.shift();
        turns.active++;
        const sessionId = session(100 + started.length);
        const end = new Promise<RunEnd>((resolve) => {
          started.push({ task: current, title, sessionId, end: resolve });
        });
        return { sessionId, end };
      },
      archive: async (sessionIds) => {
        archived.push([...sessionIds]);
      },
      release: released,
    };
  });
  const failed = vi.fn();
  const log = vi.fn();
  const scheduler = new TaskScheduler({
    store: file.store,
    now: () => new Date(),
    turns: { state: () => turns },
    open,
    failed,
    log,
  });
  const end = async (index: number, result: RunEnd["result"] = "completed", error?: VeraError) => {
    turns.active--;
    started[index]?.end({ result, ...(error && { error }) });
    await vi.advanceTimersByTimeAsync(0);
  };
  return { ...file, scheduler, turns, open, started, archived, released, refusals, failed, log, end };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it.each([
  ["one-time", once, hour],
  ["interval", hourly, hour],
  ["daily", daily, hour],
] as const)("starts a due %s task once, after its time was recorded as handled", async (_kind, when, due) => {
  const h = harness([task({ when })]);
  let atStart: ScheduledTask | undefined;
  h.open.mockImplementationOnce(async () => {
    atStart = h.stored();
    throw veraError("NOT_FOUND");
  });
  h.scheduler.start();
  await pass(due - 1);
  expect(h.open).not.toHaveBeenCalled();
  await pass(1);
  expect(h.open).toHaveBeenCalledExactlyOnceWith(h.stored().workbench);
  expect(atStart).toMatchObject({
    handledUntil: at(due),
    enabled: when.kind !== "once",
    runs: [{ reason: "time", result: "running", startedAt: at(due), finishedAt: null, sessionId: null }],
  });
  await pass(50 * minute);
  expect(h.open).toHaveBeenCalledOnce();

  // VERA starts again on the same file.
  await h.scheduler.stop();
  const restarted = harness([], h);
  restarted.scheduler.start();
  await pass(5 * minute);
  expect(restarted.open).not.toHaveBeenCalled();
});

it("checks at the start, every 30 seconds and when asked, and not before the start or after the stop", async () => {
  const h = harness([task()]);
  const list = vi.spyOn(h.store, "list");
  h.scheduler.check();
  await pass(minute);
  expect(list).not.toHaveBeenCalled();
  h.scheduler.start();
  h.scheduler.start();
  await pass(0);
  expect(list).toHaveBeenCalledTimes(1);
  await pass(29_999);
  expect(list).toHaveBeenCalledTimes(1);
  await pass(1);
  expect(list).toHaveBeenCalledTimes(2);
  h.scheduler.check();
  h.scheduler.check();
  await pass(0);
  expect(list).toHaveBeenCalledTimes(3);
  await h.scheduler.stop();
  h.scheduler.check();
  h.scheduler.start();
  await pass(hour);
  expect(list).toHaveBeenCalledTimes(3);
  expect(h.file.writes).toBe(0);
});

it("runs nothing while it is paused, and goes on after the next start", async () => {
  const h = harness([task(), task({ when: { ...hourly, from: at(30 * minute) } })]);
  h.scheduler.start();
  await h.scheduler.runNow(h.stored().id);
  h.scheduler.pause();
  await pass(hour);
  h.scheduler.check();
  await h.end(0);
  expect(h.results()).toEqual([["manual", "completed"]]);
  expect(h.started).toHaveLength(1);
  h.scheduler.start();
  await pass(0);
  expect(h.started).toHaveLength(3);
});

const due = { when: { ...once, time: "12:00" }, handledUntil: at(-minute) };
const missed = { when: { ...once, date: "2026-12-20" }, handledUntil: at(-7 * day), runMissed: false };
const paused = { enabled: false };
const moved = { when: { ...once, time: "18:00" } };
it.each([
  ["start", due, "paused", paused],
  ["start", due, "moved", moved],
  ["skip", missed, "paused", paused],
  ["skip", missed, "moved", moved],
])("does not %s a task from a list that is out of date: %j, then %s", async (_step, time, _edit, edits) => {
  const h = harness([task({ handledUntil: at(-minute) }), task(time)]);
  const [first, second] = await h.store.list();
  if (!first || !second) throw Error("The tasks are missing.");
  const { handledUntil: _, runs: __, ...input } = second;
  const write = h.access.writeAtomic;
  // The start of the first task is being written when the user saves the second one.
  vi.spyOn(h.access, "writeAtomic").mockImplementationOnce((path, content) => {
    void h.store.save({ ...input, ...edits });
    return write(path, content);
  });
  h.scheduler.start();
  await pass(0);
  expect(h.results(first.id)).toEqual([["time", "running"]]);
  expect(h.stored(second.id)).toMatchObject({ enabled: true, ...edits, runs: [] });
  await pass(6 * hour);
  expect(h.results(second.id)).toEqual(edits === moved ? [["time", "running"]] : []);
  expect(h.log).not.toHaveBeenCalled();
});

it("starts no paused task", async () => {
  const h = harness([task({ enabled: false })]);
  h.scheduler.start();
  await pass(3 * hour);
  expect(h.open).not.toHaveBeenCalled();
  expect(h.file.writes).toBe(0);
});

it("runs a task once after a missed week, or records the time as skipped", async () => {
  const lastWeek = at(-7 * day);
  const runs = task({ when: daily, handledUntil: lastWeek });
  const skips = task({ when: daily, handledUntil: lastWeek, runMissed: false });
  const gone = task({ when: { ...once, date: "2026-12-20" }, handledUntil: lastWeek, runMissed: false });
  const h = harness([runs, skips, gone]);
  h.scheduler.start();
  await pass(minute);
  expect(h.started.map(({ task }) => task.id)).toEqual([runs.id]);
  expect(h.results(runs.id)).toEqual([["missed", "running"]]);
  const yesterday = at(hour - day);
  for (const id of [skips.id, gone.id])
    expect(h.stored(id).runs).toEqual([
      {
        id: expect.any(String),
        sessionId: null,
        reason: "missed",
        startedAt: yesterday,
        finishedAt: yesterday,
        result: "skipped",
      },
    ]);
  expect([runs, skips, gone].map(({ id }) => h.stored(id).enabled)).toEqual([true, true, false]);
  await h.end(0);
  await pass(hour);
  expect(h.results(runs.id)).toEqual([
    ["missed", "completed"],
    ["time", "running"],
  ]);
  expect(h.results(skips.id)).toEqual([
    ["missed", "skipped"],
    ["time", "running"],
  ]);
});

it("counts a time as missed only when it is more than 10 minutes in the past", async () => {
  const late = (ms: number) => task({ when: { ...hourly, from: at(-ms) }, handledUntil: at(-30 * minute) });
  const h = harness([late(10 * minute), late(10 * minute + 1)]);
  h.scheduler.start();
  await pass(0);
  expect(h.started).toHaveLength(2);
  expect([h.started[0]?.task.runs[0]?.reason, h.started[1]?.task.runs[0]?.reason]).toEqual([
    "time",
    "missed",
  ]);
});

it("skips the times that come while the task's run is active, and runs other tasks", async () => {
  const other = task({ when: { ...hourly, from: at(30 * minute) } });
  const h = harness([task(), other]);
  h.scheduler.start();
  await pass(hour);
  await pass(2 * hour);
  expect(h.results()).toEqual([
    ["time", "running"],
    ["time", "skipped"],
    ["time", "skipped"],
  ]);
  expect(h.stored().runs[1]).toMatchObject({ startedAt: at(2 * hour), finishedAt: at(2 * hour) });
  expect(h.started.filter(({ task }) => task.id === other.id)).toHaveLength(1);
  await h.end(h.started.findIndex(({ task }) => task.id !== other.id));
  await pass(hour);
  expect(h.results()[0]).toEqual(["time", "completed"]);
  expect(h.results().at(-1)).toEqual(["time", "running"]);
});

it("keeps a due task waiting at the turn limit without counting the delay as missed", async () => {
  const timely = task({ when: daily, runMissed: false });
  const missed = task({ when: daily, handledUntil: at(-day) });
  const h = harness([timely, missed]);
  h.turns.active = 4;
  h.scheduler.start();
  await pass(hour + 20 * minute);
  expect(h.open).not.toHaveBeenCalled();
  expect(h.file.writes).toBe(0);
  h.turns.active = 3;
  await pass(30_000);
  expect(h.results(timely.id)).toEqual([["time", "running"]]);
  expect(h.stored(timely.id).handledUntil).toBe(at(hour + 20 * minute + 30_000));
  expect(h.stored(missed.id).runs).toEqual([]);
  h.turns.active = 0;
  await pass(30_000);
  expect(h.results(missed.id)).toEqual([["time", "running"]]);
});

it("counts a run that is still opening its workbench as a turn", async () => {
  const h = harness([task(), task(), task()]);
  h.turns.limit = 2;
  h.open.mockImplementation(() => new Promise(() => {}));
  h.scheduler.start();
  await pass(hour);
  expect(h.open).toHaveBeenCalledTimes(2);
});

it("counts a run as one turn once it started", async () => {
  const later = { ...hourly, from: at(30 * minute) };
  const h = harness([task(), task(), task({ when: later }), task({ when: later })]);
  h.scheduler.start();
  await pass(hour);
  expect(h.started).toHaveLength(4);
});

it("remembers that a task waits while the user runs it at once", async () => {
  const h = harness([task({ when: daily, runMissed: false })]);
  h.turns.active = 4;
  h.scheduler.start();
  await pass(hour + 20 * minute);
  h.turns.active = 0;
  await h.scheduler.runNow(h.stored().id);
  await h.end(0);
  await pass(30_000);
  expect(h.results()).toEqual([
    ["manual", "completed"],
    ["time", "running"],
  ]);
});

it("does not count a time as missed when its first start was refused shortly before", async () => {
  const late = { ...hourly, from: at(-10 * minute + 10_000) };
  const h = harness([task({ when: late, handledUntil: at(-30 * minute), runMissed: false })]);
  h.refusals.start.push(veraError("TURN_LIMIT"));
  h.scheduler.start();
  await pass(30_000);
  expect(h.results()).toEqual([["time", "running"]]);
});

it("keeps the reason of a missed task that waits, and judges a newer time by its own delay", async () => {
  const missed = task({ when: daily, handledUntil: at(-7 * day) });
  const slept = task({ handledUntil: at(-30 * minute) });
  const h = harness([missed, slept]);
  h.turns.active = 4;
  h.scheduler.start();
  await pass(minute);
  // The computer sleeps: the clock moves and no check runs.
  vi.setSystemTime(new Date(noon.getTime() + hour + 40 * minute));
  h.turns.active = 0;
  h.scheduler.check();
  await pass(0);
  expect(h.results(slept.id)).toEqual([["missed", "running"]]);
  expect(h.results(missed.id)).toEqual([["missed", "running"]]);
});

it("starts a waiting missed task with the reason it had", async () => {
  const h = harness([task({ when: daily, handledUntil: at(-7 * day) })]);
  h.turns.active = 4;
  h.scheduler.start();
  await pass(5 * minute);
  h.turns.active = 0;
  await pass(30_000);
  expect(h.results()).toEqual([["missed", "running"]]);
});

it.each([
  ["one-time", once],
  ["daily", daily],
] as const)("puts a %s task back when its turn is refused at the turn limit", async (_kind, when) => {
  const h = harness([task({ when, runMissed: false })]);
  const before = h.stored();
  h.refusals.start.push(veraError("TURN_LIMIT"));
  h.scheduler.start();
  await pass(hour);
  expect(h.stored()).toEqual(before);
  expect(h.released).toHaveBeenCalledOnce();
  expect(h.failed).not.toHaveBeenCalled();
  h.turns.active = 4;
  await pass(20 * minute);
  h.turns.active = 0;
  await pass(30_000);
  expect(h.results()).toEqual([["time", "running"]]);
  expect(h.stored().enabled).toBe(when.kind !== "once");
});

it("keeps a time that the user changed while the refused run was starting", async () => {
  const h = harness([task({ when: once })]);
  const { handledUntil: _, runs: __, ...input } = h.stored();
  const later: TaskWhen = { ...once, time: "18:00" };
  let refuse = (_error: unknown) => {};
  h.open.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        refuse = reject;
      }),
  );
  h.scheduler.start();
  await pass(hour);
  await pass(1);
  await h.store.save({ ...input, when: later });
  refuse(veraError("TURN_LIMIT"));
  await pass(0);
  expect(h.stored()).toMatchObject({ when: later, enabled: true, runs: [], handledUntil: at(hour + 1) });
});

it("turns a one-time task off, and leaves it on when it ran at once before its time", async () => {
  const h = harness([task({ when: once })]);
  h.scheduler.start();
  await h.scheduler.runNow(h.stored().id);
  await h.end(0);
  expect(h.stored()).toMatchObject({ enabled: true, handledUntil: at(0) });
  await pass(hour);
  expect(h.stored().enabled).toBe(false);
  await h.end(1);
  expect(h.results()).toEqual([
    ["manual", "completed"],
    ["time", "completed"],
  ]);
});

it("records the runs of an earlier process as interrupted, also for a paused task", async () => {
  const active = task({ runs: [pastRun(1), pastRun(2, "running")] });
  const paused = task({ enabled: false, runs: [pastRun(3, "running")] });
  const h = harness([active, paused]);
  h.scheduler.start();
  await pass(0);
  expect(h.results(active.id)).toEqual([
    ["time", "completed"],
    ["time", "interrupted"],
  ]);
  expect(h.stored(paused.id).runs).toEqual([{ ...paused.runs[0], result: "interrupted", finishedAt: at(0) }]);
  await pass(hour + 5 * minute);
  expect(h.results(active.id).at(-1)).toEqual(["time", "running"]);
});

it("runs a task at once without touching its times or its switch", async () => {
  const paused = task({ enabled: false, handledUntil: at(-day) });
  const h = harness([task(), paused]);
  h.scheduler.start();
  await h.scheduler.runNow(paused.id);
  await h.scheduler.runNow(h.stored().id);
  expect(h.results()).toEqual([["manual", "running"]]);
  expect(h.stored(paused.id)).toMatchObject({
    enabled: false,
    handledUntil: at(-day),
    runs: [{ reason: "manual", result: "running", startedAt: at(0) }],
  });
  await h.end(0);
  await h.end(1);
  await pass(hour);
  expect(h.results()).toEqual([
    ["manual", "completed"],
    ["time", "running"],
  ]);
});

it("refuses to run at once an unknown task, a running one and any at the turn limit", async () => {
  const h = harness([task()]);
  const { id } = h.stored();
  h.scheduler.start();
  await expect(h.scheduler.runNow(randomUUID())).rejects.toMatchObject({ code: "NOT_FOUND" });
  h.turns.active = 4;
  await expect(h.scheduler.runNow(id)).rejects.toEqual({
    code: "TURN_LIMIT",
    messageKey: "errors.TURN_LIMIT",
    params: { limit: 4 },
  });
  expect(h.file.writes).toBe(0);
  h.turns.active = 0;
  await h.scheduler.runNow(id);
  await expect(h.scheduler.runNow(id)).rejects.toMatchObject({ code: "BUSY" });
  expect(h.results()).toEqual([["manual", "running"]]);
  expect(h.open).toHaveBeenCalledOnce();
});

it("records a run at once as failed when another turn takes the last slot", async () => {
  const h = harness([task()]);
  h.refusals.start.push(veraError("TURN_LIMIT"));
  await h.scheduler.runNow(h.stored().id);
  await pass(0);
  expect(h.stored().runs).toMatchObject([
    { reason: "manual", result: "failed", error: { code: "TURN_LIMIT" } },
  ]);
});

it("names the session after the task and the local time, and records session, end and result", async () => {
  const h = harness([task({ when: daily })]);
  h.scheduler.start();
  await pass(hour);
  expect(h.started[0]?.title).toBe("Nightly build 2026-12-21 13:00");
  expect(h.stored().runs[0]).toMatchObject({ sessionId: session(100), result: "running", finishedAt: null });
  expect(h.released).not.toHaveBeenCalled();
  await pass(5 * minute);
  await h.end(0, "limit");
  expect(h.stored().runs[0]).toMatchObject({
    sessionId: session(100),
    result: "limit",
    startedAt: at(hour),
    finishedAt: at(hour + 5 * minute),
  });
  expect(h.released).toHaveBeenCalledOnce();
});

it("announces only a failed run, once, and keeps its error", async () => {
  const h = harness([task()]);
  h.scheduler.start();
  for (const [index, result] of (["completed", "stopped", "limit"] as const).entries()) {
    await pass(hour);
    await h.end(index, result);
  }
  expect(h.failed).not.toHaveBeenCalled();
  await pass(hour);
  await h.end(3, "failed", veraError("PROVIDER"));
  const { workbench, runs } = h.stored();
  expect(runs.at(-1)).toMatchObject({ result: "failed", error: veraError("PROVIDER") });
  expect(h.failed).toHaveBeenCalledExactlyOnceWith({
    runId: runs.at(-1)?.id,
    workbench,
    sessionId: session(103),
  });
});

it("records a run that cannot start as failed and releases the workbench it opened", async () => {
  const h = harness([task()]);
  h.scheduler.start();
  h.refusals.open.push(veraError("DENIED"));
  await pass(hour);
  h.refusals.start.push(new Error("unexpected"));
  await pass(hour);
  expect(h.stored().runs).toMatchObject([
    { sessionId: null, result: "failed", error: { code: "DENIED" }, finishedAt: at(hour) },
    { sessionId: null, result: "failed", error: { code: "INTERNAL" }, finishedAt: at(2 * hour) },
  ]);
  expect(h.released).toHaveBeenCalledOnce();
  expect(h.failed).toHaveBeenCalledTimes(2);
  expect(h.failed).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: null }));
  // Only the error that VERA cannot name needs the log.
  expect(h.log).toHaveBeenCalledExactlyOnceWith("schedule.run.failed", expect.any(Error));
});

it("hands over the completed sessions older than the newest ten, before the history is trimmed", async () => {
  const skipped = Array.from({ length: 9 }, () => pastRun(0, "skipped"));
  const completed = Array.from({ length: 10 }, (_, index) => pastRun(index + 1));
  const h = harness([task({ runs: [completed[0], ...skipped, ...completed.slice(1)] as TaskRun[] })]);
  h.scheduler.start();
  await pass(hour);
  await h.end(0, "failed");
  expect(h.archived).toEqual([]);
  await pass(hour);
  await h.end(1);
  expect(h.archived).toEqual([[session(1)]]);
  expect(h.stored().runs).toHaveLength(20);
  expect(h.stored().runs.some(({ sessionId }) => sessionId === session(1))).toBe(false);
});

it("starts nothing after the stop, which waits until the active run is recorded", async () => {
  const waits = task({ when: { ...hourly, from: at(minute) }, handledUntil: at(1) });
  const h = harness([task(), waits]);
  h.scheduler.start();
  await h.scheduler.runNow(h.stored().id);
  let settled = false;
  const stopped = h.scheduler.stop().then(() => {
    settled = true;
  });
  await pass(2 * hour);
  expect(settled).toBe(false);
  await expect(h.scheduler.runNow(waits.id)).rejects.toMatchObject({ code: "BUSY" });
  await h.end(0, "stopped");
  await stopped;
  expect(h.results()).toEqual([["manual", "stopped"]]);
  expect(h.started).toHaveLength(1);
  expect(h.released).toHaveBeenCalledOnce();
});

it.each(["opens", "is refused"])(
  "records a run as stopped when VERA quits and its workbench %s then",
  async (outcome) => {
    const h = harness([task()]);
    const open = h.open.getMockImplementation();
    let settle = () => {};
    h.open.mockImplementationOnce(
      (workbench) =>
        new Promise((resolve, reject) => {
          settle = () => (outcome === "opens" && open ? resolve(open(workbench)) : reject(veraError("BUSY")));
        }),
    );
    h.scheduler.start();
    await pass(hour);
    const stopped = h.scheduler.stop();
    settle();
    await stopped;
    expect(h.started).toEqual([]);
    expect(h.released).toHaveBeenCalledTimes(outcome === "opens" ? 1 : 0);
    expect(h.stored().runs).toMatchObject([{ result: "stopped", sessionId: null }]);
    expect(h.stored().runs[0]).not.toHaveProperty("error");
    expect(h.failed).not.toHaveBeenCalled();
  },
);

it("starts no further task when VERA quits in the middle of a check", async () => {
  const h = harness([task(), task()]);
  const write = h.access.writeAtomic;
  let atStop: ReturnType<typeof h.results> = [];
  vi.spyOn(h.access, "writeAtomic").mockImplementationOnce((path, content) => {
    void h.scheduler.stop().then(() => {
      atStop = h.results();
    });
    return write(path, content);
  });
  h.scheduler.start();
  await pass(hour);
  expect(atStop).toEqual([["time", "stopped"]]);
  expect(h.started).toEqual([]);
  expect(h.open).toHaveBeenCalledOnce();
});

it("logs a failing check once, starts nothing and goes on when the file can be read again", async () => {
  const h = harness([task()]);
  h.file.broken = true;
  h.scheduler.start();
  await pass(hour + minute);
  expect(h.log).toHaveBeenCalledExactlyOnceWith("schedule.check.failed", expect.any(Error));
  expect(h.open).not.toHaveBeenCalled();
  h.file.broken = false;
  await pass(30_000);
  expect(h.results()).toEqual([["time", "running"]]);
  h.file.broken = true;
  await pass(30_000);
  expect(h.log).toHaveBeenCalledTimes(2);
});

it("does not start a task whose start cannot be recorded, and goes on with the next one", async () => {
  const [first, second] = [task(), task()];
  const h = harness([first, second]);
  const record = h.store.record.bind(h.store);
  vi.spyOn(h.store, "record").mockImplementation((id, change) =>
    id === first.id ? Promise.reject(new Error("disk full")) : record(id, change),
  );
  h.scheduler.start();
  await pass(hour);
  expect(h.started.map(({ task }) => task.id)).toEqual([second.id]);
  expect(h.log).toHaveBeenCalledOnce();
});

it("lets a run end whose task was edited or deleted meanwhile", async () => {
  const [edited, deleted] = [task(), task()];
  const h = harness([edited, deleted]);
  h.scheduler.start();
  await pass(hour);
  const { handledUntil: _, runs: __, ...input } = h.stored(edited.id);
  await h.store.save({ ...input, name: "Renamed", enabled: false });
  await h.store.delete(deleted.id);
  await h.end(0);
  await h.end(1, "failed");
  expect(h.stored(edited.id)).toMatchObject({
    name: "Renamed",
    enabled: false,
    runs: [{ result: "completed" }],
  });
  expect(h.stored(deleted.id)).toBeUndefined();
  expect(h.released).toHaveBeenCalledTimes(2);
  expect(h.failed).toHaveBeenCalledOnce();
  expect(h.log).not.toHaveBeenCalled();
});
