import { randomUUID } from "node:crypto";
import {
  type ScheduledTaskRecord,
  type ScheduledTaskStore,
  type TurnAdmission,
  turnLimitError,
  WriteQueue,
} from "@vera/core";
import {
  dueTime,
  type ScheduledTask,
  type TaskRun,
  type VeraError,
  veraError,
  veraErrorSchema,
} from "@vera/shared";

export const CHECK_MS = 30_000;
/** A time further in the past was missed: VERA was closed or the computer slept. */
const MISSED_MS = 10 * 60_000;
const UNARCHIVED_RUNS = 10;

export interface RunEnd {
  result: "completed" | "stopped" | "limit" | "failed";
  error?: VeraError;
}

/** The workbench of a task, kept open until it is released. */
export interface TaskWorkbench {
  /** Sends the prompt of the task in a new session. `end` settles with the turn and never rejects. */
  start(task: ScheduledTask, title: string): Promise<{ sessionId: string; end: Promise<RunEnd> }>;
  /** Archives those of the sessions that the user did not continue. */
  archive(sessionIds: readonly string[]): Promise<void>;
  release(): Promise<void>;
}

export interface FailedRun {
  runId: string;
  workbench: ScheduledTask["workbench"];
  sessionId: string | null;
}

interface StartedRun {
  run: TaskRun;
  /** The sessions that are old enough to archive once this run is completed. */
  older: string[];
  /** For a run at its time: what to restore when no turn is free after all. */
  timed?: { due: Date; handledBefore: string } | undefined;
}

const knownError = (error: unknown): VeraError | undefined => veraErrorSchema.safeParse(error).data;

function sessionTitle(name: string, start: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const date = `${start.getFullYear()}-${two(start.getMonth() + 1)}-${two(start.getDate())}`;
  return `${name} ${date} ${two(start.getHours())}:${two(start.getMinutes())}`;
}

/** Deals with the times of the task up to `now`. A one-time task has none left and turns off. */
function handled(task: ScheduledTask, due: Date, now: Date): ScheduledTaskRecord {
  // The user paused the task or changed its time since the check listed it.
  if (!task.enabled || new Date(task.handledUntil) >= due) throw veraError("NOT_FOUND");
  return { handledUntil: now.toISOString(), ...(task.when.kind === "once" && { enabled: false }) };
}

/** Runs the scheduled tasks at their times. It decides when a run starts and records what happened. */
export class TaskScheduler {
  private timer: ReturnType<typeof setInterval> | undefined;
  private stopped = false;
  private checkQueued = false;
  private checkFailed = false;
  /** Checks, requests to run at once and ends of runs, so that none sees another one half done. */
  private readonly steps = new WriteQueue();
  /** By task: its run, from the start to the record of its result. */
  private readonly active = new Map<string, { runId: string; hasTurn: boolean }>();
  /** By task: the last due time that waited for a free turn, and the reason it had when it became due. */
  private readonly waiting = new Map<string, { due: number; reason: TaskRun["reason"] }>();
  private readonly unfinished = new Set<Promise<void>>();

  constructor(
    private readonly options: {
      store: Pick<ScheduledTaskStore, "list" | "record">;
      now: () => Date;
      turns: Pick<TurnAdmission, "state">;
      open: (workbench: ScheduledTask["workbench"]) => Promise<TaskWorkbench>;
      failed: (run: FailedRun) => void;
      log: (event: string, error: unknown) => void;
    },
  ) {}

