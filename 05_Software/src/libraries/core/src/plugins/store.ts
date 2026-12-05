import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  opendir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  isPluginRelativePath,
  PLUGIN_LIMITS,
  type PluginComposition,
  type PluginInstalled,
  type PluginIssue,
  type PluginManifest,
  type PluginReview,
  pluginIdSchema,
  pluginProgramNameSchema,
  pluginTierSchema,
  SKILL_BYTES,
  type VeraError,
  validatePluginManifest,
  veraError,
} from "@vera/shared";
import { unzipSync, zipSync } from "fflate";
import { LineCounter, parseDocument } from "yaml";
import { z } from "zod";
import { parseSkill } from "../skills/catalog.js";
import { validUtf8 } from "../tools/binary.js";

/** install.json format 1, written next to the package files of an installed plugin. */
export const pluginRecordSchema = z.strictObject({
  format: z.literal(1),
  id: pluginIdSchema,
  version: z.string().min(1).max(128),
  tier: pluginTierSchema,
  /** Where the package came from: a folder or zip path, or the catalog zip URL. */
  source: z.strictObject({ kind: z.enum(["folder", "zip", "catalog"]), path: z.string().min(1).max(4096) }),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  installedAt: z.iso.datetime(),
  programs: z.record(pluginProgramNameSchema, z.string().min(1).max(128)),
});
export type PluginRecord = z.infer<typeof pluginRecordSchema>;
export interface LoadedPlugin {
  manifest: PluginManifest;
  record: PluginRecord;
  folder: string;
  /** Scoped packages recheck their portable source and machine snapshot before consumption. */
  verify?: () => Promise<void>;
  /** Separates managed environments for portable packages with the same id in different workbenches. */
  runtimeKey?: string;
  /** Reads the module from a single integrity-checked package snapshot. */
  readToolModule?: () => Promise<Uint8Array>;
}
type Files = Map<string, Uint8Array>;
interface Package {
  source: string;
  files: Files;
  folder?: string;
  kind: "folder" | "zip";
  /** Entries of a draft folder that are no part of the package, by package-relative path. */
  leftOut?: string[];
}
/** A package read with the import checks and examined, as review, install and the catalog see it. */
export interface PluginPackage extends Package {
  manifest?: PluginManifest;
  /** Skills and data files, whenever the manifest parses. */
  composition?: PluginComposition;
  issues: PluginIssue[];
  /** The integrity hash install.json would record. */
  sha256: string;
}
/** A catalog install: the entry's tier and the zip URL recorded as the source. */
export interface PluginOrigin {
  tier: "official" | "community";
  url: string;
}
const RECORD = "install.json";
const MANIFEST = "plugin.yaml";
const RECORD_BYTES = 64 * 1024;
/** The installed folder a reinstall moved aside, until the new one is in place. */
const PREVIOUS = ".previous";
/** Younger staging entries may belong to an install another VERA process is running right now. */
const STALE_STAGE_MS = 60 * 60 * 1000;
/** Store roots whose staging folder this process has already recovered and swept. */
const recovered = new Map<string, Promise<void>>();
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const fails = (code: VeraError["code"]) => veraError(code);
/**
 * Why a package folder or one of its files was refused, kept beside the error object: the code stays the
 * contract every caller checks, and the plugin authoring tools tell the model the reason.
 */
const failureDetails = new WeakMap<object, string>();
const refused = (code: VeraError["code"], detail: string) => {
  const error = fails(code);
  failureDetails.set(error, detail);
  return error;
};
export const pluginFailureDetail = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null ? failureDetails.get(error) : undefined;
/**
 * Left out of a package read from a draft folder: version control, compiled caches, the caches of Python
 * linters and test runners, a virtual environment and desktop files turn up while a plugin is written and
 * are no part of it. An installed plugin is read
 * whole, so nothing placed in its folder escapes the integrity hash.
 */
const DRAFT_LEFT_OUT = new Set([
  ".git",
  "__pycache__",
  ".ruff_cache",
  ".pytest_cache",
  ".mypy_cache",
  ".venv",
  ".DS_Store",
  "Thumbs.db",
]);
const UNPORTABLE =
  'is not a name a package can hold (no trailing dot or space, none of \\ : * ? " < > |, no device name)';
const errno = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;
/** Windows refuses to rename a folder while a file in it is open (an editor, a virus scanner). */
const busy = (error: unknown) =>
  ["EPERM", "EBUSY", "EACCES", "ENOTEMPTY", "EEXIST"].includes(errno(error) ?? "") ? fails("BUSY") : error;
/** Opening never follows a link (where the system supports it) and never blocks on a FIFO. */
const TOO_MANY_FILES = `The folder holds more than ${PLUGIN_LIMITS.files} files. A plugin package is scripts and text; keep other content outside the draft folder.`;
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

/**
 * SHA-256 over every package file in ascending relative path order; each file contributes its
 * `/`-separated path, NUL, its decimal byte length, NUL and its bytes.
 */
