import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, rmdir, symlink, writeFile } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  terminalAddress,
  terminalLines,
  terminalPromise,
  terminalProof,
  writeTerminalLine,
} from "@vera/core";
import {
  defaultSettings,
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
  veraError,
} from "@vera/shared";
import { expect, it, vi } from "vitest";
import { PartsAccessService } from "./parts-access.js";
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
function fixture(folder = "board") {
  const profile = {
    ...defaultSettings(randomUUID()),
    language: "en",
    notifications: { approvalRequests: true, turnCompletion: "always", questionRequests: true, sound: "off" },
    updates: { mode: "notify", channel: "latest" },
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
    compactNow: vi.fn(async (_id: string, why: (reason: string) => void) => {
      why("tail");
      return "unavailable";
    }),
    exportSession: () => ({
      schemaVersion: 1,
      session: {
        id,
        title: "protected-value",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        modelRef: model,
        mode: "ask",
        archived: false,
        status: "idle",
      },
      events: [],
    }),
    setMode,
    setAdvanced,
    rename: vi.fn(),
    setArchived: vi.fn(),
    list: () => [{ id, title: "Demo", archived: false }],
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
        getSnapshot: () => ({ config, folder }),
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
      update: async (patch: {
        language?: string;
        advanced?: Record<string, number>;
        terminalStatus?: TerminalPreferences;
      }) => {
        if (patch.language) profile.language = patch.language;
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
    service,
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
it("routes web edits to the bound workbench and cancels its test on disconnect", async () => {
  const get = { op: "web", request: { action: "get" } } as const;
  expect(terminalCallSchema.safeParse(get).success).toBe(true);
  const { host, config } = fixture();
  const save = vi.fn().mockResolvedValue({ status: "saved" });
  const pending = terminalPromise<unknown>();
  const test = vi.fn(() => pending.promise);
  const cancelTest = vi.fn(() => pending.resolve({ status: "cancelled", durationMs: 0 }));
  Object.assign(host, { webAccess: { revision: 1, save, test, cancelTest } });
  const lease = await host.acquire("board");
  host.acquire = async () => lease;
  const update = vi.spyOn(lease.runtime.workbench, "updateConfig");
  await connection(host, async ({ authenticate, call, socket }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    const web = { provider: "exa", authentication: "anonymous", enabled: false } as const;
    const expected = { revision: 1, workbench: config.id, app: false, bench: false };
    await call({ op: "web", request: { action: "save", expected, web, bench: true, app: true } });
    expect(save).toHaveBeenCalledOnce();
    expect(update.mock.calls[0]?.slice(0, 2)).toEqual([{ interactive_browser: true }, config.id]);
    writeTerminalLine(socket, {
      n: 3,
      call: {
        op: "web",
        request: {
          action: "test",
          options: { testId: randomUUID(), provider: "exa", authentication: "anonymous" },
        },
      },
    });
    await vi.waitFor(() => expect(test).toHaveBeenCalledOnce());
  });
  expect(cancelTest).toHaveBeenCalledOnce();
});
it("reviews a local transcript once, refreshes resources and binds only the imported history", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-import-"));
  const { host, service, id, setMode, send } = fixture(root);
  host.userData = join(root, "profile");
  const path = join(root, "chat.json");
  const imported = "ses_00000000000000000000000001";
  const importTranscript = vi.fn(() => ({ id: imported, modelRef: null }));
  const snapshot = service.get().snapshot;
  snapshot.questions = [];
  Object.assign(service, {
    importTranscript,
    get: (selected: string) => ({
      seq: 1,
      snapshot: {
        ...snapshot,
        items: [{ kind: "user", id: "m", text: selected === id ? "old" : "protected-value" }],
      },
    }),
  });
  const lease = await host.acquire(root);
  const reload = vi.fn().mockResolvedValue(lease.runtime.workbench.getSnapshot().config);
  lease.runtime.workbench.readConfig = reload;
  host.acquire = async () => lease;
  const listing = vi.spyOn(host.pluginListings, "list");
  const data = {
    ...service.exportSession(),
    events: [
      { type: "message.user", messageId: "u", text: "Import" },
      { type: "tool.started", callId: "c", name: "read", args: { path: "not-followed" } },
      { type: "message.done", messageId: "a", text: "Reply", citations: [] },
    ].map((event, index) => ({ seq: index + 1, createdAt: null, event })),
  };
  try {
    await mkdir(host.userData);
    await writeFile(path, JSON.stringify(data));
    await connection(host, async ({ authenticate, call, socket, read }) => {
      authenticate();
      expect(await call({ op: "open", folder: root, session: id, subscription: false })).toMatchObject({
        history: [{ role: "user", text: "old" }],
      });
      expect(await call({ op: "reload" })).toEqual({ skills: 1, plugins: 2 });
      expect(reload).toHaveBeenCalledOnce();
      expect(listing).toHaveBeenCalledWith(root, true);
      expect(setMode).not.toHaveBeenCalled();
      const review = async (file = path) =>
        (await call({ op: "reviewImport", path: file })) as { token: string };
      const protectedPath = join(host.userData, "secret.json");
      await writeFile(protectedPath, JSON.stringify(data));
      await expect(review(protectedPath)).rejects.toMatchObject({ code: "DENIED" });
      const bad = join(root, "bad.json");
      await writeFile(bad, "{}");
      await expect(review(bad)).rejects.toMatchObject({ code: "INVALID" });
      await writeFile(bad, Buffer.alloc(8 * 1024 * 1024 + 1));
      await expect(review(bad)).rejects.toMatchObject({ code: "INVALID" });
      const first = await review();
      expect(first).toMatchObject({ count: 2, title: "***" });
      data.session.mode = "bypass";
      await writeFile(path, JSON.stringify(data));
      await expect(call({ op: "import", token: first.token })).rejects.toMatchObject({ code: "CONFLICT" });
      expect(importTranscript).not.toHaveBeenCalled();
      const second = await review();
      writeTerminalLine(socket, { n: 9, call: { op: "import", token: second.token } });
      expect(await read()).toMatchObject({
        type: "binding",
        id: imported,
        history: [{ role: "user", text: "***" }],
      });
      expect(await read()).toMatchObject({ type: "result", n: 9 });
      expect(importTranscript).toHaveBeenCalledWith(id, "***", [
        { role: "user", text: "Import" },
        { role: "assistant", text: "Reply" },
      ]);
      writeTerminalLine(socket, { n: 10, call: { op: "import", token: second.token } });
      expect(await read()).toMatchObject({ type: "error", n: 10, error: { code: "CONFLICT" } });
      expect(importTranscript).toHaveBeenCalledOnce();
      expect(send).not.toHaveBeenCalled();
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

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
    const agent = await row("profile", "maskAgent");
    await expect(
      call({ op: "setSetting", scope: "profile", expected: agent, value: false }),
    ).rejects.toMatchObject({ code: "DENIED" });
    await expect(
      call({
        op: "setSetting",
        scope: "profile",
        expected: await row("profile", "shell"),
        value: "bad\npath",
      }),
    ).rejects.toMatchObject({ code: "INVALID" });
    const language = await row("profile", "language");
    const change = { op: "setSetting", scope: "profile", expected: language, value: "ro" } as const;
    await expect(call({ ...change, scope: "session" })).rejects.toMatchObject({ code: "INVALID" });
    await expect(call({ ...change, value: "unknown" })).rejects.toMatchObject({ code: "INVALID" });
    await call(change);
    await expect(call(change)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await row("profile", "language")).toMatchObject({ value: "ro" });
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

it("binds setup confirmation to the reviewed local, catalog or workbench package", async () => {
  const { host, config } = fixture();
  const sha256 = "a".repeat(64);
  const manifest = {
    id: "meter",
    version: "1.0.0",
    programs: { echo: { install: { find: {} } } },
    settings: { token: { kind: "secret", scope: "wokwi", description: "CI key" } },
  };
  const review = { manifest, sha256, path: "/fixture", issues: [] };
  const install = vi.fn(async () => ({ id: "meter" }));
  const trustScoped = vi.fn(async () => ({ id: "meter" }));
  const catalogInstall = vi.fn(async () => ({ id: "meter" }));
  const catalogReview = vi.fn(async () => ({
    review,
    source: "https://fixture.invalid/meter.zip",
    tier: "official",
  }));
  const scoped = {
    reviewScoped: vi.fn(async () => review),
    trustScoped,
    load: vi.fn(async () => ({ manifest, folder: "/fixture/meter", record: { sha256: review.sha256 } })),
  };
  const forWorkbench = vi.fn(() => scoped);
  const provisionPlugin = vi.fn(async (store: { load: (id: string) => Promise<unknown> }) => {
    await store.load("meter");
    return [{ name: "echo", state: "missing", kind: "find", hint: "Find Node" }];
  });
  const save = vi.fn(async () => ({ status: "saved" }));
  Object.assign(host, {
    plugins: { review: vi.fn(async () => review), install, forWorkbench },
    catalog: {
      review: catalogReview,
      install: catalogInstall,
    },
    provisionPlugin,
    pluginCredentials: { wokwi: { save } },
    pluginSettingStates: async () => [{ name: "token", kind: "secret", state: "stored", refs: ["lab"] }],
  });
  Object.assign(host.credentials, { secureStorage: true, registerSecret: vi.fn() });
  const initial = {
    op: "pluginSetup",
    request: { action: "review", source: "local", target: "/fixture" },
  } as const;
  expect(terminalCallSchema.safeParse(initial).success).toBe(true);
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    const apply = (token: string) => call({ op: "pluginSetup", request: { action: "apply", token } });
    const stale = (await call(initial)) as { token: string };
    review.sha256 = "b".repeat(64);
    await expect(apply(stale.token)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(install).not.toHaveBeenCalled();
    review.sha256 = sha256;
    // The terminal learns why a catalog action failed; any other message key stays in the app.
    const catalog = {
      op: "pluginSetup",
      request: { action: "review", source: "catalog", target: "meter" },
    } as const;
    catalogReview.mockRejectedValueOnce({ code: "CONFLICT", messageKey: "plugins.catalogError.downgrade" });
    await expect(call(catalog)).rejects.toEqual({
      code: "CONFLICT",
      messageKey: "plugins.catalogError.downgrade",
    });
    catalogReview.mockRejectedValueOnce({ code: "INVALID", messageKey: "plugins.detail.internal" });
    await expect(call(catalog)).rejects.toEqual({ code: "INVALID", messageKey: "errors.INVALID" });
    for (const [source, target] of [
      ["local", "/fixture"],
      ["local", "/fixture.zip"],
      ["catalog", "meter"],
      ["trust", "meter"],
      ["provision", "meter"],
    ] as const) {
      const data = (await call({ op: "pluginSetup", request: { action: "review", source, target } })) as {
        token: string;
      };
      const result = await apply(data.token);
      if (source === "provision") expect(JSON.stringify(result)).toContain("Find Node");
      await expect(apply(data.token)).rejects.toMatchObject({ code: "CONFLICT" });
    }
    expect(install.mock.calls).toEqual([
      ["/fixture", sha256],
      ["/fixture.zip", sha256],
    ]);
    expect(catalogInstall).toHaveBeenCalledWith("meter", sha256);
    expect(forWorkbench).toHaveBeenCalledWith("board");
    expect(trustScoped).toHaveBeenCalledWith("meter", sha256);
    expect(provisionPlugin).toHaveBeenCalledTimes(1);
    const changed = (await call({
      op: "pluginSetup",
      request: { action: "review", source: "provision", target: "meter" },
    })) as { token: string };
    review.sha256 = "c".repeat(64);
    await expect(apply(changed.token)).rejects.toMatchObject({ code: "CONFLICT" });
    review.sha256 = sha256;
    expect(config.plugins.enabled).toEqual(["board"]);
    const input = {
      action: "credential",
      id: "meter",
      name: "token",
      scope: "wokwi",
      sha256,
      ref: "lab",
      secret: "NEVER-RENDER",
    } as const;
    await expect(call({ op: "pluginSetup", request: { ...input, name: "unknown" } })).rejects.toMatchObject({
      code: "INVALID",
    });
    expect(save).not.toHaveBeenCalled();
    Object.assign(host.credentials, { secureStorage: false });
    const value = await call({ op: "pluginSetup", request: input });
    expect(value).toMatchObject({ secure: false, states: [{ state: "stored", refs: ["lab"] }] });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ storageConsent: false }));
    expect(JSON.stringify(value)).not.toContain(input.secret);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ ref: "lab", token: input.secret }));
  });
});

