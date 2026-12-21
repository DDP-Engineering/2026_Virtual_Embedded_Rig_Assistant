import type { DiagnosticEntry, SessionEvent } from "@vera/shared";
import type { RunObservation } from "../plugins/runner.js";

type Scalar = string | number | boolean | null;
export type DiagnosticEvent = Omit<DiagnosticEntry, "t" | "seq" | "scope" | "data"> & {
  scope?: DiagnosticEntry["scope"];
  data?: Record<string, Scalar | undefined>;
};

const RUN_LOG = /\.vera\/runs\/([0-9A-HJKMNP-TV-Z]{26})\.log/;
const OMITTED =
  /\[(\d+) characters omitted here; the log (?:has all of them|of this successful run was not kept)\]/;
const RESULT_LIMIT = /\n\[truncated: tool result limit(?:; \d+ characters omitted here\]\n|\]$)/;

export function modelView(summary: string): Record<string, Scalar | undefined> & { runId?: string } {
  const view: Record<string, Scalar | undefined> & { runId?: string } = { modelChars: summary.length };
  if (RESULT_LIMIT.test(summary)) view.modelResultLimitCut = true;
  const omitted = OMITTED.exec(summary);
  if (omitted) view.modelOutputOmittedChars = Number(omitted[1]);
  let parsed: unknown;
  try {
    parsed = JSON.parse(summary);
  } catch {}
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const reported = parsed as Record<string, unknown>;
    if (typeof reported.exitCode === "number" || reported.exitCode === null)
      view.modelExitCode = reported.exitCode as number | null;
    if (typeof reported.truncated === "boolean") view.modelOutputTruncated = reported.truncated;
    if (reported.timedOut === true) view.modelTimedOut = true;
    if (reported.stopped === true) view.modelStopped = true;
    if (typeof reported.error === "string" && /^[A-Z_]{2,40}$/.test(reported.error))
      view.modelError = reported.error;
    const log = typeof reported.log === "string" ? RUN_LOG.exec(reported.log) : null;
    if (log?.[1]) view.runId = log[1];
    else if (typeof reported.handle === "string" && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(reported.handle))
      view.runId = reported.handle;
  } else {
    const log = RUN_LOG.exec(summary.slice(0, 4000));
    if (log?.[1]) view.runId = log[1];
  }
  return view;
}

export class DiagnosticProjector {
  private readonly turns = new Map<string, { turnId: string; started: number }>();
  private readonly approvals = new Map<string, { sessionId: string; callId: string }>();

  constructor(private readonly now: () => number = Date.now) {}

  activeTurn(sessionId: string): string | undefined {
    return this.turns.get(sessionId)?.turnId;
  }

