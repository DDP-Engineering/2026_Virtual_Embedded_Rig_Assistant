import {
  type DiagnosticCapture,
  type DiagnosticEntry,
  diagnosticEntrySchema,
  diagnosticManifestSchema,
  type ProgramRunRecord,
} from "@vera/shared";
import Database from "better-sqlite3";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it } from "vitest";
import { schemaSql } from "../storage/schema.js";
import {
  type BundleSources,
  buildDiagnosticBundle,
  readWorkbenchHistory,
  zipDiagnosticBundle,
} from "./bundle.js";
import { createSanitizer } from "./sanitize.js";

const SECRET = "fictive-plugin-token-ABCDEF123456";
const WB = "wb_01JDWB0000000000000000000A";
const OTHER = "wb_01JDWB0000000000000000000B";
const RUN_LINKED = "01JDRVN0000000000000000001";
const RUN_ORPHAN = "01JDRVN0000000000000000002";
const RUN_BEFORE = "01JDRVN0000000000000000003";
const KEY = "key-of-folder-a0";
const at = (second: number) => `2026-12-03T10:00:${String(second).padStart(2, "0")}.000Z`;
let db: Database.Database;

beforeEach(() => {
  db = new Database(":memory:");
  db.exec(schemaSql);
  const session = db.prepare(
    "INSERT INTO sessions(id,title,created_at,updated_at,model_ref,permission_mode,status) VALUES (?,?,?,?,?,?,?)",
  );
  session.run("ses_parent", "Flash the secret board", at(1), at(1), "replay/x", "bypass", "idle");
  session.run("ses_child", "child title", at(2), at(2), "replay/x", "auto-edit", "idle");
  session.run("ses_old", "old", "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z", null, "ask", "idle");
  db.prepare(
    "INSERT INTO session_delegations(parent_session_id,request_id,request_hash,child_session_id,turn_id,message_id) VALUES (?,?,?,?,?,?)",
  ).run("ses_parent", "req-1", "h", "ses_child", "t_parent", "m1");
  const event = db.prepare(
    "INSERT INTO events(session_id,seq,type,payload_json,created_at) VALUES (?,?,?,?,?)",
  );
  event.run("ses_parent", 1, "turn.started", "{}", at(1));
  event.run("ses_child", 1, "turn.started", "{}", at(2));
  event.run("ses_old", 1, "turn.started", "{}", "2026-12-01T00:00:00.000Z");
  const call = db.prepare(
    "INSERT INTO tool_calls(id,session_id,name,args_json,result_json,status,started_at,ended_at) VALUES (?,?,?,?,?,?,?,?)",
  );
  call.run(
    "c_linked",
    "ses_child",
    "run_command",
    '{"command":"make"}',
    '{"content":[{"type":"text","text":"x"}]}',
    "ok",
    at(3),
    at(5),
  );
  call.run("c_orphan", "ses_child", "run_command", "{}", null, "ok", at(6), at(7));
  call.run(
    "c_failed",
    "ses_child",
    "read",
    "{}",
    JSON.stringify({
      content: [
        { type: "text", text: `Cannot read C:\\Users\\tester\\bench\\board\\secret.txt with ${SECRET}` },
      ],
    }),
    "error",
    at(8),
    at(8),
  );
  db.prepare(
    "INSERT INTO approvals(id,session_id,turn_id,tool_call_id,request_sha256,request_json,decision,decided_by) VALUES (?,?,?,?,?,?,?,?)",
  ).run("apv_1", "ses_child", "t_child", "c_linked", "0", "{}", "approved", "mode");
});
afterEach(() => db.close());

