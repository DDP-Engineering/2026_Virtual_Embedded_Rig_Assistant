import { EventEmitter } from "node:events";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { embeddingModelIds, workbenchSchema } from "@vera/shared";
import Database from "better-sqlite3";
import { afterEach, expect, it, vi } from "vitest";

const watched = vi.hoisted(() => ({ latest: undefined as unknown }));
/** A watcher that reports only what a test emits, so that no real file event starts a pass. */
vi.mock("chokidar", async (original) => ({
  ...(await original<typeof import("chokidar")>()),
  watch: () => {
    const watcher = Object.assign(new EventEmitter(), { close: async () => {} });
    watched.latest = watcher;
    queueMicrotask(() => watcher.emit("ready"));
    return watcher;
  },
}));

import { DocumentsRepository } from "../storage/repos/documents.js";
import { rebuildingEmbeddings } from "../storage/repos/embedding-rebuild.js";
import { schemaSql } from "../storage/schema.js";
import type { EmbeddingPort } from "./embedding.js";
import { type DocumentInput, type DocumentProcessor, Ingester } from "./ingest.js";
import { inspectSource } from "./inspect.js";
import { createDocumentProcessor } from "./processor.js";
import { DocumentKnowledge } from "./search.js";

const QUIET_MS = 30_000;
const CAPTURE = "docs/capture.csv";
const OTHER = "docs/other.csv";
type Moment = "hashed" | "extracted" | "embedded";
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.reverse().splice(0)) await close();
});

/** A workbench with one steady document and a capture file that grows while `grows` is set. */
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "vera-changing-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const db = new Database(":memory:");
  cleanup.push(async () => db.close());
  db.pragma("foreign_keys=ON");
  db.exec(schemaSql);
  await mkdir(join(root, "docs"));
  await mkdir(join(root, ".vera"));
  await writeFile(join(root, CAPTURE), "time,voltage\n1,3.30\n");
  await writeFile(join(root, "docs/board.md"), "# Board\nThe coolant gauge trips the relay.\n");
  const config = workbenchSchema.parse({
    format: 1,
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    name: "Board",
    docs: { include: ["docs/**"], exclude: [] },
  });
  const rank = vi.fn<EmbeddingPort["rank"]>(async () => []);
  const port = (modelId: string): EmbeddingPort => ({
    modelId,
    embed: async (_root, texts) => texts.map(() => new Float32Array(384).fill(1 / Math.sqrt(384))),
    rank,
    release: async () => {},
  });
  const read: string[] = [];
  const failed = vi.fn();
  const f = {
    db,
    config,
    rank,
    failed,
    /** The moment of an attempt at which a .csv file grows. */
    grows: undefined as Moment | undefined,
    beforeProcessing: async (_path: string) => {},
    grow: (path = CAPTURE) => appendFile(join(root, path), "2,3.31\n"),
    attempts: (path = CAPTURE) => read.filter((item) => item === path).length,
    remove: (path: string) => rm(join(root, path)),
    /** Reports a file event as Chokidar does, by default in the spelling of the disk. */
    emit: (event: "add" | "change" | "unlink", path = CAPTURE) =>
      (watched.latest as EventEmitter).emit("all", event, join(root, path)),
    status: (path: string) => new DocumentsRepository(db).get(path)?.status,
    search: (query: string, mode: "keyword" | "semantic") =>
      new DocumentKnowledge(root, db, () => port(config.embeddings.model)).search(
        { query, mode },
        new AbortController().signal,
      ),
    ingest: undefined as unknown as Ingester,
    reconcile: async () => {
      f.ingest.request();
      await f.ingest.waitIdle();
    },
    /** Lets the file change in two attempts in a row, after which it waits. */
    untilWaiting: async (grows: Moment = "embedded") => {
      f.grows = grows;
      await f.grow();
      await f.reconcile();
      await f.reconcile();
    },
    add: (path: string) => writeFile(join(root, path), "# Added\nThe spare relay.\n"),
  };
  const process = async (input: DocumentInput) => {
    await f.beforeProcessing(input.path);
    if (input.path.endsWith(".csv") && f.grows === "extracted") await f.grow(input.path);
    const result = await createDocumentProcessor(
      async () => {
        throw Error("unused PDF");
      },
      port(input.embeddings?.model ?? ""),
    )(input);
    if (input.path.endsWith(".csv") && f.grows === "embedded") await f.grow(input.path);
    return result;
  };
  const inspect: typeof inspectSource = async (input) => {
    read.push(input.path);
    const result = await inspectSource(input);
    if (input.path.endsWith(".csv") && f.grows === "hashed") await f.grow(input.path);
    return result;
  };
  f.ingest = new Ingester({
    root,
    db,
    config: () => config,
    assertWritable: () => {},
    now: () => new Date(),
    failed,
    emit: () => {},
    process: Object.assign(process, { inspect, modelId: (model: string) => model }) as DocumentProcessor,
  });
  cleanup.push(() => f.ingest.close());
  await f.ingest.waitIdle();
  expect(f.status(CAPTURE)).toBe("indexed");
  read.length = 0;
  return f;
}
/** The 30 s waits that are neither cancelled nor over; `end` lets the newest one pass. */
function quietWaits() {
  const set = vi.spyOn(globalThis, "setTimeout");
  const clear = vi.spyOn(globalThis, "clearTimeout");
  const over = new Set<unknown>();
  const running = () =>
    set.mock.calls
      .map(([wake, delay], at) => ({ wake: wake as () => void, delay, timer: set.mock.results[at]?.value }))
      .filter(
        ({ delay, timer }) =>
          delay === QUIET_MS && !over.has(timer) && !clear.mock.calls.some(([id]) => id === timer),
      );
  return {
    running: () => running().map(({ timer }) => timer),
    end: () => {
      const wait = running().at(-1);
      if (!wait) throw Error("No wait is running");
      over.add(wait.timer);
      wait.wake();
    },
  };
}

