import { z } from "zod";

export const bundledNotificationSounds = [
  "bell",
  "chime",
  "glass",
  "wind-chime",
  "ping",
  "pulse",
  "beep",
  "blip",
  "tap",
  "pop",
  "soft-knock",
  "woodblock",
  "marimba",
  "harp",
  "two-notes",
  "soft-chord",
] as const;
export const notificationSoundMaxBytes = 4 * 1024 * 1024;
export const notificationSoundMinSeconds = 0.3;
export const notificationSoundMaxSeconds = 5;

export const importedNotificationSoundIdSchema = z.custom<`local:${string}`>(
  (id) => typeof id === "string" && id.length === 70 && /^local:[a-f0-9]{64}$/.test(id),
);
export const importedNotificationSoundSchema = z.strictObject({
  id: importedNotificationSoundIdSchema,
  name: z.string().min(1).max(100),
});
export type ImportedNotificationSound = z.infer<typeof importedNotificationSoundSchema>;

export const notificationSoundImportResultSchema = z.strictObject({
  sounds: z.array(importedNotificationSoundSchema),
  imported: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  rejected: z.array(
    z.strictObject({
      name: importedNotificationSoundSchema.shape.name,
      reason: z.enum(["format", "duration", "unreadable"]),
    }),
  ),
});
export type NotificationSoundImportResult = z.infer<typeof notificationSoundImportResultSchema>;
