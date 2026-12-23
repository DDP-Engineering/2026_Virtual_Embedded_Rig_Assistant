import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  dueTime,
  type ScheduledTask,
  type ScheduledTaskInput,
  scheduledTaskLimits,
  type TaskRun,
} from "@vera/shared";
import { describe, expect, it, vi } from "vitest";
import { ScheduledTaskStore } from "./store.js";

const path = join("/data", "scheduled-tasks.json");
const input: ScheduledTaskInput = {
  name: "Nightly build",
  enabled: true,
  workbench: { folder: "/work/rig", id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Rig" },
  prompt: "Build the firmware.",
  modelRef: null,
  reasoning: null,
  role: null,
  mode: "auto-edit",
  when: { kind: "interval", minutes: 60, from: "2026-12-22T00:00:00.000Z" },
  runMissed: true,
};

function harness(stored?: string) {
  const files = new Map<string, string>();
  if (stored !== undefined) files.set(path, stored);
  const clock = { now: new Date("2026-12-22T12:30:00.000Z") };
  const access = {
    read: vi.fn(async (file: string) => files.get(file)),
    writeAtomic: vi.fn(async (file: string, content: string) => {
      files.set(file, content);
    }),
  };
  const changed = vi.fn();
  const open = () =>
    new ScheduledTaskStore({ files: access, userData: "/data", now: () => clock.now, changed });
  return { files, clock, access, changed, open, store: open() };
}

const run = (startedAt: string, result: TaskRun["result"] = "completed"): TaskRun => ({
  id: randomUUID(),
  sessionId: null,
  reason: "time",
  startedAt,
  finishedAt: result === "running" ? null : startedAt,
  result,
});
const edited = ({ handledUntil: _, runs: __, ...task }: ScheduledTask): ScheduledTaskInput => task;
const isDue = (task: ScheduledTask | undefined, now: Date) =>
  !!task && dueTime(task.when, new Date(task.handledUntil), now) !== undefined;

describe("scheduled task store", () => {
  it("keeps tasks and their history in one file of the application data", async () => {
    const h = harness();
    expect(await h.store.list()).toEqual([]);
    expect(h.access.writeAtomic).not.toHaveBeenCalled();
    const task = await h.store.save(input);
    const first = run("2026-12-22T13:00:00.000Z");
    const recorded = await h.store.record(task.id, () => ({ runs: [first], handledUntil: first.startedAt }));
    expect(recorded).toEqual({ ...task, runs: [first], handledUntil: first.startedAt });
    expect([...h.files.keys()]).toEqual([path]);
    expect(JSON.parse(h.files.get(path) ?? "")).toEqual({ schemaVersion: 1, tasks: [recorded] });
    h.clock.now = new Date("2026-12-22T14:00:00.000Z");
    expect(await h.open().list()).toEqual([recorded]);
    await h.store.delete(task.id);
    expect(await h.open().list()).toEqual([]);
  });

  it("announces every stored change once and no refused one", async () => {
    const h = harness();
    const task = await h.store.save(input);
    expect(h.changed).toHaveBeenCalledTimes(1);
    await h.store.save({ ...edited(task), enabled: false });
    expect(h.changed).toHaveBeenCalledTimes(2);
    await h.store.record(task.id, () => ({ runs: [run("2026-12-22T13:00:00.000Z")] }));
    expect(h.changed).toHaveBeenCalledTimes(3);
    await h.store.list();
    h.access.writeAtomic.mockRejectedValueOnce(Error("disk full"));
    await expect(h.store.save(input)).rejects.toThrow();
    await expect(h.store.save({ ...input, prompt: " " })).rejects.toThrow();
    expect(h.changed).toHaveBeenCalledTimes(3);
    await h.store.delete(task.id);
    expect(h.changed).toHaveBeenCalledTimes(4);
  });

  it("refuses a task outside its contract and more than fifty tasks", async () => {
    const h = harness();
    for (const patch of [{ name: "x".repeat(41) }, { prompt: " " }, { note: "x" }])
      await expect(h.store.save({ ...input, ...patch })).rejects.toMatchObject({ code: "INVALID" });
    expect(h.access.writeAtomic).not.toHaveBeenCalled();
    const task = await h.store.save(input);
    const full = {
      schemaVersion: 1,
      tasks: Array.from({ length: 49 }, () => ({ ...task, id: randomUUID() })),
    };
    h.files.set(path, JSON.stringify(full));
    await h.store.save(input);
    const before = h.files.get(path);
    await expect(h.store.save(input)).rejects.toMatchObject({ code: "INVALID" });
    expect(h.files.get(path)).toBe(before);
    expect(await h.store.list()).toHaveLength(scheduledTaskLimits.tasks);
  });

  it("refuses an invalid record and keeps the task", async () => {
    const h = harness();
    const task = await h.store.save(input);
    await expect(h.store.record(task.id, () => ({ handledUntil: "soon" }))).rejects.toMatchObject({
      code: "INVALID",
    });
    expect(await h.store.list()).toEqual([task]);
  });

  it("keeps the last twenty runs", async () => {
    const h = harness();
    const { id } = await h.store.save(input);
    const runs = Array.from({ length: 25 }, () => run("2026-12-22T13:00:00.000Z"));
    for (const next of runs) await h.store.record(id, (task) => ({ runs: [...task.runs, next] }));
    expect((await h.store.list())[0]?.runs).toEqual(runs.slice(-20));
  });

  it("keeps an active run while later times are skipped", async () => {
    const h = harness();
    const { id } = await h.store.save(input);
    const active = run("2026-12-22T13:00:00.000Z", "running");
    const skipped = Array.from({ length: 25 }, () => run("2026-12-22T14:00:00.000Z", "skipped"));
    for (const next of [active, ...skipped])
      await h.store.record(id, (task) => ({ runs: [...task.runs, next] }));
    expect((await h.store.list())[0]?.runs).toEqual([active, ...skipped.slice(-19)]);
  });

  it("counts the times of a new, retimed or enabled task from now", async () => {
    const h = harness();
    const saved = await h.store.save(input);
    expect(saved).toMatchObject({ handledUntil: "2026-12-22T12:30:00.000Z", runs: [] });
    const at = (time: string) => {
      h.clock.now = new Date(time);
    };

    at("2026-12-22T15:10:00.000Z");
    const when = { ...input.when, minutes: 30 } as ScheduledTaskInput["when"];
    const retimed = await h.store.save({ ...edited(saved), when });
    expect(retimed.handledUntil).toBe("2026-12-22T15:10:00.000Z");
    expect(isDue(retimed, h.clock.now)).toBe(false);

    at("2026-12-22T16:10:00.000Z");
    const paused = await h.store.save({ ...edited(retimed), enabled: false });
    expect(paused.handledUntil).toBe(retimed.handledUntil);
    at("2026-12-22T18:10:00.000Z");
    const enabled = await h.store.save({ ...edited(paused), enabled: true });
    expect(enabled.handledUntil).toBe("2026-12-22T18:10:00.000Z");
    expect(isDue(enabled, h.clock.now)).toBe(false);
    expect(await h.store.list()).toEqual([enabled]);
  });

  it("keeps a missed time due and the history when only the text changes", async () => {
    const h = harness();
    const task = await h.store.save(input);
    const { runs } = await h.store.record(task.id, () => ({ runs: [run("2026-12-22T12:31:00.000Z")] }));
    h.clock.now = new Date("2026-12-22T15:10:00.000Z");
    const renamed = await h.store.save({ ...edited(task), name: "Build", prompt: "Build and test." });
    expect(renamed).toEqual({ ...task, name: "Build", prompt: "Build and test.", runs });
    expect(isDue(renamed, h.clock.now)).toBe(true);
  });

  it("resumes the tasks after the clock was set back", async () => {
    const h = harness();
    const [ahead, other] = [await h.store.save(input), await h.store.save({ ...input, name: "Report" })];
    await h.store.record(other.id, () => ({ handledUntil: "2026-12-22T08:00:00.000Z" }));
    h.clock.now = new Date("2026-12-22T09:30:00.000Z");
    const writes = h.access.writeAtomic.mock.calls.length;
    const [resumed, untouched] = await h.store.list();
    expect(resumed).toEqual({ ...ahead, handledUntil: "2026-12-22T09:30:00.000Z" });
    expect(untouched?.handledUntil).toBe("2026-12-22T08:00:00.000Z");
    h.clock.now = new Date("2026-12-22T10:00:00.000Z");
    const [later] = await h.store.list();
    expect(later).toEqual(resumed);
    expect(isDue(later, h.clock.now)).toBe(true);
    expect(h.access.writeAtomic).toHaveBeenCalledTimes(writes + 1);
  });

  it("refuses a change to a task that does not exist", async () => {
    const h = harness();
    const [kept, gone] = [await h.store.save(input), await h.store.save(input)];
    await h.store.delete(gone.id);
    const writes = h.access.writeAtomic.mock.calls.length;
    const change = vi.fn(() => ({ enabled: false }));
    await expect(h.store.save(edited(gone))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(h.store.record(gone.id, change)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(h.store.delete(gone.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(change).not.toHaveBeenCalled();
    expect(h.access.writeAtomic).toHaveBeenCalledTimes(writes);
    expect(await h.store.list()).toEqual([kept]);
  });

  it("reports a damaged file, leaves it as it is and reads it again once it is repaired", async () => {
    const source = harness();
    const task = await source.store.save(input);
    const valid = { schemaVersion: 1, tasks: [task] };
    const damaged = [
      "",
      "{broken",
      "[]",
      JSON.stringify({ tasks: [task] }),
      JSON.stringify({ ...valid, schemaVersion: 2 }),
      JSON.stringify({ ...valid, note: "x" }),
      JSON.stringify({ ...valid, tasks: [{ ...task, mode: "full" }] }),
      JSON.stringify({ ...valid, tasks: [{ ...task, note: "x" }] }),
      JSON.stringify({ ...valid, tasks: [task, task] }),
    ];
    for (const content of damaged) {
      const h = harness(content);
      expect(h.access.read).not.toHaveBeenCalled();
      const error = { code: "INVALID", messageKey: "schedule.fileDamaged", params: { file: path } };
      await expect(h.store.list(), content).rejects.toEqual(error);
      await expect(h.store.save(input), content).rejects.toEqual(error);
      await expect(
        h.store.record(task.id, () => ({})),
        content,
      ).rejects.toEqual(error);
      await expect(h.store.delete(task.id), content).rejects.toEqual(error);
      expect(h.access.writeAtomic).not.toHaveBeenCalled();
      expect(h.files.get(path)).toBe(content);
      h.files.set(path, JSON.stringify(valid));
      expect(await h.store.list()).toEqual([task]);
    }
  });

  it("keeps the previous tasks when a write fails and accepts the next change", async () => {
    const h = harness();
    const task = await h.store.save(input);
    const before = h.files.get(path);
    const full = new Error("disk full");
    h.access.writeAtomic.mockRejectedValueOnce(full);
    await expect(h.store.save({ ...edited(task), name: "Lost" })).rejects.toBe(full);
    expect(h.files.get(path)).toBe(before);
    expect(await h.store.list()).toEqual([task]);
    expect(await h.store.save({ ...edited(task), name: "Kept" })).toMatchObject({ name: "Kept" });
    expect(await h.store.list()).toMatchObject([{ name: "Kept" }]);
  });

  it("applies overlapping changes one after another", async () => {
    const h = harness();
    const task = await h.store.save(input);
    let open = 0;
    let most = 0;
    h.access.writeAtomic.mockImplementation(async (file, content) => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setImmediate(resolve));
      h.files.set(file, content);
      open--;
    });
    const first = run("2026-12-22T13:00:00.000Z");
    const [, , , listed] = await Promise.all([
      h.store.save({ ...edited(task), name: "Renamed" }),
      h.store.record(task.id, ({ runs }) => ({ runs: [...runs, first] })),
      h.store.save({ ...input, name: "Second" }),
      h.store.list(),
    ]);
    expect(most).toBe(1);
    expect(listed).toMatchObject([{ name: "Renamed", runs: [first] }, { name: "Second" }]);
    expect(JSON.parse(h.files.get(path) ?? "").tasks).toEqual(listed);
  });
});
