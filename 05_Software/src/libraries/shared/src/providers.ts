import { z } from "zod";
import { veraErrorSchema } from "./errors.js";
import { modelProfileSchema, reasoningOptionSchema } from "./provider-discovery.js";
import {
  curatedInferenceSchema,
  curatedModelIdSchema,
  presetBindingSchema,
  validWorkspaceId,
} from "./provider-presets.js";

export const customProviderIdSchema = z
  .string()
  .regex(/^custom:[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(87);
export const providerIdSchema = z.union([z.literal("openai"), customProviderIdSchema]);
export const modelReferenceSchema = z
  .string()
  .min(3)
  .max(288)
  .regex(/^(?:openai|chatgpt|replay|custom:[a-z0-9]+(?:-[a-z0-9]+)*)\/[^\s]+$/);
export const modelCapabilitiesSchema = z.strictObject({
  input: z
    .array(z.enum(["text", "image"]))
    .min(1)
    .max(2),
  contextWindow: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  maxOutputTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  providerMaxOutputTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  maxInputTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  safetyMargin: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  inputBudget: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  supportsTools: z.boolean().optional(),
  reasoningOptions: z.array(reasoningOptionSchema).max(16).optional(),
  inputVerified: z.boolean().optional(),
  contextVerified: z.boolean().optional(),
});
export function acceptsImages(model: { input: readonly ("text" | "image")[] }): boolean {
  return model.input.includes("image");
}
export const gatewayProviderIdSchema = z.union([providerIdSchema, z.literal("chatgpt"), z.literal("replay")]);
export const providerModelsRequestSchema = z.strictObject({ id: gatewayProviderIdSchema });
export const providerTestRequestSchema = z.strictObject({
  id: gatewayProviderIdSchema,
  model: z.string().trim().min(1).max(200).optional(),
  testId: z.uuid().optional(),
});
export const providerCatalogSchema = z.strictObject({
  reachability: z.enum(["pass", "skipped"]),
  models: z
    .array(
      modelCapabilitiesSchema.extend({
        id: z.string().min(1).max(200),
        name: z.string().min(1),
        reference: modelReferenceSchema,
        providerName: z.string().min(1).max(240).optional(),
        curated: z.literal(true).optional(),
      }),
    )
    .max(10001),
});
export const providerTestStepSchema = z.strictObject({
  step: z.enum(["reachability", "authentication", "tools", "streaming"]),
  status: z.enum(["pass", "fail", "skipped"]),
  error: veraErrorSchema.optional(),
});
export const providerTestResultSchema = z
  .strictObject({ steps: z.array(providerTestStepSchema).length(4) })
  .refine((v) => v.steps.map((s) => s.step).join(",") === "reachability,authentication,tools,streaming");
export type ModelCapabilities = z.infer<typeof modelCapabilitiesSchema>;
export type ProviderCatalog = z.infer<typeof providerCatalogSchema>;
export type ProviderTestStep = z.infer<typeof providerTestStepSchema>;
export type ProviderTestResult = z.infer<typeof providerTestResultSchema>;
const name = z.string().trim().min(1).max(80);
const model = z.string().trim().min(1).max(200);
const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const baseUrl = z
  .string()
  .trim()
  .max(2048)
  .pipe(z.url({ protocol: /^https?$/ }))
  .refine((text) => /^https?:\/\/[^/?#@\\]+\/(?:[^?#]*\/)?v1\/?$/.test(text));
export function providerSlug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
export const providerTokenDefaults = { contextWindow: 32768, maxOutputTokens: 4096 } as const;
/** Context proposed for a discovered model: a model that is not loaded gets no more than the default, because the server sets the real context only when it loads the model. */
export function proposedContextWindow(model: {
  loadedContextWindow?: number | undefined;
  maxContextWindow?: number | undefined;
}): number {
  const { contextWindow } = providerTokenDefaults;
  return model.loadedContextWindow ?? Math.min(model.maxContextWindow ?? contextWindow, contextWindow);
}
/**
 * The models with image input after a discovery: those the server newly reports as accepting images are
 * added. A model that `known` already lists so keeps the choice of the user, who may have turned it off.
 */
export function proposedImageModels(
  models: readonly { id: string; supportsImages?: boolean | undefined }[],
  known: readonly { id: string; supportsImages?: boolean | undefined }[] | undefined,
  imageModels: readonly string[],
): string[] {
  const reported = models.filter(
    ({ id, supportsImages }) => supportsImages && !known?.find((model) => model.id === id)?.supportsImages,
  );
  return [...new Set([...imageModels, ...reported.map(({ id }) => id)])];
}
export function newConnectionOutputTokens(contextWindow: number): number {
  return Math.max(1, Math.min(16384, Math.floor(contextWindow / 4)));
}
/** The most output tokens that a context leaves room for, beside its safety margin and one token of input. */
export function largestOutputTokens(contextWindow: number): number {
  return contextWindow - Math.max(1024, Math.ceil(contextWindow * 0.05)) - 1;
}
/** The smallest context that leaves room for one output token. */
export const SMALLEST_CONTEXT_WINDOW = 1026;
export function tokenBudgetFits(limits: { contextWindow: number; maxOutputTokens: number }): boolean {
  return limits.maxOutputTokens <= largestOutputTokens(limits.contextWindow);
}
export const modelLimitSchema = z
  .strictObject({ id: curatedModelIdSchema, contextWindow: positive, maxOutputTokens: positive })
  .refine(tokenBudgetFits, { path: ["maxOutputTokens"] });
const modelIdList = z
  .array(z.string().min(1).max(200).regex(/^\S+$/))
  .max(10000)
  .refine((ids) => new Set(ids).size === ids.length);
const configFields = {
  name,
  baseUrl: z.union([baseUrl, curatedInferenceSchema]),
  preset: presetBindingSchema.optional(),
  model,
  contextWindow: positive.default(providerTokenDefaults.contextWindow),
  maxOutputTokens: positive.default(providerTokenDefaults.maxOutputTokens),
  responseTimeoutSeconds: z.number().int().min(10).max(3600).optional(),
  supportsTools: z.boolean().optional(),
  protocol: z.enum(["lmstudio", "ollama"]).optional(),
  models: z.array(modelProfileSchema).max(10000).optional(),
  imageModels: modelIdList.optional(),
  enabledModels: modelIdList.optional(),
  modelLimits: z.array(modelLimitSchema).max(10000).optional(),
};
function budget(value: {
  contextWindow: number;
  maxOutputTokens: number;
  protocol?: "lmstudio" | "ollama" | undefined;
  models?: { id: string }[] | undefined;
  model?: string | undefined;
}): boolean {
  return (
    tokenBudgetFits(value) &&
    (value.protocol !== "lmstudio" || !!value.models?.some((m) => m.id === value.model)) &&
    (!value.models || new Set(value.models.map((m) => m.id)).size === value.models.length)
  );
}

function providerConfig(value: z.output<z.ZodObject<typeof configFields>>): boolean {
  if (value.preset) {
    return (
      curatedInferenceSchema.safeParse(value.baseUrl).success &&
      curatedModelIdSchema.safeParse(value.model).success &&
      !value.protocol &&
      !value.models &&
      !value.imageModels &&
      (!value.modelLimits || new Set(value.modelLimits.map((m) => m.id)).size === value.modelLimits.length)
    );
  }
  return baseUrl.safeParse(value.baseUrl).success && !value.modelLimits;
}
const curatedSlug = /^preset-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const customConfigSchema = z
  .strictObject(configFields)
  .refine((value) => !!value.preset || budget(value), { path: ["maxOutputTokens"] })
  .refine(providerConfig, { path: ["baseUrl"] });
function noSecretFields(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(noSecretFields);
  if (value && typeof value === "object")
    return Object.entries(value).every(
      ([key, item]) =>
        !/^(api[-_]?key|key|token|access|refresh|password|authorization|credentials?|secret)$/i.test(key) &&
        noSecretFields(item),
    );
  return true;
}
export const openaiSettingsSchema = z
  .strictObject({ model: model.optional(), enabledModels: modelIdList.optional() })
  .refine(noSecretFields);
export const chatgptSettingsSchema = z.strictObject({ enabledModels: modelIdList.optional() });
export const customSettingsSchema = z
  .strictObject({
    ...configFields,
    preset: presetBindingSchema
      .extend({ workspaceId: z.string().refine(validWorkspaceId).optional() })
      .optional(),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(80),
  })
  .refine(budget)
  .refine(providerConfig)
  .refine((value) => curatedSlug.test(value.slug) === !!value.preset)
  .refine(noSecretFields);
export const providerSettingsSchema = z
  .strictObject({
    openai: openaiSettingsSchema,
    chatgpt: chatgptSettingsSchema.optional(),
    custom: z.array(customSettingsSchema).max(100),
  })
  .refine(noSecretFields)
  .refine(
    (value) =>
      new Set(value.custom.map((c) => c.name.toLowerCase())).size === value.custom.length &&
      new Set(value.custom.map((c) => c.slug)).size === value.custom.length,
  );
const credentialInput = { apiKey: z.string().max(16384).optional() };
export const providerSaveSchema = z.discriminatedUnion("provider", [
  z.strictObject({
    provider: z.literal("openai"),
    model: z.string().trim().max(200).optional(),
    ...credentialInput,
  }),
  z.strictObject({
    provider: z.literal("custom"),
    id: customProviderIdSchema.optional(),
    config: customConfigSchema,
    ...credentialInput,
  }),
]);
const metadata = {
  configured: z.boolean(),
  hint: z
    .string()
    .max(15)
    .regex(/^[\s\S]{3}…[\s\S]{4}$/u)
    .nullable(),
  storage: z.enum(["encrypted", "unprotected"]).nullable(),
  keyUnreadable: z.literal(true).optional(),
};
export const providerListSchema = z.strictObject({
  openai: z.strictObject({
    id: z.literal("openai"),
    model: model.optional(),
    enabledModels: modelIdList.optional(),
    ...metadata,
  }),
  chatgpt: z.strictObject({ id: z.literal("chatgpt"), enabledModels: modelIdList.optional() }),
  custom: z.array(
    z.strictObject({ ...configFields, slug: z.string(), id: customProviderIdSchema, ...metadata }),
  ),
  secureStorage: z.boolean(),
});
export const providerSaveResultSchema = z.strictObject({ status: z.literal("saved") });
export const providerRemoveSchema = z.strictObject({ id: providerIdSchema });
export const providerModelsEnableSchema = z
  .strictObject({
    providers: z
      .array(
        z.strictObject({
          id: z.union([z.literal("chatgpt"), providerIdSchema]),
          models: modelIdList.nullable(),
        }),
      )
      .max(102),
    defaultModel: modelReferenceSchema.nullable().optional(),
  })
  .refine(({ providers, defaultModel }) => providers.length > 0 || defaultModel !== undefined);
export type ProviderModelsEnable = z.infer<typeof providerModelsEnableSchema>;
export type ProviderList = z.infer<typeof providerListSchema>;
export type ProviderSave = z.input<typeof providerSaveSchema>;
export type ProviderRemove = z.infer<typeof providerRemoveSchema>;

export function offeredModels(
  models: readonly ProviderCatalog["models"][number][],
  enabled: readonly string[] | undefined,
) {
  return enabled ? models.filter((model) => enabled.includes(model.id)) : [...models];
}
