import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { DEPENDENCY_KIT_PLATFORMS, type DependencyKitPlatform } from "@vera/core";
import {
  type AdvancedValue,
  customConfigSchema,
  modelReferenceSchema,
  parseAdvancedFlag,
  pluginIdSchema,
  sessionIdSchema,
} from "@vera/shared";
import { packagedResources } from "./resources.js";

const commandName = packagedResources ? (process.platform === "win32" ? "vera-cli.cmd" : "vera-cli") : "vera";

export const USAGE = `Usage: ${commandName} run --workbench <dir> --prompt <text>
  [--session <id>] [--data <dir>] [--key-file <file> | --key-env <NAME>]
  [--format jsonl|pretty]
  [--approve all|none] (otherwise prompt on TTY; non-TTY denies)
  [--advanced <key>=<value>]... (session Advanced settings, e.g. toolCallsPerTurn=100, autoCompaction=off)
  --provider replay --script <file>
  --provider openai --model <id>
  --provider custom --base-url <url> --model <id> [--context-window <tokens>] [--max-output <tokens>]
  ${commandName}  (interactive terminal in a VERA workbench)
  ${commandName} chat [--lang en|ro|de|fr]  (offline terminal preview)
  ${commandName} chat --workbench <dir> [--lang en|ro|de|fr] [--session <id>]
    [--model <provider/model>] | --provider chatgpt [--model <id>] | --provider replay --script <file> | --provider openai --model <id> | --provider custom --base-url <url> --model <id>
  ${commandName} plugin install --path <folder|zip> --data <dir>
  ${commandName} plugin list --workbench <dir> --data <dir>
  ${commandName} plugin review --id <id> --workbench <dir> --data <dir>
  ${commandName} plugin trust --id <id> --sha256 <reviewed-hash> --workbench <dir> --data <dir>
  ${commandName} plugin provision --id <id> --workbench <dir> --data <dir>
  ${commandName} catalog check --source <dir>
  ${commandName} catalog build --source <dir> --out <dir>
  ${commandName} catalog keygen --private <file> --public <file>
  ${commandName} catalog sign --release <dir> --key <private-key-file> [--public <file>]
  ${commandName} catalog kit --source <dir> --platform windows-x64|linux-x64 --out <dir> [--pack <id>,...] [--skip <id>,...]
  ${commandName} index --workbench <dir> [--data <dir>]
  ${commandName} search --workbench <dir> --query <text> [--mode hybrid|keyword|semantic]
    [--k 1..20] [--path-glob <glob>] [--data <dir>]

Provider defaults to openai; format defaults to jsonl. Keys: a UTF-8 --key-file
or the environment variable named by --key-env, for any provider; without
either, OPENAI_API_KEY for openai only (never sent to a custom provider).
Workbench chat uses the Desktop profile. Explicit Replay, endpoint and headless runs default to temporary data.
Exit codes: 0=end/help, 1=error/aborted/limit, 2=usage error.`;
export class UsageError extends Error {}
export interface RunOptions {
  kind?: "run";
  workbench: string;
  prompt: string;
  provider: "replay" | "openai" | "custom" | "chatgpt";
  format: "jsonl" | "pretty";
  model: string;
  session?: string;
  data?: string;
  keyFile?: string;
  keyEnv?: string;
  script?: string;
  baseUrl?: string;
  /** A custom endpoint's context window and output limit in tokens; the connection defaults otherwise. */
  contextWindow?: number;
  maxOutputTokens?: number;
  /** Session-scope Advanced values for this run (REQ-FUNC-181db660). */
  advanced?: Record<string, AdvancedValue>;
  approve?: "all" | "none";
}
export type DocumentOptions = {
  workbench: string;
  data?: string;
  query?: string;
  k?: number;
  mode?: "hybrid" | "keyword" | "semantic";
  pathGlob?: string;
  approve?: never;
} & ({ kind: "index" } | { kind: "search" });
function documentCommand(argv: string[]): DocumentOptions {
  const kind = argv[0] as "index" | "search";
  try {
    const { values, tokens } = parseArgs({
      args: argv.slice(1),
      strict: true,
      allowPositionals: false,
      tokens: true,
      options: Object.fromEntries(
        (kind === "index"
          ? ["workbench", "data"]
          : ["workbench", "data", "query", "k", "mode", "path-glob"]
        ).map((name) => [name, { type: "string" as const }]),
      ),
    });
    const seen = new Set<string>();
    for (const token of tokens)
      if (token.kind === "option") {
        if (seen.has(token.name)) throw new UsageError(`Repeated --${token.name}.`);
        seen.add(token.name);
      }
    const text = (name: string) => {
      const value = values[name];
      if (value !== undefined && (typeof value !== "string" || !value.trim() || value.includes("\0")))
        throw new UsageError(`Invalid --${name}.`);
      return value as string | undefined;
    };
    const workbench = text("workbench"),
      data = text("data");
    if (!workbench) throw new UsageError(`${kind} requires --workbench.`);
    const common = { kind, workbench: resolve(workbench), ...(data ? { data: resolve(data) } : {}) };
    if (kind === "index") return { ...common, kind: "index" };
    const query = text("query"),
      rawK = text("k"),
      k = rawK === undefined ? 8 : Number(rawK),
      mode = text("mode") ?? "hybrid",
      pathGlob = text("path-glob");
    if (
      !query ||
      query.length > 1000 ||
      !Number.isInteger(k) ||
      k < 1 ||
      k > 20 ||
      !/^(hybrid|keyword|semantic)$/.test(mode) ||
      (rawK !== undefined && !/^(?:[1-9]|1[0-9]|20)$/.test(rawK))
    )
      throw new UsageError("Invalid search query/k/mode.");
    return {
      ...common,
      kind: "search",
      query,
      k,
      mode: mode as DocumentOptions["mode"] & string,
      ...(pathGlob ? { pathGlob } : {}),
    };
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(error instanceof Error ? error.message : "Invalid arguments.");
  }
}
/** `vera plugin install --path <folder|zip> --data <dir>`: the plugin and its programs install there. */
export interface PluginOptions {
  kind: "plugin-install";
  path: string;
  data: string;
  approve?: never;
}
export type ScopedPluginOptions = {
  workbench: string;
  data: string;
  id?: string;
  sha256?: string;
  approve?: never;
} & (
  | { kind: "plugin-list" }
  | { kind: "plugin-review" }
  | { kind: "plugin-trust" }
  | { kind: "plugin-provision" }
);
function scopedPluginCommand(argv: string[]): ScopedPluginOptions {
  const action = argv[1];
  if (!["list", "review", "trust", "provision"].includes(action ?? ""))
    throw new UsageError("Expected plugin install, list, review, trust or provision.");
  try {
    const { values, tokens } = parseArgs({
      args: argv.slice(2),
      strict: true,
      allowPositionals: false,
      tokens: true,
      options: Object.fromEntries(
        [
          "workbench",
          "data",
          ...(action === "list" ? [] : ["id"]),
          ...(action === "trust" ? ["sha256"] : []),
        ].map((name) => [name, { type: "string" as const }]),
      ),
    });
    const seen = new Set<string>();
    for (const token of tokens)
      if (token.kind === "option") {
        if (seen.has(token.name)) throw new UsageError(`Repeated --${token.name}.`);
        seen.add(token.name);
      }
    const { workbench, data, id, sha256 } = values;
    if (
      !workbench?.trim() ||
      !data?.trim() ||
      workbench.includes("\0") ||
      data.includes("\0") ||
      (action !== "list" && !pluginIdSchema.safeParse(id).success) ||
      (action === "trust" && !/^[0-9a-f]{64}$/.test(sha256 ?? ""))
    )
      throw new UsageError(
        "Scoped plugin commands require --workbench, --data, review/trust --id and trust --sha256.",
      );
    return {
      kind: `plugin-${action}` as ScopedPluginOptions["kind"],
      workbench: resolve(workbench),
      data: resolve(data),
      ...(id ? { id } : {}),
      ...(sha256 ? { sha256 } : {}),
    };
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(error instanceof Error ? error.message : "Invalid arguments.");
  }
}
function pluginCommand(argv: string[]): PluginOptions | ScopedPluginOptions {
  if (argv[1] !== "install") return scopedPluginCommand(argv);
  try {
    const { values, tokens } = parseArgs({
      args: argv.slice(2),
      strict: true,
      allowPositionals: false,
      tokens: true,
      options: { path: { type: "string" }, data: { type: "string" } },
    });
    const seen = new Set<string>();
    for (const token of tokens)
      if (token.kind === "option") {
        if (seen.has(token.name)) throw new UsageError(`Repeated --${token.name}.`);
        seen.add(token.name);
      }
    const path = values.path,
      data = values.data;
    for (const value of [path, data])
      if (value !== undefined && (!value.trim() || value.includes("\0")))
        throw new UsageError("Invalid path.");
    // An explicit data folder: the CLI's default temporary folder would vanish with the installation.
    if (!path || !data) throw new UsageError("plugin install requires --path and --data.");
    return { kind: "plugin-install", path: resolve(path), data: resolve(data) };
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(error instanceof Error ? error.message : "Invalid arguments.");
  }
}
/**
 * `vera catalog check --source <dir>` (the catalog's CI), `vera catalog build --source <dir> --out
 * <dir>` (its release job), `vera catalog keygen --private <file> --public <file>`, `vera catalog sign
 * --release <dir> --key <file> [--public <file>]` (index signing) and `vera catalog kit --source <dir>
 * --platform <platform> --out <dir> [--pack <id>,...] [--skip <id>,...]` (the offline dependency kit of one platform,
 * or of chosen packs).
 */
