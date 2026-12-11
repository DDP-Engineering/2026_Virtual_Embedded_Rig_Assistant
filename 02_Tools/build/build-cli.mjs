import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { importSoftware, software } from "../environment/software.mjs";
import { pluginCatalogKey } from "../release/update-config.mjs";

/** Build the same CLI for the source workspace or the desktop package. */
export async function buildCli({ outdir = "src/apps/cli/dist", packaged = false } = {}) {
  const { build } = await importSoftware("esbuild");
  const { version } = JSON.parse(await readFile(resolve(software, "src/apps/cli/package.json"), "utf8"));
  await build({
    absWorkingDir: software,
    entryPoints: {
      index: "src/apps/cli/src/index.ts",
      "grep-worker": "src/apps/cli/src/grep-worker.ts",
      "pdf-worker": "src/apps/cli/src/pdf-worker.ts",
      "embedding-worker": "src/apps/cli/src/embedding-worker.ts",
    },
    outdir,
    bundle: true,
    splitting: true,
    define: {
      __VERA_PLUGIN_CATALOG_KEY__: JSON.stringify(pluginCatalogKey(process.env.VERA_PLUGIN_CATALOG_KEY)),
      __VERA_BUNDLED_PLUGINS__: packaged
        ? "undefined"
        : JSON.stringify(resolve(software, "../07_Delivery/plugins")),
      __VERA_CLI_VERSION__: JSON.stringify(version),
      __VERA_PACKAGED_CLI__: JSON.stringify(packaged),
    },
    platform: "node",
    format: "esm",
    target: "node24",
    packages: "external",
    alias: {
      "@vera/core": "./src/libraries/core/src/index.ts",
      "@vera/core/replay": "./src/libraries/core/src/llm/replay.ts",
      "@vera/core/grep-worker": "./src/libraries/core/src/tools/grep-worker.ts",
      "@vera/core/pdf-worker": "./src/libraries/core/src/knowledge/pdf-worker.ts",
      "@vera/core/embedding-worker": "./src/libraries/core/src/knowledge/embedding-worker.ts",
      "@vera/shared": "./src/libraries/shared/src/index.ts",
    },
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildCli();
