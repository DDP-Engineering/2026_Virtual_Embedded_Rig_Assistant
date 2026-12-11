import { expect, it, vi } from "vitest";
import type { CliSession } from "./session-host.js";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { decisionText, submitDecision, type TerminalDecision } from "./terminal-decisions.js";

it("requires the live digest and typed confirmation for an irreversible decision", async () => {
  const session: CliSession = {
    id: "ses_board",
    model: "replay/demo",
    isPending: vi.fn(() => true),
    control: vi.fn(async () => null),
    send: vi.fn(),
    stop: vi.fn(),
    subscribe: () => () => {},
    waitIdle: async () => null,
    decide: vi.fn(),
  };
  const request: TerminalDecision = {
    type: "approval.requested",
    approvalId: "approval",
    callId: "call",
    tool: "run_program",
    path: "board",
    diff: "",
    bytes: 0,
    requestSha256: "a".repeat(64),
    program: {
      pluginId: "fixture",
      trial: false,
      program: "board",
      programVersion: null,
      executable: "/board",
      args: ["mark"],
      cwd: ".",
      risk: "irreversible",
      confirm: "mark",
      notes: ["Operating \x1b[31m"],
      files: [],
    },
  };
  const shown = decisionText(request, terminalControlCopy.en);
  expect(shown).toContain("mark");
  expect(shown).not.toContain("\x1b[31m");
  await expect(submitDecision(request, "approve", session)).rejects.toMatchObject({ code: "INVALID" });
  await expect(submitDecision(request, "approve other", session)).rejects.toMatchObject({ code: "INVALID" });
  expect(session.control).not.toHaveBeenCalled();
  await submitDecision(request, "approve mark", session);
  expect(session.control).toHaveBeenLastCalledWith({
    op: "approval",
    id: "approval",
    hash: request.requestSha256,
    decision: "approved",
    confirmation: "mark",
  });
  await submitDecision(request, "deny", session);
  expect(session.control).toHaveBeenLastCalledWith({
    op: "approval",
    id: "approval",
    hash: request.requestSha256,
    decision: "denied",
  });
  vi.mocked(session.isPending).mockReturnValue(false);
  await expect(submitDecision(request, "approve mark", session)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(session.control).toHaveBeenCalledTimes(2);
});

it("can send a literal numeric answer or reserved word as free text", async () => {
  const question: TerminalDecision = {
    type: "question.requested",
    question: {
      questionId: "q_00000000000000000000000000",
      turnId: "turn",
      callId: "call",
      question: "Which baud rate?",
      choices: ["9600", "19200"],
      deadline: null,
      recommended: null,
    },
  };
  const session: CliSession = {
    id: "ses_board",
    model: "replay/demo",
    isPending: () => true,
    control: vi.fn(async () => null),
    send: vi.fn(),
    stop: vi.fn(),
    subscribe: () => () => {},
    waitIdle: async () => null,
    decide: vi.fn(),
  };
  for (const text of ["2", "115200", "/cancel"]) {
    await submitDecision(question, `/text ${text}`, session);
    expect(session.control).toHaveBeenLastCalledWith({
      op: "answer",
      id: question.question.questionId,
      reply: { kind: "text", text },
    });
  }
});

it("shows the recommended choice and the host's automatic-answer deadline", () => {
  const question: TerminalDecision = {
    type: "question.requested",
    question: {
      questionId: "q_00000000000000000000000000",
      turnId: "turn",
      callId: "call",
      question: "Which port?",
      choices: ["COM1", "COM2"],
      deadline: "2026-12-11T12:15:00.000Z",
      recommended: 2,
    },
  };
  const text = decisionText(question, terminalControlCopy.en);
  expect(text).toContain("COM2 (Recommended)");
  expect(text).toContain("2026-12-11T12:15:00.000Z");
});
