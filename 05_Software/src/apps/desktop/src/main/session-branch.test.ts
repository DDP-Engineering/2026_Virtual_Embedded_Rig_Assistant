import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, SessionHub, SessionService } from "@vera/core";
import { channels } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { type ChannelHandlers, createInvokeRouter } from "./ipc-router.js";

it("branches a session over IPC, with the message that is left out, and refuses invalid requests", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-branch-ipc-"));
  const storage = await openDb(join(root, "vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  let readOnly = false;
  const service = new SessionService({
    root,
    db: storage.db,
    clock: { now: () => new Date(123), sleep: async () => {} },
    gateway: {} as never,
    model: () => "replay/read-then-answer",
    prompt: () => "test",
    assertWritable: () => {
      if (readOnly) throw { code: "DENIED", messageKey: "errors.DENIED" };
    },
  });
  const branch = vi.spyOn(service, "branch");
  const frame = { url: "vera://app/index.html" };
  const sender = { mainFrame: frame, isDestroyed: () => false };
  const router = createInvokeRouter({
    target: () => ({ webContents: sender, url: frame.url }),
    handlers: {
      "session.branch": ({ sessionId, beforeTurnId, takeMessage }) =>
        service.branch(sessionId, { beforeTurnId, takeMessage }),
    } as ChannelHandlers,
    log: () => {},
  });
  const invoke = (input: unknown) => router({ sender, senderFrame: frame }, "session.branch", input);
  try {
    await service.waitReady();
    const { id } = service.create();
    service.rename(id, "Reset circuit");
    const hub = new SessionHub(storage.db, () => new Date(123).toISOString());
    hub.emit(id, { type: "message.user", messageId: "u1", text: "Check R7" });
    hub.emit(id, { type: "turn.started", turnId: "t1", messageId: "u1", history: 0 });
    hub.emit(id, { type: "message.done", messageId: "a1", text: "It is 10k.", citations: [] });
    hub.emit(id, { type: "turn.done", turnId: "t1", stopReason: "end" });
    hub.emit(id, { type: "message.user", messageId: "u2", text: "And C3?", images: ["docs/c3.png"] });
    hub.emit(id, { type: "turn.started", turnId: "t2", messageId: "u2", history: 0 });
    hub.emit(id, { type: "turn.done", turnId: "t2", stopReason: "end" });
    const request = { sessionId: id, beforeTurnId: "t2", takeMessage: true };

    const edited = await invoke(request);
    expect(edited).toMatchObject({
      ok: true,
      value: {
        session: { title: "Reset circuit (2)", status: "idle" },
        draft: { text: "And C3?", images: ["docs/c3.png"] },
      },
    });
    const { session } = channels["session.branch"].response.parse((edited as { value: unknown }).value);
    expect(service.get(session.id).snapshot).toMatchObject({
      items: [{ id: "u1" }, { id: "a1" }],
      branchedFrom: { sessionId: id, title: "Reset circuit", afterItemId: "a1" },
    });
    expect(await invoke({ ...request, takeMessage: false })).toMatchObject({
      ok: true,
      value: { draft: null },
    });
    const end = await invoke({ sessionId: id, beforeTurnId: null, takeMessage: false });
    expect(end).toMatchObject({ ok: true, value: { draft: null } });

    branch.mockClear();
    for (const input of [
      { ...request, beforeTurnId: "" },
      { ...request, beforeTurnId: "x".repeat(201) },
      { ...request, beforeTurnId: undefined },
      { ...request, takeMessage: "true" },
      { ...request, sessionId: "bad" },
      { ...request, extra: true },
      { sessionId: id, beforeTurnId: "t2" },
    ])
      expect(await invoke(input)).toMatchObject({ ok: false, error: { code: "INVALID" } });
    expect(branch).not.toHaveBeenCalled();

    const sessions = service.list().length;
    const missing = `ses_${"0".repeat(26)}`;
    expect(await invoke({ ...request, sessionId: missing })).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    readOnly = true;
    expect(await invoke(request)).toMatchObject({ ok: false, error: { code: "DENIED" } });
    readOnly = false;
    branch.mockRejectedValueOnce(new Error("ENOSPC: no space left on device"));
    expect(await invoke(request)).toMatchObject({ ok: false, error: { code: "INTERNAL" } });
    expect(service.list()).toHaveLength(sessions);
    expect(service.get(id).snapshot).not.toHaveProperty("branchedFrom");
    expect(service.get(id).snapshot.items).toHaveLength(3);
  } finally {
    await service.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  }
});