const capture: DiagnosticCapture = {
  format: 1,
  id: "01JDCAPTRE0000000000000000",
  workbenchId: WB,
  veraVersion: "0.5.0",
  minutes: 15,
  startedAt: at(0),
  deadline: "2026-12-03T10:15:00.000Z",
  stoppedAt: at(30),
  stopReason: "user",
  incomplete: false,
  counts: { events: 5, global: 1, lost: 0, bytes: 900, writeErrors: 0 },
};
const timeline = [
  {
    t: at(3),
    seq: 1,
    scope: "workbench",
    type: "tool.started",
    sessionId: "ses_child",
    turnId: "t_child",
    callId: "c_linked",
    data: { tool: "run_command" },
  },
  {
    t: at(4),
    seq: 2,
    scope: "workbench",
    type: "run.ended",
    sessionId: "ses_child",
    callId: "c_linked",
    runId: RUN_LINKED,
    data: { exitCode: 3 },
  },
  {
    t: at(5),
    seq: 3,
    scope: "workbench",
    type: "tool.ended",
    sessionId: "ses_child",
    turnId: "t_child",
    callId: "c_linked",
    runId: RUN_LINKED,
    data: { ok: true, modelChars: 120, modelExitCode: 3, modelOutputTruncated: false },
  },
  {
    t: at(6),
    seq: 4,
    scope: "workbench",
    type: "tool.started",
    sessionId: "ses_child",
    callId: "c_orphan",
    data: { tool: "run_command" },
  },
  { t: at(9), seq: 5, scope: "global", type: "renderer.unresponsive", data: { reason: "hang" } },
]
  .map((entry) => JSON.stringify(entry))
  .join("\n");
const record = (id: string, startedAt: string, extra: Partial<ProgramRunRecord> = {}): ProgramRunRecord => ({
  format: 1,
  id,
  sessionId: "ses_child",
  plugin: "vera",
  program: "shell",
  args: ["make"],
  background: false,
  startedAt,
  end: "exited",
  exitCode: 3,
  durationMs: 4,
  logTruncated: false,
  ...extra,
});
const appLog = [
  {
    timestamp: at(4),
    level: "error",
    message: "agent.turn.failed",
    data: { workbenchId: WB, workbenchKey: KEY, message: `failed with ${SECRET}` },
  },
  {
    timestamp: at(4),
    level: "error",
    message: "agent.turn.failed",
    data: { workbenchId: OTHER, workbenchKey: "key-of-folder-b0", message: "other bench" },
  },
  {
    timestamp: at(4),
    level: "warn",
    message: "session.error",
    data: { workbenchId: WB, workbenchKey: "key-of-a-copy00", sessionId: "ses_copy" },
  },
  { timestamp: at(9), level: "error", message: "window.renderer.unresponsive", data: { reason: "hang" } },
  {
    timestamp: at(5),
    level: "info",
    message: "run.ended",
    data: { workbenchId: WB, workbenchKey: KEY, runId: RUN_LINKED },
  },
  { timestamp: "2026-12-03T11:00:00.000Z", level: "error", message: "window.renderer.gone", data: {} },
].map((line) => JSON.stringify(line));
const sanitizer = createSanitizer({
  secrets: [SECRET],
  folders: [{ path: "C:\\Users\\tester\\bench\\board", name: "<workbench>" }],
  windows: true,
});

function build(overrides: Partial<Pick<BundleSources, "appLog" | "excerpts" | "runs" | "timeline">> = {}) {
  return buildDiagnosticBundle({
    capture,
    workbenchKey: KEY,
    stoppedAt: at(30),
    timeline,
    history: readWorkbenchHistory(db, at(0), at(30)),
    runs: [
      record(RUN_LINKED, at(3), { toolCallId: "c_linked", turnId: "t_child" }),
      record(RUN_BEFORE, "2026-12-02T00:00:00.000Z"),
    ],
    unreadableRuns: 0,
    appLog,
    excerpts: [],
    sanitizer,
    platform: "win32",
    exportedAt: at(40),
    ...overrides,
  });
}

function addToTimeline(events: Omit<DiagnosticEntry, "seq">[]): string {
  return [timeline, ...events.map((event, index) => JSON.stringify({ ...event, seq: index + 6 }))].join("\n");
}

