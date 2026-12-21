import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, type ProgramHost, SessionService, SkillCatalog, WriteQueue, zeroUsage } from "@vera/core";
import { workbenchSchema } from "@vera/shared";
import { expect, it } from "vitest";
import { fixture } from "./plan-review.test-support.js";
import { SessionsHost } from "./sessions.js";

it("binds a lightweight first session list to the newly opened workbench program host", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-light-switch-"));
  const stores: Array<
    Awaited<ReturnType<typeof openDb>> & { folder: string; config: ReturnType<typeof workbenchSchema.parse> }
  > = [];
  for (const name of ["a", "b"]) {
    const folder = join(root, name);
    await mkdir(folder);
    stores.push({
      folder,
      ...(await openDb(join(folder, "vera.db"), { workbenchId: name, appVersion: "0" })),
      config: workbenchSchema.parse({
        format: 1,
        id: `wb_01J0000000000000000000000${name === "a" ? "0" : "1"}`,
        name,
      }),
    });
  }
  let current = stores[0] as (typeof stores)[number];
  const loaded: string[] = [];
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: current.folder, config: current.config, readOnly: false }),
      getDatabase: () => current.db,
      readConfig: async () => current.config,
      getPinned: async () => ({ content: "" }),
      skillCatalog: () => new SkillCatalog({ root: current.folder, disabled: () => [] }),
      getWriteQueue: () => new WriteQueue(),
      loadPlugins: async (id: string) => {
        expect(id).toBe(current.config.id);
        loaded.push(id);
        return [];
      },
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: {} }) },
    gateway: () => ({ api: gateway }),
    clock: { now: () => new Date(), sleep: async () => {} },
    programs: { runner: { stopSession: async () => {} }, resolver: { resolve: async () => undefined } },
  } as never);
  const captured = (service: SessionService) =>
    (service as unknown as { host: { programs: ProgramHost } }).host.programs;
  try {
    await host.run((service) => captured(service).plugins());
    await host.lifecycle(async () => {
      current = stores[1] as (typeof stores)[number];
    });
    expect(await host.list(current.config.id)).toEqual([]);
    await host.run((service) => captured(service).plugins());
    expect(loaded.at(-1)).toBe(current.config.id);
  } finally {
    await host.close();
    for (const store of stores) store.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("lists recovered current-workbench sessions without awaiting pending program preparation", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-light-list-"));
  await mkdir(join(root, ".vera"));
  const storage = await openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const config = workbenchSchema.parse({ format: 1, id: "wb_01J00000000000000000000000", name: "Board" });
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  const clock = { now: () => new Date(), sleep: async () => {} };
  const core = new SessionService({
    root,
    db: storage.db,
    gateway,
    clock,
    model: () => "replay/test",
    prompt: () => "test",
  } as never);
  const session = core.create();
  await core.close();
  storage.db.prepare("UPDATE sessions SET title='secret',status='running' WHERE id=?").run(session.id);
  let hold = false,
    release = () => {},
    entered = () => {},
    configCalls = 0;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => storage.db,
      readConfig: async () => {
        configCalls++;
        if (hold) {
          entered();
          await held;
        }
        return config;
      },
      getPinned: async () => ({ content: "" }),
      skillCatalog: () => new SkillCatalog({ root, disabled: () => [] }),
      getWriteQueue: () => new WriteQueue(),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: {} }) },
    gateway: () => ({ api: gateway }),
    clock,
  } as never);
  try {
    const initial = await host.list(config.id);
    expect(initial[0]?.title).toBe("secret");
    expect(initial[0]?.status).not.toBe("running");
    expect(configCalls).toBe(0);
    hold = true;
    const preparing = host.run(() => undefined, { purpose: "ordinary" });
    await started;
    const listed = await host.list(config.id);
    expect(listed[0]?.id).toBe(session.id);
    await expect(host.list("wb_other")).rejects.toMatchObject({ code: "CONFLICT" });
    release();
    await preparing;
    expect(host.beginShutdown()).toBe(true);
    await expect(host.list(config.id)).rejects.toMatchObject({ code: "BUSY" });
  } finally {
    release();
    await host.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("stops a question with a deadline while ordinary workbench preparation is held", async () => {
  const env = await fixture();
  env.a.config.agent.question_timeout_minutes = 1;
  env.gateway.stream = async function* () {
    yield {
      type: "done",
      message: {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "question-call",
            name: "ask_user",
            arguments: { question: "Choose a profile", choices: ["Quiet", "Fast"], recommended: 2 },
          },
        ],
        api: "replay",
        provider: "replay",
        model: "chat",
        timestamp: 1,
        usage: zeroUsage(),
        stopReason: "toolUse",
      },
    };
  };
  const service = await env.host.run((current) => current);
  service.send(env.id, "Ask about the profile");
  await expect.poll(() => service.get(env.id).snapshot.questions[0]?.deadline).toEqual(expect.any(String));
  let enter = () => {};
  let release = () => {};
  const entered = new Promise<void>((resolve) => (enter = resolve));
  const held = new Promise<void>((resolve) => (release = resolve));
  env.holdConfig(() => {
    enter();
    return held;
  });
  const preparation = env.host.run(() => undefined, { purpose: "ordinary" });
  try {
    await entered;
    expect(env.host.stop({ workbenchId: env.scope.workbenchId, db: env.a.db }, env.id)).toBe(true);
    expect(service.get(env.id).snapshot.questions[0]?.outcome).toEqual({
      kind: "cancelled",
      source: "stopped",
    });
    expect(await service.waitIdle(env.id)).toEqual({ stopReason: "aborted" });
  } finally {
    release();
    await preparation;
  }
});