it("saves a terminal supplier key without replacing Desktop supplier preferences", async () => {
  const update = vi.fn();
  const modify = vi.fn();
  const service = new PartsAccessService({
    settings: { get: () => ({ settings: {} }), update },
    credentials: { secureStorage: true, registerSecret: vi.fn(), checkpoint: async () => vi.fn(), modify },
    createProvider: () => ({ revoke: vi.fn() }),
    changed: vi.fn(),
  } as unknown as ConstructorParameters<typeof PartsAccessService>[0]);
  await expect(service.saveKey("digikey", { secret: "marker" })).rejects.toMatchObject({ code: "INVALID" });
  expect(modify).not.toHaveBeenCalled();
  await service.saveKey("digikey", { id: "client", secret: "marker" });
  expect(modify).toHaveBeenCalledWith("parts:digikey", expect.any(Function), { storageConsent: false });
  expect(update).not.toHaveBeenCalled();
});

it("opens a fresh profile for onboarding, and keeps the current choice on a failed connection test", async () => {
  const { host, id, service } = fixture();
  const gateway = host.gateway();
  gateway.modelReference = () => {
    throw { code: "INVALID", messageKey: "provider.noModel" };
  };
  gateway.test = vi.fn().mockRejectedValue(veraError("OFFLINE"));
  host.gateway = () => gateway;
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    expect(await call({ op: "open", folder: "board", subscription: false })).toEqual({ id, model: "" });
    await expect(call({ op: "providers", request: { action: "test", id: "openai" } })).rejects.toMatchObject({
      code: "OFFLINE",
    });
    expect(service.get().snapshot.modelRef).toBe("custom:lab/two");
  });
});
it("preserves the original lease on a blocked switch and confines rename, resume and archive", async () => {
  const { host, service, id, release } = fixture();
  expect(terminalCallSchema.safeParse({ op: "navigate" }).success).toBe(true);
  expect(terminalCallSchema.safeParse({ op: "rename", title: " " }).success).toBe(false);
  const snapshot = service.get().snapshot;
  service.get = () => ({ seq: 0, snapshot });
  await connection(host, async ({ authenticate, call, socket, read }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    await expect(call({ op: "navigate", folder: "other" })).rejects.toMatchObject({ code: "BUSY" });
    expect(release).not.toHaveBeenCalled();
    snapshot.questions = [];
    await call({ op: "rename", title: "Own board" });
    expect(service.rename).toHaveBeenCalledWith(id, "Own board");
    expect(await call({ op: "sessions" })).toEqual([{ id, title: "Demo" }]);
    await call({ op: "archive" });
    expect(service.setArchived).toHaveBeenCalledWith(id, true);
    writeTerminalLine(socket, { n: 6, call: { op: "navigate", folder: "other" } });
    expect(await read()).toMatchObject({ type: "binding", id });
    expect(await read()).toMatchObject({ type: "result", n: 6 });
    expect(release).toHaveBeenCalledTimes(1);
  });
});
it("saves selected models through provider settings without plaintext consent or hints", async () => {
  const { host } = fixture();
  expect(terminalCallSchema.safeParse({ op: "providers", request: { action: "list" } }).success).toBe(true);
  host.providers.save = vi.fn().mockResolvedValue({ status: "saved" });
  host.providers.remove = vi.fn().mockResolvedValue({});
  host.providers.enableModels = vi.fn().mockResolvedValue({});
  const gateway = host.gateway();
  host.gateway = () => gateway;
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    await call({
      op: "providers",
      request: { action: "save", value: { provider: "openai", apiKey: "synthetic", model: "first" } },
    });
    expect(host.providers.save).toHaveBeenCalledWith(expect.objectContaining({ storageConsent: false }), {
      bindKeyToEndpoint: true,
    });
    await call({ op: "providers", request: { action: "enable", id: "custom:lab", models: ["two"] } });
    expect(host.providers.enableModels).toHaveBeenCalledWith({
      providers: [{ id: "custom:lab", models: ["two"] }],
    });
    await call({ op: "providers", request: { action: "remove", id: "openai" } });
    expect(host.providers.remove).toHaveBeenCalledWith({ id: "openai" });
  });
});

