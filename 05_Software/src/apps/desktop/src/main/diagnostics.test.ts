import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { schemaSql } from "@vera/core";
import {
  DIAGNOSTIC_EXCERPT_CHARS,
  diagnosticEntrySchema,
  diagnosticManifestSchema,
  type SessionEvent,
} from "@vera/shared";
import Database from "better-sqlite3";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type DiagnosticOwner, DiagnosticsHub, type DiagnosticsHubOptions } from "./diagnostics.js";
import { createLogger, logFailureDetails } from "./logger.js";

const SECRET = "fictive-stored-key-7f3a9c2e11";
const FIRST = "wb_01JDWB0000000000000000000A";
const SECOND = "wb_01JDWB0000000000000000000B";
let root: string;
let first: DiagnosticOwner;
let second: DiagnosticOwner;
let lines: { level: string; message: string; data?: Record<string, unknown> }[];
let clock: number;
let timers: { at: number; run: () => void; cancelled: boolean }[];
let changed: string[];
let extended: boolean;

function hub(options: Partial<DiagnosticsHubOptions> = {}) {
  return new DiagnosticsHub({
    logger: {
      log: (level, message, data) =>
        void lines.push({ level, message, data: data as Record<string, unknown> }),
    },
    now: () => new Date(clock),
    extended: () => extended,
    keepSuccessfulRuns: () => false,
    version: "0.5.0-test",
    platform: process.platform,
    changed: (id) => void changed.push(id),
    secrets: () => [SECRET],
    home: join(root, "home"),
    userData: join(root, "userData"),
    logs: join(root, "userData", "logs"),
    schedule: (ms, run) => {
      const timer = { at: clock + ms, run, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    ...options,
  });
}
const turn = (turnId: string): SessionEvent[] => [
  { type: "turn.started", turnId },
  {
    type: "tool.started",
    callId: `${turnId}-call`,
    name: "run_command",
    args: { command: `deploy --token ${SECRET}` },
  },
  {
    type: "tool.done",
    callId: `${turnId}-call`,
    ok: true,
    summary: '{"exitCode":3,"output":"secret output"}',
    durationMs: 5,
  },
  { type: "turn.done", turnId, stopReason: "end" },
];
async function timeline(owner: DiagnosticOwner) {
  const folder = join(owner.folder, ".vera", "diagnostics");
  const [id] = (await readdir(folder)).sort().reverse();
  return (await readFile(join(folder, id as string, "timeline.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => diagnosticEntrySchema.parse(JSON.parse(line)));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-diagnostics-"));
  first = { folder: join(root, "home", "first"), workbenchId: FIRST };
  second = { folder: join(root, "home", "second"), workbenchId: SECOND };
  for (const owner of [first, second]) await mkdir(join(owner.folder, ".vera", "runs"), { recursive: true });
  await mkdir(join(root, "userData", "logs"), { recursive: true });
  lines = [];
  clock = Date.parse("2026-12-03T10:00:00.000Z");
  timers = [];
  changed = [];
  extended = false;
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("logs turn and run lifecycle with identifiers but no text, and diag entries only with Extended logging", () => {
  const diagnostics = hub();
  for (const event of turn("t1")) {
    clock += 10;
    diagnostics.sessionEvent(first, "ses_1", event);
  }
  diagnostics.run({
    kind: "end",
    workbench: first.folder,
    runId: "01JDRVN0000000000000000001",
    sessionId: "ses_1",
    toolCallId: "t1-call",
    turnId: "t1",
    command: true,
    background: false,
    startedAt: "2026-12-03T10:00:00.000Z",
    end: "exited",
    exitCode: 3,
    durationMs: 9,
  });
  expect(lines.map((line) => [line.level, line.message])).toEqual([
    ["info", "turn.started"],
    ["info", "turn.ended"],
    ["info", "run.ended"],
  ]);
  expect(lines[1]?.data).toMatchObject({
    workbenchId: FIRST,
    sessionId: "ses_1",
    turnId: "t1",
    stopReason: "end",
    durationMs: 30,
  });
  expect(lines[2]?.data).toMatchObject({
    runId: "01JDRVN0000000000000000001",
    callId: "t1-call",
    exitCode: 3,
    durationMs: 9,
  });
  expect(JSON.stringify(lines)).not.toMatch(/fictive-stored|secret output|deploy/);
  lines = [];
  extended = true;
  for (const event of turn("t2")) diagnostics.sessionEvent(first, "ses_1", event);
  expect(lines.map((line) => line.message)).toEqual([
    "turn.started",
    "diag.tool.started",
    "diag.tool.ended",
    "turn.ended",
  ]);
  expect(lines[2]?.data).toMatchObject({ callId: "t2-call", ok: true, modelExitCode: 3, modelChars: 39 });
  expect(JSON.stringify(lines)).not.toMatch(/fictive-stored|secret output|deploy/);
});

it("starts one capture per workbench, records only its own sessions and global events, and changes no setting", async () => {
  const diagnostics = hub();
  const started = await diagnostics.start(first, 15);
  expect(started).toMatchObject({ active: true, minutes: 15, deadline: "2026-12-03T10:15:00.000Z" });
  await expect(diagnostics.start(first, 30)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(diagnostics.start({ ...second, readOnly: true }, 15)).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect(diagnostics.active(first.folder)).toBe(true);
  expect(diagnostics.keepRunLog(first.folder)).toBe(true);
  expect(diagnostics.keepRunLog(second.folder)).toBe(false);
  for (const event of turn("t1")) diagnostics.sessionEvent(first, "ses_parent", event);
  diagnostics.sessionEvent(first, "ses_child", {
    type: "message.user",
    messageId: "m",
    text: "delegated",
    parentSessionId: "ses_parent",
  });
  for (const event of turn("t9")) diagnostics.sessionEvent(second, "ses_other", event);
  diagnostics.run({
    kind: "start",
    workbench: second.folder,
    runId: "01JDRVN0000000000000000009",
    sessionId: "ses_other",
    command: false,
    background: false,
    startedAt: "2026-12-03T10:00:00.000Z",
  });
  diagnostics.global("window.renderer.unresponsive", "renderer.unresponsive", {});
  const stopped = await diagnostics.stop(first);
  expect(stopped).toMatchObject({ active: false, stopReason: "user", incomplete: false });
  expect(changed).toEqual([FIRST, FIRST]);
  const entries = await timeline(first);
  const text = JSON.stringify(entries);
  expect(text).not.toMatch(/ses_other|t9|01JDRVN0000000000000000009|fictive-stored|secret output/);
  expect(entries.find((entry) => entry.sessionId === "ses_child")?.data).toMatchObject({
    delegated: true,
    parentSessionId: "ses_parent",
  });
  expect(entries.filter((entry) => entry.scope === "global").map((entry) => entry.type)).toEqual([
    "renderer.unresponsive",
  ]);
  expect(lines.find((line) => line.message === "window.renderer.unresponsive")?.level).toBe("error");
});

it("stops at its deadline as expired and announces it", async () => {
  const diagnostics = hub();
  await diagnostics.start(first, 15);
  clock += 15 * 60_000;
  for (const timer of timers) if (!timer.cancelled && timer.at <= clock) timer.run();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(diagnostics.active(first.folder)).toBe(false);
  expect(await diagnostics.captureStatus(first)).toMatchObject({ active: false, stopReason: "expired" });
  expect(changed).toEqual([FIRST, FIRST]);
});

it("closes a capture found active after a restart as interrupted and incomplete", async () => {
  await hub().start(first, 60);
  clock += 5 * 60_000;
  const restarted = hub();
  expect(restarted.active(first.folder)).toBe(false);
  expect(await restarted.captureStatus(first)).toMatchObject({
    active: false,
    stopReason: "interrupted",
    incomplete: true,
    stoppedAt: "2026-12-03T10:05:00.000Z",
  });
});

it("marks the capture incomplete when the timeline cannot be written, without failing the events", async () => {
  const diagnostics = hub({ append: async () => Promise.reject(Error("EIO")) });
  await diagnostics.start(first, 15);
  expect(() => {
    for (const event of turn("t1")) diagnostics.sessionEvent(first, "ses_1", event);
  }).not.toThrow();
  const stopped = await diagnostics.stop(first);
  expect(stopped?.incomplete).toBe(true);
  expect(stopped?.counts.writeErrors).toBeGreaterThan(0);
  expect(stopped?.counts.lost).toBeGreaterThan(0);
  expect(lines.find((line) => line.message === "diagnostics.capture.stopped")?.level).toBe("warn");
});

it("stops with reason limit when the timeline reaches its size", async () => {
  const diagnostics = hub({ maxBytes: 2048 });
  await diagnostics.start(first, 15);
  for (let n = 0; n < 40; n++)
    for (const event of turn(`t${n}`)) diagnostics.sessionEvent(first, "ses_1", event);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const status = await diagnostics.captureStatus(first);
  expect(status).toMatchObject({ active: false, stopReason: "limit", incomplete: true });
});

it("exports a stopped capture as a masked bundle that traces the call to its run and exit code", async () => {
  const diagnostics = hub();
  const db = new Database(":memory:");
  db.exec(schemaSql);
  try {
    const started = await diagnostics.start(first, 15);
    await expect(diagnostics.exportBundle({ ...first, db }, started.id, [])).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const runId = "01JDRVN0000000000000000001";
    db.prepare(
      "INSERT INTO sessions(id,title,created_at,updated_at,model_ref,permission_mode,status) VALUES ('ses_1','Deploy with my key','2026-12-03T10:00:01.000Z','2026-12-03T10:00:01.000Z',NULL,'bypass','idle')",
    ).run();
    db.prepare(
      "INSERT INTO events(session_id,seq,type,payload_json,created_at) VALUES ('ses_1',1,'turn.started','{}','2026-12-03T10:00:01.000Z')",
    ).run();
    db.prepare(
      "INSERT INTO tool_calls(id,session_id,name,args_json,result_json,status,started_at,ended_at) VALUES ('c1','ses_1','run_command','{}','{}','ok','2026-12-03T10:00:02.000Z','2026-12-03T10:00:03.000Z')",
    ).run();
    await writeFile(
      join(first.folder, ".vera", "runs", `${runId}.json`),
      JSON.stringify({
        format: 1,
        id: runId,
        sessionId: "ses_1",
        plugin: "vera",
        program: "shell",
        args: [],
        command: { text: `deploy --token ${SECRET}`, cwd: first.folder },
        background: false,
        toolCallId: "c1",
        startedAt: "2026-12-03T10:00:02.000Z",
        end: "exited",
        exitCode: 3,
        durationMs: 4,
        logTruncated: false,
      }),
    );
    await writeFile(
      join(first.folder, ".vera", "runs", `${runId}.log`),
      `building in ${first.folder}\nusing ${SECRET}\nerror: exit 3\n`,
    );
    await writeFile(
      join(root, "userData", "logs", "vera-2026-12-03.log"),
      `${JSON.stringify({ timestamp: "2026-12-03T10:00:04.000Z", level: "error", message: "agent.turn.failed", data: { workbenchId: SECOND, message: "other" } })}\n`,
    );
    clock += 1000;
    diagnostics.sessionEvent(first, "ses_1", { type: "turn.started", turnId: "t1" });
    diagnostics.sessionEvent(first, "ses_1", {
      type: "tool.started",
      callId: "c1",
      name: "run_command",
      args: {},
    });
    diagnostics.sessionEvent(first, "ses_1", {
      type: "tool.done",
      callId: "c1",
      ok: true,
      summary: JSON.stringify({
        exitCode: 3,
        output: "error: exit 3",
        truncated: false,
        log: `.vera/runs/${runId}.log`,
      }),
      durationMs: 5,
    });
    clock += 10_000;
    await diagnostics.stop(first);
    expect((await diagnostics.runs(first, started.id)).map((run) => run.label)).toEqual([
      "deploy --token [REDACTED]",
    ]);
    const preview = await diagnostics.preview(first, started.id, runId);
    expect(preview.text).toBe("building in <workbench>\nusing [REDACTED]\nerror: exit 3\n");
    expect(preview.masked).toBe(true);
    for (const withExcerpt of [false, true]) {
      const bundle = await diagnostics.exportBundle({ ...first, db }, started.id, withExcerpt ? [runId] : []);
      const files = unzipSync(bundle.bytes);
      const read = (name: string) => strFromU8(files[`vera-diagnostics-${started.id}/${name}`] as Uint8Array);
      const all = Object.values(files)
        .map((bytes) => strFromU8(bytes))
        .join("\n");
      expect(all).not.toContain(SECRET);
      expect(all).not.toContain(first.folder);
      expect(all).not.toContain(SECOND);
      expect(all).not.toContain("Deploy with my key");
      const manifest = diagnosticManifestSchema.parse(JSON.parse(read("manifest.json")));
      expect(manifest.privacy.excerpts).toEqual(withExcerpt ? [runId] : []);
      const call = read("timeline.jsonl")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .find((entry) => entry.type === "call.result");
      expect(call).toMatchObject({
        callId: "c1",
        runId,
        data: {
          runLink: "record",
          "program.exitCode": 3,
          "recorded.status": "ok",
          "model.seen": true,
          "model.exitCode": 3,
        },
      });
      if (withExcerpt) expect(read(`excerpts/${runId}.txt`)).toBe(preview.text);
    }
  } finally {
    db.close();
  }
});

it("exports no part of a secret that crosses the start of a run's excerpt", async () => {
  const diagnostics = hub();
  const started = await diagnostics.start(first, 15);
  const key = Array.from({ length: 40 }, (_, line) => `keyline${line}`.padEnd(64, "A")).join("\n");
  const log = async (index: number, text: string) => {
    const id = `01JDRVN000000000000000000${index}`;
    const path = join(first.folder, ".vera", "runs", id);
    const record = { format: 1, id, sessionId: "ses_1", plugin: "vera", program: "shell", args: [] };
    const run = { background: false, startedAt: "2026-12-03T10:00:02.000Z", end: "exited", exitCode: 0 };
    await writeFile(`${path}.json`, JSON.stringify({ ...record, ...run }));
    await writeFile(`${path}.log`, text);
    return id;
  };
  const rest = "x\n".repeat(1990);
  const stored = await log(1, `before\nkey ${SECRET}\n${rest}`);
  const block = await log(
    2,
    `-----BEGIN PRIVATE KEY-----\n${key}\n-----END PRIVATE KEY-----\n${"x\n".repeat(1000)}`,
  );
  const short = await log(3, "only line\n");
  const long = await log(4, `token=${"k".repeat(70_000)}`);
  const earlier = await log(5, `password=fictive\n${"x\n".repeat(20_000)}`);
  const inside = await log(6, `password=${"k".repeat(30_000)}\nlast\n`);
  clock += 10_000;
  await diagnostics.stop(first);
  const cut = await diagnostics.preview(first, started.id, stored);
  expect(cut.text).toHaveLength(DIAGNOSTIC_EXCERPT_CHARS);
  expect(cut.text).not.toContain(SECRET.slice(-6));
  expect(cut).toMatchObject({ truncated: true, masked: true });
  const pem = await diagnostics.preview(first, started.id, block);
  expect(pem.text).toBe(`[REDACTED]\n${"x\n".repeat(1000)}`);
  const preview = (id: string) => diagnostics.preview(first, started.id, id);
  expect(await preview(long)).toEqual({ text: "[REDACTED]", truncated: true, masked: true });
  expect(await preview(earlier)).toMatchObject({ truncated: true, masked: false });
  expect((await preview(inside)).text).toBe("password=[REDACTED]\nlast\n");
  expect(await preview(short)).toEqual({
    text: "only line\n",
    truncated: false,
    masked: false,
  });
});

it("sanitizes in the bundle a daily log failure that the logger wrote with its credentials", async () => {
  const diagnostics = hub();
  const db = new Database(":memory:");
  db.exec(schemaSql);
  try {
    const started = await diagnostics.start(first, 15);
    clock += 1000;
    const logs = join(root, "userData", "logs");
    const logger = createLogger(logs, { now: () => new Date(clock), sleep: async () => {} });
    const written = ["builder:synthetic-pass", "synthetic-bearer-value", "hunter2-synthetic", SECRET];
    logger.log(
      "error",
      "app.uncaughtException",
      logFailureDetails(
        new Error(
          `GET https://builder:synthetic-pass@feed.test/x failed: Authorization: Bearer synthetic-bearer-value password=hunter2-synthetic key ${SECRET}`,
        ),
      ),
    );
    await logger.flush();
    const raw = (await readdir(logs)).map((name) => join(logs, name));
    const text = (await Promise.all(raw.map((file) => readFile(file, "utf8")))).join("\n");
    for (const value of written) expect(text).toContain(value);
    clock += 1000;
    await diagnostics.stop(first);
    const bundle = await diagnostics.exportBundle({ ...first, db }, started.id, []);
    const files = unzipSync(bundle.bytes);
    const all = Object.values(files)
      .map((bytes) => strFromU8(bytes))
      .join("\n");
    for (const value of written) expect(all).not.toContain(value);
    const entry = strFromU8(files[`vera-diagnostics-${started.id}/timeline.jsonl`] as Uint8Array)
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .find((line) => line.type === "log.entry" && line.data?.message === "app.uncaughtException");
    expect(entry?.data.detail).toContain("https://[REDACTED]@feed.test/x");
    expect(entry?.data.detail).toContain("Bearer [REDACTED]");
  } finally {
    db.close();
  }
});

it("exports timestamped context usage and compaction without transcript content", async () => {
  const diagnostics = hub();
  const db = new Database(":memory:");
  db.exec(schemaSql);
  try {
    const capture = await diagnostics.start(first, 15);
    diagnostics.sessionEvent(first, "ses_1", { type: "turn.started", turnId: "t1" });
    diagnostics.sessionEvent(first, "ses_1", {
      type: "message.user",
      messageId: "m1",
      text: "private-transcript-text",
    });
    const usage = {
      type: "usage.updated",
      inputTokens: 2_500_000,
      outputTokens: 10_000,
      contextTokens: 455_000,
      contextWindow: 500_000,
      requestViewTokens: 450_000,
      inputBudgetTokens: 458_616,
      reservedOutputTokens: 16_384,
      safetyMarginTokens: 25_000,
      estimated: true,
      compactionStatus: "none",
    } as const;
    const publish = (event: SessionEvent) => {
      clock += 1000;
      diagnostics.sessionEvent(first, "ses_1", event);
    };
    publish({ ...usage, promptIds: ["private-prompt-id"] });
    publish({ ...usage, contextTokens: 200_000, requestViewTokens: 200_000, compactionStatus: "running" });
    publish({
      type: "context.compacted",
      covered: 140,
      fingerprint: "private-fingerprint",
      note: "private-history-summary",
      refs: ["private-source-ref"],
      images: ["private-image-note"],
    });
    publish({
      ...usage,
      inputTokens: 2_700_000,
      outputTokens: 10_500,
      contextTokens: 101_000,
      requestViewTokens: 99_879,
      compactionStatus: "completed",
    });
    publish({
      type: "usage.updated",
      inputTokens: 2_800_000,
      outputTokens: 11_000,
      calibration: { modelRef: "private-model-reference", ratio: 0.75 },
    });
    await diagnostics.stop(first);

    const bundle = await diagnostics.exportBundle({ ...first, db }, capture.id, []);
    const files = unzipSync(bundle.bytes);
    const timeline = strFromU8(files[`vera-diagnostics-${capture.id}/timeline.jsonl`] as Uint8Array);
    const entries = timeline
      .trim()
      .split("\n")
      .map((line) => diagnosticEntrySchema.parse(JSON.parse(line)))
      .filter(({ type }) => type === "usage.updated" || type === "context.compacted")
      .map(({ seq: _, ...entry }) => entry);
    const { type, ...values } = usage;
    const ids = { scope: "workbench", sessionId: "ses_1", turnId: "t1" };
    expect(entries).toEqual([
      { ...ids, t: "2026-12-03T10:00:01.000Z", type, data: values },
      {
        ...ids,
        t: "2026-12-03T10:00:02.000Z",
        type,
        data: { ...values, contextTokens: 200_000, requestViewTokens: 200_000, compactionStatus: "running" },
      },
      {
        ...ids,
        t: "2026-12-03T10:00:03.000Z",
        type: "context.compacted",
        data: { covered: 140 },
      },
      {
        ...ids,
        t: "2026-12-03T10:00:04.000Z",
        type,
        data: {
          ...values,
          inputTokens: 2_700_000,
          outputTokens: 10_500,
          contextTokens: 101_000,
          requestViewTokens: 99_879,
          compactionStatus: "completed",
        },
      },
      {
        ...ids,
        t: "2026-12-03T10:00:05.000Z",
        type,
        data: { inputTokens: 2_800_000, outputTokens: 11_000, calibrationRatio: 0.75 },
      },
    ]);
    const all = Object.values(files)
      .map((bytes) => strFromU8(bytes))
      .join("\n");
    expect(all).not.toContain("private-");
  } finally {
    db.close();
  }
});

it("stops every capture as shutdown when the application quits", async () => {
  const diagnostics = hub();
  await diagnostics.start(first, 15);
  await diagnostics.start(second, 15);
  await diagnostics.close();
  expect(await diagnostics.captureStatus(first)).toMatchObject({ stopReason: "shutdown" });
  expect(await diagnostics.captureStatus(second)).toMatchObject({ stopReason: "shutdown" });
  await expect(diagnostics.start(first, 15)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("lets only one of two simultaneous starts through and reads a capture being stopped as stopped", async () => {
  const diagnostics = hub();
  const results = await Promise.allSettled([diagnostics.start(first, 15), diagnostics.start(first, 15)]);
  expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  const stopping = diagnostics.stop(first);
  const [stopped, status] = await Promise.all([stopping, diagnostics.captureStatus(first)]);
  expect(stopped).toMatchObject({ stopReason: "user", incomplete: false });
  expect(status).toMatchObject({ stopReason: "user", incomplete: false });
  expect((await readdir(join(first.folder, ".vera", "diagnostics"))).length).toBe(1);
});

it("logs model requests with their request id and duration only with Extended logging, and failures always", async () => {
  const diagnostics = hub();
  const gateway = (event: Record<string, unknown>) =>
    diagnostics.gateway(first, {
      selectedModel: () => "m",
      capabilities: () => ({}) as never,
      models: async () => ({}) as never,
      async *stream() {
        yield event as never;
      },
    });
  const request = {
    model: "replay/x",
    system: "secret system",
    messages: [],
    tools: [],
    signal: new AbortController().signal,
    sessionId: "ses_1",
  };
  const done = {
    type: "done",
    message: { role: "assistant", content: [], stopReason: "stop", usage: { input: 1, output: 1 } },
  };
  for await (const _ of gateway(done).stream(request));
  expect(lines).toEqual([]);
  extended = true;
  for await (const _ of gateway(done).stream(request));
  const ended = lines.find((line) => line.message === "diag.model.request.ended");
  expect(ended?.data).toMatchObject({ sessionId: "ses_1", outcome: "done" });
  expect(typeof ended?.data?.requestId).toBe("string");
  expect(typeof ended?.data?.durationMs).toBe("number");
  extended = false;
  lines = [];
  for await (const _ of gateway({
    type: "error",
    error: { code: "PROVIDER", messageKey: "provider.failed" },
    aborted: false,
  }).stream(request));
  for await (const _ of gateway({
    type: "error",
    error: { code: "INTERNAL", messageKey: "aborted" },
    aborted: true,
  }).stream(request));
  expect(lines.map((line) => [line.level, line.message, line.data?.outcome])).toEqual([
    ["warn", "model.request.failed", "error"],
  ]);
  expect(JSON.stringify(lines)).not.toContain("secret system");
});

it("logs run starts and adds child process and main process failures to every capture as global", async () => {
  const diagnostics = hub();
  await diagnostics.start(first, 15);
  await diagnostics.start(second, 15);
  diagnostics.run({
    kind: "start",
    workbench: first.folder,
    runId: "01JDRVN0000000000000000001",
    sessionId: "ses_1",
    toolCallId: "c1",
    command: false,
    plugin: "echo-tools",
    program: "echo",
    background: false,
    startedAt: "2026-12-03T10:00:00.000Z",
  });
  diagnostics.global("app.child.gone", "child.gone", { type: "GPU", reason: "crashed", exitCode: 9 });
  diagnostics.global("app.uncaughtException", "main.uncaughtException", {
    name: "TypeError",
    origin: "uncaughtException",
  });
  expect(lines.find((line) => line.message === "run.started")?.data).toMatchObject({
    workbenchId: FIRST,
    runId: "01JDRVN0000000000000000001",
    callId: "c1",
    plugin: "echo-tools",
  });
  expect(lines.filter((line) => line.level === "error").map((line) => line.message)).toEqual([
    "app.child.gone",
    "app.uncaughtException",
  ]);
  await diagnostics.stop(first);
  await diagnostics.stop(second);
  for (const owner of [first, second])
    expect(
      (await timeline(owner)).filter((entry) => entry.scope === "global").map((entry) => entry.type),
    ).toEqual(["child.gone", "main.uncaughtException"]);
});
