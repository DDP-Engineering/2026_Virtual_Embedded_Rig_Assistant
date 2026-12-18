import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type MemoryDisplayNote,
  memoryNoteInputSchema,
  memoryQuerySchema,
  type Request,
  veraErrorSchema,
} from "@vera/shared";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { useAppAdvanced } from "../hooks/app-advanced.js";
import { useConfirmation } from "./confirmation-dialog.js";
import { ErrorMessage } from "./error-message.js";
import { Pager } from "./pager.js";

type Scope = Pick<Request<"workbench.memory.get">, "workbenchId" | "indexLease">;

export function MemoryNotes({
  workbenchId,
  indexLease,
  ...props
}: Scope & {
  readOnly: boolean;
  openSource: (id: string) => void;
}) {
  const [projection, setProjection] = useState(0);
  useEffect(() => {
    const invalidate = () => setProjection((value) => value + 1);
    const app = api.subscribe("app", (event) => {
      if (event.type === "settings.changed" && event.masking !== false) invalidate();
    });
    const bench = api.subscribe("workbench", workbenchId, (event) => {
      if (event.type === "config.changed" && event.displayMaskingChanged !== false) invalidate();
    });
    return () => {
      app();
      bench();
    };
  }, [workbenchId]);
  return (
    <MemoryNotesView
      key={`${workbenchId}/${indexLease}/${projection}`}
      workbenchId={workbenchId}
      indexLease={indexLease}
      {...props}
    />
  );
}

function MemoryNotesView({
  workbenchId,
  indexLease,
  readOnly,
  openSource,
}: Scope & {
  readOnly: boolean;
  openSource: (id: string) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const projection = useId();
  const searchId = useId();
  const searchError = `${searchId}-error`;
  const { confirm, confirmation } = useConfirmation();
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<unknown>();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const defaultSize = useAppAdvanced("pageSize");
  const [size, setSize] = useState(defaultSize);
  const [selected, setSelected] = useState<string>();
  const search = useRef<HTMLInputElement>(null);
  const parsed = text.trim() ? memoryQuerySchema.safeParse(text) : undefined;
  const list = useQuery({
    queryKey: ["memory.list", workbenchId, indexLease, projection, query, page, size],
    queryFn: async ({ signal }) => {
      const result = await api.invoke("workbench.memory.list", {
        workbenchId,
        indexLease,
        ...(query ? { query } : {}),
        page: { offset: (page - 1) * size, limit: size },
      });
      signal.throwIfAborted();
      return result;
    },
    retry: false,
    gcTime: 0,
  });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / size));
  useEffect(() => {
    if (list.data && page > pages) setPage(pages);
  }, [list.data, page, pages]);

  async function resetNotes(expectedCount: number) {
    setResetError(undefined);
    const accepted = await confirm({
      title: t("memory.reset"),
      message: t("memory.resetWarning", { count: expectedCount }),
      accept: t("memory.reset"),
    });
    if (!accepted) return;
    setResetting(true);
    try {
      await api.invoke("workbench.memory.reset", { workbenchId, indexLease, expectedCount });
      setSelected(undefined);
      setText("");
      setQuery("");
      setPage(1);
      search.current?.focus();
    } catch (error) {
      setResetError(error);
    } finally {
      await client.invalidateQueries({ queryKey: ["memory.list", workbenchId, indexLease] });
      setResetting(false);
    }
  }

  const totalNotes = list.data?.totalNotes ?? 0;

  return (
    <section className="memory-notes">
      <h4>{t("memory.notes")}</h4>
      {/* Search and Delete all share one row, Delete all at its end, to keep the list close to the search. */}
      <div className="memory-toolbar">
        <form
          className="memory-search workbench-setting-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (parsed?.success === false) return;
            setQuery(parsed?.data ?? "");
            setPage(1);
          }}
        >
          <label htmlFor={searchId}>{t("memory.search")}</label>
          <div className="memory-search-controls">
            <input
              id={searchId}
              ref={search}
              type="search"
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              aria-invalid={parsed?.success === false}
              aria-describedby={parsed?.success === false ? searchError : undefined}
            />
            <button type="submit" disabled={parsed?.success === false}>
              {t("memory.find")}
            </button>
          </div>
        </form>
        <button
          type="button"
          className="memory-reset"
          disabled={readOnly || resetting || list.isError || totalNotes === 0}
          onClick={() => void resetNotes(totalNotes)}
        >
          {t("memory.reset")}
        </button>
      </div>
      {resetError !== undefined && <ErrorMessage error={resetError} />}
      {parsed?.success === false && (
        <p id={searchError} role="status">
          {t("memory.invalidSearch")}
        </p>
      )}
      <div className="memory-note-layout">
        <div>
          {list.isPending && <p role="status">{t("memory.loading")}</p>}
          {list.isError && (
            <>
              <ErrorMessage error={list.error} />
              <button type="button" onClick={() => void list.refetch()}>
                {t("settings.retry")}
              </button>
            </>
          )}
          {list.data && (
            <>
              {list.data.total === 0 && <p>{query ? t("memory.noMatches") : t("memory.empty")}</p>}
              <ul className="memory-note-list">
                {list.data.items.map((note) => (
                  <li key={note.id}>
                    <button
                      type="button"
                      aria-pressed={selected === note.id}
                      onClick={() => setSelected(note.id)}
                    >
                      {note.title}
                    </button>
                  </li>
                ))}
              </ul>
              <Pager
                count={list.data.total}
                page={Math.min(page, pages)}
                pageSize={size}
                setPage={setPage}
                setPageSize={(next) => {
                  setSize(next);
                  setPage(1);
                }}
              />
            </>
          )}
        </div>
        {selected && (
          <MemoryNoteDetail
            key={selected}
            scope={{ workbenchId, indexLease }}
            id={selected}
            readOnly={readOnly}
            openSource={openSource}
            changed={() =>
              void client.invalidateQueries({ queryKey: ["memory.list", workbenchId, indexLease] })
            }
            deleted={() => {
              setSelected(undefined);
              search.current?.focus();
            }}
          />
        )}
      </div>
      {confirmation}
    </section>
  );
}

