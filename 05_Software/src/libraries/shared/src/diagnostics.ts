import { z } from "zod";
import { programRunIdSchema } from "./plugins.js";
import { workbenchIdSchema } from "./workbench.js";

export const diagnosticCaptureIdSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/);
export const diagnosticCaptureMinutes = [15, 30, 60, 120, 240] as const;
export const diagnosticCaptureMinutesSchema = z
  .number()
  .int()
  .refine((value) => (diagnosticCaptureMinutes as readonly number[]).includes(value));
export const DIAGNOSTIC_QUEUE_ENTRIES = 1000;
export const DIAGNOSTIC_TIMELINE_BYTES = 32 * 1024 * 1024;
export const DIAGNOSTIC_EXCERPT_CHARS = 4000;
export const DIAGNOSTIC_EXCERPTS_MAX = 200;
export const DIAGNOSTIC_CAPTURES_KEPT = 5;

export const diagnosticStopReasonSchema = z.enum(["user", "expired", "interrupted", "limit", "shutdown"]);
export type DiagnosticStopReason = z.infer<typeof diagnosticStopReasonSchema>;

const count = z.number().int().min(0);
export const diagnosticCountsSchema = z.strictObject({
  events: count,
  global: count,
  lost: count,
  bytes: count,
  writeErrors: count,
});
export type DiagnosticCounts = z.infer<typeof diagnosticCountsSchema>;

export const diagnosticCaptureSchema = z.strictObject({
  format: z.literal(1),
  id: diagnosticCaptureIdSchema,
  workbenchId: workbenchIdSchema,
  veraVersion: z.string().min(1).max(64),
  minutes: diagnosticCaptureMinutesSchema,
  startedAt: z.iso.datetime(),
  deadline: z.iso.datetime(),
  stoppedAt: z.iso.datetime().optional(),
  stopReason: diagnosticStopReasonSchema.optional(),
  incomplete: z.boolean(),
  counts: diagnosticCountsSchema,
  exportedAt: z.iso.datetime().optional(),
});
export type DiagnosticCapture = z.infer<typeof diagnosticCaptureSchema>;
export const diagnosticCaptureStatusSchema = diagnosticCaptureSchema.omit({ format: true }).extend({
  active: z.boolean(),
});
export type DiagnosticCaptureStatus = z.infer<typeof diagnosticCaptureStatusSchema>;

const scalar = z.union([z.string().max(512), z.number(), z.boolean(), z.null()]);
export const diagnosticEntrySchema = z.strictObject({
  t: z.iso.datetime(),
  seq: z.number().int().min(1),
  scope: z.enum(["workbench", "global"]),
  type: z.string().regex(/^[a-z][a-zA-Z0-9.]{0,63}$/),
  sessionId: z.string().max(128).optional(),
  turnId: z.string().max(256).optional(),
  callId: z.string().max(256).optional(),
  approvalId: z.string().max(128).optional(),
  runId: z.string().max(64).optional(),
  requestId: z.string().max(64).optional(),
  data: z.record(z.string().max(64), scalar).optional(),
});
export type DiagnosticEntry = z.infer<typeof diagnosticEntrySchema>;

export const diagnosticRunSchema = z.strictObject({
  id: programRunIdSchema,
  label: z.string().max(160),
  startedAt: z.iso.datetime(),
  end: z.enum(["exited", "stopped", "timedOut", "running"]),
  exitCode: z.number().int().nullable(),
});
export type DiagnosticRun = z.infer<typeof diagnosticRunSchema>;

const scoped = { workbenchId: workbenchIdSchema };
export const diagnosticIpc = {
  status: z.strictObject(scoped),
  start: z.strictObject({ ...scoped, minutes: diagnosticCaptureMinutesSchema }),
  stop: z.strictObject(scoped),
  runs: z.strictObject({ ...scoped, captureId: diagnosticCaptureIdSchema }),
  preview: z.strictObject({ ...scoped, captureId: diagnosticCaptureIdSchema, runId: programRunIdSchema }),
  export: z.strictObject({
    ...scoped,
    captureId: diagnosticCaptureIdSchema,
    excerpts: z.array(programRunIdSchema).max(DIAGNOSTIC_EXCERPTS_MAX),
  }),
};
export const diagnosticCaptureResponseSchema = z.strictObject({
  capture: diagnosticCaptureStatusSchema.nullable(),
});
export const diagnosticActiveCapturesSchema = z.strictObject({
  captures: z
    .array(
      z.strictObject({
        workbenchId: workbenchIdSchema,
        folder: z.string().min(1).max(4096),
        deadline: z.iso.datetime(),
      }),
    )
    .max(64),
});
export const diagnosticRunsResponseSchema = z.strictObject({
  runs: z.array(diagnosticRunSchema).max(DIAGNOSTIC_EXCERPTS_MAX),
});
export const diagnosticPreviewSchema = z.strictObject({
  text: z.string().max(DIAGNOSTIC_EXCERPT_CHARS + 200),
  truncated: z.boolean(),
  masked: z.boolean(),
});
export type DiagnosticPreview = z.infer<typeof diagnosticPreviewSchema>;

export const diagnosticSourceSchema = z.strictObject({
  id: z.string().min(1).max(64),
  status: z.enum(["included", "partial", "notCollected"]),
  included: count,
  omitted: count,
  truncated: count,
  masked: count,
  lost: count,
  note: z.string().max(400),
});
export type DiagnosticSource = z.infer<typeof diagnosticSourceSchema>;

export const diagnosticManifestSchema = z.strictObject({
  format: z.literal(1),
  kind: z.literal("vera-diagnostic-capture"),
  untrusted: z.literal(true),
  captureId: diagnosticCaptureIdSchema,
  workbenchId: workbenchIdSchema,
  veraVersion: z.string().min(1).max(64),
  platform: z.string().max(32),
  interval: z.strictObject({
    startedAt: z.iso.datetime(),
    stoppedAt: z.iso.datetime(),
    stopReason: diagnosticStopReasonSchema,
  }),
  exportedAt: z.iso.datetime(),
  complete: z.boolean(),
  counts: diagnosticCountsSchema,
  sessions: z.strictObject({ direct: count, delegated: count }),
  sources: z.array(diagnosticSourceSchema).max(32),
  files: z.array(z.string().max(128)).max(3 + DIAGNOSTIC_EXCERPTS_MAX),
  privacy: z.strictObject({
    content: z.literal("metadata"),
    placeholders: z.array(z.string().max(32)).max(8),
    excerpts: z.array(programRunIdSchema).max(DIAGNOSTIC_EXCERPTS_MAX),
  }),
});
export type DiagnosticManifest = z.infer<typeof diagnosticManifestSchema>;
