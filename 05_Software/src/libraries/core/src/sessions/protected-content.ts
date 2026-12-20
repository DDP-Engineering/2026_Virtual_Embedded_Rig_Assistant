import type { Message } from "@earendil-works/pi-ai";
import { documentSearchMetadataSchema, type ModelCapabilities } from "@vera/shared";
import { z } from "zod";
import { type ContextInput, ContextPolicy } from "../agent/context.js";
import { mapProviderError } from "../llm/errors.js";
import type { LlmEvent } from "../llm/gateway.js";
import { isMemoryTool } from "../tools/memory.js";

/** Apply `scrub` to every string of arbitrary tool data, keys included, keeping its structure. */
export function scrubValue(value: unknown, scrub: (text: string) => string): unknown {
  return typeof value === "string"
    ? scrub(value)
    : Array.isArray(value)
      ? value.map((item) => scrubValue(item, scrub))
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [scrub(key), scrubValue(item, scrub)]),
          )
        : value;
}

const searchToolResult = z.looseObject(documentSearchMetadataSchema.shape);

/** The validated search-time coverage and usage of a `search_docs` result. */
export function documentSearchToolMetadata(text: string) {
  let result: z.infer<typeof searchToolResult> | undefined;
  try {
    result = searchToolResult.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
  return result && { coverage: result.coverage, usage: result.usage };
}

/** Scrubs the arguments of memory tool calls in assistant messages (REQ-SEC-589af804). */
export function protectMemoryArguments(messages: Message[], protect: (text: string) => string): Message[] {
  return messages.map((message) =>
    message.role === "assistant"
      ? {
          ...message,
          content: message.content.map((part) =>
            part.type === "toolCall" && isMemoryTool(part.name)
              ? { ...part, arguments: scrubValue(part.arguments, protect) as typeof part.arguments }
              : part,
          ),
        }
      : message,
  );
}

/** Counts and compacts the request the model receives, with memory tool arguments protected. */
export class MemoryProtectingContextPolicy extends ContextPolicy {
  constructor(
    private readonly policy: ContextPolicy,
    private readonly protect: (text: string) => string,
  ) {
    super();
  }
  override prepare(
    input: ContextInput,
    capabilities: ModelCapabilities,
    reduce = true,
    scrubAttachmentText?: (text: string) => string,
    scale?: number,
  ) {
    return this.policy.prepare(
      { ...input, messages: protectMemoryArguments(input.messages, this.protect) },
      capabilities,
      reduce,
      scrubAttachmentText,
      scale,
    );
  }
}

/** Scrubs stored secrets from the provider errors of a model stream; model output passes unchanged. */
export async function* scrubModelErrors(
  source: AsyncIterable<LlmEvent>,
  scrub: (text: string) => string,
): AsyncIterable<LlmEvent> {
  try {
    for await (const event of source) {
      if (event.type === "done" && event.message.errorMessage)
        yield { ...event, message: { ...event.message, errorMessage: scrub(event.message.errorMessage) } };
      else if (event.type === "error")
        yield {
          ...event,
          error: mapProviderError(event.error, scrub, ""),
          ...(event.partial?.errorMessage
            ? { partial: { ...event.partial, errorMessage: scrub(event.partial.errorMessage) } }
            : {}),
        };
      else yield event;
    }
  } catch (error) {
    yield { type: "error", error: mapProviderError(error, scrub, ""), aborted: false };
  }
}
