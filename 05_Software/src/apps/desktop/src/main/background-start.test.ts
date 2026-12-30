import { expect, it, vi } from "vitest";
import {
  backgroundStart,
  hasTray,
  isBackgroundStart,
  restartArguments,
  waitForTray,
} from "./background-start.js";

it("recognizes only the data of a start in the background", () => {
  expect(isBackgroundStart(JSON.parse(JSON.stringify(backgroundStart)))).toBe(true);
  for (const data of [undefined, null, "background", {}, { background: "true" }, { veraTerminal: {} }])
    expect(isBackgroundStart(data)).toBe(false);
});

it("restarts with the same profile, and with the window", () => {
  expect(
    restartArguments([
      "/opt/VERA/vera",
      "--background",
      "--user-data-dir=/home/ana/profile",
      "--vera-terminal",
      "--vera-terminal=1",
    ]),
  ).toEqual(["--user-data-dir=/home/ana/profile"]);
});

it("asks only Linux whether it shows a tray now", async () => {
  const shown = vi.fn(async () => false);
  expect(await hasTray("win32", shown)).toBe(true);
  expect(shown).not.toHaveBeenCalled();
  expect(await hasTray("linux", shown)).toBe(false);
  expect(await hasTray("linux", async () => true)).toBe(true);
  expect(shown).toHaveBeenCalledTimes(1);
});

it("asks only Linux for a tray, and waits for one that appears later", async () => {
  const wait = vi.fn(async () => {});
  const never = vi.fn(async () => false);
  expect(await waitForTray("win32", never, wait)).toBe(true);
  expect(never).not.toHaveBeenCalled();
  const later = vi.fn(async () => later.mock.calls.length === 3);
  expect(await waitForTray("linux", later, wait)).toBe(true);
  expect(later).toHaveBeenCalledTimes(3);
});

it("gives up after 20 questions on a desktop without a tray", async () => {
  const wait = vi.fn(async () => {});
  // Each second starts before its question, so slow answers do not make the wait longer.
  const never = vi.fn(async () => wait.mock.calls.length !== never.mock.calls.length);
  expect(await waitForTray("linux", never, wait)).toBe(false);
  expect(never).toHaveBeenCalledTimes(20);
});
