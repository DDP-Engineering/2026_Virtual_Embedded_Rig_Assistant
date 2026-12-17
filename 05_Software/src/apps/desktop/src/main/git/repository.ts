// REQ-SEC-1b68aa62 REQ-SEC-b24a8722 REQ-FUNC-238c4375
import { constants } from "node:fs";
import { lstat, mkdir, open, opendir, realpath, symlink, utimes, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export class GitReadError extends Error {
  constructor(readonly reason: "missing-git" | "unsupported" | "failed" | "output-limit" | "timed-out") {
    super(reason);
  }
}

export type GitRepository = {
  root: string;
  metadata: string;
  common?: string;
  submodule?: { superproject: string; name: string; path: string };
  scope: string;
  prefix: string;
};
const windows = process.platform === "win32";
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
const oid = /^[0-9a-f]{40}$/;

export function containsPath(parent: string, path: string): boolean {
  const rel = relative(parent, path);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

export async function gitEntry(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (missing(error)) return undefined;
    throw error;
  }
}

/** Find the nearest physical repository boundary without asking Git to discover configuration. */
export async function containingRepository(
  folder: string,
  signal: AbortSignal,
): Promise<GitRepository | undefined> {
  const scope = await realpath(folder);
  if (!isAbsolute(scope) || (windows && !/^[a-z]:[\\/]/i.test(scope))) throw new GitReadError("unsupported");
  for (let root = scope; ; root = dirname(root)) {
    signal.throwIfAborted();
    const marker = join(root, ".git");
    const stat = await gitEntry(marker);
    if (stat) {
      const location = stat.isDirectory() ? { metadata: marker } : await readGitfile(root, marker, signal);
      return { root, ...location, scope, prefix: relative(root, scope).split(sep).join("/") };
    }
    if (dirname(root) === root) return undefined;
  }
}

async function gitLine(path: string) {
  const bytes = await boundedFile(path, 8192);
  return bytes && new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r?\n$/, "");
}

async function readGitfile(
  root: string,
  marker: string,
  signal: AbortSignal,
): Promise<Pick<GitRepository, "metadata" | "common" | "submodule">> {
  const pointer = /^gitdir: ([^\r\n\0]+)$/.exec((await gitLine(marker)) ?? "")?.[1];
  if (!pointer) throw new GitReadError("unsupported");
  const metadata = resolve(root, pointer);
  const parent = dirname(metadata);
  if (
    (windows && !/^[a-z]:[\\/]/i.test(metadata)) ||
    !(await gitEntry(metadata))?.isDirectory() ||
    (await realpath(metadata)) !== metadata
  )
    throw new GitReadError("unsupported");
  if (basename(parent) === "worktrees") {
    const shared = await gitLine(join(metadata, "commondir"));
    if (shared !== undefined) {
      const backlink = await gitLine(join(metadata, "gitdir"));
      if (
        shared !== "../.." ||
        !backlink ||
        /[\r\n\0]/.test(backlink) ||
        resolve(metadata, backlink) !== marker
      )
        throw new GitReadError("unsupported");
      return { metadata, common: dirname(parent) };
    }
  }
  if (dirname(root) === root) throw new GitReadError("unsupported");
  const superproject = await containingRepository(dirname(root), signal);
  if (!superproject) throw new GitReadError("unsupported");
  const modules = join(superproject.metadata, "modules");
  if (!containsPath(modules, metadata) || metadata === modules) throw new GitReadError("unsupported");
  return {
    metadata,
    submodule: {
      superproject: superproject.root,
      name: relative(modules, metadata).split(sep).join("/"),
      path: relative(superproject.root, root).split(sep).join("/"),
    },
  };
}

