import type { SessionEvent } from "@vera/shared";

type Turn = {
  kind: "ordinary" | "plan-review";
  delegated: boolean;
  turnId: string;
};

export function successfulOrdinaryTurn(
  event: SessionEvent,
  turn: Turn | undefined,
): event is Extract<SessionEvent, { type: "turn.done" }> {
  return (
    event.type === "turn.done" &&
    event.stopReason === "end" &&
    turn?.kind === "ordinary" &&
    !turn.delegated &&
    turn.turnId === event.turnId
  );
}

export type LiveSessionActivity =
  | { type: "turn.completed"; turnId: string; title: string }
  | { type: "approval.requested"; approvalId: string; pending: () => boolean }
  | { type: "approval.decided"; approvalId: string }
  | {
      type: "question.requested";
      questionId: string;
      turnId: string;
      aboutPlan?: true;
      pending: () => boolean;
    }
  | { type: "question.settled"; questionId: string; turnId: string };
