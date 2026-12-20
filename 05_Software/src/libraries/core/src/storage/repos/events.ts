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
/** The insert of each connection, compiled once: repositories are created per use. */
const inserts = new WeakMap<Database.Database, Database.Statement>();
/** Persisted-event rows; replay/live semantics belong to the session engine. */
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
    // Every column was given, so the stored row is this one: no read back.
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
  /**
   * The prompt roles the session recorded at its first request (none or one), if any; a session that
   * recorded the older profile reads core as no role and policy as Electronics assistant (REQ-FUNC-1d0e3cf1).
   */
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
  /**
   * The Environment context choice recorded at the session's first request, with its snapshot when it is on
   * (REQ-FUNC-a1cd50fc); undefined when none was recorded. A recorded "on" without a valid snapshot reads as off.
   */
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
  /** The session has started a turn: a session from before prompt profiles has one and no recorded choice. */
  hasTurn(sessionId: string): boolean {
    return !!this.db
      .prepare("SELECT 1 FROM events WHERE session_id=? AND type='turn.started' LIMIT 1")
      .get(sessionId);
  }
  /** The preference captured by the first session event, before any turn. */
  initialNextSteps(sessionId: string): boolean {
    const row = this.db
      .prepare(
        "SELECT json_type(payload_json, '$.suggestNextSteps') AS enabled FROM events WHERE session_id=? AND seq=1 AND type='session.updated'",
      )
      .get(sessionId) as { enabled: string | null } | undefined;
    return row?.enabled === "true";
  }
  /** Checks the durable marker even if the corresponding session is archived. */
  hasExternalImport(key: string): boolean {
    return !!this.db
      .prepare(`SELECT 1 FROM sessions s WHERE EXISTS (
        SELECT 1 FROM events e WHERE e.session_id=s.id AND e.seq=2 AND e.type='session.imported'
          AND json_extract(e.payload_json,'$.key')=?
      ) LIMIT 1`)
      .get(key);
  }
  /**
   * The message texts of a session. With `fragment` (printable ASCII), only the rows whose text can
   * contain it without regard to case are read and parsed: a superset the caller checks again.
   */
  messageTexts(sessionId: string, fragment?: string): string[] {
    const messages =
      "SELECT payload_json FROM events WHERE session_id=? AND type IN ('message.user','message.queued','message.done')";
    // The fragment as the stored JSON spells it, with the LIKE wildcards taken literally.
    const stored = JSON.stringify(fragment ?? "")
      .slice(1, -1)
      .replace(/[\\%_]/g, "\\$&");
    const rows =
      fragment === undefined
        ? this.db.prepare(`${messages} ORDER BY seq`).all(sessionId)
        : this.db
            .prepare(
              // LIKE folds ASCII case only; U+212A and U+0130 are the two other characters whose
              // JavaScript lower case contains an ASCII letter, so their rows are always kept.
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
