export type ShutdownStep = readonly [name: string, run: () => unknown];

/**
 * Runs the concurrent steps together, then the ordered steps one by one. A failed step is reported
 * and never skips the steps after it, so pending writes are still persisted; resolves to whether
 * every step succeeded. A step still running after `stepMs` is reported as timed out and left behind,
 * so one hung step (a process that will not die) cannot keep a windowless VERA holding the
 * single-instance lock. All steps share `totalMs`: once it is spent, each remaining step still gets
 * `floorMs`, so pending writes are attempted without one slow step per stage adding a minute to the quit.
 */
export async function drainShutdown(
  concurrent: readonly ShutdownStep[],
  ordered: readonly ShutdownStep[],
  failed: (step: string, reason: "error" | "timeout") => void,
  stepMs = 60_000,
  { totalMs = 90_000, floorMs = 2_000 }: { totalMs?: number; floorMs?: number } = {},
): Promise<boolean> {
  let clean = true;
  const end = Date.now() + totalMs;
  const floor = Math.min(floorMs, stepMs);
  const run = async ([name, step]: ShutdownStep) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = Math.max(floor, Math.min(stepMs, end - Date.now()));
    const deadline = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), limit);
    });
    try {
      const outcome = await Promise.race([Promise.resolve().then(step), deadline]);
      if (outcome === "timeout") {
        clean = false;
        failed(name, "timeout");
      }
    } catch {
      clean = false;
      failed(name, "error");
    } finally {
      clearTimeout(timer);
    }
  };
  await Promise.all(concurrent.map(run));
  for (const step of ordered) await run(step);
  return clean;
}
