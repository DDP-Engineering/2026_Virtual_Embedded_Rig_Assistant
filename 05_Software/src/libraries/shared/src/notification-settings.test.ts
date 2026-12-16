import { expect, it } from "vitest";
import { channels } from "./ipc.js";
import { defaultSettings, settingsSchema } from "./settings.js";

it("requires the notification policy on disk and validates each optional preference patch", () => {
  const defaults = defaultSettings("00000000-0000-4000-8000-000000000001");
  expect(defaults).toMatchObject({
    schemaVersion: 1,
    notifications: {
      turnCompletion: "background",
      approvalRequests: true,
      questionRequests: true,
      sound: "off",
    },
  });
  expect(settingsSchema.safeParse({ ...defaults, notifications: undefined }).success).toBe(false);
  expect(
    settingsSchema.safeParse({
      ...defaults,
      notifications: { turnCompletion: "always", approvalRequests: true },
    }).success,
  ).toBe(false);
  const request = channels["app.settings.update"].request;
  for (const turnCompletion of ["never", "background", "always"])
    expect(request.safeParse({ notifications: { turnCompletion } }).success).toBe(true);
  expect(request.safeParse({ notifications: { approvalRequests: false } }).success).toBe(true);
  expect(request.safeParse({ notifications: { questionRequests: false } }).success).toBe(true);
  expect(request.safeParse({ notifications: { sound: "glass" } }).success).toBe(true);
  expect(request.safeParse({ notifications: { sound: `local:${"f".repeat(64)}` } }).success).toBe(true);
  expect(
    settingsSchema.safeParse({
      ...defaults,
      notifications: { turnCompletion: "background", approvalRequests: true, questionRequests: true },
    }).success,
  ).toBe(true);
  for (const notifications of [
    { turnCompletion: "foreground" },
    { approvalRequests: "false" },
    { questionRequests: "false" },
    { sound: "unknown" },
    { approvalRequests: true, extra: true },
    null,
  ]) {
    expect(request.safeParse({ notifications }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...defaults, notifications }).success).toBe(false);
  }
});
