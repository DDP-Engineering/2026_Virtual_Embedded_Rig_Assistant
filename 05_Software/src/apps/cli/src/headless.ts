#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseCommand, USAGE, UsageError } from "./args.js";
import { runCatalog } from "./catalog.js";
import { runDocuments } from "./documents.js";
import { ConsoleLogger } from "./host-ports.js";
import { runPluginInstall, runScopedPlugin } from "./plugin.js";
import { environmentKey } from "./provider-key.js";
import { reportError, runTurn } from "./run.js";

const logger = new ConsoleLogger((line) => {
  process.stderr.write(line);
});
const controller = new AbortController();
// The first signal aborts the run; a second one exits at once, so a hung cleanup can be interrupted.
// A closed terminal (SIGHUP) or a reader that went away (EPIPE) aborts too, so cleanup still stops
// programs and releases leases instead of the process dying first (C13).
const stop = (signal?: NodeJS.Signals) => {
  if (signal !== "SIGHUP" && controller.signal.aborted) process.exit(signal === "SIGTERM" ? 143 : 130);
  controller.abort();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("SIGHUP", stop);
process.stdout.on("error", () => controller.abort());
/** The folder a command works in, for a plain-words error after the JSON event. */
let workbench: unknown;
try {
  const argv = process.argv.slice(2);
  const loaded = new Map<string, { key?: string; error?: unknown }>();
  // Read all explicit key-files before the strict parser runs.
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    const path = arg === "--key-file" ? argv[++i] : arg.startsWith("--key-file=") ? arg.slice(11) : undefined;
    if (!path) continue;
    try {
      const key = (await readFile(resolve(path), "utf8")).trim();
      loaded.set(resolve(path), { key });
    } catch (error) {
      loaded.set(resolve(path), { error });
    }
  }
  const options = parseCommand(argv);
  workbench = options && "workbench" in options ? options.workbench : undefined;
  if (!options) process.stdout.write(`${USAGE}\n`);
  else if (options.kind === "index" || options.kind === "search")
    process.exitCode = await runDocuments(options, controller.signal);
  else if (
    options.kind === "catalog-check" ||
    options.kind === "catalog-build" ||
    options.kind === "catalog-keygen" ||
    options.kind === "catalog-sign" ||
    options.kind === "catalog-kit"
  )
    process.exitCode = await runCatalog(options);
  else if (options.kind === "plugin-install")
    process.exitCode = await runPluginInstall(options, controller.signal);
  else if (
    options.kind === "plugin-list" ||
    options.kind === "plugin-review" ||
    options.kind === "plugin-trust" ||
    options.kind === "plugin-provision"
  )
    process.exitCode = await runScopedPlugin(options, controller.signal);
  else {
    const credential = options.keyFile ? loaded.get(options.keyFile) : undefined;
    if (credential?.error)
      throw new UsageError("Cannot read --key-file. Check the path and read permissions.");
    const ambient = options.keyFile
      ? undefined
      : environmentKey(options.provider, process.env, options.keyEnv);
    if (ambient?.note) process.stderr.write(`vera: ${ambient.note}\n`);
    const key = options.keyFile ? credential?.key : ambient?.key;
    process.exitCode = await runTurn(options, logger, controller.signal, key);
  }
} catch (error) {
  if (error instanceof UsageError) {
    process.stderr.write(`vera: ${error.message}\n\n${USAGE}\n`);
    process.exitCode = 2;
  } else {
    reportError(error, logger);
    // The JSON event alone said only "errors.NOT_FOUND" for a folder that is not a workbench (U22).
    if (typeof workbench === "string" && (error as { code?: unknown } | null)?.code === "NOT_FOUND")
      process.stderr.write(
        `vera: ${workbench} is not a VERA workbench, or it was not found. Create it with New Workbench in the desktop app, or pass the folder of an existing one.\n`,
      );
    process.exitCode = 1;
  }
} finally {
  process.removeListener("SIGINT", stop);
  process.removeListener("SIGTERM", stop);
  await logger.flush();
}
