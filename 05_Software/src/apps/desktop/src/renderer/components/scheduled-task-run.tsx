import { type ActivitySessionTarget, type ScheduledTask, type TaskRun, veraErrorSchema } from "@vera/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorMessage } from "./error-message.js";

/** True when the session opened, false when it is gone, nothing when the user stayed on the page. */
export type OpenSession = (target: ActivitySessionTarget) => Promise<boolean | undefined>;

/** The general text of a reached turn limit speaks of a message in the chat. */
export function TaskError({ error }: { error: unknown }) {
  const { data } = veraErrorSchema.safeParse(error);
  return (
    <ErrorMessage
      error={data?.code === "TURN_LIMIT" ? { ...data, messageKey: "schedule.turnLimit" } : error}
    />
  );
}

/** The result of a run, which opens its session when there is one, and its error. */
export function TaskRunResult({
  run,
  workbench,
  openSession,
}: {
  run: TaskRun;
  workbench: ScheduledTask["workbench"];
  openSession: OpenSession;
}) {
  const { t } = useTranslation();
  const [gone, setGone] = useState(false);
  const result = {
    running: t("schedule.result.running"),
    completed: t("schedule.result.completed"),
    stopped: t("schedule.result.stopped"),
    limit: t("schedule.result.limit"),
    failed: t("schedule.result.failed"),
    interrupted: t("schedule.result.interrupted"),
    skipped: t("schedule.result.skipped"),
  }[run.result];
  const { sessionId } = run;
  return (
    <>
      {sessionId ? (
        <button
          type="button"
          className="task-run-result"
          data-run-result={run.result}
          aria-label={t("schedule.openSession", { result })}
          onClick={() => {
            setGone(false);
            void openSession({ folder: workbench.folder, workbenchId: workbench.id, sessionId }).then(
              (opened) => setGone(opened === false),
            );
          }}
        >
          {result}
        </button>
      ) : (
        <span className="task-run-result" data-run-result={run.result}>
          {result}
        </span>
      )}
      {gone && (
        <p role="status" data-run-gone>
          {t("schedule.sessionGone")}
        </p>
      )}
      {run.error && <TaskError error={run.error} />}
    </>
  );
}
