import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, createReadStream, existsSync, openSync, writeSync } from "node:fs";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { importSoftware, software } from "../environment/software.mjs";
import { updateFilePattern } from "../release/update-config.mjs";

export const repository = resolve(software, "..");
export const deliveryRoot = join(repository, "07_Delivery");
export const catalogPublicKey = join(repository, "02_Tools/release/catalog-signing-key.pub.pem");
export const platforms = ["windows-x64", "linux-x64"];
export const sumsName = "SHA256SUMS";
export const manifestName = "delivery.json";
export const releaseNotesName = "RELEASE-NOTES.md";
export const licenseName = "LICENSE.txt";
/** GitHub refuses a release asset of 2 GiB or more. */
export const assetLimit = 2 * 1024 ** 3;
/** Plugins a dependency kit leaves out unless --skip names others: on Windows FreeCAD, whose archive alone would
 * push that kit past assetLimit. */
export const kitSkipDefaults = { "windows-x64": "freecad" };

const categoryTitles = { new: "New", improved: "Improved", fixed: "Fixed" };

export function formatReleaseNotes(document, version) {
  const lines = [`# VERA ${version} release notes`, ""];
  if (document.date) lines.push(String(document.date), "");
  const entries = document.entries ?? [];
  for (const [category, title] of Object.entries(categoryTitles)) {
    const own = entries.filter((entry) => entry.category === category);
    if (own.length)
      lines.push(`## ${title}`, "", ...own.map((entry) => `- **${entry.topic.en}:** ${entry.text.en}`), "");
  }
  if (!entries.length) lines.push("No user-visible changes.", "");
  lines.push("Settings > About > What's new shows these notes in the interface language.", "");
  return lines.join("\n");
}

export async function releaseNotesFor(desktopVersion, version, root = software) {
  const { parse } = await importSoftware("yaml");
  const folder = join(root, "release-notes");
  const own = join(folder, `${desktopVersion}.yaml`);
  const file = existsSync(own) ? own : join(folder, "unreleased.yaml");
  return formatReleaseNotes(parse(await readFile(file, "utf8")), version);
}

export function deliveryVersion(desktopVersion, commit) {
  return desktopVersion === "0.0.0" ? `0.0.0-${commit}` : desktopVersion;
}

export const deliveryFolderName = (version) => `vera-${version}`;

function git(args) {
  return execFileSync("git", args, { cwd: repository, encoding: "utf8" }).trim();
}

export async function currentDelivery(root = deliveryRoot) {
  const desktop = JSON.parse(await readFile(join(software, "src/apps/desktop/package.json"), "utf8"));
  const commit = git(["rev-parse", "--short", "HEAD"]);
  const version = deliveryVersion(desktop.version, commit);
  return {
    version,
    desktopVersion: desktop.version,
    commit,
    dirty: git(["status", "--porcelain"]) !== "",
    folder: join(root, deliveryFolderName(version)),
  };
}

export function hostPlatform(platform = process.platform, arch = process.arch) {
  if (arch !== "x64") return undefined;
  if (platform === "win32") return "windows-x64";
  if (platform === "linux") return "linux-x64";
  return undefined;
}

export function requireHost(platform, host = hostPlatform()) {
  if (!platforms.includes(platform)) throw new Error("--platform must be windows-x64 or linux-x64");
  if (platform !== host)
    throw new Error(`${platform} is built on a ${platform} host; this host is ${host ?? "unsupported"}`);
}

export async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function sha512File(path) {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("base64");
}

export const isUpdateFile = (name) => updateFilePattern.test(name);

