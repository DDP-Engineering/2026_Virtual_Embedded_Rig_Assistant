import { sessionEventSchema } from "@vera/shared";
import { expect, it } from "vitest";
import { sessionOutput } from "./session-output.js";

it("prints feedback, tool, model and compaction events as recorded", () => {
  const comment = {
    id: "on",
    text: "sensitive",
    target: {
      revision: 1,
      stepIndex: 0,
      stepText: "sensitive",
      range: { start: 0, end: 9, quote: "sensitive" },
    },
  };
  const review = {
    id: "error",
    expectedPlanRevision: 1,
    expectedFeedbackRevision: 1,
    plan: [{ id: "sensitive", text: "sensitive", status: "pending" }],
    comments: [comment],
    turnId: "on",
    messageId: "error",
    submittedAt: "2026-11-19T00:00:00.000Z",
    stopReason: null,
  };
  const protect = (text: string) => text.replaceAll("sensitive", "[REDACTED]").replaceAll("on", "[REDACTED]");
  for (const raw of [
    { type: "plan.comments.saved", comments: [comment] },
    { type: "plan.review.submitted", review },
    { type: "plan.review.restored", reviewId: "error", expectedFeedbackRevision: 2, comments: [comment] },
    { type: "tool.started", callId: "on", name: "read", args: { value: "sensitive" } },
    { type: "session.updated", modelRef: "replay/sensitive" },
    {
      type: "context.compacted",
      covered: 4,
      fingerprint: "abc",
      note: "[Derived historical context] sensitive",
      refs: [],
      images: [],
    },
  ]) {
    const event = sessionEventSchema.parse(raw);
    expect(sessionOutput(event, protect)).toEqual(event);
  }
});

it("names the error code when an error message key holds a stored secret", () => {
  const protect = (text: string) => text.replaceAll("on", "[REDACTED]");
  const error = sessionEventSchema.parse({
    type: "error",
    code: "PROVIDER",
    messageKey: "on",
    retryable: false,
  });
  expect(sessionEventSchema.parse(sessionOutput(error, protect))).toEqual({
    ...error,
    messageKey: "errors.PROVIDER",
  });
  const plain = sessionEventSchema.parse({ ...error, messageKey: "errors.PROVIDER" });
  expect(sessionOutput(plain, protect)).toBe(plain);
});
