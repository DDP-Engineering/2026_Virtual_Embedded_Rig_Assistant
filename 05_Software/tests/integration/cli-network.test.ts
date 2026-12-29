import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { type AddressInfo, connect, type Socket } from "node:net";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, expect, inject, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const execute = promisify(execFile);
/** Runs a child process that is ended when it does not finish by itself. */
const run = (file: string, args: string[], env: NodeJS.ProcessEnv) =>
  execute(file, args, { env, timeout: 30_000 });
let folder: string;
let proxied = 0;
const origin = http.createServer((_request, response) => response.end("reached"));
// Node's fetch asks a proxy for a tunnel to the server; this one tunnels every request to the origin above.
const proxy = http.createServer().on("connect", (_request, client: Socket) => {
  proxied++;
  const upstream = connect(port(origin), "127.0.0.1", () => {
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    upstream.pipe(client).pipe(upstream);
  });
  upstream.on("error", () => client.destroy());
  client.on("error", () => upstream.destroy());
});
const port = (server: http.Server) => (server.address() as AddressInfo).port;

beforeAll(async () => {
  folder = await mkdtemp(join(root, "node_modules/.cache/vera-cli-network-"));
  buildSync({
    entryPoints: [join(root, "tests/support/cli-network-driver.ts")],
    outfile: join(folder, "driver.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
  });
  for (const server of [origin, proxy])
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()));
});
afterAll(async () => {
  for (const server of [origin, proxy]) await new Promise((done) => server.close(done));
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

/** The environment of this test without any proxy or certificate setting of the machine. */
function environment(extra: Record<string, string>) {
  const env = { ...process.env };
  for (const name of Object.keys(env))
    if (
      /^(https?_proxy|no_proxy|all_proxy|node_use_system_ca|node_use_env_proxy|node_extra_ca_certs)$/i.test(
        name,
      )
    )
      delete env[name];
  return { ...env, ...extra };
}
async function request(target: string, extra: Record<string, string>) {
  const before = proxied;
  const { stdout } = await run(process.execPath, [join(folder, "driver.mjs"), target], environment(extra));
  return { ...(JSON.parse(stdout) as Record<string, unknown>), proxied: proxied - before };
}

it("sends requests through the proxy the variables name, except for NO_PROXY hosts (REQ-PLAT-f930cdf0)", async () => {
  const proxyAddress = `http://127.0.0.1:${port(proxy)}`;
  const local = `http://127.0.0.1:${port(origin)}/`;
  // model.test resolves nowhere: only the proxy can lead to a server.
  expect(await request("http://model.test/v1/models", { HTTP_PROXY: proxyAddress })).toMatchObject({
    reply: "reached",
    proxied: 1,
  });
  expect(await request("http://model.test/v1/models", { http_proxy: proxyAddress })).toMatchObject({
    reply: "reached",
    proxied: 1,
  });
  expect(await request(local, { HTTP_PROXY: proxyAddress })).toMatchObject({ reply: "reached", proxied: 1 });
  expect(await request(local, { HTTP_PROXY: proxyAddress, NO_PROXY: "127.0.0.1" })).toMatchObject({
    reply: "reached",
    proxied: 0,
  });
  expect(await request(local, {})).toMatchObject({ reply: "reached", proxied: 0 });
  // An HTTPS address asks the HTTPS_PROXY for a tunnel; the server behind it speaks no TLS.
  expect(await request("https://model.test/v1/models", { HTTPS_PROXY: proxyAddress })).toMatchObject({
    reply: "failed: fetch failed",
    proxied: 1,
  });
});

it("trusts the system's certificate authorities beside the bundled ones (REQ-PLAT-4abede4e)", async () => {
  expect(await request(`http://127.0.0.1:${port(origin)}/`, {})).toMatchObject({
    systemTrusted: true,
    bundledTrusted: true,
  });
});

it("refuses to start with a proxy variable that holds no address (REQ-PLAT-de47a6bb)", async () => {
  const cli = join(inject("cliBundle"), "index.js");
  const keygen = (name: string) => [
    cli,
    "catalog",
    "keygen",
    "--private",
    join(folder, `${name}.key`),
    "--public",
    join(folder, `${name}.pub`),
  ];
  const refused = await run(
    process.execPath,
    keygen("refused"),
    environment({ HTTPS_PROXY: "not an address" }),
  ).catch((error: { code: number; stdout: string; stderr: string }) => error);
  expect(refused).toMatchObject({ code: 2, stdout: "" });
  expect(refused.stderr).toContain(
    "vera: A proxy variable (HTTP_PROXY, HTTPS_PROXY) holds no valid proxy address",
  );
  expect(existsSync(join(folder, "refused.pub"))).toBe(false);
  // Without the variable the same command runs.
  await run(process.execPath, keygen("allowed"), environment({}));
  expect(existsSync(join(folder, "allowed.pub"))).toBe(true);
});
