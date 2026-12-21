import type { SessionActivity } from "@vera/shared";
import { CircleHelp, LoaderCircle, ShieldAlert, Square } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

type ActiveStatus = SessionActivity["sessions"][number]["status"] | "awaiting_question";

export function ActivityIcon({ status }: { status: ActiveStatus }) {
  if (status === "awaiting_question") return <CircleHelp aria-hidden="true" />;
  return status === "awaiting_approval" ? (
    <ShieldAlert aria-hidden="true" />
  ) : (
    <LoaderCircle aria-hidden="true" className="activity-spinner" />
  );
}

export function WorkbenchActivity({
  activity,
  disabled,
  open,
  stop,
}: {
  activity: SessionActivity;
  disabled: boolean;
  open: (sessionId: string, questionId?: string) => void;
  stop: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  const menu = useRef<HTMLDetailsElement>(null);
  const awaiting = activity.sessions.filter(
    (s) => !s.pendingQuestionId && s.status === "awaiting_approval",
  ).length;
  const questions = activity.sessions.filter((s) => s.pendingQuestionId).length;
  const running = activity.sessions.length - awaiting - questions;
  const label = questions
    ? t("sessionActivity.summaryWithQuestions", { name: activity.name, running, awaiting, questions })
    : t("sessionActivity.summary", { name: activity.name, running, awaiting });
  const marker = awaiting ? "awaiting_approval" : questions ? "awaiting_question" : "running";
  useLayoutEffect(() => {
    const element = menu.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      const name = element
        .closest(".workbench-group-heading")
        ?.querySelector<HTMLElement>(".workbench-group-name");
      setTimeout(() => {
        if (!document.activeElement || document.activeElement === document.body) name?.focus();
      });
    };
  }, []);
  const close = () => {
    if (menu.current) menu.current.open = false;
    menu.current?.querySelector("summary")?.focus();
  };
  const statusText = {
    running: t("chat.running"),
    awaiting_approval: t("chat.awaiting"),
    awaiting_question: t("question.waiting"),
  };
  return (
    <details ref={menu} className="workbench-activity" data-activity={marker}>
      <summary aria-label={label} title={label}>
        <ActivityIcon status={marker} />
        <span aria-hidden="true">{activity.sessions.length}</span>
        <span className="sr-only">{label}</span>
      </summary>
      <div>
        {activity.sessions.map((session) => {
          const title = session.title || t("chat.untitled");
          const status = session.pendingQuestionId ? "awaiting_question" : session.status;
          return (
            <div
              key={session.id}
              className="workbench-activity-session"
              data-activity-session={session.id}
              data-status={status}
            >
              <button
                type="button"
                data-action="open-active-session"
                disabled={disabled}
                onClick={() => {
                  if (menu.current) menu.current.open = false;
                  if (session.pendingQuestionId) open(session.id, session.pendingQuestionId);
                  else open(session.id);
                }}
              >
                <ActivityIcon status={status} />
                <span>{title}</span>
                <small>{statusText[status]}</small>
              </button>
              <button
                type="button"
                data-action="stop-active-session"
                aria-label={t("sessionActivity.stopNamed", { title })}
                title={t("sessionActivity.stopNamed", { title })}
                onClick={() => {
                  close();
                  stop(session.id);
                }}
              >
                <Square aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </details>
  );
}
