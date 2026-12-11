import { z } from "zod";
import { permissionModeSchema, sessionIdSchema } from "./session.js";
import { type TerminalScope, terminalScopeSchema } from "./terminal-settings.js";
import { workbenchIdSchema } from "./workbench.js";

export const statusFields = z.enum([
  "model",
  "reasoning",
  "context",
  "mode",
  "workbench",
  "provider",
  "reference",
  "session",
  "tokens",
  "budget",
  "input",
  "output",
  "turns",
  "tools",
]);
export type StatusField = z.infer<typeof statusFields>;
export const compactFields: StatusField[] = ["model", "reasoning", "context", "mode", "workbench"];
export const detailedFields: StatusField[] = [...compactFields, "tokens", "budget", "turns", "tools"];
export const terminalLayoutSchema = z
  .strictObject({
    preset: z.enum(["compact", "detailed", "custom"]),
    fields: z.array(statusFields).max(statusFields.options.length),
  })
  .refine(({ preset, fields }) =>
    preset === "custom"
      ? new Set(fields).size === fields.length
      : fields.join() === (preset === "compact" ? compactFields : detailedFields).join(),
  );
export type TerminalLayout = z.infer<typeof terminalLayoutSchema>;

export const terminalPreferencesSchema = z.strictObject({
  profile: terminalLayoutSchema.optional(),
  workbenches: z.record(workbenchIdSchema, terminalLayoutSchema).optional(),
  sessions: z.record(sessionIdSchema, terminalLayoutSchema).optional(),
});
export type TerminalPreferences = z.infer<typeof terminalPreferencesSchema>;

const layoutsSchema = z.strictObject({
  profile: terminalLayoutSchema.optional(),
  workbench: terminalLayoutSchema.optional(),
  session: terminalLayoutSchema.optional(),
});
export type TerminalLayouts = z.infer<typeof layoutsSchema>;

export function boundLayouts(
  prefs: TerminalPreferences | undefined,
  workbench: string,
  session: string,
): TerminalLayouts {
  return {
    profile: prefs?.profile,
    workbench: prefs?.workbenches?.[workbench],
    session: prefs?.sessions?.[session],
  };
}

export function statusLayout(layouts: TerminalLayouts, scope: TerminalScope = "session") {
  if (scope === "session" && layouts.session) return { layout: layouts.session, origin: "session" } as const;
  if (scope !== "profile" && layouts.workbench)
    return { layout: layouts.workbench, origin: "workbench" } as const;
  if (layouts.profile) return { layout: layouts.profile, origin: "profile" } as const;
  return {
    layout: { preset: "compact", fields: compactFields } satisfies TerminalLayout,
    origin: "default",
  } as const;
}

export const setTerminalLayoutSchema = z.strictObject({
  op: z.literal("setLayout"),
  scope: terminalScopeSchema,
  expected: layoutsSchema,
  layout: terminalLayoutSchema.nullable(),
});

const count = z.int().nonnegative();
export const terminalStatusSchema = z.strictObject({
  model: z.string(),
  reasoning: z.string().nullable(),
  mode: permissionModeSchema,
  workbench: z.string(),
  title: z.string(),
  turns: count,
  tools: count,
  layouts: layoutsSchema,
  usage: z.strictObject({
    tokens: count.optional(),
    window: z.int().positive().optional(),
    budget: count.optional(),
    estimated: z.boolean().optional(),
    input: count.optional(),
    output: count.optional(),
  }),
});
export type TerminalStatus = z.infer<typeof terminalStatusSchema>;
