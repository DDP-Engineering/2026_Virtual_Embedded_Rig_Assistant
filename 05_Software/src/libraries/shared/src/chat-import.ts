import { z } from "zod";

export const chatImportBatchLimit = 100;
export const chatImportSourceSchema = z.enum(["claude", "codex"]);
export const externalChatImportKeySchema = z.string().regex(/^[a-f0-9]{64}$/);

const chatImportEntrySchema = z.strictObject({
  id: z.uuid(),
  source: chatImportSourceSchema,
  title: z.string().max(250),
  project: z.string().max(4096),
  modifiedAt: z.number().int().nonnegative(),
  size: z.number().int().nonnegative(),
});

export const chatImportCatalogSchema = z.strictObject({
  sources: z.array(
    z.strictObject({
      source: chatImportSourceSchema,
      availability: z.enum(["ready", "missing", "unavailable"]),
      limited: z.boolean(),
    }),
  ),
  chats: z.array(chatImportEntrySchema),
  destinations: z.array(
    z.strictObject({ key: externalChatImportKeySchema, name: z.string(), folder: z.string() }),
  ),
});

export const chatImportRequestSchema = z.strictObject({
  destination: externalChatImportKeySchema,
  ids: z.array(z.uuid()).min(1).max(chatImportBatchLimit),
});

export const chatImportResultSchema = z.array(
  z.strictObject({
    id: z.uuid(),
    status: z.enum(["imported", "duplicate", "failed"]),
    /**
     * Why a chat failed, when it is something the user can act on: past the import limits (A11),
     * still being written by its tool, or a rewound Claude chat whose surviving branch is broken.
     */
    reason: z.enum(["too-large", "in-progress", "rewound"]).optional(),
  }),
);

export type ChatImportSource = z.infer<typeof chatImportSourceSchema>;
export type ChatImportCatalog = z.infer<typeof chatImportCatalogSchema>;
export type ChatImportEntry = z.infer<typeof chatImportEntrySchema>;
export type ChatImportRequest = z.infer<typeof chatImportRequestSchema>;
export type ChatImportResult = z.infer<typeof chatImportResultSchema>;
