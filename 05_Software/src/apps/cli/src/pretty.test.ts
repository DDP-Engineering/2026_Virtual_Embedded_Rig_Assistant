import type { SessionEvent } from "@vera/shared";
import { expect, it } from "vitest";
import { prettyEvents } from "./pretty.js";

const print = (events: SessionEvent[]) => {
  let text = "";
  const write = prettyEvents("ses_1", (part) => {
    text += part;
  });
  for (const event of events) write(event);
  return text;
};
const done = (stopReason: "end" | "error"): SessionEvent => ({ type: "turn.done", turnId: "t", stopReason });

it("prints a turn as text: the session, the tools, their decisions and the answer once", () => {
  expect(
    print([
      { type: "session.updated", status: "running" },
      { type: "message.user", messageId: "u", text: "Read the board" },
      { type: "message.delta", messageId: "m1", text: "I read " },
      { type: "message.delta", messageId: "m1", text: "it." },
      { type: "message.done", messageId: "m1", text: "I read it.", citations: [] },
      { type: "tool.started", callId: "c", name: "read", args: { path: "board.txt" } },
      { type: "tool.done", callId: "c", ok: true, summary: "board.txt\nline 2", durationMs: 1 },
      { type: "tool.started", callId: "d", name: "write", args: {} },
      { type: "approval.decided", approvalId: "a", decision: "denied", by: "user" },
      { type: "tool.done", callId: "d", ok: false, summary: "Denied\r\nMore", durationMs: 1 },
      { type: "message.done", messageId: "m2", text: "Done.", citations: [] },
      done("end"),
    ] as SessionEvent[]),
  ).toBe(
    [
      "Session ses_1",
      "I read it.",
      '> read {"path":"board.txt"}',
      "  read ok",
      "> write {}",
      "  denied by user",
      "  write failed: Denied",
      "Done.",
      "",
    ].join("\n"),
  );
});

it("says why a turn did not end normally and escapes control characters", () => {
  const text = print([
    { type: "message.delta", messageId: "m", text: "Half\u001b[2J\rover\r\n" },
    { type: "error", code: "OFFLINE", messageKey: "errors.OFFLINE", retryable: true },
    done("error"),
  ] as SessionEvent[]);
  expect(text).toBe(
    "Session ses_1\nHalf\\u001b[2J\\u000dover\r\n\nTurn failed: Cannot reach the model provider. Retry.\n",
  );
});
