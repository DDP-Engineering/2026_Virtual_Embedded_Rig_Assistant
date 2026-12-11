import { z } from "zod";
import {
  pluginParametersSchema,
  pluginSettingNameSchema,
  pluginSettingScopeSchema,
  pluginSettingStateSchema,
} from "./plugin-settings.js";
import { pluginIdSchema, pluginProgramStatusSchema } from "./plugins.js";

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const token = z.uuid();
const source = z.enum(["local", "catalog", "trust", "provision"]);
export type SetupSource = z.infer<typeof source>;
const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("catalog") }),
  z.strictObject({ action: z.literal("review"), source, target: z.string().min(1).max(4096) }),
  z.strictObject({ action: z.literal("apply"), token }),
  z.strictObject({ action: z.literal("parameters"), id: pluginIdSchema }),
  z.strictObject({
    action: z.literal("credential"),
    id: pluginIdSchema,
    sha256,
    name: pluginSettingNameSchema,
    scope: pluginSettingScopeSchema,
    ref: z.string().min(1).max(64),
    username: z.string().max(4096).optional(),
    secret: z.string().min(1).max(4096),
  }),
]);
export type TerminalSetupRequest = z.infer<typeof request>;
export const terminalPluginCall = z.strictObject({ op: z.literal("pluginSetup"), request });
export const terminalCatalogSchema = z.array(pluginIdSchema);
export const terminalPluginReviewSchema = z.strictObject({
  token: token.optional(),
  id: z.string(),
  version: z.string(),
  sha256,
  source: z.string(),
  workbench: z.string(),
  enabled: z.boolean(),
  tier: z.string().optional(),
  installed: z.string().optional(),
  programs: z.array(z.string()),
  rules: z.array(z.string()).optional(),
  issues: z.array(z.string()),
});
export type TerminalPluginReview = z.infer<typeof terminalPluginReviewSchema>;
export const terminalPluginResultSchema = z.strictObject({
  id: pluginIdSchema,
  programs: z.array(pluginProgramStatusSchema).optional(),
});
export const terminalPluginConfigSchema = z.strictObject({
  id: pluginIdSchema,
  sha256,
  secure: z.boolean(),
  settings: pluginParametersSchema,
  states: z.array(pluginSettingStateSchema),
});
export type TerminalPluginConfig = z.infer<typeof terminalPluginConfigSchema>;
