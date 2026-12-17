import { builtinToolNames, delegatedSessionToolNames, memoryAgentToolNames } from "@vera/shared";
import { pluginArtifactAccess } from "../artifacts/plugin-access.js";
import { browserToolNames } from "../tools/browser.js";
import { commitChange } from "../tools/changes.js";
import { type ToolContext, type ToolDefinition, toolExcludedRoots } from "../tools/context.js";
import type { PrepareCaptureFrame } from "./capture-port.js";
import type { PartsProvider, PartsProviderHost } from "./parts-port.js";
import type { PluginProgramHook, PluginProgramPrepare } from "./program-extension.js";
import type { LoadedPlugin } from "./store.js";
import { type ToolModuleTrust, trustedToolModule } from "./tool-module-trust.js";

/** A catalog module is self-contained and declares the tools the host may register. */
export interface PluginToolModule {
  tools: readonly ToolDefinition[];
  lifecycle?: PluginLifecycle;
  prepareProgram?: PluginProgramPrepare;
  prepareCaptureFrame?: PrepareCaptureFrame;
  createPartsProvider?(host: PartsProviderHost): PartsProvider;
}

const reserved = new Set<string>([
  ...builtinToolNames,
  ...delegatedSessionToolNames,
  ...browserToolNames,
  ...memoryAgentToolNames,
]);
export interface PluginLifecycle {
  stop(owner: object, sessionId?: string): Promise<void> | undefined;
  forget(owner: object, sessionId: string): void;
}

const classes = new Set(["read", "write", "session", "program"]);

function validModule(value: unknown, names: readonly string[]): value is PluginToolModule {
  if (!value || typeof value !== "object" || !("tools" in value) || !Array.isArray(value.tools)) return false;
  if (
    "lifecycle" in value &&
    (!value.lifecycle ||
      typeof value.lifecycle !== "object" ||
      !("stop" in value.lifecycle) ||
      typeof value.lifecycle.stop !== "function" ||
      !("forget" in value.lifecycle) ||
      typeof value.lifecycle.forget !== "function")
  )
    return false;
  if (
    ("prepareProgram" in value && typeof value.prepareProgram !== "function") ||
    ("createPartsProvider" in value && typeof value.createPartsProvider !== "function") ||
    ("prepareCaptureFrame" in value && typeof value.prepareCaptureFrame !== "function")
  )
    return false;
  return (
    value.tools.length === names.length &&
    value.tools.every(
      (tool, i) =>
        tool &&
        tool.name === names[i] &&
        !reserved.has(tool.name) &&
        classes.has(tool.class) &&
        typeof tool.description === "string" &&
        typeof tool.params?.safeParse === "function" &&
        typeof tool.execute === "function" &&
        (!["write", "program"].includes(tool.class) || typeof tool.prepare === "function"),
    )
  );
}

/** The error a plugin's declared tools give when its package cannot be authenticated (C14). */
export class UntrustedToolModuleError extends Error {
  constructor(id: string) {
    super(
      `The tools of ${id} were not loaded: only a package verified against the official catalog can add tools. Reinstall it from the catalog if it is an official plugin.`,
    );
    this.name = "UntrustedToolModuleError";
  }
}

/**
 * Loads exact authenticated bytes. A file replaced after verification can never become an import.
 * An unauthenticated module is not loaded; `untrusted` hears about it, so it is never dropped silently.
 */
export async function loadPluginToolModule(
  plugin: LoadedPlugin,
  trust: ToolModuleTrust,
  untrusted?: () => void,
): Promise<PluginToolModule | undefined> {
  const declaration = plugin.manifest.tools;
  if (!declaration || !plugin.readToolModule) return undefined;
  if (!(await trustedToolModule(plugin, trust))) {
    untrusted?.();
    return undefined;
  }
  const bytes = await plugin.readToolModule();
  const url = `data:text/javascript;base64,${Buffer.from(bytes).toString("base64")}`;
  const { default: module } = await import(/* @vite-ignore */ url);
  if (!validModule(module, declaration.names)) throw Error(`Invalid tool module for ${plugin.manifest.id}.`);
  return { ...module, tools: module.tools.map(scopeTool) };
}

