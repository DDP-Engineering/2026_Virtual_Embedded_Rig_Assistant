import { z } from "zod";
import { cutUtf8 } from "./bounded.js";
import { sessionIdSchema } from "./session.js";

export const defaultMemoryEnabled = false;
export const memoryPreferenceSchema = z.enum(["inherit", "on", "off"]);
export type MemoryPreference = z.infer<typeof memoryPreferenceSchema>;

/** Resolve the current app default only for an inheriting workbench. */
export function resolveMemoryEnabled(
  application: boolean | undefined,
  workbench: MemoryPreference | undefined,
): boolean {
  return workbench === undefined || workbench === "inherit"
    ? (application ?? defaultMemoryEnabled)
    : workbench === "on";
}

export const memoryNoteIdSchema = z.uuid();
export const memoryNoteRevisionSchema = z.number().int().positive();
export const memoryResetCountSchema = z.number().int().positive();
const text = (rawLimit: number, allowLayout = false) =>
  z
    .string()
    .max(rawLimit)
    .transform((value) => value.replace(/\r\n?/g, "\n").normalize("NFC").trim())
    .refine((value) => {
      const content = allowLayout ? value.replace(/[\n\t]/g, "") : value;
      return value.length > 0 && !/[\p{Cc}\p{Cs}]/u.test(content);
    });

const tag = text(256).refine((value) => Array.from(value).length <= 32);
export const memoryNoteInputSchema = z.strictObject({
  title: text(1024).refine((value) => Array.from(value).length <= 120),
  body: text(8192, true).refine((value) => cutUtf8(value, 4096) === undefined),
  tags: z.array(tag).max(8),
});
export type MemoryNoteInput = z.infer<typeof memoryNoteInputSchema>;

const sourceId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const memoryNoteSourceSchema = z.strictObject({
  sessionId: sessionIdSchema,
  turnId: sourceId.optional(),
  messageId: sourceId.optional(),
});
export type MemoryNoteSource = z.infer<typeof memoryNoteSourceSchema>;
export const memoryNoteMetadataSchema = z.strictObject({
  id: memoryNoteIdSchema,
  revision: memoryNoteRevisionSchema,
  title: memoryNoteInputSchema.shape.title,
  tags: memoryNoteInputSchema.shape.tags,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  editedBy: z.enum(["user", "agent"]),
  source: memoryNoteSourceSchema.nullable(),
  sourceUnavailable: z.boolean(),
});
export const memoryNoteSchema = memoryNoteMetadataSchema.extend({ body: memoryNoteInputSchema.shape.body });
export type MemoryNote = z.infer<typeof memoryNoteSchema>;
export type MemoryNoteMetadata = z.infer<typeof memoryNoteMetadataSchema>;
export const memoryQuerySchema = text(1024).refine((value) => Array.from(value).length <= 256);
export const memoryPageSchema = z.strictObject({
  offset: z.number().int().nonnegative().default(0),
  limit: z.number().int().min(1).max(100).default(20),
});
export type MemoryPage = z.input<typeof memoryPageSchema>;

// Display masking can change the stored text's length.
const memoryDisplayInput = z.strictObject({
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()).max(8),
});
const memoryDisplayMetadata = memoryNoteMetadataSchema.extend(memoryDisplayInput.omit({ body: true }).shape);
export const memoryDisplayListSchema = z.strictObject({
  items: z.array(memoryDisplayMetadata).max(100),
  total: z.number().int().nonnegative(),
  totalNotes: z.number().int().nonnegative(),
});
export const memoryDisplayNoteSchema = memoryDisplayMetadata.extend({
  body: memoryDisplayInput.shape.body,
  redacted: z.boolean(),
});
export type MemoryDisplayNote = z.infer<typeof memoryDisplayNoteSchema>;