  project(sessionId: string, event: SessionEvent): DiagnosticEvent | undefined {
    const turnId = this.turns.get(sessionId)?.turnId;
    const base = { sessionId, ...(turnId ? { turnId } : {}) };
    switch (event.type) {
      case "message.user":
      case "message.queued":
        return {
          type: event.type,
          sessionId,
          data: {
            messageId: event.messageId,
            chars: event.text.length,
            images: event.images?.length ?? 0,
            delegated: event.parentSessionId !== undefined,
            parentSessionId: event.parentSessionId,
          },
        };
      case "message.delivered":
        return { type: "message.delivered", ...base, data: { messages: event.messageIds.length } };
      case "turn.started":
        this.turns.set(sessionId, { turnId: event.turnId, started: this.now() });
        return { type: "turn.started", sessionId, turnId: event.turnId };
      case "turn.done": {
        const started = this.turns.get(sessionId);
        if (started?.turnId === event.turnId) this.turns.delete(sessionId);
        for (const [id, approval] of this.approvals)
          if (approval.sessionId === sessionId) this.approvals.delete(id);
        return {
          type: "turn.ended",
          sessionId,
          turnId: event.turnId,
          data: {
            stopReason: event.stopReason,
            limit: event.limit,
            durationMs:
              started?.turnId === event.turnId ? Math.max(0, this.now() - started.started) : undefined,
          },
        };
      }
      case "session.interrupted":
        this.turns.delete(sessionId);
        return { type: "turn.interrupted", sessionId, turnId: event.turnId };
      case "message.done":
        return {
          type: "message.done",
          ...base,
          data: {
            messageId: event.messageId,
            chars: event.text.length,
            citations: event.citations.length,
            invalidCitations: event.citations.filter((citation) => !citation.valid).length,
          },
        };
      case "tool.started":
        return { type: "tool.started", ...base, callId: event.callId, data: { tool: event.name } };
      case "tool.done": {
        const { runId, ...view } = modelView(event.summary);
        return {
          type: "tool.ended",
          ...base,
          callId: event.callId,
          ...(runId ? { runId } : {}),
          data: { ok: event.ok, durationMs: event.durationMs, ...view },
        };
      }
      case "approval.requested":
        this.approvals.set(event.approvalId, { sessionId, callId: event.callId });
        return {
          type: "approval.requested",
          ...base,
          approvalId: event.approvalId,
          callId: event.callId,
          data: { tool: event.tool },
        };
      case "approval.decided": {
        const requested = this.approvals.get(event.approvalId);
        this.approvals.delete(event.approvalId);
        return {
          type: "approval.decided",
          ...base,
          approvalId: event.approvalId,
          ...(requested ? { callId: requested.callId } : {}),
          data: { decision: event.decision, by: event.by },
        };
      }
      case "question.requested":
        return { type: "question.requested", ...base, data: { questionId: event.question.questionId } };
      case "question.settled":
        return {
          type: "question.settled",
          sessionId,
          turnId: event.turnId,
          data: { questionId: event.questionId, outcome: event.outcome.kind },
        };
      case "session.updated": {
        if (event.status === undefined && event.mode === undefined && event.modelRef === undefined)
          return undefined;
        return {
          type: "session.updated",
          sessionId,
          data: { status: event.status, mode: event.mode, model: event.modelRef },
        };
      }
      case "usage.updated":
        return {
          type: event.type,
          ...base,
          data: {
            inputTokens: event.inputTokens,
            outputTokens: event.outputTokens,
            contextTokens: event.contextTokens,
            requestViewTokens: event.requestViewTokens,
            contextWindow: event.contextWindow,
            inputBudgetTokens: event.inputBudgetTokens,
            reservedOutputTokens: event.reservedOutputTokens,
            safetyMarginTokens: event.safetyMarginTokens,
            estimated: event.estimated,
            compactionStatus: event.compactionStatus,
            calibrationRatio: event.calibration?.ratio,
          },
        };
      case "context.compacted":
        return { type: "context.compacted", ...base, data: { covered: event.covered } };
      case "change.recorded":
        return {
          type: "change.recorded",
          ...base,
          data: {
            changeId: event.changeId,
            ...(event.diffIncomplete
              ? { diffIncomplete: true }
              : { added: event.added, removed: event.removed }),
          },
        };
      case "artifact.saved":
        return { type: "artifact.saved", ...base, data: { bytes: event.bytes } };
      case "error":
        return {
          type: "session.error",
          ...base,
          data: { code: event.code, messageKey: event.messageKey, retryable: event.retryable },
        };
      default:
        return undefined;
    }
  }

  forget(sessionId: string): void {
    this.turns.delete(sessionId);
  }
}

export function runDiagnostic(run: RunObservation): DiagnosticEvent {
  return {
    type: run.kind === "start" ? "run.started" : "run.ended",
    sessionId: run.sessionId,
    ...(run.turnId ? { turnId: run.turnId } : {}),
    ...(run.toolCallId ? { callId: run.toolCallId } : {}),
    runId: run.runId,
    data: {
      kind: run.command ? "command" : "program",
      plugin: run.plugin,
      program: run.command ? undefined : run.program,
      background: run.background,
      end: run.end,
      exitCode: run.exitCode,
      error: run.error,
      durationMs: run.durationMs,
      outputChars: run.outputChars,
      resultTruncated: run.resultTruncated,
      logTruncated: run.logTruncated,
      logKept: run.logKept,
    },
  };
}
