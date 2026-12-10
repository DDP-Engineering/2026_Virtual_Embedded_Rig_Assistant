import { z } from "zod";
import { modelReferenceSchema } from "./providers.js";

export const openAiRateLimitModelSchema = modelReferenceSchema.refine((value) => value.startsWith("openai/"));

export const openAiRateLimitsRequestSchema = z.strictObject({
  modelRef: openAiRateLimitModelSchema,
});

const timestamp = z.int().nonnegative().max(8_640_000_000_000_000);
const group = z
  .strictObject({
    limit: z.int().nonnegative().optional(),
    remaining: z.int().nonnegative().optional(),
    resetsAt: timestamp.optional(),
  })
  .refine(
    ({ limit, remaining, resetsAt }) =>
      limit !== undefined || remaining !== undefined || resetsAt !== undefined,
  );

export const openAiRateLimitsSchema = z
  .strictObject({
    observedAt: timestamp,
    requests: group.optional(),
    tokens: group.optional(),
    projectTokens: group.optional(),
  })
  .refine(
    ({ requests, tokens, projectTokens }) =>
      requests !== undefined || tokens !== undefined || projectTokens !== undefined,
  )
  .nullable();

export type OpenAiRateLimitsSnapshot = NonNullable<z.infer<typeof openAiRateLimitsSchema>>;
export type OpenAiRateLimitGroup = z.infer<typeof group>;
