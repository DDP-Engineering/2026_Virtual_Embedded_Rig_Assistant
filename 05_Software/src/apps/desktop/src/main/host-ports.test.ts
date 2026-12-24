import { once } from "node:events";
import { SHARE_ENV, Worker } from "node:worker_threads";
import { afterEach, expect, it, vi } from "vitest";
import { localNow } from "./host-ports.js";

const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const winterOffset = () => new Date(2026, 0, 1).getTimezoneOffset();
const chathamOffset = -825;

afterEach(() => {
  // Removing TZ alone would keep the last zone in this process.
  vi.stubEnv("TZ", systemZone);
  vi.unstubAllEnvs();
});

/** Changes the zone of the process as the system does: this thread is not told. Gives the new offset. */
async function changeZone(): Promise<number> {
  const worker = new Worker(
    `process.env.TZ = "Asia/Kathmandu";
     delete process.env.TZ;
     require("node:worker_threads").parentPort.postMessage(new Date(2026, 0, 1).getTimezoneOffset());`,
    { eval: true, env: SHARE_ENV },
  );
  const [offset] = await once(worker, "message");
  await worker.terminate();
  return offset;
}

it("follows a change of the time zone while VERA runs", async () => {
  vi.stubEnv("TZ", "Pacific/Chatham");
  expect(winterOffset()).toBe(chathamOffset);
  const changed = await changeZone();
  expect(changed).not.toBe(chathamOffset);
  expect(winterOffset()).toBe(chathamOffset);
  expect(Math.abs(localNow().getTime() - Date.now())).toBeLessThan(1000);
  expect(winterOffset()).toBe(changed);
});

it("keeps a time zone that the user set for VERA", () => {
  vi.stubEnv("TZ", "Pacific/Chatham");
  localNow();
  expect(process.env.TZ).toBe("Pacific/Chatham");
  expect(winterOffset()).toBe(chathamOffset);
});
