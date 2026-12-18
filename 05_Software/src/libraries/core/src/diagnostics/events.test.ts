// REQ-FUNC-bc5072f7 REQ-DATA-c4be21a4
import type { SessionEvent } from "@vera/shared";
import { expect, it } from "vitest";
import { DiagnosticProjector, modelView, runDiagnostic } from "./events.js";

const RUN = "01JABCDEFGHJKMNPQRSTVWXYZ0";

it("projects a turn with a program call into metadata that never holds message, argument or output text", () => {
  let clock = 1000;
  const projector = new DiagnosticProjector(() => clock);
  const events: SessionEvent[] = [
    {
      type: "message.user",
      messageId: "m1",
      text: "please flash the secret board",
      parentSessionId: "ses_parent",
    },
    { type: "turn.started", turnId: "t1" },
    { type: "tool.started", callId: "c1", name: "run_command", args: { command: "make TOKEN=abc" } },
    {
      type: "approval.requested",
      approvalId: "apv_1",
      callId: "c1",
      requestSha256: "0".repeat(64),
      tool: "run_command",
      path: "",
      diff: "make TOKEN=abc",
      bytes: 0,
    } as SessionEvent,
    { type: "approval.decided", approvalId: "apv_1", decision: "approved", by: "mode" },
    {
      type: "tool.done",
      callId: "c1",
      ok: true,
      summary: JSON.stringify({
        exitCode: 3,
        durationMs: 5,
        output: "make: *** error",
        truncated: false,
        log: `.vera/runs/${RUN}.log`,
      }),
      durationMs: 7,
    },
    { type: "message.done", messageId: "m2", text: "It failed with code 3", citations: [] },
    { type: "session.updated", title: "secret board" },
    { type: "turn.done", turnId: "t1", stopReason: "end" },
  ];
  const projected = events.map((event) => {
    clock += 10;
    return projector.project("ses_child", event);
  });
  const text = JSON.stringify(projected);
  for (const content of ["flash the secret", "TOKEN=abc", "make: ***", "It failed", "secret board"])
    expect(text).not.toContain(content);
  expect(projected[0]).toMatchObject({
    type: "message.user",
    data: { delegated: true, parentSessionId: "ses_parent", chars: 29 },
  });
  expect(projected[2]).toMatchObject({
    type: "tool.started",
    turnId: "t1",
    callId: "c1",
    data: { tool: "run_command" },
  });
  expect(projected[4]).toMatchObject({
    type: "approval.decided",
    callId: "c1",
    data: { decision: "approved", by: "mode" },
  });
  expect(projected[5]).toMatchObject({
    type: "tool.ended",
    callId: "c1",
    runId: RUN,
    data: { ok: true, modelExitCode: 3, modelOutputTruncated: false },
  });
  expect(projected[7]).toBeUndefined();
  expect(projected[8]).toMatchObject({
    type: "turn.ended",
    turnId: "t1",
    data: { stopReason: "end", durationMs: 70 },
  });
  expect(projector.activeTurn("ses_child")).toBeUndefined();
});

it("measures the cuts in what the model received", () => {
  expect(modelView(`${"x".repeat(10)}\n[truncated: tool result limit]`)).toMatchObject({
    modelResultLimitCut: true,
  });
  const middle = modelView(`start\n[truncated: tool result limit; 900 characters omitted here]\nend`);
  expect(middle).toMatchObject({ modelResultLimitCut: true });
  expect(middle.modelOutputOmittedChars).toBeUndefined();
  expect(
    modelView('{"output":"a\\n[1234 characters omitted here; the log has all of them]\\nb"}'),
  ).toMatchObject({
    modelOutputOmittedChars: 1234,
  });
  expect(
    modelView(
      '{"output":"a\\n[56 characters omitted here; the log of this successful run was not kept]\\nb"}',
    ),
  ).toMatchObject({ modelOutputOmittedChars: 56 });
  // A cut result is no longer JSON, but still names its run log.
  expect(modelView(`{"exitCode":1,"log":".vera/runs/${RUN}.log","output":"`)).toMatchObject({ runId: RUN });
  expect(modelView(JSON.stringify({ handle: RUN, log: `.vera/runs/${RUN}.log` })).runId).toBe(RUN);
});

it("turns a run observation into a run event without arguments", () => {
  expect(
    runDiagnostic({
      kind: "end",
      workbench: "/w",
      runId: RUN,
      sessionId: "ses_1",
      toolCallId: "c1",
      turnId: "t1",
      command: true,
      background: false,
      startedAt: "2026-12-03T10:00:00.000Z",
      end: "exited",
      exitCode: 3,
      durationMs: 12,
    }),
  ).toMatchObject({
    type: "run.ended",
    runId: RUN,
    callId: "c1",
    turnId: "t1",
    data: { kind: "command", exitCode: 3 },
  });
});
