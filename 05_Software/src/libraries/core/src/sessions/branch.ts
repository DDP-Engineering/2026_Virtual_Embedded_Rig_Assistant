import type { Message } from "@earendil-works/pi-ai";
import { type SessionEvent, type SessionState, veraError, veraErrorSchema } from "@vera/shared";
import type Database from "better-sqlite3";
import { prefixFingerprints } from "../agent/compaction.js";
import { storedTranscript } from "../agent/message-images.js";
import { buildContext, withoutResultImage } from "../agent/runtime.js";
import type { ArtifactStore } from "../artifacts/store.js";
import { type ArtifactRow, ArtifactsRepository } from "../storage/repos/artifacts.js";
import { EventsRepository } from "../storage/repos/events.js";
import { MessagesRepository } from "../storage/repos/messages.js";
import { type SessionRow, SessionsRepository } from "../storage/repos/sessions.js";
import { TodosRepository } from "../storage/repos/todos.js";
import type { SessionHub } from "./hub.js";

/** Precedes the first message sent in a branch, in the transcript only. */
export const branchNote =
  "[This session was branched. The conversation above was copied from another session. Workbench files may have changed since: read a file again before you rely on its content. Terminals, background runs, browser pages and delegated sessions mentioned above are not available here.]";

export interface BranchDraft {
  text: string;
  images: string[];
}

export interface CopiedArtifact {
  row: ArtifactRow;
  /** The turn that saved it. */
  turnId: string;
}

interface BranchCut {
  /** The first event left out. */
  beforeSeq: number;
  /** The number of transcript rows kept. */
  rows: number;
  /** The turns kept. */
  turns: ReadonlySet<string>;
  /** The message of the turn left out, or null at the end of the session. */
  message: BranchDraft | null;
}

/**
 * Finds the session's folder, and the image's ID, in the path of a pasted image.
 * In JSON text a `\` is written twice, and more often in JSON inside JSON.
 */
const imageFolder = (id: string) =>
  new RegExp(
    String.raw`(\.vera(?:/|\\+)attachments(?:/|\\+))${id}(?=(?:/|\\+)([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-)`,
    "g",
  );
const moveImages = (text: string, from: string, to: string) => text.replace(imageFolder(from), `$1${to}`);

export const moveDraft = ({ text, images }: BranchDraft, from: string, to: string): BranchDraft => ({
  text: moveImages(text, from, to),
  images: images.map((path) => moveImages(path, from, to)),
});

export function branchCut(
  db: Database.Database,
  id: string,
  state: SessionState,
  beforeTurnId: string | null,
): BranchCut {
  const turns = state.turns.map((turn) => turn.turnId);
  if (beforeTurnId === null) {
    // Fixed numbers: a turn may start and end while the files are copied.
    const last = db.prepare("SELECT COALESCE(MAX(seq),0) FROM events WHERE session_id=?").pluck().get(id);
    return {
      beforeSeq: (last as number) + 1,
      rows: new MessagesRepository(db).count(id),
      turns: new Set(turns),
      message: null,
    };
  }
  const at = turns.indexOf(beforeTurnId);
  const rows = state.turns[at]?.history;
  const message = state.items.find((item) => item.kind === "user" && item.turnId === beforeTurnId);
  if (rows === undefined || message?.kind !== "user") throw veraError("NOT_FOUND");
  const { seq } = db
    .prepare(
      "SELECT seq FROM events WHERE session_id=? AND type='message.user' AND json_extract(payload_json,'$.messageId')=?",
    )
    .get(id, message.id) as { seq: number };
  return {
    // A plan review is stored in the same transaction, just before its message.
    beforeSeq: message.reviewId ? seq - 1 : seq,
    rows,
    turns: new Set(turns.slice(0, at)),
    message: { text: message.text, images: message.images ?? [] },
  };
}

/** The IDs of the pasted images that the kept rows or the returned message name. */
export function usedImages(
  db: Database.Database,
  id: string,
  cut: BranchCut,
  draft: BranchDraft | null,
): Set<string> {
  const texts = db
    .prepare(
      `SELECT payload_json FROM events WHERE session_id=@id AND seq<@beforeSeq AND instr(payload_json,@id)
       UNION ALL
       SELECT content_json FROM messages WHERE session_id=@id AND seq<=@rows AND instr(content_json,@id)`,
    )
    .pluck()
    .all({ id, beforeSeq: cut.beforeSeq, rows: cut.rows }) as string[];
  if (draft) texts.push(draft.text, ...draft.images);
  return new Set(texts.flatMap((text) => [...text.matchAll(imageFolder(id))].map((match) => match[2] ?? "")));
}

/** Copies the artifacts that were last saved before the cut. `check` refuses a write that is no longer allowed. */
export async function copyArtifacts(
  db: Database.Database,
  store: ArtifactStore,
  from: string,
  to: string,
  cut: BranchCut,
  check: () => void,
): Promise<CopiedArtifact[]> {
  const events = db
    .prepare(
      "SELECT payload_json FROM events WHERE session_id=? AND type IN ('turn.started','artifact.saved') ORDER BY seq",
    )
    .pluck()
    .all(from) as string[];
  const savedBy = new Map<string, string>();
  let turnId = "";
  for (const json of events) {
    const event = JSON.parse(json) as Extract<SessionEvent, { type: "turn.started" | "artifact.saved" }>;
    if (event.type === "turn.started") turnId = event.turnId;
    else savedBy.set(event.artifactId, event.turnId ?? turnId);
  }
  const copies: CopiedArtifact[] = [];
  for (const { id } of store.repository.list(from)) {
    const turnId = savedBy.get(id);
    if (!turnId || !cut.turns.has(turnId)) continue;
    check();
    try {
      copies.push({ row: await store.copy(id, to), turnId });
    } catch (error) {
      // The original cannot open it either: its file is missing, changed or redirected.
      if (!veraErrorSchema.safeParse(error).success) throw error;
    }
  }
  return copies;
}

