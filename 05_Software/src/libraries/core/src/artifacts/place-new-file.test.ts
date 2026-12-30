import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({ hasLinks: true }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return {
    ...real,
    link: async (from: string, to: string) => {
      if (!disk.hasLinks) throw Object.assign(Error("no hard links"), { code: "EISDIR" });
      await real.link(from, to);
    },
  };
});

import { placeNewFile } from "./store.js";

let root: string;
let temporary: string;
let target: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-new-file-"));
  temporary = join(root, "new.tmp");
  target = join(root, "new.md");
  await writeFile(temporary, "new");
});
afterEach(() => rm(root, { recursive: true, force: true }));

it.each([
  ["with hard links", true],
  ["without hard links, like FAT32 and exFAT", false],
])("creates a file on a disk %s and never replaces one", async (_disk, hasLinks) => {
  disk.hasLinks = hasLinks;
  await placeNewFile(temporary, target);
  expect(await readFile(target, "utf8")).toBe("new");
  await writeFile(target, "kept");
  await expect(placeNewFile(temporary, target)).rejects.toMatchObject({ code: "EEXIST" });
  expect(await readFile(target, "utf8")).toBe("kept");
});
