import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ConsoleLogger, createNodeFiles, createPaths, MemoryCredentials, nodeClock } from "./host-ports.js";

it("writes console lines as given, stored credentials included", async () => {
  const lines: string[] = [],
    logger = new ConsoleLogger((line) => lines.push(line));
  const store = new MemoryCredentials();
  const key = 'fictional-key-15-"\\\n';
  await store.modify("openai", async () => ({ type: "api_key", key }));
  logger.log("error", key, { [key]: key });
  await logger.flush();
  expect(lines.map((line) => JSON.parse(line))).toEqual([
    { level: "error", message: key, data: { [key]: key } },
  ]);
  await store.close();
  expect(await store.read("openai")).toBeUndefined();
});
it("serializes memory credential mutations, retains undefined values and honors aborts without corrupting state", async () => {
  const store = new MemoryCredentials();
  await store.modify("openai", async () => ({ type: "api_key", key: "first" }));
  let release = () => {};
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const update = store.modify("openai", async (current) => {
    expect(current).toEqual({ type: "api_key", key: "first" });
    await gate;
    return { type: "api_key", key: "second" };
  });
  const preserve = store.modify("openai", async (current) => {
    expect(current).toEqual({ type: "api_key", key: "second" });
    return undefined;
  });
  release();
  await update;
  await preserve;
  const result = await store.read("openai");
  if (result?.type === "api_key") result.key = "external";
  expect(await store.read("openai")).toEqual({ type: "api_key", key: "second" });
  const controller = new AbortController();
  await expect(
    store.modify(
      "openai",
      async () => {
        controller.abort();
        return { type: "api_key", key: "aborted" };
      },
      { signal: controller.signal },
    ),
  ).rejects.toBeDefined();
  expect(await store.read("openai")).toEqual({ type: "api_key", key: "second" });
  expect(await store.list()).toEqual([{ providerId: "openai", type: "api_key" }]);
  await store.delete("openai");
  expect(await store.read("openai")).toBeUndefined();
  await store.close();
});
it("cleans owned temporary paths and preserves supplied data and atomic writes", async () => {
  const owned = await createPaths(),
    path = owned.paths.userData;
  await owned.close();
  await expect(readFile(join(path, "settings.json"))).rejects.toMatchObject({ code: "ENOENT" });
  const dir = await mkdtemp(join(tmpdir(), "vera-cli-port-"));
  try {
    const supplied = await createPaths(dir),
      files = createNodeFiles(nodeClock);
    await writeFile(join(dir, "keep"), "original");
    await files.writeAtomic(supplied.paths.settings, "exact\nbytes");
    await supplied.close();
    expect(await readFile(join(dir, "keep"), "utf8")).toBe("original");
    expect(await files.read(supplied.paths.settings)).toBe("exact\nbytes");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
