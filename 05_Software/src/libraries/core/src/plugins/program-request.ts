import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { hostname, networkInterfaces } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
  classifyCommand,
  LAB_REGISTRY_PATH,
  type PluginRisk,
  type ProgramApproval,
  programArgumentRefusal,
  veraError,
} from "@vera/shared";
import {
  ApplicationDataAccessError,
  type GuardedPath,
  PathGuard,
  validateRelativePath,
  windowsNameAlias,
} from "../workbench/path-guard.js";
import type { ClaimedResources, ProgramResource } from "./resource-registry.js";
import type { LoadedPlugin } from "./store.js";

export interface ProgramFile {
  readonly arg: number;
  readonly path: string;
  readonly sha256: string;
}
export interface ProgramDirectory {
  readonly arg: number;
  readonly path: string;
}
/** The run_program approval request (architecture §4); its requestSha256 binds the approval. */
export type ProgramChangeRequest =
  | (ProgramRequestBase & { readonly tool: "run_program" })
  | (ProgramRequestBase & { readonly tool: "run_command" });
interface ProgramRequestBase {
  /** Shell execution options bound into the exact command approval. */
  readonly command?: {
    readonly originalCwd: string;
    readonly background: boolean;
    readonly timeoutMs: number | null;
  };
  readonly workbench: string;
  readonly sessionId: string;
  readonly turnId: string;
  readonly callId: string;
  readonly pluginId: string;
  readonly pluginSha256: string;
  readonly trial: boolean;
  readonly program: string;
  readonly executable: string;
  /** Leading arguments the resolver adds before the program's own (part of what the approval covers). */
  readonly executableArgs: readonly string[];
  readonly programVersion: string | null;
  readonly args: readonly string[];
  /** Workbench-relative working directory, or canonical absolute outside path in Bypass. */
  readonly cwd: string;
  readonly risk: PluginRisk;
  /** Host-owned commands that require a fresh operator decision even in an automatic mode. */
  readonly explicitUserApproval?: true;
  /** The word an irreversible command's approval needs typed; null for other risks. */
  readonly confirm: string | null;
  readonly notes: readonly string[];
  /** Arguments naming existing files in the host's scope, with the bytes the approval covers. */
  readonly files: readonly ProgramFile[];
  /** Outside directory arguments use canonical absolute paths without content hashes. */
  readonly directories?: readonly ProgramDirectory[];
  /** Indexes of arguments that are paths on the connected device (the program's `deviceOptions`), never host files. */
  readonly deviceArgs?: readonly number[];
  /** Bench resources the run reserves (absent without a claim), and the registry bytes they come from. */
  readonly resources?: readonly ProgramResource[];
  readonly registry?: { readonly path: string; readonly sha256: string; readonly lookup?: string };
  /**
   * What the command will record, read from its program when the request is prepared (the files of a Git
   * commit). The approval covers it: a different list at the start of the run voids the approval.
   */
  readonly preview?: string;
  /**
   * A HIL plan run (`hil run`): every operation, file and reservation the approval covers beyond the call's own
   * arguments (spec REQ-DATA-5f714098 §5). Hashed with the request; not part of the approval event.
   */
  readonly plan?: Readonly<Record<string, unknown>>;
}
export interface ProgramRequestInput {
  workbench: string;
  excludedRoots?: readonly string[];
  /** Current host-owned tool policy; standalone callers remain workbench-confined. */
  pathGuard?: PathGuard;
  plugin: LoadedPlugin;
  program: string;
  /** The resolved executable path; resolving it is the caller's job. */
  executable: string;
  /** The resolver's leading arguments, if any. */
  executableArgs?: readonly string[] | undefined;
  /** The agent's arguments only: never a launcher, download prefix or program prefix. */
  args: readonly string[];
  cwd?: string | undefined;
  sessionId: string;
  turnId: string;
  callId: string;
  signal?: AbortSignal | undefined;
  /** The platform whose path rules apply; `process.platform` by default. */
  platform?: NodeJS.Platform | undefined;
  /** Registry resources the call names (program-tools reads them). */
  claimed?: ClaimedResources | undefined;
  /** Initial file bindings for a safe program the host runs without requesting approval. */
  safeFileSnapshot?: readonly ProgramFile[] | undefined;
}
const denied = (params: Record<string, string | number>) => ({ ...veraError("DENIED"), params });
const declares = (plugin: LoadedPlugin, program: string) => Object.hasOwn(plugin.manifest.programs, program);

