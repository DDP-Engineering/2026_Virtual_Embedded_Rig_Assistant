import { appendFile, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Clock, Logger } from "@vera/core";

/** Debug entries that may wait to be written; later ones are dropped and counted until the queue drains. */
export const MAX_PENDING_DEBUG = 5000;

function failureFields(value: unknown): Record<string, string | number> {
  const error: Record<string, unknown> =
    value !== null && typeof value === "object" ? (value as Record<string, unknown>) : { message: value };
  const status = error.statusCode ?? error.status;
  const httpStatus = typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599;
  const message =
    !httpStatus && typeof error.message === "string"
      ? error.message
          .split(/[\r\n]/, 1)[0]
          ?.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>"']+/gi, "[URL]")
          .replace(/\b(?:Bearer|Basic)\s+[^\s,;"']+/gi, "[REDACTED]")
          .replace(/\b(authorization|password|token|api[-_ ]?key)\s*[:=]\s*.+/gi, "$1=[REDACTED]")
          .slice(0, 512)
      : undefined;
  return {
    ...(typeof error.name === "string" && /^[\w.-]{1,80}$/.test(error.name) && { name: error.name }),
    ...(typeof error.code === "string" && /^[A-Z][A-Z0-9_]{0,79}$/.test(error.code) && { code: error.code }),
    ...(httpStatus && { status }),
    ...(message && { message }),
  };
}

/** Project diagnostic fields without retaining a stack, raw URL, headers or HTTP response body. */
export function logFailureDetails(error: unknown) {
  const details = failureFields(error);
  const cause = error instanceof Error ? failureFields(error.cause) : {};
  return { ...details, ...(Object.keys(cause).length > 0 && { cause }) };
}

/**
 * `keep` is the resolved Log retention (daily files kept; seven without a getter). The desktop builds the
 * logger before its settings service, so the getter is read only while an entry is written; while it throws,
 * nothing is pruned, so an early entry cannot delete files a longer retention keeps.
 */
export function createLogger(directory: string, clock: Clock, keep?: () => number): Logger {
  const secrets = new Map<string, number>();
  let queue = Promise.resolve();
  let failure: unknown;
  // Old files are pruned with the first entry that can read the retention, when the day changes and when the
  // retention changes, not with every entry (REQ-FUNC-4a030008).
  let prunedDay: string | undefined;
  let prunedKeep: number | undefined;
  const retained = (): number | undefined => {
    if (!keep) return 7;
    try {
      const value = keep();
      return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
    } catch {
      return undefined;
    }
  };
  function redact(serialized: string): string {
    const tokens = [...secrets.keys()].flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)]);
    const ordered = [...new Set(tokens)].sort((a, b) => b.length - a.length);
    function text(value: string): string {
      for (const token of ordered) value = value.replaceAll(token, "[REDACTED]");
      return value;
    }
    function scrub(value: unknown): unknown {
      if (typeof value === "string") return text(value);
      if (Array.isArray(value)) return value.map(scrub);
      if (value !== null && typeof value === "object")
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [text(key), scrub(item)]));
      return value;
    }
    // Redact content rather than JSON syntax; quotes and slashes stay valid.
    return JSON.stringify(scrub(JSON.parse(serialized)));
  }
  // Entries wait here until the single drain appends them, one write per day and batch, so a burst of
  // Extended logging lines costs one file operation instead of one per line. Debug entries beyond the
  // bound are dropped and counted in one warning line; other levels are always kept.
  let pending: { day: string; text: string }[] = [];
  let pendingDebug = 0;
  let droppedDebug = 0;
  let scheduled = false;
  // An entry identical to the one before it (level, message and data) is counted, not written again:
  // one repeated failure wrote 706 lines in two hours (G9). The count is written as one line before the
  // next different entry, at a day change and on flush.
  let last: { day: string; body: string; message: string } | undefined;
  let repeats = 0;
  function writeRepeats(): void {
    if (!repeats || !last) return;
    const timestamp = clock.now().toISOString();
    pending.push({
      day: last.day,
      text: JSON.stringify({
        timestamp,
        level: "info",
        message: "log.repeated",
        data: { message: last.message, count: repeats },
      }),
    });
    repeats = 0;
  }
  async function prune(day: string): Promise<void> {
    const count = retained();
    if (count === undefined || (day === prunedDay && count === prunedKeep)) return;
    const daily = (await readdir(directory))
      .filter((file) => /^vera-\d{4}-\d{2}-\d{2}\.log$/.test(file))
      .sort()
      .reverse();
    for (const file of daily.slice(count)) await rm(join(directory, file));
    prunedDay = day;
    prunedKeep = count;
  }
  async function drain(): Promise<void> {
    while (pending.length) {
      const batch = pending;
      pending = [];
      pendingDebug = 0;
      if (droppedDebug) {
        const timestamp = clock.now().toISOString();
        batch.push({
          day: timestamp.slice(0, 10),
          text: JSON.stringify({
            timestamp,
            level: "warn",
            message: "log.debug.dropped",
            data: { count: droppedDebug },
          }),
        });
        droppedDebug = 0;
      }
      for (let index = 0; index < batch.length; ) {
        const day = batch[index]?.day ?? "";
        let next = index;
        let text = "";
        while (next < batch.length && batch[next]?.day === day)
          text += `${redact(batch[next++]?.text ?? "{}")}\n`;
        index = next;
        try {
          await mkdir(directory, { recursive: true });
          await appendFile(join(directory, `vera-${day}.log`), text, { mode: 0o600 });
          await prune(day);
        } catch (error) {
          failure ??= error;
        }
      }
    }
  }
  return {
    log(level, message, data) {
      const timestamp = clock.now().toISOString();
      if (level === "debug" && pendingDebug >= MAX_PENDING_DEBUG) {
        droppedDebug++;
        return;
      }
      // Capture now so callers cannot mutate queued entries. Redact again at write time.
      let body: string;
      try {
        body = redact(JSON.stringify({ level, message, ...(data === undefined ? {} : { data }) }));
      } catch {
        body = JSON.stringify({ level, message: "log.serialization.failed" });
      }
      const day = timestamp.slice(0, 10);
      if (last && last.body === body && last.day === day) {
        repeats++;
        return;
      }
      writeRepeats();
      last = { day, body, message };
      pending.push({ day, text: `{"timestamp":${JSON.stringify(timestamp)},${body.slice(1)}` });
      if (level === "debug") pendingDebug++;
      if (scheduled) return;
      scheduled = true;
      queue = queue
        .then(async () => {
          scheduled = false;
          await drain();
        })
        .catch((error: unknown) => {
          failure ??= error;
        });
    },
    registerSecret(secret) {
      if (!secret) return () => {};
      secrets.set(secret, (secrets.get(secret) ?? 0) + 1);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        const count = secrets.get(secret) ?? 0;
        if (count <= 1) secrets.delete(secret);
        else secrets.set(secret, count - 1);
      };
    },
    async flush() {
      if (repeats) {
        writeRepeats();
        // A repeat leaves the next entry to be written in full, so the count stays next to its entry.
        last = undefined;
        queue = queue.then(drain).catch((error: unknown) => {
          failure ??= error;
        });
      }
      await queue;
      if (failure !== undefined) {
        const error = failure;
        failure = undefined;
        throw error;
      }
    },
  };
}
