import { useQuery } from "@tanstack/react-query";
import {
  type ListedTask,
  nextTime,
  type RecentWorkbenchState,
  type ScheduledTaskInput,
  type SessionActivity,
  scheduledTaskLimits,
  type TaskRun,
  veraError,
} from "@vera/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { formatMoment, whenText } from "../lib/schedule-format.js";
import { useConfirmation } from "./confirmation-dialog.js";
import { ErrorMessage } from "./error-message.js";
import { ScheduledTaskEditor } from "./scheduled-task-editor.js";
import { type OpenSession, type SessionNeeds, TaskError, TaskRunResult } from "./scheduled-task-run.js";

/**
 * Stores a task. The list and the editor hold a task in Bypass only after the user confirmed it, so this
 * passes the confirmation on.
 */
async function saveTask(input: ScheduledTaskInput): Promise<void> {
  await api.invoke("schedule.save", {
    ...input,
    ...(input.mode === "bypass" && { acknowledged: true as const }),
  });
}

/** The run recorded last. A time that was skipped during a run is recorded after it and does not hide it. */
function lastRun(runs: readonly TaskRun[]): TaskRun | undefined {
  const last = runs.at(-1);
  const run = runs.findLast(({ result }) => result !== "skipped");
  if (!last || !run) return last;
  // A time that VERA did not miss is skipped only for an active run. The end of an interrupted run is the next
  // start of VERA, so it does not say whether a missed time came during the run.
  const during =
    last.reason === "time" ||
    !run.finishedAt ||
    (run.result !== "interrupted" && run.finishedAt > last.startedAt);
  return during ? run : last;
}

function TaskRow({
  task,
  needs,
  openSession,
  edit,
  remove,
}: {
  task: ListedTask;
  needs: SessionNeeds;
  openSession: OpenSession;
  edit: () => void;
  remove: () => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [error, setError] = useState<unknown>();
  const busy = useRef(false);
  const { handledUntil: _, runs, next, ...stored } = task;
  const last = lastRun(runs);
  const running = runs.some(({ result }) => result === "running");
  const hasPassed = () => !task.enabled && !nextTime(task.when, new Date());
  const passed = hasPassed();
  async function perform(action: () => Promise<unknown>) {
    if (busy.current) return;
    busy.current = true;
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(failure);
    } finally {
      busy.current = false;
    }
  }
  return (
    <li className="surface task-row" data-task={task.id}>
      <input
        type="checkbox"
        role="switch"
        data-task-enabled
        aria-label={task.name}
        aria-checked={task.enabled}
        checked={task.enabled}
        disabled={passed}
        title={passed ? t("schedule.timePassed") : undefined}
        onChange={() =>
          void perform(async () => {
            if (hasPassed()) throw { ...veraError("INVALID"), messageKey: "schedule.timePassed" };
            await saveTask({ ...stored, enabled: !task.enabled });
          })
        }
      />
      <div className="task-name">
        <strong>{task.name}</strong>
        <span className="muted" title={task.workbench.folder}>
          {task.workbench.name}
        </span>
      </div>
      <div className="task-times">
        <span data-task-when>{whenText(t, task.when, i18n.language)}</span>
        {next && (
          <span className="muted" data-task-next>
            {t("schedule.nextRun", { time: formatMoment(next, i18n.language) })}
          </span>
        )}
      </div>
      <div className="task-last-run">
        {last && (
          <>
            <TaskRunResult
              key={last.id}
              run={last}
              needs={needs}
              workbench={task.workbench}
              openSession={openSession}
            />
            <time className="muted" dateTime={last.startedAt}>
              {formatMoment(last.startedAt, i18n.language)}
            </time>
          </>
        )}
      </div>
      <div className="workbench-actions">
        <button
          type="button"
          data-action="run-task"
          aria-label={t("schedule.runNowNamed", { name: task.name })}
          aria-disabled={running}
          onClick={() => {
            if (!running) void perform(() => api.invoke("schedule.run", { id: task.id }));
          }}
        >
          {t("schedule.runNow")}
        </button>
        <button
          type="button"
          data-action="edit-task"
          aria-label={t("schedule.editNamed", { name: task.name })}
          onClick={edit}
        >
          {t("schedule.edit")}
        </button>
        <button
          type="button"
          data-action="delete-task"
          aria-label={t("schedule.deleteNamed", { name: task.name })}
          onClick={() => void perform(remove)}
        >
          {t("schedule.delete")}
        </button>
      </div>
      {error !== undefined && (
        <div className="task-error">
          <TaskError error={error} />
        </div>
      )}
    </li>
  );
}

