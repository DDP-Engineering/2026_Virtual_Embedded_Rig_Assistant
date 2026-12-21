import {
  applySessionEvent,
  foldSessionEvents,
  isLiveSessionEvent,
  type SessionEvent,
  type SessionItemDetailField,
  type SessionState,
  sessionEventSchema,
  veraError,
} from "@vera/shared";
import type Database from "better-sqlite3";
import { EventsRepository } from "../storage/repos/events.js";

export type SessionListener = (seq: number | undefined, event: SessionEvent) => void;
type LiveEvent = Extract<
  SessionEvent,
  { type: "message.delta" | "reasoning.delta" | "tool.update" | "tool.input" }
>;
export const LIVE_REPLAY_CHARS = 500_000;
const PEEK_APPLY_LIMIT = 32;
const liveKey = (event: LiveEvent) =>
  event.type === "tool.update"
    ? `tool.update/${event.callId}`
    : event.type === "tool.input"
      ? `tool.input/${event.messageId}/${event.index}`
      : `${event.type}/${event.messageId}`;
export class SessionHub {
  private readonly events: EventsRepository;
  private readonly listeners = new Map<string, Set<SessionListener>>();
  private readonly pending = new Map<string, { seq?: number; event: SessionEvent }[]>();
  private readonly publishing = new Set<string>();
  private readonly live = new Map<string, Map<string, LiveEvent>>();
  private readonly folded = new Map<string, { seq: number; snapshot: SessionState }>();
  constructor(
    private readonly db: Database.Database,
    private readonly now: () => string,
    private readonly observe?: (id: string, event: SessionEvent) => void,
  ) {
    this.events = new EventsRepository(db);
  }
  revision(id: string): { seq: number } {
    return this.db.prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM events WHERE session_id=?").get(id) as {
      seq: number;
    };
  }
  get(id: string) {
    const rows = this.events.list(id);
    return {
      snapshot: foldSessionEvents(rows.map((r) => JSON.parse(r.payload_json) as SessionEvent)),
      seq: rows.at(-1)?.seq ?? 0,
    };
  }
  peek(id: string): SessionState {
    if (this.db.inTransaction) return this.get(id).snapshot;
    const cached = this.folded.get(id);
    const rows = this.events.list(id, cached?.seq ?? -1);
    if (cached && !rows.length) return cached.snapshot;
    const events = rows.map((r) => JSON.parse(r.payload_json) as SessionEvent);
    const next = !cached
      ? { seq: rows.at(-1)?.seq ?? 0, snapshot: foldSessionEvents(events) }
      : rows.length <= PEEK_APPLY_LIMIT
        ? { seq: rows.at(-1)?.seq ?? cached.seq, snapshot: events.reduce(applySessionEvent, cached.snapshot) }
        : this.get(id);
    this.folded.set(id, next);
    return next.snapshot;
  }
  itemDetail(id: string, itemId: string, field: SessionItemDetailField): string {
    const [type, key] =
      field === "diff"
        ? ["approval.requested", "$.approvalId"]
        : [field === "preview" ? "tool.done" : "tool.started", "$.callId"];
    const row = this.db
      .prepare(
        `SELECT payload_json FROM events WHERE session_id=? AND type=? AND json_extract(payload_json,'${key}')=? ORDER BY seq DESC LIMIT 1`,
      )
      .get(id, type, itemId) as { payload_json: string } | undefined;
    const event = row ? (JSON.parse(row.payload_json) as Record<string, unknown>) : undefined;
    const value = event?.[field];
    const text = field === "args" && event && "args" in event ? JSON.stringify(value, null, 2) : value;
    if (typeof text !== "string") throw veraError("NOT_FOUND");
    return text;
  }
  record(id: string, input: SessionEvent): { seq?: number; event: SessionEvent } {
    const event = sessionEventSchema.parse(input);
    if (isLiveSessionEvent(event)) return { event };
    this.settleLive(id, event);
    const last = this.db
      .prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM events WHERE session_id=?")
      .get(id) as { seq: number };
    const seq = last.seq + 1;
    this.events.create({
      session_id: id,
      seq,
      type: event.type,
      payload_json: JSON.stringify(event),
      created_at: this.now(),
    });
    return { seq, event };
  }
  publish(id: string, value: { seq?: number; event: SessionEvent }): void {
    this.publishBatch(id, [value]);
  }
  publishBatch(id: string, values: readonly { seq?: number; event: SessionEvent }[]): void {
    if (values.length === 0) return;
    const pending = this.pending.get(id) ?? [];
    for (const value of values) pending.push(structuredClone(value));
    this.pending.set(id, pending);
    if (this.publishing.has(id)) return;
    this.publishing.add(id);
    try {
      while (pending.length) {
        const next = pending.shift();
        if (!next) break;
        if (next.seq === undefined && isLiveSessionEvent(next.event))
          this.keepLive(id, next.event as LiveEvent);
        else this.settleLive(id, next.event);
        if (this.observe)
          try {
            this.observe(id, next.event);
          } catch {}
        for (const listener of [...(this.listeners.get(id) ?? [])]) {
          if (!this.listeners.get(id)?.has(listener)) continue;
          try {
            listener(next.seq, structuredClone(next.event));
          } catch {}
        }
      }
    } finally {
      this.publishing.delete(id);
      this.pending.delete(id);
    }
  }
  emit(id: string, event: SessionEvent): void {
    this.publish(id, this.record(id, event));
  }
  subscribe(id: string, sinceSeq: number, listener: SessionListener): () => void {
    const rows = this.events.list(id, sinceSeq);
    const live = [...(this.live.get(id)?.values() ?? [])];
    const queued: { seq?: number; event: SessionEvent }[] = [];
    let replay = true;
    let active = true;
    let deliveredSeq = sinceSeq;
    const notify: SessionListener = (seq, event) => {
      if (!active || (seq !== undefined && seq <= deliveredSeq)) return;
      if (seq !== undefined) deliveredSeq = seq;
      try {
        listener(seq, structuredClone(event));
      } catch {}
    };
    const deliver: SessionListener = (seq, event) => {
      if (!active) return;
      if (replay) queued.push({ ...(seq === undefined ? {} : { seq }), event });
      else notify(seq, event);
    };
    const listeners = this.listeners.get(id) ?? new Set();
    listeners.add(deliver);
    this.listeners.set(id, listeners);
    const off = () => {
      active = false;
      listeners.delete(deliver);
      if (!listeners.size && this.listeners.get(id) === listeners) this.listeners.delete(id);
    };
    try {
      for (const row of rows) notify(row.seq, sessionEventSchema.parse(JSON.parse(row.payload_json)));
      for (const event of live) notify(undefined, event);
      while (queued.length) {
        const value = queued.shift();
        if (value) notify(value.seq, value.event);
      }
      replay = false;
      return off;
    } catch (error) {
      off();
      throw error;
    }
  }
  clear(id?: string): void {
    if (id) {
      this.listeners.delete(id);
      this.live.delete(id);
      this.folded.delete(id);
    } else {
      this.listeners.clear();
      this.live.clear();
      this.folded.clear();
    }
  }
  private keepLive(id: string, event: LiveEvent): void {
    const items = this.live.get(id) ?? new Map<string, LiveEvent>();
    const key = liveKey(event);
    const previous = items.get(key);
    if (event.type === "tool.input")
      items.set(key, {
        ...event,
        chars: (previous?.type === "tool.input" ? previous.chars : 0) + event.chars,
      });
    else {
      const text = (previous && "text" in previous ? previous.text : "") + event.text;
      items.set(key, {
        ...event,
        text: text.length > LIVE_REPLAY_CHARS ? text.slice(-LIVE_REPLAY_CHARS) : text,
      });
    }
    this.live.set(id, items);
  }
  private settleLive(id: string, event: SessionEvent): void {
    const items = this.live.get(id);
    if (!items) return;
    if (event.type === "turn.done" || event.type === "session.interrupted") items.clear();
    else if (event.type === "message.done") {
      items.delete(`message.delta/${event.messageId}`);
      for (const key of items.keys()) if (key.startsWith(`tool.input/${event.messageId}/`)) items.delete(key);
    } else if (event.type === "tool.done") items.delete(`tool.update/${event.callId}`);
    if (!items.size) this.live.delete(id);
  }
}
