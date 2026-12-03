// REQ-NFR-935d7356
import { diagnosticEntrySchema } from "@vera/shared";
import { expect, it } from "vitest";
import { CaptureRecorder } from "./recorder.js";

const event = (n: number) => ({
  type: "tool.started",
  sessionId: "ses_1",
  callId: `call_${n}`,
  data: { tool: "read" },
});

it("writes valid timeline lines in order", async () => {
  const written: string[] = [];
  const recorder = new CaptureRecorder({ append: async (text) => void written.push(text) });
  recorder.push(event(1));
  recorder.push({ ...event(2), scope: "global", data: { long: "x".repeat(2000), dropped: undefined } });
  await recorder.flush();
  const lines = written
    .join("")
    .trim()
    .split("\n")
    .map((line) => diagnosticEntrySchema.parse(JSON.parse(line)));
  expect(lines.map((line) => [line.seq, line.callId, line.scope])).toEqual([
    [1, "call_1", "workbench"],
    [2, "call_2", "global"],
  ]);
  expect(String(lines[1]?.data?.long)).toHaveLength(512);
  expect(lines[1]?.data).not.toHaveProperty("dropped");
  expect(recorder.counts).toMatchObject({ events: 2, global: 1, lost: 0, writeErrors: 0 });
  expect(recorder.incomplete).toBe(false);
});

it("returns at once from every push while the disk stalls, and counts entries past the queue as lost", async () => {
  let release!: () => void;
  const stalled = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  const recorder = new CaptureRecorder({
    append: async () => {
      writes++;
      await stalled;
    },
    maxQueue: 1000,
  });
  const started = performance.now();
  for (let n = 0; n < 1500; n++) recorder.push(event(n));
  expect(performance.now() - started).toBeLessThan(500);
  // The first entry left the queue for the stalled write; the next 1000 filled it.
  expect(recorder.counts.lost).toBe(499);
  expect(recorder.incomplete).toBe(true);
  release();
  await recorder.flush();
  expect(writes).toBeGreaterThan(1);
  expect(recorder.counts.events).toBe(1001);
});

it("counts a failed write as lost and keeps accepting entries", async () => {
  let fail = true;
  const written: string[] = [];
  const recorder = new CaptureRecorder({
    append: async (text) => {
      if (fail) throw Error("EIO");
      written.push(text);
    },
  });
  recorder.push(event(1));
  await recorder.flush();
  fail = false;
  recorder.push(event(2));
  await recorder.flush();
  expect(recorder.counts).toMatchObject({ events: 1, lost: 1, writeErrors: 1 });
  expect(recorder.incomplete).toBe(true);
  expect(written.join("")).toContain("call_2");
});

it("stops at the timeline size limit and reports it once", async () => {
  let limits = 0;
  const recorder = new CaptureRecorder({ append: async () => {}, maxBytes: 1024, onLimit: () => limits++ });
  for (let n = 0; n < 50; n++) recorder.push(event(n));
  await recorder.flush();
  expect(limits).toBe(1);
  expect(recorder.stoppedAtLimit).toBe(true);
  expect(recorder.counts.bytes).toBeLessThanOrEqual(1024);
  expect(recorder.counts.lost).toBeGreaterThan(0);
  expect(recorder.counts.events + recorder.counts.lost).toBe(50);
});

it("counts entries after close as lost", async () => {
  const recorder = new CaptureRecorder({ append: async () => {} });
  recorder.close();
  recorder.push(event(1));
  await recorder.flush();
  expect(recorder.counts).toMatchObject({ events: 0, lost: 1 });
});
