import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { type PluginManifest, pluginDependencies, pluginIdSchema, veraError } from "@vera/shared";
import { z } from "zod";
import { acquireGuard } from "../workbench/guard.js";
import { PluginStore } from "./store.js";

const digest = /^[a-f0-9]{64}$/;
const cleanupRecord = z.strictObject({
  id: pluginIdSchema,
  downloads: z.array(z.string().regex(digest)).max(192),
});

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

async function folders(path: string): Promise<string[]> {
  try {
    if (!(await lstat(path)).isDirectory() || (await realpath(path)) !== path) throw veraError("DENIED");
    const entries = await readdir(path, { withFileTypes: true });
    if (entries.some((entry) => entry.isSymbolicLink())) throw veraError("DENIED");
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

function downloads(manifest: PluginManifest): string[] {
  return [
    ...new Set(
      pluginDependencies(manifest).flatMap((dependency) => dependency.downloads?.map((d) => d.sha256) ?? []),
    ),
  ];
}

/** CLI provisioning and runs register before accessing the runtime shared with the desktop. */
export async function registerPluginRuntime(userData: string): Promise<() => Promise<void>> {
  const root = join(await realpath(userData), "plugins");
  const gate = join(root, "runtime-cleanup");
  let releaseGate = await acquireGuard(gate);
  // Concurrent CLI invocations only hold the gate long enough to register.
  for (let attempt = 0; !releaseGate && attempt < 20; attempt++) {
    await wait(25);
    releaseGate = await acquireGuard(gate);
  }
  if (!releaseGate) throw veraError("BUSY");
  const readers = join(root, "runtime-readers");
  const marker = join(readers, `${process.pid}-${randomUUID()}`);
  try {
    await mkdir(readers, { recursive: true });
    if ((await realpath(readers)) !== readers) throw veraError("DENIED");
    await writeFile(marker, "", { flag: "wx" });
    return () => rm(marker, { force: true });
  } finally {
    await releaseGate();
  }
}

/** Record the package's dependencies before removal so shutdown can clean them after programs stop. */
export async function queuePluginRuntimeCleanup(store: PluginStore, id: string): Promise<void> {
  const approvedId = pluginIdSchema.parse(id);
  const plugin = await store.load(approvedId).catch(() => undefined);
  const queue = join(await realpath(store.root), "runtime-cleanup");
  await mkdir(queue, { recursive: true });
  if ((await realpath(queue)) !== queue) throw veraError("DENIED");
  const record = { id: approvedId, downloads: plugin ? downloads(plugin.manifest) : [] };
  await writeFile(join(queue, `${randomUUID()}.json`), JSON.stringify(record), { flag: "wx" });
}

async function idle(root: string): Promise<boolean> {
  const path = join(root, "runtime-readers");
  const items = await readdir(path).catch((error) => {
    if (isMissing(error)) return [];
    throw error;
  });
  if (items.length && (await realpath(path)) !== path) return false;
  for (const item of items) {
    const pid = Number(/^(\d+)-[a-f0-9-]{36}$/.exec(item)?.[1]);
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") return false;
      await rm(join(path, item), { force: true });
    }
  }
  return true;
}

async function removeUnusedDownloads(root: string, candidates: Set<string>): Promise<void> {
  if (!candidates.size) return;
  const stores = [new PluginStore({ root })];
  const workbenches = join(root, "workbenches");
  for (const workbench of (await folders(workbenches)).filter((name) => digest.test(name))) {
    const snapshots = join(workbenches, workbench, "snapshots");
    for (const snapshot of (await folders(snapshots)).filter((name) => digest.test(name)))
      stores.push(new PluginStore({ root: join(snapshots, snapshot) }));
  }
  for (const store of stores) {
    const packages = await store.list();
    if (packages.length >= 1024 || packages.some((entry) => !entry.manifest)) return;
    for (const entry of packages) {
      if (entry.manifest) for (const hash of downloads(entry.manifest)) candidates.delete(hash);
    }
    if (!candidates.size) return;
  }
  const path = join(root, "runtime", "downloads");
  for (const name of await folders(path))
    if (candidates.has(name)) await rm(join(path, name), { recursive: true });
}

/** Runs only after the desktop drains programs, and only while no CLI is using the runtime. */
export async function collectPluginRuntime(store: PluginStore): Promise<void> {
  const root = await realpath(store.root).catch((error) => {
    if (isMissing(error)) return undefined;
    throw error;
  });
  if (!root) return;
  const queue = join(root, "runtime-cleanup");
  const entries = await readdir(queue, { withFileTypes: true }).catch((error) => {
    if (isMissing(error)) return [];
    throw error;
  });
  if (!entries.length || (await realpath(queue)) !== queue) return;
  const releaseGate = await acquireGuard(queue);
  if (!releaseGate) return;
  try {
    if (!(await idle(root))) return;
    const installed = new Set((await store.ids()).map((id) => id.toLowerCase()));
    if (installed.size >= 1024) return;
    const tools = join(root, "runtime", "tools");
    const environments = new Set(await folders(tools));
    const candidates = new Set<string>();
    const completed: string[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !/^[a-f0-9-]{36}\.json$/.test(entry.name)) continue;
      const path = join(queue, entry.name);
      const info = await lstat(path);
      if (!info.isFile() || info.size > 16_384) continue;
      const record = await readFile(path, "utf8")
        .then((text) => cleanupRecord.parse(JSON.parse(text)))
        .catch(() => undefined);
      if (!record) continue;
      const { id, downloads: hashes } = record;
      if (!installed.has(id) && environments.delete(id)) await rm(join(tools, id), { recursive: true });
      if (!installed.has(id)) for (const hash of hashes) candidates.add(hash);
      completed.push(path);
    }
    await removeUnusedDownloads(root, candidates);
    await Promise.all(completed.map((path) => rm(path, { force: true })));
  } finally {
    await releaseGate();
  }
}
