import type { ImageContent } from "@earendil-works/pi-ai";
import { type AdvancedKey, type AdvancedValueOf, advancedSettings, type PermissionMode } from "@vera/shared";
import type { z } from "zod";
import type { PluginArtifactAccess } from "../artifacts/plugin-access.js";
import type { ArtifactHost } from "../artifacts/store.js";
import type { DocumentKnowledge } from "../knowledge/search.js";
import type { CaptureWriteAccess } from "../plugins/capture-port.js";
import type { PartsSearcher } from "../plugins/parts-port.js";
import type { PluginProgramHook } from "../plugins/program-extension.js";
import type { ProgramContext } from "../plugins/program-tools.js";
import type { PluginStore } from "../plugins/store.js";
import type { WorkerPool } from "../ports.js";
import type { SkillCatalog } from "../skills/catalog.js";
import type { WebDownloads } from "../web/downloads.js";
import type { WebProvider } from "../web/provider.js";
import { PathGuard } from "../workbench/path-guard.js";
import type { AskUser } from "./ask-user.js";
import type { AgentBrowserPort } from "./browser.js";
import type { ChangeHost, PluginChangeHost, PreparedChange } from "./changes.js";
import type { StoredCredentials } from "./credential-get.js";
import type { DelegatedSessionToolHost } from "./delegated-sessions.js";
import type { HelpHost } from "./help.js";
import type { AgentMemory } from "./memory.js";
import type { TerminalReader } from "./terminal-read.js";
import type { TodoHost } from "./todo.js";

export interface ReadFingerprint {
  sha256: string;
  mtimeMs: number;
  asText?: true;
  encoding?: string;
}
export interface ToolContext {
  delegated?: true;
  delegation?: DelegatedSessionToolHost;
  terminals?: TerminalReader;
  root: string;
  hasDeliveredImage?: (path: string) => boolean;
  permissionMode?: () => PermissionMode;
  advanced?: <K extends AdvancedKey>(key: K) => AdvancedValueOf<K>;
  bypassSignal?: () => AbortSignal;
  additionalFolders?: () => readonly string[];
  workers?: WorkerPool;
  lastReads: Map<string, ReadFingerprint>;
  change?: ChangeHost | PluginChangeHost;
  artifactWrite?: PluginArtifactAccess;
  artifacts?: ArtifactHost;
  todos?: TodoHost;
  memory?: AgentMemory;
  askUser?: AskUser;
  knowledge?: DocumentKnowledge;
  web?: WebProvider;
  browser?: AgentBrowserPort;
  downloads?: WebDownloads;
  parts?: PartsSearcher;
  skills?: SkillCatalog;
  help?: HelpHost;
  storedCredentials?: StoredCredentials;
  programs?: ProgramContext;
  pluginPrograms?: ReadonlyMap<string, PluginProgramHook>;
  wiresharkPackage?: string;
  liveCapture?: { packageSha256: string; access: CaptureWriteAccess };
  pluginBuilder?: PluginStore;
  managedRoots?: readonly string[];
}
export interface ToolDefinition {
  matches?(ctx: ToolContext, args: unknown, signal: AbortSignal): Promise<boolean>;
  available?(ctx: ToolContext): boolean;
  publish?(ctx: ToolContext, args: unknown, output: string): string | Record<string, unknown>;
  name: string;
  class: "read" | "write" | "session" | "program";
  description: string;
  requiresImages?: true;
  params: z.ZodType;
  /** Parameters for one tool context, when they depend on it; `params` otherwise. */
  paramsFor?(ctx: ToolContext): z.ZodType;
  repair?(args: unknown): unknown;
  prepare?(ctx: ToolContext, args: unknown, signal: AbortSignal): Promise<PreparedChange>;
  execute(
    ctx: ToolContext,
    args: unknown,
    signal: AbortSignal,
    callId?: string,
    deferPublish?: boolean,
  ): Promise<Record<string, unknown> & { image?: ImageContent; onPublish?: () => void; committed?: true }>;
}
export function createToolContext(root: string, workers?: WorkerPool): ToolContext {
  return { root, ...(workers ? { workers } : {}), lastReads: new Map() };
}

export function toolLimit<K extends AdvancedKey>(ctx: ToolContext, key: K): AdvancedValueOf<K> {
  return ctx.advanced ? ctx.advanced(key) : (advancedSettings[key].default as AdvancedValueOf<K>);
}

export function toolSignal(ctx: ToolContext, signal: AbortSignal): AbortSignal {
  return ctx.permissionMode?.() === "bypass" && ctx.bypassSignal
    ? AbortSignal.any([signal, ctx.bypassSignal()])
    : signal;
}
export function toolExcludedRoots(ctx: ToolContext): readonly string[] {
  return [...(ctx.managedRoots ?? []), ...(ctx.pluginBuilder ? [ctx.pluginBuilder.root] : [])];
}
export async function toolPathGuard(
  ctx: ToolContext,
  additional = false,
  options: { allowRunLogs?: boolean; allowSessionAttachments?: boolean } = {},
): Promise<PathGuard> {
  const bypass = ctx.permissionMode?.() === "bypass" && (!ctx.delegated || !!ctx.bypassSignal);
  const grantedFolders = additional && !ctx.delegated;
  const excluded = toolExcludedRoots(ctx);
  if (!bypass) {
    const folders = grantedFolders ? [...(ctx.additionalFolders?.() ?? [])] : [];
    const version = JSON.stringify(folders);
    return PathGuard.create(
      ctx.root,
      ctx.root,
      "workbench",
      () => {
        if (grantedFolders && JSON.stringify(ctx.additionalFolders?.() ?? []) !== version)
          throw Error(
            "Additional folder access was revoked. Retry under the current workbench configuration.",
          );
      },
      excluded,
      folders,
      options,
    );
  }
  const epoch = ctx.bypassSignal?.();
  return PathGuard.create(
    ctx.root,
    ctx.root,
    "filesystem",
    () => {
      epoch?.throwIfAborted();
      if (ctx.permissionMode?.() !== "bypass")
        throw Error("Bypass file access was revoked. Retry under the current permission mode.");
    },
    excluded,
    [],
    options,
  );
}
