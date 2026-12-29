import { spawnSync } from "node:child_process";
import { createHash, verify } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { importSoftware, software } from "./software.mjs";

const { parse } = await importSoftware("yaml");
const { build } = await importSoftware("esbuild");
const root = software;
export const bundledPluginsFolder = resolve(root, "..", "07_Delivery", "plugins");

export async function checkBundledPlugins(folder) {
  const index = JSON.parse(await readFile(join(folder, "index.json"), "utf8"));
  for (const entry of index.plugins) {
    const bytes = await readFile(join(folder, entry.url));
    if (bytes.length !== entry.bytes || createHash("sha256").update(bytes).digest("hex") !== entry.sha256)
      throw new Error(`bundled plugin integrity: ${entry.url}`);
  }
  return index;
}

export async function unlistedBundledFiles(folder) {
  const indexes = ["index.json", "index-stable.json", "index-pre-release.json"];
  const listed = new Set([...indexes, ...indexes.map((name) => `${name}.sig`)]);
  for (const name of indexes) {
    let index;
    try {
      index = JSON.parse(await readFile(join(folder, name), "utf8"));
    } catch {
      continue;
    }
    for (const entry of index.plugins ?? []) listed.add(entry.url);
  }
  return (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((item) => !item.isDirectory())
    .map((item) => relative(folder, join(item.parentPath, item.name)).replaceAll(sep, "/"))
    .filter((path) => !listed.has(path))
    .sort();
}

/** Copies a catalog release without the files that a delivery adds to it. */
export async function copyCatalogRelease(source, target) {
  const unlisted = new Set(await unlistedBundledFiles(source));
  await rm(target, { recursive: true, force: true });
  await cp(source, target, {
    recursive: true,
    filter: (path) => !unlisted.has(relative(source, path).replaceAll(sep, "/")),
  });
}

/** Whether an installer with this catalog can prove its plugins after an app update (REQ-SEC-3122193c). */
export async function catalogSigned(folder, publicKey) {
  const index = join(folder, "index-pre-release.json");
  try {
    const signature = Buffer.from((await readFile(`${index}.sig`, "utf8")).trim(), "base64");
    return verify(null, await readFile(index), publicKey, signature);
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function buildCli() {
  await mkdir(join(root, "node_modules/.cache"), { recursive: true });
  const outdir = await mkdtemp(join(root, "node_modules/.cache/vera-prepare-plugins-"));
  await build({
    absWorkingDir: root,
    entryPoints: { index: "src/apps/cli/src/index.ts" },
    outdir,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    packages: "external",
    logLevel: "error",
    alias: {
      "@vera/core": "./src/libraries/core/src/index.ts",
      "@vera/core/replay": "./src/libraries/core/src/llm/replay.ts",
      "@vera/core/grep-worker": "./src/libraries/core/src/tools/grep-worker.ts",
      "@vera/core/pdf-worker": "./src/libraries/core/src/knowledge/pdf-worker.ts",
      "@vera/core/embedding-worker": "./src/libraries/core/src/knowledge/embedding-worker.ts",
      "@vera/shared": "./src/libraries/shared/src/index.ts",
    },
  });
  return outdir;
}

export async function bundleToolModule(folder, outfile) {
  await mkdir(dirname(outfile), { recursive: true });
  const output = await build({
    absWorkingDir: root,
    entryPoints: [join(folder, "src/index.ts")],
    outfile,
    bundle: true,
    banner: {
      js: 'import { createRequire as createRequireForVeraPlugin } from "node:module"; const require = createRequireForVeraPlugin(process.execPath);',
    },
    platform: "node",
    format: "esm",
    target: "node24",
    write: false,
    metafile: true,
    alias: { "@vera/shared": "./src/libraries/shared/src/index.ts" },
    minifyWhitespace: true,
  });
  for (const artifact of Object.values(output.metafile.outputs))
    for (const imported of artifact.imports)
      if (!isBuiltin(imported.path)) throw Error(`External module in ${folder}: ${imported.path}`);
  await writeFile(outfile, output.outputFiles[0].contents);
}

export async function prepareSource(source, staging) {
  const built = join(staging, "source");
  await cp(source, built, {
    recursive: true,
    filter: (path) => !/^[^/]+\/(?:src|dist)(?:\/|$)/.test(relative(source, path).replaceAll(sep, "/")),
  });
  const manifests = (await readdir(source, { withFileTypes: true })).filter(
    (item) => item.isDirectory() && !item.name.startsWith("."),
  );
  for (const { name } of manifests) {
    const folder = join(source, name);
    const manifest = parse(await readFile(join(folder, "plugin.yaml"), "utf8"));
    if (!manifest.tools) continue;
    await bundleToolModule(folder, join(built, name, "dist/tools.mjs"));
  }
  return built;
}

export async function prepareBundledPlugins({
  source = join(root, "plugins"),
  target = bundledPluginsFolder,
} = {}) {
  const cli = await buildCli();
  const staging = `${target}.staging`;
  const release = join(staging, "release");
  try {
    await rm(staging, { recursive: true, force: true });
    const built = await prepareSource(source, staging);
    const result = spawnSync(
      process.execPath,
      [join(cli, "index.js"), "catalog", "build", "--source", built, "--out", release],
      { cwd: root, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`vera catalog build failed:\n${result.stdout}${result.stderr}`);
    await rm(target, { recursive: true, force: true });
    await rename(release, target);
  } finally {
    await rm(staging, { recursive: true, force: true });
    await rm(cli, { recursive: true, force: true });
  }
  return checkBundledPlugins(target);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const index = await prepareBundledPlugins();
  console.log(`Bundled ${index.plugins.length} official plugins: ${bundledPluginsFolder}`);
}
