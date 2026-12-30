import { z } from "zod";

const responseSchema = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      context_length: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullish(),
    }),
  ),
});

/** The context that Ollama loaded each running model with, by every name a request may use for the model. */
export async function runningOllamaModels(
  baseUrl: string,
  options: { key?: string | undefined; signal: AbortSignal; fetch?: typeof fetch | undefined },
): Promise<Map<string, number>> {
  const response = await (options.fetch ?? fetch)(`${new URL(baseUrl).origin}/api/ps`, {
    signal: options.signal,
    redirect: "error",
    headers: options.key ? { Authorization: `Bearer ${options.key}` } : {},
  });
  if (!response.ok) throw Error(`Ollama answered ${response.status}`);
  const windows = new Map<string, number>();
  for (const { name, context_length } of responseSchema.parse(await response.json()).models) {
    // Speech models report 0.
    if (!context_length) continue;
    windows.set(name, context_length);
    // Ollama adds the tag `latest` to a name that has none.
    if (name.endsWith(":latest")) windows.set(name.slice(0, -":latest".length), context_length);
  }
  return windows;
}
