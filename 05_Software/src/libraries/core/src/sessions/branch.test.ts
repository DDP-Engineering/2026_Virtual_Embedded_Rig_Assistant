import { foldSessionEvents, permissionModeSchema, type SessionEvent, type SessionState } from "@vera/shared";
import { expect, it } from "vitest";
import { DelegationsRepository } from "../storage/repos/delegations.js";
import { branchSetup, type Env, oversized, recordedSession } from "./branch.test-support.js";
import { SessionService } from "./service.js";

const leftOut = ["change.recorded", "artifact.saved", "session.imported", "session.branched"];
const code = (value: string) => expect.objectContaining({ code: value });
const branch = async (env: Env, id: string, beforeTurnId: string | null) =>
  (await env.service.branch(id, { beforeTurnId, takeMessage: false })).session.id;
/** What the ticket lets a branch change in the folded conversation. */
const conversation = (state: SessionState) => {
  const { changes: _c, artifacts: _a, recordedCompactionUsage: _r, branchedFrom: _b, ...rest } = state;
  const { status: _s, title: _t, reasoning: _e, promptRoles: _p, advanced: _v, ...kept } = rest;
  return { ...kept, turns: kept.turns.map(({ recordedUsage: _, ...turn }) => turn) };
};
const tables = (env: Env) =>
  Object.fromEntries(
    ["sessions", "events", "messages", "todos", "tool_calls", "approvals", "changes", "artifacts"].map(
      (table) => [table, env.host.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()],
    ),
  );
const sql = (env: Env, text: string, ...values: unknown[]) => env.host.db.prepare(text).run(...values);

it("holds exactly what was stored before the turn, for every kind of turn and at the end", async () => {
  const env = await branchSetup();
  const { id, before } = await recordedSession(env);
  const original = tables(env);
  const events = env.rows("events", id);
  const messages = env.rows("messages", id);
  expect(events.some((row) => row.type === "context.compacted")).toBe(true);
  expect(env.service.get(id).snapshot.turns.map((turn) => turn.history)).toEqual(
    before.map((counts) => counts.messages),
  );
  expect(before[3]?.messages).toBe(before[2]?.messages);

  const cuts = before.map(({ turnId, ...counts }) => ({
    turnId,
    messages: counts.messages,
    events: events.findIndex(
      (row, index) =>
        index >= counts.events && ["message.user", "plan.review.submitted"].includes(String(row.type)),
    ),
  }));
  for (const cut of [...cuts, { turnId: null, messages: messages.length, events: events.length }]) {
    const copy = await branch(env, id, cut.turnId);
    const kept = events.slice(0, cut.events).filter((row) => !leftOut.includes(String(row.type)));
    const own = env.rows("events", copy);
    expect(own.slice(0, kept.length)).toEqual(
      kept.map((row, index) => ({ ...row, session_id: copy, seq: index + 1 })),
    );
    expect(own.slice(kept.length).map((row) => row.type)).toEqual(["session.branched", "session.updated"]);
    expect(env.rows("messages", copy)).toEqual(
      messages.slice(0, cut.messages).map((row) => ({ ...row, session_id: copy })),
    );
    const prefix = foldSessionEvents(
      events.slice(0, cut.events).map((row) => JSON.parse(String(row.payload_json)) as SessionEvent),
    );
    const state = env.service.get(copy).snapshot;
    expect(conversation(state)).toEqual(conversation(prefix));
    expect(state.branchedFrom).toEqual({
      sessionId: id,
      title: env.service.get(id).snapshot.title,
      afterItemId: prefix.items.at(-1)?.id ?? null,
    });
    const todos = env.rows("todos", copy);
    expect(todos.map((row) => JSON.parse(String(row.items_json)))).toEqual(
      prefix.planRevision ? [prefix.todos] : [],
    );
    for (const table of ["tool_calls", "approvals", "changes", "artifacts"])
      expect(env.rows(table, copy)).toEqual([]);
    await env.service.delete(copy);
  }
  expect(tables(env)).toEqual(original);
}, 60_000);

it("returns the message of the turn it leaves out, and nothing at the end or without the request", async () => {
  const env = await branchSetup();
  const { id, before } = await recordedSession(env);
  const [first, , rejected, , review] = before.map((turn) => turn.turnId);
  sql(
    env,
    `UPDATE events SET payload_json=json_set(payload_json,'$.images',json('["docs/board.png"]'))
     WHERE session_id=? AND type='message.user' AND json_extract(payload_json,'$.text')='tools READFILE'`,
    id,
  );
  await env.restart();
  const draft = async (beforeTurnId: string | null | undefined, takeMessage = true) =>
    (await env.service.branch(id, { beforeTurnId: beforeTurnId ?? null, takeMessage })).draft;
  expect(await draft(first)).toEqual({ text: "tools READFILE", images: ["docs/board.png"] });
  expect(await draft(rejected)).toEqual({ text: oversized, images: [] });
  expect((await draft(review))?.text).toContain("<plan-review>");
  expect(await draft(first, false)).toBeNull();
  expect(await draft(null)).toBeNull();
}, 60_000);

