import { type SessionState, veraError } from "@vera/shared";
import type Database from "better-sqlite3";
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

interface BranchCut {
  /** The first event left out. */
  beforeSeq: number;
  /** The number of transcript rows kept. */
  rows: number;
  /** The message of the turn left out, or null at the end of the session. */
  message: BranchDraft | null;
}

export function branchCut(
  db: Database.Database,
  id: string,
  state: SessionState,
  beforeTurnId: string | null,
): BranchCut {
  if (beforeTurnId === null)
    return { beforeSeq: Number.MAX_SAFE_INTEGER, rows: Number.MAX_SAFE_INTEGER, message: null };
  const rows = state.turns.find((turn) => turn.turnId === beforeTurnId)?.history;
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
    message: { text: message.text, images: message.images ?? [] },
  };
}

/**
 * Writes the session row, the conversation before the cut and the settings that `state`, the original, has now.
 * Runs in the caller's transaction and returns the conversation it kept.
 */
export function writeBranch(
  db: Database.Database,
  hub: SessionHub,
  original: { id: string; title: string; state: SessionState },
  cut: BranchCut,
  branch: SessionRow & { created_at: string },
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

  const kept = hub.get(id).snapshot;
  const waiting = kept.items.flatMap((item) => (item.kind === "user" && item.pending ? [item.id] : []));
  if (waiting.length) hub.record(id, { type: "message.withdrawn", messageIds: waiting });
  if (kept.planRevision) new TodosRepository(db).replace(id, kept.todos, branch.created_at);
  hub.record(id, { type: "session.branched", sessionId: original.id, title: original.title });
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
