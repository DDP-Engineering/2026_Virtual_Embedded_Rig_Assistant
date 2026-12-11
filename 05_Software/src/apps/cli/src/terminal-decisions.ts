import { confirmationMatches, questionReplySchema, type SessionEvent, veraError } from "@vera/shared";
import type { CliSession } from "./session-host.js";
import type { ControlCopy } from "./terminal-control-copy.js";

export type TerminalDecision = Extract<SessionEvent, { type: "approval.requested" | "question.requested" }>;

export function decisionId(event: TerminalDecision) {
  return event.type === "approval.requested" ? event.approvalId : event.question.questionId;
}

function literal(value: unknown) {
  return JSON.stringify(value).replace(
    /[\p{Cf}\u007f-\u009f]/gu,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export function decisionText(event: TerminalDecision, copy: ControlCopy) {
  if (event.type === "question.requested")
    return [
      event.question.question,
      ...event.question.choices.map(
        (choice, i) =>
          `${i + 1}. ${choice}${event.question.recommended === i + 1 ? ` (${copy.recommended})` : ""}`,
      ),
      ...(event.question.deadline ? [`${copy.deadline}  ${event.question.deadline}`] : []),
      copy.answer,
      copy.back,
    ].join("\n");
  const { tool, path, program, download, diff, truncated } = event;
  return [
    `${tool}  ${literal(path)}`,
    ...(program ? Object.entries(program).map(([k, v]) => `${k}  ${literal(v)}`) : []),
    ...(download ? [literal(download)] : []),
    ...(diff ? diff.split(/\r?\n/).map((line) => literal(line).slice(1, -1)) : []),
    ...(truncated ? [`… (${truncated.diff} B)`] : []),
    program?.confirm ? `${copy.confirm} ${literal(program.confirm)}` : copy.approve,
    copy.back,
  ].join("\n");
}

export async function submitDecision(event: TerminalDecision, input: string, session: CliSession) {
  if (event.type === "question.requested") {
    const { questionId, choices } = event.question;
    const value = input.startsWith("/text ")
      ? { kind: "text", text: input.slice(6) }
      : input === "/cancel"
        ? { kind: "cancel" }
        : /^\d+$/.test(input)
          ? { kind: "choice", choice: Number(input) }
          : { kind: "text", text: input };
    const reply = questionReplySchema.parse(value);
    if (reply.kind === "choice" && reply.choice > choices.length) throw veraError("INVALID");
    if (session.control) await session.control({ op: "answer", id: questionId, reply });
    else if (session.answer) session.answer(questionId, reply);
    else throw veraError("INVALID");
    return;
  }
  if (!session.isPending(event.approvalId)) throw veraError("CONFLICT");
  const match = /^approve(?: (.+))?$/u.exec(input);
  const word = event.program?.confirm ?? null;
  if (input !== "deny" && (!match || (word ? !confirmationMatches(word, match[1]) : !!match[1])))
    throw veraError("INVALID");
  const decision = input === "deny" ? "denied" : "approved";
  if (session.control)
    await session.control({
      op: "approval",
      id: event.approvalId,
      hash: event.requestSha256,
      decision,
      ...(match?.[1] ? { confirmation: match[1] } : {}),
    });
  else session.decide(event, decision, match?.[1]);
}
