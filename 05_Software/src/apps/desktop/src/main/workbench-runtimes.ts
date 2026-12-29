import type { WorkbenchOpenGuard, WorkbenchService } from "@vera/core";
import { veraError, type WorkbenchCreate, type WorkbenchSnapshot } from "@vera/shared";
import type { SessionsHost } from "./sessions.js";

export interface WorkbenchRuntime {
  readonly workbench: Pick<
    WorkbenchService,
    "locate" | "open" | "create" | "close" | "getSnapshot" | "getDatabase"
  >;
  readonly sessions: Pick<SessionsHost, "lifecycle" | "close" | "idle" | "busy" | "beginShutdown">;
}

/** Accepts the workbench that was chosen earlier: not another one in its folder, nor one held elsewhere. */
export function sameWorkbench(target: { folder: string; id: string }) {
  return (snapshot: Pick<WorkbenchSnapshot, "folder" | "config" | "readOnly">): void => {
    if (snapshot.folder !== target.folder || snapshot.config.id !== target.id) throw veraError("NOT_FOUND");
    if (snapshot.readOnly) throw veraError("DENIED");
  };
}

function folderOf(runtime: WorkbenchRuntime): string | undefined {
  try {
    return runtime.workbench.getSnapshot().folder;
  } catch {
    return undefined;
  }
}

async function each<R>(runtimes: readonly R[], step: (runtime: R) => Promise<unknown>): Promise<void> {
  const results = await Promise.allSettled(runtimes.map(step));
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}

