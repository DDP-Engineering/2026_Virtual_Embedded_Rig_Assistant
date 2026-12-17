import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { changedKitWheel } from "./dependency-kit.js";

const reads = vi.hoisted(() => ({ paths: [] as string[] }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return {
    ...fs,
    createReadStream: ((path: string, ...rest: unknown[]) => {
      reads.paths.push(path);
      return (fs.createReadStream as (...args: unknown[]) => unknown)(path, ...rest);
    }) as typeof fs.createReadStream,
  };
});

const roots: string[] = [];
afterEach(async () => {
  reads.paths.length = 0;
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

it("hashes an unchanged kit wheel once, and again after any write, even one that keeps its size and mtime", async () => {
  const kit = await mkdtemp(join(tmpdir(), "vera-kit-wheels-"));
  roots.push(kit);
  const wheel = join(kit, "wheels", "tool-1.0-py3-none-any.whl");
  await mkdir(join(kit, "wheels"));
  await writeFile(wheel, "wheel");
  const index = (bytes: string) =>
    writeFile(
      join(kit, "kit.json"),
      JSON.stringify({
        format: 1,
        wheels: [{ file: "wheels/tool-1.0-py3-none-any.whl", sha256: sha(bytes), bytes: 5 }],
      }),
    );
  await index("wheel");
  expect(await changedKitWheel(kit)).toBeUndefined();
  expect(await changedKitWheel(kit)).toBeUndefined();
  expect(reads.paths).toEqual([wheel]);
  // A changed kit.json is compared with the remembered hash, without reading the wheel again.
  await index("other");
  expect(await changedKitWheel(kit)).toBe(wheel);
  expect(reads.paths).toHaveLength(1);
  // Same size and modification time, different bytes: the change time still moves, so it is read again.
  await index("wheel");
  const before = await stat(wheel);
  await new Promise((done) => setTimeout(done, 20));
  await writeFile(wheel, "wrong");
  await utimes(wheel, before.atime, before.mtime);
  expect(await changedKitWheel(kit)).toBe(wheel);
  expect(reads.paths).toHaveLength(2);
});
