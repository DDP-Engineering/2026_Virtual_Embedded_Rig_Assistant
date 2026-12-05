import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CATALOG_CHANNELS,
  CATALOG_LIMITS,
  type CatalogChannel,
  type CatalogIndex,
  type CatalogMaintainers,
  type CatalogPack,
  catalogChannelIndex,
  catalogIndexSchema,
  catalogMaintainersSchema,
  catalogPacksSchema,
  classifyCommand,
  dangerousToken,
  pluginConfigurable,
  pluginDependencies,
  pluginHighestRisk,
  pluginMaturity,
  programCommandLine,
  ruleNamesProgram,
  type VeraError,
} from "@vera/shared";
import { zipSync } from "fflate";
import { LineCounter, parseDocument } from "yaml";
import type { z } from "zod";
import { type PluginPackage, readPluginPackage } from "./store.js";

/** One finding of the catalog check (spec REQ-DATA-b40d3f9b §2); `where` is a plugin id or file name. */
export interface CatalogIssue {
  where: string;
  code: "source" | "package" | "manifest" | "rules" | "token" | "reference" | "dependency" | "output";
  detail: string;
}
const PACKS = "packs.yaml";
const MAINTAINERS = "catalog.yaml";
/** Every zip entry carries this local date, so one source always gives the same bytes. */
const ZIP_DATE = new Date(1980, 0, 1, 0, 0, 0);
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const errno = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

/** A YAML source file parsed with the store's strictness (unique keys, no aliases) and its schema. */
async function readYaml<T extends z.ZodType>(
  folder: string,
  name: string,
  schema: T,
  issues: CatalogIssue[],
): Promise<z.infer<T> | undefined> {
  const problem = (detail: string) => {
    issues.push({ where: name, code: "source", detail });
    return undefined;
  };
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(join(folder, name)));
  } catch (error) {
    return problem(errno(error) === "ENOENT" ? "missing" : "not UTF-8 text");
  }
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines, uniqueKeys: true });
  const error = doc.errors[0];
  if (error) return problem(`YAML error at line ${lines.linePos(error.pos[0]).line}`);
  let data: unknown;
  try {
    data = doc.toJS({ maxAliasCount: 0 });
  } catch {
    return problem("YAML aliases are not allowed");
  }
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const first = parsed.error.issues[0];
  return problem(`${first?.path.map(String).join(".") || "(root)"} ${first?.code ?? "invalid"}`);
}

interface Examined {
  issues: CatalogIssue[];
  packages: Map<string, PluginPackage>;
  packs?: CatalogPack[];
  maintainers?: CatalogMaintainers;
}

