import type { Dirent } from "node:fs";
import { lstat, opendir } from "node:fs/promises";
import { z } from "zod";
import { ApplicationDataAccessError, type GuardedPath, IgnoredPathError } from "../workbench/path-guard.js";
import type { ToolDefinition } from "./context.js";
import { toolLimit, toolPathGuard } from "./context.js";
import { entryDisappeared, resolveDiscoveryPath } from "./discovery.js";

/** Entries the folders of one level share, in addition to the response size. */
const LISTED = 5000;
/** Room in the note for the names of the folders that were not listed in full. */
const CUT_NAMES = 400;

/** What a cut listing tells the model: where it was cut, and that shallower levels are complete first. */
function cutNote(count: number, names: string, more: number): string {
  const where = names ? `${names}${more ? ` and ${more} more` : ""}` : `${more} folders`;
  return `Cut after ${count} entries. Not listed in full: ${where}. Every shallower level is listed before deeper ones, and the folders of one level share the room. To see more, list a subfolder with path, or use glob with a narrower pattern.`;
}

/** The cut folders' names that fit the note's reserved room, and how many are left unnamed. */
function cutFolders(cut: readonly string[]): [string, number] {
  let names = "";
  let shown = 0;
  for (const name of cut) {
    const next = names ? `${names}, ${name}` : name;
    if (JSON.stringify(next).length - 2 > CUT_NAMES) break;
    names = next;
    shown++;
  }
  return [names, cut.length - shown];
}

function treeOrder(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return (a[i] ?? 0) - (b[i] ?? 0);
  return a.length - b.length;
}

export const listTool: ToolDefinition = {
  name: "list",
  class: "read",
  description:
    "List allowed workbench entries breadth-first, depth 1 (default) to 3. Each entry has name, type and bytes (file size; 0 for a directory); type link is a symbolic link or junction, named but not followed, without bytes. When the result does not fit, truncated is true and note names the folders not listed in full: list one of them with path to see the rest.",
  params: z.strictObject({
    path: z.string().min(1).optional().describe("Folder to list; default is the workbench."),
    depth: z.number().int().min(1).max(3).optional().describe("Levels of subfolders to list; default 1."),
  }),
  async execute(ctx, raw, signal) {
    const args = listTool.params.parse(raw) as { path?: string; depth?: number };
    const guard = await toolPathGuard(ctx, true);
    const { target: base, info } = await resolveDiscoveryPath(guard, args.path ?? ".", signal);
    if (!info.isDirectory()) throw Error("List path must be a directory.");
    type Entry = { name: string; type: "file" | "directory"; bytes: number } | { name: string; type: "link" };
    // Each entry's position in the tree (its sibling index at every level), so the breadth-first walk
    // can still be returned in tree order.
    const listed: { entry: Entry; order: number[] }[] = [];
    let remaining =
      toolLimit(ctx, "toolResultChars") -
      JSON.stringify({ entries: [], truncated: true, note: cutNote(LISTED, "x".repeat(CUT_NAMES), LISTED) })
        .length;
    let truncated = false;
    // Folders not listed in full, named in the note (M12).
    const cut: string[] = [];
    const read = async (path: string, top: boolean) => {
      signal.throwIfAborted();
      const items: Dirent[] = [];
      try {
        const folder = top ? base : await guard.resolve(path);
        const directory = await opendir(folder.absolute, { bufferSize: 256 });
        for await (const item of directory) {
          signal.throwIfAborted();
          items.push(item);
        }
      } catch (error) {
        if (!top && entryDisappeared(error)) return [];
        throw error;
      }
      signal.throwIfAborted();
      return items.sort((a, b) => a.name.localeCompare(b.name));
    };
    // Breadth-first: every entry of a level is listed before any entry of the next level, so one large
    // folder cannot hide its siblings (H4).
    let level: { path: string; order: number[]; top: boolean }[] = [
      { path: base.relative, order: [], top: true },
    ];
    for (let depth = args.depth ?? 1; depth > 0 && level.length; depth--) {
      const next: typeof level = [];
      for (const [position, folder] of level.entries()) {
        // The folders of one level share what is left, so one large folder cannot leave its siblings
        // looking empty (M12). Room a folder does not use passes to the folders after it.
        const left = level.length - position;
        const room = remaining / left;
        const count = (LISTED - listed.length) / left;
        if (remaining <= 0) {
          truncated = true;
          cut.push(folder.path);
          continue;
        }
        let used = 0;
        let placed = 0;
        const items = await read(folder.path, folder.top);
        for (const [index, item] of items.entries()) {
          signal.throwIfAborted();
          const link = item.isSymbolicLink();
          if (!link && !item.isFile() && !item.isDirectory()) continue;
          const relative = folder.path === "." ? item.name : `${folder.path}/${item.name}`;
          let entry: Entry;
          let target: GuardedPath | undefined;
          if (link) {
            // Not followed, but named, so a junction does not silently vanish from its folder (M12). A link
            // whose own name or target the workbench ignores or the host excludes stays out.
            try {
              await guard.resolve(relative);
            } catch (error) {
              if (error instanceof IgnoredPathError || error instanceof ApplicationDataAccessError) continue;
            }
            entry = { name: relative, type: "link" };
          } else {
            try {
              target = await guard.resolve(relative);
            } catch {
              continue;
            }
            const info = await lstat(target.absolute).catch((error) => {
              if (entryDisappeared(error)) return undefined;
              throw error;
            });
            if (!info || (!info.isFile() && !info.isDirectory())) continue;
            const type = info.isDirectory() ? "directory" : "file";
            entry = { name: target.relative, type, bytes: type === "directory" ? 0 : info.size };
          }
          const size = JSON.stringify(entry).length + (listed.length ? 1 : 0);
          // A folder's first entry needs only the total room, so many folders each still show one.
          if (size > remaining || (placed > 0 && (used + size > room || placed + 1 > count))) {
            truncated = true;
            cut.push(folder.path);
            break;
          }
          remaining -= size;
          used += size;
          placed++;
          const order = [...folder.order, index];
          listed.push({ entry, order });
          if (target && entry.type === "directory" && depth > 1)
            next.push({ path: target.relative, order, top: false });
        }
      }
      level = next;
    }
    signal.throwIfAborted();
    guard.assertAuthorized();
    const entries = listed.sort((a, b) => treeOrder(a.order, b.order)).map(({ entry }) => entry);
    return {
      entries,
      ...(truncated ? { truncated: true, note: cutNote(entries.length, ...cutFolders(cut)) } : {}),
    };
  },
};
