import type { TaskWhen } from "@vera/shared";
import type { TFunction } from "i18next";
import { dateLocale } from "./date-locale.js";

/** `Date.getDay()` values in the order of a week in that language. */
export function weekDays(language: string): number[] {
  // The compiler does not know getWeekInfo yet. It counts from 1 for Monday to 7 for Sunday.
  const locale = new Intl.Locale(dateLocale(language)) as Intl.Locale & {
    getWeekInfo(): { firstDay: number };
  };
  const { firstDay } = locale.getWeekInfo();
  return Array.from({ length: 7 }, (_, n) => (firstDay + n) % 7);
}

export function dayName(day: number, language: string, weekday: "short" | "long"): string {
  // 1 January 2023 was a Sunday.
  return new Intl.DateTimeFormat(dateLocale(language), { weekday }).format(new Date(2023, 0, 1 + day));
}

const formatTime = (date: Date, language: string) =>
  new Intl.DateTimeFormat(dateLocale(language), { timeStyle: "short" }).format(date);

export function formatMoment(moment: string, language: string): string {
  const date = new Date(moment);
  const day = new Intl.DateTimeFormat(dateLocale(language), {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `${day.format(date)}, ${formatTime(date, language)}`;
}

/** The time of a task in words, for example "Every 2 hours". */
export function whenText(t: TFunction, when: TaskWhen, language: string): string {
  if (when.kind === "once")
    return new Intl.DateTimeFormat(dateLocale(language), { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(`${when.date}T${when.time}`),
    );
  if (when.kind === "interval") {
    if (when.minutes === 60) return t("schedule.everyHour");
    const wholeHours = when.minutes % 60 === 0;
    const duration = new Intl.NumberFormat(language, {
      style: "unit",
      unit: wholeHours ? "hour" : "minute",
      unitDisplay: "long",
    }).format(wholeHours ? when.minutes / 60 : when.minutes);
    return t("schedule.everyDuration", { duration });
  }
  const time = formatTime(new Date(`2023-01-01T${when.time}`), language);
  if (when.days.length === 7) return t("schedule.dailyAt", { time });
  const days = weekDays(language)
    .filter((day) => when.days.includes(day))
    .map((day) => dayName(day, language, "short"))
    .join(", ");
  return t("schedule.daysAt", { days, time });
}
