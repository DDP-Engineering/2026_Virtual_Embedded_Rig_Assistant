import { addAbortListener } from "node:events";
import { type DelegatedTurnStatus, type SessionState, type StopReason, veraError } from "@vera/shared";
import type { DelegatedTurnIdentity } from "./delegation.js";
import type { SessionListener } from "./hub.js";

interface DelegatedTurnView {
  launch: DelegatedTurnIdentity;
  snapshot: SessionState;
  seq: number;
}

export function delegatedTurnStatus(
  outcome: StopReason | "interrupted" | null,
  awaitingApproval: boolean,
): DelegatedTurnStatus {
  if (outcome === "end") return "completed";
  if (outcome === "aborted") return "stopped";
  return outcome ?? (awaitingApproval ? "awaiting_approval" : "running");
}

interface DelegatedTurnResult {
  sessionId: string;
  turnId: string;
  status: DelegatedTurnStatus;
  toolSteps: number;
  reply?: string;
  error?: { code: string; retryable: boolean };
  timedOut?: true;
}

export function projectDelegatedTurn({
  launch: { sessionId, turnId },
  snapshot,
}: DelegatedTurnView): DelegatedTurnResult {
  const turn = snapshot.turns.find((entry) => entry.turnId === turnId);
  if (!turn) throw veraError("INTERNAL");
  const progress = { sessionId, turnId, toolSteps: turn.steps };
  if (snapshot.interrupted.includes(turnId)) return { ...progress, status: "interrupted" };
  if (turn.stopReason === "end") {
    const final = snapshot.items.findLast(
      (item) => item.kind === "assistant" && item.turnId === turnId && !item.streaming,
    );
    return {
      ...progress,
      status: "completed",
      ...(final?.kind === "assistant" && final.text ? { reply: final.text } : {}),
    };
  }
  if (turn.stopReason) {
    const failure =
      turn.stopReason === "aborted" ? undefined : snapshot.items.findLast((item) => item.kind === "error");
    return {
      ...progress,
      status: delegatedTurnStatus(turn.stopReason, false),
      ...(failure?.kind === "error" && { error: { code: failure.code, retryable: failure.retryable } }),
    };
  }

  return { ...progress, status: delegatedTurnStatus(null, pendingApproval(snapshot, turnId) !== undefined) };
}

function pendingApproval(snapshot: SessionState, turnId: string): string | undefined {
  if (snapshot.activeTurnId !== turnId) return undefined;
  return snapshot.approvals.find(
    (approval) =>
      approval.decision === null &&
      snapshot.items.some(
        (item) => item.kind === "tool" && item.turnId === turnId && item.id === approval.callId,
      ),
  )?.approvalId;
}

export async function waitForDelegatedTurn(
  inspect: () => DelegatedTurnView,
  subscribe: (sinceSeq: number, listener: SessionListener) => () => void,
  waitMs: number,
  signal: AbortSignal,
  reported?: Set<string>,
): Promise<DelegatedTurnResult> {
  signal.throwIfAborted();
  const read = () => {
    const view = inspect();
    const result = projectDelegatedTurn(view);
    const approval =
      result.status === "awaiting_approval" ? pendingApproval(view.snapshot, result.turnId) : undefined;
    const known = approval !== undefined && reported?.has(approval) === true;
    if (approval !== undefined) reported?.add(approval);
    return { view, result, waiting: result.status === "running" || known };
  };
  const first = read();
  if (!first.waiting) return first.result;
  if (waitMs === 0) return { ...first.result, timedOut: true };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let abortListener: ReturnType<typeof addAbortListener> | undefined;
  let unsubscribe: (() => void) | undefined;
  try {
    const outcome = await new Promise<DelegatedTurnResult>((resolve, reject) => {
      let settled = false;
      const refresh = (deadline: boolean) => {
        if (settled) return;
        try {
          signal.throwIfAborted();
          const current = read();
          if (current.waiting && !deadline) return;
          settled = true;
          resolve(current.waiting ? { ...current.result, timedOut: true } : current.result);
        } catch (error) {
          settled = true;
          reject(error);
        }
      };
      abortListener = addAbortListener(signal, () => {
        settled = true;
        reject(signal.reason);
      });
      timer = setTimeout(() => refresh(true), waitMs);
      unsubscribe = subscribe(first.view.seq, (seq, event) => {
        if (seq === undefined) return;
        if (event.type === "approval.requested" || event.type === "approval.decided")
          queueMicrotask(() => refresh(false));
        if (event.type === "turn.done" && event.turnId === first.result.turnId) refresh(false);
      });
    });
    signal.throwIfAborted();
    return outcome;
  } finally {
    clearTimeout(timer);
    abortListener?.[Symbol.dispose]();
    unsubscribe?.();
  }
}
