import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, it } from "vitest";

let createLogger: typeof import("./logger.js").createLogger;
let logFailureDetails: typeof import("./logger.js").logFailureDetails;
beforeAll(async () => {
  expect(existsSync(new URL("./logger.ts", import.meta.url)), "redacting daily logger exists").toBe(true);
  ({ createLogger, logFailureDetails } = await import("./logger.js"));
});

it("keeps a local failure and its cause without URLs, credentials or stack lines", () => {
  const cause = Object.assign(new Error("Authorization: Bearer synthetic-value"), { code: "EACCES" });
  const error = new Error("Unable to open https://example.test/?token=synthetic-value\nExtra details", {
    cause,
  });

  expect(logFailureDetails(error)).toEqual({
    name: "Error",
    message: "Unable to open [URL]",
    cause: { name: "Error", code: "EACCES", message: "Authorization=[REDACTED]" },
  });
});
it("writes levels and timestamps as JSON lines and retains seven newest daily files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vera-logs-"));
  try {
    await writeFile(join(dir, "notes.txt"), "keep");
    let date = new Date("2026-10-01T23:00:00Z");
    const logger = createLogger(dir, { now: () => date, sleep: async () => {} });
    for (let day = 1; day <= 9; day++) {
      date = new Date(`2026-10-${String(day).padStart(2, "0")}T23:00:00Z`);
      for (const level of ["debug", "info", "warn", "error"] as const) logger.log(level, "entry", { day });
    }
    await logger.flush();
    expect((await readdir(dir)).sort()).toEqual([
      "notes.txt",
      ...Array.from({ length: 7 }, (_, i) => `vera-2026-10-0${i + 3}.log`),
    ]);
    const lines = (await readFile(join(dir, "vera-2026-10-09.log"), "utf8"))
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    expect(lines.map((line) => line.level)).toEqual(["debug", "info", "warn", "error"]);
    expect(lines[0]).toEqual({
      timestamp: "2026-10-09T23:00:00.000Z",
      level: "debug",
      message: "entry",
      data: { day: 9 },
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("prunes old daily files with the first entry and when the day changes, not with every entry", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vera-log-prune-"));
  try {
    const old = Array.from({ length: 8 }, (_, i) => `vera-2026-09-0${i + 1}.log`);
    for (const file of old) await writeFile(join(dir, file), "");
    let date = new Date("2026-10-10T08:00:00Z");
    const logger = createLogger(dir, { now: () => date, sleep: async () => {} });
    logger.log("info", "start");
    await logger.flush();
    expect((await readdir(dir)).sort()).toEqual([...old.slice(2), "vera-2026-10-10.log"]);
    await writeFile(join(dir, "vera-2026-09-01.log"), "");
    logger.log("info", "same day");
    await logger.flush();
    expect(await readdir(dir)).toContain("vera-2026-09-01.log");
    date = new Date("2026-10-11T08:00:00Z");
    logger.log("info", "next day");
    await logger.flush();
    expect((await readdir(dir)).sort()).toEqual([
      ...old.slice(3),
      "vera-2026-10-10.log",
      "vera-2026-10-11.log",
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("registered secrets never appear in any line, including escaped nested values and keys", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vera-redact-"));
  try {
    const logger = createLogger(dir, { now: () => new Date("2026-10-10T00:00:00Z"), sleep: async () => {} });
    const secrets = ["api-token-123", 'quote"slash\\newline\nsecret', "api-token"];
    const stop = logger.registerSecret(secrets[0] ?? "");
    logger.registerSecret(secrets[1] ?? "");
    logger.registerSecret(secrets[2] ?? "");
    for (const level of ["debug", "info", "warn", "error"] as const)
      logger.log(level, secrets.join(" ") + secrets.join(" "), { [secrets[0] ?? ""]: { nested: secrets } });
    await logger.flush();
    const content = await readFile(join(dir, "vera-2026-10-10.log"), "utf8");
    for (const secret of secrets) {
      expect(content).not.toContain(secret);
      expect(content).not.toContain(JSON.stringify(secret).slice(1, -1));
    }
    for (const line of content.trim().split("\n")) expect(JSON.parse(line).message).toContain("[REDACTED]");
    stop();
    stop();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("flush reports I/O failure and subsequent logging recovers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vera-log-failure-"));
  try {
    const blocked = join(dir, "logs");
    await writeFile(blocked, "file blocks directory");
    const logger = createLogger(blocked, {
      now: () => new Date("2026-10-10T00:00:00Z"),
      sleep: async () => {},
    });
    logger.log("error", "first");
    await expect(logger.flush()).rejects.toThrow();
    await rm(blocked);
    logger.log("info", "second");
    await logger.flush();
    expect(await readFile(join(blocked, "vera-2026-10-10.log"), "utf8")).toContain("second");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("redaction preserves valid JSON when registered text includes JSON delimiters", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vera-redact-json-"));
  try {
    const logger = createLogger(dir, { now: () => new Date("2026-10-10T00:00:00Z"), sleep: async () => {} });
    logger.registerSecret('"data"');
    logger.log("info", 'contains "data"', { value: '"data"' });
    await logger.flush();
    const line = await readFile(join(dir, "vera-2026-10-10.log"), "utf8");
    expect(JSON.parse(line)).toMatchObject({
      level: "info",
      message: "contains [REDACTED]",
      data: { value: "[REDACTED]" },
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
// REQ-FUNC-4a030008
it("retains the resolved number of daily files, from the next entry after a change", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vera-logs-"));
  const fallback = await mkdtemp(join(tmpdir(), "vera-logs-"));
  try {
    let date = new Date("2026-10-01T23:00:00Z");
    let keep = 7;
    const clock = { now: () => date, sleep: async () => {} };
    const logger = createLogger(dir, clock, () => keep);
    // Built before the settings it reads, as in the desktop main process: while the getter throws, nothing
    // is pruned; the first entry after the settings load prunes with the resolved value.
    let loaded = false;
    const early = createLogger(fallback, clock, () => {
      if (!loaded) throw new ReferenceError("settings is not initialized");
      return 5;
    });
    for (let day = 1; day <= 9; day++) {
      date = new Date(`2026-10-0${day}T23:00:00Z`);
      logger.log("info", "entry");
      early.log("info", "entry");
    }
    await Promise.all([logger.flush(), early.flush()]);
    const days = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => `vera-2026-10-0${from + i}.log`);
    expect((await readdir(dir)).sort()).toEqual(days(3, 9));
    expect((await readdir(fallback)).sort()).toEqual(days(1, 9));
    loaded = true;
    early.log("info", "entry");
    await early.flush();
    expect((await readdir(fallback)).sort()).toEqual(days(5, 9));
    keep = 3;
    logger.log("info", "entry");
    await logger.flush();
    expect((await readdir(dir)).sort()).toEqual(days(7, 9));
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(fallback, { recursive: true, force: true });
  }
});
// REQ-NFR-935d7356: a burst of Extended logging lines is written in batches and its waiting debug lines are bounded.
it("bounds waiting debug entries, keeps every other level and reports the dropped count", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vera-log-bound-"));
  try {
    const { MAX_PENDING_DEBUG } = await import("./logger.js");
    const logger = createLogger(dir, { now: () => new Date("2026-12-03T10:00:00Z"), sleep: async () => {} });
    for (let n = 0; n < MAX_PENDING_DEBUG + 25; n++) logger.log("debug", "diag.tool.ended", { n });
    logger.log("error", "kept");
    await logger.flush();
    const lines = (await readFile(join(dir, "vera-2026-12-03.log"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(lines.filter((line) => line.level === "debug")).toHaveLength(MAX_PENDING_DEBUG);
    expect(lines.some((line) => line.message === "kept")).toBe(true);
    expect(lines.at(-1)).toMatchObject({ level: "warn", message: "log.debug.dropped", data: { count: 25 } });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
// G9 of the 2026-12-19 review: one repeated entry filled the daily log.
it("counts an entry identical to the one before it instead of writing it again", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vera-logs-"));
  try {
    const date = new Date("2026-10-01T10:00:00Z");
    const logger = createLogger(dir, { now: () => date, sleep: async () => {} });
    for (let i = 0; i < 700; i++) logger.log("warn", "docs.index.failed", { kind: "pdf" });
    logger.log("info", "other");
    logger.log("warn", "docs.index.failed", { kind: "pdf" });
    logger.log("warn", "docs.index.failed", { kind: "pdf" });
    await logger.flush();
    const lines = (await readFile(join(dir, "vera-2026-10-01.log"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(lines.map(({ message, data }) => [message, data])).toEqual([
      ["docs.index.failed", { kind: "pdf" }],
      ["log.repeated", { message: "docs.index.failed", count: 699 }],
      ["other", undefined],
      ["docs.index.failed", { kind: "pdf" }],
      ["log.repeated", { message: "docs.index.failed", count: 1 }],
    ]);
    expect(lines[0]).toMatchObject({ timestamp: date.toISOString(), level: "warn" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
