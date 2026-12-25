import { Worker } from "node:worker_threads";
import { type PluginInstalled, pluginInstalledSchema, veraError } from "@vera/shared";

export class PluginListingHost {
  private readonly pending = new Map<
    string,
    { worker: Worker; result: Promise<PluginInstalled[]>; reject: (error: unknown) => void; stale?: boolean }
  >();
  private closed = false;
  constructor(
    private readonly root: string,
    private readonly entry = new URL("./plugin-list-worker.js", import.meta.url),
  ) {}
  /** After a change of a plugin: a listing that already runs may have read the plugin before the change. */
  invalidate(): void {
    for (const item of this.pending.values()) item.stale = true;
  }
  list(workbench?: string, refresh = false): Promise<PluginInstalled[]> {
    if (this.closed) return Promise.reject(veraError("BUSY"));
    const key = JSON.stringify([this.root, workbench ?? ""]);
    const existing = this.pending.get(key);
    if (existing) {
      if (!refresh && !existing.stale) return existing.result;
      const readAgain = () => this.list(workbench, refresh);
      return existing.result.then(readAgain, readAgain);
    }
    const worker = new Worker(this.entry, { workerData: { root: this.root, workbench } });
    let rejectResult: (error: unknown) => void = () => {};
    const result = new Promise<PluginInstalled[]>((resolve, reject) => {
      rejectResult = reject;
      worker.once("message", (message) => {
        if (message?.error) {
          reject(message.error);
          return;
        }
        const parsed = pluginInstalledSchema.array().max(1024).safeParse(message?.plugins);
        if (parsed.success) resolve(parsed.data);
        else reject(veraError("INTERNAL"));
      });
      worker.once("error", () => reject(veraError("INTERNAL")));
      worker.once("exit", () => reject(veraError("INTERNAL")));
    });
    this.pending.set(key, { worker, result, reject: rejectResult });
    const timeout = setTimeout(() => rejectResult(veraError("BUSY")), 60_000);
    void result
      .finally(() => {
        clearTimeout(timeout);
        if (this.pending.get(key)?.result === result) this.pending.delete(key);
        return worker.terminate();
      })
      .catch(() => {});
    return result;
  }
  async close(): Promise<void> {
    this.closed = true;
    const pending = [...this.pending.values()];
    for (const item of pending) item.reject(veraError("BUSY"));
    await Promise.allSettled(pending.map((item) => item.worker.terminate()));
    this.pending.clear();
  }
}
