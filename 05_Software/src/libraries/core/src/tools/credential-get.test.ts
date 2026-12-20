// REQ-FUNC-aa99a848 REQ-FUNC-a1e31edc REQ-FUNC-0ef7d67c REQ-SEC-b1761fc4 REQ-SEC-47ea29c4
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import * as core from "../index.js";
import { ReplayGateway } from "../llm/replay.js";
import type { Credential, CredentialStore } from "../ports.js";
import { createToolContext } from "./context.js";
import { credentialGetTool } from "./credential-get.js";
import { ToolRegistry } from "./registry.js";

function store(entries: Record<string, Credential>): Pick<CredentialStore, "list" | "read"> {
  return {
    list: async () =>
      Object.entries(entries).map(([providerId, value]) => ({ providerId, type: value.type })),
    read: async (id) => entries[id],
  };
}
const stored = {
  "login:bench-pi": {
    type: "api_key",
    key: "pi-password-1",
    env: { username: "pi", host: "192.168.1.40", note: "Bench 2" },
  },
  "mqtt:bench": { type: "api_key", key: "broker-password-2", env: { username: "probe" } },
  "wokwi:ci": { type: "api_key", key: "wokwi-token-3" },
  "codesys:plc": { type: "api_key", key: "plc-password-4", env: { username: "admin" } },
  openai: { type: "api_key", key: "sk-provider-key-5" },
  chatgpt: { type: "oauth", access: "oauth-access-6", refresh: "oauth-refresh-7", expires: 1 },
  "web:exa": { type: "api_key", key: "web-key-8" },
  "parts:digikey": { type: "api_key", key: "parts-key-9", env: { id: "client" } },
  "login:BAD REF": { type: "api_key", key: "bad-ref-10", env: { username: "x" } },
} satisfies Record<string, Credential>;
const secrets = Object.values(stored).flatMap((value) =>
  value.type === "api_key" ? [value.key] : [value.access, value.refresh],
);
function context(entries: Record<string, Credential> = stored) {
  const ctx = createToolContext(tmpdir());
  ctx.storedCredentials = store(entries);
  return ctx;
}
const run = (ctx: ReturnType<typeof context>, args: unknown) =>
  credentialGetTool.execute(
    ctx,
    credentialGetTool.params.parse(credentialGetTool.repair ? credentialGetTool.repair(args) : args),
    new AbortController().signal,
  );

it("lists stored plugin credentials by scope and reference without any secret, and no stored login", async () => {
  expect(credentialGetTool.class).toBe("read");
  const result = await run(context(), {});
  expect(result).toEqual({
    credentials: [
      { scope: "mqtt", ref: "bench", username: "probe" },
      { scope: "wokwi", ref: "ci" },
      { scope: "codesys", ref: "plc", username: "admin" },
    ],
  });
  const text = JSON.stringify(result);
  for (const secret of secrets) expect(text).not.toContain(secret);
  expect(await run(context(), { scope: "mqtt" })).toEqual({
    credentials: [{ scope: "mqtt", ref: "bench", username: "probe" }],
  });
});

