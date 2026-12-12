import { defaultSettings, mergeSettings } from "@vera/shared";
import { expect, it } from "vitest";
import { profilePatch } from "./terminal-preferences.js";

it("applies single profile choices and leaves unrelated settings intact", () => {
  const profile = defaultSettings("d6cfeb33-7c61-487b-b7ce-6a80ac025488");
  expect(mergeSettings(profile, profilePatch("textScale", 1.125))).toEqual({ ...profile, textScale: 1.125 });
  expect(profilePatch("theme", "dark")).toEqual({ theme: "dark" });
  expect(profilePatch("shell", " bash ")).toEqual({ shell: "bash" });
  expect(profilePatch("dictationLanguage", "en")).toEqual({ dictation: { language: "en" } });
  expect(profilePatch("updateMode", "off")).toEqual({ updates: { mode: "off" } });
  expect(profilePatch("questionRequests", false)).toEqual({ notifications: { questionRequests: false } });
  expect(profilePatch("maskAgent", false, true)).toEqual({ privacy: { mask: { agent: false } } });
  expect(profilePatch("maskExports", true)).toEqual({ privacy: { mask: { exports: true } } });
  for (const key of ["webAccess", "webProvider", "providers", "shortcuts", "about"] as const)
    expect(() => profilePatch(key, true)).toThrow();
  expect(() => profilePatch("theme", "unavailable")).toThrow();
});
