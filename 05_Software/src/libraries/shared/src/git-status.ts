import { z } from "zod";
import { documentIndexScopeSchema } from "./documents.js";

export const gitStatusRequestSchema = documentIndexScopeSchema.extend({
  viewId: z.uuid(),
  action: z.enum(["open", "refresh", "close"]),
});

const path = z.string().min(1).max(8192);
const badge = z.enum(["M", "?", "A", "R", "D"]);
const entry = z.strictObject({
  path,
  displayPath: path.optional(),
  staged: badge.nullable(),
  unstaged: badge.nullable(),
  conflict: z.boolean(),
  virtual: z.boolean(),
  rename: z.strictObject({ path, role: z.enum(["source", "destination"]) }).optional(),
});
export type GitStatusEntry = z.infer<typeof entry>;
export const gitStatusEntryLimit = 5000;

export const gitStatusSchema = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("ready"),
    branch: z.strictObject({
      kind: z.enum(["named", "unborn", "detached"]),
      name: z.string().min(1).max(4096),
    }),
    entries: z.array(entry).max(gitStatusEntryLimit),
    changed: z.int().nonnegative().max(gitStatusEntryLimit),
    conflicts: z.int().nonnegative().max(gitStatusEntryLimit),
    truncated: z.literal(true).optional(),
  }),
  z.strictObject({
    state: z.enum(["no-repository", "missing-git", "unsupported", "too-large", "timed-out", "failed"]),
  }),
]);
export type GitStatus = z.infer<typeof gitStatusSchema>;
export const gitStatusOwnerSchema = gitStatusRequestSchema.omit({ action: true });
export type GitStatusOwner = z.infer<typeof gitStatusOwnerSchema>;
export const gitStatusUpdateSchema = gitStatusOwnerSchema.extend({
  status: gitStatusSchema,
  watchLimited: z.boolean(),
});
export type GitStatusUpdate = z.infer<typeof gitStatusUpdateSchema>;
