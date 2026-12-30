import { randomUUID } from "node:crypto";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type PluginManifest, pluginDependencies, veraError } from "@vera/shared";

/** The hashes of the archives that a package downloads. */
export function pluginDownloads(manifest: PluginManifest): string[] {
  return [
    ...new Set(
      pluginDependencies(manifest).flatMap((dependency) => dependency.downloads?.map((d) => d.sha256) ?? []),
    ),
  ];
}

/** Records what a removed or replaced package used, for the cleanup when VERA quits. */
export async function queueRuntimeCleanup(
  root: string,
  id: string,
  manifest?: PluginManifest,
): Promise<void> {
  const queue = join(await realpath(root), "runtime-cleanup");
  await mkdir(queue, { recursive: true });
  if ((await realpath(queue)) !== queue) throw veraError("DENIED");
  const record = { id, downloads: manifest ? pluginDownloads(manifest) : [] };
  await writeFile(join(queue, `${randomUUID()}.json`), JSON.stringify(record), { flag: "wx" });
}
