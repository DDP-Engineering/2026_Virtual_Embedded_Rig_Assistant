import type { Dirent } from "node:fs";
import { lstat, opendir } from "node:fs/promises";
import { z } from "zod";
import type { GuardedPath } from "../workbench/path-guard.js";
import type { ToolDefinition } from "./context.js";
import { toolLimit, toolPathGuard } from "./context.js";
import { entryDisappeared, resolveDiscoveryPath } from "./discovery.js";

/** Upper bound in addition to the response size. */
const LISTED = 5000;

/** What a cut listing tells the model: shallower levels are complete before deeper ones are spent. */
function cutNote(count: number): string {
  return `Cut after ${count} entries: every shallower level is listed before deeper ones, so the deepest level shown may be incomplete. To see more, list a subfolder with path, or use glob with a narrower pattern.`;
}

function treeOrder(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return (a[i] ?? 0) - (b[i] ?? 0);
  return a.length - b.length;
}

export const listTool: ToolDefinition = {
  name: "list",
  class: "read",
  description: "List allowed workbench entries, with directory depth 1 to 3.",
  params: z.strictObject({
    path: z.string().min(1).optional(),
    depth: z.number().int().min(1).max(3).optional(),
  }),
  async execute(ctx, raw, signal) {
    const args = listTool.params.parse(raw) as { path?: string; depth?: number };
    const guard = await toolPathGuard(ctx, true);
    const { target: base, info } = await resolveDiscoveryPath(guard, args.path ?? ".", signal);
    if (!info.isDirectory()) throw Error("List path must be a directory.");
    type Entry = { name: string; type: "file" | "directory"; bytes: number };
    // Each entry's position in the tree (its sibling index at every level), so the breadth-first walk
    // can still be returned in tree order.
    const listed: { entry: Entry; order: number[] }[] = [];
    let remaining =
      toolLimit(ctx, "toolResultChars") -
      JSON.stringify({ entries: [], truncated: true, note: cutNote(LISTED) }).length;
    let truncated = false;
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
    walk: for (let depth = args.depth ?? 1; depth > 0 && level.length; depth--) {
      const next: typeof level = [];
      for (const folder of level) {
        const items = await read(folder.path, folder.top);
        for (const [index, item] of items.entries()) {
          signal.throwIfAborted();
          if (item.isSymbolicLink() || (!item.isFile() && !item.isDirectory())) continue;
          const relative = folder.path === "." ? item.name : `${folder.path}/${item.name}`;
          let target: GuardedPath;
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
          const entry: Entry = { name: target.relative, type, bytes: type === "directory" ? 0 : info.size };
          remaining -= JSON.stringify(entry).length + (listed.length ? 1 : 0);
          if (listed.length >= LISTED || remaining < 0) {
            truncated = true;
            break walk;
          }
          const order = [...folder.order, index];
          listed.push({ entry, order });
          if (type === "directory" && depth > 1) next.push({ path: target.relative, order, top: false });
        }
      }
      level = next;
    }
    signal.throwIfAborted();
    guard.assertAuthorized();
    const entries = listed.sort((a, b) => treeOrder(a.order, b.order)).map(({ entry }) => entry);
    return { entries, ...(truncated ? { truncated: true, note: cutNote(entries.length) } : {}) };
  },
};
