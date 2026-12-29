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
import { contextBreakdown, fixedTokens } from "./context-breakdown.js";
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
  const message =
    error.messageKey === "provider.failure" && typeof error.params?.message === "string"
      ? error.params.message.trim().slice(0, 600)
      : "";
  const endpoint = error.messageKey === "errors.OFFLINE" ? error.params?.endpoint : undefined;
  const params =
    typeof seconds === "number" ? { seconds } : message ? { message } : endpoint ? { endpoint } : undefined;
  return {
    type: "error",
    code: limit ? "CONTEXT_LIMIT" : error.code,
    messageKey: limit ? "context.budget_exceeded" : error.messageKey,
    retryable:
      !limit &&
      !["provider.auth", "provider.noModel", "provider.modelUnavailable", "provider.signedOut"].includes(
        error.messageKey,
      ),
    ...(retryAfter ? { retryAfter } : {}),
    ...(params && { params }),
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
const TOOL_LIMIT_SUMMARY =
  "This turn reached its tool-call limit, so no tools are available now. Do not call tools. In two or three sentences, tell the user what you completed and what remains, so they can continue in their next message.";

export const IMAGE_NOT_ATTACHED = "[The image is no longer attached. Call view_image again to see it.]";

/** Marks the result of a `view_image` call whose image a request no longer holds. */
export function withoutResultImage(message: Message): Message {
  return message.role === "toolResult" && message.toolName === "view_image" && !message.isError
    ? { ...message, content: [...message.content, { type: "text", text: IMAGE_NOT_ATTACHED }] }
    : message;
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.stack ?? error.message;
  if (typeof error === "object" && error !== null)
    try {
      return JSON.stringify(error);
    } catch {}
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
        out.push(toolResult(call, "Interrupted: call outcome unresolved.", true, m.timestamp));
  }
  return out;
}
function userMessage(
  message: RuntimeInput,
  localTime?: (timestamp: number) => string,
  note?: string,
): UserImageMessage {
  const text = message.parentSessionId
    ? `Parent agent instruction (${message.parentSessionId}):\n${message.text}`
    : message.text;
  const content = localTime ? `${localTime(message.timestamp)}\n${text}` : text;
  return {
    role: "user",
    content: note ? `${note}\n${content}` : content,
    ...(message.images?.length && { images: [...message.images] }),
    timestamp: message.timestamp,
  };
}

export const TOOL_ABORT_GRACE_MS = 2000;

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