it("joins each tool call to its run by the recorded call id and keeps the three views apart", () => {
  const { files } = build();
  const entries =
    files["timeline.jsonl"]
      ?.trim()
      .split("\n")
      .map((line) => diagnosticEntrySchema.parse(JSON.parse(line))) ?? [];
  const linked = entries.find((entry) => entry.type === "call.result" && entry.callId === "c_linked");
  expect(linked).toMatchObject({
    runId: RUN_LINKED,
    data: {
      runLink: "record",
      "program.end": "exited",
      "program.exitCode": 3,
      "recorded.status": "ok",
      "recorded.ok": true,
      "approval.decision": "approved",
      "model.seen": true,
      "model.exitCode": 3,
      "model.chars": 120,
    },
  });
  const orphan = entries.find((entry) => entry.type === "call.result" && entry.callId === "c_orphan");
  expect(orphan?.data).toMatchObject({
    runLink: "unknown",
    runId: "unknown",
    "program.end": "unknown",
    "model.seen": false,
  });
  expect(files["summary.md"]).toContain("| unknown |");
  const failed = entries.find((entry) => entry.type === "call.result" && entry.callId === "c_failed");
  expect(failed?.data).toMatchObject({ tool: "read", runLink: "none", "recorded.status": "error" });
  expect(String(failed?.data?.["recorded.failure"])).toContain("<workbench>\\secret.txt");
  expect(entries.map((entry) => entry.seq)).toEqual(entries.map((_, index) => index + 1));
});

it("counts tool errors separately from a successful tool result with a non-zero process exit", () => {
  const { files } = build();
  expect(files["summary.md"]).toContain(
    "## Tool and process outcomes\n\n- Tool errors: 1\n- Non-zero process exit codes: 1 of 1 observed runs (1 with a known exit code)",
  );
  expect(files["summary.md"]).toContain("exited 3 | ok");
});

it("counts each observed process timeout once and keeps tool wait timeouts separate", () => {
  const { files } = build({
    runs: [
      record(RUN_LINKED, at(3), { toolCallId: "c_linked" }),
      record(RUN_ORPHAN, at(10), { toolCallId: "c_timed", end: "timedOut", exitCode: null }),
    ],
    timeline: addToTimeline([
      {
        t: at(11),
        scope: "workbench",
        type: "run.ended",
        runId: RUN_ORPHAN,
        data: { end: "timedOut", exitCode: null },
      },
      {
        t: at(11),
        scope: "workbench",
        type: "tool.ended",
        callId: "c_timed",
        runId: RUN_ORPHAN,
        data: { ok: true, modelTimedOut: true },
      },
      {
        t: at(12),
        scope: "workbench",
        type: "tool.ended",
        callId: "c_wait",
        data: { ok: true, modelTimedOut: true },
      },
      {
        t: at(13),
        scope: "workbench",
        type: "run.ended",
        runId: RUN_BEFORE,
        data: { end: "exited", exitCode: 0 },
      },
      {
        t: at(14),
        scope: "workbench",
        type: "tool.ended",
        callId: "c_live_error",
        data: { ok: false },
      },
    ]),
  });
  const summary = files["summary.md"];
  expect(summary).toContain("- Tool errors: 2");
  expect(summary).toContain("- Non-zero process exit codes: 1 of 3 observed runs (2 with a known exit code)");
  expect(summary).toContain("- Process timeouts: 1\n- Other timeouts reported by tools: 1");
});

it("counts approvals by request id across live events and history", () => {
  const insert = db.prepare(
    "INSERT INTO approvals(id,session_id,tool_call_id,request_sha256,request_json,decision,decided_by) VALUES (?,'ses_child','c_linked','0','{}',?,?)",
  );
  insert.run("apv_manual_approval", "approved", "user");
  insert.run("apv_history_pending", null, null);
  const { files } = build({
    timeline: addToTimeline([
      { t: at(10), scope: "workbench", type: "approval.requested", approvalId: "apv_1" },
      {
        t: at(10),
        scope: "workbench",
        type: "approval.decided",
        approvalId: "apv_1",
        data: { decision: "approved", by: "mode" },
      },
      {
        t: at(11),
        scope: "workbench",
        type: "approval.decided",
        approvalId: "apv_manual_denial",
        data: { decision: "denied", by: "user" },
      },
      {
        t: at(12),
        scope: "workbench",
        type: "approval.decided",
        approvalId: "apv_cancelled",
        data: { decision: "aborted", by: "mode" },
      },
      { t: at(13), scope: "workbench", type: "approval.requested", approvalId: "apv_live_pending" },
    ]),
  });
  expect(files["summary.md"]).toContain(
    "## Approvals\n\n- Automatic approvals: 1\n- Manual decisions: 2 (1 approved, 1 denied)\n- Pending requests (no recorded decision): 2\n- Cancelled requests: 1",
  );
});

