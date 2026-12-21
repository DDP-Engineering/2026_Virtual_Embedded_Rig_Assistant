import { mkdir, mkdtemp, opendir, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { glob } from "tinyglobby";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "../index.js";
import { PathGuard } from "../workbench/path-guard.js";
import { discoverFiles } from "./discovery.js";

vi.mock("tinyglobby", { spy: true });
vi.mock("node:fs/promises", { spy: true });

let root: string;
let outside: string;
const signal = () => new AbortController().signal;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-discovery-"));
  outside = await mkdtemp(join(tmpdir(), "vera-outside-"));
  for (const folder of ["docs/nested/deep", ".vera", ".git", "node_modules", "hidden"]) {
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, folder, "test.txt"), "data");
  }
  await writeFile(join(root, "docs/old.md"), "old");
  await writeFile(join(root, "docs/new.md"), "new");
  await utimes(join(root, "docs/old.md"), 100, 100);
  await utimes(join(root, "docs/new.md"), 200, 200);
  await writeFile(join(root, ".vera/.veraignore"), "hidden/\n*.txt\n!docs/nested/deep/test.txt\n");
  await symlink(outside, join(root, "escape"), process.platform === "win32" ? "junction" : "dir");
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});
it("rejects missing search paths and a file passed to list", async () => {
  const ctx = api.createToolContext(root);
  await expect(api.listTool.execute(ctx, { path: "missing" }, signal())).rejects.toThrow(
    /search path does not exist/i,
  );
  await expect(api.listTool.execute(ctx, { path: "docs/old.md" }, signal())).rejects.toThrow(
    /list path must be a directory/i,
  );
  for (const path of ["missing", "docs/old.md/nested"])
    await expect(api.globTool.execute(ctx, { path, pattern: "*.md" }, signal())).rejects.toThrow(
      /search path does not exist/i,
    );
  expect(await api.globTool.execute(ctx, { path: "docs", pattern: "*.csv" }, signal())).toEqual({
    paths: [],
    truncated: false,
  });
});

it("applies the glob to an explicitly selected file", async () => {
  const ctx = api.createToolContext(root);
  const call = (pattern: string) => api.globTool.execute(ctx, { path: "docs/old.md", pattern }, signal());
  expect(await call("*.csv")).toMatchObject({ paths: [] });
  expect(await call("*.md")).toMatchObject({ paths: ["docs/old.md"] });
  expect(await call("docs/*.md")).toMatchObject({ paths: ["docs/old.md"] });
  expect(await call("elsewhere/*.md")).toMatchObject({ paths: [] });
  await expect(call("../*.md")).rejects.toThrow(/glob must stay/i);
});

