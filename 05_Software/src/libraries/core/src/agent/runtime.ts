// Derived from BenchPilot's gateway loop: contiguous parallel reads, ordered writes and source-order results.
import type {
  AssistantMessage,
  ImageContent,
  Message,
  ToolCall,
  ToolResultMessage,
} from "@earendil-works/pi-ai";
import {
  acceptsImages,
  advancedSettings,
  type CompactionReason,
  type ModelCapabilities,
  networkFailure,
  providerOffline,
  providerRetryAfterSchema,
  type VeraError,
  veraError,
  veraErrorSchema,
} from "@vera/shared";
import { ContextCompactor, type SummarizeHistory } from "./compaction.js";
import { contextBreakdown } from "./context-breakdown.js";
import type { UserImageMessage } from "./message-images.js";
import { nextStepsInstruction, nextStepsStream, readNextSteps } from "./next-steps.js";
import { toolSpecs } from "./tool.js";
import { discoveryName, eligibleTool, turnToolOffers } from "./tool-offers.js";
import type {
  AgentRuntime,
  CompactionOutcome,
  RuntimeEvent,
  RuntimeHost,
  RuntimeInit,
  RuntimeInput,
  StopReason,
} from "./types.js";

function providerErrorEvent(error: VeraError, limit = false): Extract<RuntimeEvent, { type: "error" }> {
  const retryAfter =
    error.messageKey === "provider.rateLimit"
      ? providerRetryAfterSchema.safeParse(error.params?.retryAfter).data
      : undefined;
  const seconds = error.params?.reason === "timeout" ? error.params.seconds : undefined;
  // The provider's own reason, so "Provider error:" says what failed.
  const message =
    error.messageKey === "provider.failure" && typeof error.params?.message === "string"
      ? error.params.message.trim().slice(0, 600)
      : "";
  return {
    type: "error",
    code: limit ? "CONTEXT_LIMIT" : error.code,
    messageKey: limit ? "context.budget_exceeded" : error.messageKey,
    // Authentication and setup need a settings change before the request can be sent again.
    retryable:
      !limit &&
      !["provider.auth", "provider.noModel", "provider.modelUnavailable", "provider.signedOut"].includes(
        error.messageKey,
      ),
    ...(retryAfter ? { retryAfter } : {}),
    ...(typeof seconds === "number" ? { params: { seconds } } : message ? { params: { message } } : {}),
  };
}

export function zeroUsage(): AssistantMessage["usage"] {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}
/** The instruction of the final request after a turn reaches its tool-call limit (REQ-FUNC-0a886b84). */
const TOOL_LIMIT_SUMMARY =
  "This turn reached its tool-call limit, so no tools are available now. Do not call tools. In two or three sentences, tell the user what you completed and what remains, so they can continue in their next message.";

/** Sent with a view_image result whose pixels are no longer attached to the request. */
export const IMAGE_NOT_ATTACHED = "[The image is no longer attached. Call view_image again to see it.]";

/**
 * A caught value as a log line: an Error's stack, otherwise the value's JSON. A VERA error is a plain
 * object, which String() turned into "[object Object]" and so hid its code.
 */
export function errorText(error: unknown): string {
  if (error instanceof Error) return error.stack ?? error.message;
  if (typeof error === "object" && error !== null)
    try {
      return JSON.stringify(error);
    } catch {
      /* A value JSON cannot hold falls back to its string form. */
    }
  return String(error);
}

export function toolResult(
  call: ToolCall,
  text: string,
  isError: boolean,
  timestamp: number,
): ToolResultMessage {
  return {
    role: "toolResult",
    toolCallId: call.id,
    toolName: call.name,
    content: [{ type: "text", text }],
    isError,
    timestamp,
  };
}
/**
 * Interrupted calls are repaired only in the request view; persisted messages remain verbatim. `clone`
 * off shares the stored messages, for a caller that only reads them (V1: the copy cost grew per step).
 */
