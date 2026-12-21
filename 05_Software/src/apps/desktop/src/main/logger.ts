import { appendFile, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Clock, Logger } from "@vera/core";

export const MAX_PENDING_DEBUG = 5000;

function failureFields(value: unknown): Record<string, string | number> {
  const error: Record<string, unknown> =
    value !== null && typeof value === "object" ? (value as Record<string, unknown>) : { message: value };
  const status = error.statusCode ?? error.status;
  const httpStatus = typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599;
  const message =
    !httpStatus && typeof error.message === "string"
      ? error.message.split(/[\r\n]/, 1)[0]?.slice(0, 512)
      : undefined;
  return {
    ...(typeof error.name === "string" && /^[\w.-]{1,80}$/.test(error.name) && { name: error.name }),
    ...(typeof error.code === "string" && /^[A-Z][A-Z0-9_]{0,79}$/.test(error.code) && { code: error.code }),
    ...(httpStatus && { status }),
    ...(message && { message }),
  };
}

export function logFailureDetails(error: unknown) {
  const details = failureFields(error);
  const cause = error instanceof Error ? failureFields(error.cause) : {};
  return { ...details, ...(Object.keys(cause).length > 0 && { cause }) };
}

export function createLogger(directory: string, clock: Clock, keep?: () => number): Logger {
  let queue = Promise.resolve();
  let failure: unknown;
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
  let pending: { day: string; text: string }[] = [];
  let pendingDebug = 0;
  let droppedDebug = 0;
  let scheduled = false;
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
        while (next < batch.length && batch[next]?.day === day) text += `${batch[next++]?.text ?? "{}"}\n`;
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
      let body: string;
      try {
        body = JSON.stringify({ level, message, ...(data === undefined ? {} : { data }) });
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
    async flush() {
      if (repeats) {
        writeRepeats();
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
