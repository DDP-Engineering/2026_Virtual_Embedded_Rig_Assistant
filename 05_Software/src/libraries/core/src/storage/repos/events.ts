import {
  type MachineSnapshot,
  machineSnapshotSchema,
  type PromptRole,
  promptProfileSchema,
  promptRolesOfProfile,
  promptRolesSchema,
} from "@vera/shared";
import type Database from "better-sqlite3";

export interface EventRow {
  session_id: string;
  seq: number;
  type: string | null;
  payload_json: string;
  created_at: string | null;
}
const inserts = new WeakMap<Database.Database, Database.Statement>();
export class EventsRepository {
  constructor(private readonly db: Database.Database) {}
  create(row: EventRow): EventRow {
    if (!Number.isSafeInteger(row.seq) || row.seq < 0)
      throw new RangeError("seq must be a nonnegative safe integer");
    let insert = inserts.get(this.db);
    if (!insert) {
      insert = this.db.prepare(
        "INSERT INTO events(session_id,seq,type,payload_json,created_at) VALUES (@session_id,@seq,@type,@payload_json,@created_at)",
      );
      inserts.set(this.db, insert);
    }
    insert.run(row);
    const { session_id, seq, type, payload_json, created_at } = row;
    return { session_id, seq, type, payload_json, created_at };
  }
  get(sessionId: string, seq: number): EventRow | undefined {
    return this.db.prepare("SELECT * FROM events WHERE session_id=? AND seq=?").get(sessionId, seq) as
      | EventRow
      | undefined;
  }
  list(sessionId: string, afterSeq = -1): EventRow[] {
    return this.db
      .prepare("SELECT * FROM events WHERE session_id=? AND seq>? ORDER BY seq")
      .all(sessionId, afterSeq) as EventRow[];
  }
  latestReasoning(sessionId: string): string | null {
    const row = this.db
      .prepare(
        "SELECT json_extract(payload_json,'$.reasoning') AS reasoning FROM events WHERE session_id=? AND type='session.updated' AND json_type(payload_json,'$.reasoning') IS NOT NULL ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId) as { reasoning: string | null } | undefined;
    return row?.reasoning ?? null;
  }
  promptRoles(sessionId: string): PromptRole[] | undefined {
    const row = this.db
      .prepare(
        "SELECT json_extract(payload_json,'$.promptRoles') AS roles, json_extract(payload_json,'$.promptProfile') AS profile FROM events WHERE session_id=? AND type='session.updated' AND (json_type(payload_json,'$.promptRoles') IS NOT NULL OR json_type(payload_json,'$.promptProfile') IS NOT NULL) ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId) as { roles: string | null; profile: string | null } | undefined;
    if (!row) return undefined;
    if (row.roles !== null) {
      const roles = promptRolesSchema.safeParse(JSON.parse(row.roles));
      return roles.success ? roles.data : undefined;
    }
    const profile = promptProfileSchema.safeParse(row.profile);
    return profile.success ? promptRolesOfProfile(profile.data) : undefined;
  }
  environmentChoice(sessionId: string): { on: false } | { on: true; snapshot: MachineSnapshot } | undefined {
    const row = this.db
      .prepare(
        "SELECT json_extract(payload_json,'$.environmentContext') AS context, json_extract(payload_json,'$.environment') AS snapshot FROM events WHERE session_id=? AND type='session.updated' AND json_type(payload_json,'$.environmentContext') IS NOT NULL ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId) as { context: number; snapshot: string | null } | undefined;
    if (!row) return undefined;
    if (!row.context || row.snapshot === null) return { on: false };
    const parsed = machineSnapshotSchema.safeParse(JSON.parse(row.snapshot));
    return parsed.success ? { on: true, snapshot: parsed.data } : { on: false };
  }
  hasTurn(sessionId: string): boolean {
    return !!this.db
      .prepare("SELECT 1 FROM events WHERE session_id=? AND type='turn.started' LIMIT 1")
      .get(sessionId);
  }
  /** True while no turn of a branch has left a message in the transcript, which has `rows` rows now. */
  awaitsBranchNote(sessionId: string, rows: number): boolean {
    return !!this.db
      .prepare(`SELECT 1 FROM events b WHERE b.session_id=? AND b.type='session.branched' AND NOT EXISTS (
        SELECT 1 FROM events t WHERE t.session_id=b.session_id AND t.seq>b.seq AND t.type='turn.started'
          AND json_extract(t.payload_json,'$.history')<?
      )`)
      .get(sessionId, rows);
  }
  /** The key under which the provider may have cached the copied conversation of a branch. */
  cacheKey(sessionId: string): string | undefined {
    return this.db
      .prepare(
        "SELECT json_extract(payload_json,'$.cacheKey') FROM events WHERE session_id=? AND type='session.branched'",
      )
      .pluck()
      .get(sessionId) as string | undefined;
  }
  /** The title a branch got when it was made. */
  firstBranchTitle(sessionId: string): string | undefined {
    const row = this.db
      .prepare(
        `SELECT json_extract(payload_json,'$.title') AS title FROM events
         WHERE session_id=@sessionId AND type='session.updated'
           AND seq>(SELECT seq FROM events WHERE session_id=@sessionId AND type='session.branched')
         ORDER BY seq LIMIT 1`,
      )
      .get({ sessionId }) as { title: string } | undefined;
    return row?.title;
  }
  /** Moves the cut of the later turns when a row is inserted in the transcript at `index`. */
  shiftHistory(sessionId: string, index: number): void {
    this.db
      .prepare(
        `UPDATE events SET payload_json=json_set(payload_json,'$.history',json_extract(payload_json,'$.history')+1)
         WHERE session_id=? AND type='turn.started' AND json_extract(payload_json,'$.history')>=?`,
      )
      .run(sessionId, index);
  }
  initialNextSteps(sessionId: string): boolean {
    const row = this.db
      .prepare(
        "SELECT json_type(payload_json, '$.suggestNextSteps') AS enabled FROM events WHERE session_id=? AND seq=1 AND type='session.updated'",
      )
      .get(sessionId) as { enabled: string | null } | undefined;
    return row?.enabled === "true";
  }
  hasExternalImport(key: string): boolean {
    return !!this.db
      .prepare(`SELECT 1 FROM sessions s WHERE EXISTS (
        SELECT 1 FROM events e WHERE e.session_id=s.id AND e.seq=2 AND e.type='session.imported'
          AND json_extract(e.payload_json,'$.key')=?
      ) LIMIT 1`)
      .get(key);
  }
  messageTexts(sessionId: string, fragment?: string): string[] {
    const messages =
      "SELECT payload_json FROM events WHERE session_id=? AND type IN ('message.user','message.queued','message.done')";
    const stored = JSON.stringify(fragment ?? "")
      .slice(1, -1)
      .replace(/[\\%_]/g, "\\$&");
    const rows =
      fragment === undefined
        ? this.db.prepare(`${messages} ORDER BY seq`).all(sessionId)
        : this.db
            .prepare(
              `${messages} AND (payload_json LIKE ? ESCAPE '\\' OR instr(payload_json,char(8490)) OR instr(payload_json,char(304))) ORDER BY seq`,
            )
            .all(sessionId, `%${stored}%`);
    return (rows as { payload_json: string }[]).map(
      (row) => (JSON.parse(row.payload_json) as { text: string }).text,
    );
  }
  delete(sessionId: string, seq: number): boolean {
    return this.db.prepare("DELETE FROM events WHERE session_id=? AND seq=?").run(sessionId, seq).changes > 0;
  }
}