export class WorkbenchRuntimes<R extends WorkbenchRuntime> {
  private current: R;
  private readonly retained = new Map<string, R>();
  private readonly terminalLeases = new Map<R, number>();
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private shutdown = false;
  private closingSessions: Promise<void> | undefined;
  constructor(
    private readonly options: {
      create: (settled: () => void) => R;
      stopPrograms: (folder: string) => Promise<void>;
      log?: (event: string) => void;
      changed?: () => void;
    },
  ) {
    this.current = this.make();
  }
  get foreground(): R {
    return this.current;
  }
  all(): R[] {
    return [this.current, ...this.retained.values()];
  }
  open(input: string, guard?: WorkbenchOpenGuard): Promise<WorkbenchSnapshot> {
    return this.lifecycle(async () => {
      const folder = await this.current.workbench.locate(input);
      if (guard && folder !== input) throw veraError("NOT_FOUND");
      const target = this.target(folder);
      if (guard && folderOf(target) === folder) {
        const snapshot = target.workbench.getSnapshot();
        guard(snapshot, target.workbench.getDatabase());
        await this.promote(target);
        return snapshot;
      }
      const snapshot = await target.sessions.lifecycle(() => target.workbench.open(input, guard), false);
      await this.promote(target);
      return snapshot;
    });
  }
  create(
    input: string,
    name: string,
    initial: Pick<WorkbenchCreate, "config" | "instructions"> = {},
  ): Promise<WorkbenchSnapshot> {
    return this.lifecycle(async () => {
      const target = folderOf(this.current) === undefined ? this.current : this.make();
      const snapshot = await target.sessions.lifecycle(
        () => target.workbench.create(input, name, initial),
        false,
      );
      await this.promote(target);
      return snapshot;
    });
  }
  close(): Promise<void> {
    return this.lifecycle(async () => {
      const current = this.current;
      const folder = folderOf(current);
      if (folder && this.terminalLeases.has(current)) {
        this.retained.set(folder, current);
        this.current = this.make();
      } else await this.release(current, folder);
    });
  }
  acquire(input: string, guard?: WorkbenchOpenGuard) {
    return this.lifecycle(async () => {
      const folder = await this.current.workbench.locate(input);
      if (guard && folder !== input) throw veraError("NOT_FOUND");
      const runtime =
        folderOf(this.current) === folder ? this.current : (this.retained.get(folder) ?? this.make());
      if (!folderOf(runtime)) {
        await runtime.sessions.lifecycle(() => runtime.workbench.open(folder, guard), false);
        this.retained.set(folder, runtime);
      } else guard?.(runtime.workbench.getSnapshot(), runtime.workbench.getDatabase());
      this.terminalLeases.set(runtime, (this.terminalLeases.get(runtime) ?? 0) + 1);
      let released = false;
      return {
        runtime,
        release: () =>
          this.serial(async () => {
            if (released) return;
            released = true;
            const n = (this.terminalLeases.get(runtime) ?? 1) - 1;
            if (n) {
              this.terminalLeases.set(runtime, n);
              return;
            }
            this.terminalLeases.delete(runtime);
            if (
              !this.shutdown &&
              runtime !== this.current &&
              this.retained.get(folder) === runtime &&
              runtime.sessions.idle()
            ) {
              this.retained.delete(folder);
              await this.retire(runtime, folder);
              this.announce();
            }
          }),
      };
    });
  }
  /**
   * Whether a quit would stop work of any open workbench, current or background: a running turn, a waiting
   * approval, or a session operation in flight, which can be a message on its way to a turn.
   */
  working(): boolean {
    return this.all().some((runtime) => runtime.sessions.busy());
  }
  beginShutdown(): boolean {
    if (this.pending || this.terminalLeases.size || this.all().some((runtime) => runtime.sessions.busy()))
      return false;
    this.shutdown = true;
    for (const runtime of this.all()) runtime.sessions.beginShutdown();
    return true;
  }
  closeSessions(): Promise<void> {
    this.shutdown = true;
    const closing = this.serial(() => each(this.all(), (runtime) => runtime.sessions.close()));
    this.closingSessions = closing;
    const done = () => {
      if (this.closingSessions === closing) this.closingSessions = undefined;
    };
    void closing.then(done, done);
    return closing;
  }
  closeWorkbenches(): Promise<void> {
    this.shutdown = true;
    const close = () => each(this.all(), (runtime) => runtime.workbench.close());
    return this.closingSessions ? close() : this.serial(close);
  }
  private make(): R {
    const runtime: R = this.options.create(() => this.settled(runtime));
    return runtime;
  }
  private target(folder: string): R {
    const current = folderOf(this.current);
    if (current === folder) return this.current;
    return this.retained.get(folder) ?? (current === undefined ? this.current : this.make());
  }
  private async promote(target: R): Promise<void> {
    const previous = this.current;
    if (target === previous) return;
    for (const [folder, runtime] of this.retained) if (runtime === target) this.retained.delete(folder);
    this.current = target;
    const folder = folderOf(previous);
    if (folder === undefined) return;
    if (!previous.sessions.idle() || this.terminalLeases.has(previous)) this.retained.set(folder, previous);
    else await this.retire(previous, folder);
  }
  private settled(runtime: R): void {
    if (this.shutdown || ![...this.retained.values()].includes(runtime) || !runtime.sessions.idle()) return;
    void this.serial(async () => {
      const folder = folderOf(runtime);
      if (this.shutdown || folder === undefined || this.retained.get(folder) !== runtime) return;
      if (!runtime.sessions.idle() || this.terminalLeases.has(runtime)) return;
      this.retained.delete(folder);
      await this.retire(runtime, folder);
      this.announce();
    });
  }
  private async retire(runtime: R, folder: string): Promise<void> {
    try {
      await this.release(runtime, folder);
    } catch {
      this.retained.set(folder, runtime);
      this.options.log?.("workbench.release.failed");
    }
  }
  private release(runtime: R, folder: string | undefined): Promise<void> {
    return runtime.sessions.lifecycle(async () => {
      if (folder !== undefined) await this.options.stopPrograms(folder);
      await runtime.workbench.close();
    });
  }
  private lifecycle<T>(operation: () => Promise<T>): Promise<T> {
    if (this.shutdown) return Promise.reject(veraError("BUSY"));
    this.pending++;
    return this.serial(async () => {
      if (this.shutdown) throw veraError("BUSY");
      return operation();
    }).finally(() => {
      this.pending--;
      this.announce();
    });
  }
  private announce(): void {
    try {
      this.options.changed?.();
    } catch {}
  }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation);
    this.queue = next.then(
      () => {},
      () => {},
    );
    return next;
  }
}
