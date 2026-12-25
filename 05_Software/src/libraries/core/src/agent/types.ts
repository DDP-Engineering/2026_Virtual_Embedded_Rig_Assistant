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

export interface PreparedRequest {
  system: string;
  sections?: readonly PromptSection[] | undefined;
  tools: ToolSpec[];
}

export type StopReason = "end" | "aborted" | "error" | "limit";
export type ToolOutput =
  | string
  | { text: string; image?: ImageContent; onPublish?: () => void; committed?: true };
export interface ToolDef {
  available?(): boolean;
  publish?(args: unknown, output: string): string;
  name: string;
  class: "read" | "write" | "session" | "program";
  description: string;
  requiresImages?: true;
  params: z.ZodType;
  repair?(args: unknown): unknown;
  invalidArguments?(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string | undefined;
  execute(args: unknown, signal: AbortSignal, callId?: string): Promise<ToolOutput>;
}
export interface RuntimeInit {
  systemPrompt: string;
  localTime?: ((timestamp: number) => string) | undefined;
  systemSections?: readonly PromptSection[] | undefined;
  suggestNextSteps?: boolean;
  model: string;
  tools: ToolDef[];
  compactToolOffers?: boolean;
  messages: Message[];
  contextPolicy: ContextPolicy;
  contextCompactor?: ContextCompactor;
  maxToolCallsPerTurn?: number;
  requestIdentity?: { turnId: string; messageId: string };
  /** Precedes the text of the next message in the transcript, not in its event. */
  note?: string | undefined;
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
  steering?(): (RuntimeInput & { messageId: string })[];
  log?(message: string): void;
  toolCallIdTaken?(id: string): boolean;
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
      breakdown?: ContextBreakdown;
    } & Partial<Omit<ContextView, "messages" | "fits" | "rawTokens">>)
  | {
      type: "error";
      code: VeraError["code"];
      messageKey: string;
      params?: Record<string, string | number>;
      retryable: boolean;
      retryAfter?: string;
      rejectedPrompt?: true;
    };
export interface AgentRuntime {
  start(init: RuntimeInit): void;
  send(text: string, images?: string[], parentSessionId?: string): Promise<{ stopReason: StopReason }>;
  abort(): void;
  onEvent(listener: (event: RuntimeEvent) => void): () => void;
  messages(): Message[];
  compact?(
    messages?: Message[],
    force?: boolean,
    explain?: (reason: CompactionReason) => void,
  ): Promise<CompactionOutcome>;
}
export type CompactionOutcome = "none" | "completed" | "unavailable" | "failed";
