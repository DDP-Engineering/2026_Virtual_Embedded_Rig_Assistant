import { expect, it, vi } from "vitest";

vi.mock("./provisioning.js", () => ({ createCliProvisioner: vi.fn() }));
const { pluginProgramsReady } = await import("./plugin.js");

it("counts only the programs a plugin needs, as the desktop does", () => {
  const ready = { name: "tool", kind: "download", state: "ready" } as const;
  const optional = { name: "extra", kind: "download", state: "missing", optional: true } as const;
  expect(pluginProgramsReady([ready, optional])).toBe(true);
  expect(pluginProgramsReady([ready, { ...optional, optional: undefined }])).toBe(false);
  expect(pluginProgramsReady([{ ...ready, state: "unavailable" }])).toBe(false);
});
