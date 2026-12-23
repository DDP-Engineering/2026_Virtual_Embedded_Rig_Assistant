import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  type ScheduledTask,
  type ScheduledTaskInput,
  scheduledTaskInputSchema,
  scheduledTaskLimits,
  scheduledTaskSchema,
  type TaskRun,
  veraError,
} from "@vera/shared";
import { z } from "zod";
import type { FileAccess } from "../ports.js";
import { WriteQueue } from "../workbench/write-queue.js";

const storedSchema = z.strictObject({
  schemaVersion: z.literal(1),
  tasks: z
    .array(scheduledTaskSchema)
    .max(scheduledTaskLimits.tasks)
    .refine((tasks) => new Set(tasks.map(({ id }) => id)).size === tasks.length, "Use a unique id per task."),
});

/** What the scheduler records about a task. The user edits the rest. */
export type ScheduledTaskRecord = Partial<Pick<ScheduledTask, "enabled" | "handledUntil" | "runs">>;

/** Drops the oldest finished runs. An active one stays, because its result is still to be recorded. */
function lastRuns(runs: readonly TaskRun[]): TaskRun[] {
  let excess = runs.length - scheduledTaskLimits.runs;
  return runs.filter(({ result }) => result === "running" || excess-- <= 0);
}

/**
 * The scheduled tasks of this user. Every operation reads the file again, one after another, so that a
 * damaged file is reported by each of them and never overwritten.
 */
export class ScheduledTaskStore {
  private readonly path: string;
  private readonly queue = new WriteQueue();

  constructor(
    private readonly host: { files: FileAccess; userData: string; now: () => Date; changed: () => void },
  ) {
    this.path = join(host.userData, "scheduled-tasks.json");
  }

  list(): Promise<ScheduledTask[]> {
    return this.queue.run(async () => {
      const tasks = await this.read();
      const now = this.host.now();
      // The clock was set back. The tasks would stay silent until it reaches the old moment again.
      const ahead = (task: ScheduledTask) => new Date(task.handledUntil) > now;
      if (!tasks.some(ahead)) return tasks;
      const resumed = tasks.map((task) =>
        ahead(task) ? { ...task, handledUntil: now.toISOString() } : task,
      );
      await this.write(resumed);
      return resumed;
    });
  }

  /** Saves what the user edited: a new task without an `id`, otherwise the task with that `id`. */
  async save(input: ScheduledTaskInput): Promise<ScheduledTask> {
    const parsed = scheduledTaskInputSchema.safeParse(input);
    if (!parsed.success) throw veraError("INVALID");
    const { id, ...edited } = parsed.data;
    if (id !== undefined)
      return this.change(id, (task) => {
        const restarts =
          (edited.enabled && !task.enabled) || JSON.stringify(edited.when) !== JSON.stringify(task.when);
        return { ...task, ...edited, ...(restarts && { handledUntil: this.host.now().toISOString() }) };
      });
    return this.queue.run(async () => {
      const task = { ...edited, id: randomUUID(), handledUntil: this.host.now().toISOString(), runs: [] };
      await this.write([...(await this.read()), task]);
      return task;
    });
  }

  /** Records what the scheduler did, exactly as given, except that only the last runs are kept. */
  record(id: string, change: (task: ScheduledTask) => ScheduledTaskRecord): Promise<ScheduledTask> {
    return this.change(id, (task) => {
      const next = { ...task, ...change(task) };
      return { ...next, runs: lastRuns(next.runs) };
    });
  }

  delete(id: string): Promise<void> {
    return this.queue.run(async () => {
      const tasks = await this.read();
      const kept = tasks.filter((task) => task.id !== id);
      if (kept.length === tasks.length) throw veraError("NOT_FOUND");
      await this.write(kept);
    });
  }

  private change(id: string, next: (task: ScheduledTask) => ScheduledTask): Promise<ScheduledTask> {
    return this.queue.run(async () => {
      const tasks = await this.read();
      const task = tasks.find((entry) => entry.id === id);
      if (!task) throw veraError("NOT_FOUND");
      const changed = next(task);
      await this.write(tasks.map((entry) => (entry === task ? changed : entry)));
      return changed;
    });
  }

  private async read(): Promise<ScheduledTask[]> {
    const raw = await this.host.files.read(this.path);
    if (raw === undefined) return [];
    try {
      return storedSchema.parse(JSON.parse(raw)).tasks;
    } catch {
      throw { ...veraError("INVALID"), messageKey: "schedule.fileDamaged", params: { file: this.path } };
    }
  }

  private async write(tasks: ScheduledTask[]): Promise<void> {
    const stored = storedSchema.safeParse({ schemaVersion: 1, tasks });
    if (!stored.success) throw veraError("INVALID");
    await this.host.files.writeAtomic(this.path, JSON.stringify(stored.data, null, 2));
    this.host.changed();
  }
}
