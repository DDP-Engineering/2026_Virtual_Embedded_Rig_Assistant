// REQ-UX-b429f75e REQ-REL-4565527c
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ChatImportResult, type ChatImportSource, chatImportBatchLimit } from "@vera/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ErrorMessage } from "./error-message.js";
import { Pager, usePaged } from "./pager.js";
import { formatBytes } from "./workbench.js";

const queryKey = ["chatImport.list"] as const;

/** Discovers local metadata when Settings mounts the Import chats page. */
export function ImportChats() {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const catalog = useQuery({
    queryKey,
    queryFn: () => api.invoke("chatImport.list", {}),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    retry: false,
  });
  const [source, setSource] = useState<ChatImportSource | "all">("all");
  const [destination, setDestination] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<ChatImportResult>([]);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const busy = catalog.isFetching || pending;
  const choices = catalog.data?.destinations ?? [];
  const resolvedDestination = choices.some(({ key }) => key === destination) ? destination : "";
  const chats = catalog.data?.chats ?? [];
  const selectedIds = chats.filter(({ id }) => selected.has(id)).map(({ id }) => id);
  const results = new Map(result.map(({ id, status }) => [id, status]));
  const reasons = new Map(result.map(({ id, reason }) => [id, reason]));
  const failureLabels = {
    "too-large": t("importChats.tooLarge"),
    "in-progress": t("importChats.inProgress"),
    rewound: t("importChats.rewound"),
  };
  const failureLabel = (id: string) => {
    const reason = reasons.get(id);
    return reason ? failureLabels[reason] : t("importChats.failed");
  };
  const labels = { claude: "Claude Code", codex: "Codex" };
  const chooseFolder = t("workbench.chooseFolder");
  const language = i18n.resolvedLanguage ?? "en";
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
  const { rows, pager } = usePaged(source === "all" ? chats : chats.filter((chat) => chat.source === source));

  async function chooseSource(source: ChatImportSource) {
    setPending(true);
    setFailure(undefined);
    try {
      const next = await api.invoke("chatImport.chooseSource", { source });
      if (!next) return;
      client.setQueryData(queryKey, next);
      setSelected(new Set());
      setResult([]);
    } catch (error) {
      setFailure(error);
    } finally {
      setPending(false);
    }
  }

  async function importSelection() {
    if (!selectedIds.length || !resolvedDestination) return;
    setPending(true);
    setFailure(undefined);
    try {
      const outcomes = await api.invoke("chatImport.import", {
        destination: resolvedDestination,
        ids: selectedIds,
      });
      setResult((previous) => {
        const merged = new Map(previous.map((entry) => [entry.id, entry]));
        for (const entry of outcomes) merged.set(entry.id, entry);
        return [...merged.values()];
      });
      setSelected(new Set(outcomes.filter(({ status }) => status === "failed").map(({ id }) => id)));
      for (const name of ["session.list", "session.search"])
        void client.invalidateQueries({ queryKey: [name] });
    } catch (error) {
      setFailure(error);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="surface import-chats" data-settings-section="import-chats">
      <header className="settings-page-header">
        <h2>{t("importChats.title")}</h2>
        <div className="workbench-actions settings-form-actions">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSelected(new Set());
              setResult([]);
              setFailure(undefined);
              void catalog.refetch();
            }}
          >
            {t("importChats.refresh")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy || !resolvedDestination || !selectedIds.length}
            onClick={() => void importSelection()}
          >
            {t("importChats.importSelection", { count: selectedIds.length })}
          </button>
        </div>
      </header>
      {catalog.data && (
        <div className="chat-import-sources">
          {catalog.data.sources.map(({ source, availability, limited }) => (
            <div className="chat-import-source" key={source}>
              <div>
                <strong>{labels[source]}</strong>
                {availability === "ready" && !limited && <small>{t("importChats.sourceReady")}</small>}
                {availability === "missing" && <small>{t("importChats.sourceMissing")}</small>}
                {availability === "unavailable" && <small>{t("importChats.sourceUnavailable")}</small>}
                {limited && <small>{t("importChats.sourceLimited")}</small>}
              </div>
              <button
                type="button"
                aria-label={`${chooseFolder} (${labels[source]})`}
                disabled={busy}
                onClick={() => void chooseSource(source)}
              >
                {chooseFolder}
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="chat-import-controls">
        <label>
          {t("importChats.source")}
          <select
            value={source}
            disabled={busy}
            onChange={(event) => {
              setSource(event.currentTarget.value as ChatImportSource | "all");
              pager.setPage(1);
            }}
          >
            <option value="all">{t("importChats.allSources")}</option>
            <option value="claude">{labels.claude}</option>
            <option value="codex">{labels.codex}</option>
          </select>
        </label>
        <label>
          {t("importChats.destination")}
          <select
            value={resolvedDestination}
            disabled={busy || !choices.length}
            onChange={(event) => {
              setDestination(event.currentTarget.value);
              setResult([]);
            }}
          >
            <option value="">{t("importChats.chooseWorkbench")}</option>
            {choices.map(({ key, name, folder }) => (
              <option key={key} value={key}>
                {name} · {folder}
              </option>
            ))}
          </select>
        </label>
      </div>
      {catalog.isFetching && <p role="status">{t("importChats.discovering")}</p>}
      {catalog.error && <ErrorMessage error={catalog.error} />}
      {Boolean(failure) && <ErrorMessage error={failure} />}
      {pending && !catalog.isFetching && <p role="status">{t("importChats.working")}</p>}
      {!catalog.isFetching && catalog.data && !rows.length && <p>{t("importChats.empty")}</p>}
      {catalog.data && !choices.length && <p>{t("importChats.noWorkbenches")}</p>}
      {result.length > 0 && (
        <p role="status">
          {t("importChats.summary", {
            imported: result.filter(({ status }) => status === "imported").length,
            duplicate: result.filter(({ status }) => status === "duplicate").length,
            failed: result.filter(({ status }) => status === "failed").length,
          })}
        </p>
      )}
      {!!rows.length && (
        <div className="chat-import-table">
          <table aria-label={t("importChats.title")}>
            <thead>
              <tr>
                <th scope="col">{t("importChats.conversation")}</th>
                <th scope="col">{t("importChats.project")}</th>
                <th scope="col">{t("importChats.modified")}</th>
                <th scope="col">{t("importChats.size")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((chat) => {
                const status = results.get(chat.id);
                const checked = selected.has(chat.id);
                const title = chat.title || t("importChats.untitled");
                const projectName = chat.project?.split(/[\\/]/u).filter(Boolean).at(-1) || chat.project;
                return (
                  <tr key={chat.id} data-selected={checked || undefined}>
                    <td>
                      <label>
                        <input
                          type="checkbox"
                          aria-label={title}
                          checked={checked}
                          disabled={
                            busy ||
                            status === "imported" ||
                            status === "duplicate" ||
                            (!checked && selectedIds.length >= chatImportBatchLimit)
                          }
                          onChange={(event) => {
                            const next = new Set(selected);
                            if (event.currentTarget.checked) next.add(chat.id);
                            else next.delete(chat.id);
                            setSelected(next);
                          }}
                        />
                        <span className="chat-import-conversation">
                          <span className="chat-import-title" title={title}>
                            {title}
                          </span>
                          <span className="chat-import-row-meta">
                            <small>{labels[chat.source]}</small>
                            {status === "imported" && <small>{t("importChats.imported")}</small>}
                            {status === "duplicate" && <small>{t("importChats.duplicate")}</small>}
                            {status === "failed" && <small>{failureLabel(chat.id)}</small>}
                          </span>
                        </span>
                      </label>
                    </td>
                    <td>
                      <span className="chat-import-project" title={chat.project || undefined}>
                        {projectName || "—"}
                      </span>
                    </td>
                    <td>{date.format(chat.modifiedAt)}</td>
                    <td>{formatBytes(chat.size, language)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager {...pager} />
    </section>
  );
}