/** The module gets the current call's authorities without the host's session store or credential service. */
function scopeTool(tool: ToolDefinition): ToolDefinition {
  const { available, matches, prepare, publish } = tool;
  const scope = (ctx: ToolContext): ToolContext => {
    const { programs, change, artifacts } = ctx;
    return {
      root: ctx.root,
      lastReads: ctx.lastReads,
      managedRoots: toolExcludedRoots(ctx),
      ...(ctx.delegated && { delegated: ctx.delegated }),
      ...(ctx.permissionMode && { permissionMode: ctx.permissionMode }),
      ...(ctx.advanced && { advanced: ctx.advanced }),
      ...(ctx.bypassSignal && { bypassSignal: ctx.bypassSignal }),
      ...(ctx.parts && { parts: ctx.parts }),
      ...(ctx.liveCapture && { liveCapture: ctx.liveCapture }),
      ...(ctx.wiresharkPackage && { wiresharkPackage: ctx.wiresharkPackage }),
      ...(artifacts && { artifactWrite: pluginArtifactAccess(artifacts) }),
      ...(programs && {
        programs: {
          ...programs,
          host: {
            runner: programs.host.runner,
            clock: programs.host.clock,
            plugins: (signal) => programs.host.plugins(signal),
            resolver: programs.host.resolver,
          },
        },
      }),
      ...(change && {
        change: {
          queue: change.queue,
          sessionId: change.sessionId,
          turnId: change.turnId,
          callId: change.callId,
          now: () => change.now(),
          assertWritable: () => change.assertWritable?.(),
          commit: (options) => commitChange({ ...options, ctx }),
        },
      }),
    };
  };
  return {
    ...tool,
    ...(available && { available: (ctx) => available(scope(ctx)) }),
    ...(matches && { matches: (ctx, args, signal) => matches(scope(ctx), args, signal) }),
    ...(prepare && { prepare: (ctx, args, signal) => prepare(scope(ctx), args, signal) }),
    ...(publish && { publish: (ctx, args, output) => publish(scope(ctx), args, output) }),
    execute: (ctx, args, signal, callId, deferPublish) =>
      tool.execute(scope(ctx), args, signal, callId, deferPublish),
  };
}

export async function loadPluginTools(
  plugins: readonly LoadedPlugin[],
  trust: ToolModuleTrust,
  onError?: (error: unknown, plugin: LoadedPlugin) => void,
): Promise<{
  tools: ToolDefinition[];
  lifecycle: PluginLifecycle[];
  programs: ReadonlyMap<string, PluginProgramHook>;
}> {
  const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin]));
  const availability = new Map<string, boolean>();
  const enabled = (plugin: LoadedPlugin): boolean => {
    const id = plugin.manifest.id;
    const known = availability.get(id);
    if (known !== undefined) return known;
    // Refuse a dependency cycle while the chain is being visited.
    availability.set(id, false);
    const available = plugin.manifest.requires.every((required) => {
      const dependency = byId.get(required);
      return dependency !== undefined && enabled(dependency);
    });
    availability.set(id, available);
    return available;
  };
  const pending = new Map<string, Promise<PluginToolModule | undefined>>();
  const load = (plugin: LoadedPlugin): Promise<PluginToolModule | undefined> => {
    const id = plugin.manifest.id;
    const existing = pending.get(id);
    if (existing) return existing;
    const operation = (async () => {
      for (const required of plugin.manifest.requires) {
        const dependency = byId.get(required);
        if (!dependency || (dependency.manifest.tools && !(await load(dependency)))) return undefined;
      }
      return loadPluginToolModule(plugin, trust, () =>
        onError?.(new UntrustedToolModuleError(plugin.manifest.id), plugin),
      );
    })().catch((error: unknown) => {
      onError?.(error, plugin);
      return undefined;
    });
    pending.set(id, operation);
    return operation;
  };
  const active = plugins.filter((plugin) => plugin.manifest.tools && enabled(plugin));
  const loaded = new Map(
    await Promise.all(active.map(async (plugin) => [plugin.manifest.id, await load(plugin)] as const)),
  );
  const tools = active.flatMap((plugin) => loaded.get(plugin.manifest.id)?.tools ?? []);
  const programs = new Map<string, PluginProgramHook>();
  for (const plugin of active) {
    const prepare = loaded.get(plugin.manifest.id)?.prepareProgram;
    if (prepare) programs.set(plugin.manifest.id, { packageSha256: plugin.record.sha256, prepare });
  }
  return {
    tools: mergePluginTools(tools),
    lifecycle: active.flatMap((plugin) => loaded.get(plugin.manifest.id)?.lifecycle ?? []),
    programs,
  };
}

export function mergePluginTools(tools: readonly ToolDefinition[]): ToolDefinition[] {
  const groups = new Map<string, ToolDefinition[]>();
  for (const tool of tools) {
    const group = groups.get(tool.name);
    if (group) group.push(tool);
    else groups.set(tool.name, [tool]);
  }
  return [...groups.values()].flatMap((group) => {
    const [first] = group;
    if (!first) return [];
    if (!group.every((tool) => tool.class === "write" && tool.matches && tool.prepare))
      return group.length === 1 ? group : [];
    const select = async (ctx: ToolContext, args: unknown, signal: AbortSignal) => {
      const matches = [];
      for (const tool of group) if (await tool.matches?.(ctx, args, signal)) matches.push(tool);
      const [match] = matches;
      if (matches.length !== 1 || !match?.prepare)
        throw Error(`No enabled provider matches ${first.name} arguments.`);
      return { tool: match, prepare: match.prepare };
    };
    return [
      {
        ...first,
        description: group.map(({ description }) => description).join(" "),
        prepare: async (ctx, args, signal) => (await select(ctx, args, signal)).prepare(ctx, args, signal),
        execute: async (ctx, args, signal) =>
          (await select(ctx, args, signal)).tool.execute(ctx, args, signal),
      } satisfies ToolDefinition,
    ];
  });
}
