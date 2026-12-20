import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, open, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentFolderPattern, type EventEnvelope, eventEnvelopeSchema } from "@vera/shared";
import type { FSWatcher } from "chokidar";
import { strToU8, zipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";

const watched = vi.hoisted(() => [] as { watcher: FSWatcher; ready: Promise<void> }[]);
vi.mock("chokidar", async (original) => {
  const actual = await original<typeof import("chokidar")>();
  return {
    ...actual,
    watch: (...args: Parameters<typeof actual.watch>) => {
      const watcher = actual.watch(...args);
      const ready = new Promise<void>((resolve) => {
        watcher.once("ready", resolve);
        watcher.once("error", () => resolve());
        // A watcher closed during its first scan never reports ready.
        const close = watcher.close.bind(watcher);
        watcher.close = () => {
          resolve();
          return close();
        };
      });
      watched.push({ watcher, ready });
      return watcher;
    },
  };
});

import { SettingsService } from "../settings/service.js";
import { DocumentsRepository } from "../storage/repos/documents.js";
import { WorkbenchService } from "../workbench/service.js";
import { type DocumentProcessor, Ingester, PDF_LIMIT, TEXT_LIMIT } from "./ingest.js";
import { KeywordSearch } from "./keyword.js";
import { createDocumentProcessor } from "./processor.js";

function latestWatcher() {
  const current = watched.at(-1);
  if (!current) throw Error("No watcher was started");
  return current;
}
/** The watcher in use once it is ready; the ingester may replace its first one while it starts. */
async function readyWatcher() {
  for (;;) {
    const current = latestWatcher();
    await current.ready;
    if (watched.at(-1) === current) return current;
  }
}

it("retries failed documents without reprocessing unchanged successful documents", async () => {
  const process = createDocumentProcessor(async () => {
    throw Error("Unexpected PDF extraction");
  });
  const calls: string[] = [];
  let fail = true;
  const h = await harness(async (input) => {
    calls.push(input.path);
    if (fail && input.path === "docs/bad.md") throw Error("Temporary extraction failure");
    return process(input);
  });
  await writeFile(join(h.folder, "docs/good.md"), "Retain this manual.\n");
  await writeFile(join(h.folder, "docs/bad.md"), "Retry this manual.\n");
  await h.service.reindexDocuments();
  const rows = new DocumentsRepository(h.db);
  const goodId = rows.get("docs/good.md")?.id;
  expect(rows.get("docs/bad.md")?.status).toBe("failed");
  expect(rows.get("docs/good.md")?.status).toBe("indexed");
  calls.length = 0;
  fail = false;
  await h.service.reindexDocuments(undefined, true);
  expect(rows.get("docs/bad.md")?.status).toBe("indexed");
  expect(rows.get("docs/good.md")?.id).toBe(goodId);
  expect(calls).toEqual(["docs/bad.md"]);
});

it("indexes and validates text with explicit UTF-16 and legacy single-byte encodings", async () => {
  const h = await harness(
    createDocumentProcessor(async () => {
      throw Error("Unexpected PDF extraction");
    }),
  );
  await writeFile(
    join(h.folder, "docs/wide.txt"),
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Wide capacitor 20 µF\n", "utf16le")]),
  );
  await writeFile(join(h.folder, "docs/legacy.txt"), Buffer.from("Legacy capacitor 35 µF\n", "latin1"));
  await h.service.reindexDocuments();
  const rows = new DocumentsRepository(h.db);
  for (const [path, text] of [
    ["docs/wide.txt", "Wide capacitor 20 µF"],
    ["docs/legacy.txt", "Legacy capacitor 35 µF"],
  ] as const) {
    const row = rows.get(path);
    expect(row?.status).toBe("indexed");
    if (!row) throw Error("Missing indexed text document");
    expect(rows.extraction(row.id)).toMatchObject({ kind: "text", lines: [text] });
  }
});

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.reverse().splice(0)) await close();
});
async function harness(
  processDocument?: DocumentProcessor,
  prepare?: (folder: string) => Promise<void>,
  createDocs = true,
) {
  const root = await mkdtemp(join(tmpdir(), "vera-ingest-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "bench");
  await mkdir(folder);
  await prepare?.(folder);
  const files = {
    read: async (path: string) => {
      try {
        return await readFile(path, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw e;
      }
    },
    writeAtomic: async (path: string, text: string) => {
      await writeFile(path, text);
    },
  };
  const settings = new SettingsService({
    files,
    paths: { userData: root, settings: join(root, "settings.json"), logs: join(root, "logs") },
    uuid: randomUUID,
    changed: () => {},
  });
  await settings.load();
  cleanup.push(() => settings.close());
  const events: EventEnvelope[] = [];
  const service = new WorkbenchService(
    {
      files,
      settings,
      pid: process.pid,
      appVersion: "0.0.0",
      now: () => new Date(),
      token: randomUUID,
      changed: (event) => {
        events.push(eventEnvelopeSchema.parse(event));
      },
    },
    processDocument,
  );
  cleanup.push(() => service.close());
  await service.create(folder, "Ingest");
  if (createDocs) await mkdir(join(folder, "docs"), { recursive: true });
  const db = service.getDatabase();
  const row = () =>
    db.prepare("SELECT * FROM documents WHERE path='docs/board.md'").get() as
      | { sha256: string; status: string }
      | undefined;
  return { root, folder, service, db, events, row, files, settings };
}

it.each(["completes", "fails"] as const)(
  "keeps the confirmed count stable when the previous model %s during save",
  async (outcome) => {
    const gate = () => {
      let resolve = () => {};
      const promise = new Promise<void>((done) => {
        resolve = done;
      });
      return { resolve, promise };
    };
    const processStarted = gate();
    const processReleased = gate();
    const configWriteStarted = gate();
    const configWriteReleased = gate();
    const h = await harness(async ({ embeddings }) => {
      if (embeddings?.model === "Xenova/bge-small-en-v1.5") {
        processStarted.resolve();
        await processReleased.promise;
        if (outcome === "fails") throw Error("Superseded model failed.");
      }
      return { status: "indexed", chunks: [] };
    });
    const writeAtomic = h.files.writeAtomic;
    vi.spyOn(h.files, "writeAtomic").mockImplementation(async (path, content) => {
      if (path.endsWith("workbench.yaml")) {
        configWriteStarted.resolve();
        await configWriteReleased.promise;
      }
      await writeAtomic(path, content);
    });
    try {
      await writeFile(join(h.folder, "docs/board.md"), "# Board");
      await processStarted.promise;
      const config = h.service.getSnapshot().config;
      const saved = h.service.updateConfig(
        { embeddings: { ...config.embeddings, model: "Xenova/multilingual-e5-small" } },
        config.id,
        [],
        {},
        { from: config.embeddings.model, count: 0 },
      );
      await configWriteStarted.promise;
      processReleased.resolve();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(h.row()?.status).toBe("pending");
      configWriteReleased.resolve();
      await saved;
      await expect.poll(h.row, { timeout: 3500 }).toMatchObject({ status: "indexed" });
      expect(
        h.events.some(
          (item) =>
            item.topic === "workbench" &&
            item.event.type === "index.document" &&
            item.event.document?.status === "failed",
        ),
      ).toBe(false);
    } finally {
      processReleased.resolve();
      configWriteReleased.resolve();
    }
  },
  15000,
);

it("publishes processor chunks and locators atomically with indexed status", async () => {
  const h = await harness(async () => ({
    status: "indexed",
    chunks: [
      {
        text: "Board > Power\n3.3 V supply",
        locator: { type: "heading", path: ["Board", "Power"], slug: "power", start: 2, end: 3 },
      },
      {
        text: "second paragraph",
        locator: { type: "heading", path: ["Board", "Power"], slug: "power", start: 4, end: 4 },
      },
    ],
  }));
  await writeFile(join(h.folder, "docs/board.md"), "# Board\n## Power\n3.3 V supply\nsecond paragraph");
  await h.service.reindexDocuments();
  expect(h.row()).toMatchObject({ status: "indexed" });
  const chunks = h.db.prepare("SELECT ordinal,text,locator_json,chars FROM chunks ORDER BY ordinal").all();
  expect(chunks).toHaveLength(2);
  expect(chunks[0]).toEqual({
    ordinal: 0,
    text: "Board > Power\n3.3 V supply",
    chars: 26,
    locator_json: JSON.stringify({
      type: "heading",
      path: ["Board", "Power"],
      slug: "power",
      start: 2,
      end: 3,
    }),
  });
  await rm(join(h.folder, "docs/board.md"));
  await h.service.reindexDocuments();
  expect(h.db.prepare("SELECT * FROM chunks").all()).toEqual([]);
});

it("synchronizes real watcher add/change/unlink with document rows and events", async () => {
  const h = await harness();
  await writeFile(join(h.folder, "docs/board.md"), "board one");
  await expect.poll(h.row, { timeout: 7000 }).toMatchObject({ status: "pending" });
  const hash = h.row()?.sha256;
  expect(hash).toMatch(/^[a-f0-9]{64}$/);
  await writeFile(join(h.folder, "docs/board.md"), "board two");
  await expect.poll(() => h.row()?.sha256, { timeout: 7000 }).not.toBe(hash);
  await rm(join(h.folder, "docs/board.md"));
  await expect.poll(h.row, { timeout: 7000 }).toBeUndefined();
  expect(h.events.filter((e) => e.topic === "workbench" && e.event.type === "index.document")).toHaveLength(
    3,
  );
  expect(h.events.some((e) => e.topic === "workbench" && e.event.type === "index.progress")).toBe(true);
}, 25000);

it("debounces bursts for one second and skips identical hashes without processing/events", async () => {
  let calls = 0;
  const h = await harness(async () => {
    calls++;
    return { status: "indexed" };
  });
  await writeFile(join(h.folder, "docs/board.md"), "one");
  await expect.poll(h.row, { timeout: 7000 }).toMatchObject({ status: "indexed" });
  const saved = h.row();
  const marker = h.events.length;
  await writeFile(join(h.folder, "docs/board.md"), "one");
  await expect
    .poll(
      () =>
        h.events
          .slice(marker)
          .some((e) => e.topic === "workbench" && e.event.type === "index.progress" && e.event.pending === 0),
      { timeout: 7000 },
    )
    .toBe(true);
  expect(h.row()).toEqual(saved);
  expect(calls).toBe(1);
  expect(
    h.events.slice(marker).filter((e) => e.topic === "workbench" && e.event.type === "index.document"),
  ).toEqual([]);
  await writeFile(join(h.folder, "docs/board.md"), "two");
  await new Promise((resolve) => setTimeout(resolve, 200));
  await writeFile(join(h.folder, "docs/board.md"), "three");
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(calls).toBe(1);
  await expect.poll(() => calls, { timeout: 7000 }).toBe(2);
}, 25000);

// REQ-FUNC-2fba7b9c
it("waits the application's Indexing pause before it indexes a change", async () => {
  const h = await harness(async () => ({ status: "indexed" }));
  const pauses = () =>
    spy.mock.calls.map(([, delay]) => delay).filter((delay) => delay === 300 || delay === 1000);
  const spy = vi.spyOn(globalThis, "setTimeout");
  try {
    await h.service.updateConfig({ name: "Ingest one" });
    expect(pauses().at(-1)).toBe(1000);
    await h.settings.update({ advanced: { indexingPause: 300 } });
    await h.service.updateConfig({ name: "Ingest two" });
    expect(pauses().at(-1)).toBe(300);
  } finally {
    spy.mockRestore();
  }
});

it("starts a pass at most 10 s after the first of a run of changes that never pauses", async () => {
  const h = await harness(async () => ({ status: "indexed" }));
  const spy = vi.spyOn(globalThis, "setTimeout");
  const clock = vi.spyOn(Date, "now");
  const start = Date.now();
  // The last pause the ingest service asked for (its other timers use other delays).
  const delays = () => spy.mock.calls.map(([, delay]) => delay).filter((delay) => typeof delay === "number");
  try {
    clock.mockReturnValue(start);
    await h.service.updateConfig({ name: "Burst one" });
    expect(delays().at(-1)).toBe(1000);
    // Changes keep coming every 0.9 s: each restarts the pause, until the burst reaches 10 s.
    clock.mockReturnValue(start + 9_500);
    await h.service.updateConfig({ name: "Burst two" });
    // The harness's own first request may have opened the burst a few ms before the clock was set.
    expect(delays().at(-1)).toBeLessThanOrEqual(500);
    expect(delays().at(-1)).toBeGreaterThan(400);
    clock.mockReturnValue(start + 10_400);
    await h.service.updateConfig({ name: "Burst three" });
    expect(delays().at(-1)).toBe(0);
  } finally {
    clock.mockRestore();
    spy.mockRestore();
  }
});

// REQ-FUNC-ad5868a2
it("documentation preview counts exactly the documents ingest admits for the same selection", async () => {
  const h = await harness(async () => ({ status: "indexed", chunks: [] }));
  const files: Record<string, string> = {
    "docs/a.md": "# A\n",
    "docs/b.pdf": "%PDF-1.7",
    "docs/c.docx": "PK",
    "docs/d.doc": "legacy",
    "docs/~$c.docx": "owner",
    "docs/x.bin": "opaque",
    "Manuals (RM0440)/rm.pdf": "%PDF-1.7 rm",
    "notes/skip.txt": "excluded",
    "notes/keep.md": "# Keep\n",
  };
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(h.folder, path, ".."), { recursive: true });
    await writeFile(join(h.folder, path), content);
  }
  const docs = {
    include: ["docs/**", documentFolderPattern("Manuals (RM0440)"), "notes/**"],
    exclude: ["notes/skip.txt"],
  };
  await h.service.updateConfig({ docs });
  await h.service.reindexDocuments();
  const admitted = (
    h.db.prepare("SELECT path FROM documents WHERE status <> 'unsupported' ORDER BY path").all() as {
      path: string;
    }[]
  ).map((row) => row.path);
  expect(admitted).toEqual([
    "Manuals (RM0440)/rm.pdf",
    "docs/a.md",
    "docs/b.pdf",
    "docs/c.docx",
    "notes/keep.md",
  ]);
  const preview = await h.service.previewDocuments(h.folder, { ...docs, gitignore: true, maxFiles: 10000 });
  expect(preview.files).toBe(admitted.length);
  expect(preview.officePending).toBe(1);
}, 15000);

it("enforces inclusive PDF/text limits, records binary text as unsupported and ignores other types", async () => {
  const h = await harness();
  // PDF bytes are opaque to ingest; sparse files exercise actual sizes cheaply.
  for (const [name, bytes] of [
    ["exact.pdf", PDF_LIMIT],
    ["large.pdf", PDF_LIMIT + 1],
    ["large.txt", TEXT_LIMIT + 1],
  ] as const) {
    const file = await open(join(h.folder, "docs", name), "w");
    await file.truncate(bytes);
    await file.close();
  }
  await writeFile(join(h.folder, "docs/exact.txt"), Buffer.alloc(TEXT_LIMIT, 65));
  await writeFile(join(h.folder, "docs/blob.txt"), Buffer.from([0, 1, 2]));
  await writeFile(join(h.folder, "docs/blob.bin"), "opaque");
  await h.service.reindexDocuments();
  const rows = new DocumentsRepository(h.db);
  expect(rows.get("docs/exact.pdf")).toMatchObject({ status: "pending", bytes: PDF_LIMIT });
  expect(rows.get("docs/exact.txt")).toMatchObject({ status: "pending", bytes: TEXT_LIMIT });
  for (const path of ["docs/large.pdf", "docs/large.txt"])
    expect(rows.get(path)).toMatchObject({ status: "unsupported", error: "SIZE_LIMIT", sha256: null });
  // Files of other types are not selected, so they get no row (TASK-e5310cdb).
  expect(rows.get("docs/blob.bin")).toBeUndefined();
  expect(rows.get("docs/blob.txt")).toMatchObject({ status: "unsupported", error: "BINARY" });
}, 15000);

function derived(h: Awaited<ReturnType<typeof harness>>) {
  const doc = new DocumentsRepository(h.db).get("docs/board.md");
  const id = h.db
    .prepare("INSERT INTO chunks(doc_id,ordinal,text,chars) VALUES(?,0,'uniquetoken',11)")
    .run(doc?.id).lastInsertRowid;
  h.db.prepare("INSERT INTO embeddings VALUES(?,'test',384,?)").run(id, Buffer.alloc(1536));
}
it("searches real extracted watcher chunks through change, hash skip, reindex and deletion", async () => {
  const h = await harness(
    createDocumentProcessor(async () => {
      throw Error("PDF unused");
    }),
  );
  const search = new KeywordSearch(h.db);
  const path = join(h.folder, "docs/board.md");
  await writeFile(path, "# Registers\n## Control\nI2C1_CR1 defines enable bits.");
  await expect.poll(() => search.search("C1_CR"), { timeout: 7000 }).toHaveLength(1);
  expect(search.search("I2C1_CR1")[0]).toMatchObject({
    path: "docs/board.md",
    locator: { type: "heading", slug: "control", start: 2, end: 3 },
  });
  const original = search.search("I2C1_CR1");
  const marker = h.events.length;
  await writeFile(path, "# Registers\n## Control\nI2C1_CR1 defines enable bits.");
  await expect
    .poll(
      () =>
        h.events
          .slice(marker)
          .some((e) => e.topic === "workbench" && e.event.type === "index.progress" && e.event.pending === 0),
      { timeout: 7000 },
    )
    .toBe(true);
  expect(search.search("I2C1_CR1")).toEqual(original);
  await writeFile(path, "# Registers\n## Status\nSPI2_SR defines status flags.");
  await expect.poll(() => search.search("PI2_SR"), { timeout: 7000 }).toHaveLength(1);
  expect(search.search("I2C1_CR1")).toEqual([]);
  await h.service.reindexDocuments();
  expect(search.search("SPI2_SR")).toHaveLength(1);
  await rm(path);
  await expect.poll(() => search.search("SPI2_SR"), { timeout: 7000 }).toEqual([]);
  for (const table of ["chunks_fts", "chunks_tri"])
    h.db.prepare(`INSERT INTO ${table}(${table},rank) VALUES('integrity-check',1)`).run();
}, 25000);
function expectDerivedEmpty(h: Awaited<ReturnType<typeof harness>>) {
  for (const table of ["chunks", "embeddings"])
    expect(h.db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
  for (const table of ["chunks_fts", "chunks_tri"])
    expect(h.db.prepare(`SELECT rowid FROM ${table} WHERE ${table} MATCH 'uniquetoken'`).all()).toEqual([]);
}
it.each(["delete", "change", "reindex"] as const)(
  "atomically clears derived FTS/embeddings/chunks on %s",
  async (action) => {
    const h = await harness();
    await writeFile(join(h.folder, "docs/board.md"), "one");
    await h.service.reindexDocuments();
    derived(h);
    if (action === "reindex") await h.service.reindexDocuments();
    else if (action === "delete") {
      await rm(join(h.folder, "docs/board.md"));
      await expect.poll(h.row, { timeout: 7000 }).toBeUndefined();
    } else {
      const hash = h.row()?.sha256;
      await writeFile(join(h.folder, "docs/board.md"), "two");
      await expect.poll(() => h.row()?.sha256, { timeout: 7000 }).not.toBe(hash);
    }
    expectDerivedEmpty(h);
    if (action !== "delete") expect(h.row()).toMatchObject({ status: "pending" });
  },
  12000,
);

it("respects includes/excludes/ignore negation, permanent roots and live policy changes", async () => {
  const h = await harness();
  for (const dir of ["docs/.git", "docs/.VERA", "docs/node_modules", "firmware"])
    await mkdir(join(h.folder, dir), { recursive: true });
  for (const path of [
    "docs/board.md",
    "docs/no.md",
    "docs/keep.md",
    "docs/excluded.md",
    "docs/.git/g.txt",
    "docs/.VERA/v.txt",
    "docs/node_modules/n.txt",
    "firmware/readme.md",
  ])
    await writeFile(join(h.folder, path), "text");
  await writeFile(join(h.folder, ".vera/.veraignore"), "docs/*.md\n!docs/board.md\n!docs/keep.md\n");
  await h.service.updateConfig({
    docs: { include: ["**/*.md", "**/*.txt"], exclude: ["docs/keep.md", "docs/excluded.md"] },
  });
  await h.service.reindexDocuments();
  const rows = new DocumentsRepository(h.db);
  expect(rows.list().map((r) => r.path)).toEqual(["docs/board.md", "firmware/readme.md"]);
  await writeFile(join(h.folder, ".vera/.veraignore"), "docs/\n");
  await expect.poll(() => rows.get("docs/board.md"), { timeout: 7000 }).toBeUndefined();
  await h.service.updateConfig({ docs: { include: [] } });
  await expect.poll(() => rows.list(), { timeout: 7000 }).toEqual([]);
}, 18000);

it("rejects escaped globs and directory redirection without reading outside documents", async () => {
  const h = await harness();
  const external = join(h.root, "outside");
  await mkdir(external);
  await writeFile(join(external, "secret.md"), "outside data");
  await symlink(external, join(h.folder, "docs/linked"), process.platform === "win32" ? "junction" : "dir");
  await h.service.reindexDocuments();
  expect(new DocumentsRepository(h.db).list()).toEqual([]);
  await h.service.updateConfig({ docs: { include: ["../outside/**"] } });
  await expect(h.service.reindexDocuments()).rejects.toThrow("Glob must stay inside the workbench");
}, 12000);

it.skipIf(process.platform === "win32")("skips both internal and external file symlinks", async () => {
  const h = await harness();
  await writeFile(join(h.folder, "docs/board.md"), "inside");
  await writeFile(join(h.root, "outside.md"), "outside");
  await symlink(join(h.root, "outside.md"), join(h.folder, "docs/out.md"));
  await symlink(join(h.folder, "docs/board.md"), join(h.folder, "docs/in.md"));
  await h.service.reindexDocuments();
  expect(new DocumentsRepository(h.db).list().map((r) => r.path)).toEqual(["docs/board.md"]);
});

it("reports processor results/failure and continues the queue without leaking raw errors", async () => {
  const h = await harness(async ({ path }) => {
    if (path.endsWith("a.md")) throw Error("secret raw absolute path");
    if (path.endsWith("b.pdf")) return { status: "needs_ocr", pages: 2 };
    return { status: "indexed" };
  });
  for (const path of ["docs/a.md", "docs/b.pdf", "docs/c.html"])
    await writeFile(join(h.folder, path), "data");
  await h.service.reindexDocuments();
  const rows = new DocumentsRepository(h.db);
  expect(rows.get("docs/a.md")).toMatchObject({ status: "failed", error: "PROCESSING", indexedAt: null });
  expect(rows.get("docs/b.pdf")).toMatchObject({
    status: "needs_ocr",
    error: "NEEDS_OCR",
    pages: 2,
    indexedAt: null,
  });
  expect(rows.get("docs/c.html")).toMatchObject({ status: "indexed", error: null });
  expect(JSON.stringify(h.events)).not.toContain("secret raw");
  expect(
    h.events.some(
      (e) =>
        e.topic === "workbench" &&
        e.event.type === "index.progress" &&
        e.event.failed === 1 &&
        e.event.pending === 0,
    ),
  ).toBe(true);
});

it("serializes processors and aborts/drains them before closing or switching storage", async () => {
  let active = 0,
    maximum = 0,
    entered = false,
    aborted = false;
  const h = await harness(async ({ signal }) => {
    active++;
    maximum = Math.max(maximum, active);
    entered = true;
    await new Promise<void>((resolve) =>
      signal.addEventListener(
        "abort",
        () => {
          aborted = true;
          resolve();
        },
        { once: true },
      ),
    );
    active--;
    return { status: "indexed" };
  });
  await writeFile(join(h.folder, "docs/board.md"), "one");
  await writeFile(join(h.folder, "docs/two.md"), "two");
  await expect.poll(() => entered, { timeout: 7000 }).toBe(true);
  const other = join(h.root, "other");
  await mkdir(other);
  await h.service.create(other, "other");
  expect(aborted).toBe(true);
  expect(active).toBe(0);
  expect(maximum).toBe(1);
  expect(h.db.open).toBe(false);
  expect(
    h.events.filter(
      (e) =>
        e.topic === "workbench" &&
        e.event.type === "index.document" &&
        e.event.document?.status === "indexed",
    ),
  ).toEqual([]);
}, 12000);

it("close aborts explicit reindex processing without waiting behind it", async () => {
  let entered = false,
    release: () => void = () => {};
  const h = await harness(async ({ signal }) => {
    entered = true;
    await new Promise<void>((resolve) => {
      release = resolve;
      signal.addEventListener("abort", () => resolve(), { once: true });
    });
    return { status: "indexed" };
  });
  await writeFile(join(h.folder, "docs/board.md"), "one");
  const indexing = h.service.reindexDocuments();
  await expect.poll(() => entered).toBe(true);
  const closing = h.service.close();
  try {
    const closed = await Promise.race([
      closing.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
    ]);
    expect(closed).toBe(true);
  } finally {
    release();
    await indexing;
    await closing;
  }
});

it("unselected continuous writes cannot starve selected documents", async () => {
  const h = await harness();
  await mkdir(join(h.folder, "firmware"));
  await h.service.reindexDocuments();
  let count = 0;
  const timer = setInterval(() => {
    void writeFile(join(h.folder, "firmware/live.md"), String(count++));
  }, 150);
  try {
    await writeFile(join(h.folder, "docs/board.md"), "one");
    await expect.poll(h.row, { timeout: 2500 }).toMatchObject({ status: "pending" });
  } finally {
    clearInterval(timer);
  }
}, 7000);

it.each(["docs", "docs/"])(
  "directory selector %s keeps real file events synchronized",
  async (include) => {
    const h = await harness();
    await h.service.updateConfig({ docs: { include: [include] } });
    await writeFile(join(h.folder, "docs/board.md"), "one");
    await h.service.reindexDocuments();
    // Let startup/config batches settle before proving file-event admission.
    await new Promise((resolve) => setTimeout(resolve, 1300));
    const hash = h.row()?.sha256;
    await writeFile(join(h.folder, "docs/board.md"), "two");
    await expect.poll(() => h.row()?.sha256, { timeout: 3000 }).not.toBe(hash);
    await rm(join(h.folder, "docs/board.md"));
    await expect.poll(h.row, { timeout: 3000 }).toBeUndefined();
  },
  12000,
);

it("directory excludes and negative includes cannot starve selected document events", async () => {
  const h = await harness();
  await mkdir(join(h.folder, "docs/generated"));
  await mkdir(join(h.folder, "docs/excluded"));
  await h.service.updateConfig({
    docs: { include: ["docs", "!docs/generated"], exclude: ["docs/excluded/"] },
  });
  await h.service.reindexDocuments();
  let count = 0;
  const jobs: Promise<unknown>[] = [];
  const timer = setInterval(() => {
    for (const dir of ["generated", "excluded"])
      jobs.push(writeFile(join(h.folder, `docs/${dir}/live.md`), String(count++)));
  }, 150);
  try {
    await writeFile(join(h.folder, "docs/board.md"), "one");
    await expect.poll(h.row, { timeout: 2500 }).toMatchObject({ status: "pending" });
    expect(new DocumentsRepository(h.db).list().map((r) => r.path)).toEqual(["docs/board.md"]);
  } finally {
    clearInterval(timer);
    await Promise.all(jobs);
  }
}, 7000);

it("keeps read-only snapshots and lost-token source storage untouched", async () => {
  const h = await harness();
  await writeFile(join(h.folder, "docs/board.md"), "one");
  await h.service.reindexDocuments();
  const rows = new DocumentsRepository(h.db),
    before = rows.list();
  const lockPath = join(h.folder, ".vera/lock");
  const lock = JSON.parse(await readFile(lockPath, "utf8"));
  await writeFile(lockPath, JSON.stringify({ ...lock, token: "foreign" }));
  await writeFile(join(h.folder, "docs/board.md"), "two");
  const marker = h.events.length;
  await expect
    .poll(
      () =>
        h.events
          .slice(marker)
          .some((e) => e.topic === "workbench" && e.event.type === "index.progress" && e.event.failed === 1),
      { timeout: 7000 },
    )
    .toBe(true);
  expect(rows.list()).toEqual(before);
  await expect(h.service.reindexDocuments()).rejects.toMatchObject({ code: "DENIED" });
  await h.service.open(h.folder);
  expect(h.service.getSnapshot().readOnly).toBe(true);
  await expect(h.service.reindexDocuments()).rejects.toMatchObject({ code: "DENIED" });
  expect(new DocumentsRepository(h.service.getDatabase()).list()).toEqual(before);
}, 12000);

it("rebuilds chunks when workbench embedding settings change without source edits", async () => {
  const h = await harness(
    createDocumentProcessor(async () => {
      throw Error("No PDF expected");
    }),
  );
  await writeFile(
    join(h.folder, "docs/board.md"),
    `# Board\n${"Power supply measurement reference. ".repeat(120)}`,
  );
  await h.service.reindexDocuments();
  const before = h.db.prepare("SELECT count(*) FROM chunks").pluck().get() as number;
  await h.service.updateConfig({
    embeddings: { model: "Xenova/bge-small-en-v1.5", chunkSize: 400, overlap: 50 },
  });
  await h.service.reindexDocuments();
  const after = h.db.prepare("SELECT count(*) FROM chunks").pluck().get() as number;
  expect(after).toBeGreaterThan(before);
  expect(h.db.prepare("SELECT max(chars) FROM chunks").pluck().get()).toBeLessThanOrEqual(400);
});

// REQ-REL-2512a455: a root created after readiness must keep real change listeners too.
it("observes rewrites when the selected source directory appears after watcher readiness", async () => {
  const h = await harness(undefined, undefined, false);
  await readyWatcher();
  await mkdir(join(h.folder, "docs"));
  const path = join(h.folder, "docs/board.md");
  await writeFile(path, "before");
  await expect.poll(h.row, { timeout: 7000 }).toMatchObject({ status: "pending" });
  expect(h.row()?.sha256).toBe(createHash("sha256").update("before").digest("hex"));
  await writeFile(path, "after");
  await expect.poll(h.row, { timeout: 7000 }).toMatchObject({
    status: "pending",
    sha256: createHash("sha256").update("after").digest("hex"),
  });
});

it("does not traverse SDK siblings when the selected docs root is initially missing", async () => {
  const h = await harness(
    undefined,
    async (folder) => {
      await mkdir(join(folder, "SDK/vendor/generated"), { recursive: true });
      await writeFile(join(folder, "SDK/vendor/generated/unrelated.md"), "SDK");
    },
    false,
  );
  const current = await readyWatcher();
  expect(Object.keys(current.watcher.getWatched()).some((path) => path.includes("SDK"))).toBe(false);
  await mkdir(join(h.folder, "docs"));
  await writeFile(join(h.folder, "docs/board.md"), "selected");
  await expect.poll(h.row, { timeout: 7000 }).toMatchObject({ status: "pending" });
  await rm(join(h.folder, "docs"), { recursive: true });
  await expect.poll(h.row, { timeout: 7000 }).toBeUndefined();
  await mkdir(join(h.folder, "docs"));
  await writeFile(join(h.folder, "docs/board.md"), "recreated");
  await expect.poll(h.row, { timeout: 7000 }).toMatchObject({ status: "pending" });
});

it("rebinds source roots, retaining policy monitoring and releasing the old watcher", async () => {
  const h = await harness();
  const old = await readyWatcher();
  await mkdir(join(h.folder, "reference/nested"), { recursive: true });
  await h.service.updateConfig({ docs: { include: ["reference/nested/**"] } });
  await expect.poll(() => watched.at(-1) !== old, { timeout: 3000 }).toBe(true);
  const current = latestWatcher();
  await current.ready;
  expect(old.watcher.getWatched()).toEqual({});
  expect(Object.keys(current.watcher.getWatched())).not.toContain(join(h.folder, "docs"));
  await writeFile(join(h.folder, "reference/nested/new.md"), "new source");
  const source = () =>
    h.db.prepare("SELECT status FROM documents WHERE path='reference/nested/new.md'").get();
  await expect.poll(source, { timeout: 7000 }).toMatchObject({ status: "pending" });
  await writeFile(join(h.folder, ".vera/.veraignore"), "reference/**\n");
  await expect.poll(source, { timeout: 7000 }).toBeUndefined();
  await h.service.close();
  expect(current.watcher.getWatched()).toEqual({});
});

it("does not traverse a symlink ancestor of an explicitly selected nested root", async () => {
  const h = await harness();
  const outside = join(h.root, "outside/deeper");
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, "secret.md"), "outside");
  await symlink(
    join(h.root, "outside"),
    join(h.folder, "docs/linked"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const old = await readyWatcher();
  await h.service.updateConfig({ docs: { include: ["docs/linked/deeper/**"] } });
  await expect.poll(() => latestWatcher() !== old).toBe(true);
  const current = latestWatcher();
  await current.ready;
  expect(
    Object.keys(current.watcher.getWatched()).some(
      (path) => path.includes("deeper") || path.includes("outside"),
    ),
  ).toBe(false);
  await h.service.reindexDocuments();
  expect(new DocumentsRepository(h.db).list()).toEqual([]);
});

it.each(["rebind", "close"])("settles startup waitIdle when %s cancels readiness", async (action) => {
  const h = await harness();
  const config = h.service.getSnapshot().config;
  const ingest = new Ingester({
    root: h.folder,
    db: h.db,
    config: () => config,
    now: () => new Date(),
    assertWritable: () => {},
    emit: () => {},
  });
  cleanup.push(() => ingest.close());
  // Fault injection over a real watcher: startup IO hasn't delivered readiness yet.
  latestWatcher().watcher.removeAllListeners("ready");
  const pending = ingest.waitIdle();
  await Promise.resolve();
  if (action === "rebind") {
    config.docs = { include: ["reference/**"], exclude: [], gitignore: true, maxFiles: 10000 };
    ingest.request();
  } else await ingest.close();
  await pending;
});

// REQ-REL-7a48f161 REQ-SEC-58c879e8
it("fails unreadable or oversized office files one by one while the rest of the folder indexes", async () => {
  const h = await harness(
    createDocumentProcessor(async () => {
      throw Error("No PDF expected.");
    }),
  );
  const fixture = await readFile(
    new URL("../../../../../tests/fixtures/documents/office/review.docx", import.meta.url),
  );
  // One stored entry whose central directory record declares 2 GiB uncompressed.
  const declaredHuge = zipSync({ "xl/workbook.xml": strToU8("<workbook/>") }, { level: 0 });
  const end = new DataView(declaredHuge.buffer, declaredHuge.byteOffset, declaredHuge.byteLength);
  end.setUint32(end.getUint32(declaredHuge.length - 22 + 16, true) + 24, 0x7fffffff, true);
  const crowded: Record<string, Uint8Array> = {};
  for (let i = 0; i <= 10000; i++) crowded[`p/${i}`] = new Uint8Array();
  const files: Record<string, Uint8Array> = {
    "docs/good.docx": fixture,
    "docs/truncated.docx": fixture.subarray(0, fixture.length / 2),
    "docs/no-main.docx": zipSync({ "[Content_Types].xml": strToU8("<Types/>") }),
    "docs/encrypted.docx": new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]),
    "docs/crowded.xlsx": zipSync(crowded, { level: 0 }),
    "docs/declared-huge.xlsx": declaredHuge,
  };
  for (const [path, bytes] of Object.entries(files)) await writeFile(join(h.folder, path), bytes);
  await h.service.reindexDocuments();
  const rows = new DocumentsRepository(h.db);
  expect(rows.get("docs/good.docx")).toMatchObject({ kind: "document", status: "indexed", error: null });
  for (const path of ["docs/truncated.docx", "docs/no-main.docx", "docs/encrypted.docx"])
    expect(rows.get(path)).toMatchObject({ status: "failed", error: "PROCESSING" });
  expect(rows.get("docs/declared-huge.xlsx")).toMatchObject({ status: "failed", error: "SIZE_LIMIT" });
  expect(rows.get("docs/crowded.xlsx")).toMatchObject({
    kind: "spreadsheet",
    status: "failed",
    error: "SIZE_LIMIT",
  });
  expect(new KeywordSearch(h.db).search("NRST")[0]).toMatchObject({ path: "docs/good.docx" });
}, 20000);