/** Reads and checks a catalog source; plugins keep folder order (ascending). */
async function examineSource(folder: string, draft = false): Promise<Examined> {
  const issues: CatalogIssue[] = [];
  const packs = await readYaml(folder, PACKS, catalogPacksSchema, issues);
  const maintainers = await readYaml(folder, MAINTAINERS, catalogMaintainersSchema, issues);
  const names = (await readdir(folder, { withFileTypes: true }))
    .filter((entry) => (entry.isDirectory() || entry.isSymbolicLink()) && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort(order);
  const known = new Set(names);
  const packages = new Map<string, PluginPackage>();
  const reviewableHelp = new Map<string, Set<string>>();
  for (const name of names) {
    let pkg: PluginPackage;
    try {
      pkg = await readPluginPackage(join(folder, name));
    } catch (error) {
      issues.push({ where: name, code: "package", detail: (error as VeraError).code ?? String(error) });
      continue;
    }
    const { manifest } = pkg;
    const manifestIssues =
      draft && pkg.files.has("src/index.ts")
        ? pkg.issues.filter((issue) => issue.path !== "tools.module" || issue.issue !== "missing_file")
        : pkg.issues;
    for (const issue of manifestIssues)
      issues.push({
        where: name,
        code: "manifest",
        detail: [
          issue.code,
          issue.path,
          issue.issue,
          issue.line === undefined ? undefined : `line ${issue.line}`,
        ]
          .filter(Boolean)
          .join(" "),
      });
    if (!manifest || manifestIssues.length) continue;
    if (manifest.tools && !maintainers?.official.includes(name))
      issues.push({
        where: name,
        code: "manifest",
        detail: "Only official plugins can declare tool modules.",
      });
    packages.set(name, pkg);
    const exactHelp = new Set<string>();
    reviewableHelp.set(name, exactHelp);
    const unreviewedToken = (match: string, risk: "safe" | "device-read", token = dangerousToken(match)) => {
      if (token && !maintainers?.reviewed.some((mark) => mark.plugin === name && mark.match === match))
        issues.push({ where: name, code: "token", detail: `${token} in "${match}" at ${risk}` });
    };
    for (const [program, declared] of Object.entries(manifest.programs)) {
      if (!manifest.rules.some((rule) => ruleNamesProgram(rule.match, program)))
        issues.push({ where: name, code: "rules", detail: `program ${program} has no rule` });
      // The index lists a vendor program with this hint as its guide; VERA never installs it.
      if ("find" in declared.install && !declared.install.hint)
        issues.push({ where: name, code: "dependency", detail: `program ${program} has no vendor guide` });
      const help = declared.subcommandHelp;
      if (!help) continue;
      for (const command of help.commands) {
        const args = [command, help.flag];
        const match = programCommandLine(program, args);
        const token = dangerousToken(match);
        if (
          token &&
          classifyCommand(manifest.rules, program, args, declared.optionSyntax, help).risk === "safe"
        ) {
          exactHelp.add(match);
          unreviewedToken(match, "safe", token);
        }
      }
    }
    for (const rule of manifest.rules) {
      if (rule.risk === "safe" || rule.risk === "device-read") unreviewedToken(rule.match, rule.risk);
    }
    for (const required of manifest.requires)
      if (!known.has(required))
        issues.push({ where: name, code: "reference", detail: `requires ${required}` });
  }
  // Plugins that require each other in a circle have no order in which they could be installed.
  const reaches = (from: string, to: string, seen = new Set<string>()): boolean => {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (packages.get(from)?.manifest?.requires ?? []).some((next) => reaches(next, to, seen));
  };
  for (const [name, pkg] of packages)
    for (const required of pkg.manifest?.requires ?? [])
      if (reaches(required, name))
        issues.push({
          where: name,
          code: "reference",
          detail: `requires ${required}, which requires ${name} again`,
        });
  for (const pack of packs ?? [])
    for (const group of pack.groups)
      for (const id of group.plugins)
        if (!known.has(id))
          issues.push({
            where: PACKS,
            code: "reference",
            detail: `pack ${pack.id} group ${group.name} names ${id}`,
          });
  for (const id of maintainers?.official ?? [])
    if (!known.has(id))
      issues.push({ where: MAINTAINERS, code: "reference", detail: `official names ${id}` });
  for (const id of Object.keys(maintainers?.metadata ?? {}))
    if (!known.has(id))
      issues.push({ where: MAINTAINERS, code: "reference", detail: `metadata names ${id}` });
  for (const mark of maintainers?.reviewed ?? []) {
    // A plugin with its own issues is reported above; its marks wait until it reads again.
    if (known.has(mark.plugin) && !packages.has(mark.plugin)) continue;
    if (
      !reviewableHelp.get(mark.plugin)?.has(mark.match) &&
      !packages.get(mark.plugin)?.manifest?.rules.some((rule) => rule.match === mark.match)
    )
      issues.push({
        where: MAINTAINERS,
        code: "reference",
        detail: `reviewed names no rule "${mark.match}" of ${mark.plugin}`,
      });
  }
  return {
    issues,
    packages,
    ...(packs ? { packs } : {}),
    ...(maintainers ? { maintainers } : {}),
  };
}

/**
 * A catalog source as `vera catalog build` reads it: its issues, its valid packages by folder name (ascending),
 * the ids `catalog.yaml` marks official and the packs of `packs.yaml`.
 */
export async function readCatalogSource(folder: string): Promise<{
  issues: CatalogIssue[];
  packages: Map<string, PluginPackage>;
  official: Set<string>;
  packs: CatalogPack[];
}> {
  const examined = await examineSource(folder, true);
  return {
    issues: examined.issues,
    packages: examined.packages,
    official: new Set(examined.maintainers?.official ?? []),
    packs: examined.packs ?? [],
  };
}

/** The CI check of a catalog source: every issue, in source order; none means the source may merge. */
export async function checkCatalogSource(folder: string): Promise<CatalogIssue[]> {
  return (await examineSource(folder, true)).issues;
}

/**
 * The release of a catalog source: one deterministic `<id>-<version>.zip` per plugin (package under
 * `<id>/`) and `index.json`. With any issue, or an output folder that is not empty, nothing is written.
 */
export async function buildCatalogRelease(
  folder: string,
  out: string,
): Promise<{ issues: CatalogIssue[]; index?: CatalogIndex }> {
  const examined = await examineSource(folder);
  const issues = [...examined.issues];
  try {
    if ((await readdir(out)).length)
      issues.push({ where: out, code: "output", detail: "the folder is not empty" });
  } catch (error) {
    if (errno(error) !== "ENOENT") throw error;
  }
  if (issues.length) return { issues };
  const official = new Set(examined.maintainers?.official ?? []);
  const zips = new Map<string, Uint8Array>();
  const plugins: CatalogIndex["plugins"] = [];
  for (const [id, pkg] of examined.packages) {
    const manifest = pkg.manifest;
    if (!manifest) continue;
    const entries: Record<string, Uint8Array> = {};
    for (const path of [...pkg.files.keys()].sort(order))
      entries[`${id}/${path}`] = pkg.files.get(path) ?? new Uint8Array();
    const zip = zipSync(entries, { level: 9, mtime: ZIP_DATE });
    const url = `${id}-${manifest.version}.zip`;
    zips.set(url, zip);
    plugins.push({
      activities: [],
      keywords: [],
      ...examined.maintainers?.metadata[id],
      id,
      version: manifest.version,
      tier: official.has(id) ? "official" : "community",
      ecosystem: manifest.ecosystem,
      platforms: manifest.platforms,
      name: manifest.name,
      summary: manifest.summary,
      description: manifest.description,
      ...(manifest.translations ? { translations: manifest.translations } : {}),
      risk: pluginHighestRisk(manifest.rules),
      requires: manifest.requires,
      dependencies: pluginDependencies(manifest),
      ...(pluginConfigurable(manifest) ? { configurable: true as const } : {}),
      url,
      sha256: createHash("sha256").update(zip).digest("hex"),
      ...(manifest.tools && { packageSha256: pkg.sha256 }),
      bytes: zip.length,
    });
  }
  const parsed = catalogIndexSchema.safeParse({ format: 1, plugins, packs: examined.packs ?? [] });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      issues: [{ where: "index.json", code: "source", detail: `${first?.path.join(".")} ${first?.code}` }],
    };
  }
  const indexText = `${JSON.stringify(parsed.data, null, 2)}\n`;
  if (Buffer.byteLength(indexText, "utf8") > CATALOG_LIMITS.indexBytes)
    return {
      issues: [
        { where: "index.json", code: "source", detail: `index exceeds ${CATALOG_LIMITS.indexBytes} bytes` },
      ],
    };
  await mkdir(out, { recursive: true });
  for (const [name, zip] of zips) await writeFile(join(out, name), zip, { flag: "wx" });
  await writeFile(join(out, "index.json"), indexText, { flag: "wx" });
  // A channel index is never larger than index.json, so the size check above covers it.
  for (const channel of CATALOG_CHANNELS)
    await writeFile(
      join(out, catalogChannelIndex(channel)),
      `${JSON.stringify(catalogChannel(parsed.data, channel), null, 2)}\n`,
      { flag: "wx" },
    );
  return { issues: [], index: parsed.data };
}