it("scopes the absence of errors to global failures and keeps informational global events", () => {
  const { files } = build({
    timeline: JSON.stringify({
      t: at(9),
      seq: 1,
      scope: "global",
      type: "renderer.responsive",
    }),
    appLog: [JSON.stringify({ timestamp: at(2), level: "info", message: "app.started" })],
  });
  const summary = files["summary.md"];
  expect(summary).toContain("- Tool errors: 1");
  expect(summary).toContain("## Global errors\n\nNo global errors observed.");
  expect(summary).toContain("## Other diagnostic events");
  expect(summary).toContain("[global] renderer.responsive");
  expect(summary).toContain("message=app.started");
});

it("names delegated sessions with their parent and leaves out sessions without activity in the interval", () => {
  const { files, manifest } = build();
  const sessions = files["timeline.jsonl"]
    ?.trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((entry) => entry.type === "session.summary");
  expect(sessions?.map((entry) => [entry.sessionId, entry.data.parentSessionId])).toEqual([
    ["ses_parent", null],
    ["ses_child", "ses_parent"],
  ]);
  expect(manifest.sessions).toEqual({ direct: 1, delegated: 1 });
});

it("keeps this workbench's warnings and global events from the app log and nothing of another workbench", () => {
  const { files, manifest } = build();
  const all = Object.values(files).join("\n");
  expect(all).not.toContain(OTHER);
  expect(all).not.toContain("other bench");
  expect(all).not.toContain("ses_copy");
  const log = manifest.sources.find((source) => source.id === "app.log");
  expect(log).toMatchObject({ included: 2, omitted: 3, masked: 1 });
  expect(manifest.sources.find((source) => source.id === "session.history")).toMatchObject({ masked: 1 });
  const global = files["timeline.jsonl"]
    ?.trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((entry) => entry.scope === "global");
  expect(global?.map((entry) => entry.type)).toEqual(["renderer.unresponsive", "log.entry"]);
  expect(files["summary.md"]).toContain(`## Global errors\n\n- ${at(9)} [global] renderer.unresponsive`);
});

it("exports no secret, title, argument or message text and lists what it did not collect", () => {
  const { files, manifest } = build();
  const all = Object.values(files).join("\n");
  for (const content of [
    SECRET,
    "Flash the secret board",
    "child title",
    '"command"',
    "make TOKEN",
    "C:\\Users\\tester",
  ])
    expect(all).not.toContain(content);
  expect(diagnosticManifestSchema.parse(manifest)).toBeTruthy();
  expect(manifest.privacy.excerpts).toEqual([]);
  expect(Object.keys(files).some((name) => name.startsWith("excerpts/"))).toBe(false);
  expect(manifest.sources.find((source) => source.id === "plugins.internalLogs")?.status).toBe(
    "notCollected",
  );
  expect(manifest.sources.find((source) => source.id === "runs.records")).toMatchObject({
    included: 1,
    omitted: 1,
  });
  expect(manifest.complete).toBe(true);
});

it("exports no part of a secret that crosses a length limit of a tool error", () => {
  for (const [index, length] of [575, 1975].entries()) {
    const text = `token=${"a".repeat(length)} key ${SECRET}`;
    db.prepare(
      "INSERT INTO tool_calls(id,session_id,name,args_json,result_json,status,started_at,ended_at) VALUES (?,'ses_child','read','{}',?,'error',?,?)",
    ).run(`c_cut${index}`, JSON.stringify({ content: [{ type: "text", text }] }), at(6), at(7));
  }
  const failures = (build().files["timeline.jsonl"] ?? "")
    .split("\n")
    .filter((line) => line.includes('"c_cut'))
    .map((line) => JSON.parse(line).data["recorded.failure"]);
  expect(failures).toEqual(["token=[REDACTED] key [REDACTED]", "token=[REDACTED] key [REDACTED]"]);
});

