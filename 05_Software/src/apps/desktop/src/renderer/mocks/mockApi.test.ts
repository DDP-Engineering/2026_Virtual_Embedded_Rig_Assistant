import type { Request } from "@vera/shared";
import { beforeAll, expect, it, vi } from "vitest";

let createMockApi: typeof import("./mockApi.js").createMockApi;
it.each(["exa", "tavily", "brave"] as const)(
  "browser web test identifies %s without saving a draft key",
  async (provider) => {
    const { api } = createMockApi();
    const request = {
      testId: "1b9dc50c-d87d-484b-88e6-04cb5f7c5a19",
      provider,
      authentication: "api-key" as const,
      apiKey: "owned-browser-test-key",
    };
    expect(await api.invoke("web.access.test", request)).toMatchObject({ provider, status: "pass" });
    expect((await api.invoke("web.access.get", {})).keys[provider].keyConfigured).toBe(false);
  },
);
it("ordinary workbench create/open preserves user notes without creating an example", async () => {
  const { api } = createMockApi();
  const folder = "/mock/user-project";
  const workbench = await api.invoke("workbench.create", { folder, name: "My project" });
  expect(workbench.folder).toBe(folder);
  expect(workbench.config.name).toBe("My project");
  await api.invoke("workbench.pinned.update", { content: "my project notes" });
  await api.invoke("workbench.close", {});
  await api.invoke("workbench.open", { folder });
  expect((await api.invoke("workbench.pinned.get", {})).content).toBe("my project notes");
});
it("mock session activity lists the shown workbench, or nothing while none is open", async () => {
  const { api } = createMockApi();
  expect(await api.invoke("session.activity", {})).toEqual([]);
  const workbench = await api.invoke("workbench.create", { folder: "/mock/activity", name: "Activity" });
  await api.invoke("session.create", { workbenchId: workbench.config.id });
  expect(await api.invoke("session.activity", {})).toEqual([
    {
      workbenchId: workbench.config.id,
      name: "Activity",
      folder: "/mock/activity",
      foreground: true,
      sessions: [],
    },
  ]);
});
it("mock announces session activity when a turn starts, waits for and receives an approval, and ends", async () => {
  const { api } = createMockApi();
  const workbench = await api.invoke("workbench.create", { folder: "/mock/activity-events", name: "Events" });
  await api.invoke("workbench.config.update", { patch: { agent: { permission_mode: "ask" } } });
  const session = await api.invoke("session.create", { workbenchId: workbench.config.id });
  const seen: string[] = [];
  const off = api.subscribe("app", (event) => {
    if (event.type === "session.activity") seen.push(event.type);
  });
  const wait = () => vi.waitFor(() => expect(seen.length).toBeGreaterThan(0));
  await api.invoke("session.send", { sessionId: session.id, text: "edit the notes" });
  await wait();
  await vi.waitFor(async () =>
    expect((await api.invoke("session.activity", {}))[0]?.sessions).toEqual([
      { id: session.id, title: "edit the notes", status: "awaiting_approval" },
    ]),
  );
  seen.length = 0;
  const approval = (await api.invoke("session.get", { sessionId: session.id })).snapshot.approvals[0];
  if (!approval) throw Error("approval missing");
  await api.invoke("session.approval.decide", {
    sessionId: session.id,
    approvalId: approval.approvalId,
    requestSha256: approval.requestSha256,
    decision: "denied",
  });
  await wait();
  await vi.waitFor(async () => expect((await api.invoke("session.activity", {}))[0]?.sessions).toEqual([]));
  expect(seen.length).toBeGreaterThan(1);
  off();
});
it("mock scheduled tasks are saved, run at once and deleted, and announce each change", async () => {
  const { api } = createMockApi(undefined, "chat");
  const listed = await api.invoke("schedule.list", {});
  expect(listed.map(({ runs }) => runs.at(-1)?.result)).toEqual(["completed", "failed", "stopped", "failed"]);
  expect(listed.map(({ enabled, next }) => enabled === (next !== null))).toEqual([true, true, true, true]);
  const changed = vi.fn();
  const off = api.subscribe("app", (event) => event.type === "schedule.changed" && changed());
  const { workbench } = listed[0] ?? {};
  if (!workbench) throw Error("task missing");
  await api.invoke("workbench.open", { folder: workbench.folder });
  const input = {
    name: "Smoke test",
    enabled: true,
    workbench,
    prompt: "Run the smoke test.",
    modelRef: null,
    reasoning: null,
    role: null,
    mode: "bypass" as const,
    when: { kind: "days" as const, time: "08:00", days: [1] },
    runMissed: true,
  };
  await expect(api.invoke("schedule.save", input)).rejects.toMatchObject({ code: "DENIED" });
  const { id } = await api.invoke("schedule.save", { ...input, acknowledged: true });
  await api.invoke("schedule.run", { id });
  const run = async () => (await api.invoke("schedule.list", {})).find((task) => task.id === id)?.runs.at(-1);
  expect(await run()).toMatchObject({ reason: "manual", result: "running", sessionId: expect.any(String) });
  await expect(api.invoke("schedule.run", { id })).rejects.toMatchObject({ code: "BUSY" });
  await vi.waitFor(async () => expect((await run())?.result).toBe("completed"), 4000);
  expect(changed.mock.calls.length).toBeGreaterThan(2);
  await api.invoke("schedule.delete", { id });
  expect(await run()).toBeUndefined();
  const values = (folder: string, workbenchId: string) =>
    api.invoke("schedule.workbench", { folder, workbenchId });
  expect(await values(workbench.folder, workbench.id)).toMatchObject({ mode: "ask", role: "electronics" });
  await expect(values("/mock/moved-board", workbench.id)).rejects.toMatchObject({
    messageKey: "workbench.missing",
  });
  off();
});
it("mock skills create/edit/toggle isolate workbenches and reject stale or read-only mutations", async () => {
  const { api } = createMockApi();
  const wb = await api.invoke("workbench.create", { folder: "C:/mock/skills", name: "Skills" });
  const target = { workbenchId: wb.config.id, source: "workbench" as const, name: "reader" };
  const created = await api.invoke("skills.create", target);
  expect(
    (await api.invoke("skills.list", { workbenchId: wb.config.id })).find((s) => s.name === "reader"),
  ).toMatchObject({
    name: "reader",
    enabled: true,
  });
  await api.invoke("skills.save", { ...target, content: "invalid", sha256: created.sha256 });
  await expect(
    api.invoke("skills.save", { ...target, content: "stale", sha256: created.sha256 }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(
    (await api.invoke("skills.list", { workbenchId: wb.config.id })).find((s) => s.name === "reader")?.error,
  ).toBeTruthy();
  await api.invoke("skills.toggle", { workbenchId: wb.config.id, name: "reader", enabled: false });
  expect(
    (await api.invoke("skills.list", { workbenchId: wb.config.id })).find((s) => s.name === "reader")
      ?.enabled,
  ).toBe(false);
  await api.invoke("workbench.create", { folder: "C:/mock/other-skills", name: "Other" });
  await expect(api.invoke("skills.open", target)).rejects.toMatchObject({ code: "CONFLICT" });
  const readOnly = createMockApi(undefined, "read-only").api;
  const recent = await readOnly.invoke("workbench.recent", {});
  const locked = await readOnly.invoke("workbench.open", { folder: recent[0]?.folder ?? "" });
  const lockedTarget = { workbenchId: locked.config.id, source: "user" as const, name: "reader" };
  expect(await readOnly.invoke("skills.list", { workbenchId: locked.config.id })).toMatchObject([
    { name: "create-plugin", source: "official" },
  ]);
  await expect(readOnly.invoke("skills.create", lockedTarget)).rejects.toMatchObject({ code: "DENIED" });
  await expect(
    readOnly.invoke("skills.toggle", { workbenchId: locked.config.id, name: "reader", enabled: false }),
  ).rejects.toMatchObject({ code: "DENIED" });
});
it("views official instructions without allowing writes or shadowing them with workbench content", async () => {
  const { api } = createMockApi();
  const wb = await api.invoke("workbench.create", { folder: "/mock/official-skills", name: "Skills" });
  const target = { workbenchId: wb.config.id, source: "official" as const, name: "create-plugin" };
  const official = await api.invoke("skills.open", target);
  expect(official.content).toContain("name: create-plugin");
  await expect(api.invoke("skills.create", target as never)).rejects.toThrow();
  await expect(
    api.invoke("skills.save", { ...target, content: "changed", sha256: official.sha256 } as never),
  ).rejects.toThrow();
  await api.invoke("skills.create", { ...target, source: "workbench" });
  expect(await api.invoke("skills.open", target)).toEqual(official);
});
it("mock plugins install, list per workbench, toggle and uninstall in memory", async () => {
  const { api } = createMockApi();
  const a = await api.invoke("workbench.create", { folder: "C:/mock/plugins-a", name: "A" });
  const path = "C:/plugins/esp32-esptool.zip";
  const { sha256 } = await api.invoke("plugins.review", { path });
  const installed = await api.invoke("plugins.install", { path, sha256 });
  expect(installed).toMatchObject({ id: "esp32-esptool", issues: [], source: "zip", tier: "local" });
  await api.invoke("plugins.toggle", { workbenchId: a.config.id, id: "esp32-esptool", enabled: true });
  expect(await api.invoke("plugins.list", { workbenchId: a.config.id })).toMatchObject([
    { id: "esp32-esptool", enabled: true },
  ]);
  const b = await api.invoke("workbench.create", { folder: "C:/mock/plugins-b", name: "B" });
  expect(await api.invoke("plugins.list", { workbenchId: b.config.id })).toMatchObject([
    { id: "esp32-esptool", enabled: false },
  ]);
  await expect(
    api.invoke("plugins.toggle", { workbenchId: a.config.id, id: "esp32-esptool", enabled: true }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  await api.invoke("plugins.uninstall", { id: "esp32-esptool" });
  expect(await api.invoke("plugins.list", {})).toEqual([]);
  await expect(api.invoke("plugins.uninstall", { id: "esp32-esptool" })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});
it("mock plugins list and install their programs", async () => {
  const { api } = createMockApi();
  const path = "C:/plugins/esp32-esptool.zip";
  await api.invoke("plugins.install", {
    path,
    sha256: (await api.invoke("plugins.review", { path })).sha256,
  });
  expect(await api.invoke("plugins.programs", { id: "esp32-esptool" })).toEqual([
    { name: "esp32-esptool", kind: "pip", state: "missing" },
  ]);
  expect(await api.invoke("plugins.provision", { id: "esp32-esptool" })).toEqual([
    { name: "esp32-esptool", kind: "pip", state: "ready", version: "1.0.0" },
  ]);
  expect(await api.invoke("plugins.programs", { id: "esp32-esptool" })).toMatchObject([{ state: "ready" }]);
  await expect(api.invoke("plugins.programs", { id: "other" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(api.invoke("plugins.provision", { id: "other" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(await api.invoke("plugins.reinstall", { id: "esp32-esptool" })).toMatchObject([{ state: "ready" }]);
});
it("mock reindex obeys active-workbench ownership and strict empty request", async () => {
  const { api } = createMockApi();
  await expect(api.invoke("docs.reindex", {})).rejects.toMatchObject({ code: "NOT_FOUND" });
  await api.invoke("workbench.create", { folder: "C:/mock/ingest", name: "Ingest" });
  expect(await api.invoke("docs.reindex", {})).toEqual({});
  await expect(api.invoke("docs.reindex", { path: "bad" } as never)).rejects.toMatchObject({
    code: "INVALID",
  });
  const readOnly = createMockApi(undefined, "read-only").api;
  const recent = await readOnly.invoke("workbench.recent", {});
  await readOnly.invoke("workbench.open", { folder: recent[0]?.folder ?? "" });
  await expect(readOnly.invoke("docs.reindex", {})).rejects.toMatchObject({ code: "DENIED" });
});
it("mock OpenAI catalog is offline before auth and honors explicit model selection", async () => {
  const fixtureCredential = "fake-mock-key-private-123";
  const { api } = createMockApi();
  const before = await api.invoke("providers.models", { id: "openai" });
  expect(before.reachability).toBe("skipped");
  expect(before.models.length).toBeGreaterThan(0);
  const model = before.models[0]?.id;
  if (!model) throw Error("fixture model");
  await api.invoke("providers.save", { provider: "openai", apiKey: fixtureCredential });
  expect(await api.invoke("providers.models", { id: "openai" })).toEqual(before);
  const known = await api.invoke("providers.test", { id: "openai", model });
  expect(known.steps.map((s) => s.status)).toEqual(["pass", "pass", "pass", "pass"]);
  const missing = await api.invoke("providers.test", { id: "openai", model: "unknown-fixture" });
  expect(missing.steps.map((s) => s.status)).toEqual(["pass", "fail", "skipped", "skipped"]);
  expect(missing.steps[1]?.error?.code).toBe("NOT_FOUND");
});
it("mock custom override validates references and does not persist capability on another model", async () => {
  const { api } = createMockApi();
  await api.invoke("providers.save", {
    provider: "custom",
    config: { name: "Fixture", baseUrl: "http://localhost:11434/v1", model: "configured" },
  });
  const on = vi.fn();
  api.subscribe("app", on);
  await api.invoke("providers.test", { id: "custom:fixture", model: "alternate" });
  expect(on).not.toHaveBeenCalled();
  expect((await api.invoke("providers.list", {})).custom[0]?.supportsTools).toBeUndefined();
  const invalid = await api.invoke("providers.test", { id: "custom:fixture", model: "bad model" });
  expect(invalid.steps[1]).toMatchObject({ status: "fail", error: { code: "INVALID" } });
});
it("mock catalogs and connection results preserve four-step contract including failed tools", async () => {
  const { api } = createMockApi();
  await api.invoke("providers.save", {
    provider: "custom",
    config: {
      name: "No tools",
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "mock/model",
      supportsTools: false,
    },
  });
  const catalog = await api.invoke("providers.models", { id: "custom:no-tools" });
  expect(catalog.models[0]).toMatchObject({ reference: "custom:no-tools/mock/model", contextWindow: 32768 });
  const test = await api.invoke("providers.test", { id: "custom:no-tools" });
  expect(test.steps.map((s) => s.status)).toEqual(["pass", "pass", "fail", "pass"]);
  await expect(api.invoke("providers.models", { id: "custom:missing" })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  const failed = await api.invoke("providers.test", { id: "openai" });
  expect(failed.steps.map((s) => s.status)).toEqual(["fail", "fail", "skipped", "skipped"]);
});
beforeAll(async () => {
  const files = import.meta.glob("./mockApi.ts");
  expect(Object.keys(files), "in-memory mock boundary exists").toContain("./mockApi.ts");
  ({ createMockApi } = await import("./mockApi.js"));
}, 30000);
it("mock provider metadata hides a full credential equal to the formatted hint", async () => {
  const { api } = createMockApi();
  const apiKey = "abc…defg";
  await api.invoke("providers.save", { provider: "openai", apiKey });
  await api.invoke("providers.save", {
    provider: "custom",
    apiKey,
    config: { name: "Fixture", baseUrl: "http://localhost:11434/v1", model: "fake" },
  });
  const providers = await api.invoke("providers.list", {});
  expect(providers.openai).toMatchObject({ configured: true, hint: null });
  expect(providers.custom[0]).toMatchObject({ configured: true, hint: null });
  expect(JSON.stringify(providers)).not.toContain(apiKey);
  expect(JSON.stringify(await api.getSettings())).not.toContain(apiKey);
});
it("mock settings use the same validated shape, immutable id and post-update events", async () => {
  const { api } = createMockApi();
  const get = () => api.invoke("app.settings.get", {});
  const initial = await get();
  expect(initial).toEqual({ settings: expect.objectContaining({ schemaVersion: 1, theme: "system" }) });
  const on = vi.fn();
  const stop = api.subscribe("app", on);
  await api.invoke("app.settings.update", { theme: "dark" });
  expect(await get()).toMatchObject({
    settings: { theme: "dark", installationId: initial.settings.installationId },
  });
  expect(on).toHaveBeenCalledExactlyOnceWith({ type: "settings.changed" });
  await api.invoke("app.settings.update", {});
  expect(on).toHaveBeenCalledTimes(1);
  await expect(
    api.invoke("app.settings.update", { providers: { token: "secret" } } as never),
  ).rejects.toMatchObject({ code: "INVALID" });
  const snapshot = await get();
  snapshot.settings.theme = "light";
  expect((await get()).settings.theme).toBe("dark");
  stop();
});
it("mock settings keep the sibling notification preference across independent writes", async () => {
  const { api } = createMockApi();
  expect((await api.getSettings()).settings).toMatchObject({
    notifications: {
      turnCompletion: "background",
      approvalRequests: true,
      questionRequests: true,
      sound: "off",
    },
  });
  const on = vi.fn();
  const stop = api.subscribe("app", on);
  await api.updateSettings({ notifications: { approvalRequests: false } });
  await api.updateSettings({ notifications: { questionRequests: false } });
  await api.updateSettings({ notifications: { turnCompletion: "never" } });
  expect((await api.getSettings()).settings).toMatchObject({
    notifications: {
      turnCompletion: "never",
      approvalRequests: false,
      questionRequests: false,
      sound: "off",
    },
  });
  expect(on.mock.calls).toEqual([
    [{ type: "settings.changed" }],
    [{ type: "settings.changed" }],
    [{ type: "settings.changed" }],
  ]);
  stop();
});
it("validates mock invoke and owns independent app subscription lifecycle", async () => {
  const info = {
    name: "VERA",
    version: "0.0.0",
    platform: "linux",
    arch: "x64",
    portable: false,
    testBuild: false,
    signing: "unsigned" as const,
    locale: "en",
    systemLocale: "en-US",
  };
  const { api, emitAppEvent } = createMockApi(info);
  expect(await api.getAppInfo()).toEqual(info);
  expect(await api.invoke("app.info", {})).toEqual(info);
  await expect(
    api.invoke("app.info", { extra: true } as unknown as Request<"app.info">),
  ).rejects.toMatchObject({ code: "INVALID" });
  const on = vi.fn();
  const stop = api.subscribe("app", on);
  emitAppEvent({ type: "settings.changed" });
  expect(on).toHaveBeenCalledExactlyOnceWith({ type: "settings.changed" });
  stop();
  stop();
  emitAppEvent({ type: "settings.changed" });
  expect(on).toHaveBeenCalledTimes(1);
  const invalidFixture = createMockApi({ ...info, version: "" });
  await expect(invalidFixture.api.getAppInfo()).rejects.toMatchObject({ code: "INTERNAL" });
});
it("mock workbench create/config/pinned/recents use validated contracts and scoped events", async () => {
  const { api } = createMockApi();
  expect(await api.invoke("app.chooseFolder", {})).toEqual({ folder: "/mock/new-board" });
  const snapshot = await api.invoke("workbench.create", { folder: "/mock/new-board", name: "Board" });
  const on = vi.fn();
  const stop = api.subscribe("workbench", snapshot.config.id, on);
  await api.invoke("workbench.config.update", { patch: { name: "Renamed" } });
  expect(on).toHaveBeenCalledWith(expect.objectContaining({ type: "config.changed" }));
  expect(await api.invoke("workbench.pinned.update", { content: "Context" })).toEqual({
    content: "Context",
    oversized: false,
  });
  await api.invoke("workbench.close", {});
  expect(on).toHaveBeenCalledWith({ type: "closed" });
  stop();
  expect(await api.invoke("workbench.recent", {})).toEqual([
    expect.objectContaining({ folder: "/mock/new-board", missing: false }),
  ]);
  await api.invoke("workbench.open", { folder: "/mock/new-board" });
  expect((await api.invoke("workbench.config.get", {})).config.name).toBe("Renamed");
  expect(await api.invoke("workbench.recent", { remove: "/mock/new-board" })).toEqual([]);
});
it("mock read-only/missing/warnings fixtures expose UI states and deny saves", async () => {
  const { api } = createMockApi(undefined, "read-only");
  const recent = await api.invoke("workbench.recent", {});
  expect(recent[0]?.missing).toBe(false);
  const snapshot = await api.invoke("workbench.open", { folder: "/mock/demo-board" });
  expect(snapshot.readOnly).toBe(true);
  await expect(api.invoke("workbench.pinned.update", { content: "bad" })).rejects.toMatchObject({
    code: "DENIED",
  });
  await expect(api.invoke("workbench.config.update", { patch: { name: "bad" } })).rejects.toMatchObject({
    code: "DENIED",
  });
  expect((await createMockApi(undefined, "missing").api.invoke("workbench.recent", {}))[0]?.missing).toBe(
    true,
  );
  const warnings = await createMockApi(undefined, "warnings").api.invoke("workbench.open", {
    folder: "/mock/demo-board",
  });
  expect(warnings.warnings).toContainEqual({ code: "NETWORK_SHARE_UNSUPPORTED" });
});

it("mock plugins review a package and install only its reviewed hash", async () => {
  const { api } = createMockApi();
  const { path } = await api.invoke("plugins.choose", { kind: "folder" });
  expect(path).toBe("/mock/plugins/echo-tools");
  const review = await api.invoke("plugins.review", { path: path ?? "" });
  expect(review.manifest?.rules).toHaveLength(5);
  expect(review.installed).toBeUndefined();
  await expect(
    api.invoke("plugins.install", { path: path ?? "", sha256: "f".repeat(64) }),
  ).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect(await api.invoke("plugins.install", { path: path ?? "", sha256: review.sha256 })).toMatchObject({
    id: "echo-tools",
    name: "Echo tools",
  });
  expect((await api.invoke("plugins.review", { path: path ?? "" })).installed).toEqual({ version: "1.0.0" });
  expect((await api.invoke("plugins.review", { path: "/mock/plugins/Bad Name" })).issues).toEqual([
    { code: "id", path: "id" },
  ]);
});
it("mock catalog lists packs and tiers, reviews and installs a catalog plugin with its tier", async () => {
  const { api } = createMockApi();
  const view = await api.invoke("plugins.catalog", { refresh: false });
  expect(view.source).toBe("remote");
  expect(view.packs[0]?.groups.map((group) => [group.name, group.default])).toEqual([
    ["Core", true],
    ["Security (irreversible)", false],
  ]);
  expect(view.plugins.find((plugin) => plugin.id === "can-logger")?.tier).toBe("community");
  const reviewed = await api.invoke("plugins.catalogReview", { id: "serial-monitor" });
  expect(reviewed).toMatchObject({ id: "serial-monitor", tier: "official", required: true });
  await expect(
    api.invoke("plugins.catalogInstall", { id: "serial-monitor", sha256: "f".repeat(64) }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(
    await api.invoke("plugins.catalogInstall", { id: "serial-monitor", sha256: reviewed.review.sha256 }),
  ).toMatchObject({ id: "serial-monitor", tier: "official", source: "catalog" });
  const after = await api.invoke("plugins.catalog", { refresh: true });
  expect(after.plugins.find((plugin) => plugin.id === "serial-monitor")).toMatchObject({
    installed: { version: "1.0.0", tier: "official" },
    update: false,
  });
  expect((await api.invoke("plugins.catalogReview", { id: "serial-monitor" })).required).toBe(false);
  await expect(api.invoke("plugins.catalogReview", { id: "ghost" })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});
it("mock runs list, read a log and stop a running run of the open workbench", async () => {
  const { api } = createMockApi();
  const wb = await api.invoke("workbench.create", { folder: "C:/mock/runs", name: "Runs" });
  const workbenchId = wb.config.id;
  const { runs } = await api.invoke("runs.list", { workbenchId });
  expect(runs.map((run) => run.state)).toEqual(["running", "exited"]);
  const id = runs[0]?.id ?? "";
  expect(await api.invoke("runs.log", { workbenchId, id })).toMatchObject({
    text: "boot\nREADY\n",
    running: true,
  });
  await api.invoke("runs.stop", { workbenchId, id });
  expect((await api.invoke("runs.list", { workbenchId })).runs[0]?.state).toBe("stopped");
  await expect(api.invoke("runs.stop", { workbenchId, id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(
    api.invoke("runs.list", { workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C" }),
  ).rejects.toMatchObject({
    code: "CONFLICT",
  });
});

it("serves the source-tree app help with English fallback (REQ-FUNC-a2db3ddc, REQ-REL-e038060c)", async () => {
  const { api } = createMockApi();
  expect(await api.invoke("help.read", { page: "index", language: "en" })).toMatchObject({
    page: "index",
    title: "VERA help",
    language: "en",
  });
  expect((await api.invoke("help.list", { language: "en" }))[0]).toMatchObject({ page: "index" });
  await expect(api.invoke("help.read", { page: "no-such-page", language: "en" })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});
