import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { importSoftware, software } from "./software.mjs";

const { unzipSync } = await importSoftware("fflate");
const root = software;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function uvPlatform(platform = process.platform, arch = process.arch) {
  return `${platform === "win32" ? "windows" : platform}-${arch}`;
}

export function uvEntry(manifest, platform) {
  const entry = manifest.platforms?.[platform];
  if (!entry) throw new Error(`No pinned uv for ${platform}`);
  const prefix = `https://github.com/astral-sh/uv/releases/download/${manifest.version}/`;
  if (
    !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
    typeof entry.url !== "string" ||
    !entry.url.startsWith(prefix) ||
    !/^[a-zA-Z0-9_.-]+\.(?:zip|tar\.gz)$/.test(entry.url.slice(prefix.length)) ||
    !/^[a-f0-9]{64}$/.test(entry.sha256) ||
    !/^[a-f0-9]{64}$/.test(entry.binarySha256) ||
    !/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)?$/.test(entry.member) ||
    !/^uv(?:\.exe)?$/.test(entry.binary)
  )
    throw new Error(`Invalid pinned uv descriptor for ${platform}`);
  return entry;
}

function tarMember(archive, member) {
  let longName;
  for (let offset = 0; offset + 512 <= archive.length; ) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) =>
      header
        .subarray(start, start + length)
        .toString("utf8")
        .replace(/\0.*$/s, "");
    const size = Number.parseInt(field(124, 12).trim() || "0", 8);
    const type = field(156, 1) || "0";
    const prefix = field(345, 155);
    const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    const data = archive.subarray(offset + 512, offset + 512 + size);
    longName = type === "L" ? data.toString("utf8").replace(/\0.*$/s, "") : undefined;
    if ((type === "0" || type === "7") && name.replace(/^\.\//, "") === member) return Buffer.from(data);
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return undefined;
}

function extractMember(archive, entry) {
  if (entry.url.endsWith(".zip")) {
    const files = unzipSync(archive, { filter: (file) => file.name === entry.member });
    return files[entry.member] ? Buffer.from(files[entry.member]) : undefined;
  }
  return tarMember(gunzipSync(archive), entry.member);
}

export async function checkUvBinary(path, entry) {
  if (sha256(await readFile(path)) !== entry.binarySha256)
    throw new Error(`Packaged uv integrity mismatch: ${entry.binary}`);
}

export async function prepareUv(
  manifest,
  destination,
  { fetchImpl = fetch, platform = uvPlatform(), offline = false } = {},
) {
  const entry = uvEntry(manifest, platform);
  const target = join(destination, platform, entry.binary);
  try {
    await checkUvBinary(target, entry);
    return { version: manifest.version, platform, path: target, sha256: entry.binarySha256 };
  } catch (error) {
    if (error.code !== "ENOENT" && !/integrity/.test(error.message)) throw error;
  }
  await rm(target, { force: true });
  const name = entry.url.split("/").at(-1);
  const cached = join(destination, ".cache", entry.sha256, name);
  let archive = await readFile(cached).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!archive || sha256(archive) !== entry.sha256) {
    if (offline)
      throw new Error(
        archive ? `uv archive integrity mismatch: ${name}` : `Verified uv archive missing: ${name}`,
      );
    const response = await fetchImpl(entry.url, { signal: AbortSignal.timeout(300_000) });
    if (!response.ok) throw new Error(`uv download failed (${response.status}): ${name}`);
    archive = Buffer.from(await response.arrayBuffer());
    if (sha256(archive) !== entry.sha256) throw new Error(`uv archive integrity mismatch: ${name}`);
    await mkdir(dirname(cached), { recursive: true });
    const partial = `${cached}.${randomUUID()}.partial`;
    try {
      await writeFile(partial, archive, { flag: "wx" });
      await rename(partial, cached);
    } finally {
      await rm(partial, { force: true });
    }
  }
  const binary = extractMember(archive, entry);
  if (!binary) throw new Error(`uv archive lacks ${entry.member}: ${name}`);
  if (sha256(binary) !== entry.binarySha256) throw new Error(`uv binary integrity mismatch: ${entry.binary}`);
  await mkdir(dirname(target), { recursive: true });
  const temporary = `${target}.${randomUUID()}.partial`;
  try {
    await writeFile(temporary, binary, { flag: "wx", mode: 0o755 });
    await chmod(temporary, 0o755);
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  return { version: manifest.version, platform, path: target, sha256: entry.binarySha256 };
}

export async function prepareBundledUv(offline = false) {
  const manifest = JSON.parse(await readFile(join(root, "src/uv/uv-manifest.json"), "utf8"));
  return { ...(await prepareUv(manifest, join(root, "src/uv"), { offline })), manifest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const prepared = await prepareBundledUv(process.argv.includes("--offline"));
  console.log(`Pinned uv ${prepared.version} verified: ${prepared.path}`);
}
