import { createServer as createNetServer } from "node:net";
import { importSoftware } from "./software.mjs";

const { resolveConfig } = await importSoftware("electron-vite");
const { createServer } = await importSoftware("vite");

const resolved = await resolveConfig({ root: "src/apps/desktop" }, "serve", "development");
if (!resolved.config?.renderer) throw new Error("Missing renderer config");
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}
if (process.env.VERA_TEST === "1" && process.env.VITE_API === "mock") {
  resolved.config.renderer.server = {
    ...resolved.config.renderer.server,
    port: await freePort(),
    strictPort: false,
    hmr: false,
  };
} else if (process.env.VERA_RENDERER_PORT) {
  resolved.config.renderer.server = {
    ...resolved.config.renderer.server,
    port: Number(process.env.VERA_RENDERER_PORT),
    strictPort: true,
  };
}
const server = await createServer(resolved.config.renderer);
await server.listen();
server.printUrls();
console.log("VERA_RENDERER_READY");
function close() {
  server
    .close()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
process.on("SIGTERM", close);
process.on("SIGINT", close);
