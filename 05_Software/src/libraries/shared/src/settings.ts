import { z } from "zod";
import { advancedPatchSchema, mergeAdvanced } from "./advanced-settings.js";
import { dictationDefaults, dictationPreferencesSchema } from "./dictation.js";
import { shortcutOverridesSchema } from "./keyboard-shortcuts.js";
import { bundledNotificationSounds, importedNotificationSoundIdSchema } from "./notification-sounds.js";
import { partsSearchSettingsSchema } from "./parts-search.js";
import { catalogChannelSchema, catalogUrlSchema } from "./plugin-catalog.js";
import { modelReferenceSchema, providerSettingsSchema } from "./providers.js";
import { customRolesSchema, sessionIdSchema } from "./session.js";
import { terminalPreferencesSchema } from "./terminal-status.js";
import { updateChannelSchema, updateModeSchema } from "./updates.js";
import { webAccessDefaults, webAccessSettingsSchema } from "./web-access.js";
import { fileOpenModeSchema, workbenchIdSchema } from "./workbench.js";

export const commandShellOptionSchema = z.strictObject({
  id: z.enum(["pwsh", "powershell", "cmd", "bash"]),
  executable: z
    .string()
    .min(1)
    .max(4096)
    .refine((path) => /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(path) && !/\p{Cc}/u.test(path))
    .nullable(),
});
export type CommandShellOption = z.infer<typeof commandShellOptionSchema>;

export const recentWorkbenchSchema = z.strictObject({
  folder: z.string().min(1),
  id: workbenchIdSchema,
  name: z.string().min(1).max(80),
  lastOpened: z.iso.datetime(),
  pinned: z.boolean().optional(),
});
export const recentWorkbenchStateSchema = recentWorkbenchSchema.extend({ missing: z.boolean() });
export type RecentWorkbenchState = z.infer<typeof recentWorkbenchStateSchema>;

const httpUrl = z.url({ protocol: /^https?$/ }).max(2048);
const kitFolder = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (value) => !/[\p{Cc},]/u.test(value) && (/^[A-Za-z]:[\\/]/.test(value) || /^\/(?!\/)/.test(value)),
    "Use an absolute local folder path without commas.",
  );
export const pluginSettingsSchema = z.strictObject({
  index: httpUrl.optional(),
  proxy: httpUrl.optional(),
  catalog: catalogUrlSchema.optional(),
  channel: catalogChannelSchema.optional(),
  kit: z
    .union([
      kitFolder,
      z
        .array(kitFolder)
        .min(1)
        .max(8)
        .refine((folders) => new Set(folders).size === folders.length, "Name each kit folder once."),
    ])
    .optional(),
});
export type PluginSettings = z.infer<typeof pluginSettingsSchema>;
export function kitFolders(settings: Pick<PluginSettings, "kit"> | undefined): string[] {
  const kit = settings?.kit;
  return kit === undefined ? [] : typeof kit === "string" ? [kit] : kit;
}

export const typographyDefaults = { chatFontSize: 14, codeFontSize: 14 } as const;
const fontSizeSchema = z.union([
  z.literal(10),
  z.literal(12),
  z.literal(14),
  z.literal(16),
  z.literal(20),
  z.literal(24),
]);
export const dictationRecordingModeSchema = z.enum(["hold", "toggle"]);
export type DictationRecordingMode = z.infer<typeof dictationRecordingModeSchema>;
export const defaultDictationRecordingMode: DictationRecordingMode = "hold";

export const notificationSampleSchema = z.union([
  z.enum(bundledNotificationSounds),
  importedNotificationSoundIdSchema,
]);
export type NotificationSample = z.infer<typeof notificationSampleSchema>;

