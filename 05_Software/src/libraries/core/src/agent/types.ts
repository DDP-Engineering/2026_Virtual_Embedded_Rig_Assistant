import type {
  AssistantMessage,
  ImageContent,
  Message,
  ToolCall,
  ToolResultMessage,
} from "@earendil-works/pi-ai";
import type { CompactionReason, ContextBreakdown, VeraError } from "@vera/shared";
import type { z } from "zod";
import type { LlmGateway, ToolSpec } from "../llm/gateway.js";
import type { ContextCompactor } from "./compaction.js";
import type { ContextPolicy, ContextView } from "./context.js";
import type { PromptSection } from "./prompt.js";

/** The prompt text and tools of one chat request, exactly as given to the gateway (REQ-FUNC-66feb27c). */
export interface PreparedRequest {
  system: string;
  /** The host prompt's blocks; the runtime's own additions follow them, so the offsets stay valid. */
  sections?: readonly PromptSection[] | undefined;
  tools: ToolSpec[];
}

export type StopReason = "end" | "aborted" | "error" | "limit";
export type ToolOutput =
  | string
  | { text: string; image?: ImageContent; onPublish?: () => void; committed?: true };
export interface ToolDef {
  /** Recheck tools whose permissions can change between model requests. */
  available?(): boolean;
  /** Synchronous final authorization and projection before tool result publication. */
  publish?(args: unknown, output: string): string;
  name: string;
  class: "read" | "write" | "session" | "program";
  description: string;
  requiresImages?: true;
  params: z.ZodType;
  /** Rewrite arguments into what the model plainly meant, before the runtime validates them. */
  repair?(args: unknown): unknown;
  /** The tool's own wording for refused arguments, given what was wrong with them. */
  invalidArguments?(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string | undefined;
  /** The runtime supplies callId separately from model arguments. */
  execute(args: unknown, signal: AbortSignal, callId?: string): Promise<ToolOutput>;
}
export interface RuntimeInit {
  systemPrompt: string;
  /** Starts the model's copy of each user message with this line for its send time (REQ-FUNC-ccb22310). */
  localTime?: ((timestamp: number) => string) | undefined;
  /** Blocks of `systemPrompt` as built by buildSystemPrompt; absent for a prompt with no known blocks. */
  systemSections?: readonly PromptSection[] | undefined;
  suggestNextSteps?: boolean;
  model: string;
  tools: ToolDef[];
  /** Begin each live turn with starter tools and offer discovery for the others. */
  compactToolOffers?: boolean;
  messages: Message[];
  contextPolicy: ContextPolicy;
  contextCompactor?: ContextCompactor;
  maxToolCallsPerTurn?: number;
  /** One-shot identity already accepted durably by the session owner. */
  requestIdentity?: { turnId: string; messageId: string };
  /** Characters of one tool result the model receives at most; 32000 when absent (REQ-FUNC-f6f79cd2). */
  maxToolResultChars?: number;
  maxImagesPerStep?: number;
}
export interface RuntimeInput {
  text: string;
  timestamp: number;
  images?: string[];
  parentSessionId?: string;
}
export interface RuntimeHost {
  gateway: LlmGateway;
  now(): number;
  nextId(): string;
  approve(call: Readonly<ToolCall>, signal: AbortSignal): Promise<"approved" | "denied" | "aborted">;
  /** Durable, undelivered user messages; detached FIFO snapshot, without consuming them. */
  steering?(): (RuntimeInput & { messageId: string })[];
  /** An exception the turn loop reports only as a generic error; the host writes the text to its log. */
  log?(message: string): void;
  /** A stored tool call already has this identity (any session of the workbench). */
  toolCallIdTaken?(id: string): boolean;
  /** Called with each prepared chat request before it is sent or refused for exceeding the input budget. */
  requestPrepared?(request: PreparedRequest): void;
}
export type RuntimeEvent =
  | { type: "turn.started"; turnId: string }
  | { type: "turn.done"; turnId: string; stopReason: StopReason; limit?: "toolCalls" | "output" }
  | ({ type: "message.user"; messageId: string } & Partial<RuntimeInput> & { text: string })
  | { type: "message.delivered"; messageIds: string[] }
  | {
      type: "context.compacted";
      covered: number;
      fingerprint: string;
      note: string;
      refs: string[];
      images: string[];
    }
  | { type: "message.delta"; messageId: string; text: string }
  | { type: "tool.delta"; messageId: string; index: number; text: string }
  | { type: "reasoning.delta"; messageId: string; text: string }
  | { type: "message.done"; messageId: string; text: string; message: AssistantMessage; nextSteps?: string[] }
  | { type: "tool.started"; callId: string; name: string; args: unknown }
  | {
      type: "tool.done";
      callId: string;
      ok: boolean;
      summary: string;
      durationMs: number;
      message?: ToolResultMessage;
      aborted?: boolean;
    }
  | { type: "approval.requested"; call: ToolCall }
  | { type: "approval.decided"; callId: string; decision: "approved" | "denied" | "aborted" }
  | ({
      type: "usage.updated";
      inputTokens: number;
      outputTokens: number;
      promptIds?: string[];
      calibration?: { modelRef: string; ratio: number };
      /** The categories of the chat request this update prepared (REQ-FUNC-d1ba52d3). */
      breakdown?: ContextBreakdown;
    } & Partial<Omit<ContextView, "messages" | "fits" | "rawTokens">>)
  | {
      type: "error";
      code: VeraError["code"];
      messageKey: string;
      params?: Record<string, string | number>;
      retryable: boolean;
      retryAfter?: string;
      /** The prompt stays in the user-visible log but was refused before its first model request. */
      rejectedPrompt?: true;
    };
export interface AgentRuntime {
  start(init: RuntimeInit): void;
  send(text: string, images?: string[], parentSessionId?: string): Promise<{ stopReason: StopReason }>;
  abort(): void;
  onEvent(listener: (event: RuntimeEvent) => void): () => void;
  messages(): Message[];
  /**
   * Compact the finished conversation when it is above the trigger (REQ-FUNC-99acfc19). `messages`
   * is the stored transcript the next turn starts from, so the summary's fingerprint matches it.
   * `force` summarizes once regardless of the trigger (Compact now, REQ-FUNC-eeaf29bd).
   */
  compact?(
    messages?: Message[],
    force?: boolean,
    explain?: (reason: CompactionReason) => void,
  ): Promise<CompactionOutcome>;
}
/** What one compaction did: nothing to do, a summary recorded, no room for one, or a failed summary. */
export type CompactionOutcome = "none" | "completed" | "unavailable" | "failed";
