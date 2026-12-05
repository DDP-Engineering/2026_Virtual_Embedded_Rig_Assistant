import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { importSoftware, software } from "./software.mjs";

const { parse } = await importSoftware("yaml");
const { build } = await importSoftware("esbuild");
const root = software;
/** Where the official plugins' catalog release is built: the repository's delivery folder (git-ignored). */
export const bundledPluginsFolder = resolve(root, "..", "07_Delivery", "plugins");

/** Each zip of a bundled catalog release has the size and SHA-256 its index lists; returns the index. */
export async function checkBundledPlugins(folder) {
  const index = JSON.parse(await readFile(join(folder, "index.json"), "utf8"));
  for (const entry of index.plugins) {
    const bytes = await readFile(join(folder, entry.url));
    if (bytes.length !== entry.bytes || createHash("sha256").update(bytes).digest("hex") !== entry.sha256)
      throw new Error(`bundled plugin integrity: ${entry.url}`);
  }
  return index;
}

/**
 * The files below a bundled catalog release that none of its indexes lists, as sorted `/` paths. The folder
 * is copied into the installer as a whole, so such a file would ship without any check.
 */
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

/**
 * A private build of the CLI in node_modules/.cache (external packages resolve from the workspace), so the
 * shared `src/apps/cli/dist` that `npm run vera` and other suites run is never rewritten underneath them.
 */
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

/** Compiles a self-contained tool module for a portable plugin package. */
export async function bundleToolModule(folder, outfile) {
  await mkdir(dirname(outfile), { recursive: true });
  const output = await build({
    absWorkingDir: root,
    entryPoints: [join(folder, "src/index.ts")],
    outfile,
    bundle: true,
    // Importing authenticated bytes uses a data URL. Node builtins are the only external modules.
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

/** Copies catalog sources and bundles their tool modules before the catalog command reads them. */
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

/**
 * Builds the official plugins (`plugins/`, a catalog source) into a catalog release with
 * `vera catalog build`: `07_Delivery/plugins/` by default, which development runs read and packaging
 * ships as `<resources>/plugins/`. The folder is replaced as a whole.
 */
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
