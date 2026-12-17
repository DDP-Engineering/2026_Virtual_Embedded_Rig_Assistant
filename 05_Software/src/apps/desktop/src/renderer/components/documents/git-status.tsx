import type { GitStatusEntry, GitStatusOwner, GitStatusUpdate } from "@vera/shared";
import type { TFunction } from "i18next";
import { RefreshCw } from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";

const sameView = (one: GitStatusOwner, two: GitStatusOwner) =>
  one.indexLease === two.indexLease && one.workbenchId === two.workbenchId && one.viewId === two.viewId;

/**
 * How long a Git view outlives a hidden Files tab. Opening a view scans the repository and installs a
 * recursive watch, so switching to another panel tab and back within this time reuses the open view
 * (its watch kept it current) instead of reading everything again.
 */
export const GIT_VIEW_KEEP_MS = 60_000;

interface GitConnection {
  owner: GitStatusOwner;
  update: GitStatusUpdate | undefined;
  busy: boolean;
  /** The mounted hook to re-render; none while the Files tab is hidden. */
  listener: (() => void) | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
  refresh: () => void;
  close: () => void;
}
let kept: GitConnection | undefined;

/** Closes the Git view kept for a hidden Files tab now (a workbench change, a test). */
export function closeKeptGitStatus(): void {
  kept?.close();
  kept = undefined;
}

function connectGitStatus(workbenchId: string, indexLease: number): GitConnection {
  const owner = { workbenchId, indexLease, viewId: crypto.randomUUID() };
  let closed = false;
  const connection: GitConnection = {
    owner,
    update: undefined,
    busy: true,
    listener: undefined,
    timer: undefined,
    refresh: () => {},
    close: () => {},
  };
  const publish = () => connection.listener?.();
  const accept = (value: GitStatusUpdate) => {
    if (closed) return;
    connection.update = value;
    connection.busy = false;
    publish();
  };
  const unavailable = () => accept({ ...owner, status: { state: "failed" }, watchLimited: false });
  const reload = () => {
    connection.update = undefined;
    connection.busy = true;
    publish();
    void api.invoke("git.status", { ...owner, action: "refresh" }).catch(unavailable);
  };
  const off = api.subscribe("workbench", workbenchId, (event) => {
    if (event.type === "git.status" && sameView(owner, event.update)) accept(event.update);
    if (event.type === "config.changed" && event.config.interface.git_status) reload();
  });
  const offApp = api.subscribe("app", (event) => {
    if (event.type !== "settings.changed" || event.masking === false) return;
    reload();
  });
  void api.invoke("git.status", { ...owner, action: "open" }).catch(unavailable);
  connection.refresh = () => {
    connection.busy = true;
    publish();
    void api.invoke("git.status", { ...owner, action: "refresh" }).catch(unavailable);
  };
  connection.close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(connection.timer);
    off();
    offApp();
    void api.invoke("git.status", { ...owner, action: "close" }).catch(() => {});
  };
  return connection;
}

/** Subscribes while the opted-in Files view is mounted, and for GIT_VIEW_KEEP_MS after it hides. */
export function useGitStatus(workbenchId: string, indexLease: number, enabled: boolean) {
  const [, rendered] = useReducer((count: number) => count + 1, 0);
  const [filtered, setFiltered] = useState(false);
  const active = useRef<GitConnection>(undefined);

  useEffect(() => {
    const reusable = kept && kept.owner.workbenchId === workbenchId && kept.owner.indexLease === indexLease;
    if (!enabled) {
      if (reusable) closeKeptGitStatus();
      return;
    }
    let connection: GitConnection;
    if (reusable && kept) {
      connection = kept;
      clearTimeout(connection.timer);
      connection.timer = undefined;
    } else {
      // The main process keeps one view: another workbench's kept view goes first.
      closeKeptGitStatus();
      connection = connectGitStatus(workbenchId, indexLease);
      kept = connection;
    }
    active.current = connection;
    connection.listener = rendered;
    rendered();
    return () => {
      active.current = undefined;
      connection.listener = undefined;
      connection.timer = setTimeout(() => {
        if (kept === connection) kept = undefined;
        connection.close();
      }, GIT_VIEW_KEEP_MS);
    };
  }, [workbenchId, indexLease, enabled]);

  const connection = enabled ? active.current : undefined;
  return {
    current: connection?.update,
    busy: connection?.busy ?? false,
    filtered,
    setFiltered,
    refresh: () => active.current?.refresh(),
  };
}