export function pluginIntegrity(files: ReadonlyMap<string, Uint8Array>): string {
  const hash = createHash("sha256");
  for (const path of [...files.keys()].sort(order)) {
    const data = files.get(path) ?? new Uint8Array();
    hash.update(path, "utf8");
    hash.update(`\0${data.length}\0`, "utf8");
    hash.update(data);
  }
  return hash.digest("hex");
}

/** Lowercased names seen so far: case-insensitive file systems make Docs/ and docs/ one folder. */
interface Names {
  files: Set<string>;
  folders: Map<string, string>;
}
const names = (): Names => ({ files: new Set(), folders: new Map() });
/** Adds one file under the file-count limit, refusing names that collide by case or as file and folder. */
function admit(files: Files, seen: Names, path: string, data: Uint8Array): void {
  if (!isPluginRelativePath(path)) throw refused("INVALID", `${path} ${UNPORTABLE}.`);
  const parts = path.split("/");
  for (let i = 1; i < parts.length; i++) {
    const folder = parts.slice(0, i).join("/");
    const key = folder.toLowerCase();
    const known = seen.folders.get(key);
    if (seen.files.has(key) || (known !== undefined && known !== folder))
      throw refused("INVALID", `${folder} collides with another name that differs only in letter case.`);
    seen.folders.set(key, folder);
  }
  const key = path.toLowerCase();
  if (seen.files.has(key) || seen.folders.has(key))
    throw refused("INVALID", `${path} collides with another name that differs only in letter case.`);
  if (files.size >= PLUGIN_LIMITS.files) throw refused("INVALID", TOO_MANY_FILES);
  seen.files.add(key);
  files.set(path, data);
}
/** Reads the file lstat saw: a link or another file swapped in after lstat is DENIED. */
async function readSeen(
  path: string,
  seen: Awaited<ReturnType<typeof lstat>>,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  signal?.throwIfAborted();
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(path, READ_FLAGS);
  } catch (error) {
    if (errno(error) === "ELOOP") throw fails("DENIED");
    throw error;
  }
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.ino !== seen.ino || opened.dev !== seen.dev) throw fails("DENIED");
    return await handle.readFile(signal ? { signal } : undefined);
  } finally {
    await handle.close();
  }
}

/** Ordinary files and folders only; a link or any other entry is DENIED. */
async function readFolder(
  root: string,
  installed: boolean,
  signal?: AbortSignal,
  leftOut?: string[],
): Promise<Files> {
  signal?.throwIfAborted();
  const files: Files = new Map();
  const seen = names();
  let scanned = 0;
  const top = await lstat(root);
  if (top.isSymbolicLink() || !top.isDirectory()) throw fails("DENIED");
  const walk = async (relative: string) => {
    signal?.throwIfAborted();
    for await (const entry of await opendir(relative ? join(root, ...relative.split("/")) : root)) {
      signal?.throwIfAborted();
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (!installed && DRAFT_LEFT_OUT.has(entry.name)) {
        leftOut?.push(path);
        continue;
      }
      if (++scanned > PLUGIN_LIMITS.files * 2) throw refused("INVALID", TOO_MANY_FILES);
      if (path === RECORD) {
        if (installed) continue;
        throw refused("INVALID", `${RECORD} is written by VERA at installation; remove it from the draft.`);
      }
      const full = join(root, ...path.split("/"));
      const info = await lstat(full);
      if (info.isSymbolicLink())
        throw refused("DENIED", `${path} is a link; a package holds ordinary files and folders only.`);
      if (info.isDirectory()) {
        if (!isPluginRelativePath(path)) throw refused("INVALID", `${path} ${UNPORTABLE}.`);
        await walk(path);
      } else if (info.isFile()) {
        admit(files, seen, path, await readSeen(full, info, signal));
      } else throw refused("DENIED", `${path} is a special file; a package holds ordinary files only.`);
    }
  };
  await walk("");
  return files;
}

/**
 * The archive's directory is walked first and refused over the file-count or inflated-size limits or with unsafe
 * names; only then is it inflated.
 * The package is either at the root or inside one top folder, which names the package.
 */
function readZip(data: Uint8Array): { files: Files; folder?: string } {
  let count = 0;
  let bytes = 0;
  let inflated: Record<string, Uint8Array>;
  try {
    unzipSync(data, {
      filter: (file) => {
        if (file.name.endsWith("/")) return false;
        count++;
        // A stored entry is copied by its compressed size, whatever the directory claims.
        if (file.compression === 0 && file.size !== file.originalSize) throw fails("INVALID");
        if (count > PLUGIN_LIMITS.files) throw fails("INVALID");
        // Each entry inflates into a buffer of the size its directory entry declares, so these bound the memory.
        bytes += file.originalSize;
        if (file.originalSize > PLUGIN_LIMITS.inflatedFileBytes || bytes > PLUGIN_LIMITS.inflatedBytes)
          throw fails("INVALID");
        if (!isPluginRelativePath(file.name)) throw fails("INVALID");
        return false;
      },
    });
    inflated = unzipSync(data, { filter: (file) => !file.name.endsWith("/") });
  } catch {
    throw fails("INVALID");
  }
  const entries = Object.keys(inflated);
  let strip = "";
  let folder: string | undefined;
  if (!entries.includes(MANIFEST)) {
    const tops = new Set(entries.map((name) => name.split("/")[0]));
    const [top] = tops;
    if (tops.size === 1 && top && entries.every((name) => name.startsWith(`${top}/`))) {
      strip = `${top}/`;
      folder = top;
    }
  }
  const files: Files = new Map();
  const seen = names();
  for (const name of entries.sort(order)) {
    const path = name.slice(strip.length);
    if (path === RECORD) throw fails("INVALID");
    admit(files, seen, path, inflated[name] ?? new Uint8Array());
  }
  return { files, ...(folder ? { folder } : {}) };
}