/** The one enabled plugin declaring `program`; DENIED `undeclared` or `ambiguous` otherwise. */
export function findProgram(enabled: readonly LoadedPlugin[], program: string): LoadedPlugin {
  const found = enabled.filter((plugin) => declares(plugin, program));
  if (found.length > 1) throw denied({ reason: "ambiguous" });
  const [plugin] = found;
  if (!plugin) throw denied({ reason: "undeclared" });
  return plugin;
}
function sha256(path: string, signal: AbortSignal | undefined): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(path, signal ? { signal } : {})
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}
/** A stream type suffix Windows ignores: the default data stream of a file or the index of a folder. */
const STREAM_SUFFIX = /(?:::\$DATA|::\$INDEX_ALLOCATION|:\$I30:\$INDEX_ALLOCATION)$/i;
/**
 * The name Windows opens for one path segment: trailing dots and spaces go first, then one stream type
 * suffix, so `app.bin::$DATA.` opens `app.bin` while `app.bin.::$DATA` names `app.bin.`.
 */
function windowsSegment(part: string, literal = false): string {
  if (part === "." || part === "..") return part;
  // Inside `\\?\` Windows keeps trailing dots and spaces; only the stream type suffix still applies.
  const trimmed = literal ? part : part.replace(/[. ]+$/, "");
  const stream = STREAM_SUFFIX.exec(trimmed);
  return stream ? trimmed.slice(0, stream.index) : trimmed;
}
const inside = (root: string, path: string) => {
  const rest = relative(root, path);
  return rest !== ".." && !/^\.\.[\\/]/.test(rest) && !isAbsolute(rest);
};
async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}
/**
 * Whether a share host names this machine, judged without the network: localhost, loopback addresses
 * (`[::1]`, `0--1.ipv6-literal.net`), this machine's host name with or without a domain, and the
 * addresses of its network interfaces. Other names of this machine (DNS aliases) are not recognised.
 */
function localHost(host: string): boolean {
  let name = host.toLowerCase().replace(/^\[(.*)\]$/, "$1");
  if (name.endsWith(".ipv6-literal.net")) name = name.slice(0, -17).replaceAll("-", ":").replace(/s.*$/, "");
  if (name === "localhost" || /^127\./.test(name) || /^(?:0*:)*:?0*1$/.test(name)) return true;
  if (name.split(".")[0] === hostname().toLowerCase().split(".")[0]) return true;
  return Object.values(networkInterfaces()).some((addresses) =>
    (addresses ?? []).some((address) => address.address.toLowerCase().replace(/%.*$/, "") === name),
  );
}
/**
 * The Windows reading of an argument: a drive-relative `X:rest` is relative to the working directory on
 * its drive and to the drive root elsewhere (programs start without `=X:` variables), and every segment
 * is reduced to the name Windows opens (`\\?\` names are taken literally). A segment still holding `:`
 * names a stream of its base. `\\?\X:` and `\\.\X:` name the same files as `X:`; a rooted `\x` is on
 * the working directory's drive. `unmapped` marks a path VERA cannot map into the workbench without
 * reading it: a share path on this machine or a path under a volume or device (`\\?\Volume{…}\…`).
 * `remote` marks a share path on another host, which is never read: opening it would connect there.
 */