it("keeps session commands responsive while the image capability catalog is pending", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-host-image-capability-"));
  const storage = await openDb(join(root, "vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const config = workbenchSchema.parse({ format: 1, id: "wb_01J00000000000000000000000", name: "Board" });
  let entered = () => {};
  let release = () => {};
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const gateway = {
    capabilities: () => ({ input: ["text"] }),
    prepareModel: (reference: string) => {
      expect(reference).toBe("chatgpt/text-fixture");
      entered();
      return held;
    },
  };
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => storage.db,
      getWriteQueue: () => new WriteQueue(),
      skillCatalog: () => new SkillCatalog({ root, disabled: () => [] }),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: {} }) },
    gateway: () => ({ api: gateway, modelReference: () => "chatgpt/text-fixture" }),
    clock: { now: () => new Date(), sleep: async () => {} },
  } as never);
  try {
    const session = await host.run((service) => service.create(), { purpose: "metadata" });
    const capability = host.imageCapability(config.id, session.id);
    await started;
    let stopped: boolean | undefined;
    const stop = host.run(
      (service) => {
        stopped = service.stop(session.id);
      },
      { purpose: "metadata" },
    );
    await expect.poll(() => stopped, { timeout: 2000 }).toBe(false);
    release();
    await stop;
    await expect(capability).resolves.toEqual({ acceptsImages: false });
  } finally {
    release();
    await host.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("locks update shutdown admission only after already accepted host work completes", async () => {
  const host = new SessionsHost({} as never);
  let release: () => void = () => {};
  const held = new Promise<void>((accept) => {
    release = accept;
  });
  const pending = host.lifecycle(() => held);
  expect(host.beginShutdown()).toBe(false);
  release();
  await pending;
  expect(host.beginShutdown()).toBe(true);
  await expect(host.run(() => undefined)).rejects.toMatchObject({ code: "BUSY" });
  await expect(host.lifecycle(async () => undefined)).rejects.toMatchObject({ code: "BUSY" });
  await host.close();
});

it("awaits pending-change recovery before returning a session snapshot from a reopened host", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-host-recovery-"));
  await mkdir(join(root, ".vera"));
  const storage = await openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  const clock = { now: () => new Date(), sleep: async () => {} };
  const core = new SessionService({
    root,
    db: storage.db,
    gateway,
    clock,
    model: () => "replay/test",
    prompt: () => "test",
  } as never);
  const session = core.create();
  await core.close();
  await writeFile(join(root, "file.txt"), "after\n");
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  storage.db
    .prepare(
      "INSERT INTO changes(session_id,tool_call_id,path,before_sha256,after_sha256,diff,status) VALUES (?,?,?, ?,?,?,'pending')",
    )
    .run(
      session.id,
      "call",
      "file.txt",
      hash("before\n"),
      hash("after\n"),
      "--- file.txt\n+++ file.txt\n@@ -1 +1 @@\n-before\n+after\n",
    );
  const config = workbenchSchema.parse({ format: 1, id: "wb_01J00000000000000000000000", name: "Board" });
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => storage.db,
      readConfig: async () => config,
      getPinned: async () => ({ content: "" }),
      skillCatalog: () => new SkillCatalog({ root, disabled: () => [] }),
      getWriteQueue: () => new WriteQueue(),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: {} }) },
    gateway: () => ({ api: gateway }),
    clock,
  } as never);
  try {
    const snapshot = await host.run((service) => service.get(session.id));
    expect(snapshot.snapshot.changes).toEqual([{ changeId: 1, path: "file.txt", added: 1, removed: 1 }]);
    expect(storage.db.prepare("SELECT status FROM changes").get()).toEqual({ status: "applied" });
  } finally {
    await host.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("denies foreign and detached subscription frames and malformed requests before core setup", async () => {
  const frame = { url: "vera://app/index.html" };
  const contents = { mainFrame: frame, isDestroyed: () => false };
  let destroyed = false;
  const target = { webContents: { ...contents, isDestroyed: () => destroyed }, url: frame.url };
  const host = new SessionsHost({
    target: () => target,
    workbench: {
      getSnapshot: () => {
        throw Error("must not dispatch");
      },
    },
  } as never);
  const payload = { sessionId: "ses_01J00000000000000000000000", sinceSeq: 0, subscriptionId: "s" };
  expect(
    await host.subscription({ sender: contents, senderFrame: frame }, "subscribe", payload),
  ).toMatchObject({ ok: false, error: { code: "DENIED" } });
  expect(
    await host.subscription({ sender: target.webContents, senderFrame: null }, "subscribe", payload),
  ).toMatchObject({ ok: false, error: { code: "DENIED" } });
  expect(
    await host.subscription({ sender: target.webContents, senderFrame: frame }, "subscribe", {
      ...payload,
      sinceSeq: -1,
    }),
  ).toMatchObject({ ok: false, error: { code: "INVALID" } });
  destroyed = true;
  expect(
    await host.subscription({ sender: target.webContents, senderFrame: frame }, "subscribe", payload),
  ).toMatchObject({ ok: false, error: { code: "DENIED" } });
});

it("computes the program prompt entries once until plugins or plugin skills change", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-host-programs-"));
  await mkdir(join(root, ".vera"));
  const storage = await openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  const config = workbenchSchema.parse({ format: 1, id: "wb_01J00000000000000000000000", name: "Board" });
  const plugin = {
    manifest: { id: "tools", description: "Tools.", programs: { tool: {} } },
    record: { programs: {}, sha256: "a".repeat(64) },
  };
  const skills = [{ name: "tool-guide", description: "d", source: "plugin", plugin: "tools", enabled: true }];
  let resolved = 0;
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => storage.db,
      readConfig: async () => config,
      getPinned: async () => ({ content: "" }),
      skillCatalog: () => ({ list: async () => skills.map((skill) => ({ ...skill })) }),
      loadPlugins: async () => [plugin],
      getWriteQueue: () => new WriteQueue(),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: { webAccess: {} } }) },
    gateway: () => ({ api: gateway }),
    clock: { now: () => new Date(), sleep: async () => {} },
    programs: {
      runner: {},
      resolver: {
        resolve: async () => {
          resolved++;
          return { executable: "/bin/tool", version: "1.0" };
        },
      },
    },
  } as never);
  try {
    for (let i = 0; i < 3; i++) await host.run(() => undefined, { purpose: "ordinary" });
    expect(resolved).toBe(1);
    host.invalidatePrograms();
    await host.run(() => undefined, { purpose: "ordinary" });
    expect(resolved).toBe(2);
    skills.push({ name: "tool-more", description: "d", source: "plugin", plugin: "tools", enabled: true });
    await host.run(() => undefined, { purpose: "ordinary" });
    expect(resolved).toBe(3);
    await host.run(() => undefined, { purpose: "ordinary" });
    expect(resolved).toBe(3);
    plugin.record.sha256 = "b".repeat(64);
    await host.run(() => undefined, { purpose: "ordinary" });
    expect(resolved).toBe(4);
  } finally {
    await host.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("loads the enabled plugins once until a plugin, the enabled list or the workbench changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-host-plugins-"));
  await mkdir(join(root, ".vera"));
  const storage = await openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  let config = workbenchSchema.parse({ format: 1, id: "wb_01J00000000000000000000000", name: "Board" });
  let loads = 0;
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => storage.db,
      readConfig: async () => config,
      getPinned: async () => ({ content: "" }),
      skillCatalog: () => ({ list: async () => [] }),
      loadPlugins: async () => {
        loads++;
        return [];
      },
      getWriteQueue: () => new WriteQueue(),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: { webAccess: {} } }) },
    gateway: () => ({ api: gateway }),
    clock: { now: () => new Date(), sleep: async () => {} },
    programs: { runner: {}, resolver: { resolve: async () => undefined } },
  } as never);
  const send = async () => {
    const before = loads;
    await host.run(() => undefined, { purpose: "ordinary" });
    return loads - before;
  };
  try {
    expect(await send()).toBeGreaterThan(0);
    expect(await send()).toBe(0);
    expect(await send()).toBe(0);
    host.invalidatePrograms();
    expect(await send()).toBeGreaterThan(0);
    expect(await send()).toBe(0);
    config = workbenchSchema.parse({ ...config, plugins: { enabled: ["tools"] } });
    expect(await send()).toBeGreaterThan(0);
    expect(await send()).toBe(0);
  } finally {
    await host.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("gives sessions the help host with the enabled plugins and names it in the prompt while offered", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-host-help-"));
  await mkdir(join(root, ".vera"));
  const storage = await openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  let config = workbenchSchema.parse({ format: 1, id: "wb_01J00000000000000000000000", name: "Board" });
  const serial = {
    manifest: { id: "serial-monitor", description: "Serial.", programs: {} },
    record: { programs: {}, sha256: "a".repeat(64), tier: "official" },
    folder: join(root, "serial-monitor"),
  };
  const options = (help: boolean) =>
    ({
      workbench: {
        getSnapshot: () => ({ folder: root, config, readOnly: false }),
        getDatabase: () => storage.db,
        readConfig: async () => config,
        getPinned: async () => ({ content: "" }),
        skillCatalog: () => ({ list: async () => [] }),
        loadPlugins: async () => [serial],
        getWriteQueue: () => new WriteQueue(),
        assertSessionWritable: () => {},
      },
      settings: { get: () => ({ settings: { webAccess: {} } }) },
      gateway: () => ({ api: gateway }),
      clock: { now: () => new Date(), sleep: async () => {} },
      version: "0",
      ...(help ? { help: { app: {}, language: () => "fr" } } : {}),
    }) as never;
  type Host = {
    help?: { language(): string; plugins(): Promise<{ id: string; folder: string }[]> };
    prompt(mode: string): { text: string };
  };
  const host = new SessionsHost(options(true));
  const without = new SessionsHost(options(false));
  try {
    const seen = await host.run((service) => (service as unknown as { host: Host }).host);
    expect(seen.help?.language()).toBe("fr");
    expect(await seen.help?.plugins()).toEqual([{ id: "serial-monitor", folder: serial.folder }]);
    expect(seen.prompt("ask").text).toContain("help tool");
    config = { ...config, tools: { ...config.tools, disabled: ["help"] } };
    const disabled = await host.run((service) => (service as unknown as { host: Host }).host);
    expect(disabled.prompt("ask").text).not.toContain("help tool");
    const plain = await without.run((service) => (service as unknown as { host: Host }).host);
    expect(plain.help).toBeUndefined();
    expect(plain.prompt("ask").text).not.toContain("help tool");
  } finally {
    await host.close();
    await without.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("gives sessions the workbench's Environment context and stages the snapshot in ordinary preparation", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-host-environment-"));
  await mkdir(join(root, ".vera"));
  const storage = await openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  let config = workbenchSchema.parse({
    format: 1,
    id: "wb_01J00000000000000000000000",
    name: "Board",
    additional_folders: [join(root, "datasheets")],
  });
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => storage.db,
      readConfig: async () => config,
      getPinned: async () => ({ content: "" }),
      skillCatalog: () => ({ list: async () => [] }),
      loadPlugins: async () => [],
      getWriteQueue: () => new WriteQueue(),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: { webAccess: {} } }) },
    gateway: () => ({ api: gateway }),
    clock: { now: () => new Date(), sleep: async () => {} },
    version: "0",
  } as never);
  type Host = {
    environment: {
      enabled(): boolean;
      immediate(): { folders: { workbench: string; additional: string[] } };
    };
  };
  const prepared: string[] = [];
  const original = SessionService.prototype.prepareEnvironment;
  SessionService.prototype.prepareEnvironment = async function (id: string) {
    prepared.push(id);
    return original.call(this, id);
  };
  try {
    const seen = await host.run((service) => (service as unknown as { host: Host }).host);
    expect(seen.environment.enabled()).toBe(true);
    config = { ...config, agent: { ...config.agent, environment_context: false } };
    const off = await host.run((service) => (service as unknown as { host: Host }).host);
    expect(off.environment.enabled()).toBe(false);
    config = { ...config, agent: { ...config.agent, environment_context: true } };
    const id = await host.run((service) => service.create().id);
    const on = await host.run((service) => (service as unknown as { host: Host }).host, {
      purpose: "ordinary",
      ordinarySessionId: id,
    });
    expect(on.environment.enabled()).toBe(true);
    expect(on.environment.immediate().folders).toEqual({
      workbench: root,
      additional: [join(root, "datasheets")],
    });
    expect(prepared).toEqual([id]);
  } finally {
    SessionService.prototype.prepareEnvironment = original;
    await host.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps the session service through a reopen in place and rebinds it when the database was replaced", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-reopen-"));
  await mkdir(join(root, ".vera"));
  const config = workbenchSchema.parse({ format: 1, id: "wb_01J00000000000000000000000", name: "Board" });
  const first = await openDb(join(root, ".vera/vera.db"), { workbenchId: config.id, appVersion: "0" });
  const copy = await openDb(join(root, "copy.db"), { workbenchId: config.id, appVersion: "0" });
  let db = first.db;
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => db,
      getWriteQueue: () => new WriteQueue(),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: {} }) },
    gateway: () => ({ api: gateway }),
    clock: { now: () => new Date(), sleep: async () => {} },
  } as never);
  try {
    const before = await host.run((service) => service, { purpose: "metadata" });
    await host.lifecycle(async () => {}, false);
    expect(await host.run((service) => service, { purpose: "metadata" })).toBe(before);
    await host.lifecycle(async () => {
      db = copy.db;
      first.close();
    }, false);
    expect(host.idle()).toBe(true);
    expect(host.busy()).toBe(false);
    expect(await host.run((service) => service, { purpose: "metadata" })).not.toBe(before);
  } finally {
    await host.close();
    copy.close();
    if (first.db.open) first.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("resolves host operations when the settled observer throws", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-settled-"));
  await mkdir(join(root, ".vera"));
  const config = workbenchSchema.parse({ format: 1, id: "wb_01J00000000000000000000000", name: "Board" });
  const storage = await openDb(join(root, ".vera/vera.db"), { workbenchId: config.id, appVersion: "0" });
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  let signals = 0;
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => storage.db,
      getWriteQueue: () => new WriteQueue(),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings: {} }) },
    gateway: () => ({ api: gateway }),
    clock: { now: () => new Date(), sleep: async () => {} },
    settled: () => {
      signals++;
      throw new Error("observer failed");
    },
  } as never);
  try {
    expect(await host.run(() => "listed", { purpose: "metadata" })).toBe("listed");
    expect(await host.lifecycle(async () => "reopened", false)).toBe("reopened");
    expect(signals).toBe(2);
    expect(host.idle()).toBe(true);
  } finally {
    await host.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("distinguishes runtime restrictions from the terminal's configured tool selections", async () => {
  const { host, id } = await fixture();
  const tools = host.capabilities("read-only", false, id);
  const reason = (name: string) => tools.find((t) => t.name === name)?.reason;
  expect(reason("write")).toBe("readOnly");
  expect(reason("run_command")).toBe("readOnly");
  expect(reason("view_image")).toBe("images");
  expect(reason("browser_open")).toBe("browser");
  expect(reason("run_program")).toBe("program");
  expect(reason("read")).toBeUndefined();
});

it("reads custom roles from the settings at each request, previews a draft without saving it and resolves the workbench role against them (REQ-FUNC-3560d585, REQ-FUNC-a77b769f, REQ-FUNC-69f5fa9e)", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-host-custom-roles-"));
  await mkdir(join(root, ".vera"));
  const storage = await openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const gateway = { capabilities: () => ({}), stream: async function* () {}, models: async () => ({}) };
  const config = workbenchSchema.parse({
    format: 1,
    id: "wb_01J00000000000000000000000",
    name: "Board",
    agent: { prompt_role: "custom.auditor" },
  });
  const auditor = {
    id: "custom.auditor" as const,
    name: "Auditor",
    description: "Audits firmware.",
    identity: "a firmware auditor",
    instructions: ["Check every buffer length."],
  };
  const settings: { webAccess: object; customRoles?: (typeof auditor)[] } = { webAccess: {} };
  const host = new SessionsHost({
    workbench: {
      getSnapshot: () => ({ folder: root, config, readOnly: false }),
      getDatabase: () => storage.db,
      readConfig: async () => config,
      getPinned: async () => ({ content: "" }),
      skillCatalog: () => ({ list: async () => [] }),
      loadPlugins: async () => [],
      getWriteQueue: () => new WriteQueue(),
      assertSessionWritable: () => {},
    },
    settings: { get: () => ({ settings }) },
    gateway: () => ({ api: gateway }),
    clock: { now: () => new Date(), sleep: async () => {} },
    version: "0",
  } as never);
  type Host = {
    prompt(mode: string, draft?: { roles?: string[]; customRoles?: (typeof auditor)[] }): { text: string };
    promptRoles(): string[];
    customRoles(): (typeof auditor)[];
  };
  try {
    const seen = await host.run((service) => (service as unknown as { host: Host }).host);
    expect(seen.promptRoles()).toEqual(["electronics"]);
    expect(seen.prompt("ask", { roles: ["custom.auditor"] }).text).not.toContain("a firmware auditor");
    settings.customRoles = [auditor];
    expect(seen.customRoles()).toEqual([auditor]);
    expect(seen.promptRoles()).toEqual(["custom.auditor"]);
    const first = seen.prompt("ask", { roles: ["custom.auditor"] }).text;
    expect(first).toContain("You are VERA, a firmware auditor");
    expect(first).toContain("- Check every buffer length.");
    settings.customRoles = [{ ...auditor, instructions: ["List each finding with its line."] }];
    const next = seen.prompt("ask", { roles: ["custom.auditor"] }).text;
    expect(next).toContain("- List each finding with its line.");
    expect(next).not.toContain("Check every buffer length.");
    const draft = { ...auditor, identity: "a draft auditor" };
    const preview = await host.run((service) =>
      service.promptPreview({ mode: "ask", roles: ["custom.auditor"], customRoles: [draft] }),
    );
    expect(preview).toContain("You are VERA, a draft auditor");
    expect(settings.customRoles?.[0]?.identity).toBe("a firmware auditor");
  } finally {
    await host.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});
