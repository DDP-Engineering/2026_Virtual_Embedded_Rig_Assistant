// REQ-FUNC-bc5072f7 REQ-DATA-c4be21a4
import { monotonicFactory } from "ulid";
import type { LlmEvent, LlmGateway, LlmRequest } from "../llm/gateway.js";
import type { DiagnosticEvent } from "./events.js";

/**
 * The gateway with one start and one end event per model request, under a new request id. The events carry
 * the model reference, sizes, timings and the outcome; never the system prompt, messages or reply text.
 * Observer errors are ignored, so a request never fails because of them.
 */
export function observeGateway(
  gateway: LlmGateway,
  observe: (event: DiagnosticEvent) => void,
  options: { now?: () => number; id?: () => string } = {},
): LlmGateway {
  const now = options.now ?? (() => performance.now());
  const nextId = options.id ?? monotonicFactory();
  const tell = (event: DiagnosticEvent) => {
    try {
      observe(event);
    } catch {}
  };
  async function* stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    const requestId = nextId();
    const started = now();
    const session = request.sessionId ? { sessionId: request.sessionId } : {};
    tell({
      type: "model.request.started",
      ...session,
      requestId,
      data: { model: request.model, messages: request.messages.length, tools: request.tools.length },
    });
    let firstEventMs: number | undefined;
    let outcome = "cancelled";
    const data: Record<string, string | number | boolean | null | undefined> = {};
    try {
      for await (const event of gateway.stream(request)) {
        firstEventMs ??= Math.round(now() - started);
        if (event.type === "done") {
          outcome = "done";
          const message = event.message;
          data.stopReason = message.stopReason;
          data.inputTokens = message.usage?.input;
          data.outputTokens = message.usage?.output;
          data.toolCalls = message.content.filter((part) => part.type === "toolCall").length;
          data.textChars = message.content.reduce(
            (total, part) => total + (part.type === "text" ? part.text.length : 0),
            0,
          );
        } else if (event.type === "error") {
          outcome = event.aborted ? "aborted" : "error";
          data.errorCode = event.error.code;
          data.messageKey = event.error.messageKey;
        }
        yield event;
      }
    } catch (error) {
      outcome = "thrown";
      data.errorCode = (error as { code?: unknown } | undefined)?.code?.toString().slice(0, 64) ?? "THROWN";
      throw error;
    } finally {
      tell({
        type: "model.request.ended",
        ...session,
        requestId,
        data: { ...data, outcome, durationMs: Math.round(now() - started), firstEventMs },
      });
    }
  }
  return new Proxy(gateway, {
    get(target, property, receiver) {
      if (property === "stream") return stream;
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
