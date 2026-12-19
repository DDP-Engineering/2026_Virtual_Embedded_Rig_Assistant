// REQ-UX-18000003 REQ-REL-18000004 REQ-REL-18000006
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { useSessionView } from "../../hooks/session-view.js";
import { documentKey, useDocumentTabs, useDocumentViewer } from "../documents/viewer-context.js";
import { ErrorMessage } from "../error-message.js";
import { Pager, usePaged } from "../pager.js";

export function ChangesTab({ workbenchId, sessionId }: { workbenchId: string; sessionId: string }) {
  return <ChangesView key={`${workbenchId}/${sessionId}`} workbenchId={workbenchId} sessionId={sessionId} />;
}

function ChangesView({ workbenchId, sessionId }: { workbenchId: string; sessionId: string }) {
  const { t, i18n } = useTranslation();
  const { view, error, retry } = useSessionView(sessionId);
  const open = useDocumentViewer();
  const active = useDocumentTabs()?.active;
  // Replay from the snapshot sequence before the first list read, so live edits refresh it.
  const revision = view?.state.changes.map((c) => c.changeId).join(",");
  const list = useQuery({
    queryKey: ["changes.list", workbenchId, sessionId, revision],
    queryFn: () => api.invoke("changes.list", { sessionId }),
    enabled: !!view,
  });
  const ordered = (list.data ?? []).slice().sort((a, b) => (b.turnNumber ?? 0) - (a.turnNumber ?? 0));
  const { rows, pager } = usePaged(ordered);
  const groups = new Map<number | undefined, typeof rows>();
  for (const row of rows) {
    const group = groups.get(row.turnNumber);
    if (group) group.push(row);
    else groups.set(row.turnNumber, [row]);
  }
  return (
    <section className="changes-tab" aria-labelledby="session-changes-heading">
      <h2 id="session-changes-heading">{t("panel.changes")}</h2>
      {error !== undefined || list.isError ? (
        <>
          <ErrorMessage error={error ?? list.error} />
          <button type="button" onClick={() => (error !== undefined ? retry() : void list.refetch())}>
            {t("settings.retry")}
          </button>
        </>
      ) : !view || list.isPending ? (
        <p role="status">{t("home.loading")}</p>
      ) : list.data.length === 0 ? (
        <p className="muted">{t("changes.empty")}</p>
      ) : (
        <>
          <section aria-label={t("changes.history")}>
            {[...groups].map(([turn, operations]) => (
              <section
                key={turn ?? "unassigned"}
                aria-label={turn === undefined ? t("changes.unassigned") : t("changes.turn", { turn })}
              >
                <h3>{turn === undefined ? t("changes.unassigned") : t("changes.turn", { turn })}</h3>
                <ol className="changes-list">
                  {operations.map(({ changeId, path, added, removed, diffIncomplete, createdAt }) => {
                    const target = { sessionChange: { sessionId, changeId, path } };
                    return (
                      <li key={changeId}>
                        <button
                          type="button"
                          data-change={changeId}
                          aria-pressed={active === documentKey(target)}
                          onClick={() => open?.(target)}
                        >
                          <span>{path}</span>
                          <span className="changes-meta">
                            <span className="changes-counts">
                              {diffIncomplete ? (
                                t("changes.countsUnknown")
                              ) : (
                                <>
                                  <span className="diff-added">+{added}</span>{" "}
                                  <span className="diff-removed">−{removed}</span>
                                </>
                              )}
                            </span>
                            <time dateTime={createdAt}>
                              {new Date(createdAt).toLocaleString(i18n.language)}
                            </time>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </section>
          <Pager {...pager} />
        </>
      )}
    </section>
  );
}
