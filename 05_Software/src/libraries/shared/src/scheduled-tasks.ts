import { z } from "zod";
import { veraErrorSchema } from "./errors.js";
import { irreversibleRuleSchema } from "./plugins.js";
import { reasoningOptionSchema } from "./provider-discovery.js";
import { modelReferenceSchema } from "./providers.js";
import { permissionModeSchema, promptRoleSchema, sessionIdSchema } from "./session.js";
import { recentWorkbenchSchema } from "./settings.js";

export const scheduledTaskLimits = {
  tasks: 50,
  runs: 20,
  /** A run's session is titled with the name, the date and the time, in at most 60 characters. */
  name: 40,
  prompt: 100_000,
  minMinutes: 15,
  maxMinutes: 1440,
} as const;

const localClockTime = z.iso.time({ precision: -1 });

/** Dates and times are local, without a zone. `days` holds `Date.getDay()` values, 0 for Sunday. */
export const taskWhenSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("once"), date: z.iso.date(), time: localClockTime }),
  z.strictObject({
    kind: z.literal("interval"),
    minutes: z.number().int().min(scheduledTaskLimits.minMinutes).max(scheduledTaskLimits.maxMinutes),
    /** Fixes the rhythm, not a start: the interval also has times before it. */
    from: z.iso.datetime(),
  }),
  z.strictObject({
    kind: z.literal("days"),
    time: localClockTime,
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .refine(
        (days) => days.every((day, index) => day > (days[index - 1] ?? -1)),
        "Name each day once, in ascending order.",
      ),
  }),
]);
export type TaskWhen = z.infer<typeof taskWhenSchema>;

export const taskRunSchema = z.strictObject({
  id: z.uuid(),
  sessionId: sessionIdSchema.nullable(),
  reason: z.enum(["time", "missed", "manual"]),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  result: z.enum(["running", "completed", "stopped", "limit", "failed", "interrupted", "skipped"]),
  error: veraErrorSchema.optional(),
});
export type TaskRun = z.infer<typeof taskRunSchema>;

/** What the user edits; a new task has no `id`. `null` takes the default model, reasoning or role. */
export const scheduledTaskInputSchema = z.strictObject({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(scheduledTaskLimits.name),
  enabled: z.boolean(),
  workbench: recentWorkbenchSchema.pick({ folder: true, id: true, name: true }),
  prompt: z
    .string()
    .max(scheduledTaskLimits.prompt)
    .refine((text) => text.trim().length > 0, "Enter a prompt."),
  modelRef: modelReferenceSchema.nullable(),
  reasoning: reasoningOptionSchema.nullable(),
  role: promptRoleSchema.nullable(),
  mode: permissionModeSchema,
  when: taskWhenSchema,
  runMissed: z.boolean(),
});
export type ScheduledTaskInput = z.infer<typeof scheduledTaskInputSchema>;

export const scheduledTaskSchema = scheduledTaskInputSchema.extend({
  id: z.uuid(),
  /** The task's times up to this moment are dealt with. */
  handledUntil: z.iso.datetime(),
  /** The newest run is last. */
  runs: z.array(taskRunSchema).max(scheduledTaskLimits.runs),
});
export type ScheduledTask = z.infer<typeof scheduledTaskSchema>;

/** A task as the page lists it. `next` is null when it is off or has no time left. */
export const listedTaskSchema = scheduledTaskSchema.extend({ next: z.iso.datetime().nullable() });
export type ListedTask = z.infer<typeof listedTaskSchema>;

/** What a task takes from its workbench, and what the user confirms before it runs there in Bypass. */
export const taskWorkbenchValuesSchema = z.strictObject({
  role: promptRoleSchema.nullable(),
  modelRef: modelReferenceSchema.nullable(),
  mode: permissionModeSchema,
  irreversible: z.array(irreversibleRuleSchema),
});
export type TaskWorkbenchValues = z.infer<typeof taskWorkbenchValuesSchema>;

/** The first time later than `after`, or nothing when none is left. */
export function nextTime(when: TaskWhen, after: Date): Date | undefined {
  return timesAround(when, after).find((time) => time > after);
}

/** The latest time later than `handledUntil` and not later than `now`, so many missed times give one. */
export function dueTime(when: TaskWhen, handledUntil: Date, now: Date): Date | undefined {
  const latest = timesAround(when, now).findLast((time) => time <= now);
  return latest && latest > handledUntil ? latest : undefined;
}

/** In order, the times nearest to `moment`, at least one on each side where the task has one. */
function timesAround(when: TaskWhen, moment: Date): Date[] {
  if (when.kind === "once") return [new Date(`${when.date}T${when.time}`)];
  if (when.kind === "interval") {
    const step = when.minutes * 60_000;
    const from = Date.parse(when.from);
    const latest = from + Math.floor((moment.getTime() - from) / step) * step;
    return [new Date(latest), new Date(latest + step)];
  }
  const [hours, minutes] = when.time.split(":").map(Number);
  const times: Date[] = [];
  // A week on each side, and one day more: a time that a clock change skips can move past midnight.
  for (let offset = -8; offset <= 8; offset++)
    if (when.days.includes((moment.getDay() + offset + 14) % 7))
      times.push(
        new Date(moment.getFullYear(), moment.getMonth(), moment.getDate() + offset, hours, minutes),
      );
  return times;
}