const SKILL_FILE = /^skills\/([^/]+)\/SKILL\.md$/;
const HELP_FILE = /^help\/(en|ro|de|fr)\.md$/;

function skillsAndDocumentationOnly(files: Files, manifest: PluginManifest, composition: PluginComposition) {
  if (
    manifest.tools ||
    !composition.skills.length ||
    composition.skills.some((skill) => !skill.description) ||
    Object.keys(manifest.programs).length ||
    manifest.rules.length ||
    manifest.requires.length ||
    Object.keys(manifest.settings ?? {}).length
  )
    return false;
  const skills = new Set(composition.skills.map(({ name }) => name));
  const docs = new Set(manifest.docs);
  return [...files].every(([path, bytes]) => {
    if (path === MANIFEST) return true;
    if (!path.endsWith(".md") || !validUtf8(bytes) || bytes.includes(0)) return false;
    if (SKILL_FILE.test(path) && bytes.length > SKILL_BYTES) return false;
    if (HELP_FILE.test(path)) return true;
    const skill = /^skills\/([^/]+)\//.exec(path)?.[1];
    return skill === undefined ? docs.has(path) : skills.has(skill);
  });
}
/**
 * The skills (each skills/<name>/SKILL.md with its front-matter description, none when it does not parse) and the
 * data files (outside plugin.yaml, skills/, scripts/ and the package-relative documents) of a package, in path order.
 */
function compose(files: Files, manifest: PluginManifest): PluginComposition {
  const composition: PluginComposition = { skills: [], files: [] };
  const docs = new Set(manifest.docs);
  const help: NonNullable<PluginComposition["help"]> = [];
  for (const path of [...files.keys()].sort(order)) {
    const language = HELP_FILE.exec(path)?.[1] as (typeof help)[number] | undefined;
    if (language) {
      help.push(language);
      continue;
    }
    const skill = SKILL_FILE.exec(path)?.[1];
    if (skill !== undefined) {
      let description: string | undefined;
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(files.get(path));
        description = parseSkill(text, skill).description;
      } catch {}
      composition.skills.push(description ? { name: skill, description } : { name: skill });
    } else if (path !== MANIFEST && !/^(?:skills|scripts)\//.test(path) && !docs.has(path))
      composition.files.push(path);
  }
  if (help.length) composition.help = help;
  return composition;
}

const HELP_BYTES = 256 * 1024;
/** The package's help pages by language; a page that is too large or not UTF-8 is left out. */
function helpPages(files: Files): NonNullable<PluginReview["help"]> {
  const pages: NonNullable<PluginReview["help"]> = {};
  for (const [path, bytes] of files) {
    const language = HELP_FILE.exec(path)?.[1] as keyof typeof pages | undefined;
    if (!language || bytes.length > HELP_BYTES) continue;
    try {
      pages[language] = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {}
  }
  return pages;
}

/**
 * A plugin zip held in memory, read for its details before install: the manifest, composition, issues and help
 * pages a review shows. Nothing is written and nothing is kept.
 */
export function previewPluginZip(data: Uint8Array, source: string): PluginReview {
  const { files, folder } = readZip(data);
  const { manifest, composition, issues } = examine(files, folder);
  const help = manifest ? helpPages(files) : {};
  return {
    path: source,
    kind: "zip",
    sha256: pluginIntegrity(files),
    issues: issues.slice(0, PLUGIN_LIMITS.issues),
    ...(manifest ? { manifest } : {}),
    ...(composition ? { composition } : {}),
    ...(Object.keys(help).length ? { help } : {}),
  };
}

function decodeManifest(raw?: Uint8Array): { manifest?: PluginManifest; issues: PluginIssue[] } {
  if (!raw || raw.length > PLUGIN_LIMITS.manifestBytes) return { issues: [{ code: "manifest" }] };
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return { issues: [{ code: "manifest" }] };
  }
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines, uniqueKeys: true });
  const error = doc.errors[0];
  if (error) return { issues: [{ code: "yaml", line: lines.linePos(error.pos[0]).line }] };
  let data: unknown;
  try {
    data = doc.toJS({ maxAliasCount: 0 });
  } catch {
    return { issues: [{ code: "yaml" }] };
  }
  return validatePluginManifest(data);
}

