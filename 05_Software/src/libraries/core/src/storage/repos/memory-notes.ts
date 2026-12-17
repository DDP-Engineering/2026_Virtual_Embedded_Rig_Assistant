import { randomUUID } from "node:crypto";
import {
  type MemoryNote,
  type MemoryNoteInput,
  type MemoryNoteMetadata,
  type MemoryNoteSource,
  type MemoryPage,
  memoryNoteIdSchema,
  memoryNoteInputSchema,
  memoryNoteMetadataSchema,
  memoryNoteRevisionSchema,
  memoryNoteSchema,
  memoryNoteSourceSchema,
  memoryPageSchema,
  memoryQuerySchema,
  memoryResetCountSchema,
  veraError,
} from "@vera/shared";
import type Database from "better-sqlite3";
import type { ZodType } from "zod";

/** The host supplies trusted attribution. The model only supplies note content. */
export type MemoryNoteActor = { kind: "user" } | { kind: "agent"; source: MemoryNoteSource };
export type MemoryNoteMatch = MemoryNoteMetadata & { excerpt: string };
export interface MemoryNotePage<T = MemoryNoteMetadata> {
  items: T[];
  total: number;
}

interface NoteRow {
  id: string;
  revision: number;
  title: string;
  tags: string;
  createdAt: string;
  updatedAt: string;
  editedBy: MemoryNote["editedBy"];
  sessionId: string | null;
  turnId: string | null;
  messageId: string | null;
  sourceUnavailable: 0 | 1;
}

const fields =
  "m.id,m.revision,m.title,m.tags,m.created_at AS createdAt,m.updated_at AS updatedAt," +
  "m.edited_by AS editedBy,m.source_session_id AS sessionId,m.source_turn_id AS turnId," +
  "m.source_message_id AS messageId,m.source_unavailable AS sourceUnavailable";

function checked<T>(schema: ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw veraError("INVALID");
  return parsed.data;
}

function metadata({
  tags,
  sessionId,
  turnId,
  messageId,
  sourceUnavailable,
  ...row
}: NoteRow): MemoryNoteMetadata {
  return checked(memoryNoteMetadataSchema, {
    ...row,
    tags: JSON.parse(tags),
    source: sessionId ? { sessionId, ...(turnId && { turnId }), ...(messageId && { messageId }) } : null,
    sourceUnavailable: sourceUnavailable === 1,
  });
}

/** Indexed note operations on one captured workbench database. */
export class MemoryNotesRepository {
  constructor(
    private readonly db: Database.Database,
    private readonly authorize: (write: boolean) => void,
    private readonly now: () => Date,
  ) {}

  list(page: MemoryPage = {}): MemoryNotePage {
    const total = this.count();
    const { offset, limit } = checked(memoryPageSchema, page);
    const rows = this.db
      .prepare(`SELECT ${fields} FROM memory_notes m ORDER BY m.updated_at DESC,m.id LIMIT ? OFFSET ?`)
      .all(limit, offset) as NoteRow[];
    return { items: rows.map(metadata), total };
  }

  count(): number {
    this.authorize(false);
    return this.savedCount();
  }

  search(input: string, page: MemoryPage = {}): MemoryNotePage<MemoryNoteMatch> {
    this.authorize(false);
    const { offset, limit } = checked(memoryPageSchema, page);
    const query = checked(memoryQuerySchema, input);
    const terms = [...new Set(query.match(/[\p{L}\p{N}_][\p{L}\p{N}\p{M}_]*/gu) ?? [])];
    if (!terms.length) return { items: [], total: 0 };
    const literal = terms.map((term) => `"${term}"`).join(" OR ");
    const { total } = this.db
      .prepare("SELECT count(*) AS total FROM memory_notes_fts WHERE memory_notes_fts MATCH ?")
      .get(literal) as { total: number };
    const rows = this.db
      .prepare(
        `SELECT ${fields},snippet(memory_notes_fts,1,'','','…',20) AS excerpt
         FROM memory_notes_fts JOIN memory_notes m ON m.row_id=memory_notes_fts.rowid
         WHERE memory_notes_fts MATCH ? ORDER BY
           (m.row_id IN (SELECT rowid FROM memory_notes_fts WHERE memory_notes_fts MATCH ?)) DESC,
           bm25(memory_notes_fts, 10.0, 1.0, 3.0),m.updated_at DESC,m.id LIMIT ? OFFSET ?`,
      )
      .all(literal, `title : (${literal})`, limit, offset) as (NoteRow & { excerpt: string })[];
    return {
      items: rows.map(({ excerpt, ...row }) => ({
        ...metadata(row),
        excerpt: Array.from(excerpt).slice(0, 320).join(""),
      })),
      total,
    };
  }

  get(id: string): MemoryNote | undefined {
    this.authorize(false);
    return this.read(checked(memoryNoteIdSchema, id));
  }

  create(input: MemoryNoteInput, actor: MemoryNoteActor): MemoryNote {
    this.assertWritable();
    return this.db.transaction(() => {
      const { title, body, tags } = checked(memoryNoteInputSchema, input);
      const source = this.source(actor);
      const id = randomUUID();
      const now = this.now().toISOString();
      this.db
        .prepare(
          "INSERT INTO memory_notes(id,revision,title,body,tags,created_at,updated_at,edited_by," +
            "source_session_id,source_turn_id,source_message_id) VALUES(?,1,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          title,
          body,
          JSON.stringify(tags),
          now,
          now,
          actor.kind,
          source?.sessionId ?? null,
          source?.turnId ?? null,
          source?.messageId ?? null,
        );
      return this.require(id);
    })();
  }

