import type { DocumentGuard } from "@vera/shared";

export function fileLimit(maxFiles: number, approved: number | null): number {
  return approved === null ? maxFiles : Math.max(maxFiles, Math.floor((approved * 6) / 5));
}

export function topFolders(paths: readonly string[]): DocumentGuard["folders"] {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const parts = path.split("/");
    for (let n = 1; n < parts.length; n++) {
      const folder = parts.slice(0, n).join("/");
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
  }
  const parent = (folder: string) => folder.slice(0, Math.max(0, folder.lastIndexOf("/")));
  return [...counts]
    .filter(([folder, files]) => counts.get(parent(folder)) !== files)
    .map(([path, files]) => ({ path, files }))
    .sort((a, b) => b.files - a.files || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, 10);
}

export function documentGuard(
  paths: readonly string[],
  maxFiles: number,
  approved: number | null,
): DocumentGuard | null {
  const limit = fileLimit(maxFiles, approved);
  return paths.length > limit ? { files: paths.length, limit, folders: topFolders(paths) } : null;
}