it("withdraws a message that was still waiting at the cut", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  await env.turn(id, "First");
  env.record(id, { type: "message.queued", messageId: "waiting", text: "Not delivered", timestamp: 1 });
  const second = await env.turn(id, "Second");
  const copy = await branch(env, id, second);
  expect(env.service.get(copy).snapshot.items.map((item) => item.kind)).toEqual(["user", "assistant"]);
  expect(env.events(copy).at(-3)).toEqual({ type: "message.withdrawn", messageIds: ["waiting"] });
});

it("leaves out the key of an imported chat, so the chat can be imported again", async () => {
  const env = await branchSetup();
  const key = "a".repeat(64);
  const messages = [{ role: "user", text: "Ask" }] as const;
  const id = env.service.importExternalTranscript(key, "Chat", messages)?.id ?? "";
  const copy = await branch(env, id, null);
  expect(env.events(copy).map((event) => event.type)).not.toContain("session.imported");
  await env.service.delete(id);
  expect(env.service.importExternalTranscript(key, "Chat", messages)).not.toBeNull();
});

it("names only its direct original, and keeps the origin across a restart", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  await env.turn(id, "Reset circuit");
  const first = await branch(env, id, null);
  const second = await branch(env, first, null);
  expect(env.events(second).filter((event) => event.type === "session.branched")).toEqual([
    { type: "session.branched", sessionId: first, title: "Reset circuit (2)", cacheKey: id },
  ]);
  const live = env.service.get(second).snapshot;
  await env.restart();
  expect(env.service.get(second).snapshot).toEqual(live);
});

it("cuts a branch before a copied turn where it cuts the original", async () => {
  const env = await branchSetup();
  const { id, before } = await recordedSession(env);
  const copy = await branch(env, id, null);
  const content = (session: string) => ({
    events: env
      .rows("events", session)
      .slice(0, -2)
      .map((row) => [row.type, row.payload_json, row.created_at]),
    messages: env.rows("messages", session).map((row) => row.content_json),
    todos: env.rows("todos", session).map((row) => row.items_json),
  });
  for (const { turnId } of before)
    expect(content(await branch(env, copy, turnId))).toEqual(content(await branch(env, id, turnId)));
}, 60_000);

it("starts idle with new dates, also after a turn that failed", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  await env.turn(id, "First");
  env.gateway.stream = async function* () {
    yield { type: "error", error: { code: "INVALID", messageKey: "errors.INVALID" }, aborted: false };
  };
  await env.turn(id, "Second", "error");
  expect(env.service.list()).toMatchObject([{ status: "error" }]);
  const now = "2026-02-03T04:05:06.000Z";
  env.host.clock = { ...env.host.clock, now: () => new Date(now) };
  const { session } = await env.service.branch(id, { beforeTurnId: null, takeMessage: false });
  expect(session).toMatchObject({ status: "idle", createdAt: now, updatedAt: now });
  expect(env.service.list().find((entry) => entry.id === session.id)).toEqual(session);
  expect(env.service.get(session.id).snapshot.status).toBe("idle");
});

it("branches a running session without disturbing its turn or its rows", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  const first = await env.turn(id, "First READFILE");
  let release = () => {};
  const reached = new Promise<void>((arrived) => {
    env.acts.set("HELD", () => {
      arrived();
      return new Promise<void>((done) => {
        release = done;
      });
    });
  });
  const { turnId } = env.service.send(id, "HELD READFILE");
  await reached;
  const original = tables(env);
  const seen: SessionEvent[] = [];
  const off = env.service.subscribe(id, env.service.revision(id).seq, (_seq, event) => seen.push(event));
  await expect(branch(env, id, null)).rejects.toEqual(code("BUSY"));
  expect(tables(env)).toEqual(original);
  const copies = [await branch(env, id, first), await branch(env, id, turnId)];
  expect(copies.map((copy) => env.rows("messages", copy).length)).toEqual([0, 4]);
  expect(env.service.get(copies[1] ?? "").snapshot).toMatchObject({ status: "idle", activeTurnId: null });
  const own = (rows: unknown[]) =>
    (rows as { id?: string; session_id?: string }[]).filter((row) => (row.session_id ?? row.id) === id);
  const now = tables(env);
  for (const [table, rows] of Object.entries(original)) expect(own(now[table] ?? [])).toEqual(own(rows));
  expect(seen).toEqual([]);
  off();
  release();
  expect((await env.service.waitIdle(id))?.stopReason).toBe("end");
  expect(env.rows("messages", id)).toHaveLength(8);
  const request = () => JSON.stringify(env.gateway.requests.at(-1)?.messages).replace(/call\d+/g, "call");
  const disturbed = request();
  const plain = env.service.create().id;
  await env.turn(plain, "First READFILE");
  await env.turn(plain, "HELD READFILE");
  expect(disturbed).toBe(request());
});

