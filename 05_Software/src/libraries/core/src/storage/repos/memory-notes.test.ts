import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { openDb, type WorkbenchDatabase } from "../db.js";
import { EventsRepository } from "./events.js";
import { type MemoryNoteActor, MemoryNotesRepository } from "./memory-notes.js";
import { SessionsRepository } from "./sessions.js";

const handles: WorkbenchDatabase[] = [];
const folders: string[] = [];
const user = { kind: "user" } as const;
const sessionId = "ses_00000000000000000000000001";
const timestamp = "2026-12-17T10:00:00.000Z";
const draft = { title: "Hardware setup", body: "Use the reference interface", tags: ["bench"] };
const options = { workbenchId: "wb_test", appVersion: "0" };

afterEach(async () => {
  for (const handle of handles.splice(0)) handle.close();
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function open(file: string, readOnly = false) {
  const handle = await openDb(file, { ...options, readOnly });
  handles.push(handle);
  return {
    handle,
    repo: new MemoryNotesRepository(
      handle.db,
      () => {},
      () => new Date(timestamp),
    ),
  };
}

async function setup() {
  const folder = await mkdtemp(join(tmpdir(), "vera-memory-"));
  folders.push(folder);
  const file = join(folder, "vera.db");
  return { file, ...(await open(file)) };
}

function sourceSession(db: WorkbenchDatabase["db"]): SessionsRepository {
  const sessions = new SessionsRepository(db);
  sessions.create({
    id: sessionId,
    title: "Source",
    created_at: timestamp,
    updated_at: timestamp,
    model_ref: null,
    permission_mode: "ask",
    status: "idle",
    archived: 0,
  });
  const events = new EventsRepository(db);
  const record = (seq: number, event: { type: string }) =>
    events.create({
      session_id: sessionId,
      seq,
      type: event.type,
      payload_json: JSON.stringify(event),
      created_at: timestamp,
    });
  const entries = [
    { type: "message.user", messageId: "questionA", text: "First question" },
    { type: "session.updated", title: "Source" },
    { type: "turn.started", turnId: "stepA", messageId: "questionA" },
    { type: "message.queued", messageId: "neverDelivered", text: "Canceled steering" },
    { type: "message.queued", messageId: "delivered", text: "Accepted steering" },
    { type: "message.delivered", messageIds: ["delivered"] },
    { type: "message.done", messageId: "replyA", text: "First answer" },
    { type: "turn.done", turnId: "stepA", stopReason: "end" },
    { type: "message.user", messageId: "questionB", text: "Second question" },
    { type: "session.updated", title: "Source" },
    { type: "turn.started", turnId: "stepB", messageId: "questionB" },
    { type: "turn.done", turnId: "stepB", stopReason: "end" },
    { type: "turn.started", turnId: "stepC", messageId: "questionC" },
  ];
  for (const [index, event] of entries.entries()) record(index + 1, event);
  return sessions;
}

it("persists exact owned provenance, keeps user edits linked and clears deleted sources", async () => {
  const h = await setup();
  sourceSession(h.handle.db);
  const actor: MemoryNoteActor = {
    kind: "agent",
    source: { sessionId, turnId: "stepA", messageId: "replyA" },
  };
  const note = h.repo.create({ ...draft, title: " Banc \u0219uruburi " }, actor);
  expect(note).toMatchObject({
    revision: 1,
    title: "Banc șuruburi",
    editedBy: "agent",
    source: actor.source,
    createdAt: timestamp,
  });
  const updated = h.repo.update(note.id, note.revision, { ...draft, title: "Revised" }, user);
  expect(updated).toMatchObject({ id: note.id, revision: 2, editedBy: "user", source: actor.source });
  h.handle.close();
  const reopened = await open(h.file);
  expect(reopened.repo.get(note.id)).toEqual(updated);
  new SessionsRepository(reopened.handle.db).delete(sessionId);
  expect(reopened.repo.get(note.id)).toMatchObject({
    id: note.id,
    revision: 3,
    source: null,
    sourceUnavailable: true,
  });
  expect(reopened.repo.search("revised").items).toHaveLength(1);
});

it("guards a counted bulk deletion and leaves other workbenches and source sessions intact", async () => {
  const { handle, file, repo } = await setup();
  sourceSession(handle.db);
  repo.create(draft, user);
  repo.create({ ...draft, title: "Second note" }, user);
  const other = await setup();
  other.repo.create(draft, user);
  const readOnly = await open(file, true);
  expect(() => readOnly.repo.reset(2)).toThrow(expect.objectContaining({ code: "DENIED" }));
  expect(() => repo.reset(1)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
  expect(repo.search("bench").total).toBe(2);
  expect(repo.reset(2)).toBe(2);
  expect(repo.list().total).toBe(0);
  expect(repo.search("bench").total).toBe(0);
  expect(other.repo.list().total).toBe(1);
  expect(handle.db.prepare("SELECT id FROM sessions WHERE id=?").get(sessionId)).toEqual({ id: sessionId });
});

it("links ordinary initiating prompts and delivered steering to their exact turns", async () => {
  const h = await setup();
  sourceSession(h.handle.db);
  for (const [turnId, messageId] of [
    ["stepA", "questionA"],
    ["stepA", "delivered"],
    ["stepB", "questionB"],
    ["stepC", "questionC"],
  ] as const) {
    const source = { sessionId, turnId, messageId };
    expect(h.repo.create(draft, { kind: "agent", source }).source).toEqual(source);
  }
  for (const [turnId, messageId] of [
    ["stepA", "neverDelivered"],
    ["stepB", "delivered"],
    ["stepB", "questionA"],
  ] as const) {
    expect(() => h.repo.create(draft, { kind: "agent", source: { sessionId, turnId, messageId } })).toThrow(
      expect.objectContaining({ code: "INVALID" }),
    );
  }
});

it("uses the literal indexed query, title rank, stable paging, and transactionally updates and deletes search hits", async () => {
  const h = await setup();
  const tagged = h.repo.create({ ...draft, tags: ["Șurub"] }, user);
  const inBody = h.repo.create({ ...draft, body: "Use the ȘURUB from the adapter" }, user);
  const title = h.repo.create({ ...draft, title: "Șurub" }, user);
  const all = h.repo.search('SURUB "*');
  expect(all.total).toBe(3);
  expect(all.items[0]?.id).toBe(title.id);
  expect(h.repo.search("surub", { offset: 1, limit: 1 }).items[0]).toEqual(all.items[1]);
  expect(h.repo.search("surub").items.map(({ id }) => id)).toEqual(
    expect.arrayContaining([tagged.id, inBody.id]),
  );
  expect(h.repo.search('{"*"}')).toEqual({ items: [], total: 0 });
  expect(h.repo.search("unknown")).toEqual({ items: [], total: 0 });
  expect(h.repo.list({ limit: 1 })).toMatchObject({
    total: 3,
    items: [expect.not.objectContaining({ body: expect.anything() })],
  });
  const updated = h.repo.update(title.id, title.revision, { ...draft, title: "Terminal" }, user);
  expect(h.repo.search("surub").total).toBe(2);
  expect(h.repo.search("terminal").items[0]?.id).toBe(title.id);
  h.repo.delete(updated.id, updated.revision);
  expect(h.repo.search("terminal").total).toBe(0);
  expect(h.repo.get(updated.id)).toBeUndefined();
  expect(h.repo.search("surub").total).toBe(2);
});

it("rejects foreign provenance, stale mutations, invalid input and read-only writes", async () => {
  const h = await setup();
  const other = await setup();
  sourceSession(h.handle.db);
  expect(() => other.repo.create(draft, { kind: "agent", source: { sessionId } })).toThrow(
    expect.objectContaining({ code: "INVALID" }),
  );
  expect(() =>
    h.repo.create(draft, { kind: "agent", source: { sessionId, turnId: "stepA", messageId: "questionB" } }),
  ).toThrow(expect.objectContaining({ code: "INVALID" }));
  expect(() => h.repo.create({ ...draft, title: "" }, user)).toThrow(
    expect.objectContaining({ code: "INVALID" }),
  );
  const note = h.repo.create(draft, user);
  expect(other.repo.get(note.id)).toBeUndefined();
  expect(other.repo.list().total).toBe(0);
  const changed = h.repo.update(note.id, note.revision, { ...draft, title: "new" }, user);
  expect(() => h.repo.update(note.id, note.revision, draft, user)).toThrow(
    expect.objectContaining({ code: "CONFLICT" }),
  );
  expect(() => h.repo.delete(note.id, note.revision)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
  expect(h.repo.get(note.id)).toEqual(changed);
  const reader = await open(h.file, true);
  expect(reader.repo.get(note.id)).toEqual(changed);
  expect(() => reader.repo.delete(note.id, changed.revision)).toThrow(
    expect.objectContaining({ code: "DENIED" }),
  );
});

it("shares an outer transaction with a confirmation receipt", async () => {
  const h = await setup();
  const db = h.handle.db;
  expect(
    db.transaction(() => {
      h.repo.create(draft, user);
      throw new Error("receipt failed");
    }),
  ).toThrow("receipt failed");
  expect(h.repo.list().total).toBe(0);
  expect(h.repo.search("setup").total).toBe(0);
});
