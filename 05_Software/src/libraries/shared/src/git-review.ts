import { z } from "zod";
import { documentIndexScopeSchema } from "./documents.js";
import { gitDiffResultSchema } from "./git-diff.js";
import { GIT_HISTORY_PAGE_SIZE } from "./git-history.js";

export const GIT_REVIEW_LIMIT = 512;
const label = z.string().min(1).max(8192);
const tip = z.strictObject({ label, oid: z.string().min(1).max(256) });
const notice = z.strictObject({ state: z.enum(["unavailable", "truncated"]) });
const handle = z.uuid();
const stableId = z.string().regex(/^[a-f0-9]{64}$/);
const row = z
  .int()
  .min(0)
  .max(GIT_REVIEW_LIMIT - 1);

export const gitBranchTipsResponseSchema = z.discriminatedUnion("state", [
  notice,
  z.strictObject({ state: z.literal("empty"), head: tip.extend({ oid: tip.shape.oid.nullable() }) }),
  z.strictObject({
    state: z.literal("ready"),
    head: tip,
    branches: z
      .array(tip.extend({ branchId: handle, refId: stableId, remote: z.boolean() }))
      .min(1)
      .max(GIT_REVIEW_LIMIT),
  }),
]);

export const gitBranchChangesRequestSchema = documentIndexScopeSchema.extend({ branchId: handle });
export const gitBranchChangesResponseSchema = z.discriminatedUnion("state", [
  notice,
  z.strictObject({ state: z.literal("empty"), base: tip, head: tip }),
  z.strictObject({
    state: z.literal("ready"),
    base: tip,
    head: tip,
    reviewId: handle,
    files: z
      .array(z.strictObject({ row, label, fileId: stableId }))
      .min(1)
      .max(GIT_REVIEW_LIMIT),
  }),
]);

export const gitCommitTipsResponseSchema = z.discriminatedUnion("state", [
  notice,
  z.strictObject({ state: z.literal("unborn") }),
  z.strictObject({
    state: z.literal("ready"),
    commits: z
      .array(
        z.strictObject({
          commitId: handle,
          oid: tip.shape.oid,
          subject: z.string().max(256),
          date: z.iso.datetime(),
        }),
      )
      .min(1)
      .max(GIT_HISTORY_PAGE_SIZE),
  }),
]);

export const gitCommitChangesRequestSchema = documentIndexScopeSchema.extend({
  baseId: handle,
  targetId: handle,
});

export const gitBranchPatchRequestSchema = documentIndexScopeSchema.extend({ reviewId: handle, row });
export const gitBranchPatchResponseSchema = gitBranchPatchRequestSchema.extend({
  displayPath: label,
  comparison: z.literal("commits").optional(),
  base: tip,
  head: tip,
  result: gitDiffResultSchema.refine(
    ({ base, rename, state }) => base === "branch" && !rename && state !== "conflict",
  ),
});
