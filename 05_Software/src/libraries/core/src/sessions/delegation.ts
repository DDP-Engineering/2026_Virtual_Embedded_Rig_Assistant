import { createHash } from "node:crypto";
import { addAbortListener } from "node:events";
import {
  type BuiltinPromptRole,
  type CustomRole,
  modelReferenceSchema,
  type PermissionMode,
  type PromptRole,
  promptRoleIds,
  promptRoleSchema,
  reasoningOptionSchema,
  sessionIdSchema,
} from "@vera/shared";
import { z } from "zod";
import type { LlmGateway } from "../llm/gateway.js";

const requestId = z.string().regex(/^[A-Za-z0-9_.:-]{1,200}$/);
const instruction = z
  .string()
  .max(32000)
  .refine((text) => text.trim().length > 0);
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

const rolePurposes: Record<BuiltinPromptRole, string> = {
  architect: "system design, blocks, interfaces and power budget",
  electronics: "general electronics and embedded engineering",
  procurement: "component selection, sourcing and alternatives",
  simulation: "circuit simulation and analysis",
  hardware: "schematics and PCB layout",
  embedded: "firmware for microcontrollers",
  developer: "host software, scripts and tools",
  debugger: "finding the cause of a fault",
  automation: "test benches and process automation",
  tester: "test plans, test runs and test reports",
  compliance: "standards, certification and safety",
  manufacturing: "production, assembly and manufacturing files",
  reviewer: "reviewing designs, code and documents",
  writer: "documentation, READMEs, manuals and release notes",
};
/** The launch tool's role choice: the built-in roles and the given custom roles, each with its purpose. */
export function launchRoleSchema(custom: readonly Pick<CustomRole, "id" | "description">[] = []) {
  const purposes = [
    ...Object.entries(rolePurposes).map(([role, purpose]) => `${role}: ${purpose}`),
    ...custom.map(({ id, description }) => `${id}: ${description}`),
  ];
  return z
    .enum([...promptRoleIds, ...custom.map(({ id }) => id)] as [PromptRole, ...PromptRole[]])
    .describe(
      `Prompt role of the child, chosen for its task; omitted, the child takes your role. ${purposes.join("; ")}.`,
    );
}

export const delegatedLaunchRequestSchema = z.strictObject({
  requestId,
  instruction,
  modelRef: modelReferenceSchema.optional(),
  reasoning: reasoningOptionSchema.optional(),
  role: promptRoleSchema.optional(),
});

export const delegatedSendRequestSchema = z.strictObject({
  requestId,
  instruction,
  revision: revision.optional(),
});
export const delegatedConfigureRequestSchema = z.strictObject({
  requestId,
  modelRef: modelReferenceSchema,
  reasoning: reasoningOptionSchema.nullable(),
});
export const delegatedSendResultSchema = z.strictObject({
  sessionId: sessionIdSchema,
  turnId: z.string().min(1),
  messageId: z.string().min(1),
  delivery: z.enum(["started", "queued"]),
});
export const delegatedConfigurationSchema = delegatedConfigureRequestSchema.omit({ requestId: true }).extend({
  sessionId: sessionIdSchema,
  revision,
});

export type DelegatedSendRequest = z.input<typeof delegatedSendRequestSchema>;
export type DelegatedConfigureRequest = z.input<typeof delegatedConfigureRequestSchema>;
export type DelegatedSendResult = z.infer<typeof delegatedSendResultSchema>;
export type DelegatedConfiguration = z.infer<typeof delegatedConfigurationSchema>;

export type DelegatedLaunchRequest = z.input<typeof delegatedLaunchRequestSchema>;
/** The launch tool's parameters with the role choice for the given custom roles. */
export const delegatedLaunchParams = (custom: readonly Pick<CustomRole, "id" | "description">[] = []) =>
  delegatedLaunchRequestSchema
    .omit({ requestId: true })
    .extend({ role: launchRoleSchema(custom).optional() });

export interface DelegatedTurnIdentity {
  sessionId: string;
  turnId: string;
  messageId: string;
}

export interface DelegatedLaunch extends DelegatedTurnIdentity {
  mode: PermissionMode;
}

export async function prepareDelegatedModel(gateway: LlmGateway, model: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const preparation = gateway.prepareModel?.(model, signal);
  if (!preparation) return;
  let subscription: ReturnType<typeof addAbortListener> | undefined;
  try {
    await Promise.race([
      preparation,
      new Promise<never>((_resolve, reject) => {
        subscription = addAbortListener(signal, () => reject(signal.reason));
      }),
    ]);
  } finally {
    subscription?.[Symbol.dispose]();
  }
}

export function delegatedRequestHash(input: DelegatedLaunchRequest): string {
  return delegationDigest([
    input.instruction,
    input.modelRef ?? null,
    input.reasoning ?? null,
    input.role ?? null,
  ]);
}

export function delegationDigest(parts: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
