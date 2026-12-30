import type { BrowserWindow } from "electron";

const RELOAD_LOOP_MS = 10_000;

/** Reloads a window whose renderer ended. When it ends again right after, `looping` decides. */
export function recoverRenderer(
  window: BrowserWindow,
  gone: (reason: string, reloading: boolean) => void,
  looping: () => void,
  now: () => number = Date.now,
): void {
  let last = Number.NEGATIVE_INFINITY;
  window.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit" || window.isDestroyed()) return;
    const at = now();
    const reloading = at - last > RELOAD_LOOP_MS;
    last = at;
    gone(details.reason, reloading);
    if (reloading) window.webContents.reload();
    else looping();
  });
}
