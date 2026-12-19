// REQ-UX-18f96271 REQ-UX-ec37f55b REQ-UX-c2a9fe24 REQ-UX-4bb04608
import type { ActivitySessionTarget, RecentWorkbenchState, SessionActivity } from "@vera/shared";
import { Activity, ChevronDown, ChevronRight } from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDiagnosticCaptures } from "../hooks/use-diagnostic-captures.js";
import { useTurnCapacity } from "../hooks/use-turn-capacity.js";
import { reorderOffset } from "../lib/shortcuts.js";
import { DiagnosticCaptureMarker } from "./diagnostic-capture.js";
import { WorkbenchActivity } from "./workbench-activity.js";

export function WorkbenchNavigation({
  entries,
  activeId,
  activeFolder,
  indexingStatus,
  disabled,
  settingsLoading,
  open,
  pin,
  move,
  edit,
  reveal,
  remove,
  close,
  openSession,
  activity,
  stopSession,
  children,
}: {
  entries: RecentWorkbenchState[];
  activeId: string | undefined;
  activeFolder?: string | undefined;
  indexingStatus?: ReactNode;
  disabled: boolean;
  settingsLoading: boolean;
  open: (folder: string) => Promise<boolean>;
  pin: (folder: string, value: boolean) => void;
  /** Moves a workbench one place within its pinned group; false when nothing moved. */
  move?: (folder: string, offset: -1 | 1) => Promise<boolean>;
  edit: (folder: string) => void;
  reveal: (folder: string) => void;
  remove: (folder: string) => void;
  close?: () => void;
  /** Shows a running or awaiting session in its workbench, bringing a background one forward. */
  openSession?: (target: ActivitySessionTarget, questionId?: string) => Promise<boolean>;
  activity?: SessionActivity[] | undefined;
  /** Stops one session's turn wherever it runs; the shown workbench stays. */
  stopSession?: (sessionId: string) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigation = useRef<HTMLElement>(null);
  const { capacity } = useTurnCapacity();
  const captures = useDiagnosticCaptures();
  const menuSelector = ".workbench-menu,.session-options,.workbench-activity";
  const closeMenus = useCallback((except: Element | null = null, restoreFocus = false) => {
    for (const menu of navigation.current?.querySelectorAll<HTMLDetailsElement>(
      ".workbench-menu[open],.session-options[open],.workbench-activity[open]",
    ) ?? []) {
      if (menu === except) continue;
      menu.open = false;
      if (restoreFocus) menu.querySelector("summary")?.focus();
    }
  }, []);
  useEffect(() => {
    const outside = (event: Event) => {
      const menu = event.target instanceof Element ? event.target.closest(menuSelector) : null;
      closeMenus(menu && navigation.current?.contains(menu) ? menu : null);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        !navigation.current?.querySelector(
          ".workbench-menu[open],.session-options[open],.workbench-activity[open]",
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      closeMenus(null, true);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [closeMenus]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem("vera.workbench.expanded") ?? "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "boolean"))
        : {};
    } catch {
      return {};
    }
  });
  const sorted = [...entries].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  /**
   * The open workbench behind an entry: the same folder, else the same ID unless another entry has that
   * folder (copied folders share an ID).
   */
  const activityOf = (entry: RecentWorkbenchState): SessionActivity | undefined =>
    activity?.find((row) => row.folder === entry.folder) ??
    activity?.find(
      (row) => row.workbenchId === entry.id && !entries.some((other) => other.folder === row.folder),
    );
  const reached = !!capacity && capacity.active >= capacity.limit;
  const counts = capacity && { active: capacity.active, limit: capacity.limit };
  const capacityLabel =
    counts &&
    (reached ? t("sessionActivity.capacityReached", counts) : t("sessionActivity.capacity", counts));
  /** True when the entry is already first (offset -1) or last (offset 1) of its pinned group. */
  const atEdge = (entry: RecentWorkbenchState, offset: -1 | 1) => {
    const group = sorted.filter((other) => !!other.pinned === !!entry.pinned);
    return (offset < 0 ? group[0] : group[group.length - 1]) === entry;
  };
  // React may move the focused row's node while reordering, so focus is put back by id once the
  // list is current and enabled again.
  const refocus = useRef<{ id: string; selector: string } | null>(null);
  useEffect(() => {
    void entries; // runs again once the reordered list arrives
    const target = refocus.current;
    if (!target || disabled) return;
    refocus.current = null;
    navigation.current
      ?.querySelector<HTMLElement>(
        `[data-workbench-entry="${target.id}"] > .workbench-group-heading ${target.selector}`,
      )
      ?.focus();
  }, [entries, disabled]);
  const shift = (entry: RecentWorkbenchState, offset: -1 | 1, selector: string) => {
    if (!move || disabled || settingsLoading || atEdge(entry, offset)) return;
    // Kept after a failed move too: the row then gets its focus back once it is enabled again.
    refocus.current = { id: entry.id, selector };
    void move(entry.folder, offset);
  };
  const rowKeys = (entry: RecentWorkbenchState, selector: string) => (event: ReactKeyboardEvent) => {
    const offset = reorderOffset(event);
    if (!offset) return;
    event.preventDefault();
    shift(entry, offset, selector);
  };
  function expand(folder: string, value: boolean) {
    setExpanded((old) => {
      const next = { ...old, [folder]: value };
      try {
        localStorage.setItem("vera.workbench.expanded", JSON.stringify(next));
      } catch {}
      return next;
    });
  }
  return (
    <section
      ref={navigation}
      className="workbench-navigation"
      aria-label={t("welcome.workbenches")}
      onClickCapture={(event) =>
        closeMenus(event.target instanceof Element ? event.target.closest(menuSelector) : null)
      }
    >
      <strong>{t("welcome.workbenches")}</strong>
      {capacity && capacity.active > 0 && (
        <span
          className="turn-capacity"
          data-turn-capacity
          data-limit-reached={String(reached)}
          title={capacityLabel}
        >
          <Activity aria-hidden="true" />
          <span aria-hidden="true">
            {capacity.active}/{capacity.limit}
          </span>
          <span className="sr-only">{capacityLabel}</span>
        </span>
      )}
      {!entries.length && <p>{t("projects.empty")}</p>}
      {sorted.map((entry) => {
        const active = entry.id === activeId && (!activeFolder || entry.folder === activeFolder);
        const shown = active && (expanded[entry.folder] ?? true);
        const busy = entry.missing ? undefined : activityOf(entry);
        return (
          <div
            key={entry.folder}
            className="workbench-group"
            data-workbench-entry={entry.id}
            data-pinned={!!entry.pinned}
            data-missing={!!entry.missing}
          >
            <div className="workbench-group-heading">
              <button
                type="button"
                className="workbench-sessions-toggle"
                title={`${shown ? t("projects.collapse") : t("projects.expand")}: ${entry.name}`}
                disabled={disabled || entry.missing}
                aria-expanded={shown}
                aria-controls={`sessions-${entry.id}`}
                aria-label={`${shown ? t("projects.collapse") : t("projects.expand")}: ${entry.name}`}
                onKeyDown={rowKeys(entry, ".workbench-sessions-toggle")}
                onClick={() => {
                  if (!shown && !active)
                    void open(entry.folder).then((ok) => {
                      if (ok) expand(entry.folder, true);
                    });
                  else expand(entry.folder, !shown);
                }}
              >
                {shown ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="workbench-group-name"
                title={entry.name}
                disabled={disabled || entry.missing}
                aria-current={active ? "page" : undefined}
                onKeyDown={rowKeys(entry, ".workbench-group-name")}
                onClick={() => {
                  void open(entry.folder).then((ok) => {
                    if (ok) expand(entry.folder, true);
                  });
                }}
              >
                {entry.pinned && (
                  <span role="img" aria-label={t("projects.pin")}>
                    📌{" "}
                  </span>
                )}
                {entry.name}
              </button>
              {active && indexingStatus}
              {(() => {
                const capture = captures.find((item) => item.folder === entry.folder);
                return capture ? <DiagnosticCaptureMarker deadline={capture.deadline} /> : null;
              })()}
              {busy && busy.sessions.length > 0 && (
                <WorkbenchActivity
                  activity={busy}
                  disabled={disabled}
                  open={(sessionId, questionId) =>
                    void openSession?.(
                      { folder: busy.folder, workbenchId: busy.workbenchId, sessionId },
                      questionId,
                    ).then((ok) => {
                      if (ok) expand(entry.folder, true);
                    })
                  }
                  stop={(sessionId) => stopSession?.(sessionId)}
                />
              )}
              <details
                className="workbench-menu"
                onClickCapture={(event) => {
                  if ((event.target as HTMLElement).closest("button")) event.currentTarget.open = false;
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector("summary")?.focus();
                  }
                  // The menu trigger and its items move the row as well, even for a missing
                  // workbench whose other row buttons are disabled.
                  rowKeys(entry, "summary")(event);
                }}
              >
                {/* A summary has no button role in every accessibility tree, so its name is also its
                    (visually hidden) text, not only aria-label (F9). */}
                <summary
                  aria-label={`${t("projects.menu")}: ${entry.name}`}
                  title={`${t("projects.menu")}: ${entry.name}`}
                >
                  <span aria-hidden="true">⋯</span>
                  <span className="sr-only">{`${t("projects.menu")}: ${entry.name}`}</span>
                </summary>
                <div>
                  <button
                    type="button"
                    disabled={disabled || settingsLoading}
                    onClick={() => pin(entry.folder, !entry.pinned)}
                  >
                    {entry.pinned ? t("projects.unpin") : t("projects.pin")}
                  </button>
                  {move && (
                    <>
                      <button
                        type="button"
                        data-action="move-workbench-up"
                        disabled={disabled || settingsLoading || atEdge(entry, -1)}
                        onClick={() => shift(entry, -1, "summary")}
                      >
                        {t("projects.moveUp")}
                      </button>
                      <button
                        type="button"
                        data-action="move-workbench-down"
                        disabled={disabled || settingsLoading || atEdge(entry, 1)}
                        onClick={() => shift(entry, 1, "summary")}
                      >
                        {t("projects.moveDown")}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={disabled || entry.missing}
                    onClick={() => edit(entry.folder)}
                  >
                    {t("projects.edit")}
                  </button>
                  <button
                    type="button"
                    disabled={disabled || entry.missing}
                    onClick={() => reveal(entry.folder)}
                  >
                    {t("projects.explorer")}
                  </button>
                  {active && close && (
                    <button type="button" data-action="close-workbench" disabled={disabled} onClick={close}>
                      {t("workbench.close")}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={disabled || settingsLoading}
                    onClick={() => remove(entry.folder)}
                  >
                    {t("projects.remove")}
                  </button>
                </div>
              </details>
            </div>
            {entry.missing && <small>{t("workbench.missing")}</small>}
            <div id={`sessions-${entry.id}`} hidden={!shown}>
              {active && children}
            </div>
          </div>
        );
      })}
    </section>
  );
}