it.each(["hashed", "extracted", "embedded"] satisfies Moment[])(
  "lets a file that changed in two attempts in a row while it was %s wait until 30 s without a change",
  async (moment) => {
    const f = await fixture();
    const waits = quietWaits();
    await f.untilWaiting(moment);
    expect(f.attempts()).toBe(2);
    expect(f.status(CAPTURE)).toBe("pending");
    await f.reconcile();
    await f.reconcile();
    expect(f.attempts()).toBe(2);
    expect(f.failed).not.toHaveBeenCalled();
    expect(waits.running()).toHaveLength(1);

    f.grows = undefined;
    waits.end();
    await f.ingest.waitIdle();
    expect(f.attempts()).toBe(3);
    expect(f.status(CAPTURE)).toBe("indexed");
    expect((await f.search("voltage", "keyword")).results.map((hit) => hit.path)).toEqual([CAPTURE]);
    expect(waits.running()).toEqual([]);
  },
);

it("retries by itself at once after a single change, and starts counting again after a success", async () => {
  const f = await fixture();
  const waits = quietWaits();
  for (let round = 1; round <= 2; round++) {
    f.grows = "embedded";
    await f.grow();
    await f.reconcile();
    f.grows = undefined;
    await f.ingest.waitIdle();
    expect(f.attempts()).toBe(round * 2);
    expect(f.status(CAPTURE)).toBe("indexed");
  }
  expect(waits.running()).toEqual([]);
});

it("finishes the pass without the waiting file, whose next change only restarts its wait", async () => {
  const f = await fixture();
  const waits = quietWaits();
  await f.untilWaiting();
  expect(f.ingest.phase()).toBe("settled-with-exceptions");
  expect(f.db.prepare("SELECT count(*) FROM chunks").pluck().get()).toBe(1);

  // On Windows Chokidar reports the letter case of the include pattern, not the disk's.
  for (const path of process.platform === "win32" ? [CAPTURE, "DOCS/capture.csv"] : [CAPTURE]) {
    const [before] = waits.running();
    f.emit("change", path);
    expect(waits.running()).toHaveLength(1);
    expect(waits.running()[0]).not.toBe(before);
    expect(f.ingest.phase()).toBe("settled-with-exceptions");
  }

  await f.add("docs/spare.md");
  f.emit("add", "docs/spare.md");
  await f.ingest.waitIdle();
  expect(f.status("docs/spare.md")).toBe("indexed");
  expect(f.attempts()).toBe(2);
});

