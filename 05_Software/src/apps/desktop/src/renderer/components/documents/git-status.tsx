import type { GitStatusEntry, GitStatusOwner, GitStatusUpdate } from "@vera/shared";
import type { TFunction } from "i18next";
import { RefreshCw } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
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
  /** Counts ready statuses and checks, so a local review knows when to read its changes again. */
  revision: number;
  /** The mounted hook to re-render; none while no view shows it. */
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
    revision: 0,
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
    if (value.status.state === "ready") connection.revision += 1;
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
    if (event.type === "git.status.checked" && !closed && sameView(owner, event.owner)) {
      connection.revision += 1;
      publish();
    }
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

/**
 * "on" shows the view; "idle" (hidden, or another source shows it) leaves a kept view to its timer;
 * "off" (Git status turned off) closes it now. Leaving "on" keeps the view for GIT_VIEW_KEEP_MS.
 */
type SourceState = "on" | "idle" | "off";

function useGitStatusSource(workbenchId: string, indexLease: number, state: SourceState) {
  const [, rendered] = useReducer((count: number) => count + 1, 0);
  const active = useRef<GitConnection>(undefined);

  useEffect(() => {
    const reusable = kept && kept.owner.workbenchId === workbenchId && kept.owner.indexLease === indexLease;
    if (state !== "on") {
      if (state === "off" && reusable) closeKeptGitStatus();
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
  }, [workbenchId, indexLease, state]);

  // Until the effect runs, a changed workbench or lease must not show the previous view's status.
  const connection =
    state === "on" &&
    active.current?.owner.workbenchId === workbenchId &&
    active.current.owner.indexLease === indexLease
      ? active.current
      : undefined;
  return {
    current: connection?.update,
    busy: connection?.busy ?? false,
    revision: connection?.revision ?? 0,
    refresh: () => active.current?.refresh(),
  };
}

const SharedGitStatus = createContext<{
  lease: number | undefined;
  workbenchId: string;
  git: ReturnType<typeof useGitStatusSource>;
  /** Shows the view until the returned release; `keep` is false when Git status was turned off. */
  watch: () => (keep: boolean) => void;
} | null>(null);

/** Files and the active local review share one status view for the foreground workbench. */
export function GitStatusProvider({
  children,
  workbenchId,
  indexLease,
}: {
  children?: ReactNode;
  workbenchId: string;
  indexLease: number | undefined;
}) {
  const [consumers, setConsumers] = useState(0);
  const [turnedOff, setTurnedOff] = useState(false);
  const watch = useCallback(() => {
    setTurnedOff(false);
    setConsumers((count) => count + 1);
    return (keep: boolean) => {
      if (!keep) setTurnedOff(true);
      setConsumers((count) => count - 1);
    };
  }, []);
  const state: SourceState =
    indexLease === undefined ? "off" : consumers > 0 ? "on" : turnedOff ? "off" : "idle";
  const git = useGitStatusSource(workbenchId, indexLease ?? 0, state);
  return (
    <SharedGitStatus.Provider value={{ lease: indexLease, workbenchId, git, watch }}>
      {children}
    </SharedGitStatus.Provider>
  );
}

/** Subscribes while an opted-in view is mounted, and for GIT_VIEW_KEEP_MS after it hides. */
export function useGitStatus(workbenchId: string, indexLease: number, enabled: boolean) {
  const context = useContext(SharedGitStatus);
  const shared = context?.lease === indexLease && context.workbenchId === workbenchId ? context : null;
  const watch = shared?.watch;
  // Read at release: still true when the view unmounts (keep it), false when Git status was turned off.
  const stillEnabled = useRef(enabled);
  stillEnabled.current = enabled;
  useEffect(() => {
    if (!enabled || !watch) return;
    const release = watch();
    return () => release(stillEnabled.current);
  }, [enabled, watch]);
  const standalone = useGitStatusSource(workbenchId, indexLease, shared ? "idle" : enabled ? "on" : "off");
  const [filtered, setFiltered] = useState(false);
  return { ...(shared?.git ?? standalone), filtered, setFiltered };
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