export async function boundedFile(path: string, limit: number): Promise<Buffer | undefined> {
  const before = await gitEntry(path);
  if (!before) return undefined;
  if (!before.isFile() || before.size > limit) throw new GitReadError("unsupported");
  const handle = await open(
    path,
    constants.O_RDONLY | (windows ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK),
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.ino !== before.ino || stat.dev !== before.dev || stat.size > limit)
      throw new GitReadError("unsupported");
    const buffer = Buffer.allocUnsafe(stat.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new GitReadError("failed");
    return buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

async function copyMetadata(source: string, destination: string, limit: number, preserveTime = false) {
  const stat = preserveTime ? await gitEntry(source) : undefined;
  const bytes = await boundedFile(source, limit);
  if (!bytes) return;
  await writeFile(destination, bytes);
  // Git uses index mtime to decide when an index entry needs a racy-stat content check.
  if (stat) await utimes(destination, stat.atime, stat.mtime);
}

function configEntries(output: Buffer): [string, string][] {
  const records = new TextDecoder("utf-8", { fatal: true }).decode(output).split("\0");
  if (records.pop() !== "") throw new GitReadError("unsupported");
  return records.map((record) => {
    const divider = record.indexOf("\n");
    return divider === -1 ? [record, "true"] : [record.slice(0, divider), record.slice(divider + 1)];
  });
}

function safeConfig(entries: [string, string][], repo: GitRepository): string {
  const settings = new Map<string, string>();
  const booleanKeys = new Set(["filemode", "ignorecase", "symlinks"]);
  let hasWorktree = false;
  for (const [key, raw] of entries) {
    if (key === "core.worktree") {
      if (
        !repo.submodule ||
        hasWorktree ||
        /[\r\n\0]/.test(raw) ||
        relative(resolve(repo.metadata, raw), repo.root) !== ""
      )
        throw new GitReadError("unsupported");
      // The backlink admits the submodule. Only the app-supplied work tree is passed to Git.
      hasWorktree = true;
      continue;
    }
    const value = raw.toLowerCase();
    if (
      /^(include(?:if)?|filter|extensions)\./.test(key) ||
      ["core.attributesfile", "core.excludesfile"].includes(key) ||
      (key === "core.repositoryformatversion" && value !== "0") ||
      (["core.bare", "core.sparsecheckout", "core.splitindex"].includes(key) && value !== "false")
    ) {
      throw new GitReadError("unsupported");
    }
    const option = key.startsWith("core.") ? key.slice(5) : "";
    if (booleanKeys.has(option) || option === "autocrlf" || option === "eol") {
      const values =
        option === "autocrlf"
          ? ["true", "false", "input"]
          : option === "eol"
            ? ["lf", "crlf", "native"]
            : ["true", "false"];
      if (!values.includes(value)) throw new GitReadError("unsupported");
      settings.set(option, value);
    }
  }
  if (repo.submodule && !hasWorktree) throw new GitReadError("unsupported");
  return (
    "[core]\n\trepositoryformatversion = 0\n\tbare = false\n" +
    [...settings].map(([key, value]) => `\t${key} = ${value}\n`).join("")
  );
}

function safeHead(bytes: Buffer): { head: string; parts: string[] } {
  const head = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r?\n$/, "");
  if (oid.test(head)) return { head, parts: [] };
  const ref = head.startsWith("ref: refs/heads/") ? head.slice(5) : "";
  const parts = ref.split("/");
  if (
    !ref ||
    parts.length > 24 ||
    ref.includes("..") ||
    ref.includes("@{") ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Git ref names cannot contain control bytes.
    /[\u0000-\u0020\u007f~^:?*[\\<>|"]/.test(ref) ||
    parts.some((part) => !part || part.startsWith(".") || /(?:\.|\.lock)$/i.test(part))
  )
    throw new GitReadError("unsupported");
  return { head, parts };
}

async function copyHead(source: string, target: string, common = source) {
  const bytes = await boundedFile(join(source, "HEAD"), 4096);
  if (!bytes) throw new GitReadError("unsupported");
  const { head, parts } = safeHead(bytes);
  await writeFile(join(target, "HEAD"), `${head}\n`);
  if (!parts.length) return head;
  let from = common;
  let to = target;
  for (const directory of parts.slice(0, -1)) {
    from = join(from, directory);
    to = join(to, directory);
    const stat = await gitEntry(from);
    if (!stat) return head;
    if (!stat.isDirectory()) throw new GitReadError("unsupported");
    await mkdir(to, { recursive: true });
  }
  const name = parts.at(-1) as string;
  const ref = await boundedFile(join(from, name), 64);
  if (!ref) return head;
  const value = ref.toString("ascii").replace(/\r?\n$/, "");
  if (!oid.test(value)) throw new GitReadError("unsupported");
  await writeFile(join(to, name), `${value}\n`);
  return head;
}

async function linkObjects(source: string, target: string, signal: AbortSignal) {
  if (!(await gitEntry(source))?.isDirectory()) throw new GitReadError("unsupported");
  const info = join(source, "info");
  const infoEntry = await gitEntry(info);
  if (
    infoEntry &&
    (!infoEntry.isDirectory() ||
      (await gitEntry(join(info, "alternates"))) ||
      (await gitEntry(join(info, "http-alternates"))))
  )
    throw new GitReadError("unsupported");
  const dir = await opendir(source);
  let count = 0;
  for await (const entry of dir) {
    signal.throwIfAborted();
    if (++count > 1024) throw new GitReadError("unsupported");
    if (entry.name !== "pack" && !/^[a-f0-9]{2}$/.test(entry.name)) continue;
    const path = join(source, entry.name);
    if (!entry.isDirectory() || (await realpath(path)) !== path) throw new GitReadError("unsupported");
    // Do not expose objects/info: the private store cannot inherit any alternate object databases.
    await symlink(path, join(target, entry.name), windows ? "junction" : "dir");
  }
}

const lineEndingValues: Record<string, readonly string[]> = {
  "core.autocrlf": ["true", "false", "input"],
  "core.eol": ["lf", "crlf", "native"],
};

/**
 * Git's system, XDG and global configuration files, lowest precedence first. Git for Windows keeps its
 * system file beside the installation (`etc/gitconfig`, older builds under `mingw64`), plus
 * `%ProgramData%\Git\config`.
 */
export function inheritedConfigFiles(
  executable: string,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
  platform = process.platform,
): string[] {
  const files: string[] = [];
  if (platform === "win32") {
    if (env.PROGRAMDATA) files.push(join(env.PROGRAMDATA, "Git", "config"));
    const bin = dirname(executable);
    const install = /^(cmd|bin)$/i.test(basename(bin)) ? dirname(bin) : bin;
    const root = /^mingw(32|64)$/i.test(basename(install)) ? dirname(install) : install;
    files.push(join(root, "etc", "gitconfig"), join(root, "mingw64", "etc", "gitconfig"));
  } else files.push("/etc/gitconfig");
  files.push(join(env.XDG_CONFIG_HOME || join(home, ".config"), "git", "config"), join(home, ".gitconfig"));
  return files;
}

/**
 * The line-ending settings (`core.autocrlf`, `core.eol`) of the user's system and global Git
 * configuration, which the isolated read otherwise ignores: on Windows the installer sets
 * `core.autocrlf=true` there, and without it checked-out CRLF files read as modified. Nothing else is
 * taken; an unreadable file or an invalid value is skipped.
 */
export async function inheritedLineEndings(
  files: readonly string[],
  readConfig: (config: Buffer) => Promise<Buffer>,
): Promise<[string, string][]> {
  const entries: [string, string][] = [];
  for (const file of files) {
    try {
      const bytes = await boundedFile(file, 64 * 1024);
      if (!bytes) continue;
      for (const [key, raw] of configEntries(await readConfig(bytes))) {
        const value = raw.toLowerCase();
        if (lineEndingValues[key]?.includes(value)) entries.push([key, value]);
      }
    } catch {
      // A missing, oversized or unreadable file leaves Git's default.
    }
  }
  return entries;
}

/** Copy bounded data into an app-owned gitdir and project only execution-free core settings. */
export async function prepareRepository(
  repo: GitRepository,
  scratch: string,
  signal: AbortSignal,
  readConfig: (config: Buffer) => Promise<Buffer>,
  inherited: readonly [string, string][] = [],
): Promise<{ metadata: string; head: string }> {
  const source = repo.metadata;
  const common = repo.common ?? source;
  if ((await realpath(source)) !== source) throw new GitReadError("unsupported");
  if (!repo.common && (await gitEntry(join(source, "commondir")))) throw new GitReadError("unsupported");
  if (await gitEntry(join(source, "info/sparse-checkout"))) throw new GitReadError("unsupported");
  const config = await boundedFile(join(common, "config"), 64 * 1024);
  if (!config) throw new GitReadError("unsupported");
  const sharedEntries = configEntries(await readConfig(config));
  const worktreeKey = "extensions.worktreeconfig";
  const worktreeFlags = sharedEntries
    .filter(([key]) => key === worktreeKey)
    .map(([, value]) => value.toLowerCase());
  if (worktreeFlags.some((flag) => flag !== "true" && flag !== "false"))
    throw new GitReadError("unsupported");

  // The repository's own settings come after the inherited ones, so they win, as in Git.
  const entries = [...inherited, ...sharedEntries.filter(([key]) => key !== worktreeKey)];
  const localConfig = await boundedFile(join(source, "config.worktree"), 64 * 1024);
  if (localConfig) {
    if (worktreeFlags.at(-1) !== "true") throw new GitReadError("unsupported");
    entries.push(...configEntries(await readConfig(localConfig)));
  }
  // Git reads only the allowlisted projection, so the extension never reaches the private config.
  const settings = safeConfig(entries, repo);
  if (repo.submodule) {
    const { superproject, name, path } = repo.submodule;
    const modules = await boundedFile(join(superproject, ".gitmodules"), 64 * 1024);
    if (!modules) throw new GitReadError("unsupported");
    const registration = configEntries(await readConfig(modules)).filter(
      ([key]) => key === `submodule.${name}.path`,
    );
    if (registration.length !== 1 || registration[0]?.[1] !== path) throw new GitReadError("unsupported");
  }
  const target = join(scratch, "metadata");
  await mkdir(target);
  await Promise.all(["objects", "refs", "info"].map((dir) => mkdir(join(target, dir))));
  await writeFile(join(target, "config"), settings);
  const head = await copyHead(source, target, common);
  await copyMetadata(join(common, "packed-refs"), join(target, "packed-refs"), 8 * 1024 * 1024);
  await copyMetadata(join(source, "index"), join(target, "index"), 24 * 1024 * 1024, true);
  const info = await gitEntry(join(common, "info"));
  if (info) {
    if (!info.isDirectory()) throw new GitReadError("unsupported");
    for (const name of ["exclude", "attributes"])
      await copyMetadata(join(common, "info", name), join(target, "info", name), 128 * 1024);
  }
  await linkObjects(join(common, "objects"), join(target, "objects"), signal);
  signal.throwIfAborted();
  return { metadata: target, head };
}