  start(): void {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => this.check(), CHECK_MS);
    this.check();
  }

  /** Looks for due tasks now. For the moments when one can be due earlier than the next check. */
  check(): void {
    if (!this.timer || this.checkQueued) return;
    this.checkQueued = true;
    void this.steps.run(async () => {
      this.checkQueued = false;
      await this.runDueTasks();
    });
  }

  /** Runs a task at once and leaves its times as they are. Settles when the run is recorded. */
  runNow(id: string): Promise<void> {
    return this.steps.run(async () => {
      if (this.stopped || this.active.has(id)) throw veraError("BUSY");
      if (!this.turnFree()) throw turnLimitError(this.options.turns.state().limit);
      await this.begin(id, "manual");
    });
  }

  /** Looks for no due tasks until the next start. Active runs go on. */
  pause(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Starts nothing more. Settles when the result of every active run is recorded. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.pause();
    await this.steps.drain();
    await Promise.all(this.unfinished);
  }

  private async runDueTasks(): Promise<void> {
    const failures: unknown[] = [];
    try {
      for (const task of await this.options.store.list()) {
        if (!this.timer) return;
        try {
          await this.interrupt(task);
          await this.runIfDue(task);
        } catch (error) {
          // The user deleted the task or its due time since it was listed.
          if (knownError(error)?.code !== "NOT_FOUND") failures.push(error);
        }
      }
    } catch (error) {
      failures.push(error);
    }
    if (failures.length && !this.checkFailed) this.options.log("schedule.check.failed", failures[0]);
    this.checkFailed = failures.length > 0;
  }

  /** A run that is stored as running and not active here ended with an earlier VERA. */
  private async interrupt(task: ScheduledTask): Promise<void> {
    const lost = ({ id, result }: TaskRun) => result === "running" && this.active.get(task.id)?.runId !== id;
    if (!task.runs.some(lost)) return;
    const finishedAt = this.options.now().toISOString();
    await this.options.store.record(task.id, ({ runs }) => ({
      runs: runs.map((run) => (lost(run) ? { ...run, result: "interrupted", finishedAt } : run)),
    }));
  }

  private async runIfDue(task: ScheduledTask): Promise<void> {
    const now = this.options.now();
    const due = task.enabled ? dueTime(task.when, new Date(task.handledUntil), now) : undefined;
    if (!due) return;
    const waited = this.waiting.get(task.id);
    const missed = now.getTime() - due.getTime() > MISSED_MS;
    const reason = waited?.due === due.getTime() ? waited.reason : missed ? "missed" : "time";
    if (this.active.has(task.id) || (reason === "missed" && !task.runMissed))
      await this.skip(task.id, reason, due, now);
    else if (this.turnFree()) await this.begin(task.id, reason, due);
    else this.waiting.set(task.id, { due: due.getTime(), reason });
  }

  /** A run that is still opening its workbench is about to take a turn, so it counts as one. */
  private turnFree(): boolean {
    const { active, limit } = this.options.turns.state();
    const opening = [...this.active.values()].filter(({ hasTurn }) => !hasTurn).length;
    return active + opening < limit;
  }

  private async skip(id: string, reason: TaskRun["reason"], due: Date, now: Date): Promise<void> {
    const time = due.toISOString();
    const run = { id: randomUUID(), sessionId: null, reason, startedAt: time, finishedAt: time };
    await this.options.store.record(id, (task) => ({
      ...handled(task, due, now),
      runs: [...task.runs, { ...run, result: "skipped" }],
    }));
  }

  /** Records the start first: a run that ends VERA must not start again at the next launch. */
  private async begin(id: string, reason: TaskRun["reason"], due?: Date): Promise<void> {
    const now = this.options.now();
    const run: TaskRun = {
      id: randomUUID(),
      sessionId: null,
      reason,
      startedAt: now.toISOString(),
      finishedAt: null,
      result: "running",
    };
    let handledBefore = "";
    let older: string[] = [];
    const task = await this.options.store.record(id, (stored) => {
      handledBefore = stored.handledUntil;
      // Storing the new run can already drop the oldest one from the history.
      older = stored.runs
        .filter(({ result }) => result === "completed")
        .slice(0, 1 - UNARCHIVED_RUNS)
        .flatMap(({ sessionId }) => sessionId ?? []);
      return { ...(due && handled(stored, due, now)), runs: [...stored.runs, run] };
    });
    this.active.set(id, { runId: run.id, hasTurn: false });
    const work = this.execute(task, { run, older, timed: due && { due, handledBefore } })
      .catch((error) => this.options.log("schedule.run.failed", error))
      .finally(() => this.unfinished.delete(work));
    this.unfinished.add(work);
  }

  private async execute(task: ScheduledTask, { run: started, older, timed }: StartedRun): Promise<void> {
    let workbench: TaskWorkbench | undefined;
    let run = started;
    let refused: StartedRun["timed"];
    try {
      try {
        workbench = await this.options.open(task.workbench);
        if (this.stopped) throw veraError("BUSY");
        const { sessionId, end } = await workbench.start(
          task,
          sessionTitle(task.name, new Date(run.startedAt)),
        );
        run = { ...run, sessionId };
        this.active.set(task.id, { runId: run.id, hasTurn: true });
        await this.record(task.id, run);
        run = { ...run, ...(await end) };
      } catch (error) {
        const known = knownError(error);
        if (known?.code === "TURN_LIMIT") refused = timed;
        if (!known) this.options.log("schedule.run.failed", error);
        run = {
          ...run,
          ...(this.stopped
            ? { result: "stopped" }
            : { result: "failed", error: known ?? veraError("INTERNAL") }),
        };
      }
      run = { ...run, finishedAt: this.options.now().toISOString() };
      await this.steps.run(async () => {
        if (refused) await this.putBack(task.id, run, refused);
        else await this.record(task.id, run);
        this.active.delete(task.id);
      });
      if (refused) return;
      if (run.result === "failed")
        this.options.failed({ runId: run.id, workbench: task.workbench, sessionId: run.sessionId });
      if (run.result === "completed" && older.length && !this.stopped) await workbench?.archive(older);
    } finally {
      await workbench?.release();
    }
  }

  private record(id: string, run: TaskRun): Promise<void> {
    return this.change(id, ({ runs }) => ({
      runs: runs.map((entry) => (entry.id === run.id ? run : entry)),
    }));
  }

  /** No turn was free after all: the task is due again at the next check, with the reason it had. */
  private putBack(
    id: string,
    run: TaskRun,
    { due, handledBefore }: NonNullable<StartedRun["timed"]>,
  ): Promise<void> {
    this.waiting.set(id, { due: due.getTime(), reason: run.reason });
    return this.change(id, (task) => ({
      runs: task.runs.filter((entry) => entry.id !== run.id),
      // Another moment means a later time: one that was skipped meanwhile, or one that the user set.
      ...(task.handledUntil === run.startedAt && {
        handledUntil: handledBefore,
        ...(task.when.kind === "once" && { enabled: true }),
      }),
    }));
  }

  /** The turn goes on whether or not its task can still be recorded. */
  private async change(id: string, change: (task: ScheduledTask) => ScheduledTaskRecord): Promise<void> {
    try {
      await this.options.store.record(id, change);
    } catch (error) {
      if (knownError(error)?.code !== "NOT_FOUND") this.options.log("schedule.record.failed", error);
    }
  }
}