it("adds only the selected excerpts of runs in the interval and zips the files under one folder", () => {
  const { files, manifest } = build({
    excerpts: [
      { runId: RUN_LINKED, text: "make: *** [REDACTED]", truncated: true, masked: true },
      { runId: RUN_ORPHAN, text: "not in the interval", truncated: false, masked: false },
    ],
  });
  expect(manifest.privacy.excerpts).toEqual([RUN_LINKED]);
  expect(files[`excerpts/${RUN_LINKED}.txt`]).toBe("make: *** [REDACTED]");
  const zip = unzipSync(zipDiagnosticBundle(files, "vera-diagnostics"));
  expect(Object.keys(zip).sort()).toEqual(
    ["manifest.json", "summary.md", "timeline.jsonl", `excerpts/${RUN_LINKED}.txt`]
      .map((name) => `vera-diagnostics/${name}`)
      .sort(),
  );
  expect(JSON.parse(strFromU8(zip["vera-diagnostics/manifest.json"] as Uint8Array)).captureId).toBe(
    capture.id,
  );
});

it("marks an incomplete capture and unreadable run records", () => {
  const { manifest } = buildDiagnosticBundle({
    capture: { ...capture, incomplete: true, counts: { ...capture.counts, lost: 4 } },
    workbenchKey: KEY,
    stoppedAt: at(30),
    timeline: `${timeline}\nnot json`,
    history: readWorkbenchHistory(db, at(0), at(30)),
    runs: [],
    unreadableRuns: 2,
    appLog: [],
    excerpts: [],
    sanitizer,
    platform: "linux",
    exportedAt: at(40),
  });
  expect(manifest.complete).toBe(false);
  expect(manifest.sources.find((source) => source.id === "capture.timeline")).toMatchObject({
    status: "partial",
    omitted: 1,
    lost: 4,
  });
  expect(manifest.sources.find((source) => source.id === "runs.records")).toMatchObject({
    status: "partial",
    lost: 2,
  });
});

it("counts run logs that reached their size limit and shows the cut on the call", () => {
  const { files, manifest } = buildDiagnosticBundle({
    capture,
    workbenchKey: KEY,
    stoppedAt: at(30),
    timeline,
    history: readWorkbenchHistory(db, at(0), at(30)),
    runs: [record(RUN_LINKED, at(3), { toolCallId: "c_linked", logTruncated: true })],
    unreadableRuns: 0,
    appLog: [],
    excerpts: [],
    sanitizer,
    platform: "linux",
    exportedAt: at(40),
  });
  expect(manifest.sources.find((source) => source.id === "runs.records")).toMatchObject({ truncated: 1 });
  const call = files["timeline.jsonl"]
    ?.trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .find((entry) => entry.type === "call.result" && entry.callId === "c_linked");
  expect(call?.data).toMatchObject({ "program.logTruncated": true, "model.outputTruncated": false });
});

it("writes a live capture call without a linked run as unknown, never as no run", () => {
  db.prepare(
    "INSERT INTO tool_calls(id,session_id,name,args_json,result_json,status,started_at,ended_at) VALUES ('c_dump','ses_child','wireshark_dumpcap','{}','{}','ok',?,?)",
  ).run(at(10), at(11));
  const { files } = buildDiagnosticBundle({
    capture,
    workbenchKey: KEY,
    stoppedAt: at(30),
    timeline,
    history: readWorkbenchHistory(db, at(0), at(30)),
    runs: [],
    unreadableRuns: 0,
    appLog: [],
    excerpts: [],
    sanitizer,
    platform: "linux",
    exportedAt: at(40),
  });
  const call = files["timeline.jsonl"]
    ?.trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .find((entry) => entry.type === "call.result" && entry.callId === "c_dump");
  expect(call?.data).toMatchObject({ runLink: "unknown", runId: "unknown", "program.end": "unknown" });
});
