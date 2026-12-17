import { z } from "zod";
import {
  memoryNoteIdSchema,
  memoryNoteInputSchema,
  memoryNoteRevisionSchema,
  memoryQuerySchema,
} from "./memory-notes.js";

export const memoryAgentToolNames = ["memory_search", "memory_save"] as const;

export const memorySearchInputSchema = z.union([
  z.strictObject({ query: memoryQuerySchema, limit: z.number().int().min(1).max(10).optional() }),
  z.strictObject({ noteId: memoryNoteIdSchema }),
]);
export const memorySaveInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("create"), draft: memoryNoteInputSchema }),
  z.strictObject({
    kind: z.literal("update"),
    noteId: memoryNoteIdSchema,
    revision: memoryNoteRevisionSchema,
    draft: memoryNoteInputSchema,
  }),
]);
export const memoryProposalIdSchema = z.uuid();
export const memoryDecisionSchema = z.enum(["approve", "reject"]);
export const memoryReceiptSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("approved"),
    noteId: memoryNoteIdSchema,
    revision: memoryNoteRevisionSchema,
  }),
  z.strictObject({ status: z.enum(["rejected", "expired", "failed"]) }),
]);
// A projected previous version may differ in length or text from the stored version.
const memoryPreviousSchema = z.strictObject({
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
});
export const memoryProposalSchema = z.strictObject({
  proposalId: memoryProposalIdSchema,
  callId: z.string().min(1),
  turnId: z.string().min(1),
  input: memorySaveInputSchema,
  previous: memoryPreviousSchema.nullable(),
});
export type MemorySearchInput = z.infer<typeof memorySearchInputSchema>;
export type MemorySaveInput = z.infer<typeof memorySaveInputSchema>;
export type MemoryProposal = z.infer<typeof memoryProposalSchema>;
export type MemoryDecision = z.infer<typeof memoryDecisionSchema>;
export type MemoryReceipt = z.infer<typeof memoryReceiptSchema>;