export function buildContext(
  stored: Message[],
  _now: number,
  currentStart = stored.length,
  clone = true,
): Message[] {
  const copy = <T>(value: T): T => (clone ? structuredClone(value) : value);
  const out: Message[] = [];
  for (let i = 0; i < stored.length; i++) {
    const m = stored[i];
    if (!m) continue;
    if (i < currentStart && m.role === "user" && out.at(-1)?.role === "toolResult") {
      const last = out.findLast((x): x is AssistantMessage => x.role === "assistant");
      out.push({
        role: "assistant",
        content: [{ type: "text", text: "(Previous turn interrupted before reply.)" }],
        api: last?.api ?? "replay",
        provider: last?.provider ?? "replay",
        model: last?.model ?? "replay",
        usage: zeroUsage(),
        stopReason: "stop",
        timestamp: m.timestamp,
      });
    }
    out.push(copy(m));
    if (m.role !== "assistant") continue;
    const calls = m.content.filter((c): c is ToolCall => c.type === "toolCall");
    const answered = new Set<string>();
    while (stored[i + 1]?.role === "toolResult") {
      const result = stored[++i] as ToolResultMessage;
      answered.add(result.toolCallId);
      out.push(copy(result));
    }
    for (const call of calls)
      if (!answered.has(call.id))
        // Stable derived repairs keep unchanged history reusable by the compaction cache.
        out.push(toolResult(call, "Interrupted: call outcome unresolved.", true, m.timestamp));
  }
  return out;
}
/**
 * The model's copy of a user message. With `localTime` (Environment context on, REQ-FUNC-ccb22310) it starts
 * with the local time of its send timestamp; the stored transcript keeps that text, the event keeps the user's.
 */
function userMessage(message: RuntimeInput, localTime?: (timestamp: number) => string): UserImageMessage {
  const content = message.parentSessionId
    ? `Parent agent instruction (${message.parentSessionId}):\n${message.text}`
    : message.text;
  return {
    role: "user",
    content: localTime ? `${localTime(message.timestamp)}\n${content}` : content,
    ...(message.images?.length && { images: [...message.images] }),
    timestamp: message.timestamp,
  };
}

/** How long a tool that does not change anything may keep running after Stop before the turn ends without it. */
export const TOOL_ABORT_GRACE_MS = 2000;

/**
 * Settles with `work`, or rejects `graceMs` after `signal` aborts when `work` ignores it. The abandoned
 * work keeps running unobserved; its late outcome is discarded.
 */
export function untilAbandoned<T>(work: Promise<T>, signal: AbortSignal, graceMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abandon = () => {
      timer = setTimeout(() => reject(Error("Aborted.")), graceMs);
    };
    if (signal.aborted) abandon();
    else signal.addEventListener("abort", abandon, { once: true });
    work.then(resolve, reject).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abandon);
    });
  });
}

/**
 * The last cut of a result no tool shaped (plugin and external tools): its start and its end around a
 * marker, within `limit` characters, because a build or test log reports its errors and summary last.
 */
export function cutMiddle(text: string, limit: number): string {
  const marker = (omitted: number) =>
    `\n[truncated: tool result limit; ${omitted} characters omitted here]\n`;
  // The longest marker this text can need, so the result never exceeds the limit.
  const room = Math.max(0, limit - marker(text.length).length);
  const head = text.slice(0, Math.ceil(room / 2)).replace(/[\uD800-\uDBFF]$/, "");
  const tail = text.slice(text.length - Math.floor(room / 2)).replace(/^[\uDC00-\uDFFF]/, "");
  return `${head}${marker(text.length - head.length - tail.length)}${tail}`;
}

