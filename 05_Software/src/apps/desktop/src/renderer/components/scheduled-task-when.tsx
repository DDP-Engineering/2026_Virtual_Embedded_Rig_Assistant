import { scheduledTaskLimits, type TaskWhen } from "@vera/shared";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { dayName, weekDays } from "../lib/schedule-format.js";

type Unit = "minutes" | "hours";
/** The fields of every kind of time, so that switching between the kinds loses nothing. */
export type WhenDraft = {
  kind: TaskWhen["kind"];
  date: string;
  time: string;
  every: string;
  unit: Unit;
  days: number[];
};

export function newWhenDraft(): WhenDraft {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return {
    kind: "days",
    // The Swedish form of a date is the ISO form, here of the local day.
    date: tomorrow.toLocaleDateString("sv"),
    time: "09:00",
    every: "1",
    unit: "hours",
    days: [1, 2, 3, 4, 5],
  };
}

export function storedWhenDraft(when: TaskWhen): Partial<WhenDraft> {
  if (when.kind !== "interval") return when;
  const { kind, minutes } = when;
  return minutes % 60 === 0
    ? { kind, every: String(minutes / 60), unit: "hours" }
    : { kind, every: String(minutes), unit: "minutes" };
}

/** The time that the draft gives when it is saved at `now`. */
export function draftWhen(
  { kind, date, time, every, unit, days }: WhenDraft,
  stored: TaskWhen | undefined,
  now: Date,
): TaskWhen {
  if (kind === "once") return { kind, date, time };
  if (kind === "days") return { kind, time, days };
  const minutes = Number(every) * (unit === "hours" ? 60 : 1);
  // An interval that stays the same keeps its rhythm.
  if (stored?.kind === "interval" && stored.minutes === minutes) return stored;
  return { kind, minutes, from: now.toISOString() };
}

export function WhenFields({
  draft,
  set,
  disabled,
  marked,
}: {
  draft: WhenDraft;
  set: (patch: Partial<WhenDraft>) => void;
  disabled: boolean;
  /** The attributes of a field that keeps the task from being saved. */
  marked: (field: string) => { "aria-invalid"?: true };
}) {
  const { t, i18n } = useTranslation();
  const name = useId();
  const kinds = [
    ["once", t("schedule.once")],
    ["interval", t("schedule.every")],
    ["days", t("schedule.onDays")],
  ] as const;
  return (
    <fieldset className="task-when" disabled={disabled}>
      <legend>{t("schedule.when")}</legend>
      <div className="task-options">
        {kinds.map(([kind, label]) => (
          <label key={kind}>
            <input
              type="radio"
              name={name}
              data-task-kind={kind}
              checked={draft.kind === kind}
              onChange={() => set({ kind })}
            />
            {label}
          </label>
        ))}
      </div>
      <div className="task-options">
        {draft.kind === "once" && (
          <label>
            {t("schedule.date")}
            <input
              type="date"
              data-task-field="date"
              value={draft.date}
              {...marked("date")}
              onChange={(event) => set({ date: event.target.value })}
            />
          </label>
        )}
        {draft.kind === "interval" && (
          <>
            <input
              type="number"
              data-task-field="every"
              aria-label={t("schedule.every")}
              min={draft.unit === "hours" ? 1 : scheduledTaskLimits.minMinutes}
              max={scheduledTaskLimits.maxMinutes / (draft.unit === "hours" ? 60 : 1)}
              value={draft.every}
              {...marked("minutes")}
              onChange={(event) => set({ every: event.target.value })}
            />
            <select
              data-task-field="unit"
              aria-label={t("schedule.unit")}
              value={draft.unit}
              onChange={(event) => set({ unit: event.target.value as Unit })}
            >
              <option value="minutes">{t("schedule.minutes")}</option>
              <option value="hours">{t("schedule.hours")}</option>
            </select>
          </>
        )}
        {draft.kind !== "interval" && (
          <label>
            {t("schedule.time")}
            <input
              type="time"
              data-task-field="time"
              value={draft.time}
              {...marked("time")}
              onChange={(event) => set({ time: event.target.value })}
            />
          </label>
        )}
        {draft.kind === "days" && (
          <fieldset className="task-options" data-task-field="days" aria-label={t("schedule.days")}>
            {weekDays(i18n.language).map((day) => (
              <label key={day} title={dayName(day, i18n.language, "long")}>
                <input
                  type="checkbox"
                  data-day={day}
                  aria-label={dayName(day, i18n.language, "long")}
                  checked={draft.days.includes(day)}
                  {...marked("days")}
                  onChange={(event) =>
                    set({
                      days: event.target.checked
                        ? [...draft.days, day].sort()
                        : draft.days.filter((other) => other !== day),
                    })
                  }
                />
                {dayName(day, i18n.language, "short")}
              </label>
            ))}
          </fieldset>
        )}
      </div>
    </fieldset>
  );
}
