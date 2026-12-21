import { expect, it } from "vitest";
import type { CustomRole } from "./session.js";
import { defaultSettings, mergeSettings, settingsPatchSchema, settingsSchema } from "./settings.js";

const auditor: CustomRole = {
  id: "custom.firmware-auditor",
  name: "Firmware auditor",
  description: "Reviews firmware for unsafe memory use and missing checks.",
  identity: "a firmware security auditor",
  instructions: [
    "Check every buffer length against its source.",
    "List each finding with its file and line.",
  ],
  base: "embedded",
};
const notes: CustomRole = {
  id: "custom.release-notes",
  name: "Release notes",
  description: "Writes short release notes for users.",
  identity: "a release note writer",
  instructions: [],
};
const base = () => defaultSettings("7a0a8c8e-3f8e-4bb0-9a35-0a3cb9a9f001");

it("stores custom roles in the settings and replaces the list with each change", () => {
  expect(base().customRoles).toBeUndefined();
  const saved = mergeSettings(base(), { customRoles: [auditor, notes] });
  const reloaded = settingsSchema.parse(JSON.parse(JSON.stringify(saved)));
  expect(reloaded.customRoles).toEqual([auditor, notes]);
  const replaced = mergeSettings(reloaded, { customRoles: [notes] });
  expect(replaced.customRoles).toEqual([notes]);
  expect(mergeSettings(replaced, { theme: "dark" }).customRoles).toEqual([notes]);
});

it("rejects invalid custom roles and leaves the settings unchanged", () => {
  const role = (patch: Record<string, unknown>) => ({ ...notes, ...patch });
  const many = (count: number) =>
    Array.from({ length: count }, (_, index) => role({ id: `custom.role-${index}`, name: `Role ${index}` }));
  const invalid: unknown[][] = [
    [notes, notes],
    [role({ id: "writer" })],
    [role({ id: "custom.Bad" })],
    [role({ name: "" })],
    [role({ name: "x".repeat(61) })],
    [role({ description: "x".repeat(301) })],
    [role({ identity: "" })],
    [role({ instructions: ["First line\nsecond line"] })],
    [role({ instructions: Array.from({ length: 31 }, (_, index) => `Rule ${index}`) })],
    [role({ base: "custom.x" })],
    many(51),
  ];
  for (const customRoles of invalid)
    expect(settingsPatchSchema.safeParse({ customRoles }).success).toBe(false);
  expect(settingsPatchSchema.safeParse({ customRoles: many(50) }).success).toBe(true);
  const current = mergeSettings(base(), { customRoles: [notes] });
  const before = JSON.stringify(current);
  expect(() => mergeSettings(current, { customRoles: [notes, notes] } as never)).toThrow();
  expect(JSON.stringify(current)).toBe(before);
});
