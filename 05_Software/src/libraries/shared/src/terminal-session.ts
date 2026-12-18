import { z } from "zod";
import { veraErrorSchema } from "./errors.js";
import { sessionEventSchema } from "./events.js";
import { reasoningOptionSchema } from "./provider-discovery.js";
import { modelReferenceSchema } from "./providers.js";
import { compactionReasonSchema, sessionIdSchema, stopReasonSchema } from "./session.js";
import { sessionExportFormatSchema } from "./session-export.js";
import { questionIdSchema, questionReplySchema } from "./session-questions.js";

/** The longest prompt a terminal chat sends; the profile host answers a longer one with an error. */
export const terminalPromptMax = 1_000_000;

import { capabilitiesCall, capabilityEdit, showSkillCall } from "./terminal-capabilities.js";
import { terminalFolder, terminalProvidersCall } from "./terminal-navigation.js";
import { terminalPluginCall } from "./terminal-plugin-setup.js";
import { terminalScopeSchema, terminalSettingSchema } from "./terminal-settings.js";
import { setTerminalLayoutSchema } from "./terminal-status.js";
import { terminalWebCall } from "./terminal-web.js";

/** Only operations on the one session opened by this connection cross the terminal boundary. */
export const terminalCallSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("open"),
    folder: z.string().min(1).max(32768),
    session: sessionIdSchema.optional(),
    model: modelReferenceSchema.optional(),
    subscription: z.boolean(),
  }),
  z.strictObject({
    op: z.literal("send"),
    text: z
      .string()
      .max(terminalPromptMax)
      .refine((text) => text.trim().length > 0),
  }),
  terminalProvidersCall,
  terminalWebCall,
  z.strictObject({ op: z.literal("compact") }),
  z.strictObject({ op: z.literal("reload") }),
  z.strictObject({ op: z.literal("releases"), language: z.enum(["en", "ro", "de", "fr"]) }),
  z.strictObject({ op: z.literal("update") }),
  z.strictObject({ op: z.literal("reviewImport"), path: z.string().min(1).max(32768) }),
  z.strictObject({ op: z.literal("import"), token: z.uuid() }),
  z.strictObject({ op: z.literal("exportOptions") }),
  z.strictObject({
    op: z.literal("export"),
    format: sessionExportFormatSchema,
    path: z.string().min(1).max(32768),
    masking: z.boolean(),
  }),
  z.strictObject({
    op: z.literal("navigate"),
    folder: terminalFolder.optional(),
    session: sessionIdSchema.optional(),
  }),
  z.strictObject({ op: z.literal("sessions") }),
  z.strictObject({ op: z.literal("workbenches") }),
  z.strictObject({ op: z.literal("rename"), title: z.string().trim().min(1).max(60) }),
  z.strictObject({ op: z.literal("archive") }),
  z.strictObject({ op: z.literal("stop") }),
  z.strictObject({ op: z.literal("models") }),
  z.strictObject({ op: z.literal("status") }),
  setTerminalLayoutSchema,
  z.strictObject({ op: z.literal("settings"), scope: terminalScopeSchema }),
  z.strictObject({ op: z.literal("bypassRules") }),
  terminalSettingSchema,
  z.strictObject({ op: z.literal("model"), model: modelReferenceSchema }),
  z.strictObject({ op: z.literal("reasoning") }),
  z.strictObject({
    op: z.literal("setReasoning"),
    model: modelReferenceSchema,
    value: reasoningOptionSchema.nullable(),
  }),
  capabilitiesCall,
  terminalPluginCall,
  capabilityEdit,
  showSkillCall,
  z.strictObject({
    op: z.literal("approval"),
    id: z.string().min(1).max(128),
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    decision: z.enum(["approved", "denied"]),
    confirmation: z.string().max(4096).optional(),
  }),
  z.strictObject({ op: z.literal("answer"), id: questionIdSchema, reply: questionReplySchema }),
  z.strictObject({ op: z.literal("redirect"), id: z.string().max(128), text: z.string().min(1).max(16400) }),
]);
export type TerminalCall = z.infer<typeof terminalCallSchema>;
export const terminalInvitationSchema = z.strictObject({
  id: z.uuid(),
  key: z.string().regex(/^[a-f0-9]{64}$/),
});
export type TerminalInvitation = z.infer<typeof terminalInvitationSchema>;
export const terminalRequestSchema = z.strictObject({ n: z.int().positive(), call: terminalCallSchema });
export const terminalReadySchema = z.strictObject({
  id: sessionIdSchema,
  model: z.union([modelReferenceSchema, z.literal("")]),
  history: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), text: z.string() })).optional(),
});
export type TerminalReady = z.infer<typeof terminalReadySchema>;
export const terminalReloadSchema = z.strictObject({
  skills: z.int().nonnegative(),
  plugins: z.int().nonnegative(),
});
export const terminalImportReviewSchema = z.strictObject({
  token: z.uuid(),
  count: z.int().positive(),
  title: z.string(),
  workbench: z.string(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export const terminalReplySchema = z.discriminatedUnion("type", [
  terminalReadySchema.extend({ type: z.literal("binding"), folder: terminalFolder }),
  z.strictObject({ type: z.literal("result"), n: z.int().positive(), value: z.unknown() }),
  z.strictObject({ type: z.literal("error"), n: z.int().positive(), error: veraErrorSchema }),
  z.strictObject({
    type: z.literal("event"),
    seq: z.int().nonnegative().optional(),
    event: sessionEventSchema,
  }),
  z.strictObject({ type: z.literal("signin"), prompt: z.string().max(128).optional() }),
]);
export type TerminalReply = z.infer<typeof terminalReplySchema>;

export const terminalChoicesSchema = z.array(modelReferenceSchema);
export const terminalReasoningSchema = z.strictObject({
  modelRef: modelReferenceSchema,
  options: z.array(reasoningOptionSchema),
  selected: reasoningOptionSchema.nullable(),
});

export const terminalIdleSchema = z.strictObject({ stopReason: stopReasonSchema }).nullable();

export const terminalCompactionSchema = z.strictObject({
  status: z.enum(["none", "completed", "unavailable", "failed"]),
  reason: compactionReasonSchema.or(z.literal("model")).optional(),
});
export const terminalExportOptionsSchema = z.strictObject({ masking: z.boolean() });