it("keeps an inherited model on a cancelled manual login", async () => {
  const { host, service, id, model } = fixture();
  const auth = host.auth();
  auth.login = vi.fn().mockResolvedValue({ state: "manual", promptId: "pending", connected: false });
  auth.cancel = vi.fn().mockResolvedValue({});
  host.auth = () => auth;
  const snapshot = service.get().snapshot;
  Object.assign(snapshot, { modelRef: null, questions: [] });
  service.get = () => ({ seq: 0, snapshot });
  const setModel = vi.fn();
  Object.assign(service, { setModel });
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await expect(call({ op: "open", folder: "board", session: id, subscription: false })).resolves.toEqual({
      id,
      model,
    });
    await expect(call({ op: "providers", request: { action: "login" } })).resolves.toEqual({
      prompt: "pending",
    });
    await call({ op: "providers", request: { action: "cancel" } });
    expect(auth.cancel).toHaveBeenCalledOnce();
    expect(setModel).not.toHaveBeenCalled();
  });
});

it("retains the original session while a Desktop turn runs without a pending decision", async () => {
  const { host, service, id, release, acquire } = fixture();
  const snapshot = service.get().snapshot;
  Object.assign(snapshot, { activeTurnId: "running", questions: [] });
  service.get = () => ({ seq: 0, snapshot });
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    await expect(call({ op: "navigate", folder: "other" })).rejects.toMatchObject({ code: "BUSY" });
    expect(acquire).toHaveBeenCalledOnce();
    expect(release).not.toHaveBeenCalled();
    await call({ op: "rename", title: "Original" });
    expect(service.rename).toHaveBeenCalledWith(id, "Original");
  });
});