it("restarts the wait of a recreated file, and of one that changes before the pass reaches it", async () => {
  const f = await fixture();
  const waits = quietWaits();
  await f.untilWaiting();
  const [before] = waits.running();
  f.emit("unlink");
  f.emit("add");
  expect(waits.running()).toHaveLength(1);
  expect(waits.running()[0]).not.toBe(before);

  waits.end();
  f.emit("change");
  await f.ingest.waitIdle();
  expect(f.attempts()).toBe(2);
  expect(f.status(CAPTURE)).toBe("pending");
  expect(waits.running()).toHaveLength(1);
});

it("keeps the index of an attempt that succeeds although a late change event arrived meanwhile", async () => {
  const f = await fixture();
  const waits = quietWaits();
  await f.untilWaiting();
  f.grows = undefined;
  f.beforeProcessing = async (path) => {
    if (path === CAPTURE) f.emit("change");
  };
  waits.end();
  await f.ingest.waitIdle();
  expect(f.status(CAPTURE)).toBe("indexed");
  expect(waits.running()).toEqual([]);
  // The event may also stand for a newer change, so one more pass compares the file with its row.
  expect(f.ingest.phase()).toBe("scanning");
  await f.ingest.waitIdle();
  expect(f.ingest.phase()).toBe("settled");
});

it("gives each waiting file its own wait", async () => {
  const f = await fixture();
  const waits = quietWaits();
  await f.grow(OTHER);
  await f.untilWaiting();
  expect(waits.running()).toHaveLength(2);
  f.emit("change", CAPTURE);
  expect(waits.running()).toHaveLength(2);
  f.emit("change", OTHER);
  f.grows = undefined;
  waits.end();
  await f.ingest.waitIdle();
  expect(f.status(OTHER)).toBe("indexed");
  expect(f.status(CAPTURE)).toBe("pending");
  expect(waits.running()).toHaveLength(1);
});

it("ends the wait on Reindex, but not when only failed documents are retried", async () => {
  const f = await fixture();
  const waits = quietWaits();
  await f.untilWaiting();
  f.grows = undefined;
  await f.ingest.reindex(true);
  expect(f.attempts()).toBe(2);
  await f.ingest.reindex();
  expect(f.attempts()).toBe(3);
  expect(f.status(CAPTURE)).toBe("indexed");
  expect(waits.running()).toEqual([]);
});

it("forgets a waiting file that is deleted, and every wait on close", async () => {
  const f = await fixture();
  const waits = quietWaits();
  await f.grow(OTHER);
  await f.untilWaiting();
  await f.remove(CAPTURE);
  await f.reconcile();
  expect(f.status(CAPTURE)).toBeUndefined();
  expect(waits.running()).toHaveLength(1);
  await f.ingest.close();
  expect(waits.running()).toEqual([]);
});

it("reports no failure when the workbench closes while a failed file is checked for a change", async () => {
  const f = await fixture();
  f.beforeProcessing = async (path) => {
    if (path !== CAPTURE) return;
    const internals = f.ingest as unknown as { ordinary: (...args: unknown[]) => Promise<unknown> };
    const ordinary = internals.ordinary.bind(f.ingest);
    vi.spyOn(internals, "ordinary").mockImplementationOnce((...args) => {
      void f.ingest.close();
      return ordinary(...args);
    });
    throw Error("Extraction failed.");
  };
  await f.grow();
  await f.reconcile();
  expect(f.failed).not.toHaveBeenCalled();
});

it("completes a model rebuild for the other documents while a file waits", async () => {
  const f = await fixture();
  const next = embeddingModelIds.find((id) => id !== f.config.embeddings.model);
  if (!next) throw Error("One embedding model only");
  f.grows = "embedded";
  await f.grow();
  f.config.embeddings = { ...f.config.embeddings, model: next };
  f.ingest.embeddingModelChanged();
  await f.ingest.waitIdle();
  expect(rebuildingEmbeddings(f.db)).toBe(true);
  await f.reconcile();
  expect(f.attempts()).toBe(2);
  expect(rebuildingEmbeddings(f.db)).toBe(false);
  await f.search("coolant", "semantic");
  expect(f.rank).toHaveBeenCalled();
});