/** Manifest issues of a package; the manifest and its composition are returned whenever it parses, for listing. */
function examine(
  files: Files,
  folder: string | undefined,
): { manifest?: PluginManifest; composition?: PluginComposition; issues: PluginIssue[] } {
  const { manifest, issues } = decodeManifest(files.get(MANIFEST));
  if (!manifest) return { issues };
  if (folder !== undefined && manifest.id !== folder) issues.push({ code: "id", path: "id" });
  for (const [name, program] of Object.entries(manifest.programs))
    if ("script" in program.install && !files.has(program.install.script))
      issues.push({ code: "field", path: `programs.${name}.install.script`, issue: "missing_file" });
  if (manifest.tools && !files.has(manifest.tools.module))
    issues.push({ code: "field", path: "tools.module", issue: "missing_file" });
  manifest.docs.forEach((doc, index) => {
    if (!/^https?:\/\//.test(doc) && !files.has(doc))
      issues.push({ code: "field", path: `docs.${index}`, issue: "missing_file" });
  });
  return { manifest, composition: compose(files, manifest), issues };
}

async function readRecord(path: string): Promise<PluginRecord | undefined> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > RECORD_BYTES) return undefined;
    const parsed = pluginRecordSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads a package folder or .zip file with the install checks and examines its manifest; nothing is
 * written. A folder or one top zip folder must be named as the manifest id.
 */
export async function readPluginPackage(path: string, signal?: AbortSignal): Promise<PluginPackage> {
  signal?.throwIfAborted();
  const source = resolve(path);
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(source);
  } catch (error) {
    if (errno(error) === "ENOENT") throw fails("NOT_FOUND");
    throw error;
  }
  if (info.isSymbolicLink()) throw fails("DENIED");
  let pkg: Package;
  if (info.isDirectory()) {
    const leftOut: string[] = [];
    pkg = {
      source,
      files: await readFolder(source, false, signal, leftOut),
      folder: basename(source),
      kind: "folder",
      ...(leftOut.length && { leftOut: leftOut.sort(order) }),
    };
  } else if (info.isFile() && /\.zip$/i.test(source)) {
    const bytes = await readFile(source, signal ? { signal } : undefined);
    signal?.throwIfAborted();
    pkg = { source, ...readZip(bytes), kind: "zip" };
  } else throw fails("INVALID");
  signal?.throwIfAborted();
  const { manifest, composition, issues } = examine(pkg.files, pkg.folder);
  return {
    ...pkg,
    ...(manifest ? { manifest } : {}),
    ...(composition ? { composition } : {}),
    issues: issues.slice(0, PLUGIN_LIMITS.issues),
    sha256: pluginIntegrity(pkg.files),
  };
}

/**
 * Installed plugins under `<root>/installed/<id>/`, each with install.json. Nothing is cached:
 * every list and load re-reads the files and recomputes the integrity hash, so an edit after
 * install shows as "changed" and a restart sees exactly what is on disk.
 */
