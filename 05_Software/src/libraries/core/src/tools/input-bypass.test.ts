import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PermissionMode } from "@vera/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import { NodeWorkerPool } from "../workers/node-host.js";
import { workerFixture } from "../workers/worker.test-support.js";
import { createToolContext, toolPathGuard } from "./context.js";
import { ToolRegistry } from "./registry.js";

let scratch: string;
let root: string;
let outside: string;
let managed: string;
let pool: NodeWorkerPool;
let bundle: ReturnType<typeof workerFixture>;
let mode: PermissionMode;
let epoch: AbortController;
const registry = new ToolRegistry();
beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), "vera-input-bypass-")));
  root = join(scratch, "bench");
  outside = join(scratch, "sibling");
  managed = join(scratch, "data");
  for (const path of [root, outside, managed]) await mkdir(path);
  await writeFile(join(outside, "log.txt"), "2026-11-16T12:00:00Z INFO captured sibling\n");
  await writeFile(
    join(outside, "register.json"),
    JSON.stringify({
      schemaVersion: 1,
      device: { id: "fixture", revision: "A" },
      sourceRefs: ["manual.md#L1-L1"],
      registers: [{ name: "CTRL", widthBits: 8, fields: [{ name: "ON", lsb: 0, width: 1 }] }],
    }),
  );
  mode = "bypass";
  epoch = new AbortController();
  bundle = workerFixture();
  pool = new NodeWorkerPool(bundle.url, { capacity: 1, deadlineMs: 3000 });
});
afterEach(async () => {
  await pool.dispose();
  bundle.close();
  await rm(scratch, { recursive: true, force: true });
});
function context() {
  return {
    ...createToolContext(root, pool),
    managedRoots: [managed],
    permissionMode: () => mode,
    bypassSignal: () => epoch.signal,
  };
}
async function call(name: string, args: unknown) {
  const result = await registry.execute(context(), name, args, new AbortController().signal);
  return { ...result, value: JSON.parse(result.text) };
}
it("reads sibling logs in its isolated worker and definitions only in Bypass with canonical provenance", async () => {
  for (const permission of ["bypass", "ask", "auto-edit", "read-only"] as const) {
    mode = permission;
    const log = await call("parse_log", { path: join(outside, "log.txt"), profile: "iso" });
    const decode = await call("decode_register", {
      definitionPath: join(outside, "register.json"),
      register: "CTRL",
      value: "1",
    });
    expect(log.isError).toBe(permission !== "bypass");
    expect(decode.isError).toBe(permission !== "bypass");
    if (permission === "bypass") {
      expect(log.value).toMatchObject({
        scan: { complete: true, lines: 1 },
        source: { path: join(outside, "log.txt").replaceAll("\\", "/"), ref: null },
      });
      expect(log.value.events[0]).toMatchObject({ message: "captured sibling", ref: null });
      expect(decode.value).toMatchObject({
        valueDec: "1",
        source: { path: join(outside, "register.json").replaceAll("\\", "/"), ref: null },
      });
    }
  }
});
it("never refreshes an already admitted guard after leaving and re-entering Bypass", async () => {
  const guardPromise = toolPathGuard(context());
  epoch.abort();
  mode = "ask";
  epoch = new AbortController();
  mode = "bypass";
  const guard = await guardPromise;
  await expect(guard.resolve(join(outside, "log.txt"))).rejects.toThrow();
});
it("refuses protected canonical input aliases in every mode", async () => {
  await writeFile(join(managed, "log.txt"), "secret");
  const alias = join(outside, "alias");
  await symlink(managed, alias, process.platform === "win32" ? "junction" : "dir");
  for (const permission of ["bypass", "ask", "auto-edit", "read-only"] as const) {
    mode = permission;
    for (const path of [join(managed, "log.txt"), join(alias, "log.txt"), join(alias, "missing")])
      expect((await call("parse_log", { path, profile: "iso" })).isError).toBe(true);
  }
}, 15000);

it("terminates an outside log worker on downgrade and does not revive its result on re-entry", async () => {
  await writeFile(join(outside, "log.txt"), `${"a".repeat(12000)}!\n`);
  const pending = call("parse_log", {
    path: join(outside, "log.txt"),
    pattern: "(?<level>error)(?<message>x)|(?<stall>(a+)+$)",
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  epoch.abort();
  mode = "ask";
  epoch = new AbortController();
  mode = "bypass";
  expect((await pending).isError).toBe(true);
  await writeFile(join(outside, "log.txt"), "2026-11-16T12:00:00Z INFO replacement worker\n");
  expect((await call("parse_log", { path: join(outside, "log.txt"), profile: "iso" })).isError).toBe(false);
});