it("branches an archived session and leaves it archived", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  const turnId = await env.turn(id, "First");
  env.service.setArchived(id, true);
  const original = tables(env);
  for (const beforeTurnId of [turnId, null]) {
    const { session } = await env.service.branch(id, { beforeTurnId, takeMessage: false });
    expect(session).toMatchObject({ archived: false, status: "idle" });
    await env.service.delete(session.id);
  }
  expect(tables(env)).toEqual(original);
});

it("starts a branch of a Bypass session in Ask and keeps every other mode", async () => {
  const env = await branchSetup();
  for (const mode of permissionModeSchema.options) {
    const { session } = await env.service.branch(env.service.create(null, mode).id, {
      beforeTurnId: null,
      takeMessage: false,
    });
    const expected = mode === "bypass" ? "ask" : mode;
    expect(session.mode).toBe(expected);
    expect(env.service.get(session.id).snapshot.mode).toBe(expected);
  }
});

it("takes the settings the original has now, not those it had at the cut", async () => {
  const env = await branchSetup();
  const id = env.service.create("openai/old").id;
  env.service.setAdvanced(id, "toolCallsPerTurn", 40);
  env.service.setAdvanced(id, "noOutputTimeout", 90);
  env.record(id, { type: "session.updated", reasoning: "low" });
  const first = await env.turn(id, "First");
  const second = await env.turn(id, "Second");
  env.service.setModel(id, "openai/new");
  env.record(id, { type: "session.updated", reasoning: "high" });
  env.service.setRole(id, "embedded");
  env.service.setAdvanced(id, "toolCallsPerTurn", 60);
  env.service.setAdvanced(id, "noOutputTimeout", null);
  env.service.setMode(id, "auto-edit");
  await env.restart();
  const { advanced, mode, modelRef, reasoning, promptRoles } = env.service.get(id).snapshot;
  expect({ advanced, mode, modelRef, reasoning, promptRoles }).toEqual({
    advanced: { toolCallsPerTurn: 60 },
    mode: "auto-edit",
    modelRef: "openai/new",
    reasoning: "high",
    promptRoles: ["embedded"],
  });
  for (const cut of [first, second, null]) {
    const { session } = await env.service.branch(id, { beforeTurnId: cut, takeMessage: false });
    expect(session).toMatchObject({ mode, modelRef });
    expect(env.service.get(session.id).snapshot).toMatchObject({ mode, modelRef, reasoning, promptRoles });
    expect(env.service.get(session.id).snapshot.advanced).toEqual(advanced);
  }
});

it("numbers the titles of branches and keeps them within 60 characters", async () => {
  const env = await branchSetup();
  const titled = (title: string) => {
    const id = env.service.create().id;
    if (title) env.service.rename(id, title);
    return id;
  };
  const title = async (id: string) =>
    (await env.service.branch(id, { beforeTurnId: null, takeMessage: false })).session;
  const id = titled("Reset circuit");
  const second = await title(id);
  expect(second.title).toBe("Reset circuit (2)");
  expect((await title(id)).title).toBe("Reset circuit (3)");
  expect((await title(second.id)).title).toBe("Reset circuit (4)");
  await env.service.delete(second.id);
  expect((await title(id)).title).toBe("Reset circuit (2)");
  expect((await title(titled("Board (7)"))).title).toBe("Board (7) (2)");
  const renamed = await title(titled("Register map"));
  env.service.rename(renamed.id, "Register map (2024)");
  expect((await title(renamed.id)).title).toBe("Register map (2024) (2)");
  const full = await title(titled("x".repeat(60)));
  expect(full.title).toBe(`${"x".repeat(55)}… (2)`);
  expect(full.title).toHaveLength(60);
  const untitled = await title(titled(""));
  expect(untitled.title).toBe("");
  await env.turn(untitled.id, "Named by its first message");
  expect(env.service.get(untitled.id).snapshot.title).toBe("Named by its first message");
});