function MemoryNoteDetail({
  scope,
  id,
  readOnly,
  changed,
  deleted,
  openSource,
}: {
  scope: Scope;
  id: string;
  readOnly: boolean;
  changed: () => void;
  deleted: () => void;
  openSource: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const projection = useId();
  const key = ["memory.get", scope.workbenchId, scope.indexLease, projection, id] as const;
  const detail = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const result = await api.invoke("workbench.memory.get", { ...scope, noteId: id });
      signal.throwIfAborted();
      return result;
    },
    retry: false,
    gcTime: 0,
  });
  const { confirm, confirmation } = useConfirmation();
  const [draft, setDraft] = useState<{ revision: number; title: string; body: string; tags: string }>();
  const [error, setError] = useState<unknown>();
  const [sourceUnavailable, setSourceUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const acting = useRef(false);
  const live = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const editing = draft !== undefined;
  useEffect(() => {
    if (editing) titleInput.current?.focus();
  }, [editing]);
  function finishEditing() {
    setDraft(undefined);
    heading.current?.focus();
  }
  async function act(run: () => Promise<void>) {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await run();
    } catch (reason) {
      if (live.current) setError(reason);
    } finally {
      acting.current = false;
      if (live.current) setBusy(false);
    }
  }
  function edit(note: MemoryDisplayNote) {
    setDraft({ revision: note.revision, title: note.title, body: note.body, tags: note.tags.join("\n") });
    setError(undefined);
  }
  const parsed = draft
    ? memoryNoteInputSchema.safeParse({
        title: draft.title,
        body: draft.body,
        tags: draft.tags
          .split("\n")
          .map((tag) => tag.trim())
          .filter(Boolean),
      })
    : undefined;
  const failure = veraErrorSchema.safeParse(error);
  const conflict = failure.success && failure.data.code === "CONFLICT";
  const note = detail.data;
  if (!note) {
    return detail.isError ? (
      <div>
        <ErrorMessage error={detail.error} />
        <button type="button" onClick={() => void detail.refetch()}>
          {t("settings.retry")}
        </button>
      </div>
    ) : (
      <p role="status">{t("memory.loading")}</p>
    );
  }

  return (
    <article className="memory-note-detail">
      <h4 ref={heading} tabIndex={-1}>
        {note.title}
      </h4>
      <time dateTime={note.updatedAt}>
        {new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(
          new Date(note.updatedAt),
        )}
      </time>
      {draft ? (
        <form
          className="memory-note-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!parsed?.success || readOnly || note.redacted || conflict) return;
            void act(async () => {
              const next = await api.invoke("workbench.memory.update", {
                ...scope,
                noteId: id,
                revision: draft.revision,
                draft: parsed.data,
              });
              changed();
              if (!live.current) return;
              client.setQueryData(key, next);
              finishEditing();
            });
          }}
        >
          <fieldset disabled={busy || readOnly || note.redacted}>
            <label>
              {t("memory.noteTitle")}
              <input
                ref={titleInput}
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })}
              />
            </label>
            <label>
              {t("memory.body")}
              <textarea
                rows={7}
                value={draft.body}
                onChange={(event) => setDraft({ ...draft, body: event.currentTarget.value })}
              />
            </label>
            <label>
              {t("memory.tagsLines")}
              <textarea
                rows={3}
                value={draft.tags}
                onChange={(event) => setDraft({ ...draft, tags: event.currentTarget.value })}
              />
            </label>
          </fieldset>
          {parsed?.success === false && <p role="alert">{t("memory.invalid")}</p>}
          <div className="memory-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                finishEditing();
                setError(undefined);
              }}
            >
              {t("workbench.cancel")}
            </button>
            <button
              type="submit"
              className="primary"
              disabled={busy || readOnly || note.redacted || conflict || !parsed?.success}
            >
              {t("workbench.save")}
            </button>
            {conflict && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const updated = await detail.refetch({ throwOnError: true });
                    if (live.current && updated.data) edit(updated.data);
                  })
                }
              >
                {t("memory.reload")}
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <p className="memory-body">{note.body}</p>
          {note.tags.length > 0 && <p>{t("memory.tags", { tags: note.tags.join(", ") })}</p>}
          <div className="memory-actions">
            {note.source && !sourceUnavailable && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const source = await api.invoke("workbench.memory.source", { ...scope, noteId: id });
                    if (!live.current) return;
                    if (source) openSource(source.sessionId);
                    else setSourceUnavailable(true);
                  })
                }
              >
                {t("memory.openSource")}
              </button>
            )}
            <button type="button" disabled={busy || readOnly || note.redacted} onClick={() => edit(note)}>
              {t("memory.edit")}
            </button>
            <button
              type="button"
              disabled={busy || readOnly}
              onClick={() =>
                void act(async () => {
                  if (
                    !(await confirm({ title: t("memory.deleteTitle"), accept: t("memory.delete") })) ||
                    !live.current
                  )
                    return;
                  await api.invoke("workbench.memory.delete", {
                    ...scope,
                    noteId: id,
                    revision: note.revision,
                  });
                  changed();
                  if (live.current) deleted();
                })
              }
            >
              {t("memory.delete")}
            </button>
            {conflict && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await detail.refetch({ throwOnError: true });
                  })
                }
              >
                {t("memory.reload")}
              </button>
            )}
          </div>
        </>
      )}
      {(note.sourceUnavailable || sourceUnavailable) && <p role="status">{t("memory.sourceUnavailable")}</p>}
      {note.redacted && <p role="status">{t("memory.redacted")}</p>}
      {error !== undefined &&
        (conflict ? <p role="alert">{t("memory.conflict")}</p> : <ErrorMessage error={error} />)}
      {confirmation}
    </article>
  );
}