it("says that plugin credentials are set in the plugin's settings when none is stored", async () => {
  const result = await run(context({}), {});
  expect(result.credentials).toEqual([]);
  expect(result.hint).toMatch(/plugin's Configuration on the Plugins page/);
  expect(result.hint).not.toMatch(/Logins|VERA_LOGIN/);
});

it("returns a stored plugin credential's user name and password by scope and reference", async () => {
  expect(await run(context(), { scope: "mqtt", ref: "bench" })).toEqual({
    scope: "mqtt",
    ref: "bench",
    username: "probe",
    password: "broker-password-2",
  });
  expect(await run(context(), { scope: "wokwi", ref: "ci" })).toEqual({
    scope: "wokwi",
    ref: "ci",
    password: "wokwi-token-3",
  });
  expect(await run(context(), { scope: "codesys", ref: "plc" })).toEqual({
    scope: "codesys",
    ref: "plc",
    username: "admin",
    password: "plc-password-4",
  });
  // The forms a model plainly means: an environment variable's spelling or a scoped id.
  expect(await run(context(), { ref: " MQTT:BENCH " })).toMatchObject({
    scope: "mqtt",
    password: "broker-password-2",
  });
  expect(await run(context(), { ref: "mqtt:bench" })).toMatchObject({
    scope: "mqtt",
    password: "broker-password-2",
  });
});

it("refuses a reference that is not stored, naming the stored ones and no secret", async () => {
  const missing = run(context(), { scope: "mqtt", ref: "lab" });
  await expect(missing).rejects.toThrow("No mqtt credential lab is stored. Stored mqtt references: bench.");
  await expect(run(context({}), { scope: "mqtt", ref: "lab" })).rejects.toThrow(
    /No mqtt credential lab is stored\..*Plugins page/,
  );
  await expect(run(context(), { scope: "codesys", ref: "bench" })).rejects.toThrow(
    /Stored codesys references: plc\./,
  );
  expect(() => credentialGetTool.params.parse({ scope: "mqtt", ref: "Bad Ref!" })).toThrow();
  const error = await missing.catch((failure: unknown) => String(failure));
  for (const secret of secrets) expect(error).not.toContain(secret);
});

it("never reads provider keys, sign-in tokens, web or parts keys", async () => {
  const read: string[] = [];
  const ctx = context();
  const inner = store(stored);
  ctx.storedCredentials = {
    list: inner.list,
    read: async (id, options) => {
      read.push(id);
      return inner.read(id, options);
    },
  };
  await run(ctx, {});
  expect(read.sort()).toEqual(["codesys:plc", "mqtt:bench", "wokwi:ci"]);
  expect(() => credentialGetTool.params.parse(credentialGetTool.repair?.({ ref: "openai:key" }))).toThrow();
  expect(() => credentialGetTool.params.parse({ scope: "parts", ref: "digikey" })).toThrow();
  // Stored logins are no longer a scope: a login reference, alone or scoped, is refused as invalid arguments.
  for (const args of [
    { ref: "bench-pi" },
    { scope: "login", ref: "bench-pi" },
    { ref: "openai" },
    { ref: "chatgpt:x" },
  ])
    expect(
      () => credentialGetTool.params.parse(credentialGetTool.repair?.(args)),
      JSON.stringify(args),
    ).toThrow(/mqtt, wokwi or codesys/);
  expect(() =>
    credentialGetTool.params.parse(credentialGetTool.repair?.({ ref: "login:bench-pi" })),
  ).toThrow();
  // A provider id under a plugin scope is simply not stored there, and nothing of the provider key leaks.
  const probe = await run(ctx, { scope: "mqtt", ref: "openai" }).catch((failure: unknown) => String(failure));
  expect(probe).toMatch(/No mqtt credential openai is stored/);
  expect(probe).not.toContain("sk-provider-key-5");
});

it("tells the model through the registry that a reference needs its scope", async () => {
  const outcome = await new ToolRegistry().execute(
    context(),
    "credential_get",
    { ref: "bench" },
    new AbortController().signal,
  );
  expect(outcome.isError).toBe(true);
  expect(JSON.stringify(outcome)).toContain("Give the scope (mqtt, wokwi or codesys) with ref.");
  expect(JSON.stringify(outcome)).not.toContain("broker-password-2");
});

it("is offered only when the host has stored credentials", () => {
  const registry = new ToolRegistry();
  const offered = (ctx: ReturnType<typeof createToolContext>) =>
    registry.bind(ctx).some((tool) => tool.name === "credential_get");
  expect(offered(createToolContext(tmpdir()))).toBe(false);
  expect(offered(context())).toBe(true);
});

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function session(host: Partial<core.SessionHost>) {
  const root = await mkdtemp(join(tmpdir(), "vera-credential-get-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, ".vera"));
  await mkdir(join(root, "scripts"));
  await writeFile(
    join(root, "scripts/login.jsonl"),
    [{ toolCalls: [{ name: "credential_get", args: { scope: "mqtt", ref: "bench" } }] }, { text: "Done" }]
      .map((x) => JSON.stringify(x))
      .join("\n"),
  );
  const handle = await core.openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  cleanup.push(async () => handle.close());
  const service = new core.SessionService({
    root,
    db: handle.db,
    gateway: new ReplayGateway({ dir: join(root, "scripts"), now: () => Date.now() }),
    clock: { now: () => new Date(), sleep: async () => {} },
    model: () => "replay/login",
    prompt: () => "Test",
    ...host,
  });
  cleanup.push(() => service.close());
  await service.waitReady();
  const s = service.create(null, "read-only");
  service.send(s.id, "log in to the pi");
  await service.waitIdle(s.id);
  const calls = handle.db.prepare("SELECT status,result_json FROM tool_calls").all() as {
    status: string;
    result_json: string;
  }[];
  return { calls, approvals: handle.db.prepare("SELECT * FROM approvals").all() };
}

it("runs in Read-only mode without an approval request", async () => {
  const { calls, approvals } = await session({ storedCredentials: store(stored) });
  expect(calls.map((call) => call.status)).toEqual(["ok"]);
  expect(calls[0]?.result_json).toContain("broker-password-2");
  expect(approvals).toEqual([]);
});

it("is not offered by a host without stored credentials or with the tool disabled", async () => {
  for (const host of [{}, { storedCredentials: store(stored), disabledTools: ["credential_get"] }]) {
    const { calls } = await session(host);
    expect(calls.map((call) => call.status)).toEqual(["error"]);
    expect(calls[0]?.result_json).not.toContain("broker-password-2");
  }
});