it("refuses an unknown turn and a turn recorded without its number of rows", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  const turnId = await env.turn(id, "First");
  sql(
    env,
    "UPDATE events SET payload_json=json_remove(payload_json,'$.history') WHERE session_id=? AND type='turn.started'",
    id,
  );
  await env.restart();
  const original = tables(env);
  await expect(branch(env, id, "missing")).rejects.toEqual(code("NOT_FOUND"));
  await expect(branch(env, id, turnId)).rejects.toEqual(code("NOT_FOUND"));
  await expect(branch(env, "ses_00000000000000000000000000", null)).rejects.toEqual(code("NOT_FOUND"));
  expect(tables(env)).toEqual(original);
  expect(env.rows("messages", await branch(env, id, null))).toHaveLength(2);
});

it("refuses a read-only workbench and a delegated child session", async () => {
  const env = await branchSetup();
  const parent = env.service.create().id;
  const child = env.service.create().id;
  new DelegationsRepository(env.host.db).create("request", {
    parent_session_id: parent,
    child_session_id: child,
    request_hash: "hash",
    turn_id: "turn",
    message_id: "message",
  });
  const original = tables(env);
  await expect(branch(env, child, null)).rejects.toEqual(code("DENIED"));
  const readOnly = new SessionService({ ...env.host, readOnly: true });
  await expect(readOnly.branch(parent, { beforeTurnId: null, takeMessage: false })).rejects.toEqual(
    code("DENIED"),
  );
  await readOnly.close();
  expect(tables(env)).toEqual(original);
});

it("refuses a session that is being deleted and a workbench that is closing", async () => {
  const env = await branchSetup();
  const [removed = "", kept = ""] = [env.service.create().id, env.service.create().id];
  const deletion = env.service.delete(removed);
  await expect(branch(env, removed, null)).rejects.toEqual(code("BUSY"));
  await deletion;
  const original = tables(env);
  const { service } = env;
  const restarted = env.restart();
  await expect(service.branch(kept, { beforeTurnId: null, takeMessage: false })).rejects.toEqual(
    code("BUSY"),
  );
  await restarted;
  expect(tables(env)).toEqual(original);
});

it("leaves nothing behind when the last write fails, and succeeds afterwards", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  const turnId = await env.turn(id, "First READFILE");
  const original = tables(env);
  env.host.db.exec(`CREATE TEMP TRIGGER refused BEFORE INSERT ON events
    WHEN NEW.type='session.updated' AND EXISTS(
      SELECT 1 FROM events WHERE session_id=NEW.session_id AND type='session.branched')
    BEGIN SELECT RAISE(ABORT,'disk full'); END`);
  for (const cut of [turnId, null]) await expect(branch(env, id, cut)).rejects.toThrow("disk full");
  expect(tables(env)).toEqual(original);
  env.host.db.exec("DROP TRIGGER refused");
  expect(env.rows("messages", await branch(env, id, null))).toHaveLength(4);
});

it("never opens a branch as an unused session", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  const copy = await branch(env, id, null);
  expect(env.service.create(null, "ask", true).id).toBe(id);
  env.service.setArchived(id, true);
  const fresh = env.service.create(null, "ask", true).id;
  expect(fresh).not.toBe(copy);
  expect(env.service.create(null, "ask", true).id).toBe(fresh);
});

it("keeps the cuts right when recovery adds a missing tool result", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  await env.turn(id, "First READFILE");
  const second = await env.turn(id, "Second");
  await env.turn(id, "Third");
  // The first turn ends with two tool calls that have no result, as after a crash.
  sql(env, "DELETE FROM messages WHERE session_id=? AND seq IN (3,4)", id);
  sql(env, "UPDATE messages SET seq=seq-2 WHERE session_id=? AND seq>4", id);
  sql(
    env,
    `UPDATE messages SET content_json=json_insert(content_json,'$.content[#]',
       json_set(json_extract(content_json,'$.content[0]'),'$.id','other')) WHERE session_id=? AND seq=2`,
    id,
  );
  sql(
    env,
    `UPDATE events SET payload_json=json_set(payload_json,'$.history',json_extract(payload_json,'$.history')-2)
     WHERE session_id=? AND type='turn.started' AND json_extract(payload_json,'$.history')>0`,
    id,
  );
  sql(env, "UPDATE sessions SET status='running' WHERE id=?", id);
  await env.restart();
  const kept = ["user", "assistant", "toolResult", "toolResult"];
  expect(env.rows("messages", id).map((row) => row.role)).toEqual([
    ...kept,
    ...["user", "assistant", "user", "assistant"],
  ]);
  expect(env.service.get(id).snapshot.turns.map((turn) => turn.history)).toEqual([0, 4, 6]);
  const copy = await branch(env, id, second);
  expect(env.rows("messages", copy).map((row) => row.role)).toEqual(kept);
});
