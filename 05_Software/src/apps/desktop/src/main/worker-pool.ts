import { NodeWorkerPool, type WorkerHostOptions } from "@vera/core";
export function createDesktopWorkerPool(options: WorkerHostOptions = {}) {
  return new NodeWorkerPool(new URL("./grep-worker.js", import.meta.url), options);
}
