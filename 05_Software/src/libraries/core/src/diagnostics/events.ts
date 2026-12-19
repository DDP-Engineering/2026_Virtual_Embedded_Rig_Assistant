// REQ-FUNC-bc5072f7 REQ-DATA-c4be21a4 REQ-DATA-aa230106
import type { DiagnosticEntry, SessionEvent } from "@vera/shared";
import type { RunObservation } from "../plugins/runner.js";

type Scalar = string | number | boolean | null;
/** A timeline entry before the capture gives it a time and a sequence number. */
export type DiagnosticEvent = Omit<DiagnosticEntry, "t" | "seq" | "scope" | "data"> & {
  scope?: DiagnosticEntry["scope"];
  data?: Record<string, Scalar | undefined>;
};

const RUN_LOG = /\.vera\/runs\/([0-9A-HJKMNP-TV-Z]{26})\.log/;
const OMITTED =
  /\[(\d+) characters omitted here; the log (?:has all of them|of this successful run was not kept)\]/;
/** The runtime's last cut: a marker between the kept start and end, or at the end in older results. */
const RESULT_LIMIT = /\n\[truncated: tool result limit(?:; \d+ characters omitted here\]\n|\]$)/;

/**
 * What a tool result told the model, measured on the text the model received: its length, the cuts in it,
 * and the run id and exit code a program result reported. Never the text itself.
 */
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
    // A cut result is no longer JSON; its run log path is still the first one it names.
    const log = RUN_LOG.exec(summary.slice(0, 4000));
    if (log?.[1]) view.runId = log[1];
  }
  return view;
}

/**
 * Turns the published session events of one workbench into metadata-only diagnostic events. It keeps each
 * session's current turn (so tool and approval events carry it) and turn start times (so a turn's end
 * carries its duration); a turn's state is dropped when it ends.
 */
export class DiagnosticProjector {
  private readonly turns = new Map<string, { turnId: string; started: number }>();
  private readonly approvals = new Map<string, { sessionId: string; callId: string }>();

  constructor(private readonly now: () => number = Date.now) {}

  /** The turn a session is running, for events that do not name one (model requests). */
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
        // Titles are derived from what the user wrote: only status, mode and model are recorded.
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
        // Live text, bookmarks, plan and todo edits carry nothing a diagnosis needs.
        return undefined;
    }
  }

  /** A session's turn state ends with its workbench. */
  forget(sessionId: string): void {
    this.turns.delete(sessionId);
  }
}

/** A run's start or end as a diagnostic event. */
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
