import { expect, it, vi } from "vitest";
import type { ToolContext, ToolDefinition } from "../tools/context.js";
import type { LoadedPlugin } from "./store.js";
import {
  loadPluginToolModule,
  loadPluginTools,
  mergePluginTools,
  UntrustedToolModuleError,
} from "./tool-modules.js";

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

it("runs the one plugin whose tool matches the arguments when several provide it", async () => {
  const provider = (kind: string) =>
    ({
      name: "apply_candidate",
      class: "write",
      description: `Applies ${kind}.`,
      matches: async (_ctx: ToolContext, args: unknown) => (args as { kinds: string[] }).kinds.includes(kind),
      prepare: async () => `${kind} prepared`,
    }) as unknown as ToolDefinition;
  const [tool, ...rest] = mergePluginTools([provider("board"), provider("part")]);
  expect(rest).toEqual([]);
  expect(tool?.description).toBe("Applies board. Applies part.");
  const prepare = async (...kinds: string[]) =>
    tool?.prepare?.({} as ToolContext, { kinds }, new AbortController().signal);
  await expect(prepare("board")).resolves.toBe("board prepared");
  await expect(prepare("part")).resolves.toBe("part prepared");
  await expect(prepare()).rejects.toThrow("No enabled provider");
  await expect(prepare("board", "part")).rejects.toThrow("No enabled provider");
});