  update(id: string, expectedRevision: number, input: MemoryNoteInput, actor: MemoryNoteActor): MemoryNote {
    this.assertWritable();
    return this.db.transaction(() => {
      const current = this.require(checked(memoryNoteIdSchema, id));
      if (current.revision !== checked(memoryNoteRevisionSchema, expectedRevision))
        throw veraError("CONFLICT");
      const { title, body, tags } = checked(memoryNoteInputSchema, input);
      const newSource = this.source(actor);
      const source = newSource ?? current.source;
      const saved = this.db
        .prepare(
          "UPDATE memory_notes SET revision=revision+1,title=?,body=?,tags=?,updated_at=?,edited_by=?," +
            "source_session_id=?,source_turn_id=?,source_message_id=?,source_unavailable=? WHERE id=? AND revision=?",
        )
        .run(
          title,
          body,
          JSON.stringify(tags),
          this.now().toISOString(),
          actor.kind,
          source?.sessionId ?? null,
          source?.turnId ?? null,
          source?.messageId ?? null,
          !newSource && current.sourceUnavailable ? 1 : 0,
          id,
          expectedRevision,
        );
      if (!saved.changes) throw veraError("CONFLICT");
      return this.require(id);
    })();
  }

  delete(id: string, expectedRevision: number): void {
    this.assertWritable();
    this.db.transaction(() => {
      const removed = this.db
        .prepare("DELETE FROM memory_notes WHERE id=? AND revision=?")
        .run(checked(memoryNoteIdSchema, id), checked(memoryNoteRevisionSchema, expectedRevision));
      if (!removed.changes) {
        this.require(id);
        throw veraError("CONFLICT");
      }
    })();
  }

  /** Delete the confirmed number of notes, including their FTS entries via the delete trigger. */
  reset(expectedCount: number): number {
    this.assertWritable();
    const count = checked(memoryResetCountSchema, expectedCount);
    return this.db
      .transaction(() => {
        if (this.savedCount() !== count) throw veraError("CONFLICT");
        return this.db.prepare("DELETE FROM memory_notes").run().changes;
      })
      .immediate();
  }

  private savedCount(): number {
    const row = this.db.prepare("SELECT count(*) AS total FROM memory_notes").get() as { total: number };
    return row.total;
  }

  private assertWritable(): void {
    this.authorize(true);
    if (this.db.readonly) throw veraError("DENIED");
  }

  private read(id: string): MemoryNote | undefined {
    const row = this.db.prepare(`SELECT ${fields},m.body FROM memory_notes m WHERE m.id=?`).get(id) as
      | (NoteRow & { body: string })
      | undefined;
    if (row) {
      const { body, ...rest } = row;
      return checked(memoryNoteSchema, { ...metadata(rest), body });
    }
    return undefined;
  }

  private require(id: string): MemoryNote {
    const note = this.read(id);
    if (!note) throw veraError("NOT_FOUND");
    return note;
  }

  private source(actor: MemoryNoteActor): MemoryNoteSource | null {
    if (actor.kind === "user") return null;
    const source = checked(memoryNoteSourceSchema, actor.source);
    const { sessionId, turnId, messageId } = source;
    if (!this.db.prepare("SELECT 1 FROM sessions WHERE id=?").get(sessionId)) throw veraError("INVALID");
    const turn = turnId
      ? (this.db
          .prepare(
            "SELECT seq,json_extract(payload_json,'$.messageId') AS messageId FROM events " +
              "WHERE session_id=? AND type='turn.started' AND json_extract(payload_json,'$.turnId')=? LIMIT 1",
          )
          .get(sessionId, turnId) as { seq: number; messageId: string | null } | undefined)
      : undefined;
    if (turnId && !turn) throw veraError("INVALID");
    if (messageId && !this.hasSourceMessage(sessionId, messageId, turn)) throw veraError("INVALID");
    return source;
  }

  private hasSourceMessage(
    sessionId: string,
    messageId: string,
    turn: { seq: number; messageId: string | null } | undefined,
  ): boolean {
    if (turn?.messageId === messageId) return true;
    if (turn && turn.messageId === null) {
      // An ordinary turn records its initiating prompt before the start, with a session update in between.
      const previous = this.db
        .prepare(
          `SELECT type,json_extract(payload_json,'$.messageId') AS messageId FROM events
           WHERE session_id=? AND seq<? AND type IN ('message.user','turn.started','turn.done','session.interrupted')
           ORDER BY seq DESC LIMIT 1`,
        )
        .get(sessionId, turn.seq) as { type: string; messageId: string | null } | undefined;
      if (previous?.type === "message.user" && previous.messageId === messageId) return true;
    }
    const end = turn
      ? (this.db
          .prepare(
            "SELECT min(seq) AS seq FROM events WHERE session_id=? AND seq>? " +
              "AND type IN ('turn.started','turn.done','session.interrupted')",
          )
          .get(sessionId, turn.seq) as { seq: number | null })
      : undefined;
    return !!this.db
      .prepare(
        `SELECT 1 FROM events e WHERE e.session_id=@sessionId AND
           (@start IS NULL OR e.seq>=@start) AND (@end IS NULL OR e.seq<@end)
           AND ((e.type IN ('message.user','message.done') AND json_extract(e.payload_json,'$.messageId')=@messageId)
             OR (e.type='message.delivered' AND EXISTS (
               SELECT 1 FROM json_each(e.payload_json,'$.messageIds') WHERE value=@messageId
             ))) LIMIT 1`,
      )
      .get({ sessionId, messageId, start: turn?.seq ?? null, end: end?.seq ?? null });
  }
}