export class PluginStore {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly installed: string;
  private readonly staging: string;
  get root(): string {
    return this.options.root;
  }
  /** Request-bound hosts may share pending operations only for the same global/scoped identity. */
  get scopeKey(): string {
    return JSON.stringify([this.options.root, this.options.workbench ?? ""]);
  }
  constructor(
    private readonly options: { root: string; workbench?: string; now?: () => Date; uuid?: () => string },
  ) {
    this.installed = join(options.root, "installed");
    this.staging = join(options.root, "staging");
  }
  /** A view of the same global store plus the selected workbench's portable packages. */
  forWorkbench(workbench: string): PluginStore {
    return new PluginStore({ ...this.options, workbench });
  }
  private global(): PluginStore {
    return new PluginStore({ root: this.root });
  }
  private async scopedRoot(): Promise<string> {
    if (!this.options.workbench) throw fails("DENIED");
    // The host selects the workbench. Below its canonical root no redirected ancestor is accepted.
    const root = await realpath(this.options.workbench);
    let path = root;
    for (const part of [".vera", "plugins"]) {
      path = join(path, part);
      try {
        const info = await lstat(path);
        if (info.isSymbolicLink() || !info.isDirectory() || (await realpath(path)) !== path)
          throw fails("DENIED");
      } catch (error) {
        if (errno(error) !== "ENOENT") throw error;
      }
    }
    return path;
  }
  private async scopedCache(sha256?: string): Promise<PluginStore> {
    const path = await realpath(this.options.workbench ?? "");
    const key = createHash("sha256")
      .update(process.platform === "win32" ? path.toLowerCase() : path)
      .digest("hex");
    return new PluginStore({
      root: join(this.root, "workbenches", key, ...(sha256 ? ["snapshots", sha256] : [])),
      ...(this.options.now ? { now: this.options.now } : {}),
    });
  }
  private async scopedIds(): Promise<string[]> {
    const root = await this.scopedRoot();
    let entries: string[];
    try {
      entries = await readdir(root);
    } catch (error) {
      if (errno(error) !== "ENOENT") throw error;
      entries = [];
    }
    // Reservations are machine-local names, not trust: load still needs a verified hash snapshot.
    let reserved: string[];
    try {
      reserved = await readdir(join((await this.scopedCache()).root, "reserved"));
    } catch (error) {
      if (errno(error) !== "ENOENT") throw error;
      reserved = [];
    }
    const ids = [...new Set([...entries, ...reserved])].sort(order);
    if (ids.length > 1024) throw fails("INVALID");
    return ids;
  }
  async reviewScoped(id: string): Promise<PluginReview> {
    if (!pluginIdSchema.safeParse(id).success) throw fails("INVALID");
    const root = await this.scopedRoot();
    // A case alias on Windows is not a correctly named portable package.
    if (!(await readdir(root)).includes(id)) throw fails("NOT_FOUND");
    const review = await this.global().review(join(root, id));
    // Collision checks cannot depend on the bounded global presentation list.
    const installed = await lstat(join(this.installed, id)).catch((error) => {
      if (errno(error) !== "ENOENT") throw error;
      return undefined;
    });
    if (installed) review.issues.push({ code: "collision" });
    return review;
  }
  private async scopedTrust(id: string): Promise<PluginRecord | undefined> {
    const record = await readRecord(join((await this.scopedCache()).root, "reserved", id));
    return record?.id === id && record.tier === "local" ? record : undefined;
  }
  /** User-only action. Never exposed by the agent tool registry; does not enable or provision. */
  trustScoped(id: string, sha256: string): Promise<PluginInstalled> {
    return this.serial(async () => {
      const review = await this.reviewScoped(id);
      if (review.sha256 !== sha256) throw fails("CONFLICT");
      if (review.issues.length) throw fails("INVALID");
      const cache = await this.scopedCache(sha256);
      // A new hash always has a new code and managed-runtime path. Never replace old reviewed bytes.
      const existing = await cache.load(id).catch(() => undefined);
      if (!existing) await cache.install(review.path, sha256);
      const snapshot = await cache.load(id);
      const current = await this.reviewScoped(id);
      if (current.sha256 !== sha256 || current.issues.length) throw fails("CONFLICT");
      const root = (await this.scopedCache()).root;
      await mkdir(join(root, "reserved"), { recursive: true });
      await mkdir(join(root, "staging"), { recursive: true });
      const temporary = join(root, "staging", `${this.uuid()}.json`);
      try {
        // Reuse the validated format-1 install record as the selected hash; retained bytes alone grant no trust.
        await writeFile(temporary, JSON.stringify(snapshot.record), { flag: "wx" });
        await rename(temporary, join(root, "reserved", id));
      } finally {
        await rm(temporary, { force: true });
      }
      if ((await this.load(id)).record.sha256 !== sha256) throw fails("CONFLICT");
      return this.scopedSummary(id);
    });
  }
  private async scopedSummary(id: string): Promise<PluginInstalled> {
    let review: PluginReview;
    try {
      review = await this.reviewScoped(id);
    } catch {
      return { id, source: "workbench", issues: [{ code: "unavailable" }] };
    }
    const { manifest, composition, sha256 } = review;
    const issues = [...review.issues];
    let trusted: LoadedPlugin | undefined;
    try {
      trusted = await (await this.scopedCache(sha256)).load(id);
    } catch {}
    const selected = await this.scopedTrust(id);
    if (!trusted || selected?.sha256 !== sha256) {
      const reserved = await lstat(join((await this.scopedCache()).root, "reserved", id)).catch(
        () => undefined,
      );
      issues.push({ code: reserved ? "changed" : "untrusted" });
    } else if (trusted.record.sha256 !== sha256) issues.push({ code: "changed" });
    return {
      id,
      source: "workbench",
      sha256,
      issues,
      ...(manifest
        ? {
            name: manifest.name,
            version: manifest.version,
            description: manifest.description,
            ecosystem: manifest.ecosystem,
            platforms: manifest.platforms,
          }
        : {}),
      ...(trusted && !issues.length
        ? {
            tier: trusted.record.tier,
            installedAt: trusted.record.installedAt,
            irreversible:
              manifest?.rules
                .filter((rule) => rule.risk === "irreversible")
                .map(({ match, note }) => ({ match, ...(note ? { note } : {}) })) ?? [],
            ...(manifest && composition ? { manifest, composition } : {}),
          }
        : {}),
    };
  }
  /**
   * Once per process and root, before the first read or change: puts back the previous copy of a plugin whose
   * reinstall stopped between its two renames and removes what older operations left in staging. Best effort.
   */
  private recover(): Promise<void> {
    let done = recovered.get(this.root);
    if (!done) {
      done = this.sweep().catch(() => {});
      recovered.set(this.root, done);
    }
    return done;
  }
  private async sweep(): Promise<void> {
    for (const name of await readdir(this.staging)) {
      const path = join(this.staging, name);
      const previous = name.endsWith(PREVIOUS);
      const record = previous ? await readRecord(join(path, RECORD)) : undefined;
      const target = record && join(this.installed, record.id);
      if (target && !(await lstat(target).catch(() => undefined))) {
        await rename(path, target).catch(() => {});
        continue;
      }
      const info = await lstat(path).catch(() => undefined);
      if (info && (previous || Date.now() - info.mtimeMs > STALE_STAGE_MS))
        await rm(path, { recursive: true, force: true }).catch(() => {});
    }
  }
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const recoveredTask = () => this.recover().then(task);
    const run = this.queue.then(recoveredTask, recoveredTask);
    this.queue = run.catch(() => {});
    return run;
  }
  private uuid() {
    return (this.options.uuid ?? randomUUID)();
  }
  /** Installed folder names, including invalid ones. */
  async ids(): Promise<string[]> {
    if (this.options.workbench) {
      const ids = [...new Set([...(await this.global().ids()), ...(await this.scopedIds())])].sort(order);
      if (ids.length > 1024) throw fails("INVALID");
      return ids;
    }
    await this.recover();
    try {
      const entries = await readdir(this.installed, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
        .map((entry) => entry.name)
        .sort(order)
        .slice(0, 1024);
    } catch (error) {
      if (errno(error) === "ENOENT") return [];
      throw error;
    }
  }
  private async inspect(id: string) {
    const folder = join(this.installed, id);
    const issues: PluginIssue[] = [];
    const record = await readRecord(join(folder, RECORD));
    if (!record) issues.push({ code: "record" });
    let manifest: PluginManifest | undefined;
    let composition: PluginComposition | undefined;
    try {
      const files = await readFolder(folder, true);
      if (record && pluginIntegrity(files) !== record.sha256) issues.push({ code: "changed" });
      const examined = examine(files, id);
      manifest = examined.manifest;
      composition = examined.composition;
      issues.push(...examined.issues);
      if (record && manifest && (record.id !== id || record.version !== manifest.version))
        issues.push({ code: "record" });
    } catch (error) {
      issues.push({ code: (error as VeraError | undefined)?.code === "DENIED" ? "changed" : "unavailable" });
    }
    return { folder, record, manifest, composition, issues: issues.slice(0, PLUGIN_LIMITS.issues) };
  }
  private async summary(id: string): Promise<PluginInstalled> {
    const { record, manifest, composition, issues } = await this.inspect(id);
    return {
      id,
      issues,
      ...(manifest
        ? {
            version: manifest.version,
            name: manifest.name,
            description: manifest.description,
            ecosystem: manifest.ecosystem,
            platforms: manifest.platforms,
          }
        : {}),
      ...(manifest && !issues.length
        ? {
            irreversible: manifest.rules
              .filter((rule) => rule.risk === "irreversible")
              .map(({ match, note }) => (note === undefined ? { match } : { match, note })),
            manifest,
            ...(composition ? { composition } : {}),
          }
        : {}),
      ...(record
        ? {
            tier: record.tier,
            source: record.source.kind,
            sha256: record.sha256,
            installedAt: record.installedAt,
          }
        : {}),
    };
  }
  /**
   * Reads run outside the install queue: during the rename window of a reinstall a plugin may list as
   * unavailable for a moment, never as valid with mixed files.
   */
  async list(): Promise<PluginInstalled[]> {
    if (this.options.workbench) {
      await this.ids(); // Refuse an oversized combined IPC view before inspecting any partial list.
      const scoped = new Set(await this.scopedIds());
      const global = await this.global().list();
      const result = global.filter((plugin) => ![...scoped].some((id) => this.sameId(id, plugin.id)));
      for (const id of scoped) result.push(await this.scopedSummary(id));
      if (result.length > 1024) throw fails("INVALID");
      return result.sort((a, b) => order(a.id, b.id));
    }
    const result: PluginInstalled[] = [];
    for (const id of await this.ids()) result.push(await this.summary(id));
    return result;
  }
  /** Inspect one installed package using the same scoped precedence and reporting as list(). */
  async installedSummary(id: string): Promise<PluginInstalled | undefined> {
    if (!pluginIdSchema.safeParse(id).success) return undefined;
    if (this.options.workbench) {
      const scoped = (await this.scopedIds()).find((name) => this.sameId(name, id));
      if (scoped !== undefined) return scoped === id ? this.scopedSummary(id) : undefined;
      return this.global().installedSummary(id);
    }
    return (await this.ids()).includes(id) ? this.summary(id) : undefined;
  }
  private async declaresProgram(folder: string, program: string): Promise<boolean> {
    try {
      const parent = await lstat(folder);
      if (!parent.isDirectory() || parent.isSymbolicLink()) return false;
      const path = join(folder, MANIFEST);
      const info = await lstat(path);
      if (!info.isFile() || info.isSymbolicLink() || info.size > PLUGIN_LIMITS.manifestBytes) return false;
      const { manifest } = decodeManifest(await readSeen(path, info));
      return manifest !== undefined && Object.hasOwn(manifest.programs, program);
    } catch {
      return false;
    }
  }
  /** Load an issue-free plugin, optionally skipping packages whose manifests omit the requested program. */
  async load(id: string, program?: string): Promise<LoadedPlugin> {
    if (this.options.workbench) {
      if (!(await this.scopedIds()).some((scoped) => this.sameId(scoped, id)))
        return this.global().load(id, program);
      const review = await this.reviewScoped(id);
      if (review.issues.length) throw fails("DENIED");
      if ((await this.scopedTrust(id))?.sha256 !== review.sha256) throw fails("DENIED");
      const cache = await this.scopedCache(review.sha256);
      const plugin = await cache.load(id).catch(() => {
        throw fails("DENIED");
      });
      if (plugin.record.sha256 !== review.sha256) throw fails("DENIED");
      if (program !== undefined && !Object.hasOwn(plugin.manifest.programs, program))
        throw fails("NOT_FOUND");
      return {
        ...plugin,
        runtimeKey: createHash("sha256").update(cache.root).digest("hex"),
        verify: async () => {
          try {
            if ((await this.scopedCache(review.sha256)).root !== cache.root) throw fails("CONFLICT");
            if ((await this.scopedTrust(id))?.sha256 !== review.sha256) throw fails("CONFLICT");
            const current = await this.reviewScoped(id);
            const snapshot = await cache.load(id);
            if (
              current.issues.length ||
              current.sha256 !== review.sha256 ||
              snapshot.record.sha256 !== review.sha256
            )
              throw fails("CONFLICT");
          } catch {
            throw fails("CONFLICT");
          }
        },
      };
    }
    if (!pluginIdSchema.safeParse(id).success || !(await this.ids()).includes(id)) throw fails("NOT_FOUND");
    // The preview can only rule a package out. The complete integrity check still authorizes a match.
    if (program !== undefined && !(await this.declaresProgram(join(this.installed, id), program)))
      throw fails("NOT_FOUND");
    const { folder, record, manifest, issues } = await this.inspect(id);
    if (issues.length || !record || !manifest) throw fails("INVALID");
    if (program !== undefined && !Object.hasOwn(manifest.programs, program)) throw fails("NOT_FOUND");
    const module = manifest.tools?.module;
    return {
      folder,
      record,
      manifest,
      ...(module && {
        readToolModule: async () => {
          const files = await readFolder(folder, true);
          const bytes = files.get(module);
          if (!bytes || pluginIntegrity(files) !== record.sha256) throw fails("CONFLICT");
          return bytes;
        },
      }),
    };
  }
  private sameId(a: string, b: string): boolean {
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  }
  /**
   * What installing a folder or .zip file would install, without installing it: the integrity hash
   * install.json would record, the manifest whenever it parses, every issue and the version of an
   * installed plugin with the same id.
   */
  async review(path: string): Promise<PluginReview> {
    const { manifest, composition, issues, ...pkg } = await readPluginPackage(path);
    const help = manifest ? helpPages(pkg.files) : {};
    const installed =
      manifest && (await this.ids()).includes(manifest.id) ? await this.summary(manifest.id) : undefined;
    return {
      path: pkg.source,
      kind: pkg.kind,
      sha256: pkg.sha256,
      issues,
      ...(manifest ? { manifest } : {}),
      ...(composition ? { composition } : {}),
      ...(manifest &&
      composition &&
      !issues.length &&
      skillsAndDocumentationOnly(pkg.files, manifest, composition)
        ? { skillsAndDocumentationOnly: true as const }
        : {}),
      ...(Object.keys(help).length ? { help } : {}),
      ...(installed
        ? { installed: installed.version === undefined ? {} : { version: installed.version } }
        : {}),
    };
  }

  /** Trial installation may introduce an ID or replace another trial. */
  async assertTrialReplaceable(id: string, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (!pluginIdSchema.safeParse(id).success) throw fails("INVALID");
    await this.recover();
    signal?.throwIfAborted();
    const folder = join(this.installed, id);
    const info = await lstat(folder).catch((error: unknown) => {
      if (errno(error) !== "ENOENT") throw error;
      return undefined;
    });
    if (!info) {
      if (this.options.workbench && (await this.scopedIds()).some((scoped) => this.sameId(id, scoped)))
        throw fails("DENIED");
    } else {
      if (!info.isDirectory() || info.isSymbolicLink()) throw fails("DENIED");
      const record = await readRecord(join(folder, RECORD));
      if (record?.id !== id || record.tier !== "trial") throw fails("DENIED");
    }
    signal?.throwIfAborted();
  }
  /**
   * Installs a folder or a .zip file, replacing an installed one of the same id: a local plugin, or
   * with `origin` a catalog plugin of that tier. With `sha256` (the hash the user reviewed), a package
   * whose files differ is CONFLICT.
   */
  install(
    path: string,
    sha256?: string,
    origin?: PluginOrigin,
    trial = false,
    assertCurrent?: () => void,
    signal?: AbortSignal,
  ): Promise<PluginInstalled> {
    return this.serial(async () => {
      signal?.throwIfAborted();
      const pkg = await readPluginPackage(path, signal);
      assertCurrent?.();
      if (sha256 !== undefined && pkg.sha256 !== sha256) throw fails("CONFLICT");
      const { manifest, issues } = pkg;
      const first = issues[0];
      if (first || !manifest)
        throw {
          ...fails("INVALID"),
          params: { issue: first?.code ?? "manifest", ...(first?.path ? { path: first.path } : {}) },
        };
      const record: PluginRecord = {
        format: 1,
        id: manifest.id,
        version: manifest.version,
        tier: trial ? "trial" : (origin?.tier ?? "local"),
        source: origin ? { kind: "catalog", path: origin.url } : { kind: pkg.kind, path: pkg.source },
        sha256: pkg.sha256,
        installedAt: (this.options.now?.() ?? new Date()).toISOString(),
        programs: {},
      };
      await mkdir(this.staging, { recursive: true });
      const stage = join(this.staging, this.uuid());
      try {
        const writeOptions = { flag: "wx", ...(signal && { signal }) };
        for (const [relative, data] of pkg.files) {
          signal?.throwIfAborted();
          const target = join(stage, ...relative.split("/"));
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, data, writeOptions);
        }
        await writeFile(join(stage, RECORD), `${JSON.stringify(record, null, 2)}\n`, writeOptions);
        await mkdir(this.installed, { recursive: true });
        const target = join(this.installed, manifest.id);
        const previous = join(this.staging, `${this.uuid()}${PREVIOUS}`);
        if (trial) await this.assertTrialReplaceable(manifest.id, signal);
        signal?.throwIfAborted();
        assertCurrent?.();
        let replaced = false;
        try {
          await rename(target, previous);
          replaced = true;
        } catch (error) {
          if (errno(error) !== "ENOENT") throw busy(error);
        }
        try {
          await rename(stage, target);
        } catch (error) {
          if (replaced) await rename(previous, target).catch(() => {});
          throw busy(error);
        }
        // The new version is in place; a leftover old folder in staging is only disk space.
        if (replaced) await rm(previous, { recursive: true, force: true }).catch(() => {});
      } finally {
        await rm(stage, { recursive: true, force: true });
      }
      return this.summary(manifest.id);
    });
  }
  /** Agent installation path; trust can only be raised by the separate user action. */
  installTrial(
    path: string,
    sha256: string,
    assertCurrent?: () => void,
    signal?: AbortSignal,
  ): Promise<PluginInstalled> {
    return this.install(path, sha256, undefined, true, assertCurrent, signal);
  }
  /** User action bound to the healthy trial package displayed on the Plugins page. */
  promote(id: string, sha256: string): Promise<PluginInstalled> {
    return this.serial(async () => {
      const plugin = await this.load(id);
      if (plugin.record.sha256 !== sha256) throw fails("CONFLICT");
      if (plugin.record.tier !== "trial") throw fails("DENIED");
      const path = join(plugin.folder, RECORD);
      await mkdir(this.staging, { recursive: true });
      const temporary = join(this.staging, `.promote-${this.uuid()}.tmp`);
      try {
        await writeFile(temporary, `${JSON.stringify({ ...plugin.record, tier: "local" }, null, 2)}\n`, {
          flag: "wx",
        });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
      return this.summary(id);
    });
  }
  /** Export only the verified portable package, excluding the machine-local installation record. */
  export(id: string, sha256: string): Promise<Uint8Array> {
    return this.serial(async () => {
      const plugin = await this.load(id);
      const files = await readFolder(plugin.folder, true);
      if (plugin.record.sha256 !== sha256 || pluginIntegrity(files) !== sha256) throw fails("CONFLICT");
      const bytes = zipSync(Object.fromEntries([...files].sort(([a], [b]) => order(a, b))), {
        mtime: new Date(1980, 0, 1),
      });
      return bytes;
    });
  }
  /**
   * Adds program versions to install.json after provisioning, atomically and only while the installed
   * plugin is the one the versions were probed for (its hash); a reinstall in between is CONFLICT.
   */
  recordPrograms(id: string, sha256: string, programs: Readonly<Record<string, string>>): Promise<void> {
    if (this.options.workbench)
      return this.serial(async () => {
        const plugin = await this.load(id);
        if (plugin.record.sha256 !== sha256) throw fails("CONFLICT");
        const store = plugin.verify ? await this.scopedCache(sha256) : this.global();
        await store.recordPrograms(id, sha256, programs);
      });
    return this.serial(async () => {
      if (!pluginIdSchema.safeParse(id).success || !(await this.ids()).includes(id)) throw fails("NOT_FOUND");
      const path = join(this.installed, id, RECORD);
      const record = await readRecord(path);
      if (!record || record.sha256 !== sha256) throw fails("CONFLICT");
      const next = pluginRecordSchema.parse({ ...record, programs: { ...record.programs, ...programs } });
      // Written beside the plugins, never inside one: a stray file there would fail its integrity hash.
      await mkdir(this.staging, { recursive: true });
      const temporary = join(this.staging, `${this.uuid()}.json`);
      try {
        await writeFile(
          temporary,
          `${JSON.stringify(next, null, 2)}
`,
          { flag: "wx" },
        );
        await rename(temporary, path).catch((error) => {
          throw busy(error);
        });
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }
  uninstall(id: string): Promise<void> {
    return this.serial(async () => {
      if (!pluginIdSchema.safeParse(id).success || !(await this.ids()).includes(id)) throw fails("NOT_FOUND");
      await mkdir(this.staging, { recursive: true });
      const removed = join(this.staging, this.uuid());
      await rename(join(this.installed, id), removed).catch((error) => {
        throw busy(error);
      });
      await rm(removed, { recursive: true, force: true }).catch(() => {});
    });
  }
}