export class ReferenceRuntime implements AgentRuntime {
  private init: RuntimeInit | undefined;
  private transcript: Message[] = [];
  private controller: AbortController | undefined;
  private compactor = new ContextCompactor();
  /** Consumption reported during the latest turn, continued by a background compaction. */
  private lastTotals = { inputTokens: 0, outputTokens: 0 };
  /** Set when the current turn stopped at its tool-call limit (REQ-FUNC-0a886b84). */
  private toolCallLimit = false;
  /** The model stopped at its output-length limit, so the answer is cut short. */
  private outputLimit = false;
  private readonly listeners = new Set<(event: RuntimeEvent) => void>();
  constructor(private readonly host: RuntimeHost) {}
  start(init: RuntimeInit): void {
    if (this.controller) throw veraError("BUSY");
    toolSpecs(init.tools); // Fail unsupported schemas before accepting state.
    if (
      init.maxToolCallsPerTurn !== undefined &&
      (!Number.isSafeInteger(init.maxToolCallsPerTurn) || init.maxToolCallsPerTurn <= 0)
    )
      throw veraError("INVALID");
    this.init = { ...init, tools: [...init.tools] };
    this.compactor = init.contextCompactor ?? new ContextCompactor();
    this.transcript = structuredClone(init.messages);
  }
  messages(): Message[] {
    return structuredClone(this.transcript);
  }
  onEvent(listener: (event: RuntimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private emit(event: RuntimeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(structuredClone(event));
      } catch {
        /* An observer cannot strand a running turn. */
      }
    }
  }
  /**
   * Gives every tool call of a reply an identity of its own before anything uses it. Some servers number
   * calls per reply (`functions.read:0`), repeat one or send none; the identity keys the stored call, its
   * events and its run, so a repeat ended the turn with an internal error and Retry failed the same way.
   * A provider's unique identity is never changed: ChatGPT pairs it with the reply's reasoning.
   */
  private uniqueCallIds(reply: AssistantMessage): void {
    const seen = new Set<string>();
    for (const part of reply.content) {
      if (part.type !== "toolCall") continue;
      if (!part.id || seen.has(part.id) || this.host.toolCallIdTaken?.(part.id)) {
        const original = part.id;
        part.id = `${part.id || "call"}_${this.host.nextId()}`;
        this.report("Tool call identity replaced", `${JSON.stringify(original)} -> ${part.id}`);
      }
      seen.add(part.id);
    }
  }
  /** The host log is the only place a swallowed exception is kept; a failing logger cannot change the turn. */
  private report(where: string, error: unknown): void {
    try {
      this.host.log?.(`${where}: ${errorText(error)}`);
    } catch {
      /* Logging is best effort. */
    }
  }
  abort(): void {
    this.controller?.abort();
  }
  async send(text: string, images?: string[], parentSessionId?: string): Promise<{ stopReason: StopReason }> {
    if (this.controller) throw veraError("BUSY");
    const init = this.init;
    if (!init) throw veraError("INVALID");
    const controller = new AbortController();
    this.controller = controller;
    const identity = init.requestIdentity;
    delete init.requestIdentity;
    const turnId = identity?.turnId ?? this.host.nextId();
    const messageId = identity?.messageId ?? this.host.nextId();
    const currentStart = this.transcript.length;
    const recovered = new Set(this.host.steering?.().map((message) => message.messageId));
    const source = parentSessionId ? { parentSessionId } : {};
    const prompt = userMessage(
      { text, ...source, ...(images && { images }), timestamp: this.host.now() },
      init.localTime,
    );
    this.transcript.push(prompt);
    this.emit({
      type: "message.user",
      messageId,
      text,
      ...source,
      ...(prompt.images && { images: prompt.images }),
      timestamp: prompt.timestamp,
    });
    this.emit({ type: "turn.started", turnId });
    let stopReason: StopReason = "error";
    this.toolCallLimit = false;
    this.outputLimit = false;
    try {
      stopReason = await this.run(init, controller.signal, currentStart, recovered, messageId);
    } catch (error) {
      stopReason = controller.signal.aborted ? "aborted" : "error";
      if (stopReason === "error") {
        this.report("Agent turn failed", error);
        const providerError = veraErrorSchema.safeParse(error);
        this.emit(
          providerError.success &&
            (providerError.data.messageKey.startsWith("provider.") || providerError.data.code === "PROVIDER")
            ? providerErrorEvent(providerError.data)
            : providerError.success && providerError.data.code === "NOT_FOUND"
              ? // The session's provider or model was removed from Settings.
                {
                  type: "error",
                  code: "NOT_FOUND",
                  messageKey: "provider.modelUnavailable",
                  retryable: false,
                }
              : networkFailure(error)
                ? { type: "error", code: "OFFLINE", messageKey: providerOffline.messageKey, retryable: true }
                : { type: "error", code: "INTERNAL", messageKey: "errors.INTERNAL", retryable: false },
        );
      }
    } finally {
      this.emit({
        type: "turn.done",
        turnId,
        stopReason,
        ...(stopReason === "limit" && this.toolCallLimit
          ? { limit: "toolCalls" as const }
          : stopReason === "limit" && this.outputLimit
            ? { limit: "output" as const }
            : {}),
      });
      this.controller = undefined;
    }
    return { stopReason };
  }
  /** One summary model call: no tools, the summary budget, usage reported as running. */
  private summarizer(
    init: RuntimeInit,
    signal: AbortSignal,
    totals: () => { inputTokens: number; outputTokens: number },
    addUsage: (message: AssistantMessage) => void,
  ): SummarizeHistory {
    return async (input, summaryView) => {
      const { messages: summaryMessages, fits: _, rawTokens: _raw, ...summaryBudget } = summaryView;
      this.emit({
        type: "usage.updated",
        ...totals(),
        ...summaryBudget,
        compactionStatus: "running",
        requestViewTokens: summaryView.contextTokens,
      });
      signal.throwIfAborted();
      let summary: AssistantMessage | undefined;
      try {
        for await (const event of this.host.gateway.stream({
          model: init.model,
          system: input.system,
          tools: input.tools,
          messages: summaryMessages,
          signal,
          maxOutputTokens: summaryView.reservedOutputTokens,
        })) {
          if (event.type === "error") {
            summary = event.partial ?? summary;
            return undefined;
          }
          if (event.type === "done") summary = event.message;
        }
        return summary;
      } finally {
        if (summary) addUsage(summary);
      }
    };
  }
  /** Hand an adopted summary to the session owner for its durable record (REQ-DATA-d9ca38e5). */
  private recordCompaction(): boolean {
    const record = this.compactor.takeRecord();
    if (record) this.emit({ type: "context.compacted", ...record });
    return !!record;
  }
  /**
   * After a turn, compact the finished conversation in the background when it is above the trigger;
   * the next request waits for it (REQ-FUNC-99acfc19). Below the trigger it makes no model call.
   * `force` makes one summary pass regardless of the trigger (Compact now, REQ-FUNC-eeaf29bd).
   */
  async compact(
    transcript?: Message[],
    force = false,
    explain?: (reason: CompactionReason) => void,
  ): Promise<CompactionOutcome> {
    const init = this.init;
    if (!init || this.controller) return "none";
    const totals = { ...this.lastTotals };
    let outcome: CompactionOutcome = "none";
    await this.compactor.background(async (signal) => {
      // A provider failure before the summary leaves this outcome; `background` swallows the error itself.
      outcome = "failed";
      await this.host.gateway.prepareModel?.(init.model, signal);
      signal.throwIfAborted();
      const capabilities = this.host.gateway.capabilities(init.model);
      const messages = buildContext(transcript ?? this.transcript, this.host.now());
      let started = false;
      const view = await this.compactor.prepare(
        {
          system: init.systemPrompt,
          tools: toolSpecs(init.tools.filter((tool) => !tool.requiresImages || acceptsImages(capabilities))),
          messages,
        },
        capabilities,
        init.contextPolicy,
        (input, summaryView) => {
          started = true;
          return this.summarizer(
            init,
            signal,
            () => totals,
            (message) => {
              totals.inputTokens += message.usage.input + message.usage.cacheRead + message.usage.cacheWrite;
              totals.outputTokens += message.usage.output;
            },
          )(input, summaryView);
        },
        messages.length,
        this.compactor.scale(init.model),
        true,
        force,
        explain,
      );
      if (!started) {
        outcome = view.compactionStatus === "unavailable" ? "unavailable" : "none";
        return;
      }
      // A completed summary is recorded only when the compaction was not stopped.
      if (!signal.aborted) this.recordCompaction();
      else this.compactor.takeRecord();
      const { messages: _messages, fits: _fits, rawTokens: _raw, ...budget } = view;
      const status = signal.aborted ? "failed" : view.compactionStatus;
      outcome = status === "completed" || status === "unavailable" ? status : "failed";
      this.emit({ type: "usage.updated", ...totals, ...budget, compactionStatus: status });
    });
    return outcome;
  }
  private async run(
    init: RuntimeInit,
    signal: AbortSignal,
    currentStart: number,
    recovered: Set<string>,
    initialPromptId: string,
  ): Promise<StopReason> {
    let callsUsed = 0;
    // Whether this turn has shown the user any text or tool work; a turn that ends with neither says so.
    let answered = false;
    const maxCalls = init.maxToolCallsPerTurn ?? advancedSettings.toolCallsPerTurn.default;
    const maxImages = init.maxImagesPerStep ?? advancedSettings.imagesPerMessage.default;
    // After the tool-call limit, one last request without tools lets the model say what is done and what remains.
    let summarizing = false;
    const baseSystem = init.suggestNextSteps
      ? `${init.systemPrompt}\n\n${nextStepsInstruction}`
      : init.systemPrompt;
    const system = () => (summarizing ? `${baseSystem}\n\n${TOOL_LIMIT_SUMMARY}` : baseSystem);
    let inputTokens = 0;
    let outputTokens = 0;
    let promptIds = [initialPromptId];
    let firstRequest = true;
    let summaryFailed = false;
    this.lastTotals = { inputTokens: 0, outputTokens: 0 };
    const addUsage = (message: AssistantMessage) => {
      inputTokens += message.usage.input + message.usage.cacheRead + message.usage.cacheWrite;
      outputTokens += message.usage.output;
      this.lastTotals = { inputTokens, outputTokens };
    };
    // Keep pixels for model continuations in this turn, outside replay and persistence.
    const resultImages = new Map<ToolResultMessage, ImageContent>();
    const withResultImages = (message: Message): Message => {
      if (message.role !== "toolResult") return message;
      const image = resultImages.get(message);
      if (image) return { ...message, content: [...message.content, image] };
      // A viewed image whose pixels are no longer sent (an earlier turn, or more images since) says so:
      // with only its path, a model answered that it could no longer see it instead of viewing it again.
      return message.toolName === "view_image" && !message.isError
        ? { ...message, content: [...message.content, { type: "text", text: IMAGE_NOT_ATTACHED }] }
        : message;
    };
    const turnOffer = turnToolOffers(init.tools, init.compactToolOffers ?? false);
    const toolsFor = (capabilities: ModelCapabilities) => (summarizing ? [] : turnOffer(capabilities));
    const delivered = new Set<string>();
    const recoveredPositions = new Set<number>();
    const toUser = (message: RuntimeInput) => userMessage(message, init.localTime);
    const pending = () =>
      (this.host.steering?.() ?? []).filter((message) => !delivered.has(message.messageId));
    for (;;) {
      if (signal.aborted) return "aborted";
      await this.host.gateway.prepareModel?.(init.model, signal);
      signal.throwIfAborted();
      const capabilities = this.host.gateway.capabilities(init.model);
      // The summary request admits no queued messages; they start the next turn.
      let queued = summarizing ? [] : pending();
      // Recovered queue precedes the new instruction in the provider view. The full
      // durable transcript retains its original event/message arrival records.
      const prior = queued.filter((message) => recovered.has(message.messageId));
      const requestMessages = [
        ...this.transcript.slice(0, currentStart),
        ...this.transcript.filter((_, index) => recoveredPositions.has(index)),
        ...prior.map(toUser),
        ...this.transcript.filter((_, index) => index >= currentStart && !recoveredPositions.has(index)),
        ...queued.filter((message) => !recovered.has(message.messageId)).map(toUser),
      ];
      // The views below only read the messages, and every count copies what it keeps, so the history is
      // not copied here (V1).
      const historicalEnd = buildContext(
        this.transcript.slice(0, currentStart),
        this.host.now(),
        currentStart,
        false,
      ).length;
      const scale = this.compactor.scale(init.model);
      const compactionTools = toolsFor(capabilities);
      const compacted = await this.compactor.prepare(
        {
          system: system(),
          tools: toolSpecs(compactionTools),
          messages: buildContext(requestMessages.map(withResultImages), this.host.now(), currentStart, false),
        },
        capabilities,
        init.contextPolicy,
        summaryFailed
          ? undefined
          : this.summarizer(init, signal, () => ({ inputTokens, outputTokens }), addUsage),
        historicalEnd,
        scale,
      );
      summaryFailed ||= compacted.compactionStatus === "failed";
      this.recordCompaction();
      // Messages admitted during an awaited historical summary join the next normal
      // request too. Recheck M1 once, without another compaction attempt.
      const included = new Set(queued.map((message) => message.messageId));
      const arrivals = summarizing ? [] : pending().filter((message) => !included.has(message.messageId));
      queued = [...queued, ...arrivals];
      // The summary is itself a model dispatch; resolve capabilities again for the normal call.
      const currentCapabilities = this.host.gateway.capabilities(init.model);
      const offered = toolsFor(currentCapabilities);
      const tools = toolSpecs(offered);
      const offeredByName = new Map(offered.map((tool) => [tool.name, tool]));
      const dropped = new Set<string>();
      const availableForRequest = (name: string) => {
        const tool = offeredByName.get(name);
        if (!tool || dropped.has(name)) return false;
        if (tool.available?.() === false) {
          dropped.add(name);
          return false;
        }
        return true;
      };
      // The compaction view already measured this request when nothing arrived and the offer and the
      // capabilities are unchanged; measuring it again cost a copy and a count of the whole history (V1).
      const unchanged =
        compacted.fits &&
        !arrivals.length &&
        offered.length === compactionTools.length &&
        offered.every((tool, index) => tool.name === compactionTools[index]?.name) &&
        JSON.stringify(currentCapabilities) === JSON.stringify(capabilities);
      const view = unchanged
        ? compacted
        : {
            ...init.contextPolicy.prepare(
              {
                system: system(),
                tools,
                messages: [...compacted.messages, ...arrivals.map(toUser)],
              },
              currentCapabilities,
              true,
              scale,
            ),
            compactionStatus: compacted.compactionStatus,
            requestViewTokens: 0,
          };
      view.requestViewTokens = view.contextTokens;
      const { messages, fits, rawTokens, ...measured } = view;
      // Measured once per chat request, on the view actually prepared (REQ-FUNC-d1ba52d3).
      const budget = {
        ...measured,
        breakdown: contextBreakdown(
          { system: system(), tools, messages },
          init.systemSections,
          view.contextTokens,
          acceptsImages(currentCapabilities),
        ),
      };
      if (signal.aborted || !fits)
        this.emit({ type: "usage.updated", inputTokens, outputTokens, ...budget, promptIds });
      if (signal.aborted) return "aborted";
      // The prompt viewer shows the request the breakdown describes, sent or refused (REQ-FUNC-66feb27c).
      this.host.requestPrepared?.({ system: system(), sections: init.systemSections, tools });
      // A summary that no longer fits ends the turn at its tool-call limit, without a context error.
      if (!fits && summarizing) return "limit";
      if (!fits) {
        if (firstRequest) this.transcript.splice(currentStart, 1);
        this.emit({
          type: "error",
          code: "CONTEXT_LIMIT",
          messageKey: "context.budget_exceeded",
          retryable: false,
          ...(firstRequest && { rejectedPrompt: true }),
        });
        return "limit";
      }
      if (queued.length) {
        for (const [index, message] of queued.entries())
          if (recovered.has(message.messageId)) recoveredPositions.add(this.transcript.length + index);
        this.transcript.push(...queued.map(toUser));
        for (const message of queued) delivered.add(message.messageId);
        // One durable transition persists the entire admitted batch and its markers.
        this.emit({ type: "message.delivered", messageIds: queued.map((message) => message.messageId) });
        promptIds = [
          ...(firstRequest ? [initialPromptId] : []),
          ...queued.map((message) => message.messageId),
        ];
      }
      firstRequest = false;
      this.emit({ type: "usage.updated", inputTokens, outputTokens, ...budget, promptIds });
      const messageId = this.host.nextId();
      let final: AssistantMessage | undefined;
      let invalidArguments: number[] = [];
      let usageRecorded = false;
      const reportUsage = (message: AssistantMessage | undefined) => {
        if (!message || usageRecorded) return;
        usageRecorded = true;
        addUsage(message);
        const reported = message.usage.input + message.usage.cacheRead + message.usage.cacheWrite;
        const calibration = budget.estimated
          ? this.compactor.calibrate(init.model, reported, rawTokens)
          : undefined;
        this.emit({
          type: "usage.updated",
          inputTokens,
          outputTokens,
          promptIds,
          ...(calibration && { calibration: { ...calibration } }),
        });
      };
      let streamed = "";
      const visibleDelta = init.suggestNextSteps ? nextStepsStream() : undefined;
      const retainPartial = (partial?: AssistantMessage) => {
        if (!streamed) return;
        const message: AssistantMessage = {
          ...(partial
            ? structuredClone(partial)
            : {
                role: "assistant",
                api: "runtime-partial",
                provider: init.model.split("/")[0] ?? "unknown",
                model: init.model,
                usage: zeroUsage(),
                timestamp: this.host.now(),
                stopReason: signal.aborted ? "aborted" : "error",
              }),
          content: [{ type: "text", text: streamed }],
          // The gateway leaves aborted and failed replies out of later requests; the text the user saw
          // must stay, or "continue" starts over.
          stopReason: "stop",
        };
        this.transcript.push(message);
        this.emit({ type: "message.done", messageId, text: streamed, message });
      };
      try {
        for await (const event of this.host.gateway.stream({
          model: init.model,
          system: system(),
          tools,
          ...(offered.some((tool) => tool.available) && { toolAvailable: availableForRequest }),
          messages,
          signal,
          maxOutputTokens: view.reservedOutputTokens,
        })) {
          if (event.type === "text") {
            const text = visibleDelta ? visibleDelta(event.delta) : event.delta;
            if (text) {
              streamed += text;
              this.emit({ type: "message.delta", messageId, text });
            }
          } else if (event.type === "tool")
            this.emit({ type: "tool.delta", messageId, index: event.index, text: event.delta });
          else if (event.type === "reasoning")
            this.emit({ type: "reasoning.delta", messageId, text: event.delta });
          else if (event.type === "done") {
            final = event.message;
            invalidArguments = event.invalidArguments ?? [];
          } else {
            retainPartial(event.partial);
            reportUsage(event.partial ?? final);
            if (signal.aborted || event.aborted) return "aborted";
            // A failed summary leaves the turn at its tool-call limit, not in error.
            if (summarizing) return "limit";
            const limit =
              event.error.code === "CONTEXT_LIMIT" ||
              (event.error.code === "PROVIDER" && event.error.params?.reason === "context");
            this.emit(providerErrorEvent(event.error, limit));
            return limit ? "limit" : "error";
          }
        }
      } catch (error) {
        retainPartial();
        reportUsage(final);
        if (signal.aborted) return "aborted";
        if (summarizing) return "limit";
        this.report("Model stream failed", error);
        // A provider that cannot be reached (an OAuth refresh before the stream) says so instead of failing vaguely.
        this.emit(
          networkFailure(error)
            ? { type: "error", code: "OFFLINE", messageKey: providerOffline.messageKey, retryable: true }
            : { type: "error", code: "PROVIDER", messageKey: "errors.PROVIDER", retryable: true },
        );
        return "error";
      }
      if (signal.aborted) {
        retainPartial(final);
        reportUsage(final);
        return "aborted";
      }
      if (!final) {
        retainPartial();
        if (summarizing) return "limit";
        this.emit({ type: "error", code: "PROVIDER", messageKey: "errors.PROVIDER", retryable: true });
        return "error";
      }
      this.uniqueCallIds(final);
      this.transcript.push(structuredClone(final));
      const reply = final.content
        .filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("");
      const calls = final.content.filter((c): c is ToolCall => c.type === "toolCall");
      const { text, nextSteps } = init.suggestNextSteps ? readNextSteps(reply) : { text: reply };
      if (text && !streamed) this.emit({ type: "message.delta", messageId, text });
      this.emit({
        type: "message.done",
        messageId,
        text,
        message: final,
        ...(nextSteps && final.stopReason === "stop" && !calls.length && (summarizing || !pending().length)
          ? { nextSteps }
          : {}),
      });
      reportUsage(final);
      if (text.trim() || calls.length) answered = true;
      if (summarizing) {
        for (const call of calls)
          this.transcript.push(
            toolResult(
              call,
              "Not executed: the tool-call limit for this turn was reached.",
              true,
              this.host.now(),
            ),
          );
        return "limit";
      }
      if (final.stopReason === "length" || final.stopReason === "error" || final.stopReason === "aborted") {
        // A call cut by the output limit says so: told only "incomplete", the model writes the same
        // oversized call again when the user continues.
        const reason =
          final.stopReason === "length"
            ? `Not executed: your reply reached the output limit of ${view.reservedOutputTokens} tokens before this tool call was complete. Split large content into several smaller calls (for example, write the first part, then append the rest with edit).`
            : "Not executed: incomplete model response.";
        // Only the call still being written when the limit hit (the reply's last block) was cut; an
        // earlier call is complete and is told why it did not run instead of being called cut (H4).
        const cut = final.content.at(-1);
        const complete = `Not executed: this tool call was complete, but your reply reached the output limit of ${view.reservedOutputTokens} tokens later on, so the turn stopped before running any tool call. Call it again when you continue.`;
        for (const call of calls)
          this.transcript.push(
            toolResult(
              call,
              final.stopReason === "length" && call !== cut ? complete : reason,
              true,
              this.host.now(),
            ),
          );
        if (final.stopReason === "length") this.outputLimit = true;
        return final.stopReason === "length" ? "limit" : final.stopReason;
      }
      if (!calls.length) {
        if (pending().length) continue;
        // A model that ends the turn without a word (only reasoning, or nothing) left the user no answer.
        if (!answered) {
          this.emit({ type: "error", code: "PROVIDER", messageKey: "provider.emptyReply", retryable: true });
          return "error";
        }
        return "end";
      }
      const results = new Map<string, ToolResultMessage>();
      // The arguments of these calls were parsed from text that was not whole JSON: a cut `write` would pass.
      const unparsed = new Set(invalidArguments.map((index) => final?.content[index]));
      let imagesInStep = 0;
      const runOne = async (call: ToolCall) => {
        if (signal.aborted) return;
        this.emit({ type: "tool.started", callId: call.id, name: call.name, args: call.arguments });
        const started = this.host.now();
        let output: string;
        let image: ImageContent | undefined;
        let failed = false;
        try {
          if (unparsed.has(call))
            throw Error(
              "Not executed: the arguments were not valid JSON (cut off, or a character not escaped). Send the call again with complete, valid JSON arguments.",
            );
          const tool = offeredByName.get(call.name);
          if (!tool)
            throw Error(
              // An eligible tool held back by the compact offer is one discovery step away.
              offeredByName.has(discoveryName) &&
                init.tools.some(
                  (entry) =>
                    entry.name === call.name &&
                    entry.name !== discoveryName &&
                    eligibleTool(entry, currentCapabilities),
                )
                ? `${call.name} is not offered in this step. Call ${discoveryName}, then call ${call.name} in the next step.`
                : "Unknown tool",
            );
          if (!availableForRequest(call.name)) throw Error("Tool is unavailable.");
          if (tool.requiresImages && imagesInStep >= maxImages)
            throw Error(
              `At most ${maxImages} images can be inspected in one step. Try the remaining files in a later step.`,
            );
          // The runtime validates before the registry runs, so a tool's repair is applied here too.
          const parsed = tool.params.safeParse(tool.repair ? tool.repair(call.arguments) : call.arguments);
          if (!parsed.success)
            throw Error(tool.invalidArguments?.(parsed.error.issues) ?? parsed.error.message);
          const args = parsed.data;
          // Program commands ask the gate per command line, like file changes.
          if (tool.class === "write" || tool.class === "program") {
            const prepared = structuredClone({ ...call, arguments: args as ToolCall["arguments"] });
            this.emit({ type: "approval.requested", call: prepared });
            const decision = await this.host.approve(prepared, signal);
            this.emit({
              type: "approval.decided",
              callId: call.id,
              decision: signal.aborted ? "aborted" : decision,
            });
            if (decision !== "approved")
              throw Error(decision === "denied" ? "The user denied this change." : "Aborted.");
          }
          signal.throwIfAborted();
          const execution = tool.execute(args, signal, call.id);
          // A write or program must finish to report what it changed; any other tool that ignores Stop is
          // left behind after a short grace, so the turn still ends.
          const result = await (tool.class === "write" || tool.class === "program"
            ? execution
            : untilAbandoned(execution, signal, TOOL_ABORT_GRACE_MS));
          output = typeof result === "string" ? result : result.text;
          if (typeof result !== "string") image = result.image;
          const committed = typeof result !== "string" && result.committed === true;
          // A completed mutation stays applied after a stop and must retain its result.
          if (signal.aborted && !committed && tool.class !== "write" && tool.class !== "program")
            throw Error("Aborted.");
          if (tool.publish) output = tool.publish(args, output);
          if (typeof result !== "string") result.onPublish?.();
        } catch (error) {
          failed = true;
          output = signal.aborted ? "Aborted." : error instanceof Error ? error.message : "Tool failed.";
        }
        // The final cut follows the session's Tool result size, so a raised size reaches the model.
        const resultLimit = init.maxToolResultChars ?? 32000;
        if (output.length > resultLimit) {
          if (call.name === "read_doc" || call.name === "search_docs") {
            // A live limit change can leave a larger result than the turn admitted.
            failed = true;
            output =
              '{"isError":true,"error":"Document result exceeds the turn output limit. Narrow the request."}';
          } else {
            output = cutMiddle(output, resultLimit);
          }
        }
        const result = toolResult(call, output, failed, this.host.now());
        if (!failed && image) {
          imagesInStep++;
          if (resultImages.size === maxImages) {
            const oldest = resultImages.keys().next();
            if (!oldest.done) resultImages.delete(oldest.value);
          }
          resultImages.set(result, image);
        }
        results.set(call.id, result);
        this.emit({
          type: "tool.done",
          callId: call.id,
          ok: !failed,
          summary: output,
          durationMs: Math.max(0, this.host.now() - started),
          message: result,
          ...(signal.aborted ? { aborted: true } : {}),
        });
      };
      let batch: ToolCall[] = [];
      const flush = async () => {
        await Promise.all(batch.map(runOne));
        batch = [];
      };
      for (const call of calls) {
        if (callsUsed >= maxCalls || signal.aborted) break;
        callsUsed++;
        const tool = offeredByName.get(call.name);
        // A raster decode can expand a bounded input substantially.
        if (tool?.class === "read" && !tool.requiresImages) batch.push(call);
        else {
          await flush();
          if (!signal.aborted) await runOne(call);
        }
      }
      await flush();
      for (const call of calls)
        this.transcript.push(
          results.get(call.id) ??
            toolResult(
              call,
              signal.aborted ? "Aborted: not executed." : "Tool-call limit reached.",
              true,
              this.host.now(),
            ),
        );
      if (signal.aborted) return "aborted";
      if (callsUsed >= maxCalls) {
        summarizing = true;
        this.toolCallLimit = true;
      }
    }
  }
}
