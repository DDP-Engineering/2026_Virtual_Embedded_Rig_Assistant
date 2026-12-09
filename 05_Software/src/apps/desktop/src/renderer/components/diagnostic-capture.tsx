// REQ-FUNC-c3ab7fe5 REQ-REL-219254cd REQ-SEC-e7d03547
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type DiagnosticPreview, diagnosticCaptureMinutes } from "@vera/shared";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import {
  activeCapturesKey,
  captureStatusKey,
  useDiagnosticCaptures,
} from "../hooks/use-diagnostic-captures.js";
import { ErrorMessage } from "./error-message.js";

const time = (iso: string, language: string) =>
  new Date(iso).toLocaleString(language, { dateStyle: "short", timeStyle: "short" });

type ExcerptSelection = DiagnosticPreview | symbol | { error: unknown };
const isSelected = (entry: ExcerptSelection | undefined) =>
  entry !== undefined && (typeof entry === "symbol" || "text" in entry);

/**
 * Edit workbench > Advanced > Diagnostic capture: start a capture of this workbench for a chosen time, see
 * that it runs and until when, stop it, and export the latest stopped one as a local ZIP. Output excerpts
 * are added only for runs the user checks, each shown first exactly as the export carries it.
 */
export function DiagnosticCapture({ workbenchId, readOnly }: { workbenchId: string; readOnly: boolean }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  useDiagnosticCaptures();
  const durationId = useId();
  const [minutes, setMinutes] = useState<number>(60);
  const [choosing, setChoosing] = useState(false);
  const [selected, setSelected] = useState<Record<string, ExcerptSelection>>({});
  const [exported, setExported] = useState(false);
  const status = useQuery({
    queryKey: captureStatusKey(workbenchId),
    queryFn: () => api.invoke("diagnostics.capture.status", { workbenchId }),
  });
  const capture = status.data?.capture ?? null;
  const refresh = () => {
    void client.invalidateQueries({ queryKey: captureStatusKey(workbenchId) });
    void client.invalidateQueries({ queryKey: activeCapturesKey });
  };
  const start = useMutation({
    mutationFn: () => api.invoke("diagnostics.capture.start", { workbenchId, minutes }),
    onSuccess: () => {
      setChoosing(false);
      setSelected({});
      setExported(false);
      refresh();
    },
  });
  const stop = useMutation({
    mutationFn: () => api.invoke("diagnostics.capture.stop", { workbenchId }),
    onSuccess: refresh,
  });
  const stoppedId = capture && !capture.active ? capture.id : undefined;
  const runs = useQuery({
    queryKey: ["diagnostics.capture.runs", workbenchId, stoppedId],
    queryFn: () => api.invoke("diagnostics.capture.runs", { workbenchId, captureId: stoppedId ?? "" }),
    enabled: choosing && !!stoppedId,
  });
  const selectable = (runs.data?.runs ?? []).filter((run) => run.end !== "running");
  const exportBundle = useMutation({
    mutationFn: () =>
      api.invoke("diagnostics.capture.export", {
        workbenchId,
        captureId: stoppedId ?? "",
        excerpts: selectable.flatMap(({ id }) => {
          const entry = selected[id];
          return entry && typeof entry !== "symbol" && "text" in entry ? [id] : [];
        }),
      }),
    onSuccess: (result) => {
      if (!result.exported) return;
      setExported(true);
      setChoosing(false);
      setSelected({});
      refresh();
    },
  });
  const selectExcerpt = (runId: string) => {
    if (!stoppedId || isSelected(selected[runId])) return;
    const request = Symbol();
    setSelected((current) => ({ ...current, [runId]: request }));
    const finish = (entry: ExcerptSelection) =>
      setSelected((current) => (current[runId] === request ? { ...current, [runId]: entry } : current));
    void api
      .invoke("diagnostics.capture.preview", { workbenchId, captureId: stoppedId, runId })
      .then(finish, (error: unknown) => finish({ error }));
  };
  const reasons: Record<string, string> = {
    user: t("diagnostics.reason.user"),
    expired: t("diagnostics.reason.expired"),
    interrupted: t("diagnostics.reason.interrupted"),
    limit: t("diagnostics.reason.limit"),
    shutdown: t("diagnostics.reason.shutdown"),
  };
  const ends: Record<string, string> = {
    stopped: t("diagnostics.end.stopped"),
    timedOut: t("diagnostics.end.timedOut"),
    running: t("diagnostics.end.running"),
  };
  const pending = start.isPending || stop.isPending || exportBundle.isPending;
  return (
    <section
      className="diagnostic-capture"
      data-diagnostic-capture-panel
      aria-labelledby={`${durationId}-title`}
    >
      <div className="diagnostic-capture-row diagnostic-capture-toolbar">
        <h3 id={`${durationId}-title`}>{t("diagnostics.title")}</h3>
        {capture?.active ? (
          <>
            <button type="button" data-action="capture-stop" disabled={pending} onClick={() => stop.mutate()}>
              {t("diagnostics.stop")}
            </button>
            <p role="status" data-capture-state="active">
              {t("diagnostics.active", { time: time(capture.deadline, i18n.language) })}
            </p>
          </>
        ) : (
          <>
            <button
              type="button"
              className="primary"
              data-action="capture-start"
              disabled={pending || readOnly || status.isLoading}
              onClick={() => start.mutate()}
            >
              {t("diagnostics.start")}
            </button>
            <label className="diagnostic-capture-duration" htmlFor={durationId}>
              {t("diagnostics.duration")}
              <select
                id={durationId}
                data-capture-minutes
                value={minutes}
                disabled={pending || readOnly}
                onChange={(event) => setMinutes(Number(event.target.value))}
              >
                {diagnosticCaptureMinutes.map((value) => (
                  <option key={value} value={value}>
                    {t("diagnostics.minutes", { value })}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {capture && !capture.active && (
        <div className="diagnostic-capture-row">
          <button
            type="button"
            data-action="capture-export-choose"
            disabled={pending}
            aria-expanded={choosing}
            onClick={() => setChoosing(!choosing)}
          >
            {t("diagnostics.exportChoose")}
          </button>
          <p role="status" data-capture-state="stopped" data-capture-reason={capture.stopReason}>
            {t("diagnostics.last", {
              from: time(capture.startedAt, i18n.language),
              to: time(capture.stoppedAt ?? capture.startedAt, i18n.language),
              reason: reasons[capture.stopReason ?? "interrupted"],
            })}
            {capture.incomplete && <strong data-capture-incomplete> {t("diagnostics.incomplete")}</strong>}
            {exported && <span data-capture-exported> {t("diagnostics.exported")}</span>}
          </p>
        </div>
      )}
      {choosing && stoppedId && (
        <div className="diagnostic-capture-export" data-capture-export>
          <div className="diagnostic-capture-row">
            <button
              type="button"
              className="primary"
              data-action="capture-export"
              disabled={pending || selectable.some(({ id }) => typeof selected[id] === "symbol")}
              onClick={() => exportBundle.mutate()}
            >
              {t("diagnostics.export")}
            </button>
            <span>{t("diagnostics.excerpts")}</span>
            <button
              type="button"
              data-action="capture-select-all"
              disabled={pending || selectable.every(({ id }) => isSelected(selected[id]))}
              onClick={() => {
                for (const { id } of selectable) selectExcerpt(id);
              }}
            >
              {t("bookmarks.selectAll")}
            </button>
            <button
              type="button"
              data-action="capture-deselect-all"
              disabled={pending || Object.keys(selected).length === 0}
              onClick={() => setSelected({})}
            >
              {t("bookmarks.deselectAll")}
            </button>
          </div>
          {runs.isError && <ErrorMessage error={runs.error} />}
          {runs.data && runs.data.runs.length === 0 && <p>{t("diagnostics.noRuns")}</p>}
          <ul className="diagnostic-capture-runs">
            {runs.data?.runs.map((run) => {
              const shown = selected[run.id];
              return (
                <li key={run.id} data-capture-run={run.id}>
                  <label>
                    <input
                      type="checkbox"
                      data-action="capture-excerpt"
                      checked={isSelected(shown)}
                      disabled={pending || run.end === "running"}
                      onChange={(event) => {
                        if (event.target.checked) selectExcerpt(run.id);
                        else setSelected(({ [run.id]: _, ...rest }) => rest);
                      }}
                    />
                    <code>{run.label}</code>
                    <span>
                      {run.end === "exited"
                        ? t("diagnostics.exit", { code: run.exitCode ?? "?" })
                        : ends[run.end]}
                    </span>
                  </label>
                  {shown &&
                    typeof shown !== "symbol" &&
                    ("text" in shown ? (
                      <pre data-capture-preview>{shown.text}</pre>
                    ) : (
                      <ErrorMessage error={shown.error} />
                    ))}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {(
        [
          ["status", status],
          ["start", start],
          ["stop", stop],
          ["export", exportBundle],
        ] as const
      ).map(([name, operation]) =>
        operation.isError ? <ErrorMessage key={name} error={operation.error} /> : null,
      )}
    </section>
  );
}

/** The sidebar marker of a workbench whose capture runs. */
export function DiagnosticCaptureMarker({ deadline }: { deadline: string }) {
  const { t, i18n } = useTranslation();
  const label = t("diagnostics.active", { time: time(deadline, i18n.language) });
  return (
    <span
      className="diagnostic-capture-marker"
      role="img"
      aria-label={label}
      title={label}
      data-capture-marker
    >
      ●
    </span>
  );
}
