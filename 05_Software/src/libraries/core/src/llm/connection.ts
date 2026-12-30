import type { ProviderTestResult, ProviderTestStep } from "@vera/shared";
import { veraError } from "@vera/shared";
import { mapProviderError } from "./errors.js";
import type { LlmGateway } from "./gateway.js";

/** Room for a thinking model to reason before its short answer. */
const PROBE_OUTPUT_TOKENS = 4096;
const PROBE_OUTPUT_TOKENS_WITHOUT_REASONING = 256;

const echoParameters = {
  type: "object",
  properties: { text: { type: "string" } },
  required: ["text"],
  additionalProperties: false,
} as const;
function validEchoArguments(args: Record<string, unknown>): boolean {
  return (
    Object.keys(args).length === echoParameters.required.length &&
    echoParameters.required.every(
      (key) => Object.hasOwn(args, key) && typeof args[key] === echoParameters.properties[key].type,
    )
  );
}

export async function testConnection(
  gateway: LlmGateway,
  provider: string,
  model?: string,
  signal: AbortSignal = new AbortController().signal,
  now: () => number = Date.now,
  options: {
    reasoning?: "off" | "low" | "on";
    onStep?: ((step: ProviderTestStep) => void) | undefined;
  } = {},
): Promise<ProviderTestResult> {
  const steps: ProviderTestStep[] = [];
  const report = (...completed: ProviderTestStep[]) => {
    for (const step of completed) {
      steps.push(step);
      options.onStep?.(step);
    }
  };
  try {
    const catalog = await gateway.models(provider, signal, true);
    report({ step: "reachability", status: catalog.reachability });
  } catch (error) {
    report({ step: "reachability", status: "fail", error: mapProviderError(error, "") });
  }
  let reference: string;
  try {
    reference = `${provider}/${model ?? gateway.selectedModel(provider)}`;
    gateway.capabilities(reference);
  } catch (error) {
    report(
      { step: "authentication", status: "fail", error: mapProviderError(error, "") },
      { step: "tools", status: "skipped" },
      { step: "streaming", status: "skipped" },
    );
    return { steps };
  }
  for (const step of ["authentication", "tools", "streaming"] as const) {
    if (
      signal.aborted ||
      (step !== "authentication" && steps.find((s) => s.step === "authentication")?.status !== "pass")
    ) {
      report({ step, status: "skipped" });
      continue;
    }
    let deltas = 0;
    let passed = false;
    let error: ProviderTestStep["error"];
    try {
      for await (const event of gateway.stream({
        model: reference,
        system: "Connection test.",
        messages: [
          {
            role: "user",
            content:
              step === "tools"
                ? "Call the echo tool with text OK."
                : step === "streaming"
                  ? "Write this complete sentence: This connection test confirms that streamed responses arrive incrementally."
                  : "Reply with OK.",
            timestamp: now(),
          },
        ],
        tools:
          step === "tools"
            ? [
                {
                  name: "echo",
                  description: "Echo text",
                  parameters: echoParameters,
                },
              ]
            : [],
        signal,
        ...(options.reasoning ? { reasoning: options.reasoning } : {}),
        maxOutputTokens: Math.min(
          options.reasoning === "off" ? PROBE_OUTPUT_TOKENS_WITHOUT_REASONING : PROBE_OUTPUT_TOKENS,
          gateway.capabilities(reference).maxOutputTokens,
        ),
      })) {
        if (event.type === "text" && event.delta)
          deltas = event.sourceDeltas === undefined ? deltas + 1 : Math.max(deltas, event.sourceDeltas);
        if (event.type === "error") error = mapProviderError(event.error, "");
        if (event.type === "done") {
          const cut = event.message.stopReason === "length";
          passed =
            step === "tools"
              ? event.message.content.some(
                  (c) => c.type === "toolCall" && c.name === "echo" && validEchoArguments(c.arguments),
                )
              : step === "streaming"
                ? deltas > 1
                : cut ||
                  event.message.content.some(
                    (c) =>
                      (c.type === "text" && c.text.trim().length > 0) ||
                      (c.type === "thinking" && c.thinking.trim().length > 0),
                  );
          if (!passed && cut) error = { ...veraError("PROVIDER"), messageKey: "provider.emptyReply" };
        }
      }
    } catch (failure) {
      error = mapProviderError(failure, "");
    }
    report({
      step,
      status: passed && !error ? "pass" : "fail",
      ...(!passed || error ? { error: error ?? veraError("PROVIDER") } : {}),
    });
  }
  return { steps };
}
