import { z } from "zod";
import { providerDiscoveryRequestSchema } from "./provider-discovery.js";
import { curatedDiscoveryRequestSchema } from "./provider-presets.js";
import {
  providerIdSchema,
  providerListSchema,
  providerModelsEnableSchema,
  providerSaveSchema,
} from "./providers.js";
import { sessionIdSchema } from "./session.js";

const connection = z.union([providerIdSchema, z.literal("chatgpt")]);
export const terminalProvidersCall = z.strictObject({
  op: z.literal("providers"),
  request: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("list") }),
    z.strictObject({ action: z.literal("login") }),
    z.strictObject({ action: z.literal("wait") }),
    z.strictObject({
      action: z.literal("redirect"),
      prompt: z.string().min(1).max(128),
      value: z.string().min(1).max(16400),
    }),
    z.strictObject({ action: z.literal("cancel") }),
    z.strictObject({ action: z.literal("models"), id: connection }),
    z.strictObject({
      action: z.literal("test"),
      id: connection,
      model: z.string().min(1).max(200).optional(),
    }),
    z.strictObject({
      action: z.literal("enable"),
      id: connection,
      models: providerModelsEnableSchema.shape.providers.element.shape.models.unwrap(),
    }),
    z.strictObject({ action: z.literal("discover"), value: providerDiscoveryRequestSchema }),
    z.strictObject({ action: z.literal("preset"), value: curatedDiscoveryRequestSchema }),
    z.strictObject({ action: z.literal("save"), value: providerSaveSchema }),
    z.strictObject({ action: z.literal("remove"), id: connection }),
  ]),
});
export type TerminalProviderRequest = z.infer<typeof terminalProvidersCall>["request"];
export const terminalConnectionsSchema = providerListSchema.extend({ connected: z.boolean() });
export const terminalLoginSchema = z.strictObject({ prompt: z.string().optional() });
export const terminalModelIdsSchema = z.array(z.string().min(1).max(200)).max(10001);
export const terminalFolder = z.string().trim().min(1).max(32768);
export const terminalWorkbenches = z.array(z.strictObject({ folder: terminalFolder, name: z.string() }));
export const terminalSessions = z.array(z.strictObject({ id: sessionIdSchema, title: z.string() }));
