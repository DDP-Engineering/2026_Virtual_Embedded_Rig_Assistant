import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { software } from "./software.mjs";

const root = software;
function trustedMicrosoft(file) {
  const env = { ...process.env, VERA_SIGNATURE_FILE: file };
  for (const key of Object.keys(env)) if (key.toLowerCase() === "psmodulepath") delete env[key];
  return (
    spawnSync(
      join(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$s=Get-AuthenticodeSignature -LiteralPath $env:VERA_SIGNATURE_FILE; $n=$s.SignerCertificate.Subject; if ($s.Status -eq 'Valid' -and $n -notmatch [char]34 -and ($n -split ',\\s*') -ccontains 'O=Microsoft Corporation') { exit 0 } else { exit 1 }",
      ],
      { env, stdio: "ignore" },
    ).status === 0
  );
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The cabinets that a setup program or a cabinet's member holds, found by their headers. */
export function cabinets(bytes) {
  const found = [];
  for (let at = bytes.indexOf("MSCF"); at >= 0; at = bytes.indexOf("MSCF", at)) {
    const size = at + 36 <= bytes.length ? bytes.readUInt32LE(at + 8) : 0;
    const header = size >= 36 && bytes.readUInt32LE(at + 4) === 0 && bytes.readUInt16LE(at + 24) === 0x0103;
    if (header && at + size <= bytes.length) {
      found.push(bytes.subarray(at, at + size));
      at += size;
    } else at += 4;
  }
  return found;
}

function expandCabinet(file, folder) {
  const expand = join(process.env.SystemRoot ?? "C:\\Windows", "System32/expand.exe");
  const result = spawnSync(expand, [file, "-F:*", folder], { stdio: "ignore", windowsHide: true });
  if (result.status !== 0) throw new Error(`expand.exe failed (${result.status}) on the Visual C++ package`);
}

/** Downloads Microsoft's pinned setup program and unpacks its x64 DLLs into `folder`, without running it. */
async function unpackInstaller(installer, folder, fetchImpl) {
  const response = await fetchImpl(installer.url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`Visual C++ package download failed (${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== installer.sha256) throw new Error("Visual C++ package integrity mismatch");
  // The setup program holds cabinets whose members are cabinets with the DLLs, named <file>_amd64.
  let level = cabinets(bytes);
  for (let depth = 0; depth < 2; depth++) {
    const members = [];
    for (const cabinet of level) {
      const work = await mkdtemp(join(folder, "cab-"));
      await writeFile(join(work, "source.cab"), cabinet);
      await mkdir(join(work, "files"));
      expandCabinet(join(work, "source.cab"), join(work, "files"));
      for (const name of await readdir(join(work, "files"))) {
        const member = join(work, "files", name);
        if (name.endsWith("_amd64")) await rename(member, join(folder, name.slice(0, -"_amd64".length)));
        else if (depth === 0) members.push(...cabinets(await readFile(member)));
      }
    }
    level = members;
  }
}

const matches = (file, bytes) => bytes?.length === file.bytes && sha256(bytes) === file.sha256;

export async function prepareWindowsRuntime(manifest, target, options = {}) {
  const missing = [];
  for (const file of manifest.files) {
    if (!/^[a-z0-9_]+\.dll$/i.test(file.path)) throw new Error("Unsafe Windows runtime path");
    const cached = await readFile(join(target, file.path)).catch(() => undefined);
    if (!matches(file, cached)) missing.push(file);
  }
  await mkdir(target, { recursive: true });
  if (missing.length) {
    const given = options.sourceDir ?? process.env.VERA_VC_REDIST_DIR;
    const source = given ?? (await mkdtemp(join(tmpdir(), "vera-vc-runtime-")));
    try {
      if (!given) await unpackInstaller(manifest.installer, source, options.fetchImpl ?? fetch);
      await copyRuntime(missing, source, target, options.verifySource ?? trustedMicrosoft);
    } finally {
      if (!given) await rm(source, { recursive: true, force: true });
    }
  }
  await writeFile(
    join(target, "NOTICE.txt"),
    `Microsoft Visual C++ Runtime x64 ${manifest.version}.\nUnmodified runtime files, copyright Microsoft Corporation.\nRedistribution: ${manifest.redistribution}\nLicense terms: ${manifest.license}\n`,
  );
  return { version: manifest.version, files: manifest.files };
}

async function copyRuntime(files, source, target, verifySource) {
  const checked = [];
  for (const file of files) {
    const path = join(source, file.path);
    const bytes = await readFile(path).catch(() => {
      throw new Error(`Missing pinned Windows runtime source: ${path}`);
    });
    if (!matches(file, bytes)) throw new Error(`Windows runtime integrity: ${file.path}`);
    if (!(await verifySource(path))) throw new Error(`Windows runtime Microsoft signature: ${file.path}`);
    checked.push({ file, bytes });
  }
  for (const { file, bytes } of checked) {
    const partial = join(target, `${file.path}.partial`);
    await writeFile(partial, bytes);
    await rename(partial, join(target, file.path));
  }
}

export async function prepareBundledWindowsRuntime(target = join(root, "src/windows_runtime")) {
  const manifest = JSON.parse(
    await readFile(join(root, "src/windows_runtime/windows-runtime-manifest.json"), "utf8"),
  );
  return prepareWindowsRuntime(manifest, target);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.platform !== "win32")
    throw new Error("Windows runtime preparation requires a native Windows host");
  console.log(JSON.stringify(await prepareBundledWindowsRuntime(), null, 2));
}
