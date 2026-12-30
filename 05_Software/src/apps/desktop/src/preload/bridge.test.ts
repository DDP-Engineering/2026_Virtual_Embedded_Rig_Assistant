import { existsSync } from "node:fs";
import {
  type AppEvent,
  type Channel,
  defaultSettings,
  eventEnvelopeSchema,
  type Request,
  type Response,
} from "@vera/shared";
import { beforeAll, expect, expectTypeOf, it, vi } from "vitest";

let createBridge: typeof import("./bridge.js").createBridge;
beforeAll(async () => {
  expect(existsSync(new URL("./bridge.ts", import.meta.url)), "typed preload bridge exists").toBe(true);
  ({ createBridge } = await import("./bridge.js"));
});
const info: Response<"app.info"> = {
  name: "VERA",
  version: "1.2.3",
  platform: "linux",
  arch: "x64",
  portable: false,
  testBuild: false,
  signing: "unsigned" as const,
  locale: "en",
  systemLocale: "en-US",
};
function fixture(hasUserActivation?: () => boolean) {
  const listeners = new Set<(event: unknown, payload: unknown) => void>();
  const transport = {
    invoke: vi.fn(async (_channel: string, _name: string, _request: unknown) => ({ ok: true, value: info })),
    on: vi.fn((_channel: string, listener: (event: unknown, payload: unknown) => void) => {
      listeners.add(listener);
    }),
    removeListener: vi.fn((_channel: string, listener: (event: unknown, payload: unknown) => void) => {
      listeners.delete(listener);
    }),
  };
  return { transport, listeners, bridge: createBridge(transport, hasUserActivation) };
}
it("transports bounded document bytes and rejects invalid windows before transport", async () => {
  const { bridge, transport } = fixture();
  const request = {
    workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    path: "ignored/file.bin",
    offset: 1,
    length: 2,
  };
  const response = { workbenchId: request.workbenchId, path: request.path, offset: 1, size: 3, data: "AP8=" };
  transport.invoke.mockResolvedValueOnce({ ok: true, value: response } as never);
  expect(await bridge.invoke("docs.readBytes", request)).toEqual(response);
  expect(transport.invoke).toHaveBeenCalledExactlyOnceWith("vera:invoke", "docs.readBytes", request);
  await expect(bridge.invoke("docs.readBytes", { ...request, length: 1048577 })).rejects.toMatchObject({
    code: "INVALID",
  });
  expect(transport.invoke).toHaveBeenCalledTimes(1);
});
it("requires live trusted input for a valid browser grant and validates status responses", async () => {
  const activated = vi.fn(() => false);
  const { bridge, transport } = fixture(activated);
  const owner = {
    workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    sessionId: "ses_01J00000000000000000000000",
  };
  await expect(
    bridge.invoke("browser.session.grant", { ...owner, origin: "https://example.com" }),
  ).rejects.toMatchObject({ code: "DENIED" });
  expect(transport.invoke).not.toHaveBeenCalled();
  activated.mockReturnValueOnce(true);
  transport.invoke.mockResolvedValueOnce({ ok: true, value: {} } as never);
  await expect(
    bridge.invoke("browser.session.grant", { ...owner, origin: " https://example.com " }),
  ).resolves.toEqual({});
  expect(transport.invoke).toHaveBeenCalledWith("vera:invoke", "browser.session.grant", {
    ...owner,
    origin: "https://example.com",
  });
  await expect(
    bridge.invoke("browser.session.grant", { ...owner, workbenchId: "other", origin: "https://example.com" }),
  ).rejects.toMatchObject({ code: "INVALID" });
  expect(transport.invoke).toHaveBeenCalledTimes(1);
  await expect(bridge.invoke("browser.session.get", owner)).rejects.toMatchObject({ code: "INTERNAL" });
});

