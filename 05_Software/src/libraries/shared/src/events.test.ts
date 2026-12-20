import { expect, it } from "vitest";
import { appEventSchema } from "./events.js";
import { channels } from "./ipc.js";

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

it("accepts a settings change event without fields", () => {
  expect(appEventSchema.parse({ type: "settings.changed" })).toEqual({ type: "settings.changed" });
  expect(appEventSchema.safeParse({ type: "settings.changed", masking: false }).success).toBe(false);
});

it("scopes OpenAI limit refreshes to a native model or invalidates all models without exposing data", () => {
  const type = "provider.openaiRateLimits.changed";
  const modelRef = "openai/gpt-5.4";
  expect(appEventSchema.parse({ type, modelRef })).toEqual({ type, modelRef });
  expect(appEventSchema.parse({ type })).toEqual({ type });
  expect(appEventSchema.safeParse({ type, modelRef: "chatgpt/gpt-5.4" }).success).toBe(false);
  expect(appEventSchema.safeParse({ type, modelRef, remaining: 0 }).success).toBe(false);
});
