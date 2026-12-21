import {
  DIAGNOSTIC_QUEUE_ENTRIES,
  DIAGNOSTIC_TIMELINE_BYTES,
  type DiagnosticCounts,
  type DiagnosticEntry,
} from "@vera/shared";
import type { DiagnosticEvent } from "./events.js";

export interface CaptureRecorderOptions {
  append(text: string): Promise<void>;
  now?: () => Date;
  maxQueue?: number;
  maxBytes?: number;
  onLimit?: () => void;
  counts?: DiagnosticCounts;
}

const STRING_LIMIT = 512;
function entryData(data: DiagnosticEvent["data"]): DiagnosticEntry["data"] | undefined {
  if (!data) return undefined;
  const out: NonNullable<DiagnosticEntry["data"]> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    out[key.slice(0, 64)] = typeof value === "string" ? value.slice(0, STRING_LIMIT) : value;
  }
  return Object.keys(out).length ? out : undefined;
}

export class CaptureRecorder {
  private readonly queue: string[] = [];
  private queuedBytes = 0;
  private draining: Promise<void> | undefined;
  private closed = false;
  private limited = false;
  readonly counts: DiagnosticCounts;
  private readonly now: () => Date;
  private readonly maxQueue: number;
  private readonly maxBytes: number;

  constructor(private readonly options: CaptureRecorderOptions) {
    this.now = options.now ?? (() => new Date());
    this.maxQueue = options.maxQueue ?? DIAGNOSTIC_QUEUE_ENTRIES;
    this.maxBytes = options.maxBytes ?? DIAGNOSTIC_TIMELINE_BYTES;
    this.counts = { events: 0, global: 0, lost: 0, bytes: 0, writeErrors: 0, ...options.counts };
  }

  get incomplete(): boolean {
    return this.counts.lost > 0 || this.counts.writeErrors > 0 || this.limited;
  }

  get stoppedAtLimit(): boolean {
    return this.limited;
  }

  push(event: DiagnosticEvent): void {
    if (this.closed) {
      this.counts.lost++;
      return;
    }
    if (this.queue.length >= this.maxQueue) {
      this.counts.lost++;
      return;
    }
    let line: string;
    try {
      const data = entryData(event.data);
      const entry: DiagnosticEntry = {
        t: this.now().toISOString(),
        seq: this.counts.events + this.counts.lost + 1,
        scope: event.scope ?? "workbench",
        type: event.type,
        ...(event.sessionId ? { sessionId: event.sessionId } : {}),
        ...(event.turnId ? { turnId: event.turnId } : {}),
        ...(event.callId ? { callId: event.callId } : {}),
        ...(event.approvalId ? { approvalId: event.approvalId } : {}),
        ...(event.runId ? { runId: event.runId } : {}),
        ...(event.requestId ? { requestId: event.requestId } : {}),
        ...(data ? { data } : {}),
      };
      line = `${JSON.stringify(entry)}\n`;
    } catch {
      this.counts.lost++;
      return;
    }
    const bytes = Buffer.byteLength(line);
    if (this.counts.bytes + this.queuedBytes + bytes > this.maxBytes) {
      this.counts.lost++;
      if (!this.limited) {
        this.limited = true;
        this.closed = true;
        try {
          this.options.onLimit?.();
        } catch {}
      }
      return;
    }
    this.queue.push(line);
    this.queuedBytes += bytes;
    this.counts.events++;
    if (event.scope === "global") this.counts.global++;
    this.draining ??= this.drain();
  }

  private async drain(): Promise<void> {
    try {
      while (this.queue.length) {
        const batch = this.queue.splice(0);
        const text = batch.join("");
        const bytes = Buffer.byteLength(text);
        try {
          await this.options.append(text);
          this.counts.bytes += bytes;
        } catch {
          this.counts.writeErrors++;
          this.counts.events -= batch.length;
          this.counts.lost += batch.length;
        } finally {
          this.queuedBytes -= bytes;
        }
      }
    } finally {
      this.draining = undefined;
    }
  }

  close(): void {
    this.closed = true;
  }

  async flush(): Promise<void> {
    while (this.draining) await this.draining;
  }
}
