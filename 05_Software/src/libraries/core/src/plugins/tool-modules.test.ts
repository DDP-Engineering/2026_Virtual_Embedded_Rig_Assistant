import { expect, it, vi } from "vitest";
import type { LoadedPlugin } from "./store.js";
import { loadPluginToolModule, loadPluginTools, UntrustedToolModuleError } from "./tool-modules.js";

/** A plugin that declares tools but whose package is not an authenticated official catalog package. */
function unverified(id: string, tier = "community"): LoadedPlugin {
  return {
    manifest: { id, requires: [], tools: { entry: "dist/tools.mjs", names: [`${id}_tool`] } },
    record: { tier, source: { kind: "catalog" }, sha256: "0".repeat(64) },
    readToolModule: vi.fn(async () => new TextEncoder().encode("throw Error('must not run')")),
  } as unknown as LoadedPlugin;
}

it("reports a plugin whose tools stay off because its package is not authenticated, and never runs it", async () => {
  const community = unverified("community-tools");
  const errors: [unknown, string][] = [];
  const modules = await loadPluginTools([community], { root: "unused" }, (error, plugin) =>
    errors.push([error, plugin.manifest.id]),
  );
  expect(modules.tools).toEqual([]);
  expect(errors).toHaveLength(1);
  expect(errors[0]?.[1]).toBe("community-tools");
  expect(errors[0]?.[0]).toBeInstanceOf(UntrustedToolModuleError);
  expect(String(errors[0]?.[0])).toContain("community-tools");
  expect(community.readToolModule).not.toHaveBeenCalled();
});

it("leaves direct callers' result unchanged and only calls the untrusted callback", async () => {
  const official = unverified("official-unsigned", "official");
  const untrusted = vi.fn();
  await expect(loadPluginToolModule(official, { root: "unused" }, untrusted)).resolves.toBeUndefined();
  expect(untrusted).toHaveBeenCalledOnce();
  await expect(loadPluginToolModule(official, { root: "unused" })).resolves.toBeUndefined();
});
