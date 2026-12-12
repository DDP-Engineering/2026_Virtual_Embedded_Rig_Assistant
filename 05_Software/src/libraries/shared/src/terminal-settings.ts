import { z } from "zod";
import {
  type AdvancedScope,
  type AdvancedSources,
  advancedKeys,
  advancedSettings,
  resolveAdvanced,
} from "./advanced-settings.js";
import type { PermissionMode } from "./session.js";

export const terminalScopeSchema = z.enum(["profile", "workbench", "session"]);
export type TerminalScope = z.infer<typeof terminalScopeSchema>;
export const terminalProfileKeys = [
  "language",
  "providers",
  "webAccess",
  "webProvider",
  "shell",
  "theme",
  "textScale",
  "chatFontSize",
  "codeFontSize",
  "dictationLanguage",
  "dictationRecordingMode",
  "shortcuts",
  "updateMode",
  "updateChannel",
  "turnCompletion",
  "approvalRequests",
  "questionRequests",
  "maskDisplay",
  "maskRuns",
  "maskAgent",
  "maskExports",
  "about",
] as const;
export type TerminalProfileKey = (typeof terminalProfileKeys)[number];
export function isTerminalProfileKey(key: string): key is TerminalProfileKey {
  return (terminalProfileKeys as readonly string[]).includes(key);
}
export const terminalRowSchema = z.strictObject({
  key: z.enum([
    ...advancedKeys,
    ...terminalProfileKeys,
    "defaultModel",
    "permissions",
    "statusline",
  ] as const),
  value: z.union([z.number(), z.boolean(), z.string(), z.null()]),
  origin: z.enum([...terminalScopeSchema.options, "default"]),
});
export const terminalRowsSchema = z.array(terminalRowSchema);
export type TerminalRow = z.infer<typeof terminalRowSchema>;
export const terminalBypassSchema = z.strictObject({
  rules: z.array(z.string()),
  token: z.string().regex(/^[a-f0-9]{64}$/),
});
export const terminalSettingSchema = z.strictObject({
  op: z.literal("setSetting"),
  scope: terminalScopeSchema,
  expected: terminalRowSchema,
  value: terminalRowSchema.shape.value,
  confirmation: terminalBypassSchema.shape.token.optional(),
  confirmMaskOff: z.literal(true).optional(),
});

export function advancedScope(scope: TerminalScope): AdvancedScope {
  return scope === "profile" ? "app" : scope;
}

/** Project only supported fields. A lower scope never shadows a default while editing its parent. */
export function terminalSettingRows(
  scope: TerminalScope,
  sources: AdvancedSources,
  defaults: {
    profile: string | null;
    workbench: string | null;
    mode: PermissionMode;
  },
): TerminalRow[] {
  const target = advancedScope(scope);
  const rows: TerminalRow[] = [];
  const selected: AdvancedSources = { app: sources.app };
  if (target !== "app") selected.workbench = sources.workbench;
  if (target === "session") selected.session = sources.session;
  for (const key of advancedKeys) {
    if (!(advancedSettings[key].scopes as readonly AdvancedScope[]).includes(target)) continue;
    const { value, source } = resolveAdvanced(key, selected);
    rows.push({ key, value, origin: source === "app" ? "profile" : source });
  }
  if (scope !== "session") {
    const own = scope === "workbench" ? defaults.workbench : null;
    rows.push({
      key: "defaultModel",
      value: own ?? defaults.profile,
      origin: own ? "workbench" : defaults.profile ? "profile" : "default",
    });
  }
  if (scope !== "profile") rows.push({ key: "permissions", value: defaults.mode, origin: scope });
  return rows;
}