export type CatalogOptions = { approve?: never } & (
  | { kind: "catalog-check"; source: string }
  | { kind: "catalog-build"; source: string; out: string }
  | { kind: "catalog-keygen"; privateKey: string; publicKey: string }
  | { kind: "catalog-sign"; release: string; key: string; publicKey?: string }
  | {
      kind: "catalog-kit";
      source: string;
      platform: DependencyKitPlatform;
      out: string;
      skip?: string[];
      packs?: string[];
    }
);
const CATALOG_ACTIONS = {
  check: ["source"],
  build: ["source", "out"],
  keygen: ["private", "public"],
  sign: ["release", "key", "public"],
  kit: ["source", "platform", "out", "skip", "pack"],
} as const;
function catalogCommand(argv: string[]): CatalogOptions {
  const action = argv[1] as keyof typeof CATALOG_ACTIONS;
  if (!Object.hasOwn(CATALOG_ACTIONS, action ?? ""))
    throw new UsageError("Expected catalog check, build, keygen, sign or kit.");
  try {
    const { values, tokens } = parseArgs({
      args: argv.slice(2),
      strict: true,
      allowPositionals: false,
      tokens: true,
      options: Object.fromEntries(CATALOG_ACTIONS[action].map((name) => [name, { type: "string" as const }])),
    });
    const seen = new Set<string>();
    for (const token of tokens)
      if (token.kind === "option") {
        if (seen.has(token.name)) throw new UsageError(`Repeated --${token.name}.`);
        seen.add(token.name);
      }
    const { platform, skip, pack, ...paths } = values as Record<string, string | undefined>;
    for (const value of Object.values(paths))
      if (value !== undefined && (!value.trim() || value.includes("\0")))
        throw new UsageError("Invalid path.");
    const path = (name: string) => {
      const value = paths[name];
      if (!value) throw new UsageError(`catalog ${action} requires --${name}.`);
      return resolve(value);
    };
    if (action === "check") return { kind: "catalog-check", source: path("source") };
    if (action === "build") return { kind: "catalog-build", source: path("source"), out: path("out") };
    if (action === "kit") {
      if (!DEPENDENCY_KIT_PLATFORMS.some((name) => name === platform))
        throw new UsageError("catalog kit requires --platform windows-x64 or linux-x64.");
      const skipped = skip === undefined ? undefined : skip.split(",").map((id) => id.trim());
      if (skipped?.some((id) => !pluginIdSchema.safeParse(id).success))
        throw new UsageError("catalog kit --skip takes plugin ids separated by commas.");
      const packs = pack === undefined ? undefined : pack.split(",").map((id) => id.trim());
      if (packs?.some((id) => !/^[a-z0-9-]{1,64}$/.test(id)))
        throw new UsageError("catalog kit --pack takes pack ids separated by commas.");
      return {
        kind: "catalog-kit",
        source: path("source"),
        platform: platform as DependencyKitPlatform,
        out: path("out"),
        ...(skipped ? { skip: skipped } : {}),
        ...(packs ? { packs } : {}),
      };
    }
    if (action === "keygen")
      return { kind: "catalog-keygen", privateKey: path("private"), publicKey: path("public") };
    return {
      kind: "catalog-sign",
      release: path("release"),
      key: path("key"),
      ...(paths.public ? { publicKey: path("public") } : {}),
    };
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(error instanceof Error ? error.message : "Invalid arguments.");
  }
}
export function parseCommand(
  argv: string[],
): RunOptions | DocumentOptions | PluginOptions | ScopedPluginOptions | CatalogOptions | undefined {
  if (argv.length === 1 && ["help", "--help", "-h"].includes(argv[0] ?? "")) return;
  if (argv[0] === "index" || argv[0] === "search") return documentCommand(argv);
  if (argv[0] === "plugin") return pluginCommand(argv);
  if (argv[0] === "catalog") return catalogCommand(argv);
  if (argv[0] !== "run") throw new UsageError("Expected command run, plugin, catalog, index or search.");
  const parsed = parseSessionOptions(argv.slice(1), "run");
  if (!parsed.prompt) throw new UsageError("run requires --workbench and --prompt.");
  return { ...parsed, prompt: parsed.prompt };
}

