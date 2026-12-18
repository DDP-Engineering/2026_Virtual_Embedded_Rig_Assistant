import { useQuery } from "@tanstack/react-query";
import type { MemoryDecision, MemoryNoteInput, MemoryReceipt, SessionState } from "@vera/shared";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { ErrorMessage } from "../error-message.js";
import { returnFocusToComposer } from "./composer-focus.js";

function NoteVersion({ note, label }: { note: MemoryNoteInput; label: string }) {
  const { t } = useTranslation();
  return (
    <div>
      <h4>{label}</h4>
      <strong>{note.title}</strong>
      <p className="memory-body">{note.body}</p>
      {note.tags.length > 0 && <p>{t("memory.tags", { tags: note.tags.join(", ") })}</p>}
    </div>
  );
}

export function MemoryProposalCard({
  workbenchId,
  sessionId,
  review,
  disabled,
}: {
  workbenchId: string;
  sessionId: string;
  review: NonNullable<SessionState["memoryReview"]>;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const label = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusedDecision = useRef(false);
  const deciding = useRef(false);
  const live = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MemoryReceipt>();
  const [error, setError] = useState<unknown>();
  const receipt = review.receipt ?? result;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (receipt && focusedDecision.current) {
      focusedDecision.current = false;
      // The outcome is announced by its status line; focus goes on to the message box.
      returnFocusToComposer(heading.current?.closest("section"));
    }
  }, [receipt]);
  const query = useQuery({
    queryKey: ["memory.pending", workbenchId, sessionId, review.proposalId, label],
    queryFn: async ({ signal }) => {
      const result = await api.invoke("session.memory.pending", { workbenchId, sessionId });
      signal.throwIfAborted();
      return result;
    },
    enabled: !receipt,
    retry: false,
    gcTime: 0,
  });
  const proposal = query.data?.proposalId === review.proposalId ? query.data : undefined;
  async function decide(decision: MemoryDecision) {
    if (!proposal || receipt || disabled || deciding.current || query.isFetching) return;
    deciding.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api.invoke("session.memory.decide", {
        workbenchId,
        sessionId,
        proposalId: proposal.proposalId,
        decision,
      });
      if (live.current) setResult(saved);
    } catch (reason) {
      if (live.current) setError(reason);
    } finally {
      deciding.current = false;
      if (live.current) setBusy(false);
    }
  }
  return (
    <section className="question-card memory-proposal" aria-labelledby={label}>
      <h3 ref={heading} id={label} tabIndex={-1}>
        {t("memory.proposal")}
      </h3>
      {receipt ? (
        <p role="status">
          {
            {
              approved: t("memory.approved"),
              rejected: t("memory.rejected"),
              expired: t("memory.expired"),
              failed: t("memory.failed"),
            }[receipt.status]
          }
        </p>
      ) : (
        <>
          {query.isFetching && <p role="status">{t("memory.loading")}</p>}
          {query.isError && <ErrorMessage error={query.error} />}
          {!query.isFetching && !query.isError && !proposal && <p role="status">{t("memory.expired")}</p>}
          {query.isError && (
            <button type="button" onClick={() => void query.refetch()}>
              {t("settings.retry")}
            </button>
          )}
          {proposal && !query.isFetching && (
            <>
              <div className="memory-versions">
                {proposal.previous && <NoteVersion note={proposal.previous} label={t("memory.current")} />}
                <NoteVersion note={proposal.input.draft} label={t("memory.proposed")} />
              </div>
              <div
                className="memory-actions"
                onFocusCapture={() => {
                  focusedDecision.current = true;
                }}
                onBlurCapture={(event) => {
                  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
                    focusedDecision.current = false;
                  }
                }}
              >
                <button type="button" disabled={disabled || busy} onClick={() => void decide("reject")}>
                  {t("memory.reject")}
                </button>
                <button
                  type="button"
                  disabled={disabled || busy}
                  className="primary"
                  onClick={() => void decide("approve")}
                >
                  {t("memory.saveNote")}
                </button>
              </div>
            </>
          )}
          {error !== undefined && <ErrorMessage error={error} />}
        </>
      )}
    </section>
  );
}
