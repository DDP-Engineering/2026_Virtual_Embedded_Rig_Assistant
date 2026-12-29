import type { Model } from "@earendil-works/pi-ai";
import { modelReferenceSchema, reasoningOptionSchema } from "@vera/shared";
import { z } from "zod";

const entry = z.object({
  slug: z
    .string()
    .min(1)
    .max(200)
    .refine((id) => modelReferenceSchema.safeParse(`chatgpt/${id}`).success),
  display_name: z.string().min(1).max(200),
  visibility: z.string(),
  context_window: z.number().int().positive().safe(),
  max_output_tokens: z.number().int().positive().safe().optional().catch(undefined),
  supported_reasoning_levels: z
    .array(z.object({ effort: reasoningOptionSchema }))
    .max(16)
    .optional(),
  input_modalities: z.array(z.string()).max(16).optional(),
});
const catalog = z.object({ models: z.array(z.unknown()).max(1000) });
/** An entry that VERA cannot read is left out; a list without any readable entry is an error. */
export function parseChatGptCatalog(value: unknown, known: (id: string) => Model<string> | undefined) {
  const models = new Map<string, { model: Model<"openai-responses">; reasoningOptions: string[] }>();
  const listed = catalog.parse(value).models;
  const readable = listed.flatMap((item) => entry.safeParse(item).data ?? []);
  if (!readable.length) z.array(entry).parse(listed);
  for (const item of readable) {
    if (item.visibility !== "list") continue;
    const previous = known(item.slug);
    const options = [
      ...new Set(
        item.supported_reasoning_levels?.map((r) => r.effort).filter((effort) => effort !== "ultra") ?? [],
      ),
    ];
    const input = [
      ...new Set(item.input_modalities?.filter((m): m is "text" | "image" => m === "text" || m === "image")),
    ];
    models.set(item.slug, {
      reasoningOptions: options,
      model: {
        id: item.slug,
        name: item.display_name,
        api: "openai-responses",
        provider: "openai",
        baseUrl: "https://api.openai.com/v1",
        reasoning: options.length > 0,
        thinkingLevelMap: { off: null },
        compat: { supportsStrictMode: true },
        input: input.length ? input : ["text"],
        contextWindow: item.context_window,
        maxTokens: item.max_output_tokens ?? previous?.maxTokens ?? 16384,
        cost: previous?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      },
    });
  }
  return models;
}