it("applies the first profile default only after delayed browser login", async () => {
  const { host, service, id, model } = fixture();
  const auth = host.auth();
  auth.login = vi.fn().mockResolvedValue({ state: "manual", promptId: "pending", connected: false });
  auth.status = vi.fn().mockResolvedValue({ state: "idle", connected: true });
  host.auth = () => auth;
  const snapshot = service.get().snapshot;
  Object.assign(snapshot, { modelRef: null, questions: [] });
  service.get = () => ({ seq: 0, snapshot });
  const setModel = vi.fn();
  Object.assign(service, { setModel });
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await expect(call({ op: "open", folder: "board", session: id, subscription: false })).resolves.toEqual({
      id,
      model,
    });
    await expect(call({ op: "providers", request: { action: "login" } })).resolves.toEqual({
      prompt: "pending",
    });
    expect(setModel).not.toHaveBeenCalled();
    await call({ op: "providers", request: { action: "wait" } });
    expect(setModel).toHaveBeenCalledWith(id, model);
  });
});

it("retains the original session when opening another folder fails", async () => {
  const { host, service, id, release, acquire } = fixture();
  const snapshot = service.get().snapshot;
  snapshot.questions = [];
  service.get = () => ({ seq: 0, snapshot });
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    acquire.mockRejectedValueOnce(veraError("NOT_FOUND"));
    await expect(call({ op: "navigate", folder: "missing" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(release).not.toHaveBeenCalled();
    await call({ op: "rename", title: "Original" });
    expect(service.rename).toHaveBeenCalledWith(id, "Original");
  });
});
it("binds compaction to the leased session and reports the actual reason", async () => {
  const { host, service, id } = fixture();
  expect(terminalCallSchema.safeParse({ op: "compact" }).success).toBe(true);
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    expect(await call({ op: "compact" })).toEqual({ status: "unavailable", reason: "tail" });
    expect(service.compactNow).toHaveBeenCalledWith(id, expect.any(Function));
    const gateway = host.gateway();
    host.gateway = () =>
      Object.assign(gateway, {
        modelReference: () => {
          throw { messageKey: "provider.noModel" };
        },
      });
    expect(await call({ op: "compact" })).toEqual({ status: "unavailable", reason: "model" });
    expect(service.compactNow).toHaveBeenCalledTimes(1);
  });
});

