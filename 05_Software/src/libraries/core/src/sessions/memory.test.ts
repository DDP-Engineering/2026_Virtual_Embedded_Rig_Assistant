import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cutUtf8, type MemorySaveInput } from "@vera/shared";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryNotesRepository, openDb, SessionService } from "../index.js";
import { ReplayGateway } from "../llm/replay.js";
import { SessionHub } from "./hub.js";
import { searchMemory } from "./memory.js";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const note = { title: "CAN setup", body: "Use 500 kbit/s on bench A.", tags: ["CAN"] };

async function setup(draft = note, mode?: (value: string) => string) {
  const root = await mkdtemp(join(tmpdir(), "vera-memory-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const scripts = join(root, "scripts");
  await mkdir(scripts);
  for (const [name, args] of [
    ["memory_save", { kind: "create", draft }],
    ["memory_search", { query: "CAN" }],
  ] as const)
    await writeFile(
      join(scripts, `${name}.jsonl`),
      [JSON.stringify({ toolCalls: [{ name, args }] }), JSON.stringify({ text: "Done." })].join("\n"),
    );
  const handle = await openDb(join(root, "vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  cleanup.push(async () => handle.close());
  let enabled = true;
  let canConfirm = true;
  const notes = new MemoryNotesRepository(
    handle.db,
    () => {},
    () => new Date(),
  );
  const host = {
    root,
    db: handle.db,
    gateway: new ReplayGateway({ dir: scripts, now: Date.now }),
    clock: { now: () => new Date(), sleep: async () => {} },
    model: (ref: string | null) => ref ?? "replay/memory_save",
    prompt: () => "Test",
    memory: { enabled: () => enabled, notes: () => notes, canConfirm: () => canConfirm },
    masking: () => false,
    ...(mode && { scrub: mode }),
  };
  const service = new SessionService(host);
  cleanup.push(() => service.close());
  await service.waitReady();
  return {
    service,
    notes,
    db: handle.db,
    reopen: () => {
      const restored = new SessionService(host);
      cleanup.push(() => restored.close());
      return restored;
    },
    async propose(input: MemorySaveInput) {
      await writeFile(
        join(scripts, "memory_save.jsonl"),
        [
          JSON.stringify({ toolCalls: [{ name: "memory_save", args: input }] }),
          JSON.stringify({ text: "Done." }),
        ].join("\n"),
      );
    },
    disable() {
      enabled = false;
      service.reconcileMemory();
    },
    loseWindow() {
      canConfirm = false;
      service.reconcileMemory();
    },
  };
}

it("saves only on explicit approval even in Bypass, and finds the saved note in a new chat", async () => {
  const { service, notes } = await setup();
  const { id } = service.create(null, "bypass", true);
  service.send(id, "Remember the setup.");
  await vi.waitFor(() => expect(service.memoryPending(id)).not.toBeNull());
  const request = service.memoryPending(id);
  if (!request) throw Error("Missing proposal");
  expect(request.input.draft).toEqual(note);
  expect(notes.list().total).toBe(0);
  const approved = service.decideMemory(id, request.proposalId, "approve");
  expect(approved).toMatchObject({ status: "approved" });
  expect(service.decideMemory(id, request.proposalId, "approve")).toEqual(approved);
  await service.waitIdle(id);
  expect(notes.list().total).toBe(1);
  const other = service.create("replay/memory_search", "read-only");
  service.send(other.id, "Find the setup.");
  await service.waitIdle(other.id);
  expect(JSON.stringify(service.get(other.id))).toContain(note.title);
});

it("keeps an update's displayed and committed version exact and refuses an intervening edit", async () => {
  const { service, notes, propose } = await setup();
  const original = notes.create(note, { kind: "user" });
  const draft = { ...note, body: "Updated by the agent." };
  const input = { kind: "update", noteId: original.id, revision: original.revision, draft } as const;
  await propose(input);
  const { id } = service.create();
  service.send(id, "Apply update.");
  await vi.waitFor(() => expect(service.memoryPending(id)).not.toBeNull());
  const request = service.memoryPending(id);
  if (!request) throw Error("Missing proposal");
  expect(request.previous).toEqual(note);
  request.input.draft.body = "Not the approved draft.";
  expect(service.decideMemory(id, request.proposalId, "approve")).toMatchObject({ status: "approved" });
  expect(notes.get(original.id)?.body).toBe(draft.body);
  await service.waitIdle(id);

  const saved = notes.get(original.id);
  if (!saved) throw Error("Note missing");
  await propose({ ...input, revision: saved.revision });
  const next = service.create();
  service.send(next.id, "Apply another update.");
  await vi.waitFor(() => expect(service.memoryPending(next.id)).not.toBeNull());
  const stale = service.memoryPending(next.id);
  if (!stale) throw Error("Missing proposal");
  notes.update(saved.id, saved.revision, note, { kind: "user" });
  expect(() => service.decideMemory(next.id, stale.proposalId, "approve")).toThrow(
    expect.objectContaining({ code: "CONFLICT" }),
  );
  await service.waitIdle(next.id);
  expect(notes.get(saved.id)?.body).toBe(note.body);
});

it("resets notes and expires both kinds of pending proposal only after the transaction commits", async () => {
  const { service, notes, db, propose } = await setup();
  const saved = notes.create(note, { kind: "user" });
  const creating = service.create();
  service.send(creating.id, "Propose another note.");
  await vi.waitFor(() => expect(service.memoryPending(creating.id)).not.toBeNull());
  await propose({ kind: "update", noteId: saved.id, revision: saved.revision, draft: note });
  const updating = service.create();
  service.send(updating.id, "Update the saved note.");
  await vi.waitFor(() => expect(service.memoryPending(updating.id)).not.toBeNull());
  const pending = [creating.id, updating.id].map((id) => {
    const request = service.memoryPending(id);
    if (!request) throw Error("Missing proposal");
    return { id, proposalId: request.proposalId };
  });

  expect(() => service.resetMemory(2)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
  db.exec(`CREATE TEMP TRIGGER fail_reset_receipt BEFORE INSERT ON events
    WHEN NEW.type = 'memory.settled' AND NEW.session_id = '${updating.id}'
    BEGIN SELECT RAISE(ABORT, 'fixture receipt write failed'); END;`);
  try {
    expect(() => service.resetMemory(1)).toThrow("fixture receipt write failed");
  } finally {
    db.exec("DROP TRIGGER fail_reset_receipt");
  }
  expect(notes.get(saved.id)).toEqual(saved);
  expect(notes.search("CAN").total).toBe(1);
  for (const { id, proposalId } of pending) {
    expect(service.memoryPending(id)?.proposalId).toBe(proposalId);
    expect(
      db.prepare("SELECT 1 FROM events WHERE session_id=? AND type='memory.settled'").get(id),
    ).toBeUndefined();
  }

  expect(service.resetMemory(1)).toBe(1);
  expect(notes.list().total).toBe(0);
  expect(notes.search("CAN").total).toBe(0);
  for (const { id, proposalId } of pending) {
    expect(service.memoryPending(id)).toBeNull();
    expect(() => service.decideMemory(id, proposalId, "approve")).toThrow(
      expect.objectContaining({ code: "CONFLICT" }),
    );
    await service.waitIdle(id);
    const event = db
      .prepare("SELECT payload_json FROM events WHERE session_id=? AND type='memory.settled'")
      .get(id);
    expect(event).toMatchObject({ payload_json: expect.stringContaining('"status":"expired"') });
  }
});

it("recovers committed receipts and expires unconfirmed drafts on startup", async () => {
  const { service, notes, db, reopen } = await setup();
  const saved = service.create();
  service.send(saved.id, "Remember the setup.");
  await vi.waitFor(() => expect(service.memoryPending(saved.id)).not.toBeNull());
  const request = service.memoryPending(saved.id);
  if (!request) throw Error("Missing proposal");
  const receipt = service.decideMemory(saved.id, request.proposalId, "approve");
  await service.waitIdle(saved.id);
  const interrupted = service.create();
  const hub = new SessionHub(db, () => new Date().toISOString());
  const proposalId = randomUUID();
  hub.emit(interrupted.id, { type: "turn.started", turnId: "interrupted" });
  hub.emit(interrupted.id, { type: "memory.proposed", proposalId, callId: "call", turnId: "interrupted" });
  db.prepare("UPDATE sessions SET status='running' WHERE id=?").run(interrupted.id);
  await service.close();
  const restored = reopen();
  await restored.waitReady();
  expect(restored.decideMemory(saved.id, request.proposalId, "approve")).toEqual(receipt);
  expect(restored.memoryPending(interrupted.id)).toBeNull();
  expect(() => restored.decideMemory(interrupted.id, proposalId, "approve")).toThrow(
    expect.objectContaining({ code: "CONFLICT" }),
  );
  const events = db
    .prepare("SELECT payload_json FROM events WHERE session_id=? AND type='memory.settled'")
    .all(interrupted.id);
  expect(JSON.stringify(events)).toContain("expired");
  expect(notes.list().total).toBe(1);
});

it("bounds Unicode search data and uses exact IDs only in the current repository", async () => {
  const { notes } = await setup();
  const body = "CAN ".repeat(20) + "王".repeat(800);
  for (let i = 0; i < 10; i++)
    notes.create({ title: `CAN ${"王".repeat(115)}`, body, tags: [] }, { kind: "user" });
  const authority = {
    read: () => notes,
    write: () => notes,
    record: () => {},
    scrub: (s: string) => s,
    display: (s: string) => s,
    agent: (s: string) => s,
  };
  const hits = searchMemory(authority, { query: "CAN", limit: 10 });
  expect(hits.status).toBe("found");
  expect(cutUtf8(JSON.stringify(hits), 8192)).toBeUndefined();
  expect(searchMemory(authority, { noteId: randomUUID() }).status).toBe("empty");
  const other = await setup();
  const foreign = other.notes.create(note, { kind: "user" });
  expect(searchMemory(authority, { noteId: foreign.id }).status).toBe("empty");
});

it.each(["reject", "stop", "disable", "read-only", "closed-window"] as const)(
  "settles %s without creating a note",
  async (action) => {
    const { service, notes, disable, loseWindow } = await setup();
    const { id } = service.create();
    service.send(id, "Remember the setup.");
    await vi.waitFor(() => expect(service.memoryPending(id)).not.toBeNull());
    const proposal = service.memoryPending(id);
    if (!proposal) throw Error("Missing proposal");
    if (action === "reject") service.decideMemory(id, proposal.proposalId, "reject");
    else if (action === "stop") service.stop(id);
    else if (action === "disable") disable();
    else if (action === "closed-window") loseWindow();
    else service.setMode(id, "read-only");
    expect(() => service.decideMemory(id, proposal.proposalId, "approve")).toThrow(
      expect.objectContaining({ code: "CONFLICT" }),
    );
    await service.waitIdle(id);
    expect(notes.list().total).toBe(0);
    expect(service.memoryPending(id)).toBeNull();
  },
);

it("preserves the approved result when Stop follows immediately and recovery retries confirmation", async () => {
  const { service, notes, db, reopen } = await setup();
  const { id } = service.create();
  service.send(id, "Remember the setup.");
  await vi.waitFor(() => expect(service.memoryPending(id)).not.toBeNull());
  const proposal = service.memoryPending(id);
  if (!proposal) throw Error("Missing proposal");
  const receipt = service.decideMemory(id, proposal.proposalId, "approve");
  service.stop(id);
  await service.waitIdle(id);
  const stored = db
    .prepare("SELECT status,result_json FROM tool_calls WHERE session_id=? AND name='memory_save'")
    .get(id);
  expect(stored).toMatchObject({ status: "ok", result_json: expect.stringContaining("approved") });
  await service.close();
  const restored = reopen();
  await restored.waitReady();
  expect(restored.decideMemory(id, proposal.proposalId, "approve")).toEqual(receipt);
  expect(notes.list().total).toBe(1);
});

it("protects the known credential in memory tool arguments even with Agent masking off", async () => {
  const secret = "local-known-secret";
  const { service, notes, db } = await setup({ ...note, body: secret }, (text) =>
    text.replaceAll(secret, "[REDACTED]"),
  );
  const { id } = service.create();
  service.send(id, "Remember the setup.");
  await service.waitIdle(id);
  expect(service.memoryPending(id)).toBeNull();
  expect(notes.list().total).toBe(0);
  for (const [table, column] of [
    ["events", "payload_json"],
    ["messages", "content_json"],
    ["tool_calls", "args_json"],
  ] as const) {
    expect(JSON.stringify(db.prepare(`SELECT ${column} FROM ${table}`).all())).not.toContain(secret);
  }
});
