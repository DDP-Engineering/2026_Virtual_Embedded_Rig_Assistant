import type { Model } from "@earendil-works/pi-ai";
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek";
import { moonshotaiProvider } from "@earendil-works/pi-ai/providers/moonshotai";
import { zaiProvider } from "@earendil-works/pi-ai/providers/zai";

const deepSeekModels = deepseekProvider().getModels();
const moonshotModels = moonshotaiProvider().getModels();
const zaiModels = zaiProvider().getModels();

export const isMiniMaxPreset = (preset: string | undefined) =>
  preset === "minimax-api" || preset === "minimax-m-plan";

export const isZaiPreset = (preset: string | undefined) =>
  preset === "zai-api" || preset === "zai-coding-plan";

export function zaiCompletionsCompatibility(model: string) {
  const pinned = zaiModels.find(({ id }) => id === model) as Model<"openai-completions"> | undefined;
  return pinned?.compat;
}

export function miniMaxThinking(model: string, reasoning: string) {
  if (model === "MiniMax-M3") return { thinking: { type: reasoning === "on" ? "adaptive" : "disabled" } };
  return { output_config: { effort: reasoning } };
}

export function directCompletionsCompatibility(preset: string, model: string) {
  if (preset !== "deepseek" && preset !== "moonshot-ai") return;
  const models = preset === "deepseek" ? deepSeekModels : moonshotModels;
  const pinned = models.find(({ id }) => id === model) as Model<"openai-completions"> | undefined;
  return {
    ...pinned?.compat,
    // VERA applies explicit effort below the adapter and leaves the server default intact.
    supportsReasoningEffort: false,
    maxTokensField: preset === "deepseek" ? ("max_tokens" as const) : ("max_completion_tokens" as const),
  };
}

/**
 * Kimi For Coding's Anthropic Messages options, kept here: pi-ai 1.10 lists the service only as Chat Completions,
 * so its catalog no longer carries them. Values as pi-ai 1.1.0 shipped them for the messages endpoint.
 */
const kimiMessagesCompat: Readonly<Record<string, Model<"anthropic-messages">["compat"]>> = {
  "kimi-for-coding": { allowEmptySignature: true, forceAdaptiveThinking: true },
  k3: { allowEmptySignature: true, forceAdaptiveThinking: true },
  "k3-256k": { forceAdaptiveThinking: true },
  "kimi-for-coding-highspeed": { forceAdaptiveThinking: true },
};

export function kimiMessagesCompatibility(model: string) {
  return kimiMessagesCompat[model] ?? {};
}

/** Options documented by the hosted Chat Completions service. */
export function hostedCompletionsCompatibility(preset: string): Model<"openai-completions">["compat"] {
  switch (preset) {
    case "huggingface":
    case "nvidia":
    case "vercel-ai-gateway":
    case "fireworks":
      return { maxTokensField: "max_tokens" };
    case "together":
      return { maxTokensField: "max_tokens", supportsUsageInStreaming: false, thinkingFormat: "openai" };
    case "cerebras":
      return { maxTokensField: "max_completion_tokens", supportsUsageInStreaming: false };
    case "groq":
      return { maxTokensField: "max_completion_tokens" };
  }
}
