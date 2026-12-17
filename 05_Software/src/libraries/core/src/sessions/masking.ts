import type { Message } from "@earendil-works/pi-ai";
import { documentSearchMetadataSchema, type ModelCapabilities } from "@vera/shared";
import { z } from "zod";
import { type ContextInput, ContextPolicy } from "../agent/context.js";
import { mapProviderError } from "../llm/errors.js";
import type { LlmEvent } from "../llm/gateway.js";
import { scrubAssistantMessage } from "../llm/message-scrub.js";
import { createStreamScrubber } from "../llm/stream-scrub.js";
import type { ToolDefinition } from "../tools/context.js";
import { isMemoryTool } from "../tools/memory.js";
import { capToolResult, programToolNames } from "../tools/registry.js";

/** Project arbitrary tool data while retaining enclosing protocol fields. */
export function maskValue(value: unknown, scrub: (text: string) => string): unknown {
  return typeof value === "string"
    ? scrub(value)
    : Array.isArray(value)
      ? value.map((item) => maskValue(item, scrub))
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [scrub(key), maskValue(item, scrub)]))
        : value;
}

const searchToolResult = z.looseObject(documentSearchMetadataSchema.shape);

function parseSearchToolResult(text: string) {
  try {
    return searchToolResult.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

function omitChangedCitation(before: unknown, after: unknown): boolean {
  if (
    !before ||
    typeof before !== "object" ||
    !("citation" in before) ||
    typeof before.citation !== "string" ||
    !after ||
    typeof after !== "object" ||
    !("citation" in after)
  )
    return false;
  if ("ref" in before && "ref" in after && before.ref === after.ref && before.citation === after.citation)
    return false;
  delete after.citation;
  return true;
}

/** Extract validated search-time metadata before the renderer masks the summary text. */
export function documentSearchToolMetadata(text: string) {
  const result = parseSearchToolResult(text);
  return result && { coverage: result.coverage, usage: result.usage };
}

/** Redact tool data while keeping the search coverage and usage protocol readable to the model. */
export function maskToolOutput(
  name: string,
  text: string,
  scrub: (text: string) => string,
  limit = 32_000,
  mask?: ToolDefinition["mask"],
): string {
  if (mask) return mask(text, scrub, limit);
  const result = name === "search_docs" ? parseSearchToolResult(text) : undefined;
  if (!result) {
    const masked = scrub(text);
    if (name === "read_doc" && masked !== text) {
      try {
        const projected: unknown = JSON.parse(masked);
        if (omitChangedCitation(JSON.parse(text), projected)) return JSON.stringify(projected);
      } catch {
        // A non-structured tool error still goes through ordinary masking.
      }
    }
    if (
      masked.length > limit &&
      (name === "read" ||
        name === "terminal_read" ||
        name === "parse_log" ||
        name === "decode_register" ||
        name === "web_search" ||
        name === "web_read" ||
        programToolNames.includes(name))
    ) {
      try {
        return capToolResult(JSON.parse(masked), [], limit, name).text;
      } catch {
        // Older tool messages can contain unstructured text.
      }
    }
    return masked;
  }
  const { coverage, usage, ...rest } = result;
  const masked = maskValue(rest, scrub) as Record<string, unknown>;
  if (Array.isArray(rest.results) && Array.isArray(masked.results)) {
    for (const [index, hit] of rest.results.entries()) omitChangedCitation(hit, masked.results[index]);
  }
  return capToolResult({ ...masked, coverage, usage }, [], limit).text;
}

/** Retained transcript messages are projected again at each model dispatch. */
export function maskMessages(
  messages: Message[],
  scrub: (text: string) => string,
  limit?: number,
  toolMask?: (name: string) => ToolDefinition["mask"],
  protect?: (text: string) => string,
): Message[] {
  return messages.map((message) => {
    if (message.role === "assistant") {
      const projection = scrubAssistantMessage(message, scrub, message.timestamp);
      if (!protect) return projection;
      return {
        ...projection,
        content: projection.content.map((part) =>
          part.type === "toolCall" && isMemoryTool(part.name)
            ? { ...part, arguments: maskValue(part.arguments, protect) as typeof part.arguments }
            : part,
        ),
      };
    }
    if (message.role === "system")
      return {
        ...message,
        content:
          typeof message.content === "string"
            ? scrub(message.content)
            : message.content.map((part) => ({ ...part, text: scrub(part.text) })),
      };
    if (message.role === "toolResult")
      return {
        ...message,
        content: message.content.map((part) =>
          part.type === "text"
            ? {
                ...part,
                text: maskToolOutput(message.toolName, part.text, scrub, limit, toolMask?.(message.toolName)),
              }
            : part,
        ),
      };
    return {
      ...message,
      content:
        typeof message.content === "string"
          ? scrub(message.content)
          : message.content.map((part) =>
              part.type === "text" ? { ...part, text: scrub(part.text) } : part,
            ),
    };
  });
}

/** Count and compact the same live projection that can leave the session. */
export class MaskingContextPolicy extends ContextPolicy {
  /**
   * `masker` returns the scrub of the live masking choice. It is called once per preparation, which is
   * synchronous, so the choice cannot change within it (REQ-NFR-ff6ac468).
   */
  constructor(
    private readonly policy: ContextPolicy,
    private readonly masker: () => (text: string) => string,
    private readonly toolLimit?: () => number,
    private readonly toolMask?: (name: string) => ToolDefinition["mask"],
    private readonly protect?: (text: string) => string,
  ) {
    super();
  }
  override prepare(
    input: ContextInput,
    capabilities: ModelCapabilities,
    reduce = true,
    _scrubAttachmentText?: (text: string) => string,
    scale?: number,
  ) {
    const scrub = this.masker();
    return this.policy.prepare(
      {
        ...input,
        messages: maskMessages(input.messages, scrub, this.toolLimit?.(), this.toolMask, this.protect),
      },
      capabilities,
      reduce,
      scrub,
      scale,
    );
  }
}

/** Apply the session policy to every provider, including local replay and test gateways. */
export async function* maskModelStream(
  source: AsyncIterable<LlmEvent>,
  enabled: () => boolean,
  secrets: () => readonly string[],
  scrub: (text: string) => string,
): AsyncIterable<LlmEvent> {
  const text = createStreamScrubber(secrets, scrub, enabled);
  const reasoning = createStreamScrubber(secrets, scrub, enabled);
  const tools = new Map<number, ReturnType<typeof createStreamScrubber>>();
  const output = (value: string) => (enabled() ? scrub(value) : value);
  // The text the scrubbers hold as a possible secret prefix, masked: released before every end of the stream.
  function* held(): Generator<LlmEvent> {
    const thought = reasoning.flush();
    if (thought) yield { type: "reasoning", delta: thought };
    const delta = text.flush();
    if (delta) yield { type: "text", delta };
    for (const [index, tool] of tools) {
      const delta = tool.flush();
      if (delta) yield { type: "tool", index, delta };
    }
  }
  try {
    for await (const event of source) {
      if (event.type === "text") {
        const delta = text.push(event.delta);
        if (delta) yield { ...event, delta };
      } else if (event.type === "reasoning") {
        const delta = reasoning.push(event.delta);
        if (delta) yield { type: "reasoning", delta };
      } else if (event.type === "tool") {
        let tool = tools.get(event.index);
        if (!tool) {
          tool = createStreamScrubber(secrets, scrub, enabled);
          tools.set(event.index, tool);
        }
        const delta = tool.push(event.delta);
        if (delta) yield { ...event, delta };
      } else {
        yield* held();
        if (event.type === "done")
          yield {
            ...event,
            message: scrubAssistantMessage(event.message, output, event.message.timestamp, true, scrub),
          };
        else
          yield {
            ...event,
            error: mapProviderError(event.error, scrub, ""),
            ...(event.partial
              ? {
                  partial: {
                    ...scrubAssistantMessage(event.partial, output, event.partial.timestamp, true, scrub),
                    ...(event.partial.errorMessage
                      ? { errorMessage: scrub(event.partial.errorMessage) }
                      : {}),
                  },
                }
              : {}),
          };
      }
    }
  } catch (error) {
    // A source that throws still releases the held tail, or the reply kept for "continue" loses it (C17).
    yield* held();
    yield { type: "error", error: mapProviderError(error, scrub, ""), aborted: false };
  }
}
