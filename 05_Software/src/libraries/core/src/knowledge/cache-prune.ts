import { lstat, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";

export async function pruneExtractionCache(root: string, keep: ReadonlySet<string>): Promise<void> {
  let directory = root;
  for (const segment of [".vera", "cache", "extract"]) {
    directory = join(directory, segment);
    const info = await lstat(directory).catch(() => undefined);
    if (!info?.isDirectory() || info.isSymbolicLink()) return;
  }
  for (const name of await readdir(directory)) {
    const hash = /^([a-f0-9]{64})\.json$/.exec(name)?.[1];
    if (hash && !keep.has(hash)) await unlink(join(directory, name)).catch(() => {});
  }
}
