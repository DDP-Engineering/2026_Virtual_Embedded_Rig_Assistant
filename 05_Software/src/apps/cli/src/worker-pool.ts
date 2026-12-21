import { NodeWorkerPool, type WorkerHostOptions } from "@vera/core";
export function createCliWorkerPool(options: WorkerHostOptions = {}) {
  return new NodeWorkerPool(new URL("./grep-worker.js", import.meta.url), options);
}
