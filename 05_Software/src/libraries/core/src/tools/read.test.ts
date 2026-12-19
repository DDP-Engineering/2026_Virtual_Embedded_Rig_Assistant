import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { mkdir, mkdtemp, open, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "../index.js";
import { readGuardedFile } from "./files.js";
import { readWindow } from "./read-window.js";

vi.mock("node:fs/promises", { spy: true });

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-read-"));
  await mkdir(join(root, "docs"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
function context() {
  expect(api.createToolContext).toBeTypeOf("function");
  return api.createToolContext(root);
}
it("refuses redirected program logs and adjacent runtime data", async () => {
  await mkdir(join(root, ".vera"));
  await symlink(join(root, "docs"), join(root, ".vera/runs"), "junction");
  await writeFile(join(root, "docs/build.log"), "log\n");
  await writeFile(join(root, "docs/runtime.txt"), "runtime\n");
  for (const path of [".vera/runs/build.log", ".vera/runs/runtime.txt"])
    await expect(api.readTool.execute(context(), { path }, new AbortController().signal)).rejects.toThrow();
});
it("refuses a changed source before replaying a legacy text window", async () => {
  const path = "docs/encoding.txt";
  const file = join(root, path);
  await writeFile(file, Buffer.from("Legacy voltage 5µV\n", "latin1"));
  const guard = await api.PathGuard.create(root);
  const resolve = guard.resolve.bind(guard);
  const resolvePath = vi.spyOn(guard, "resolve").mockImplementationOnce(resolve);
  resolvePath.mockImplementationOnce(async (name) => {
    await writeFile(file, "Replacement UTF-8 3.3µV\n");
    return resolve(name);
  });
  await expect(readWindow(guard, path, 1, 1, new AbortController().signal)).rejects.toThrow(/changed/i);
});
it("reads numbered offset/limit lines with canonical refs and independent session fingerprints", async () => {
  const data = "one\r\nBanc ă\r\nthree\r\n";
  await writeFile(join(root, "docs/notes.md"), data);
  const first = context();
  const second = context();
  const result = await api.readTool.execute(
    first,
    { path: "docs/notes.md", offset: 2, limit: 1 },
    new AbortController().signal,
  );
  expect(result).toMatchObject({
    text: "2: Banc ă",
    totalLines: 3,
    truncated: true,
    nextOffset: 3,
    ref: "docs/notes.md#L2-L2",
  });
  const guarded = await (await api.PathGuard.create(root)).resolve("docs/notes.md");
  expect(first.lastReads.get(guarded.key)).toEqual({
    sha256: createHash("sha256").update(data).digest("hex"),
    mtimeMs: (await stat(guarded.absolute)).mtimeMs,
  });
  expect(second.lastReads.size).toBe(0);
  await writeFile(guarded.absolute, "changed");
  await api.readTool.execute(second, { path: "docs/notes.md" }, new AbortController().signal);
  expect(first.lastReads.get(guarded.key)?.sha256).not.toBe(second.lastReads.get(guarded.key)?.sha256);
});
// REQ-FUNC-150dcb0b REQ-FUNC-f041ba07
it("reads up to the session's Read window lines and Read output size", async () => {
  const limits: Record<string, number> = { readLines: 3000, readChars: 120000 };
  const ctx = { ...context(), advanced: ((key: string) => limits[key]) as never };
  await writeFile(join(root, "many.txt"), Array.from({ length: 5000 }, (_, i) => `l${i}`).join("\n"));
  const lines = async (limit?: number) => {
    const result = await api.readTool.execute(
      ctx,
      { path: "many.txt", ...(limit ? { limit } : {}) },
      new AbortController().signal,
    );
    return String(result.text).split("\n").length;
  };
  expect(await lines()).toBe(3000);
  expect(await lines(4000)).toBe(3000);
  expect(await lines(100)).toBe(100);
  expect(
    (await api.readTool.execute(ctx, { path: "many.txt" }, new AbortController().signal)).truncated,
  ).toBe(true);
  expect(api.readTool.params.safeParse({ path: "many.txt", limit: 10000 }).success).toBe(true);
  limits.readChars = 10000;
  await writeFile(join(root, "wide.txt"), "y".repeat(20000));
  const wide = await api.readTool.execute(ctx, { path: "wide.txt" }, new AbortController().signal);
  expect(String(wide.text).length).toBeLessThanOrEqual(10000);
  expect(wide.truncated).toBe(true);
  limits.readChars = 60000;
  const whole = await api.readTool.execute(ctx, { path: "wide.txt" }, new AbortController().signal);
  expect(String(whole.text)).toBe(`1: ${"y".repeat(20000)}`);
});
it("handles empty files, offset beyond end, line limit and byte ceiling", async () => {
  const ctx = context();
  await writeFile(join(root, "empty.txt"), "");
  expect(await api.readTool.execute(ctx, { path: "empty.txt" }, new AbortController().signal)).toMatchObject({
    text: "",
    totalLines: 0,
    truncated: false,
  });
  await writeFile(join(root, "lines.txt"), Array.from({ length: 2100 }, (_, i) => `line${i}`).join("\n"));
  expect(await api.readTool.execute(ctx, { path: "lines.txt" }, new AbortController().signal)).toMatchObject({
    totalLines: 2100,
    truncated: true,
  });
  expect(
    await api.readTool.execute(ctx, { path: "lines.txt", offset: 3000 }, new AbortController().signal),
  ).toMatchObject({ text: "", totalLines: 2100 });
  const data = `${"x".repeat(270000)}\nlast line\n`;
  await writeFile(join(root, "large.txt"), data);
  expect(
    await api.readTool.execute(ctx, { path: "large.txt", offset: 2, limit: 1 }, new AbortController().signal),
  ).toMatchObject({ text: "2: last line", totalLines: 2, truncated: false, ref: "large.txt#L2-L2" });
  const large = await api.readTool.execute(ctx, { path: "large.txt" }, new AbortController().signal);
  // The clipped line continues where it was cut.
  expect(large).toMatchObject({
    truncated: true,
    lineClipped: true,
    nextOffset: 1,
    nextColumn: String(large.text).length - 2,
  });
  expect(large.ref).toBe("large.txt#L1-L1");
  expect(JSON.stringify(large).length).toBeLessThanOrEqual(32000);
  const target = await (await api.PathGuard.create(root)).resolve("large.txt");
  expect(ctx.lastReads.get(target.key)?.sha256).toBe(createHash("sha256").update(data).digest("hex"));
  expect(ctx.lastReads.size).toBe(3);
});
it("returns a binary file's size and SHA-256 instead of text, refuses PDFs and records no fingerprint", async () => {
  const ctx = context();
  // Larger than one read block, so the hash covers every block of a flash backup.
  const blob = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(200_000, 0xff)]);
  await writeFile(join(root, "blob"), blob);
  await writeFile(join(root, "vendor.PDF"), "%PDF");
  expect(await api.readTool.execute(ctx, { path: "blob" }, new AbortController().signal)).toEqual({
    binary: true,
    bytes: blob.length,
    sha256: createHash("sha256").update(blob).digest("hex"),
  });
  await expect(
    api.readTool.execute(ctx, { path: "vendor.PDF" }, new AbortController().signal),
  ).rejects.toThrow(/read_doc/);
  expect(ctx.lastReads.size).toBe(0);
  // A text read carries the whole file's hash too.
  await writeFile(join(root, "notes.txt"), "a\nb\n");
  expect(
    await api.readTool.execute(ctx, { path: "notes.txt", limit: 1 }, new AbortController().signal),
  ).toMatchObject({ text: "1: a", sha256: createHash("sha256").update("a\nb\n").digest("hex") });
});
it("decodes text that is not UTF-8 as Windows-1252, not as C1 control characters (H4)", async () => {
  // cp1252: euro sign, curly quotes, en dash and every byte the encoding leaves undefined.
  const bytes = Buffer.concat([
    Buffer.from("price "),
    Buffer.from([0x80, 0x20, 0x93]),
    Buffer.from("rated"),
    Buffer.from([0x94, 0x20, 0x96, 0x20, 0xb0, 0x81, 0x8d, 0x8f, 0x90, 0x9d]),
    Buffer.from(`\n${"/* vendor header */ ".repeat(8)}\n`),
  ]);
  await writeFile(join(root, "cp1252.txt"), bytes);
  expect(
    await api.readTool.execute(context(), { path: "cp1252.txt", limit: 1 }, new AbortController().signal),
  ).toMatchObject({ text: "1: price € “rated” – °\u0081\u008d\u008f\u0090\u009d" });
  expect(api.decodeCp1252(bytes)).toBe(new TextDecoder("windows-1252").decode(bytes));
  expect(api.encodeCp1252(api.decodeCp1252(bytes))).toEqual(bytes);
  expect(api.encodeCp1252("Ω")).toBeUndefined();
});
it("reads a short single-byte text that looks binary when asked to read it as text (H4)", async () => {
  const ctx = context();
  // 16 bytes of Latin-1 text: more than 10% of it is not UTF-8.
  const latin1 = Buffer.from("Température 25°C", "latin1");
  await writeFile(join(root, "short.txt"), latin1);
  expect(await api.readTool.execute(ctx, { path: "short.txt" }, new AbortController().signal)).toMatchObject({
    binary: true,
    note: expect.stringContaining("asText: true"),
  });
  expect(
    await api.readTool.execute(ctx, { path: "short.txt", asText: true }, new AbortController().signal),
  ).toMatchObject({ text: "1: Température 25°C", totalLines: 1 });
  // A real binary file read as text is still bounded text, and stays binary without asText.
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
    Buffer.from("IHDR"),
    Buffer.alloc(64),
  ]);
  await writeFile(join(root, "image.png"), png);
  const image = await api.readTool.execute(ctx, { path: "image.png" }, new AbortController().signal);
  expect(image).toMatchObject({ binary: true, bytes: png.length });
  // A file with NUL bytes gets no text hint.
  expect(image).not.toHaveProperty("note");
  expect(
    await api.readTool.execute(ctx, { path: "image.png", asText: true }, new AbortController().signal),
  ).toMatchObject({
    text: expect.stringMatching(/^1: ‰PNG\n/),
    sha256: createHash("sha256").update(png).digest("hex"),
  });
});
// M14 of the 2026-12-19 review: asText always decoded as Windows-1252 and no result named the encoding.
it("names the encoding it decoded and reads another one when asked", async () => {
  const ctx = context();
  const signal = new AbortController().signal;
  // "Привет" in Windows-1251.
  const cyrillic = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
  await writeFile(join(root, "ru.txt"), cyrillic);
  await writeFile(join(root, "plain.txt"), "plain\n");
  expect(await api.readTool.execute(ctx, { path: "ru.txt", asText: true }, signal)).toMatchObject({
    text: "1: Ïðèâåò",
    encoding: "windows-1252",
  });
  expect(await api.readTool.execute(ctx, { path: "ru.txt", encoding: "cp1251" }, signal)).toMatchObject({
    text: "1: Привет",
    encoding: "windows-1251",
  });
  // Edit and write keep the encoding the read used.
  expect(
    ctx.lastReads.get([...ctx.lastReads.keys()].find((key) => key.endsWith("ru.txt")) ?? ""),
  ).toMatchObject({ asText: true, encoding: "windows-1251" });
  expect(await api.readTool.execute(ctx, { path: "plain.txt" }, signal)).not.toHaveProperty("encoding");
  await expect(api.readTool.execute(ctx, { path: "ru.txt", encoding: "klingon" }, signal)).rejects.toThrow(
    'Unknown encoding "klingon". Use a label such as windows-1251',
  );
});
// U19 of the 2026-12-19 review: a locked file returned the raw EBUSY system error with the absolute path.
it("says a locked file is locked by another program", async () => {
  await writeFile(join(root, "locked.log"), "data\n");
  const busy = Object.assign(Error("EBUSY: resource busy or locked, open 'C:\\x\\locked.log'"), {
    code: "EBUSY",
  });
  vi.mocked(open).mockRejectedValueOnce(busy);
  await expect(
    api.readTool.execute(context(), { path: "locked.log" }, new AbortController().signal),
  ).rejects.toThrow("locked.log is locked by another program. Close it there, or wait, and read it again.");
});
it("counts mixed line endings when a CRLF crosses a read block boundary", async () => {
  const path = "mixed.txt";
  const data = `${"x".repeat(65535)}\r\nalpha\rbeta\ngamma\r\n\r\nlast`;
  await writeFile(join(root, path), data);
  const ctx = context();
  const signal = new AbortController().signal;
  const page = await api.readTool.execute(ctx, { path, offset: 2, limit: 4 }, signal);
  expect(page).toMatchObject({
    text: "2: alpha\n3: beta\n4: gamma\n5: ",
    totalLines: 6,
    nextOffset: 6,
    ref: "mixed.txt#L2-L5",
  });
  expect(await api.readTool.execute(ctx, { path, offset: 6 }, signal)).toMatchObject({
    text: "6: last",
    truncated: false,
  });
  expect([...ctx.lastReads.values()][0]?.sha256).toBe(createHash("sha256").update(data).digest("hex"));
});
it("names a missing file and a folder instead of passing on the system error", async () => {
  const signal = new AbortController().signal;
  const missing = api.readTool.execute(context(), { path: "docs/missing.c" }, signal);
  await expect(missing).rejects.toThrow("File not found: docs/missing.c. Check the path with list or glob.");
  // The system message would carry the absolute path of the workbench.
  await expect(missing).rejects.not.toThrow(root);
  await expect(api.readTool.execute(context(), { path: "docs" }, signal)).rejects.toThrow(
    "docs is a folder. Use list to see its entries.",
  );
});
it("reads a log that is appended to while it is read, as it was when opened", async () => {
  const path = join(root, "serial.log");
  await writeFile(path, "boot\nready\n");
  const ctx = context();
  // The tool checks its signal once before it opens the file and then before every block: the second
  // check runs after the size was taken, which is when another process appends.
  let checks = 0;
  const appending = {
    aborted: false,
    throwIfAborted() {
      if (++checks === 2) appendFileSync(path, "later\n");
    },
  } as unknown as AbortSignal;
  expect(await api.readTool.execute(ctx, { path: "serial.log" }, appending)).toMatchObject({
    text: "1: boot\n2: ready",
    totalLines: 2,
    growing: true,
  });
  expect(checks).toBeGreaterThanOrEqual(2);
  const settled = await api.readTool.execute(ctx, { path: "serial.log" }, new AbortController().signal);
  expect(settled).toMatchObject({ text: "1: boot\n2: ready\n3: later", totalLines: 3 });
  expect(settled).not.toHaveProperty("growing");
  // Other readers of the same window keep the strict check: a citation must match its indexed source.
  checks = 0;
  await expect(readWindow(await api.PathGuard.create(root), "serial.log", 1, 10, appending)).rejects.toThrow(
    "File changed while reading",
  );
});
it("reads the full log of a command run, the only readable file under .vera", async () => {
  await mkdir(join(root, ".vera/runs"), { recursive: true });
  await writeFile(join(root, ".vera/runs/run_01ABC.log"), "first error\n");
  await writeFile(join(root, ".vera/other.txt"), "private\n");
  const signal = new AbortController().signal;
  expect(await api.readTool.execute(context(), { path: ".vera/runs/run_01ABC.log" }, signal)).toMatchObject({
    text: expect.stringContaining("first error"),
  });
  await expect(api.readTool.execute(context(), { path: ".vera/other.txt" }, signal)).rejects.toThrow(
    /ignored/,
  );
});
// The FIFO has no writer: opening it would block the read for good.
it.skipIf(process.platform === "win32")("refuses a FIFO without opening it", async () => {
  execFileSync("mkfifo", [join(root, "pipe")]);
  const signal = new AbortController().signal;
  await expect(api.readTool.execute(context(), { path: "pipe" }, signal)).rejects.toThrow(
    "Read an ordinary file.",
  );
  await expect(readGuardedFile(await api.PathGuard.create(root), "pipe", 1024, signal)).rejects.toThrow(
    "Read an ordinary file.",
  );
});
it("registry capping of escaped numbered text retains the exact visible line range", async () => {
  const ctx = context();
  const line = '"'.repeat(200);
  await writeFile(join(root, "quotes.txt"), Array.from({ length: 200 }, () => line).join("\n"));
  const registry = new api.ToolRegistry();
  const signal = new AbortController().signal;
  const outcome = await registry.execute(ctx, "read", { path: "quotes.txt" }, signal);
  const result = JSON.parse(outcome.text) as {
    ref: string;
    text: string;
    truncated: boolean;
    nextOffset: number;
  };
  expect(outcome.text.length).toBeLessThanOrEqual(32000);
  expect(result.truncated).toBe(true);
  const lines = result.text.split("\n");
  expect(lines.at(-1)).toBe(`${lines.length}: ${line}`);
  expect(result.ref).toBe(`quotes.txt#L1-L${lines.length}`);
  expect(result.nextOffset).toBe(lines.length + 1);
  const next = await registry.execute(
    ctx,
    "read",
    { path: "quotes.txt", offset: result.nextOffset, limit: 1 },
    signal,
  );
  expect(JSON.parse(next.text)).toMatchObject({ text: `${lines.length + 1}: ${line}` });
});

