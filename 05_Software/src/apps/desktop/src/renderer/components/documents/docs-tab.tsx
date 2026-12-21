import { useQuery, useQueryClient } from "@tanstack/react-query";
import { defaultFileOpenMode, type FileOpenMode, veraError } from "@vera/shared";
import { ListCollapse, ListRestart } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { ErrorMessage } from "../error-message.js";
import { DocsTree, useTreeExpansion } from "./docs-tree.js";
import { useIndexedDocuments } from "./document-index-queries.js";
import { useDescribeDocument } from "./file-actions.js";
import { FilesIndexControls } from "./files-index-controls.js";
import { GitStatusControls, useGitStatus } from "./git-status.js";
import { useDocumentViewer } from "./viewer-context.js";

export function DocsTab({
  workbenchId,
  indexLease,
  gitEnabled = false,
  fileOpenMode = defaultFileOpenMode,
  readOnly,
  editExclusions,
}: {
  workbenchId: string;
  indexLease: number;
  gitEnabled?: boolean;
  fileOpenMode?: FileOpenMode;
  readOnly: boolean;
  editExclusions?: () => void;
}) {
  const describe = useDescribeDocument();
  const { t } = useTranslation(),
    client = useQueryClient(),
    open = useDocumentViewer();
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState("");
  const expansion = useTreeExpansion(workbenchId);
  const hitsTitle = useId();
  const git = useGitStatus(workbenchId, indexLease, gitEnabled);
  const gitSnapshot = git.current?.status;
  useEffect(() => {
    if (gitSnapshot?.state !== "ready") return;
    void client.invalidateQueries({ queryKey: ["docs.tree", workbenchId] });
    void client.invalidateQueries({ queryKey: ["docs.find", workbenchId] });
  }, [client, workbenchId, gitSnapshot]);
  const list = useIndexedDocuments(workbenchId);
  const results = useQuery({
    queryKey: ["docs.search", workbenchId, search],
    enabled: !!search,
    queryFn: async () => {
      const result = await api.invoke("docs.search", { workbenchId, query: search });
      if (result.workbenchId !== workbenchId) throw veraError("CONFLICT");
      return result;
    },
  });
  useEffect(() => {
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ["docs.search", workbenchId] });
      void client.invalidateQueries({ queryKey: ["docs.tree", workbenchId] });
      void client.invalidateQueries({ queryKey: ["docs.find", workbenchId] });
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refreshSoon = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        refresh();
      }, 300);
    };
    const resetDisplay = (owner?: string) => {
      for (const channel of ["docs.search", "docs.tree", "docs.find", "docs.stat"])
        void client.resetQueries({ queryKey: owner === undefined ? [channel] : [channel, owner] });
    };
    const off = api.subscribe("workbench", workbenchId, (event) => {
      if (event.type === "index.document") refreshSoon();
      if (event.type === "config.changed") resetDisplay(workbenchId);
    });
    const offApp = api.subscribe("app", (event) => {
      if (event.type === "settings.changed") resetDisplay();
    });
    window.addEventListener("focus", refreshSoon);
    refresh();
    const follow = window.setInterval(() => {
      if (document.hidden) return;
      void client.invalidateQueries({ queryKey: ["docs.tree", workbenchId] });
    }, 5000);
    return () => {
      clearTimeout(timer);
      window.clearInterval(follow);
      window.removeEventListener("focus", refreshSoon);
      off();
      offApp();
    };
  }, [workbenchId, client]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  return (
    <section className="docs-tab" aria-label={t("panel.docs")}>
      <FilesIndexControls
        workbenchId={workbenchId}
        indexLease={indexLease}
        readOnly={readOnly}
        editExclusions={editExclusions}
        search={
          <>
            <input
              type="search"
              data-docs-search
              aria-label={t("documents.search")}
              placeholder={t("documents.search")}
              maxLength={200}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {search && search === query.trim() && (
              <button
                type="button"
                data-action="refresh-file-filter"
                aria-label={t("documents.refreshFilter")}
                title={t("documents.refreshFilter")}
                onClick={() =>
                  void client.invalidateQueries({ queryKey: ["docs.find", workbenchId, search], exact: true })
                }
              >
                <ListRestart aria-hidden="true" />
              </button>
            )}
          </>
        }
        collapse={
          <button
            type="button"
            data-action="collapse-all"
            aria-label={t("documents.collapseAll")}
            title={t("documents.collapseAll")}
            disabled={!expansion.expanded.size || !!query.trim()}
            onClick={() => expansion.save(new Set())}
          >
            <ListCollapse aria-hidden="true" />
          </button>
        }
      />
      {gitEnabled && <GitStatusControls {...git} />}
      {list.isError ? (
        <>
          <ErrorMessage error={list.error} />
          <button type="button" onClick={() => void list.refetch()}>
            {t("settings.retry")}
          </button>
        </>
      ) : list.isPending ? (
        <p role="status">{t("home.loading")}</p>
      ) : (
        <>
          {!list.data.length && !search && <p>{t("documents.empty")}</p>}
          <DocsTree
            workbenchId={workbenchId}
            documents={list.data}
            describe={describe}
            query={search}
            expansion={expansion}
            fileOpenMode={fileOpenMode}
            gitLease={gitEnabled ? indexLease : undefined}
            gitEntries={gitSnapshot?.state === "ready" ? gitSnapshot.entries : undefined}
            gitChangesOnly={gitSnapshot?.state === "ready" && git.filtered}
          />
          {search && (
            <section className="docs-hits" data-docs-hits aria-labelledby={hitsTitle}>
              <h3 id={hitsTitle}>{t("documents.inDocuments")}</h3>
              {results.isError ? (
                <>
                  <ErrorMessage error={results.error} />
                  <button type="button" onClick={() => void results.refetch()}>
                    {t("settings.retry")}
                  </button>
                </>
              ) : results.isPending ? (
                <p role="status">{t("home.loading")}</p>
              ) : !results.data.results.length ? (
                <p role="status">
                  {results.data.usage.mode === null && results.data.usage.reason === "revision-conflict"
                    ? t("documents.searchChanging")
                    : results.data.usage.mode === null && results.data.usage.reason === "index-not-ready"
                      ? t("documents.searchUnavailable")
                      : results.data.coverage === "complete"
                        ? t("documents.noResults")
                        : t("documents.noPublishedResults")}
                </p>
              ) : (
                <ol className="documents-list">
                  {results.data.results.map((hit) => (
                    <li key={hit.ref}>
                      <p>{hit.displayRef ?? hit.ref}</p>
                      <p>{hit.snippet}</p>
                      <button
                        type="button"
                        aria-label={t("documents.openNamed", { path: hit.displayRef ?? hit.ref })}
                        onClick={() => open?.({ ref: hit.ref }, undefined, fileOpenMode)}
                      >
                        {t("documents.open")}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
