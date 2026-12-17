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