export async function checkUpdateFiles(folder, files, desktopVersion, platform, hash512 = sha512File) {
  const { parse } = await importSoftware("yaml");
  const present = new Set(files);
  const problems = [];
  for (const name of files.filter((file) => file.endsWith(".blockmap")))
    if (!present.has(name.slice(0, -".blockmap".length)))
      problems.push(`${name}: belongs to no installer here`);
  for (const name of files.filter((file) => file.endsWith(".yml"))) {
    if (name.endsWith("-linux.yml") !== (platform === "linux-x64")) {
      problems.push(`${name}: channel file of another platform`);
      continue;
    }
    let info;
    try {
      info = parse(await readFile(join(folder, name), "utf8"));
    } catch {
      problems.push(`${name}: not YAML`);
      continue;
    }
    if (info?.version !== desktopVersion)
      problems.push(`${name}: version ${info?.version}, expected ${desktopVersion}`);
    const entries = Array.isArray(info?.files) ? info.files : [];
    if (!entries.length) problems.push(`${name}: lists no files`);
    if (platform === "windows-x64") {
      for (const asset of files.filter((file) => /\.(exe|zip)$/.test(file))) {
        if (!entries.some((entry) => entry?.url === asset))
          problems.push(`${name}: ${asset} is missing from files`);
      }
    }
    for (const entry of entries) {
      const url = String(entry?.url ?? "");
      if (!present.has(url) || isUpdateFile(url))
        problems.push(`${name}: ${url} is not an installer of this part`);
      else if ((await stat(join(folder, url))).size !== entry.size)
        problems.push(`${name}: ${url} size differs`);
      else if ((await hash512(join(folder, url))) !== entry.sha512)
        problems.push(`${name}: ${url} SHA-512 differs`);
    }
  }
  return problems;
}

export async function describeFile(folder, name) {
  const path = join(folder, name);
  return { path: name, bytes: (await stat(path)).size, sha256: await sha256File(path) };
}

export async function listFiles(folder) {
  return (await readdir(folder, { withFileTypes: true }))
    .filter((item) => item.isFile())
    .map((item) => item.name)
    .sort();
}

export function formatSums(entries) {
  return [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((entry) => `${entry.sha256}  ${entry.path}\n`)
    .join("");
}

export function parseSums(text) {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const match = /^([0-9a-f]{64}) [ *](.+)$/.exec(line.replace(/\r$/, ""));
      if (!match) throw new Error(`malformed ${sumsName} line: ${line}`);
      return { sha256: match[1], path: match[2] };
    });
}

export async function writeSums(folder, entries) {
  await writeFile(join(folder, sumsName), formatSums(entries));
}

