import { type AppEvent, veraError } from "@vera/shared";

type Progress = Extract<AppEvent, { type: "plugins.provision.progress" }>;
type Target = Pick<Progress, "id" | "workbenchId">;
type Report = (stage: Exclude<Progress["stage"], "queued">, program?: string) => void;

/** Keeps one cancellable dependency operation per plugin and scope. */
export class PluginProvisionJobs {
  private readonly jobs = new Map<string, AbortController>();
  private readonly pending = new Set<Promise<unknown>>();
  private closed = false;
  constructor(private readonly emit: (event: Progress) => void) {}

  async run<T>(target: Target, action: (signal: AbortSignal, report: Report) => Promise<T>): Promise<T> {
    const key = this.key(target);
    if (this.closed || this.jobs.has(key)) throw veraError("BUSY");
    const controller = new AbortController();
    this.jobs.set(key, controller);
    this.emit({ type: "plugins.provision.progress", ...target, stage: "queued" });
    const done = Promise.resolve().then(() =>
      action(controller.signal, (stage, program) => {
        if (!controller.signal.aborted)
          this.emit({ type: "plugins.provision.progress", ...target, stage, ...(program && { program }) });
      }),
    );
    this.pending.add(done);
    try {
      return await done;
    } catch (error) {
      if (controller.signal.aborted) throw { code: "DENIED", messageKey: "plugins.installCancelled" };
      throw error;
    } finally {
      this.jobs.delete(key);
      this.pending.delete(done);
    }
  }

  cancel(target: Target): void {
    this.jobs.get(this.key(target))?.abort();
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const controller of this.jobs.values()) controller.abort();
    await Promise.allSettled(this.pending);
  }

  private key({ id, workbenchId }: Target): string {
    return JSON.stringify([workbenchId, id]);
  }
}
