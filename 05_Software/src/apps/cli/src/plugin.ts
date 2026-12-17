import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { PluginStore, registerPluginRuntime, SettingsService } from "@vera/core";
import { type PluginProgramStatus, requiredPrograms } from "@vera/shared";
import type { PluginOptions, ScopedPluginOptions } from "./args.js";
import { type ConsoleLogger, createNodeFiles, createPaths, nodeClock } from "./host-ports.js";
import { createCliProvisioner } from "./provisioning.js";

/**
 * `vera plugin install`: installs the plugin into `<data>/plugins`, then its programs, and prints one
 * JSON status per program. Exit 0 when every required program is ready, 1 otherwise.
 */
export async function runPluginInstall(
  options: PluginOptions,
  logger: ConsoleLogger,
  signal: AbortSignal,
): Promise<number> {
  const location = await createPaths(options.data);
  let releaseRuntime: (() => Promise<void>) | undefined;
  let provisioner: ReturnType<typeof createCliProvisioner> | undefined;
  const settings = new SettingsService({
    files: createNodeFiles(nodeClock),
    paths: location.paths,
    uuid: randomUUID,
    changed: () => {},
  });
  try {
    releaseRuntime = await registerPluginRuntime(location.paths.userData);
    await settings.load();
    const store = new PluginStore({ root: join(location.paths.userData, "plugins") });
    const installed = await store.install(options.path);
    signal.throwIfAborted();
    provisioner = createCliProvisioner(store, location.paths.userData, () => settings.get().settings.plugins);
    const statuses = await provisioner.install(installed.id, signal);
    for (const status of statuses) process.stdout.write(`${logger.scrub(JSON.stringify(status))}\n`);
    return pluginProgramsReady(statuses) ? 0 : 1;
  } finally {
    try {
      await provisioner?.drain();
      await settings.close();
    } finally {
      try {
        await releaseRuntime?.();
      } finally {
        await location.close();
      }
    }
  }
}

/**
 * Every program the plugin needs is ready. An optional program that is not installed does not count, as on the
 * desktop (requiredPrograms); it made the command exit 1 (E6).
 */
export function pluginProgramsReady(statuses: readonly PluginProgramStatus[]): boolean {
  return requiredPrograms(statuses).every((status) => status.state === "ready");
}

/** User commands: portable source discovery/review and explicit hash acceptance; never auto provision. */
export async function runScopedPlugin(
  options: ScopedPluginOptions,
  logger: ConsoleLogger,
  signal: AbortSignal,
): Promise<number> {
  const location = await createPaths(options.data);
  let releaseRuntime: (() => Promise<void>) | undefined;
  try {
    releaseRuntime = await registerPluginRuntime(location.paths.userData);
    signal.throwIfAborted();
    const store = new PluginStore({
      root: join(location.paths.userData, "plugins"),
      workbench: options.workbench,
    });
    if (options.kind === "plugin-provision") {
      const settings = new SettingsService({
        files: createNodeFiles(nodeClock),
        paths: location.paths,
        uuid: randomUUID,
        changed: () => {},
      });
      let host: ReturnType<typeof createCliProvisioner> | undefined;
      try {
        await settings.load();
        host = createCliProvisioner(store, location.paths.userData, () => settings.get().settings.plugins);
        const statuses = await host.install(options.id ?? "", signal);
        process.stdout.write(`${logger.scrub(JSON.stringify(statuses))}\n`);
        return pluginProgramsReady(statuses) ? 0 : 1;
      } finally {
        await host?.drain();
        await settings.close();
      }
    }
    const result =
      options.kind === "plugin-list"
        ? await store.list()
        : options.kind === "plugin-review"
          ? await store.reviewScoped(options.id ?? "")
          : await store.trustScoped(options.id ?? "", options.sha256 ?? "");
    process.stdout.write(`${logger.scrub(JSON.stringify(result))}\n`);
    return 0;
  } finally {
    try {
      await releaseRuntime?.();
    } finally {
      await location.close();
    }
  }
}