/** The history of a session as its next turn builds it. A saved summary is reused only if it fits this. */
function turnHistory(messages: MessagesRepository, id: string): Message[] {
  const stored = storedTranscript(messages.list(id)).map(withoutResultImage);
  return buildContext(stored, 0, stored.length, false);
}

/** Lets the copied rows name the branch's own images, and a saved summary fit the messages it covers. */
function moveStoredImages(db: Database.Database, from: string, to: string): void {
  const folder = imageFolder(from);
  const move = (table: "events" | "messages", column: "payload_json" | "content_json") => {
    const update = db.prepare(`UPDATE ${table} SET ${column}=? WHERE session_id=? AND seq=?`);
    const rows = db
      .prepare(`SELECT seq,${column} AS json FROM ${table} WHERE session_id=? AND instr(${column},?)`)
      .all(to, from) as { seq: number; json: string }[];
    const changed = rows.filter(({ json }) => json.search(folder) >= 0);
    for (const { seq, json } of changed) update.run(moveImages(json, from, to), to, seq);
    return changed.length > 0;
  };
  move("events", "payload_json");
  if (!move("messages", "content_json")) return;
  const summaries = db
    .prepare(
      `SELECT seq,json_extract(payload_json,'$.covered') AS covered,json_extract(payload_json,'$.fingerprint') AS fingerprint
       FROM events WHERE session_id=? AND type='context.compacted'`,
    )
    .all(to) as { seq: number; covered: number; fingerprint: string }[];
  if (!summaries.length) return;
  const messages = new MessagesRepository(db);
  const counts = new Set(summaries.map(({ covered }) => covered));
  const before = prefixFingerprints(turnHistory(messages, from), counts);
  const after = prefixFingerprints(turnHistory(messages, to), counts);
  const update = db.prepare(
    "UPDATE events SET payload_json=json_set(payload_json,'$.fingerprint',?) WHERE session_id=? AND seq=?",
  );
  // A summary that does not fit the original's messages must not become valid here.
  for (const { seq, covered, fingerprint } of summaries) {
    const moved = after.get(covered);
    if (moved && before.get(covered) === fingerprint) update.run(moved, to, seq);
  }
}

/**
 * Writes the session row, the conversation before the cut and the settings that `state`, the original, has now.
 * `copied` are the artifacts whose files the branch has already.
 * Runs in the caller's transaction and returns the conversation it kept.
 */
export function writeBranch(
  db: Database.Database,
  hub: SessionHub,
  original: { id: string; title: string; state: SessionState },
  cut: BranchCut,
  branch: SessionRow & { created_at: string },
  copied: readonly CopiedArtifact[],
): SessionState {
  const { id } = branch;
  new SessionsRepository(db).create(branch);
  // SQLite copies the rows itself: parsing and writing the JSON again could change what the model receives.
  db.prepare(
    `INSERT INTO events(session_id,seq,type,payload_json,created_at)
     SELECT ?,ROW_NUMBER() OVER (ORDER BY seq),type,payload_json,created_at FROM events
     WHERE session_id=? AND seq<? AND type NOT IN ('change.recorded','artifact.saved','session.imported','session.branched')`,
  ).run(id, original.id, cut.beforeSeq);
  db.prepare(
    `INSERT INTO messages(session_id,seq,role,content_json,created_at)
     SELECT ?,seq,role,content_json,created_at FROM messages WHERE session_id=? AND seq<=?`,
  ).run(id, original.id, cut.rows);
  moveStoredImages(db, original.id, id);
  // Capture citations need the stored result: the transcript does not hold all of it.
  db.prepare(
    `INSERT INTO tool_calls(id,session_id,name,args_json,result_json,status,started_at,ended_at)
     SELECT @id||'/'||done.callId,@id,call.name,call.args_json,call.result_json,call.status,call.started_at,call.ended_at
     FROM (SELECT json_extract(payload_json,'$.callId') AS callId FROM events WHERE session_id=@id AND type='tool.done') done
     JOIN tool_calls call ON call.id IN (done.callId,@original||'/'||done.callId)
     WHERE call.session_id=@original AND call.name='wireshark_capture' AND call.status='ok'`,
  ).run({ id, original: original.id });

  const kept = hub.get(id).snapshot;
  const waiting = kept.items.flatMap((item) => (item.kind === "user" && item.pending ? [item.id] : []));
  if (waiting.length) hub.record(id, { type: "message.withdrawn", messageIds: waiting });
  if (kept.planRevision) new TodosRepository(db).replace(id, kept.todos, branch.created_at);
  const artifacts = new ArtifactsRepository(db);
  for (const { row, turnId } of copied) {
    artifacts.save(row);
    hub.record(id, { type: "artifact.saved", artifactId: row.id, name: row.name, bytes: row.bytes, turnId });
  }
  const cacheKey = new EventsRepository(db).cacheKey(original.id) ?? original.id;
  hub.record(id, { type: "session.branched", sessionId: original.id, title: original.title, cacheKey });
  const { reasoning = null, promptRoles, advanced } = original.state;
  hub.record(id, {
    type: "session.updated",
    title: branch.title,
    status: "idle",
    modelRef: branch.model_ref,
    mode: branch.permission_mode,
    reasoning,
    ...(promptRoles && { promptRoles }),
    advanced: {
      ...Object.fromEntries(Object.keys(kept.advanced ?? {}).map((key) => [key, null])),
      ...advanced,
    },
  });
  return kept;
}
