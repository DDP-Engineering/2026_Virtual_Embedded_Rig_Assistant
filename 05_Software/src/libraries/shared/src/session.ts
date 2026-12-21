import { z } from "zod";
import { advancedSettings } from "./advanced-settings.js";
import { modelReferenceSchema } from "./providers.js";
import { questionIdSchema } from "./session-questions.js";

const imagePathSchema = z
  .string()
  .min(1)
  .refine((path) => [...path].every((character) => character >= " " && character !== "\u007f"));
export const messageImagesSchema = z.array(imagePathSchema).max(advancedSettings.imagesPerMessage.max);
export const sessionIdSchema = z.string().regex(/^ses_[0-9A-HJKMNP-TV-Z]{26}$/);
export const promptProfileSchema = z.enum(["core", "policy"]);
export type PromptProfile = z.infer<typeof promptProfileSchema>;
export const promptRoleIds = [
  "architect",
  "electronics",
  "procurement",
  "simulation",
  "hardware",
  "embedded",
  "developer",
  "debugger",
  "automation",
  "tester",
  "compliance",
  "manufacturing",
  "reviewer",
  "writer",
] as const;
export const builtinPromptRoleSchema = z.enum(promptRoleIds);
export type BuiltinPromptRole = z.infer<typeof builtinPromptRoleSchema>;
/** How the role line names VERA in each built-in role. */
export const builtinRoleIdentities: Record<BuiltinPromptRole, string> = {
  architect: "a system architect",
  electronics: "an engineering assistant for electronics and embedded work",
  procurement: "a component procurement assistant",
  simulation: "a simulation and analysis engineer",
  hardware: "a PCB layout designer",
  embedded: "an embedded developer",
  developer: "a software developer",
  debugger: "a debugging assistant",
  automation: "an automation designer",
  tester: "a tester",
  compliance: "a compliance engineer",
  manufacturing: "a manufacturing engineer",
  reviewer: "a design reviewer",
  writer: "a technical writer",
};
export type CustomRoleId = `custom.${string}`;
const customRoleIdPattern = /^custom\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CUSTOM_ROLE_ID_MAX = 64;
export const isCustomRoleId = (value: unknown): value is CustomRoleId =>
  typeof value === "string" && value.length <= CUSTOM_ROLE_ID_MAX && customRoleIdPattern.test(value);
export const customRoleIdSchema = z.custom<CustomRoleId>(
  isCustomRoleId,
  "Use custom. followed by lowercase words.",
);
export const promptRoleSchema = z.union([builtinPromptRoleSchema, customRoleIdSchema]);
export type PromptRole = BuiltinPromptRole | CustomRoleId;
export const promptRolesSchema = z.array(promptRoleSchema).max(1);
export const isBuiltinRole = (role: PromptRole): role is BuiltinPromptRole =>
  (promptRoleIds as readonly string[]).includes(role);
export const customRoleLimits = {
  roles: 50,
  name: 60,
  description: 300,
  identity: 200,
  instructions: 30,
  instruction: 500,
} as const;
const roleText = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => value.trim().length > 0, "Enter a text.")
    .refine((value) => !/\p{Cc}/u.test(value), "Use one line without control characters.");
export const customRoleSchema = z.strictObject({
  id: customRoleIdSchema,
  name: roleText(customRoleLimits.name),
  description: roleText(customRoleLimits.description),
  identity: roleText(customRoleLimits.identity),
  instructions: z.array(roleText(customRoleLimits.instruction)).max(customRoleLimits.instructions),
  base: builtinPromptRoleSchema.optional(),
});
export type CustomRole = z.infer<typeof customRoleSchema>;
export const customRolesSchema = z
  .array(customRoleSchema)
  .max(customRoleLimits.roles)
  .refine(
    (roles) => new Set(roles.map((role) => role.id)).size === roles.length,
    "Use a unique id per role.",
  );
export function promptRolesOfProfile(profile: PromptProfile): PromptRole[] {
  return profile === "core" ? [] : ["electronics"];
}
export const permissionModeSchema = z.enum(["read-only", "ask", "auto-edit", "bypass"]);
export const sessionStatusSchema = z.enum(["idle", "running", "awaiting_approval", "error"]);
export const turnCapacitySchema = z.strictObject({
  active: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  limit: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type TurnCapacity = z.infer<typeof turnCapacitySchema>;
export const stopReasonSchema = z.enum(["end", "aborted", "error", "limit"]);
export type StopReason = z.infer<typeof stopReasonSchema>;
export const delegatedTurnStatusSchema = z.enum([
  "running",
  "awaiting_approval",
  "completed",
  "stopped",
  "error",
  "limit",
  "interrupted",
]);
export type DelegatedTurnStatus = z.infer<typeof delegatedTurnStatusSchema>;
export const todoItemSchema = z.strictObject({
  id: z.string().optional(),
  text: z.string().max(200),
  status: z.enum(["pending", "in_progress", "done"]),
});
export const todoItemsSchema = z.array(todoItemSchema).max(50);
export const sessionSummarySchema = z.strictObject({
  id: sessionIdSchema,
  title: z.string().max(60),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  modelRef: modelReferenceSchema.nullable(),
  mode: permissionModeSchema,
  status: sessionStatusSchema,
  archived: z.boolean(),
  pendingQuestionId: questionIdSchema.optional(),
  pendingPlanDecision: z.literal(true).optional(),
  delegation: z
    .strictObject({
      parentSessionId: sessionIdSchema,
      turnId: z.string().min(1),
      status: delegatedTurnStatusSchema,
    })
    .optional(),
});
export type SessionSummary = z.infer<typeof sessionSummarySchema>;
export type PermissionMode = z.infer<typeof permissionModeSchema>;
export type TodoItem = z.infer<typeof todoItemSchema>;

export const compactionReasonSchema = z.enum([
  "empty",
  "covered",
  "tail",
  "noBoundary",
  "summaryBudget",
  "requestBudget",
  "unsupported",
]);
export type CompactionReason = z.infer<typeof compactionReasonSchema>;