/** The tasks that VERA runs by itself: the list, or the editor of one task in its place. */
export function ScheduledTasks({
  workbenches,
  activity,
  activeFolder,
  closingStops,
  openTraySetting,
  openSession,
  dirtyChanged,
}: {
  workbenches: readonly RecentWorkbenchState[];
  activity: readonly SessionActivity[] | undefined;
  activeFolder: string | undefined;
  /** Closing the window ends VERA, and the tasks with it. */
  closingStops: boolean;
  openTraySetting: () => void;
  openSession: OpenSession;
  dirtyChanged: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const { confirm, confirmation } = useConfirmation();
  const page = useRef<HTMLElement>(null);
  /** The ID of the task in the editor, or "new". */
  const [editing, setEditing] = useState<string>();
  /** The task whose Edit button takes the focus once the list is shown, or "new" for New task. */
  const [focusTarget, setFocusTarget] = useState<string>();
  const list = useQuery({
    queryKey: ["schedule.list"],
    queryFn: () => api.invoke("schedule.list", {}),
    staleTime: 0,
  });
  const { refetch } = list;
  useEffect(
    () =>
      api.subscribe("app", (event) => {
        if (event.type === "schedule.changed") void refetch();
      }),
    [refetch],
  );
  const tasks = list.data ?? [];
  const needs = new Map<string, "approval" | "question">();
  for (const { sessions } of activity ?? [])
    for (const { id, status, pendingQuestionId } of sessions)
      if (pendingQuestionId) needs.set(id, "question");
      else if (status === "awaiting_approval") needs.set(id, "approval");
  const edited = tasks.find(({ id }) => id === editing);
  const editorShown = editing === "new" || !!edited;
  useEffect(() => {
    if (focusTarget === undefined || editorShown) return;
    const target = page.current?.querySelector<HTMLButtonElement>(
      focusTarget === "new"
        ? '[data-action="new-task"]'
        : `[data-task="${focusTarget}"] [data-action="edit-task"]`,
    );
    (target && !target.disabled ? target : page.current)?.focus();
    setFocusTarget(undefined);
  }, [focusTarget, editorShown]);
  const close = useCallback(() => {
    setFocusTarget(editing);
    setEditing(undefined);
  }, [editing]);
  const remove = async ({ id, name }: ListedTask) => {
    const accepted = await confirm({
      title: t("schedule.deleteTitle", { name }),
      message: t("schedule.deleteMessage"),
      accept: t("schedule.delete"),
    });
    if (!accepted) return;
    await api.invoke("schedule.delete", { id });
    await refetch();
    setFocusTarget("new");
  };
  if (editorShown)
    return (
      <ScheduledTaskEditor
        key={editing}
        task={edited}
        workbenches={workbenches}
        activeFolder={activeFolder}
        save={saveTask}
        close={close}
        needs={needs}
        openSession={openSession}
        dirtyChanged={dirtyChanged}
      />
    );
  return (
    <section ref={page} className="schedule-page" tabIndex={-1} aria-label={t("schedule.title")}>
      <div className="workbench-actions">
        <button
          type="button"
          className="primary"
          data-action="new-task"
          disabled={!list.isSuccess || tasks.length >= scheduledTaskLimits.tasks}
          onClick={() => setEditing("new")}
        >
          {t("schedule.new")}
        </button>
      </div>
      {closingStops && tasks.some(({ enabled }) => enabled) && (
        <div className="schedule-notice" role="note" data-schedule-notice>
          <p>{t("schedule.closingStops")}</p>
          <button type="button" data-action="open-tray-setting" onClick={openTraySetting}>
            {t("schedule.openSetting")}
          </button>
        </div>
      )}
      {list.isPending && <p role="status">{t("home.loading")}</p>}
      {list.isError && <ErrorMessage error={list.error} />}
      {list.isSuccess && !tasks.length && <p className="muted">{t("schedule.empty")}</p>}
      {tasks.length > 0 && (
        <ul className="task-list">
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              needs={needs}
              openSession={openSession}
              edit={() => setEditing(task.id)}
              remove={() => remove(task)}
            />
          ))}
        </ul>
      )}
      {confirmation}
    </section>
  );
}
