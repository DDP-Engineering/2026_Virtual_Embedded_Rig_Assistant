import { expect, it, vi } from "vitest";
import { drainShutdown } from "./shutdown.js";

it("runs every step in order and reports a clean drain", async () => {
  const ran: string[] = [];
  const step = (name: string) => [name, async () => void ran.push(name)] as const;
  expect(await drainShutdown([step("a"), step("b")], [step("c"), step("d")], () => ran.push("failed"))).toBe(
    true,
  );
  expect(ran).toEqual(["a", "b", "c", "d"]);
});

it("keeps running the remaining steps after a rejected or throwing step and reports each failure", async () => {
  const ran: string[] = [];
  const failed: string[] = [];
  const step = (name: string) => [name, async () => void ran.push(name)] as const;
  const clean = await drainShutdown(
    [["programs", () => Promise.reject(Error("still running"))], step("terminals")],
    [
      step("sessions"),
      [
        "workbench",
        () => {
          throw Error("locked");
        },
      ],
      step("settings"),
      step("log"),
    ],
    (name, reason) => failed.push(`${name}:${reason}`),
  );
  expect(clean).toBe(false);
  expect(ran).toEqual(["terminals", "sessions", "settings", "log"]);
  expect(failed).toEqual(["programs:error", "workbench:error"]);
});

it("leaves a hung step behind after its deadline and still runs the persistence steps", async () => {
  vi.useFakeTimers();
  try {
    const ran: string[] = [];
    const failed: string[] = [];
    const step = (name: string) => [name, async () => void ran.push(name)] as const;
    let settled = false;
    const draining = drainShutdown(
      [["programs", () => new Promise(() => {})], step("terminals")],
      [["sessions", () => new Promise(() => {})], step("settings"), step("log")],
      (name, reason) => failed.push(`${name}:${reason}`),
      1000,
    ).then((clean) => {
      settled = true;
      return clean;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).toBe(false);
    expect(ran).toEqual(["terminals"]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await draining).toBe(false);
    expect(ran).toEqual(["terminals", "settings", "log"]);
    expect(failed).toEqual(["programs:timeout", "sessions:timeout"]);
  } finally {
    vi.useRealTimers();
  }
});

it("shares one quit budget across the steps and gives each later step only the floor once it is spent", async () => {
  vi.useFakeTimers();
  try {
    const failed: string[] = [];
    const hung = (name: string) => [name, () => new Promise(() => {})] as const;
    let settled = false;
    const draining = drainShutdown(
      [hung("programs")],
      [hung("sessions"), hung("workbench"), hung("settings"), hung("log")],
      (name, reason) => failed.push(`${name}:${reason}`),
      60_000,
      { totalMs: 90_000, floorMs: 2_000 },
    ).then(() => {
      settled = true;
    });
    // 60 s for the concurrent stage, the 30 s left for "sessions", then 2 s for each of the other three.
    await vi.advanceTimersByTimeAsync(90_000 + 3 * 2_000 - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await draining;
    expect(failed).toEqual([
      "programs:timeout",
      "sessions:timeout",
      "workbench:timeout",
      "settings:timeout",
      "log:timeout",
    ]);
  } finally {
    vi.useRealTimers();
  }
});
