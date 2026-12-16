import { expect, it } from "vitest";
import { appEventSchema, settingsChangedEvent } from "./events.js";
import { channels } from "./ipc.js";
import { defaultSettings, mergeSettings } from "./settings.js";

it("accepts bundled and imported IDs in notification playback events", () => {
  const type = "session.notification.sound";
  expect(appEventSchema.parse({ type, sound: "bell" })).toEqual({ type, sound: "bell" });
  const sound = `local:${"a".repeat(64)}`;
  expect(appEventSchema.parse({ type, sound })).toEqual({ type, sound });
  expect(channels["notificationSounds.read"].request.safeParse({ id: sound }).success).toBe(true);
  expect(channels["notificationSounds.read"].request.safeParse({ id: "local:../bell.wav" }).success).toBe(
    false,
  );
  expect(channels["notificationSounds.import"].request.safeParse({ path: "/tmp/bell.wav" }).success).toBe(
    false,
  );
  expect(appEventSchema.safeParse({ type, sound: "off" }).success).toBe(false);
  expect(appEventSchema.safeParse({ type, sound: "https://example.com/bell.wav" }).success).toBe(false);
  expect(appEventSchema.safeParse({ type, sound: "bell", path: "/tmp/bell.wav" }).success).toBe(false);
});

it("limits the notification activation request and event to an opaque token", () => {
  const token = "1b9dc50c-d87d-484b-88e6-04cb5f7c5a19";
  const type = "session.notification.clicked";
  const activation = channels["session.notification.open"];
  expect(appEventSchema.parse({ type, token })).toEqual({ type, token });
  expect(appEventSchema.safeParse({ type, token, folder: "elsewhere" }).success).toBe(false);
  expect(activation.request.parse({ token })).toEqual({ token });
  expect(activation.request.safeParse({ token, sessionId: "elsewhere" }).success).toBe(false);
  expect(activation.request.safeParse({ token, questionId: "q_01JB8Z6Q4M7N2K5R9T3V8X1Y0C" }).success).toBe(
    false,
  );
  expect(activation.request.safeParse({ token: "malformed" }).success).toBe(false);
});

it("marks a settings change as masking-neutral only when nothing but presentation settings differ", () => {
  const current = defaultSettings("1b9dc50c-d87d-484b-88e6-04cb5f7c5a19");
  const neutral = { type: "settings.changed", masking: false };
  const reload = { type: "settings.changed" };
  expect(settingsChangedEvent(current, mergeSettings(current, { theme: "dark", language: "de" }))).toEqual(
    neutral,
  );
  expect(
    settingsChangedEvent(
      current,
      mergeSettings(current, { keepComputerAwake: true, minimizeToTrayOnClose: true }),
    ),
  ).toEqual(neutral);
  expect(appEventSchema.parse(neutral)).toEqual(neutral);
  // Masking, providers and every setting not known to be presentation-only keep the reload.
  const patches: Parameters<typeof mergeSettings>[1][] = [
    { privacy: { mask: { display: false } } },
    { theme: "dark", privacy: { mask: { runs: true } } },
    { providers: { openai: { model: "gpt-5" }, custom: [] } },
    { shell: "bash" },
  ];
  for (const patch of patches)
    expect(settingsChangedEvent(current, mergeSettings(current, patch))).toEqual(reload);
  expect(settingsChangedEvent(undefined, current)).toEqual(reload);
  expect(settingsChangedEvent(current, current)).toEqual(reload);
  expect(appEventSchema.safeParse({ type: "settings.changed", masking: true }).success).toBe(false);
});

it("scopes OpenAI limit refreshes to a native model or invalidates all models without exposing data", () => {
  const type = "provider.openaiRateLimits.changed";
  const modelRef = "openai/gpt-5.4";
  expect(appEventSchema.parse({ type, modelRef })).toEqual({ type, modelRef });
  expect(appEventSchema.parse({ type })).toEqual({ type });
  expect(appEventSchema.safeParse({ type, modelRef: "chatgpt/gpt-5.4" }).success).toBe(false);
  expect(appEventSchema.safeParse({ type, modelRef, remaining: 0 }).success).toBe(false);
});
