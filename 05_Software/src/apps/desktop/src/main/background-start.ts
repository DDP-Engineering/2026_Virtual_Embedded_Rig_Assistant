import { execFile } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";

export const backgroundSwitch = "background";
export const backgroundArgument = `--${backgroundSwitch}`;

/** What a start in the background tells the VERA that already runs, through the instance lock. */
export const backgroundStart = { background: true };

export function isBackgroundStart(data: unknown): boolean {
  return typeof data === "object" && data !== null && "background" in data && data.background === true;
}

/** VERA restarts itself only for a user who asked for its window. */
export function restartArguments(argv: string[]): string[] {
  return argv.slice(1).filter((arg) => arg !== backgroundArgument && !arg.startsWith("--vera-terminal"));
}

const watcher = "org.kde.StatusNotifierWatcher";
const trayShown = () =>
  promisify(execFile)(
    "busctl",
    ["--user", "get-property", watcher, "/StatusNotifierWatcher", watcher, "IsStatusNotifierHostRegistered"],
    { timeout: 1000 },
  ).then(
    ({ stdout }) => stdout.trim() === "b true",
    () => false,
  );

/** Whether the desktop shows tray icons now. Linux accepts an icon also when nothing shows it. */
export async function hasTray(
  platform: NodeJS.Platform,
  shown: () => Promise<boolean> = trayShown,
): Promise<boolean> {
  return platform !== "linux" || (await shown());
}

/** Like `hasTray`, for a start at sign-in: the desktop can show its tray later than it starts VERA. */
export async function waitForTray(
  platform: NodeJS.Platform,
  shown: () => Promise<boolean> = trayShown,
  wait: () => Promise<unknown> = () => setTimeout(1000),
): Promise<boolean> {
  if (platform !== "linux") return true;
  for (let question = 0; question < 20; question++) {
    const second = wait();
    if (await shown()) return true;
    await second;
  }
  return false;
}
