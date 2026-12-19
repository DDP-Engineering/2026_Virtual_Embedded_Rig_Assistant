// REQ-UX-a60c458a REQ-UX-8ef037df REQ-REL-78538fb0 REQ-FUNC-a5da3f15
import {
  type GitComparison,
  type GitStatusEntry,
  type Request,
  type Response,
  veraError,
} from "@vera/shared";
import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { ErrorMessage } from "../error-message.js";
import { Pager, usePaged } from "../pager.js";
import { gitComparisonLabel } from "./git-branch-patch-view.js";
import { GitCompareForm, type GitSelection } from "./git-compare-form.js";
import { useGitStatus } from "./git-status.js";
import { documentKey, useDocumentTabs, useDocumentViewer, type ViewerTarget } from "./viewer-context.js";

type Scope = Request<"git.branchTips">;
type ComparisonResult = Response<"git.branchChanges">;
type Review = { selection: GitSelection; result: ComparisonResult };
type ReviewMode = "local" | "comparison";
type BranchFile = Extract<ComparisonResult, { state: "ready" }>["files"][number];

function comparisonName(review: Review) {
  const { result, selection } = review;
  if (result.state !== "ready" && result.state !== "empty") return "";
  return gitComparisonLabel(result, selection.kind === "commits");
}

function comparisonTarget(review: Review, file: BranchFile, indexLease: number): ViewerTarget | undefined {
  if (review.result.state !== "ready") return undefined;
  return {
    gitBranchPatch: {
      indexLease,
      reviewId: review.result.reviewId,
      row: file.row,
      label: file.label,
      fileId: file.fileId,
      ...(review.selection.kind === "commits" ? { comparison: "commits" } : {}),
    },
  };
}