it.runIf(process.platform === "win32")("matches glob patterns without letter case on Windows", async () => {
  await writeFile(join(root, "AGENTS.md"), "rules");
  const ctx = api.createToolContext(root);
  const call = (pattern: string, path?: string) =>
    api.globTool.execute(ctx, { pattern, ...(path ? { path } : {}) }, signal());
  expect((await call("agents.md")).paths).toEqual(["AGENTS.md"]);
  expect((await call("**/*.MD")).paths).toEqual(
    expect.arrayContaining(["AGENTS.md", "docs/new.md", "docs/old.md"]),
  );
  expect((await call("DOCS/*.Md")).paths).toEqual(["docs/new.md", "docs/old.md"]);
  expect((await call("*.MD", "docs/old.md")).paths).toEqual(["docs/old.md"]);
  expect(JSON.stringify(await call("**/*.TXT"))).not.toMatch(/node_modules|\.vera\/|\.git\//);
});

it.each([api.listTool, api.globTool])(
  "keeps other entries when a file disappears during $name",
  async (tool) => {
    const relative = "docs/old.md";
    const resolve = PathGuard.prototype.resolve;
    vi.spyOn(PathGuard.prototype, "resolve").mockImplementation(async function (this: PathGuard, path) {
      const target = await resolve.call(this, path);
      if (path === relative) await unlink(target.absolute);
      return target;
    });
    const ctx = api.createToolContext(root);
    const result = await tool.execute(
      ctx,
      tool.name === "list" ? { path: "docs" } : { path: "docs", pattern: "*.md" },
      signal(),
    );
    if (tool.name === "list") {
      expect(result.entries).toContainEqual({ name: "docs/new.md", type: "file", bytes: 3 });
      expect(result.entries).not.toContainEqual(expect.objectContaining({ name: relative }));
    } else expect(result.paths).toEqual(["docs/new.md"]);
  },
);

it("forwards Stop to the glob crawler and rejects an empty partial result", async () => {
  const stop = new AbortController();
  const crawl = vi
    .mocked(glob)
    .mockClear()
    .mockImplementationOnce(async (...args: unknown[]) => {
      expect(args[1]).toMatchObject({ signal: stop.signal });
      stop.abort();
      return [];
    });
  await expect(
    api.globTool.execute(api.createToolContext(root), { pattern: "*.csv" }, stop.signal),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(crawl).toHaveBeenCalledOnce();
});

it("closes the list directory iterator when Stop is requested during enumeration", async () => {
  const stop = new AbortController();
  const directory = await opendir(join(root, "docs"));
  vi.mocked(opendir).mockImplementationOnce(async () => {
    stop.abort();
    return directory;
  });
  const work = api.listTool.execute(api.createToolContext(root), { path: "docs" }, stop.signal);
  await expect(work).rejects.toMatchObject({ name: "AbortError" });
  await expect(directory.read()).rejects.toMatchObject({ code: "ERR_DIR_CLOSED" });
});
it("lists default depth and depths1 to3 with ignores and confined ordinary entries", async () => {
  expect(api.listTool).toBeDefined();
  const ctx = api.createToolContext(root);
  const top = await api.listTool.execute(ctx, {}, signal());
  expect(top.entries).toEqual([
    { name: "docs", type: "directory", bytes: 0 },
    { name: "escape", type: "link" },
  ]);
  const deep = await api.listTool.execute(ctx, { path: "docs", depth: 3 }, signal());
  expect(deep.entries).toContainEqual({ name: "docs/nested/deep/test.txt", type: "file", bytes: 4 });
  expect((await api.listTool.execute(ctx, { path: "docs", depth: 1 }, signal())).entries).not.toContainEqual(
    expect.objectContaining({ name: "docs/nested/deep/test.txt" }),
  );
});
it("lists every shallower entry before a large folder's children and says how to see more", async () => {
  await mkdir(join(root, "area/aaa"), { recursive: true });
  await mkdir(join(root, "area/zzz"), { recursive: true });
  await writeFile(join(root, "area/zzz.md"), "z");
  await Promise.all(
    Array.from({ length: 80 }, (_, index) => writeFile(join(root, "area/aaa", `${index}.md`), "")),
  );
  const ctx = {
    ...api.createToolContext(root),
    advanced: ((key: string) => (key === "toolResultChars" ? 2000 : 0)) as never,
  };
  const listed = await api.listTool.execute(ctx, { path: "area", depth: 2 }, signal());
  const names = (listed.entries as { name: string }[]).map((entry) => entry.name);
  expect(names).toEqual(expect.arrayContaining(["area/aaa", "area/zzz", "area/zzz.md"]));
  expect(names.indexOf("area/aaa/0.md")).toBe(names.indexOf("area/aaa") + 1);
  expect(names.indexOf("area/zzz")).toBeGreaterThan(names.indexOf("area/aaa/0.md"));
  expect(names.length).toBeLessThan(83);
  expect(listed).toMatchObject({ truncated: true, note: expect.stringMatching(/list a subfolder/) });
  expect(JSON.stringify(listed).length).toBeLessThanOrEqual(2000);
});
it("shares the room among the folders of one level and names the folders it cut", async () => {
  for (const folder of ["area/big", "area/small", "area/zlinks"])
    await mkdir(join(root, folder), { recursive: true });
  await Promise.all(
    Array.from({ length: 200 }, (_, index) => writeFile(join(root, "area/big", `${index}.md`), "")),
  );
  for (const name of ["a.md", "b.md", "c.md"]) await writeFile(join(root, "area/small", name), "");
  await symlink(outside, join(root, "area/zlinks/out"), process.platform === "win32" ? "junction" : "dir");
  await symlink(
    join(root, "hidden"),
    join(root, "area/zlinks/hidden-link"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const ctx = {
    ...api.createToolContext(root),
    advanced: ((key: string) => (key === "toolResultChars" ? 4000 : 0)) as never,
  };
  const listed = await api.listTool.execute(ctx, { path: "area", depth: 2 }, signal());
  const entries = listed.entries as { name: string; type: string }[];
  const names = entries.map((entry) => entry.name);
  expect(names).toEqual(expect.arrayContaining(["area/small/a.md", "area/small/b.md", "area/small/c.md"]));
  expect(entries).toContainEqual({ name: "area/zlinks/out", type: "link" });
  expect(names).not.toContain("area/zlinks/hidden-link");
  expect(names.filter((name) => name.startsWith("area/big/")).length).toBeGreaterThan(10);
  expect(listed).toMatchObject({
    truncated: true,
    note: expect.stringMatching(/^Cut after \d+ entries\. Not listed in full: area\/big\. /),
  });
  expect(JSON.stringify(listed).length).toBeLessThanOrEqual(4000);
});
it("globs newest first with relative base and caps at500", async () => {
  expect(api.globTool).toBeDefined();
  const ctx = api.createToolContext(root);
  expect(await api.globTool.execute(ctx, { pattern: "*.md", path: "docs" }, signal())).toMatchObject({
    paths: ["docs/new.md", "docs/old.md"],
    truncated: false,
  });
  const all = await api.globTool.execute(ctx, { pattern: "**/*" }, signal());
  expect(all.truncated).toBe(false);
  expect(JSON.stringify(all)).not.toMatch(/node_modules|\.vera\/|\.git\/|hidden\/|escape\//);
  await expect(api.globTool.execute(ctx, { pattern: "../**/*" }, signal())).rejects.toThrow();

  const manyDirectory = join(root, "many");
  await mkdir(manyDirectory);
  for (let start = 0; start < 501; start += 16) {
    await Promise.all(
      Array.from({ length: Math.min(16, 501 - start) }, (_, index) =>
        writeFile(join(manyDirectory, `${start + index}.md`), "data"),
      ),
    );
  }
  const many = await api.globTool.execute(ctx, { pattern: "many/*.md" }, signal());
  expect(many.paths).toHaveLength(500);
  expect(many.truncated).toBe(true);
  expect(many).toMatchObject({ found: 501, note: expect.stringMatching(/^501 files match; the 500 newest/) });
});
it("leaves runtime, VCS and dependency folders out of a Bypass search unless they are asked for", async () => {
  const ctx = { ...api.createToolContext(root), permissionMode: () => "bypass" as const };
  const paths = async (args: { pattern: string; path?: string }) =>
    ((await api.globTool.execute(ctx, args, signal())).paths as string[]).map((path) =>
      path.replaceAll("\\", "/"),
    );
  const everything = await paths({ pattern: "**/*" });
  expect(everything.some((path) => path.endsWith("docs/new.md"))).toBe(true);
  expect(everything.join("\n")).not.toMatch(/(^|\/)(node_modules|\.git|\.vera)\//m);
  expect(await paths({ pattern: "node_modules/**" })).toEqual([
    expect.stringMatching(/node_modules\/test\.txt$/),
  ]);
  expect(await paths({ pattern: "*.txt", path: ".git" })).toEqual([
    expect.stringMatching(/\.git\/test\.txt$/),
  ]);
});
it("globs up to the session's Glob results, newest first", async () => {
  const limits: Record<string, number> = { globResults: 100 };
  const ctx = { ...api.createToolContext(root), advanced: ((key: string) => limits[key]) as never };
  await mkdir(join(root, "set"));
  for (let i = 0; i < 150; i++) await writeFile(join(root, "set", `${i}.md`), "data");
  const capped = await api.globTool.execute(ctx, { pattern: "set/*.md" }, signal());
  expect(capped.paths).toHaveLength(100);
  expect(capped.truncated).toBe(true);
  const under = await api.globTool.execute(ctx, { pattern: "set/1*.md" }, signal());
  expect((under.paths as string[]).length).toBeLessThan(100);
  expect(under.truncated).toBe(false);
});
it("bounds list metadata work by the response budget and keeps the glob discovery ceiling", async () => {
  const guard = await PathGuard.create(root);
  expect(await discoverFiles(guard, "docs", "**/*.md", signal(), 1)).toHaveLength(1);
  expect(await discoverFiles(guard, "docs", "**/*.md", signal())).toHaveLength(2);
  await mkdir(join(root, "big"));
  const names = Array.from({ length: 5001 }, (_, index) => `${index}.md`);
  for (let start = 0; start < names.length; start += 250)
    await Promise.all(names.slice(start, start + 250).map((name) => writeFile(join(root, "big", name), "")));
  const ctx = api.createToolContext(root);
  const resolved = vi.spyOn(PathGuard.prototype, "resolve");
  const listed = await api.listTool.execute(ctx, { path: "big" }, signal());
  const entries = listed.entries as { name: string }[];
  expect(entries.length).toBeLessThan(5000);
  expect(JSON.stringify(listed).length).toBeLessThanOrEqual(32000);
  expect(resolved).toHaveBeenCalledTimes(entries.length + 2);
  expect(entries[0]?.name).toBe("big/0.md");
  resolved.mockRestore();
  expect(listed.truncated).toBe(true);
  expect((await api.listTool.execute(ctx, { path: "docs" }, signal())).truncated).toBeUndefined();
  expect(await api.globTool.execute(ctx, { pattern: "big/*.md" }, signal())).toMatchObject({
    truncated: true,
  });
  const widest = { ...ctx, advanced: ((key: string) => (key === "globResults" ? 5000 : 0)) as never };
  expect(await api.globTool.execute(widest, { pattern: "big/*.md" }, signal())).toMatchObject({
    truncated: true,
  });
}, 60_000);

it("leaves what Git ignores out of a workbench search, unless the search names that folder", async () => {
  await writeFile(join(root, ".gitignore"), "build/\n*.o\n");
  for (const folder of ["build/gen", "src"]) await mkdir(join(root, folder), { recursive: true });
  await writeFile(join(root, "build/gen/compile_commands.json"), "app_main");
  await writeFile(join(root, "src/main.c"), "app_main");
  await writeFile(join(root, "src/main.o"), "app_main");
  const guard = await PathGuard.create(root);
  const names = async (path: string) =>
    (await discoverFiles(guard, path, "**/*", signal())).map((file) => file.path).sort();
  expect(await names(".")).toEqual(expect.arrayContaining(["src/main.c"]));
  expect((await names(".")).filter((path) => /^build\/|\.o$/.test(path))).toEqual([]);
  expect(await names("build")).toEqual(["build/gen/compile_commands.json"]);
});