it("transports the four user-only Plan channels and rejects extra authority before transport", async () => {
  const { bridge, transport } = fixture();
  const scope = { workbenchId: "wb_01J00000000000000000000000", sessionId: "ses_01J00000000000000000000000" };
  const requests = [
    [
      "session.plan.comment.save",
      {
        ...scope,
        action: "create",
        expectedFeedbackRevision: 0,
        text: "Feedback 😀",
        target: { revision: 1, stepIndex: 0, stepText: "A😀B", range: { start: 1, end: 3, quote: "😀" } },
      },
    ],
    ["session.plan.comment.delete", { ...scope, expectedFeedbackRevision: 1, commentId: "pc_test" }],
    ["session.plan.review", { ...scope, expectedPlanRevision: 1, expectedFeedbackRevision: 1 }],
    ["session.plan.review.restore", { ...scope, expectedFeedbackRevision: 2, reviewId: "pr_test" }],
  ] as const;
  for (const [channel, request] of requests) {
    const value =
      channel === "session.plan.review" ? { reviewId: "pr_test", turnId: "turn", messageId: "message" } : {};
    transport.invoke.mockResolvedValueOnce({ ok: true, value } as never);
    expect(await bridge.invoke(channel, request)).toEqual(value);
    await expect(bridge.invoke(channel, { ...request, command: "execute" } as never)).rejects.toMatchObject({
      code: "INVALID",
    });
  }
  expect(transport.invoke).toHaveBeenCalledTimes(4);
});