function LocalGroup({
  comparison,
  entries,
  indexLease,
}: {
  comparison: GitComparison;
  entries: GitStatusEntry[];
  indexLease: number;
}) {
  const { t } = useTranslation();
  const open = useDocumentViewer();
  const tabs = useDocumentTabs();
  const active = tabs?.tabs.find((tab) => tab.key === tabs.active);
  // A new, untracked file is an unstaged change: it opens as a comparison where every line is added.
  const items = entries.filter((entry) => entry.conflict || entry[comparison] !== null);
  const { rows, pager } = usePaged(items);
  return (
    <section className="git-review-group" data-git-local={comparison}>
      <h3>
        {comparison === "staged"
          ? t("gitReview.staged", { count: items.length })
          : t("gitReview.unstaged", { count: items.length })}
      </h3>
      {rows.length > 0 && (
        <ul className="git-review-files">
          {rows.map((entry) => {
            const target = { gitDiff: { path: entry.path, indexLease, comparison } };
            return (
              <li key={entry.path}>
                <button
                  type="button"
                  disabled={!open}
                  aria-pressed={!!active && documentKey(active.target) === documentKey(target)}
                  onClick={() => open?.(target, undefined, "preview")}
                >
                  <bdi>{entry.displayPath ?? entry.path}</bdi>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Pager {...pager} />
    </section>
  );
}

function ComparisonFiles({ review, indexLease }: { review: Review; indexLease: number }) {
  const { t } = useTranslation();
  const open = useDocumentViewer();
  const tabs = useDocumentTabs();
  const active = tabs?.tabs.find((tab) => tab.key === tabs.active);
  const { result } = review;
  const { rows, pager } = usePaged(result.state === "ready" ? result.files : []);
  if (result.state !== "ready") {
    return (
      <p role="status">
        {result.state === "empty"
          ? t("gitReview.noChanges")
          : result.state === "truncated"
            ? t("gitReview.truncated")
            : t("gitReview.unavailable")}
      </p>
    );
  }
  return (
    <>
      <ul className="git-review-files">
        {rows.map((file) => {
          const target = comparisonTarget(review, file, indexLease);
          if (!target) return null;
          return (
            <li key={file.fileId}>
              <button
                type="button"
                disabled={!open}
                aria-pressed={!!active && documentKey(active.target) === documentKey(target)}
                onClick={() => open?.(target, undefined, "preview")}
              >
                <bdi>{file.label}</bdi>
              </button>
            </li>
          );
        })}
      </ul>
      <Pager {...pager} />
    </>
  );
}

function ReviewPanel({ workbenchId, indexLease }: Scope) {
  const { t } = useTranslation();
  const { current, busy, revision, refresh } = useGitStatus(workbenchId, indexLease, true);
  const tabs = useDocumentTabs();
  const latestTabs = useRef(tabs);
  latestTabs.current = tabs;
  const seenRevision = useRef(revision);
  const request = useRef(0);
  const localButton = useRef<HTMLButtonElement>(null);
  const compareButton = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<ReviewMode>("local");
  const [editing, setEditing] = useState(true);
  const [pending, setPending] = useState(false);
  const [selection, setSelection] = useState<GitSelection>();
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState<unknown>();
  const status = current?.status;
  const scope = { workbenchId, indexLease };
  const active = tabs?.tabs.find((tab) => tab.key === tabs.active);
  const local = mode === "local";
  const canRefreshComparison = !editing && review?.selection.kind === "branches";
  const refreshLabel = local ? t("gitStatus.refresh") : t("gitReview.refreshComparison");
  const range = review && comparisonName(review);

  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );
  useEffect(() => {
    if (seenRevision.current === revision) return;
    seenRevision.current = revision;
    const viewer = latestTabs.current;
    const active = viewer?.tabs.find((tab) => tab.key === viewer.active);
    if (active?.preview && "gitDiff" in active.target) viewer?.refreshGitPatch(active.key);
  }, [revision]);

  const switchMode = (next: ReviewMode) => {
    if (next === mode) return;
    if (
      active?.preview &&
      (next === "local" ? "gitBranchPatch" in active.target : "gitDiff" in active.target)
    ) {
      tabs?.close(active.key);
    }
    setMode(next);
  };

  const compare = async (choice: GitSelection, previous?: Review) => {
    const generation = ++request.current;
    setPending(true);
    setError(undefined);
    try {
      let applied = choice;
      if (previous && choice.kind === "branches") {
        const branches = await api.invoke("git.branchTips", scope);
        if (generation !== request.current) return;
        const branch =
          branches.state === "ready" && branches.branches.find((item) => item.refId === choice.refId);
        if (!branch) {
          setError(veraError("NOT_FOUND"));
          return;
        }
        applied = { ...choice, branchId: branch.branchId };
      }
      const result =
        applied.kind === "branches"
          ? await api.invoke("git.branchChanges", { ...scope, branchId: applied.branchId })
          : await api.invoke("git.commitChanges", {
              ...scope,
              baseId: applied.baseId,
              targetId: applied.targetId,
            });
      if (generation !== request.current) return;
      const next = { selection: applied, result };
      const viewer = latestTabs.current;
      const active = viewer?.tabs.find((tab) => tab.key === viewer.active);
      if (
        previous?.result.state === "ready" &&
        active?.preview &&
        "gitBranchPatch" in active.target &&
        active.target.gitBranchPatch.reviewId === previous.result.reviewId
      ) {
        const fileId = active.target.gitBranchPatch.fileId;
        const file = result.state === "ready" ? result.files.find((row) => row.fileId === fileId) : undefined;
        const target = file && comparisonTarget(next, file, indexLease);
        if (target) viewer?.refreshGitPatch(active.key, target);
        else if (result.state === "ready" || result.state === "empty") viewer?.close(active.key);
      }
      setReview(next);
    } catch (failure) {
      if (generation === request.current) setError(failure);
    } finally {
      if (generation === request.current) setPending(false);
    }
  };

  return (
    <section className="git-review-panel" aria-label={t("gitReview.workbench")}>
      <header className="git-review-actions">
        <h2>{t("gitReview.workbench")}</h2>
        {(local || canRefreshComparison) && (
          <button
            type="button"
            aria-label={refreshLabel}
            title={refreshLabel}
            aria-busy={local ? busy : pending}
            disabled={!local && pending}
            onClick={() => {
              if (!local) {
                if (canRefreshComparison) void compare(review.selection, review);
                return;
              }
              refresh();
              if (active && !active.preview && !active.refreshing && "gitDiff" in active.target)
                tabs?.refreshGitPatch(active.key, undefined, true);
            }}
          >
            <RefreshCw aria-hidden="true" size={16} />
          </button>
        )}
      </header>
      <fieldset className="git-review-modes" aria-label={t("gitReview.workbench")}>
        <button ref={localButton} type="button" aria-pressed={local} onClick={() => switchMode("local")}>
          {t("gitReview.local")}
        </button>
        <button
          ref={compareButton}
          type="button"
          aria-pressed={!local}
          onClick={() => switchMode("comparison")}
        >
          {t("gitReview.compareOpen")}
        </button>
      </fieldset>
      {!local && editing && (
        <GitCompareForm
          scope={scope}
          previous={selection}
          close={() => {
            if (review || error !== undefined) {
              setEditing(false);
              compareButton.current?.focus();
            } else {
              switchMode("local");
              localButton.current?.focus();
            }
          }}
          compare={(choice) => {
            if (active?.preview && "gitBranchPatch" in active.target) tabs?.close(active.key);
            setReview(undefined);
            setSelection(choice);
            setEditing(false);
            compareButton.current?.focus();
            void compare(choice);
          }}
        />
      )}
      {!local && !editing && (
        <section className="git-review-group" data-git-comparison>
          <header className="git-review-result">
            <h3>
              {selection?.kind === "commits" ? t("gitReview.commitResult") : t("gitReview.branchResult")}
            </h3>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setEditing(true);
                compareButton.current?.focus();
              }}
            >
              {t("gitReview.editComparison")}
            </button>
          </header>
          {pending && <p role="status">{t("gitReview.comparing")}</p>}
          {error !== undefined && <ErrorMessage error={error} />}
          {review && (
            <>
              {range && (
                <p className="git-review-range">
                  <bdi>{range}</bdi>
                </p>
              )}
              <ComparisonFiles review={review} indexLease={indexLease} />
            </>
          )}
        </section>
      )}
      {local &&
        (status?.state === "ready" ? (
          <>
            <LocalGroup comparison="unstaged" entries={status.entries} indexLease={indexLease} />
            <LocalGroup comparison="staged" entries={status.entries} indexLease={indexLease} />
            {current?.watchLimited && (
              <p className="muted" role="status">
                {t("gitStatus.watchLimited")}
              </p>
            )}
          </>
        ) : (
          <p role="status">{status ? t("gitReview.unavailable") : t("home.loading")}</p>
        ))}
    </section>
  );
}

/** Clear Display-projected selections and pending results after changes to Display policy. */
export function GitReview({ workbenchId, indexLease }: Scope) {
  const [displayRevision, setDisplayRevision] = useState(0);
  useEffect(() => {
    const invalidate = () => setDisplayRevision((value) => value + 1);
    const offApp = api.subscribe("app", (event) => {
      if (event.type === "settings.changed" && event.masking !== false) invalidate();
    });
    const offWorkbench = api.subscribe("workbench", workbenchId, (event) => {
      if (event.type === "config.changed" && event.displayMaskingChanged !== false) invalidate();
    });
    return () => {
      offApp();
      offWorkbench();
    };
  }, [workbenchId]);
  return <ReviewPanel key={displayRevision} workbenchId={workbenchId} indexLease={indexLease} />;
}
