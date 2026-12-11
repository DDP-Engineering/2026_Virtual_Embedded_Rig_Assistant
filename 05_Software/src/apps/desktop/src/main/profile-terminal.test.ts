import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rmdir } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { dirname } from "node:path";
import {
  terminalAddress,
  terminalLines,
  terminalPromise,
  terminalProof,
  writeTerminalLine,
} from "@vera/core";
import {
  mergeAdvanced,
  pluginManifestSchema,
  type SessionEvent,
  statusLayout,
  type TerminalCall,
  type TerminalLayouts,
  type TerminalPreferences,
  terminalCallSchema,
  terminalCapabilitiesSchema,
  terminalReplySchema,
  terminalRowsSchema,
  terminalStatusSchema,
} from "@vera/shared";
import { expect, it, vi } from "vitest";
import { connectProfileTerminal } from "./profile-terminal.js";

/** A synthetic terminal speaking the real local protocol, without an Electron window or a vault. */
async function connection(
  host: Parameters<typeof connectProfileTerminal>[1],
  run: (client: {
    socket: Socket;
    authenticate: () => void;
    read: () => Promise<unknown>;
    call: (call: TerminalCall) => Promise<unknown>;
  }) => Promise<void>,
) {
  const invite = { id: randomUUID(), key: randomBytes(32).toString("hex") };
  const address = terminalAddress(invite.id);
  if (process.platform !== "win32") await mkdir(dirname(address), { mode: 0o700 });
  const accepted = terminalPromise<Socket>();
  const server = createServer((socket) => accepted.resolve(socket));
  const stop = new AbortController();
  await new Promise<void>((ready) => server.listen(address, ready));
  const running = connectProfileTerminal(invite, host, stop.signal);
  try {
    const socket = await accepted.promise;
    const queue: unknown[] = [];
    let next = terminalPromise<unknown>();
    terminalLines(socket, (value) => {
      queue.push(value);
      next.resolve(value);
    });
    const read = async () => {
      if (!queue.length) await next.promise;
      next = terminalPromise<unknown>();
      return queue.shift();
    };
    expect(await read()).toEqual({ proof: terminalProof(invite, "host") });
    let n = 0;
    await run({
      socket,
      read,
      authenticate: () => writeTerminalLine(socket, { proof: terminalProof(invite, "terminal") }),
      call: async (call) => {
        writeTerminalLine(socket, { n: ++n, call });
        const reply = terminalReplySchema.parse(await read());
        if (reply.type === "error") throw reply.error;
        if (reply.type !== "result") throw Error("Expected result");
        return reply.value;
      },
    });
  } finally {
    stop.abort();
    await running;
    await new Promise<void>((done) => server.close(() => done()));
    if (process.platform !== "win32") await rmdir(dirname(address));
  }
}
function fixture() {
  const profile = {
    advanced: { privateValue: "protected-value" } as Record<string, unknown>,
    defaultModel: null,
  };
  const config = {
    name: "Board",
    id: "board",
    plugins: { enabled: ["board"] },
    tools: { disabled: [] as string[] },
    skills: { disabled: [] as string[] },
    agent: { model: null, permission_mode: "ask" },
    advanced: {} as Record<string, unknown>,
  };
  const session = { mode: "ask", advanced: {} as Record<string, unknown> };
  const setMode = vi.fn((_id: string, mode: string) => {
    session.mode = mode;
  });
  const setAdvanced = vi.fn((_id: string, key: string, value: number | null) => {
    session.advanced = mergeAdvanced(session.advanced, { [key]: value });
  });
  const model = "custom:lab/two";
  const id = "ses_00000000000000000000000000";
  const send = vi.fn(() => ({ turnId: "turn" }));
  let subscribed: ((seq: number | undefined, e: SessionEvent) => void) | undefined;
  const project = vi.fn((_owner: unknown, _id: string, e: SessionEvent) =>
    e.type === "message.delta" ? { ...e, text: "masked" } : e,
  );
  const service = {
    setMode,
    setAdvanced,
    create: () => ({ id }),
    get: () => ({
      seq: 0,
      snapshot: {
        ...session,
        title: "Demo",
        items: [],
        turns: [{ recordedUsage: { inputTokens: 123, outputTokens: 24 } }],
        usage: {
          requestViewTokens: 31,
          contextTokens: 40,
          contextWindow: 100,
          inputBudgetTokens: 75,
          estimated: true,
        },
        modelRef: model,
        approvals: [],
        questions: [
          {
            questionId: "q_00000000000000000000000000",
            turnId: "turn",
            callId: "call",
            question: "Which port?",
            choices: ["COM1", "COM2"],
            recommended: null,
            deadline: null,
            outcome: null,
          },
        ],
      },
    }),
    subscribe: (_id: string, _seq: number, onEvent: (seq: number | undefined, e: SessionEvent) => void) => {
      subscribed = onEvent;
      return () => {
        subscribed = undefined;
      };
    },
    send,
    waitIdle: () => Promise.resolve({ stopReason: "end" }),
    stop: vi.fn(),
  };
  const release = vi.fn(async () => {});
  const acquire = vi.fn(async () => ({
    runtime: {
      workbench: {
        getSnapshot: () => ({ config, folder: "board" }),
        listSkills: async () => [
          {
            name: "probe-skill",
            source: "plugin",
            plugin: "board",
            enabled: !config.skills.disabled.includes("probe-skill"),
            description: "Observe",
          },
        ],
        openSkill: async () => ({ content: "Read protected-value" }),
        togglePlugin: async (scope: string, name: string, enabled: boolean) => {
          expect(scope).toBe("board");
          config.plugins.enabled = enabled ? [name] : [];
        },
        toggleSkill: async (scope: string, name: string, enabled: boolean) => {
          expect(scope).toBe("board");
          config.skills.disabled = enabled ? [] : [name];
        },
        getDatabase: () => ({}),
        enabledPlugins: () => ["board"],
        updateConfig: async (
          patch: { advanced?: Record<string, number>; agent?: object; tools?: { disabled: string[] } },
          expected: string,
          _removed: unknown,
          _folders: unknown,
          _embedding: unknown,
          guard: (current: typeof config) => Promise<void>,
        ) => {
          expect(expected).toBe("board");
          await guard(config);
          Object.assign(config.agent, patch.agent);
          if (patch.tools) config.tools = patch.tools;
          if (patch.advanced) config.advanced = mergeAdvanced(config.advanced, patch.advanced);
        },
      },
      sessions: {
        capabilities: () => [
          { name: "read", description: "Read file" },
          ...(config.plugins.enabled.includes("kicad-layout")
            ? [{ name: "apply_candidate", reason: "readOnly" }]
            : []),
        ],
        run: (op: (s: typeof service) => unknown) => op(service),
      },
    },
    release,
  }));
  const host = {
    settings: {
      get: () => ({ settings: profile }),
      update: async (patch: { advanced?: Record<string, number>; terminalStatus?: TerminalPreferences }) => {
        if (patch.advanced) profile.advanced = mergeAdvanced(profile.advanced, patch.advanced);
        if (patch.terminalStatus) Object.assign(profile, patch);
      },
    },
    pluginsChanged: vi.fn(),
    pluginListings: {
      list: async () => [
        { id: "board", issues: [], irreversible: [{ match: "erase" }] },
        { id: "board", issues: [], tier: "trial", irreversible: [{ match: "skip" }] },
      ],
    },
    acquire,
    project,
    credentials: {
      containsSecret: (v: string) => JSON.stringify(v).includes("protected-value"),
      sanitize: (value: unknown) => value,
      scrub: (v: string) => v.replaceAll("protected-value", "***"),
    },
    gateway: () => ({
      api: { capabilities: () => ({ input: ["text"] }) },
      modelReference: () => model,
      models: (provider: string) => ({
        models: ["one", "two"].map((id) => ({ id, reference: `${provider}/${id}` })),
      }),
    }),
    providers: {
      list: async () => ({
        openai: { configured: false },
        chatgpt: { id: "chatgpt" },
        custom: [{ id: "custom:lab", enabledModels: ["two"], configured: true }],
      }),
    },
    auth: () => ({ status: async () => ({ connected: false }) }),
  } as unknown as Parameters<typeof connectProfileTerminal>[1];
  return {
    host,
    config,
    session,
    setMode,
    setAdvanced,
    send,
    release,
    acquire,
    id,
    model,
    emit: () => subscribed?.(3, { type: "message.delta", messageId: "message", text: "protected-value" }),
  };
}
it("reports status from the bound session and never prepares a model to inspect it", async () => {
  const { host, model } = fixture();
  const gateway = host.gateway();
  const prepare = vi.fn(async () => {});
  gateway.api.prepareModel = prepare;
  host.gateway = () => gateway;
  expect(terminalCallSchema.safeParse({ op: "status" }).success).toBe(true);
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    prepare.mockClear();
    expect(await call({ op: "status" })).toMatchObject({
      model,
      mode: "ask",
      workbench: "Board",
      reasoning: null,
      layouts: {},
      turns: 1,
      tools: 0,
      usage: { tokens: 31, window: 100, budget: 75, estimated: true, input: 123, output: 24 },
    });
    expect(prepare).not.toHaveBeenCalled();
  });
});
it("isolates layout changes, detects stale saves and restores inherited layouts", async () => {
  const { host, config } = fixture();
  const before = structuredClone(config);
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    const read = async () => terminalStatusSchema.parse(await call({ op: "status" })).layouts;
    const expected: TerminalLayouts = {};
    const layout = { preset: "custom", fields: ["mode"] } as const;
    for (const scope of ["profile", "workbench", "session"] as const) {
      const update = {
        op: "setLayout" as const,
        scope,
        expected,
        layout: { ...layout, fields: [...layout.fields] },
      };
      await call(update);
      await expect(call(update)).rejects.toMatchObject({ code: "CONFLICT" });
      expected[scope] = update.layout;
      expect(await read()).toEqual(expected);
      expect(statusLayout(await read()).origin).toBe(scope);
    }
    for (const scope of ["session", "workbench", "profile"] as const) {
      await call({ op: "setLayout", scope, expected, layout: null });
      delete expected[scope];
      expect(await read()).toEqual(expected);
    }
    expect(statusLayout(await read()).origin).toBe("default");
  });
  expect(config).toEqual(before);
});
it("projects only allowed keys and applies override, reset and default changes to the bound owner", async () => {
  const { host, config, session, setAdvanced, setMode, id, model } = fixture();
  const scopes = ["profile", "workbench", "session"] as const;
  expect(terminalCallSchema.safeParse({ op: "settings", scope: "workbench" }).success).toBe(true);
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    const row = async (scope: (typeof scopes)[number], key: string) => {
      const rows = terminalRowsSchema.parse(await call({ op: "settings", scope }));
      expect(JSON.stringify(rows)).not.toContain("protected-value");
      const item = rows.find((r) => r.key === key);
      if (!item) throw Error(key);
      return item;
    };
    const key = "toolCallsPerTurn";
    for (const [i, scope] of scopes.entries()) {
      const expected = await row(scope, key);
      await call({ op: "setSetting", scope, expected, value: 40 + i });
      expect(await row(scope, key)).toMatchObject({ value: 40 + i, origin: scope });
      await expect(call({ op: "setSetting", scope, expected, value: 50 })).rejects.toMatchObject({
        code: "CONFLICT",
      });
    }
    expect(setAdvanced).toHaveBeenCalledWith(id, key, 42);
    await call({ op: "setSetting", scope: "session", expected: await row("session", key), value: null });
    expect(await row("session", key)).toMatchObject({ value: 41, origin: "workbench" });
    await expect(
      call({
        op: "setSetting",
        scope: "workbench",
        expected: await row("session", "autoCompaction"),
        value: false,
      }),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      call({ op: "setSetting", scope: "workbench", expected: await row("workbench", key), value: 501 }),
    ).rejects.toMatchObject({ code: "INVALID" });
    expect(config.advanced[key]).toBe(41);
    await call({
      op: "setSetting",
      scope: "workbench",
      expected: await row("workbench", "defaultModel"),
      value: model,
    });
    expect(config.agent.model).toBe(model);
    await call({
      op: "setSetting",
      scope: "workbench",
      expected: await row("workbench", "defaultModel"),
      value: null,
    });
    expect(config.agent.model).toBeNull();
    for (const scope of ["workbench", "session"] as const) {
      const expected = await row(scope, "permissions");
      await expect(call({ op: "setSetting", scope, expected, value: "bypass" })).rejects.toMatchObject({
        code: "DENIED",
      });
      await call({ op: "setSetting", scope, expected, value: "read-only" });
      if (scope === "workbench") expect(session.mode).toBe("ask");
    }
    expect(setMode).toHaveBeenCalledWith(id, "read-only", false);
    expect(config.agent.permission_mode).toBe("read-only");
    const review = (await call({ op: "bypassRules" })) as { rules: string[]; token: string };
    expect(review.rules).toEqual(["board: erase"]);
    config.plugins.enabled = [];
    await expect(
      call({
        op: "setSetting",
        scope: "workbench",
        expected: await row("workbench", "permissions"),
        value: "bypass",
        confirmation: review.token,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(config.agent.permission_mode).toBe("read-only");
    const expected = await row("session", "permissions");
    const list = host.pluginListings.list;
    host.pluginListings.list = async () => {
      session.mode = "ask";
      return list();
    };
    await expect(
      call({ op: "setSetting", scope: "session", expected, value: "bypass", confirmation: review.token }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(session.mode).toBe("ask");
    await call({
      op: "setSetting",
      scope: "session",
      expected: await row("session", "permissions"),
      value: "bypass",
      confirmation: review.token,
    });
    expect(setMode).toHaveBeenLastCalledWith(id, "bypass", true);
  });
});
it("rejects an unauthenticated terminal before touching a workbench", async () => {
  const { host, acquire } = fixture();
  await connection(host, async ({ socket }) => {
    const closed = new Promise<void>((done) => socket.once("close", () => done()));
    writeTerminalLine(socket, { proof: "incorrect" });
    await closed;
  });
  expect(acquire).not.toHaveBeenCalled();
});
it("binds two turns, provider choices and a single release to the authenticated session", async () => {
  const { host, send, release, id, model } = fixture();
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await expect(call({ op: "models" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await call({ op: "open", folder: "board", subscription: false })).toEqual({ id, model });
    expect(await call({ op: "models" })).toEqual([model]);
    for (const text of ["first", "second"])
      expect(await call({ op: "send", text })).toEqual({ stopReason: "end" });
    await expect(call({ op: "send", text: "contains protected-value" })).rejects.toMatchObject({
      code: "INVALID",
    });
    await expect(call({ op: "open", folder: "other", subscription: false })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
  expect(send.mock.calls).toEqual([
    [id, "first", { requireIdle: true }],
    [id, "second", { requireIdle: true }],
  ]);
  expect(release).toHaveBeenCalledTimes(1);
});

it("projects events through the workbench owner before delivery and rejects a request naming another session", async () => {
  const { host, emit } = fixture();
  await connection(host, async ({ authenticate, call, read, socket }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    emit();
    expect(await read()).toEqual({
      type: "event",
      seq: 3,
      event: { type: "message.delta", messageId: "message", text: "masked" },
    });
    const closed = new Promise<void>((done) => socket.once("close", () => done()));
    writeTerminalLine(socket, { n: 2, call: { op: "send", text: "hello", session: "other" } });
    await closed;
  });
});

it("restores an unresolved question when attaching to an existing session", async () => {
  const { host, id, model } = fixture();
  await connection(host, async ({ authenticate, read, socket }) => {
    authenticate();
    writeTerminalLine(socket, {
      n: 1,
      call: { op: "open", folder: "board", subscription: false, session: id },
    });
    expect(await read()).toMatchObject({
      type: "event",
      event: { type: "question.requested", question: { question: "Which port?" } },
    });
    expect(await read()).toEqual({ type: "result", n: 1, value: { id, model } });
  });
});

it("binds capability edits and explicit skill reads to the authenticated workbench", async () => {
  const { host, config } = fixture();
  host.pluginListings.list = async () => [
    { id: "board", issues: [], source: "folder" },
    { id: "bad", issues: [{ code: "changed" }] },
  ];
  expect(terminalCallSchema.safeParse({ op: "capabilities", kind: "plugins" }).success).toBe(true);
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    const rows = async (kind: "plugins" | "skills" | "tools") =>
      terminalCapabilitiesSchema.parse(await call({ op: "capabilities", kind }));
    const [skill] = await rows("skills");
    if (!skill) throw Error();
    expect(skill.plugin).toBe("board");
    expect(JSON.stringify(skill)).not.toContain("protected-value");
    expect(await call({ op: "showSkill", name: skill.name, revision: skill.revision })).toBe("Read ***");
    for (const [kind, name] of [
      ["skills", "probe-skill"],
      ["tools", "read"],
      ["plugins", "board"],
    ] as const) {
      const item = (await rows(kind)).find((x) => x.name === name);
      if (!item) throw Error(name);
      const action = { op: "setCapability", kind, name, enabled: false, revision: item.revision } as const;
      await call(action);
      expect((await rows(kind)).find((x) => x.name === name)?.enabled).toBe(false);
      await expect(call(action)).rejects.toMatchObject({ code: "CONFLICT" });
    }
    const bad = (await rows("plugins")).find((x) => x.name === "bad");
    if (!bad) throw Error();
    await expect(
      call({ op: "setCapability", kind: "plugins", name: bad.name, enabled: true, revision: bad.revision }),
    ).rejects.toMatchObject({ code: "DENIED" });
    await expect(
      call({ op: "setCapability", kind: "tools", name: "unknown", enabled: true, revision: bad.revision }),
    ).rejects.toMatchObject({ code: "INVALID" });
    expect(config.plugins.enabled).toEqual([]);
    expect(config.tools.disabled).toEqual(["read"]);
  });
});

it("reports plugin setup gaps on inspection without exposing credential references", async () => {
  const { host } = fixture();
  const manifest = pluginManifestSchema.parse({
    format: 1,
    id: "board",
    version: "1.0.0",
    name: "Board",
    summary: "Sample",
    description: "Sample",
    ecosystem: "general",
    platforms: ["linux-x64"],
    programs: {
      echo: {
        install: { find: { linux: ["/usr/bin/echo"] }, hint: "Install echo." },
        version: { args: ["--version"], match: "(.*)" },
      },
    },
    settings: {
      broker: { kind: "secret", scope: "mqtt", description: "Broker" },
      file: { kind: "workbench-file", path: "lab.json", description: "Config" },
    },
  });
  host.pluginListings.list = async () => [{ id: "board", issues: [], source: "folder", manifest }];
  const statuses = vi.fn(async () => [{ name: "echo", kind: "find" as const, state: "missing" as const }]);
  host.pluginPrograms = statuses;
  host.pluginSettingStates = async () => [
    { name: "broker", kind: "secret", state: "stored", refs: ["private-ref"] },
    { name: "file", kind: "workbench-file", state: "missing" },
  ];
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    await call({ op: "capabilities", kind: "plugins" });
    expect(statuses).not.toHaveBeenCalled();
    const rows = terminalCapabilitiesSchema.parse(
      await call({ op: "capabilities", kind: "plugins", name: "board" }),
    );
    expect(statuses).toHaveBeenCalledWith("board", "board");
    expect(rows[0]).toMatchObject({ needs: ["file"], missing: ["echo"] });
    expect(JSON.stringify(rows)).not.toContain("private-ref");
  });
});

it("keeps core ownership and active plugin restrictions when installed plugins declare the same tool", async () => {
  const { host, config } = fixture();
  config.plugins.enabled = ["kicad-layout"];
  host.pluginListings.list = async () =>
    ["freecad", "kicad-layout", "shadow"].map((id) => ({
      id,
      issues: [],
      tier: id === "shadow" ? "local" : "official",
      manifest: pluginManifestSchema.parse({
        format: 1,
        id,
        version: "1.0.0",
        name: id,
        summary: "Sample",
        description: "Sample",
        ecosystem: "general",
        platforms: ["linux-x64"],
        tools: { module: "dist/tools.mjs", names: [id === "shadow" ? "read" : "apply_candidate"] },
      }),
    }));
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    const rows = terminalCapabilitiesSchema.parse(await call({ op: "capabilities", kind: "tools" }));
    expect(rows.find((t) => t.name === "apply_candidate")).toMatchObject({
      source: "plugin",
      plugin: "kicad-layout",
      reason: "readOnly",
    });
    expect(rows.find((t) => t.name === "read")).toMatchObject({ source: "core", description: "Read file" });
  });
});