export function GitStatusControls({
  current,
  busy,
  filtered,
  setFiltered,
  refresh,
}: ReturnType<typeof useGitStatus>) {
  const { t } = useTranslation();
  const status = current?.status;
  const unavailable = {
    "no-repository": t("gitStatus.availability.no-repository"),
    "missing-git": t("gitStatus.availability.missing-git"),
    unsupported: t("gitStatus.availability.unsupported"),
    "too-large": t("gitStatus.availability.too-large"),
    "timed-out": t("gitStatus.availability.timed-out"),
    failed: t("gitStatus.availability.failed"),
    loading: t("gitStatus.availability.loading"),
  };
  return (
    <div className="git-status">
      <div className="git-toolbar">
        <button
          type="button"
          className="git-filter"
          aria-pressed={status?.state === "ready" && filtered}
          disabled={status?.state !== "ready"}
          onClick={() => setFiltered(!filtered)}
        >
          {t("gitStatus.changesOnly")}
        </button>
        <button
          type="button"
          aria-label={t("gitStatus.refresh")}
          title={t("gitStatus.refresh")}
          aria-busy={busy}
          onClick={refresh}
        >
          <RefreshCw aria-hidden="true" />
        </button>
      </div>
      <div className="git-info" role="status">
        {status?.state === "ready" ? (
          <>
            <bdi className="git-branch">
              {status.branch.kind === "detached"
                ? t("gitStatus.branch.detached", { name: status.branch.name })
                : status.branch.kind === "unborn"
                  ? t("gitStatus.branch.unborn", { name: status.branch.name })
                  : t("gitStatus.branch.named", { name: status.branch.name })}
            </bdi>
            <span>{t("gitStatus.changed", { count: status.changed })}</span>
            <span>{t("gitStatus.conflicts", { count: status.conflicts })}</span>
            {status.truncated && <span>{t("gitStatus.truncated")}</span>}
          </>
        ) : (
          <span>{unavailable[status?.state ?? "loading"]}</span>
        )}
        {current?.watchLimited && status?.state === "ready" && <span>{t("gitStatus.watchLimited")}</span>}
      </div>
    </div>
  );
}

function changeLabel(t: TFunction, code: NonNullable<GitStatusEntry["staged"]>) {
  switch (code) {
    case "M":
      return t("gitStatus.change.M");
    case "?":
      return t("gitStatus.change.?");
    case "A":
      return t("gitStatus.change.A");
    case "R":
      return t("gitStatus.change.R");
    case "D":
      return t("gitStatus.change.D");
  }
}

export function GitBadges({
  entry,
  count,
}: {
  entry: GitStatusEntry | undefined;
  count: number | undefined;
}) {
  const { t } = useTranslation();
  const comparisons = [
    ["staged", entry?.staged],
    ["unstaged", entry?.unstaged],
  ] as const;
  return (
    <>
      {count !== undefined && (
        <span
          className="tree-count git-badge"
          data-git-count={count}
          title={t("gitStatus.folder", { count })}
        >
          <span aria-hidden="true">±{count}</span>
          <span className="sr-only">{t("gitStatus.folder", { count })}</span>
        </span>
      )}
      {entry?.conflict && (
        <span className="git-badge" data-git-badge="conflict" title={t("gitStatus.conflict")}>
          <span aria-hidden="true">!</span>
          <span className="sr-only">{t("gitStatus.conflict")}</span>
        </span>
      )}
      {comparisons.map(([layer, code]) => {
        if (!code) return null;
        const status = changeLabel(t, code);
        const label =
          layer === "staged"
            ? t("gitStatus.comparison.staged", { status })
            : t("gitStatus.comparison.unstaged", { status });
        const short = layer === "staged" ? t("gitStatus.short.staged") : t("gitStatus.short.unstaged");
        return (
          <span key={layer} className="git-badge" data-git-badge={layer} title={label}>
            <span aria-hidden="true">
              {short} {code}
            </span>
            <span className="sr-only">{label}</span>
          </span>
        );
      })}
      {entry?.virtual && <span className="sr-only">{t("gitStatus.absent")}</span>}
    </>
  );
}