const notificationPreferencesSchema = z.strictObject({
  turnCompletion: z.enum(["never", "background", "always"]),
  approvalRequests: z.boolean(),
  questionRequests: z.boolean(),
  sound: z.union([z.literal("off"), notificationSampleSchema]).optional(),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

const mutable = {
  dictation: dictationPreferencesSchema.optional(),
  dictationRecordingMode: dictationRecordingModeSchema.optional(),
  shell: z
    .string()
    .trim()
    .max(4096)
    .refine((value) => !/\p{Cc}/u.test(value), "Use a shell name or absolute path.")
    .optional(),
  webAccess: webAccessSettingsSchema,
  interactiveBrowser: z.boolean().optional(),
  partsSearch: partsSearchSettingsSchema.optional(),
  keyboardShortcuts: shortcutOverridesSchema.optional(),
  language: z.enum(["system", "en", "ro", "de", "fr"]),
  theme: z.enum([
    "system",
    "light",
    "dark",
    "soft-crt",
    "ivory-terminal",
    "sage-terminal",
    "dos-classic",
    "cobalt-89",
    "program-desk-92",
    "field-console",
    "silverline-light",
    "silverline-dark",
    "glacier",
    "night-orbit",
  ]),
  textScale: z.union([
    z.literal(0.75),
    z.literal(0.875),
    z.literal(1),
    z.literal(1.125),
    z.literal(1.25),
    z.literal(1.5),
  ]),
  chatFontSize: fontSizeSchema.optional(),
  codeFontSize: fontSizeSchema.optional(),
  fileOpenMode: fileOpenModeSchema.optional(),
  suggestNextSteps: z.boolean().optional(),
  memoryEnabled: z.boolean().optional(),
  keepComputerAwake: z.boolean().optional(),
  minimizeToTrayOnClose: z.boolean().optional(),
  defaultModel: modelReferenceSchema.nullable(),
  providers: providerSettingsSchema,
  updates: z.strictObject({ mode: updateModeSchema, channel: updateChannelSchema }),
  notifications: notificationPreferencesSchema,
  recentWorkbenches: z.array(recentWorkbenchSchema),
  sessionOrder: z.record(workbenchIdSchema, z.array(sessionIdSchema)).optional(),
  terminalStatus: terminalPreferencesSchema.optional(),
  advanced: z.record(z.string(), z.unknown()).optional(),
  showAdvanced: z.boolean().optional(),
  plugins: pluginSettingsSchema.optional(),
  customRoles: customRolesSchema.optional(),
};

export const settingsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  installationId: z.uuid(),
  ...mutable,
});
export const settingsPatchSchema = z.strictObject({
  interactiveBrowser: mutable.interactiveBrowser,
  dictationRecordingMode: mutable.dictationRecordingMode,
  dictation: dictationPreferencesSchema.pick({ language: true }).optional(),
  shell: mutable.shell,
  keyboardShortcuts: mutable.keyboardShortcuts,
  language: mutable.language.optional(),
  theme: mutable.theme.optional(),
  textScale: mutable.textScale.optional(),
  chatFontSize: mutable.chatFontSize,
  codeFontSize: mutable.codeFontSize,
  fileOpenMode: mutable.fileOpenMode,
  suggestNextSteps: mutable.suggestNextSteps,
  memoryEnabled: mutable.memoryEnabled,
  keepComputerAwake: mutable.keepComputerAwake,
  minimizeToTrayOnClose: mutable.minimizeToTrayOnClose,
  defaultModel: mutable.defaultModel.optional(),
  recentWorkbenches: mutable.recentWorkbenches.optional(),
  updates: z
    .strictObject({
      mode: mutable.updates.shape.mode.optional(),
      channel: mutable.updates.shape.channel.optional(),
    })
    .optional(),
  notifications: notificationPreferencesSchema.partial().optional(),
  advanced: advancedPatchSchema("app").optional(),
  showAdvanced: mutable.showAdvanced,
  plugins: mutable.plugins,
  customRoles: mutable.customRoles,
});
export const settingsSnapshotSchema = z.strictObject({ settings: settingsSchema });
export type Settings = z.infer<typeof settingsSchema>;
export const settingsServicePatchSchema = settingsPatchSchema.extend({
  dictation: dictationPreferencesSchema.partial().optional(),
  webAccess: webAccessSettingsSchema.optional(),
  partsSearch: partsSearchSettingsSchema.optional(),
  providers: providerSettingsSchema.optional(),
  sessionOrder: mutable.sessionOrder,
  terminalStatus: mutable.terminalStatus,
});
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;
export type SettingsServicePatch = z.infer<typeof settingsServicePatchSchema>;
export type SettingsSnapshot = z.infer<typeof settingsSnapshotSchema>;

export function supportsMinimizeToTray(platform: string | undefined): boolean {
  return platform === "win32" || platform === "linux";
}

export function mergeSettings(current: Settings, patch: SettingsServicePatch): Settings {
  const clean: SettingsServicePatch = JSON.parse(JSON.stringify(settingsServicePatchSchema.parse(patch)));
  return settingsSchema.parse({
    ...current,
    ...clean,
    updates: { ...current.updates, ...clean.updates },
    notifications: { ...current.notifications, ...clean.notifications },
    ...(clean.dictation
      ? { dictation: { ...dictationDefaults, ...current.dictation, ...clean.dictation } }
      : {}),
    ...(current.advanced || clean.advanced
      ? { advanced: mergeAdvanced(current.advanced, clean.advanced ?? {}) }
      : {}),
  });
}
export function defaultSettings(installationId: string): Settings {
  return {
    schemaVersion: 1,
    installationId,
    webAccess: { ...webAccessDefaults },
    language: "system",
    theme: "system",
    textScale: 1,
    ...typographyDefaults,
    defaultModel: null,
    providers: { openai: {}, custom: [] },
    updates: { mode: "notify", channel: "latest" },
    notifications: {
      turnCompletion: "background",
      approvalRequests: true,
      questionRequests: true,
      sound: "off",
    },
    recentWorkbenches: [],
  };
}