export type SessionOptions = Omit<RunOptions, "prompt" | "format" | "approve" | "kind">;

/** Parse the shared connection options, excluding headless-only controls from chat. */
export function parseSessionOptions(args: string[], command: "run" | "chat") {
  try {
    const { values, tokens } = parseArgs({
      args,
      strict: true,
      allowPositionals: false,
      tokens: true,
      options: Object.fromEntries(
        [
          "workbench",
          ...(command === "run" ? ["prompt", "format", "approve"] : []),
          "session",
          "data",
          "key-file",
          "key-env",
          "provider",
          "script",
          "model",
          "base-url",
          "context-window",
          "max-output",
        ]
          .map((key): [string, { type: "string"; multiple?: boolean }] => [key, { type: "string" }])
          .concat([["advanced", { type: "string", multiple: true }]]),
      ),
    });
    const seen = new Set<string>();
    for (const token of tokens) {
      if (token.kind !== "option" || token.name === "advanced") continue;
      if (seen.has(token.name)) throw new UsageError(`Repeated option --${token.name}.`);
      seen.add(token.name);
    }
    const text = (key: string): string | undefined => {
      const value = values[key];
      if (value !== undefined && (typeof value !== "string" || !value.trim() || value.includes("\0")))
        throw new UsageError(`Invalid --${key}.`);
      return value as string | undefined;
    };
    const workbench = text("workbench"),
      prompt = text("prompt");
    if (!workbench) throw new UsageError(`${command} requires --workbench.`);
    const provider = text("provider") ?? "openai",
      format = text("format") ?? "jsonl";
    if (!(command === "chat" && provider === "chatgpt") && !["replay", "openai", "custom"].includes(provider))
      throw new UsageError("Invalid --provider.");
    if (format !== "jsonl" && format !== "pretty") throw new UsageError("Invalid --format.");
    const script = text("script"),
      model = text("model"),
      baseUrl = text("base-url"),
      session = text("session"),
      data = text("data"),
      keyFile = text("key-file"),
      keyEnv = text("key-env");
    const tokenCount = (key: string): number | undefined => {
      const value = text(key);
      if (value === undefined) return undefined;
      if (!/^[1-9]\d{0,8}$/.test(value)) throw new UsageError(`Invalid --${key}.`);
      return Number(value);
    };
    const contextWindow = tokenCount("context-window"),
      maxOutputTokens = tokenCount("max-output");
    if ((contextWindow || maxOutputTokens) && provider !== "custom")
      throw new UsageError("--context-window and --max-output need --provider custom.");
    if (keyEnv !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyEnv))
      throw new UsageError("Invalid --key-env.");
    if (keyFile && keyEnv) throw new UsageError("Use --key-file or --key-env, not both.");
    const approve = text("approve");
    if (approve !== undefined && approve !== "all" && approve !== "none")
      throw new UsageError("Invalid --approve.");
    if (session && !sessionIdSchema.safeParse(session).success) throw new UsageError("Invalid --session.");
    const advanced: Record<string, AdvancedValue> = {};
    for (const flag of (values.advanced as string[] | undefined) ?? []) {
      const parsed = parseAdvancedFlag(flag);
      if (!parsed) throw new UsageError(`Invalid --advanced ${flag}.`);
      advanced[parsed.key] = parsed.value;
    }
    if (
      provider === "replay"
        ? !script || !!model || !!baseUrl
        : provider === "chatgpt"
          ? !!script || !!baseUrl || !!keyFile || !!keyEnv
          : !model || !!script || (provider === "custom" ? !baseUrl : !!baseUrl)
    )
      throw new UsageError("Incompatible or missing provider options.");
    if (
      model &&
      !modelReferenceSchema.safeParse(`${provider === "custom" ? "custom:cli" : provider}/${model}`).success
    )
      throw new UsageError("Invalid --model.");
    if (
      provider === "custom" &&
      !customConfigSchema.safeParse({
        name: "CLI",
        baseUrl,
        model,
        ...(contextWindow ? { contextWindow } : {}),
        ...(maxOutputTokens ? { maxOutputTokens } : {}),
      }).success
    )
      throw new UsageError("Invalid custom provider configuration.");
    return {
      workbench: resolve(workbench),
      ...(prompt === undefined ? {} : { prompt }),
      provider: provider as RunOptions["provider"],
      format: format as RunOptions["format"],
      model: model ?? (provider === "replay" ? "script" : ""),
      ...(script ? { script: resolve(script) } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      ...(contextWindow ? { contextWindow } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
      ...(session ? { session } : {}),
      ...(data ? { data: resolve(data) } : {}),
      ...(keyFile ? { keyFile: resolve(keyFile) } : {}),
      ...(keyEnv ? { keyEnv } : {}),
      ...(approve ? { approve: approve as NonNullable<RunOptions["approve"]> } : {}),
      ...(Object.keys(advanced).length ? { advanced } : {}),
    };
  } catch (error) {
    if (error instanceof UsageError) throw error;
    // Node's parser diagnostic includes untrusted option values; the output boundary scrubs it.
    throw new UsageError(error instanceof Error ? error.message : "Invalid arguments.");
  }
}
