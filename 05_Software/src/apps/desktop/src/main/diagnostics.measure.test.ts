// Measurement, not a regression test: runs only with VERA_DIAGNOSTICS_MEASURE=1 and writes its figures to
// test-outputs/diagnostics-overhead/. It drives the real hub, logger and file system with synthetic turns.
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { LlmEvent, LlmGateway } from "@vera/core";
import type { SessionEvent } from "@vera/shared";
import { expect, it } from "vitest";
import { DiagnosticsHub } from "./diagnostics.js";
import { createLogger } from "./logger.js";

const TURNS = Number(process.env.VERA_DIAGNOSTICS_TURNS ?? 200);
const CALLS = 20;
const clock = { now: () => new Date(), sleep: async () => {} };
const summary = JSON.stringify({
  exitCode: 1,
  output: "x".repeat(11_800),
  truncated: true,
  log: ".vera/runs/01JDRVN0000000000000000001.log",
});
const gateway: LlmGateway = {
  selectedModel: () => "m",
  capabilities: () => ({}) as ReturnType<LlmGateway["capabilities"]>,
  models: async () => ({}) as Awaited<ReturnType<LlmGateway["models"]>>,
  async *stream() {
    yield {
      type: "done",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "ok" }],
        stopReason: "stop",
        usage: { input: 900, output: 40 },
      },
    } as unknown as LlmEvent;
  },
};

async function size(folder: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(folder, { withFileTypes: true }))
    total += entry.isDirectory()
      ? await size(join(folder, entry.name))
      : (await stat(join(folder, entry.name))).size;
  return total;
}

async function scenario(mode: "off" | "extended" | "capture", burst = false) {
  const root = await mkdtemp(join(tmpdir(), "vera-diag-measure-"));
  const bench = join(root, "bench");
  const logs = join(root, "logs");
  await mkdir(join(bench, ".vera"), { recursive: true });
  const logger = createLogger(logs, clock);
  const hub = new DiagnosticsHub({
    logger,
    extended: () => mode === "extended",
    keepSuccessfulRuns: () => true,
    version: "measure",
    platform: process.platform,
    changed: () => {},
    secrets: () => [],
    home: root,
    userData: root,
    logs,
  });
  const owner = { folder: bench, workbenchId: "wb_01JDWB0000000000000000000A" };
  if (mode === "capture") await hub.start(owner, 240);
  const observed = hub.gateway(owner, gateway);
  let syncMs = 0;
  const started = performance.now();
  for (let turn = 0; turn < TURNS; turn++) {
    const events: SessionEvent[] = [{ type: "turn.started", turnId: `t${turn}` }];
    for (let call = 0; call < CALLS; call++) {
      const callId = `c${turn}-${call}`;
      events.push(
        { type: "tool.started", callId, name: "run_command", args: { command: "make" } },
        { type: "message.delta", messageId: "m", text: "streamed text" },
        { type: "tool.done", callId, ok: true, summary, durationMs: 4 },
      );
    }
    events.push(
      { type: "message.done", messageId: `m${turn}`, text: "done", citations: [] },
      { type: "turn.done", turnId: `t${turn}`, stopReason: "end" },
    );
    for (let request = 0; request <= CALLS; request++)
      for await (const _ of observed.stream({
        model: "replay/x",
        system: "",
        messages: [],
        tools: [],
        signal: new AbortController().signal,
        sessionId: "ses_1",
      }));
    const before = performance.now();
    for (const event of events) hub.sessionEvent(owner, "ses_1", event);
    for (let call = 0; call < CALLS; call++)
      for (const kind of ["start", "end"] as const)
        hub.run({
          kind,
          workbench: bench,
          runId: "01JDRVN0000000000000000001",
          sessionId: "ses_1",
          toolCallId: `c${turn}-${call}`,
          turnId: `t${turn}`,
          command: true,
          background: false,
          startedAt: new Date().toISOString(),
          ...(kind === "end" ? { end: "exited" as const, exitCode: 1, durationMs: 4 } : {}),
        });
    syncMs += performance.now() - before;
    // A real turn awaits the model and the tools between its events (far longer than 1 ms); a burst never yields.
    if (!burst) await new Promise((resolve) => setTimeout(resolve, 1));
  }
  const loopMs = performance.now() - started;
  const capture = mode === "capture" ? await hub.stop(owner) : null;
  await logger.flush();
  const drainedMs = performance.now() - started;
  const result = {
    mode: burst ? `${mode}-burst` : mode,
    turns: TURNS,
    eventsPerTurn: CALLS * 3 + 3 + (CALLS + 1) * 2 + CALLS * 2,
    syncMicrosPerTurn: Math.round((syncMs / TURNS) * 1000),
    loopMs: Math.round(loopMs),
    drainedMs: Math.round(drainedMs),
    logBytes: await size(logs).catch(() => 0),
    captureBytes: await size(join(bench, ".vera")).catch(() => 0),
    timelineEntries: capture?.counts.events ?? 0,
    lost: capture?.counts.lost ?? 0,
  };
  await rm(root, { recursive: true, force: true });
  return result;
}

it.skipIf(process.env.VERA_DIAGNOSTICS_MEASURE !== "1")(
  "measures diagnostic overhead with capture off and on",
  async () => {
    const results = [];
    for (const mode of ["off", "extended", "capture"] as const) {
      await scenario(mode); // warm-up
      results.push(await scenario(mode));
    }
    const burst = await scenario("capture", true);
    results.push(burst);
    const folder = resolve("test-outputs/diagnostics-overhead");
    await mkdir(folder, { recursive: true });
    await writeFile(
      join(folder, "result.json"),
      `${JSON.stringify({ platform: process.platform, node: process.version, results }, null, 2)}\n`,
    );
    console.log(JSON.stringify(results, null, 2));
    // Turns that yield lose nothing; a burst that never yields overflows the bounded queue and is counted.
    expect(results.filter((result) => result !== burst).every((result) => result.lost === 0)).toBe(true);
    expect(burst.lost).toBeGreaterThan(0);
  },
  600_000,
);