/**
 * The index of one release channel, naming that channel so a signature covers it: `pre-release` lists the
 * whole index; `stable` keeps the plugins of a stable version (`pluginMaturity`), and each pack only those of
 * them, without groups or packs left empty.
 */
export function catalogChannel(index: CatalogIndex, channel: CatalogChannel): CatalogIndex {
  if (channel === "pre-release")
    return { format: index.format, channel, plugins: index.plugins, packs: index.packs };
  const plugins = index.plugins.filter((entry) => pluginMaturity(entry.version) === "stable");
  const kept = new Set(plugins.map((entry) => entry.id));
  const packs = index.packs.flatMap((pack) => {
    const groups = pack.groups.flatMap((group) => {
      const ids = group.plugins.filter((id) => kept.has(id));
      return ids.length ? [{ ...group, plugins: ids }] : [];
    });
    return groups.length ? [{ ...pack, groups }] : [];
  });
  return { format: index.format, channel, plugins, packs };
}

/**
 * A new catalog signing key pair: the Ed25519 private key as PKCS#8 PEM (mode 0600 on Linux; on Windows the
 * file keeps its folder's ACL) and its public key as SPKI PEM. Neither file may exist; when the public key
 * cannot be written, the new private key goes.
 */
export async function generateCatalogKeys(privatePath: string, publicPath: string): Promise<void> {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  await writeFile(privatePath, privateKey.export({ type: "pkcs8", format: "pem" }), {
    flag: "wx",
    mode: 0o600,
  });
  try {
    await writeFile(publicPath, publicKey.export({ type: "spki", format: "pem" }), { flag: "wx" });
  } catch (error) {
    await rm(privatePath, { force: true });
    throw error;
  }
}

/**
 * Signs the channel indexes of a release folder: `<index>.sig` holds the base64 Ed25519 signature of the
 * index file's bytes. With `publicPem`, a private key that does not belong to it signs nothing, nor does
 * a release that misses a channel index. Returns the signed index names.
 */
export async function signCatalogRelease(
  folder: string,
  privatePem: string,
  publicPem?: string,
): Promise<string[]> {
  const key = createPrivateKey(privatePem);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("The signing key is not an Ed25519 private key.");
  const spki = (pem: string) => createPublicKey(pem).export({ type: "spki", format: "der" });
  if (publicPem !== undefined && !spki(privatePem).equals(spki(publicPem)))
    throw new Error("The signing key does not match the public key.");
  const names = CATALOG_CHANNELS.map(catalogChannelIndex);
  const signatures: [string, string][] = [];
  for (const name of names) {
    let bytes: Buffer;
    try {
      bytes = await readFile(join(folder, name));
    } catch {
      throw new Error(`The release has no ${name}.`);
    }
    signatures.push([`${name}.sig`, `${sign(null, bytes, key).toString("base64")}\n`]);
  }
  for (const [name, text] of signatures) await writeFile(join(folder, name), text);
  return names;
}
