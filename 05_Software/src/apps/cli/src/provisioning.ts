import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type PluginStore, Provisioner, pluginPlatform } from "@vera/core";
import type { PluginSettings } from "@vera/shared";
import { nodeClock } from "./host-ports.js";
import { createCliProcessHost } from "./process-host.js";
import { packagedResources } from "./resources.js";

/**
 * The pinned uv in the installed resources directory or the exact source workspace location.
 */
export function cliUv(from = dirname(fileURLToPath(import.meta.url))): string | undefined {
  const platform = pluginPlatform(process.platform, process.arch);
  if (!platform) return undefined;
  const name = process.platform === "win32" ? "uv.exe" : "uv";
  const candidate = packagedResources
    ? join(packagedResources, "uv", name)
    : resolve(from, "..", "..", "..", "uv", platform, name);
  return existsSync(candidate) ? candidate : undefined;
}

/** The CLI's provisioner over `<userData>/plugins`; programs install only through `vera plugin install`. */
export function createCliProvisioner(
  store: PluginStore,
  userData: string,
  settings: () => PluginSettings | undefined,
): Provisioner {
  const uv = cliUv();
  return new Provisioner({
    store,
    root: join(userData, "plugins", "runtime"),
    ...(uv ? { uv: { executable: uv } } : {}),
    host: createCliProcessHost(),
    clock: nodeClock,
    platform: pluginPlatform(process.platform, process.arch),
    fetch: (url, { signal, headers }) =>
      fetch(url, { ...(signal && { signal }), ...(headers && { headers }) }),
    settings,
  });
}