it("registers a session replay subscription before dispatch and filters its token with idempotent cleanup", async () => {
  const { bridge, transport, listeners } = fixture();
  transport.invoke.mockResolvedValue({ ok: true, value: {} } as never);
  const seen = vi.fn();
  const id = "ses_01J00000000000000000000000";
  const off = bridge.subscribe("session", id, 7, seen);
  expect(listeners.size).toBe(1);
  expect(transport.invoke).toHaveBeenCalledWith(
    "vera:subscription",
    "subscribe",
    expect.objectContaining({ sessionId: id, sinceSeq: 7 }),
  );
  const payload = transport.invoke.mock.calls[0]![2] as { subscriptionId: string };
  for (const listener of listeners) {
    listener(
      {},
      { topic: "session", id, seq: 8, subscriptionId: "wrong", event: { type: "turn.started", turnId: "t" } },
    );
    listener(
      {},
      {
        topic: "session",
        id,
        seq: 8,
        subscriptionId: payload.subscriptionId,
        event: { type: "turn.started", turnId: "t" },
      },
    );
  }
  expect(seen).toHaveBeenCalledExactlyOnceWith({ type: "turn.started", turnId: "t" });
  off();
  off();
  await Promise.resolve();
  expect(transport.removeListener).toHaveBeenCalledTimes(1);
  expect(transport.invoke).toHaveBeenLastCalledWith("vera:subscription", "unsubscribe", {
    subscriptionId: payload.subscriptionId,
  });
});
it("infers registry types and returns validated metadata", async () => {
  expectTypeOf<Channel>().toEqualTypeOf<
    | "commands.shells"
    | "dictation.get"
    | "dictation.change"
    | "dictation.installFile"
    | "dictation.begin"
    | "dictation.recording"
    | "dictation.finish"
    | "dictation.cancel"
    | "terminal.list"
    | "terminal.create"
    | "terminal.output"
    | "app.clipboard.write"
    | "terminal.input"
    | "terminal.execute"
    | "terminal.resize"
    | "terminal.close"
    | "terminal.consent"
    | "help.list"
    | "help.read"
    | "browser.settings.get"
    | "browser.runtime.install"
    | "browser.runtime.installFile"
    | "browser.runtime.cancel"
    | "browser.runtime.remove"
    | "browser.session.get"
    | "browser.session.grant"
    | "browser.session.show"
    | "browser.session.close"
    | "web.access.get"
    | "web.access.save"
    | "web.access.removeKey"
    | "web.access.test"
    | "web.access.cancel"
    | "parts.access.get"
    | "parts.access.save"
    | "parts.access.removeKey"
    | "parts.access.test"
    | "parts.access.cancel"
    | "pluginCredentials.list"
    | "pluginCredentials.save"
    | "pluginCredentials.remove"
    | "window.menu"
    | "update.get"
    | "update.check"
    | "update.download"
    | "update.restart"
    | "update.quitWithoutInstalling"
    | "update.openRelease"
    | "skills.list"
    | "skills.open"
    | "skills.create"
    | "skills.save"
    | "skills.toggle"
    | "plugins.list"
    | "schedule.list"
    | "schedule.save"
    | "schedule.delete"
    | "schedule.run"
    | "schedule.reasoning"
    | "schedule.workbench"
    | "plugins.install"
    | "plugins.promote"
    | "plugins.export"
    | "plugins.uninstall"
    | "plugins.toggle"
    | "plugins.programs"
    | "plugins.check"
    | "plugins.installArchive"
    | "plugins.provision"
    | "plugins.cancelProvision"
    | "plugins.reinstall"
    | "plugins.configuration"
    | "plugins.choose"
    | "plugins.review"
    | "plugins.scopedReview"
    | "plugins.scopedTrust"
    | "plugins.catalog"
    | "plugins.catalogReview"
    | "plugins.catalogPreview"
    | "plugins.catalogInstall"
    | "runs.list"
    | "runs.log"
    | "runs.stop"
    | "diagnostics.capture.active"
    | "diagnostics.capture.status"
    | "diagnostics.capture.start"
    | "diagnostics.capture.stop"
    | "diagnostics.capture.runs"
    | "diagnostics.capture.preview"
    | "diagnostics.capture.export"
    | "docs.list"
    | "downloads.list"
    | "downloads.open"
    | "downloads.reveal"
    | "docs.status"
    | "git.diff"
    | "git.branchTips"
    | "git.branchChanges"
    | "git.commitTips"
    | "git.commitChanges"
    | "git.branchPatch"
    | "git.history"
    | "git.historyEligibility"
    | "git.status"
    | "docs.volume"
    | "docs.approve"
    | "docs.tree"
    | "docs.find"
    | "docs.read"
    | "docs.readBytes"
    | "docs.stat"
    | "docs.imageThumbnail"
    | "docs.openers"
    | "docs.freecad"
    | "docs.openInFreecad"
    | "docs.openWith"
    | "docs.reveal"
    | "docs.copyPath"
    | "docs.systemApps"
    | "docs.openSystemApp"
    | "docs.search"
    | "docs.open"
    | "docs.reindex"
    | "indexer.status"
    | "indexer.restart"
    | "app.openExternal"
    | "providers.chatgpt.login"
    | "providers.chatgpt.status"
    | "providers.chatgpt.cancel"
    | "providers.chatgpt.logout"
    | "artifacts.list"
    | "artifacts.open"
    | "artifacts.reveal"
    | "artifacts.export"
    | "changes.list"
    | "changes.get"
    | "app.revealPath"
    | "app.openPath"
    | "app.renderError"
    | "session.localFile.open"
    | "session.approval.decide"
    | "session.list"
    | "session.sizes"
    | "session.search"
    | "session.activity"
    | "session.view.set"
    | "session.activity.unread"
    | "session.activity.open"
    | "session.activity.readAll"
    | "session.notification.open"
    | "session.capacity"
    | "session.export"
    | "session.create"
    | "session.revision"
    | "session.get"
    | "session.item.detail"
    | "wireshark.openFrame"
    | "session.rename"
    | "session.bookmark"
    | "session.branch"
    | "session.question.answer"
    | "session.memory.pending"
    | "session.memory.decide"
    | "session.plan.comment.save"
    | "session.plan.comment.delete"
    | "session.plan.review"
    | "session.plan.review.restore"
    | "session.bookmarks.remove"
    | "session.advanced.set"
    | "session.context.prompt"
    | "session.compact"
    | "session.archive.set"
    | "session.move"
    | "session.delete"
    | "session.image.attach"
    | "session.image.capability"
    | "session.send"
    | "session.stop"
    | "session.model.set"
    | "session.role.set"
    | "session.reasoning.get"
    | "session.reasoning.set"
    | "session.mode.set"
    | "app.settings.delegatedFullAccess.get"
    | "app.settings.delegatedFullAccess.set"
    | "app.settings.startAtSignIn.get"
    | "app.settings.startAtSignIn.set"
    | "providers.discover"
    | "providers.presets.discover"
    | "providers.image.capability"
    | "providers.models"
    | "providers.test"
    | "providers.list"
    | "providers.minimaxQuota"
    | "providers.openaiRateLimits"
    | "providers.save"
    | "providers.remove"
    | "providers.models.enable"
    | "app.info"
    | "app.settings.get"
    | "notificationSounds.list"
    | "notificationSounds.import"
    | "notificationSounds.read"
    | "chatImport.list"
    | "chatImport.chooseSource"
    | "chatImport.import"
    | "app.settings.update"
    | "app.chooseFolder"
    | "workbench.inspect"
    | "workbench.scanDocs"
    | "workbench.previewDocs"
    | "workbench.relativeFolder"
    | "workbench.create"
    | "workbench.open"
    | "workbench.close"
    | "workbench.recent"
    | "workbench.config.get"
    | "workbench.memory.list"
    | "workbench.memory.get"
    | "workbench.memory.update"
    | "workbench.memory.delete"
    | "workbench.memory.reset"
    | "workbench.memory.source"
    | "workbench.storage"
    | "workbench.additionalFolders.list"
    | "workbench.additionalFolders.choose"
    | "workbench.commandPrefixes.list"
    | "workbench.config.update"
    | "workbench.prompt.preview"
    | "workbench.pinned.get"
    | "workbench.pinned.update"
    | "workbench.files"
  >();
  expectTypeOf<Response<"app.info">>().toEqualTypeOf<typeof info>();
  expectTypeOf<Request<"app.info">>().toEqualTypeOf<Record<string, never>>();
  const { bridge, transport } = fixture();
  expect(await bridge.invoke("app.info", {})).toEqual(info);
  expect(transport.invoke).toHaveBeenCalledWith("vera:invoke", "app.info", {});
});
it("transports settings snapshots and rejects secret/immutable patches before IPC", async () => {
  const { bridge, transport } = fixture();
  const snapshot = { settings: defaultSettings("1b9dc50c-d87d-484b-88e6-04cb5f7c5a19") };
  transport.invoke.mockResolvedValueOnce({ ok: true, value: snapshot } as never);
  expect(await bridge.invoke("app.settings.get", {})).toEqual(snapshot);
  await expect(
    bridge.invoke("app.settings.update", { installationId: "immutable" } as never),
  ).rejects.toMatchObject({ code: "INVALID" });
  await expect(
    bridge.invoke("app.settings.update", { providers: { apiKey: "secret" } } as never),
  ).rejects.toMatchObject({ code: "INVALID" });
  await expect(
    bridge.invoke("app.settings.update", { delegatedFullAccess: true } as never),
  ).rejects.toMatchObject({ code: "INVALID" });
  await expect(
    bridge.invoke("app.settings.delegatedFullAccess.set", { enabled: true } as never),
  ).rejects.toMatchObject({ code: "INVALID" });
  expect(transport.invoke).toHaveBeenCalledTimes(1);
});
it("rejects invalid input before transport and preserves a VeraError result", async () => {
  const { bridge, transport } = fixture();
  await expect(
    // @ts-expect-error Extra properties are excluded by the channel request schema.
    bridge.invoke("app.info", { extra: true }),
  ).rejects.toMatchObject({ code: "INVALID" });
  // @ts-expect-error An unregistered channel is rejected at compile time and at runtime.
  await expect(bridge.invoke("unknown", {})).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(transport.invoke).not.toHaveBeenCalled();
  transport.invoke.mockResolvedValueOnce({
    ok: false,
    error: { code: "BUSY", messageKey: "errors.BUSY" },
  } as never);
  await expect(bridge.invoke("app.info", {})).rejects.toEqual({ code: "BUSY", messageKey: "errors.BUSY" });
});
it("maps broken result/transport to INTERNAL without exposing native exception text", async () => {
  const { bridge, transport } = fixture();
  transport.invoke.mockResolvedValueOnce({ ok: true, value: { ...info, version: "" } });
  await expect(bridge.invoke("app.info", {})).rejects.toEqual({
    code: "INTERNAL",
    messageKey: "errors.INTERNAL",
  });
  transport.invoke.mockRejectedValueOnce(new Error("private-token"));
  await expect(bridge.invoke("app.info", {})).rejects.toEqual({
    code: "INTERNAL",
    messageKey: "errors.INTERNAL",
  });
  transport.invoke.mockResolvedValueOnce({ ok: false, error: { code: "FAKE", messageKey: "raw" } } as never);
  await expect(bridge.invoke("app.info", {})).rejects.toMatchObject({ code: "INTERNAL" });
});
it("delivers only app event data, validates envelopes and cleans independent subscriptions", () => {
  const { bridge, transport, listeners } = fixture();
  const on = vi.fn<(event: AppEvent) => void>();
  const second = vi.fn();
  const stop = bridge.subscribe("app", on);
  const stopSecond = bridge.subscribe("app", second);
  const envelope = { topic: "app", id: "app", event: { type: "settings.changed" } };
  const emit = (payload: unknown) => {
    for (const listener of listeners) listener({ sender: "must not leak" }, payload);
  };
  emit(envelope);
  expect(on).toHaveBeenCalledExactlyOnceWith({ type: "settings.changed" });
  emit({ ...envelope, topic: "session" });
  emit({ ...envelope, id: "foreign" });
  emit({ ...envelope, seq: -1 });
  emit({ ...envelope, event: { type: "unknown" } });
  expect(on).toHaveBeenCalledTimes(1);
  stop();
  stop();
  emit(envelope);
  expect(on).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(2);
  expect(listeners.size).toBe(1);
  expect(transport.removeListener).not.toHaveBeenCalled();
  stopSecond();
  expect(transport.removeListener).toHaveBeenCalledTimes(1);
  expect(listeners.size).toBe(0);
});
it("validates each event once for all of its subscribers", () => {
  const { bridge, listeners } = fixture();
  const parse = vi.spyOn(eventEnvelopeSchema, "safeParse");
  try {
    const subscribers = [vi.fn(), vi.fn(), vi.fn()];
    for (const on of subscribers) bridge.subscribe("app", on);
    for (let event = 0; event < 2; event++) {
      const payload = { topic: "app", id: "app", event: { type: "settings.changed" } };
      for (const listener of listeners) listener({}, payload);
    }
    expect(parse).toHaveBeenCalledTimes(2);
    for (const on of subscribers) expect(on).toHaveBeenCalledTimes(2);
  } finally {
    parse.mockRestore();
  }
});
it("workbench subscriptions filter id/schema and validate config/pinned/completion channel boundaries", async () => {
  const { bridge, transport, listeners } = fixture();
  const id = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const on = vi.fn();
  const stop = bridge.subscribe("workbench", id, on);
  for (const payload of [
    { topic: "workbench", id, event: { type: "closed" } },
    { topic: "workbench", id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0D", event: { type: "closed" } },
    { topic: "workbench", id, event: { type: "bad" } },
  ])
    for (const listener of listeners) listener({}, payload);
  expect(on).toHaveBeenCalledExactlyOnceWith({ type: "closed" });
  stop();
  expect(listeners.size).toBe(0);
  transport.invoke.mockResolvedValueOnce({ ok: true, value: { folder: "/bench" } } as never);
  expect(await bridge.invoke("app.chooseFolder", {})).toEqual({ folder: "/bench" });
  const found = { paths: ["docs/pinout.csv"], truncated: false };
  transport.invoke.mockResolvedValueOnce({ ok: true, value: found } as never);
  expect(await bridge.invoke("workbench.files", { query: "pin" })).toEqual(found);
  await expect(
    bridge.invoke("workbench.config.update", { patch: { id: "bad" } } as never),
  ).rejects.toMatchObject({ code: "INVALID" });
});

it("transports a scheduled task and rejects what only the scheduler records before transport", async () => {
  const { bridge, transport } = fixture();
  const task: Request<"schedule.save"> = {
    name: "Nightly build",
    enabled: true,
    workbench: { folder: "/work/rig", id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Rig" },
    prompt: "Build the firmware.",
    modelRef: null,
    reasoning: null,
    role: null,
    mode: "bypass",
    when: { kind: "days", time: "02:00", days: [1, 5] },
    runMissed: true,
    acknowledged: true,
  };
  const stored = { handledUntil: "2026-12-22T00:00:00.000Z", runs: [] };
  const { acknowledged: _, ...saved } = { ...task, id: "7b0f0f9e-6a51-4c5c-8a3f-0b8b3a7c9d10", ...stored };
  transport.invoke.mockResolvedValueOnce({ ok: true, value: saved } as never);
  expect(await bridge.invoke("schedule.save", task)).toEqual(saved);
  expect(transport.invoke).toHaveBeenCalledExactlyOnceWith("vera:invoke", "schedule.save", task);
  for (const request of [
    { ...task, ...stored },
    { ...task, acknowledged: false },
    { ...task, prompt: " " },
    { ...task, when: { kind: "days", time: "02:00", days: [] } },
    { ...task, when: { kind: "interval", minutes: 5, from: stored.handledUntil } },
  ])
    await expect(bridge.invoke("schedule.save", request as never)).rejects.toMatchObject({ code: "INVALID" });
  await expect(bridge.invoke("schedule.run", { id: "nightly" })).rejects.toMatchObject({ code: "INVALID" });
  expect(transport.invoke).toHaveBeenCalledTimes(1);
});

it("accepts typed dictation actions and keeps model paths out of the bridge", async () => {
  const { bridge, transport } = fixture();
  const snapshot: Response<"dictation.change"> = {
    selectedModel: "whisper-base",
    language: "fr",
    models: [
      { id: "whisper-base", bytes: 79_677_901, status: "installed" },
      { id: "whisper-small", bytes: 251_875_316, status: "missing" },
    ],
  };
  const action = { action: "language", language: "fr" } as const;
  transport.invoke.mockResolvedValueOnce({ ok: true, value: snapshot } as never);
  expect(await bridge.invoke("dictation.change", action)).toEqual(snapshot);
  expect(transport.invoke).toHaveBeenCalledExactlyOnceWith("vera:invoke", "dictation.change", action);
  for (const request of [
    { action: "download", id: "../whisper-base" },
    { action: "download", id: "whisper-base", url: "https://invalid.example" },
    { action: "language", language: "unsupported" },
  ]) {
    await expect(bridge.invoke("dictation.change", request as never)).rejects.toMatchObject({
      code: "INVALID",
    });
  }
  await expect(
    bridge.invoke("app.settings.update", { dictation: { selectedModel: "whisper-small" } } as never),
  ).rejects.toMatchObject({ code: "INVALID" });
  expect(transport.invoke).toHaveBeenCalledTimes(1);
  transport.invoke.mockResolvedValueOnce({
    ok: true,
    value: { ...snapshot, models: [{ ...snapshot.models[0], directory: "/hidden" }, snapshot.models[1]] },
  } as never);
  await expect(bridge.invoke("dictation.get", {})).rejects.toMatchObject({ code: "INTERNAL" });
});

it("requires activation to open a microphone grant and validates the bounded PCM", async () => {
  const { bridge, transport } = fixture();
  const id = "73059b83-6c74-488a-b24e-e515720ed472";
  await expect(bridge.invoke("dictation.begin", { id })).rejects.toMatchObject({ code: "DENIED" });
  await expect(
    bridge.invoke("dictation.finish", { id, pcm: new Float32Array(480001) }),
  ).rejects.toMatchObject({
    code: "INVALID",
  });
  expect(transport.invoke).not.toHaveBeenCalled();
  const activated = createBridge(transport, () => true);
  transport.invoke.mockResolvedValueOnce({ ok: true, value: { status: "opening" } } as never);
  await expect(activated.invoke("dictation.begin", { id })).resolves.toEqual({ status: "opening" });
});
