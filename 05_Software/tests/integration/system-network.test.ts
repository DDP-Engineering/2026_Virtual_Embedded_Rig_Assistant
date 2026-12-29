import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
let folder: string;
let results: Record<string, unknown>;

// One run of the Desktop network function in the real Electron main process, behind a local proxy.
beforeAll(async () => {
  folder = await mkdtemp(join(root, "node_modules/.cache/vera-system-network-"));
  buildSync({
    entryPoints: [join(root, "tests/support/system-network-driver.ts")],
    outfile: join(folder, "driver.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node24",
    external: ["electron"],
  });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const electron = join(
    root,
    "node_modules/electron/dist",
    process.platform === "win32" ? "electron.exe" : "electron",
  );
  const command = [electron, join(folder, "driver.cjs"), `--user-data-dir=${join(folder, "profile")}`];
  // Electron needs a display; the Linux test machines have none, as for the end-to-end tests.
  if (process.platform === "linux") command.unshift("xvfb-run", "-a");
  const { stdout } = await promisify(execFile)(command[0] as string, command.slice(1), {
    env,
    timeout: 60_000,
  });
  results = JSON.parse(
    stdout
      .split("\n")
      .find((line) => line.startsWith("RESULT "))
      ?.slice(7) ?? "null",
  );
}, 90_000);
afterAll(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));

it("sends a request through the proxy, also one made before the app is ready (REQ-PLAT-6e8e74e1)", () => {
  expect(results.early).toEqual({ received: 7 });
  expect(results.earlyProxied).toBe("http://model.test/v1/chat");
  expect(results.earlyHeaders).toMatchObject({
    authorization: "Bearer test",
    "content-length": "7",
    "content-type": "application/json",
    accept: "*/*",
    "user-agent": "node",
    "accept-language": "*",
  });
  // The session excludes this host from the proxy, as the system's settings exclude local addresses.
  expect(results.loopback).toEqual({ proxied: 0, reached: "/direct" });
});

it("streams a reply and ends the request when the reply is cancelled or the caller stops (REQ-REL-32a6a5b0)", () => {
  expect(results.stream).toEqual({ pieces: 3, closed: 1 });
  expect(results.stop).toEqual({ read: "user stopped", closed: 1 });
  expect(results.manualStop).toEqual({ outcome: "user stopped", ended: true });
  expect(results.afterStops).toEqual({ received: 0 });
});

it("streams more replies from one host at once than one Chromium session connects (REQ-REL-1f5ccfe7)", () => {
  expect(results.concurrent).toEqual({ streaming: 12, closed: 12 });
});

it("fails in the shape of Node's fetch (REQ-REL-9316cfdb)", () => {
  expect(results.timeout).toMatchObject({ name: "TimeoutError" });
  expect(results.redirectError).toMatchObject({ type: "TypeError", message: "fetch failed" });
});

it("returns a redirect unfollowed on request (REQ-PLAT-dbcc8e95)", () => {
  expect(results.redirectManual).toEqual({ status: 302, location: "/final" });
  expect(results.manualReply).toEqual({ status: 200, body: { received: 0 }, range: "bytes=0-" });
});

it("keeps no cookie and no cached reply (REQ-DATA-472d37a3)", () => {
  expect(results.cookie).toEqual({ sent: null, stored: 0 });
  expect(results.cache).toBe(true);
});
