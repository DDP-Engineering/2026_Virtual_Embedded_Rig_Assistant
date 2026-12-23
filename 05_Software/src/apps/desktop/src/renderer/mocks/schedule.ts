import { channels, nextTime, type ScheduledTask, type TaskRun, veraError } from "@vera/shared";

const RUN_MS = 1500;
const hours = (count: number) => new Date(Date.now() - count * 3_600_000).toISOString();
const run = (startedHoursAgo: number, patch: Partial<TaskRun>): TaskRun => ({
  id: crypto.randomUUID(),
  sessionId: null,
  reason: "time",
  startedAt: hours(startedHoursAgo),
  finishedAt: hours(startedHoursAgo - 0.1),
  result: "completed",
  ...patch,
});

/** Tasks whose last runs ended in different ways. Their old sessions no longer exist. */
function sampleTasks({ folder, id, name }: ScheduledTask["workbench"]): ScheduledTask[] {
  const sessionId = "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const base = {
    enabled: true,
    workbench: { folder, id, name },
    modelRef: null,
    reasoning: null,
    role: null,
    mode: "auto-edit" as const,
    runMissed: true,
    handledUntil: hours(0),
  };
  return [
    {
      ...base,
      id: crypto.randomUUID(),
      name: "Nightly build",
      prompt: "Build the firmware, run the unit tests and list every new warning.",
      when: { kind: "days", time: "02:00", days: [1, 2, 3, 4, 5] },
      runs: [
        run(49, { sessionId, reason: "missed" }),
        run(25, { result: "limit", sessionId }),
        run(6, { sessionId }),
      ],
    },
    {
      ...base,
      id: crypto.randomUUID(),
      name: "Check the serial log",
      mode: "ask",
      prompt: "Read the newest serial log and report resets and brown-outs.",
      when: { kind: "interval", minutes: 120, from: hours(1) },
      runs: [
        run(3, { result: "skipped" }),
        run(1, { result: "failed", error: { ...veraError("INVALID"), messageKey: "provider.noModel" } }),
      ],
    },
    {
      ...base,
      id: crypto.randomUUID(),
      name: "Release checklist",
      enabled: false,
      prompt: "Go through the release checklist.",
      when: { kind: "once", date: hours(72).slice(0, 10), time: "09:00" },
      runs: [run(72, { result: "stopped", sessionId, reason: "manual" })],
    },
    {
      ...base,
      id: crypto.randomUUID(),
      name: "Weekly report",
      workbench: { folder: "/mock/moved-board", id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0D", name: "Moved board" },
      prompt: "Summarize the week.",
      when: { kind: "days", time: "16:30", days: [5] },
      runs: [
        run(100, {
          result: "failed",
          error: { ...veraError("NOT_FOUND"), messageKey: "workbench.missing" },
        }),
      ],
    },
  ];
}

export class MockSchedule {
  private tasks: ScheduledTask[];
  constructor(
    private readonly host: {
      workbench: ScheduledTask["workbench"] | undefined;
      /** A new session of the workbench, or null when the workbench is not the shown one. */
      createSession: (workbenchId: string) => string | null;
      changed: () => void;
    },
  ) {
    this.tasks = host.workbench ? sampleTasks(host.workbench) : [];
  }

  invoke(channel: string, data: unknown): unknown {
    if (channel === "schedule.list") {
      const now = new Date();
      return this.tasks.map((task) => ({
        ...task,
        next: (task.enabled && nextTime(task.when, now)?.toISOString()) || null,
      }));
    }
    if (channel === "schedule.save") {
      const { acknowledged, ...input } = channels["schedule.save"].request.parse(data);
      if (input.mode === "bypass" && !acknowledged) throw veraError("DENIED");
      const handledUntil = new Date().toISOString();
      const stored = input.id === undefined ? { runs: [], handledUntil } : this.task(input.id);
      const task = { ...stored, ...input, id: input.id ?? crypto.randomUUID() };
      this.tasks = input.id
        ? this.tasks.map((entry) => (entry.id === task.id ? task : entry))
        : [...this.tasks, task];
      this.host.changed();
      return task;
    }
    const { id } = channels["schedule.run"].request.parse(data);
    const task = this.task(id);
    if (channel === "schedule.delete") this.tasks = this.tasks.filter((entry) => entry !== task);
    else {
      if (task.runs.at(-1)?.result === "running") throw veraError("BUSY");
      const sessionId = this.host.createSession(task.workbench.id);
      this.record(id, run(0, { sessionId, reason: "manual", result: "running", finishedAt: null }));
      setTimeout(() => {
        const started = this.tasks.find((entry) => entry.id === id)?.runs.at(-1);
        if (started) this.record(id, { ...started, result: "completed", finishedAt: hours(0) });
      }, RUN_MS);
    }
    this.host.changed();
    return {};
  }

  private task(id: string): ScheduledTask {
    const task = this.tasks.find((entry) => entry.id === id);
    if (!task) throw veraError("NOT_FOUND");
    return task;
  }

  private record(id: string, latest: TaskRun): void {
    this.tasks = this.tasks.map((task) =>
      task.id === id
        ? { ...task, runs: [...task.runs.filter((entry) => entry.id !== latest.id), latest] }
        : task,
    );
    this.host.changed();
  }
}
