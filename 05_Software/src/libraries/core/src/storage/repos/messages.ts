import type Database from "better-sqlite3";

export interface MessageRow {
  session_id: string;
  seq: number;
  role: string | null;
  content_json: string;
  created_at: string | null;
}
/** The insert of each connection, compiled once: repositories are created per use. */
const inserts = new WeakMap<Database.Database, Database.Statement>();
/** Verbatim message JSON and caller-assigned sequence, without model/runtime coupling. */
export class MessagesRepository {
  constructor(private readonly db: Database.Database) {}
  create(row: MessageRow): MessageRow {
    if (!Number.isSafeInteger(row.seq) || row.seq < 0)
      throw new RangeError("seq must be a nonnegative safe integer");
    let insert = inserts.get(this.db);
    if (!insert) {
      insert = this.db.prepare(
        "INSERT INTO messages(session_id,seq,role,content_json,created_at) VALUES (@session_id,@seq,@role,@content_json,@created_at)",
      );
      inserts.set(this.db, insert);
    }
    insert.run(row);
    // Every column was given, so the stored row is this one: no read back.
    const { session_id, seq, role, content_json, created_at } = row;
    return { session_id, seq, role, content_json, created_at };
  }
  get(sessionId: string, seq: number): MessageRow | undefined {
    return this.db.prepare("SELECT * FROM messages WHERE session_id=? AND seq=?").get(sessionId, seq) as
      | MessageRow
      | undefined;
  }
  /** The number of stored messages, without reading them: callers that need only the count run per event. */
  count(sessionId: string): number {
    return (
      this.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE session_id=?").get(sessionId) as { n: number }
    ).n;
  }
  list(sessionId: string): MessageRow[] {
    return this.db
      .prepare("SELECT * FROM messages WHERE session_id=? ORDER BY seq")
      .all(sessionId) as MessageRow[];
  }
  /** Keep rejected attachment references for the transcript while omitting their pixels from model history. */
  omitRejectedImages(sessionId: string, afterSeq: number): void {
    this.db
      .prepare(
        `UPDATE messages SET content_json = json_set(content_json, '$.imagesRejected', json('true'))
         WHERE session_id = ? AND seq > ? AND role = 'user' AND json_type(content_json, '$.images') = 'array'`,
      )
      .run(sessionId, afterSeq);
  }
  /** A user row exists only after its message is admitted to the runtime transcript. */
  hasUserImage(sessionId: string, path: string): boolean {
    return (
      this.db
        .prepare(
          `SELECT 1 FROM messages AS message
       JOIN json_each(message.content_json, '$.images') AS image
       WHERE message.session_id = ? AND message.role = 'user'
         AND json_type(message.content_json, '$.images') = 'array'
         AND image.type = 'text' AND image.value = ?
       LIMIT 1`,
        )
        .get(sessionId, path) !== undefined
    );
  }
  delete(sessionId: string, seq: number): boolean {
    return (
      this.db.prepare("DELETE FROM messages WHERE session_id=? AND seq=?").run(sessionId, seq).changes > 0
    );
  }
}