it("marks a partial first line and continues inside it when serialized text is too long", async () => {
  const path = "wide-escaped.txt";
  await writeFile(join(root, path), `${'"'.repeat(24000)}\ntail\n`);
  const outcome = await new api.ToolRegistry().execute(
    context(),
    "read",
    { path },
    new AbortController().signal,
  );
  expect(outcome.text.length).toBeLessThanOrEqual(32000);
  const page = JSON.parse(outcome.text);
  expect(page).toMatchObject({
    text: expect.stringMatching(/^1: "+$/),
    lineClipped: true,
    nextOffset: 1,
    nextColumn: page.text.length - 2,
    ref: `${path}#L1-L1`,
    truncated: true,
  });
  const rest = JSON.parse(
    (
      await new api.ToolRegistry().execute(
        context(),
        "read",
        { path, offset: 1, column: page.nextColumn },
        new AbortController().signal,
      )
    ).text,
  );
  expect(rest.text).toBe(`1: ${'"'.repeat(24000 - (page.nextColumn - 1))}\n2: tail`);
});

it("reads the whole of an over-long line by following nextOffset and nextColumn (H4)", async () => {
  // A one-line JSON document of 226,900 characters, with a multi-byte character across page ends.
  const line = `{"data":"${"ab€😀".repeat(45_378)}"}`.slice(0, 226_900);
  await writeFile(join(root, "wide.json"), `${line}\nafter\n`);
  const registry = new api.ToolRegistry();
  let args: Record<string, unknown> = { path: "wide.json" };
  let collected = "";
  for (let pages = 0; pages < 50; pages++) {
    const outcome = await registry.execute(context(), "read", args, new AbortController().signal);
    const page = JSON.parse(outcome.text);
    expect(outcome.text.length).toBeLessThanOrEqual(32000);
    const first = String(page.text).split("\n")[0] ?? "";
    expect(first.startsWith("1: ")).toBe(true);
    collected += first.slice(3);
    if (!page.nextColumn) break;
    expect(page).toMatchObject({ lineClipped: true, nextOffset: 1 });
    args = { path: "wide.json", offset: page.nextOffset, column: page.nextColumn };
  }
  expect(collected).toBe(line);
});