export function cutMiddle(text: string, limit: number): string {
  const marker = (omitted: number) =>
    `\n[truncated: tool result limit; ${omitted} characters omitted here]\n`;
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
  private lastTotals = { inputTokens: 0, outputTokens: 0 };
  private toolCallLimit = false;
  private outputLimit = false;
  private readonly listeners = new Set<(event: RuntimeEvent) => void>();
  constructor(private readonly host: RuntimeHost) {}
  start(init: RuntimeInit): void {
    if (this.controller) throw veraError("BUSY");
    toolSpecs(init.tools);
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
      } catch {}
    }
  }
  private uniqueCallIds(reply: AssistantMessage): void {
    const seen = new Set(
      this.transcript.flatMap((message) =>
        message.role === "assistant"
          ? message.content.flatMap((part) => (part.type === "toolCall" ? [part.id] : []))
          : [],
      ),
    );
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
  private report(where: string, error: unknown): void {
    try {
      this.host.log?.(`${where}: ${errorText(error)}`);
    } catch {}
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
    const { requestIdentity: identity, note } = init;
    delete init.requestIdentity;
    delete init.note;
    const turnId = identity?.turnId ?? this.host.nextId();
    const messageId = identity?.messageId ?? this.host.nextId();
    const currentStart = this.transcript.length;
    const recovered = new Set(this.host.steering?.().map((message) => message.messageId));
    const source = parentSessionId ? { parentSessionId } : {};
    const prompt = userMessage(
      { text, ...source, ...(images && { images }), timestamp: this.host.now() },
      init.localTime,
      note,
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
              ? {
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
  private recordCompaction(): boolean {
    const record = this.compactor.takeRecord();
    if (record) this.emit({ type: "context.compacted", ...record });
    return !!record;
  }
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
    let answered = false;
    const maxCalls = init.maxToolCallsPerTurn ?? advancedSettings.toolCallsPerTurn.default;
    const maxImages = init.maxImagesPerStep ?? advancedSettings.imagesPerMessage.default;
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
    const resultImages = new Map<ToolResultMessage, ImageContent>();
    const withResultImages = (message: Message): Message => {
      const image = message.role === "toolResult" && resultImages.get(message);
      return image ? { ...message, content: [...message.content, image] } : withoutResultImage(message);
    };
    const turnOffer = turnToolOffers(
      init.tools,
      init.compactToolOffers ?? false,
      init.systemSections?.some(({ kind }) => kind === "programs") ?? false,
    );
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
      let queued = summarizing ? [] : pending();
      const prior = queued.filter((message) => recovered.has(message.messageId));
      const requestMessages = [
        ...this.transcript.slice(0, currentStart),
        ...this.transcript.filter((_, index) => recoveredPositions.has(index)),
        ...prior.map(toUser),
        ...this.transcript.filter((_, index) => index >= currentStart && !recoveredPositions.has(index)),
        ...queued.filter((message) => !recovered.has(message.messageId)).map(toUser),
      ];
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
      const included = new Set(queued.map((message) => message.messageId));
      const arrivals = summarizing ? [] : pending().filter((message) => !included.has(message.messageId));
      queued = [...queued, ...arrivals];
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
      this.host.requestPrepared?.({ system: system(), sections: init.systemSections, tools });
      if (!fits && summarizing) return "limit";
      if (!fits) {
        if (firstRequest) this.transcript.splice(currentStart, 1);
        this.emit({
          type: "error",
          code: "CONTEXT_LIMIT",
          messageKey: "context.budget_exceeded",
          // The figures stay with the refusal: the session's usage moves on with the next request.
          params: {
            neededTokens: view.contextTokens,
            fixedTokens: fixedTokens(budget.breakdown),
            inputBudgetTokens: view.inputBudgetTokens,
            contextWindow: view.contextWindow,
            earlierMessages: messages.length - 1,
          },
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
        const reason =
          final.stopReason === "length"
            ? `Not executed: your reply reached the output limit of ${view.reservedOutputTokens} tokens before this tool call was complete. Split large content into several smaller calls (for example, write the first part, then append the rest with edit).`
            : "Not executed: incomplete model response.";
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
        if (!answered) {
          this.emit({ type: "error", code: "PROVIDER", messageKey: "provider.emptyReply", retryable: true });
          return "error";
        }
        return "end";
      }
      const results = new Map<string, ToolResultMessage>();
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
          const parsed = tool.params.safeParse(tool.repair ? tool.repair(call.arguments) : call.arguments);
          if (!parsed.success)
            throw Error(tool.invalidArguments?.(parsed.error.issues) ?? parsed.error.message);
          const args = parsed.data;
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
          const result = await (tool.class === "write" || tool.class === "program"
            ? execution
            : untilAbandoned(execution, signal, TOOL_ABORT_GRACE_MS));
          output = typeof result === "string" ? result : result.text;
          if (typeof result !== "string") image = result.image;
          const committed = typeof result !== "string" && result.committed === true;
          if (signal.aborted && !committed && tool.class !== "write" && tool.class !== "program")
            throw Error("Aborted.");
          if (tool.publish) output = tool.publish(args, output);
          if (typeof result !== "string") result.onPublish?.();
        } catch (error) {
          failed = true;
          output = signal.aborted ? "Aborted." : error instanceof Error ? error.message : "Tool failed.";
        }
        const resultLimit = init.maxToolResultChars ?? 32000;
        if (output.length > resultLimit) {
          if (call.name === "read_doc" || call.name === "search_docs") {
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