it("validates the live masking choice and writes only new local session exports", async () => {
  expect(terminalCallSchema.safeParse({ op: "exportOptions" }).success).toBe(true);
  const root = await mkdtemp(join(tmpdir(), "vera-terminal-export-"));
  try {
    const { host } = fixture(root);
    const profile = join(root, "profile");
    await mkdir(profile);
    await mkdir(join(root, ".vera"));
    await symlink(join(root, ".vera"), join(root, "alias"), "junction");
    let masking = true;
    Object.assign(host, { userData: profile, maskExports: () => masking });
    await connection(host, async ({ authenticate, call }) => {
      authenticate();
      await call({ op: "open", folder: root, subscription: false });
      expect(await call({ op: "exportOptions" })).toEqual({ masking: true });
      const path = join(root, "safe.json");
      const save = (dest: string, mask = true) =>
        call({ op: "export", format: "json", path: dest, masking: mask });
      masking = false;
      await expect(save(path)).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
      await save(path, false);
      expect(await readFile(path, "utf8")).toContain("protected-value");
      masking = true;
      await expect(save(path)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await readFile(path, "utf8")).toContain("protected-value");
      for (const folder of [profile, join(root, ".vera"), join(root, "alias"), "relative"]) {
        await expect(save(join(folder, "refuse.json"))).rejects.toMatchObject({ code: "DENIED" });
      }
      await save(join(root, "masked.json"));
      const content = await readFile(join(root, "masked.json"), "utf8");
      expect(content).not.toContain("protected-value");
      expect(JSON.parse(content).session.title).toBe("***");
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("refuses a request over the pending limit without closing the terminal or its turn", async () => {
  const { host } = fixture();
  const feed = terminalPromise<string | null>();
  Object.assign(host, { update: () => feed.promise });
  await connection(host, async ({ authenticate, call, read, socket }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    const closed = vi.fn();
    socket.once("close", closed);
    for (let n = 2; n <= 33; n++) writeTerminalLine(socket, { n, call: { op: "update" } });
    writeTerminalLine(socket, { n: 34, call: { op: "status" } });
    expect(await read()).toEqual({ type: "error", n: 34, error: veraError("BUSY") });
    feed.resolve("9.0.0");
    for (let n = 2; n <= 33; n++) expect(await read()).toEqual({ type: "result", n, value: "9.0.0" });
    writeTerminalLine(socket, { n: 35, call: { op: "models" } });
    expect(await read()).toMatchObject({ type: "result", n: 35 });
    expect(closed).not.toHaveBeenCalled();
  });
});

it("answers an over-long prompt with an error and keeps the connection", async () => {
  const { host, send } = fixture();
  await connection(host, async ({ authenticate, call, read, socket }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    const closed = vi.fn();
    socket.once("close", closed);
    writeTerminalLine(socket, { n: 2, call: { op: "send", text: "x".repeat(1_000_001) } });
    expect(await read()).toEqual({
      type: "error",
      n: 2,
      error: { code: "INVALID", messageKey: "terminal.promptTooLong", params: { limit: 1_000_000 } },
    });
    writeTerminalLine(socket, { n: 3, call: { op: "send", text: "short" } });
    expect(await read()).toEqual({ type: "result", n: 3, value: { stopReason: "end" } });
    expect(closed).not.toHaveBeenCalled();
  });
  expect(send.mock.calls.map((args) => (args as unknown[])[1])).toEqual(["short"]);
});