function windowsPath(
  value: string,
  cwd: string,
): { path: string; stream?: string; unmapped?: true; remote?: true; device?: true } {
  let path = value.replaceAll("\\", "/");
  // Windows passes `\\?\` and the NT `\??\` prefix on without normalising; `//?/` is normalised like `\\.\`.
  const literal = value.startsWith("\\\\?\\") || value.startsWith("\\??\\");
  const device = /^\/\/[?.]\/(.*)$/s.exec(path) ?? /^\/\?\?\/(.*)$/s.exec(path);
  if (device) {
    const rest = device[1] ?? "";
    if (/^unc\//i.test(rest)) path = `//${rest.slice(4)}`;
    else if (/^[A-Za-z]:(?:\/|$)/.test(rest)) path = rest;
    // A bare device such as `\\.\COM10` is no file; a path below a volume or device cannot be mapped.
    else return rest.includes("/") ? { path, unmapped: true } : { path, device: true };
  }
  if (path.startsWith("//"))
    return localHost(path.slice(2).split("/")[0] ?? "") ? { path, unmapped: true } : { path, remote: true };
  if (path.startsWith("/") && cwd[1] === ":") path = `${cwd.slice(0, 2)}${path}`;
  const drive = /^([A-Za-z]):(?!\/)(.*)$/s.exec(path);
  if (drive) {
    const [, letter = "", rest = ""] = drive;
    path =
      letter.toLowerCase() === cwd.slice(0, 1).toLowerCase() && cwd[1] === ":"
        ? join(cwd, rest).replaceAll("\\", "/")
        : `${letter}:/${rest}`;
  }
  const parts = path.split("/");
  // `X:` is not a name Windows trims.
  const head = /^[A-Za-z]:$/.test(parts[0] ?? "") ? 1 : 0;
  for (let i = head; i < parts.length; i++) {
    const part = windowsSegment(parts[i] as string, literal);
    const colon = part.indexOf(":");
    if (colon >= 0) return { path, stream: [...parts.slice(0, i), part.slice(0, colon)].join("/") };
    parts[i] = part;
  }
  return { path: parts.join("/") };
}
/** An argument naming an existing regular file, relative to cwd or absolute in the host's scope. */
async function namedPath(
  guard: PathGuard,
  cwd: string,
  value: string,
  index: number,
  platform: NodeJS.Platform,
  signal: AbortSignal | undefined,
) {
  guard.assertAuthorized();
  if (!value) return undefined;
  let target: GuardedPath;
  let path = value;
  if (platform === "win32") {
    const read = windowsPath(value, cwd);
    // Decided without touching the file system: no share, volume or device path is ever opened here.
    if (read.unmapped) throw denied({ reason: "unbound", index });
    if (read.remote || read.device) return undefined;
    if (read.stream !== undefined) {
      const base = resolve(cwd, read.stream);
      await guard.assertNotExcluded(base);
      // A stream holds other bytes than the file the approval could hash. After a folder's name the colon is
      // text, as in `arduino:avr:uno` or a log pattern `blink_counter: Counter`: no program opens that as a stream.
      if (read.stream && (await exists(base)) && !(await lstat(base)).isDirectory())
        throw denied({ reason: "stream", index });
      return undefined;
    }
    path = read.path;
  }
  try {
    await guard.assertNotExcluded(isAbsolute(path) ? path : resolve(cwd, path));
    path = await realpath(isAbsolute(path) ? path : resolve(cwd, path));
    // A folder the user added to the workbench is in scope, as it is for the file tools.
    const granted = guard.additionalRoots.some((root) => inside(root.canonical, path));
    if (!inside(guard.root, path) && !granted && guard.scope === "workbench") {
      const info = await lstat(path);
      if (info.isFile() || info.isDirectory()) throw denied({ reason: "outside", index });
      return undefined;
    }
    path = inside(guard.root, path) ? relative(guard.root, path) || "." : path;
    if (platform !== "win32" && (await reservedFile(guard.root, path, guard.scope === "filesystem")))
      throw denied({ reason: "unbound", index });
    target = await guard.resolve(path);
    const info = await lstat(target.absolute);
    if (info.isDirectory() && !inside(guard.root, target.absolute))
      return { kind: "directory", path: target.relative } as const;
    if (!info.isFile()) return undefined;
  } catch (error) {
    if (error instanceof ApplicationDataAccessError) throw error;
    const reason = (error as { params?: { reason?: string } })?.params?.reason;
    if (reason === "outside" || reason === "unbound") throw error;
    // Missing or ignored paths are ordinary arguments; host exclusions and outside files fail closed.
    signal?.throwIfAborted();
    guard.assertAuthorized();
    if (await reservedFile(guard.root, path, guard.scope === "filesystem"))
      throw denied({ reason: "unbound", index });
    return undefined;
  }
  return { kind: "file", path: target.relative, absolute: target.absolute } as const;
}
/**
 * A real file in the host scope whose name the guard reserves (a device name, a trailing dot or space) cannot be
 * bound: Linux allows such names, and on Windows the `\\?\` namespace creates them.
 */
async function reservedFile(root: string, path: string, filesystem = false): Promise<boolean> {
  const absolute = isAbsolute(path) ? path : resolve(root, path);
  if (!filesystem && !inside(root, absolute)) return false;
  try {
    const relativePath = validateRelativePath(relative(root, absolute));
    if (!relativePath.split("/").some((part) => part !== "." && part !== ".." && windowsNameAlias(part)))
      return false;
  } catch {
    // A path the Windows or portable file guard rejects can still name a literal ordinary file.
  }
  try {
    return (await lstat(absolute)).isFile();
  } catch {
    return false;
  }
}
/** Indexes of the arguments that are a device option's value: `--remote /lib` or `--remote=/lib`. */
export function deviceArguments(args: readonly string[], options: readonly string[] | undefined): number[] {
  if (!options?.length) return [];
  const found: number[] = [];
  for (const [index, text] of args.entries()) {
    if (options.includes(text) && index + 1 < args.length) found.push(index + 1);
    else if (options.some((option) => text.startsWith(`${option}=`))) found.push(index);
  }
  return found;
}
/** Verifies bound file paths and, for approved requests, hashes them again before spawn. */
export async function verifyProgramFiles(
  request: ProgramChangeRequest,
  signal?: AbortSignal,
  excludedRoots: readonly string[] = [],
  pathGuard?: PathGuard,
  verifyContents = true,
): Promise<void> {
  signal?.throwIfAborted();
  const guard =
    pathGuard ??
    (await PathGuard.create(request.workbench, request.workbench, "workbench", undefined, excludedRoots));
  try {
    const directory = await guard.resolve(request.cwd);
    if (directory.relative !== request.cwd) throw veraError("CONFLICT");
    // New HIL files retain path policy without gaining a binding that the approval never covered.
    for (const [arg, text] of request.args.entries()) {
      if (request.deviceArgs?.includes(arg)) continue;
      const value = /^--[^=]+=(.*)$/s.exec(text)?.[1] ?? text;
      const approved = request.files.find((file) => file.arg === arg);
      const file = await namedPath(guard, directory.absolute, value, arg, process.platform, signal);
      if (
        approved &&
        (file?.kind !== "file" ||
          file.path !== approved.path ||
          (verifyContents && (await sha256(file.absolute, signal)) !== approved.sha256))
      )
        throw veraError("CONFLICT");
      const approvedDirectory = request.directories?.find((directory) => directory.arg === arg);
      const directoryPath = file?.kind === "directory" ? file.path : undefined;
      if (directoryPath !== approvedDirectory?.path) throw veraError("CONFLICT");
    }
  } catch (error) {
    if (error instanceof ApplicationDataAccessError) throw error;
    signal?.throwIfAborted();
    guard.assertAuthorized();
    throw veraError("CONFLICT");
  }
  if (request.registry) {
    const file = request.registry;
    let digest: string | undefined;
    try {
      const target = await guard.resolve(file.lookup ?? LAB_REGISTRY_PATH);
      if (target.relative !== file.path) throw veraError("CONFLICT");
      digest = await sha256(target.absolute, signal);
    } catch (error) {
      if (error instanceof ApplicationDataAccessError) throw error;
      signal?.throwIfAborted();
    }
    if (digest !== file.sha256) throw veraError("CONFLICT");
  }
  signal?.throwIfAborted();
}
/**
 * Classifies a command of `plugin` and binds it to files in the host's scope. Refusals
 * (DENIED with `params.reason`) come before any rule or file is read.
 */
export async function prepareProgramRequest(input: ProgramRequestInput): Promise<ProgramChangeRequest> {
  input.signal?.throwIfAborted();
  if (!declares(input.plugin, input.program)) throw denied({ reason: "undeclared" });
  const { manifest, record } = input.plugin;
  const declared = manifest.programs[input.program];
  const refusal = programArgumentRefusal(input.args, declared?.optionSyntax);
  if (refusal) throw denied(refusal);
  const classification = classifyCommand(
    manifest.rules,
    input.program,
    input.args,
    declared?.optionSyntax,
    declared?.subcommandHelp,
  );
  const guard =
    input.pathGuard ??
    (await PathGuard.create(input.workbench, input.workbench, "workbench", undefined, input.excludedRoots));
  const directory = await guard.resolve(input.cwd ?? ".");
  const folder = await lstat(directory.absolute).catch(() => undefined);
  if (!folder?.isDirectory()) throw denied({ cwd: input.cwd ?? "." });
  const cwd = directory.relative;
  const platform = input.platform ?? process.platform;
  const safeFiles =
    classification.risk === "safe" && record.tier !== "trial" ? input.safeFileSnapshot : undefined;
  const files: ProgramFile[] = [];
  const directories: ProgramDirectory[] = [];
  const deviceArgs = deviceArguments(input.args, declared?.deviceOptions);
  for (const [arg, text] of input.args.entries()) {
    // A path on the connected device names nothing on this computer, even where the same path exists here.
    if (deviceArgs.includes(arg)) continue;
    const value = /^--[^=]+=(.*)$/s.exec(text)?.[1] ?? text;
    const file = await namedPath(guard, directory.absolute, value, arg, platform, input.signal);
    if (file?.kind === "file") {
      const previous = safeFiles?.find((entry) => entry.arg === arg);
      if (safeFiles && previous?.path !== file.path) throw veraError("CONFLICT");
      const digest = previous?.sha256 ?? (await sha256(file.absolute, input.signal));
      files.push(Object.freeze({ arg, path: file.path, sha256: digest }));
    } else if (file) directories.push(Object.freeze({ arg, path: file.path }));
  }
  if (safeFiles && files.length !== safeFiles.length) throw veraError("CONFLICT");
  input.signal?.throwIfAborted();
  guard.assertAuthorized();
  return Object.freeze({
    tool: "run_program" as const,
    workbench: input.workbench,
    sessionId: input.sessionId,
    turnId: input.turnId,
    callId: input.callId,
    pluginId: manifest.id,
    pluginSha256: record.sha256,
    trial: record.tier === "trial",
    program: input.program,
    executable: input.executable,
    executableArgs: Object.freeze([...(input.executableArgs ?? [])]),
    programVersion: Object.hasOwn(record.programs, input.program)
      ? (record.programs[input.program] ?? null)
      : null,
    args: Object.freeze([...input.args]),
    cwd,
    risk: classification.risk,
    confirm: classification.confirm,
    notes: Object.freeze(classification.notes),
    files: Object.freeze(files),
    ...(directories.length ? { directories: Object.freeze(directories) } : {}),
    ...(deviceArgs.length ? { deviceArgs: Object.freeze(deviceArgs) } : {}),
    ...(input.claimed ? { resources: input.claimed.resources, registry: input.claimed.registry } : {}),
  });
}
/** The card and prompt payload of a run_program approval event. */
export function programApproval(request: ProgramChangeRequest): ProgramApproval {
  return {
    pluginId: request.pluginId,
    trial: request.trial,
    program: request.program,
    programVersion: request.programVersion,
    executable: request.executable,
    args: [...request.args],
    cwd: request.cwd,
    risk: request.risk,
    ...(request.explicitUserApproval ? { explicitUserApproval: true } : {}),
    confirm: request.confirm,
    notes: [...request.notes],
    files: request.files.map((file) => ({ ...file })),
    ...(request.preview ? { preview: request.preview } : {}),
    ...(request.directories
      ? { directories: request.directories.map((directory) => ({ ...directory })) }
      : {}),
    ...(request.resources && request.registry
      ? {
          resources: request.resources.map(({ alias, kind, resource }) => ({ alias, kind, resource })),
          registry: { path: request.registry.path, sha256: request.registry.sha256 },
        }
      : {}),
  };
}
