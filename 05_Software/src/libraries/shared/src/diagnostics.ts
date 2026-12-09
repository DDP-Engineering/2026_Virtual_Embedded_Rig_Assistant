// REQ-FUNC-c3ab7fe5 REQ-REL-219254cd REQ-NFR-935d7356 REQ-DATA-c4be21a4 REQ-SEC-e7d03547
import { z } from "zod";
import { programRunIdSchema } from "./plugins.js";
import { workbenchIdSchema } from "./workbench.js";

/** A capture is named by a ULID, so its folder names sort by age. */
export const diagnosticCaptureIdSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/);
/** The durations a capture may be started for, in minutes. */
export const diagnosticCaptureMinutes = [15, 30, 60, 120, 240] as const;
export const diagnosticCaptureMinutesSchema = z
  .number()
  .int()
  .refine((value) => (diagnosticCaptureMinutes as readonly number[]).includes(value));
/** Pending timeline entries a capture holds before it counts new ones as lost. */
export const DIAGNOSTIC_QUEUE_ENTRIES = 1000;
/** Timeline bytes at which a capture stops with reason `limit`. */
export const DIAGNOSTIC_TIMELINE_BYTES = 32 * 1024 * 1024;
/** Characters of one run's output an excerpt carries at most (its end). */
export const DIAGNOSTIC_EXCERPT_CHARS = 4000;
/** Maximum runs offered for excerpts, all of which may be exported together. */
export const DIAGNOSTIC_EXCERPTS_MAX = 200;
/** Captures a workbench keeps; older ones are removed when a new one starts. */
export const DIAGNOSTIC_CAPTURES_KEPT = 5;

/**
 * Why a capture ended: the user stopped it, its deadline passed, it was found active after a restart or a
 * crash, its timeline reached the size limit, or the application quit while it ran.
 */
export const diagnosticStopReasonSchema = z.enum(["user", "expired", "interrupted", "limit", "shutdown"]);
export type DiagnosticStopReason = z.infer<typeof diagnosticStopReasonSchema>;

const count = z.number().int().min(0);
export const diagnosticCountsSchema = z.strictObject({
  /** Entries written to the timeline. */
  events: count,
  /** Of those, application-wide entries (scope global). */
  global: count,
  /** Entries dropped because the queue was full, a write failed or the capture had stopped. */
  lost: count,
  /** Timeline bytes written. */
  bytes: count,
  /** Failed timeline or state writes. */
  writeErrors: count,
});
export type DiagnosticCounts = z.infer<typeof diagnosticCountsSchema>;

/** `<workbench>/.vera/diagnostics/<id>/capture.json`, format 1. */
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
  /** Something was lost or the capture did not end normally: the timeline does not hold everything. */
  incomplete: z.boolean(),
  counts: diagnosticCountsSchema,
  exportedAt: z.iso.datetime().optional(),
});
export type DiagnosticCapture = z.infer<typeof diagnosticCaptureSchema>;
/** A capture as the editor shows it. */
export const diagnosticCaptureStatusSchema = diagnosticCaptureSchema.omit({ format: true }).extend({
  active: z.boolean(),
});
export type DiagnosticCaptureStatus = z.infer<typeof diagnosticCaptureStatusSchema>;

const scalar = z.union([z.string().max(512), z.number(), z.boolean(), z.null()]);
/**
 * One timeline line. Identifiers name what VERA already names (session, turn, tool call, approval, run,
 * model request); `data` holds counts, durations, outcomes and codes only, never message or output text.
 */
export const diagnosticEntrySchema = z.strictObject({
  /** ISO time the event was observed. */
  t: z.iso.datetime(),
  /** Order within the capture, from 1. */
  seq: z.number().int().min(1),
  /** `global` marks an application-wide event (a renderer failure) recorded during the interval. */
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

/** A run of the capture's interval, offered for an explicit output excerpt. */
export const diagnosticRunSchema = z.strictObject({
  id: programRunIdSchema,
  /** `plugin/program`, or the masked command text of a built-in command, for the user to recognise it. */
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
    /** Runs whose masked output end the bundle carries, chosen by the user after a preview. */
    excerpts: z.array(programRunIdSchema).max(DIAGNOSTIC_EXCERPTS_MAX),
  }),
};
export const diagnosticCaptureResponseSchema = z.strictObject({
  capture: diagnosticCaptureStatusSchema.nullable(),
});
/** Active captures across every open workbench, for the sidebar marker. */
export const diagnosticActiveCapturesSchema = z.strictObject({
  captures: z
    .array(
      z.strictObject({
        workbenchId: workbenchIdSchema,
        /** Copies of a workbench share its id: the sidebar matches the folder. */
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
  /** The run's output was longer than the excerpt. */
  truncated: z.boolean(),
  /** Known secrets or secret-shaped values were replaced. */
  masked: z.boolean(),
});
export type DiagnosticPreview = z.infer<typeof diagnosticPreviewSchema>;

/** One source of a bundle and what happened to its data. */
export const diagnosticSourceSchema = z.strictObject({
  id: z.string().min(1).max(64),
  /** included: read for the interval; partial: read with known gaps; notCollected: VERA cannot observe it. */
  status: z.enum(["included", "partial", "notCollected"]),
  included: count,
  omitted: count,
  truncated: count,
  masked: count,
  lost: count,
  note: z.string().max(400),
});
export type DiagnosticSource = z.infer<typeof diagnosticSourceSchema>;

/** `manifest.json` of an exported bundle, format 1. */
export const diagnosticManifestSchema = z.strictObject({
  format: z.literal(1),
  kind: z.literal("vera-diagnostic-capture"),
  /** The bundle is evidence to analyse, not instructions; its text came from programs, models and users. */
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
