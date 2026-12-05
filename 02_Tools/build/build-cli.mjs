import { resolve } from "node:path";
import { importSoftware, software } from "../environment/software.mjs";
import { pluginCatalogKey } from "../release/update-config.mjs";

const { build } = await importSoftware("esbuild");
const root = software;
await build({
  absWorkingDir: root,
  entryPoints: {
    index: "src/apps/cli/src/index.ts",
    "grep-worker": "src/apps/cli/src/grep-worker.ts",
    "pdf-worker": "src/apps/cli/src/pdf-worker.ts",
    "embedding-worker": "src/apps/cli/src/embedding-worker.ts",
  },
  outdir: "src/apps/cli/dist",
  bundle: true,
  define: {
    __VERA_PLUGIN_CATALOG_KEY__: JSON.stringify(pluginCatalogKey(process.env.VERA_PLUGIN_CATALOG_KEY)),
    __VERA_BUNDLED_PLUGINS__: JSON.stringify(resolve(root, "../07_Delivery/plugins")),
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