export async function readSums(folder) {
  try {
    return parseSums(await readFile(join(folder, sumsName), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export async function checkSums(folder, hash = sha256File) {
  if (!existsSync(join(folder, sumsName))) return [`${sumsName} missing`];
  const entries = await readSums(folder);
  const files = new Set(await listFiles(folder));
  const problems = [];
  for (const entry of entries) {
    if (!files.has(entry.path)) problems.push(`${entry.path}: missing`);
    else if ((await hash(join(folder, entry.path))) !== entry.sha256)
      problems.push(`${entry.path}: SHA-256 mismatch`);
  }
  const listed = new Set(entries.map((entry) => entry.path));
  for (const file of files)
    if (file !== sumsName && !listed.has(file)) problems.push(`${file}: not in ${sumsName}`);
  return problems;
}

export function assertCanWrite(target, replace) {
  if (existsSync(target) && !replace) throw new Error(`${target} exists; pass --replace to rebuild it`);
}

export async function startStaging(folder, name) {
  const staging = join(folder, `.staging-${name}`);
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  return staging;
}

export async function commitPart(staging, target, replace) {
  assertCanWrite(target, replace);
  if (!existsSync(target)) {
    await rename(staging, target);
    return;
  }
  const old = `${target}.old`;
  await rm(old, { recursive: true, force: true });
  await rename(target, old);
  await rename(staging, target);
  await rm(old, { recursive: true, force: true });
}

export async function readManifest(folder) {
  try {
    return JSON.parse(await readFile(join(folder, manifestName), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Runs `work` while no other build host changes delivery.json; both hosts may share the folder. */
async function withManifestLock(folder, work, waitMs) {
  const lock = join(folder, `${manifestName}.lock`);
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      await (await open(lock, "wx")).close();
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (Date.now() >= deadline)
        throw new Error(`${lock} exists; delete it if no other delivery build is running`);
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  try {
    return await work();
  } finally {
    await rm(lock, { force: true });
  }
}

export function recordPart(delivery, key, record, waitMs = 30_000) {
  return withManifestLock(delivery.folder, () => writePart(delivery, key, record), waitMs);
}

async function writePart(delivery, key, record) {
  const manifest = (await readManifest(delivery.folder)) ?? {
    format: 1,
    version: delivery.version,
    desktopVersion: delivery.desktopVersion,
    parts: {},
  };
  if (manifest.version !== delivery.version)
    throw new Error(`${manifestName} is for version ${manifest.version}, not ${delivery.version}`);
  manifest.parts[key] = {
    version: delivery.version,
    commit: delivery.commit,
    dirty: delivery.dirty,
    host: hostPlatform() ?? `${process.platform}-${process.arch}`,
    builtAt: new Date().toISOString(),
    ...record,
  };
  manifest.parts = Object.fromEntries(Object.entries(manifest.parts).sort(([a], [b]) => (a < b ? -1 : 1)));
  const temporary = join(delivery.folder, `${manifestName}.tmp`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`);
  await rename(temporary, join(delivery.folder, manifestName));
  return manifest;
}

export function deliveryWarnings(manifest) {
  const parts = Object.entries(manifest?.parts ?? {});
  const warnings = [];
  for (const [key, part] of parts) {
    if (key === "vera-linux-x64" && !part.aptKey)
      warnings.push(
        `${key}: no apt repository (VERA_APT_KEY was not set), so deb installs only get the download link`,
      );
    if (part.signing === "unsigned") warnings.push(`${key}: the installers are not code-signed`);
    if (key.startsWith("vera-") && !part.pluginCatalogSigned)
      warnings.push(
        `${key}: the plugin catalog inside is not signed, so its plugins lose their tools after an app update that brings newer versions; build it after a signed plugins part of the same commit`,
      );
    if (key.startsWith("vera-") && !part.updateFeed)
      warnings.push(`${key}: the installers have no update feed and never find a newer version`);
  }
  const commits = [...new Set(parts.map(([, part]) => part.commit))];
  if (commits.length > 1)
    warnings.push(
      `the parts were built from different commits: ${parts.map(([key, part]) => `${key} ${part.commit}`).join(", ")}`,
    );
  const dirty = parts.filter(([, part]) => part.dirty).map(([key]) => key);
  if (dirty.length) warnings.push(`built from a tree with uncommitted changes: ${dirty.join(", ")}`);
  return warnings;
}

export async function zipFiles(folder, names, out, prefix = "") {
  const fflate = await importSoftware("fflate");
  const { Zip, ZipPassThrough } = fflate.Zip ? fflate : fflate.default;
  let total = 0;
  for (const name of names) total += (await stat(join(folder, name))).size;
  if (total >= 0xffff0000) throw new Error(`zip too large for a zip without zip64: ${out}`);
  const descriptor = openSync(out, "w");
  try {
    let failure;
    let finished = false;
    const zip = new Zip((error, chunk, final) => {
      if (error) failure = error;
      else writeSync(descriptor, chunk);
      if (final) finished = true;
    });
    for (const name of names) {
      const path = join(folder, name);
      const entry = new ZipPassThrough(prefix ? `${prefix}/${name}` : name);
      entry.mtime = (await stat(path)).mtime;
      zip.add(entry);
      for await (const chunk of createReadStream(path)) entry.push(chunk);
      entry.push(new Uint8Array(0), true);
      if (failure) throw failure;
    }
    zip.end();
    if (failure) throw failure;
    if (!finished) throw new Error(`zip not finished: ${out}`);
  } finally {
    closeSync(descriptor);
  }
}

export async function listTree(folder) {
  const files = [];
  async function walk(path, prefix) {
    for (const item of await readdir(path, { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.isDirectory()) await walk(join(path, item.name), name);
      else if (item.isFile()) files.push(name);
    }
  }
  await walk(folder, "");
  return files.sort();
}

export function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: software, stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`${[command, ...args].join(" ")} failed (${result.status})`);
}

export function runVeraCli(args) {
  run(process.execPath, [join(repository, "02_Tools/build/build-cli.mjs")]);
  run(process.execPath, [join(software, "src/apps/cli/dist/index.js"), ...args]);
}

export function formatBytes(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

/** Refuses a release asset that GitHub would not accept. */
export function assertAssetSize(name, bytes) {
  if (bytes >= assetLimit)
    throw new Error(
      `${name} is ${formatBytes(bytes)}, at or above GitHub's 2 GiB asset limit; leave more plugins out with --skip`,
    );
}

export function printPart(folder, files, next) {
  console.log(`\n${folder}`);
  const width = Math.max(...files.map((file) => file.path.length));
  for (const file of files)
    console.log(`  ${file.path.padEnd(width)}  ${formatBytes(file.bytes).padStart(10)}`);
  console.log(`\nNext: ${next}`);
}
