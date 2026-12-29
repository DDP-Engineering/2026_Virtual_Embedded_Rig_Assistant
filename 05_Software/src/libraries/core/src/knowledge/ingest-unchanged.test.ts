import { lstat, mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workbenchSchema } from "@vera/shared";
import Database from "better-sqlite3";
import { afterEach, expect, it, vi } from "vitest";
import { DocumentsRepository } from "../storage/repos/documents.js";
import { schemaSql } from "../storage/schema.js";
import { type DocumentProcessor, type DocumentResult, Ingester } from "./ingest.js";
import { inspectSource } from "./inspect.js";
import { DocumentKnowledge } from "./search.js";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.reverse().splice(0)) await close();
});
async function fixture(process: DocumentProcessor) {
  const root = await mkdtemp(join(tmpdir(), "vera-unchanged-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const db = new Database(":memory:");
  cleanup.push(async () => db.close());
  db.pragma("foreign_keys=ON");
  db.exec(schemaSql);
  await mkdir(join(root, "docs"));
  await mkdir(join(root, ".vera"));
  const config = workbenchSchema.parse({
    format: 1,
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    name: "Board",
    docs: { include: ["docs/**"], exclude: [] },
  });
  const published: (string | undefined)[] = [];
  /** How far the ingester's clock runs behind the real one. */
  const clock = { behindMs: 0 };
  const open = () => {
    const ingest = new Ingester({
      root,
      db,
      config: () => config,
      assertWritable: () => {},
      now: () => new Date(Date.now() - clock.behindMs),
      emit: (event) => {
        if (event.type === "index.document") published.push(event.document?.mtime);
      },
      process,
    });
    cleanup.push(() => ingest.close());
    return ingest;
  };
  const f = {
    config,
    path: join(root, "docs/a.md"),
    clock,
    published,
    chunks: () => (db.prepare("SELECT count(*) AS n FROM chunks").get() as { n: number }).n,
    found: async (query: string) =>
      (
        await new DocumentKnowledge(root, db).search({ query, mode: "keyword" }, new AbortController().signal)
      ).results.map((hit) => hit.path),
    ingest: open(),
    rows: new DocumentsRepository(db),
    reconcile: async () => {
      f.ingest.request();
      await f.ingest.waitIdle();
    },
    reopen: async () => {
      await f.ingest.close();
      f.ingest = open();
    },
  };
  return f;
}
async function writeDated(path: string, text: string, secondsAgo: number) {
  await writeFile(path, text);
  const at = new Date(Date.now() - secondsAgo * 1000);
  await utimes(path, at, at);
}
function processor(result: () => Promise<DocumentResult>) {
  const inspect = vi.fn(inspectSource);
  const process = vi.fn(result);
  return { inspect, process, port: Object.assign(process, { inspect }) as unknown as DocumentProcessor };
}
const indexed = async (): Promise<DocumentResult> => ({ status: "indexed", chunks: [] });

it("does not read an indexed file again until its size or time changes or the user reindexes", async () => {
  const { inspect, process, port } = processor(indexed);
  const f = await fixture(port);
  await writeDated(f.path, "# A", 60);
  await f.reconcile();
  expect(f.rows.get("docs/a.md")?.status).toBe("indexed");
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(1);
  await writeDated(f.path, "# B", 30);
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(2);
  expect(process).toHaveBeenCalledTimes(2);
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(2);
  await f.ingest.reindex();
  expect(inspect).toHaveBeenCalledTimes(3);
  expect(process).toHaveBeenCalledTimes(3);
});

it.each([{ chunkSize: 600 }, { overlap: 50 }])(
  "rebuilds unchanged documents once after %o changed, also while VERA was closed",
  async (change) => {
    const { process, port } = processor(indexed);
    const f = await fixture(port);
    await writeDated(f.path, "# A", 60);
    await f.reconcile();
    await f.ingest.close();
    f.config.embeddings = { ...f.config.embeddings, ...change };
    await f.reopen();
    await f.reconcile();
    expect(process).toHaveBeenCalledTimes(2);
    await f.reconcile();
    expect(process).toHaveBeenCalledTimes(2);
  },
);

it("stores the new time of a file whose content did not change, without processing it again", async () => {
  const { inspect, process, port } = processor(indexed);
  const f = await fixture(port);
  await writeDated(f.path, "# A", 60);
  // Indexed 45 s ago and touched 30 s ago: only a new indexing time lets the next pass skip the file.
  f.clock.behindMs = 45_000;
  await f.reconcile();
  f.clock.behindMs = 0;
  const sha256 = f.rows.get("docs/a.md")?.sha256;
  const touched = await touch(f.path, 30);
  await f.reconcile();
  expect(process).toHaveBeenCalledTimes(1);
  expect(f.rows.get("docs/a.md")).toMatchObject({ status: "indexed", sha256, mtime: touched });
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(2);
});

const marked = async (): Promise<DocumentResult> => ({
  status: "indexed",
  chunks: [{ text: "Touchproof1234 marker", locator: { type: "lines", start: 1, end: 1 } }],
});
/** Changes only the time of a file and returns the time the disk then holds. */
async function touch(path: string, secondsAgo: number) {
  const at = new Date(Date.now() - secondsAgo * 1000);
  await utimes(path, at, at);
  return (await lstat(path)).mtime.toISOString();
}

it("keeps the chunks and the search hit of a touched file and publishes its row once", async () => {
  const { process, port } = processor(marked);
  const f = await fixture(port);
  await writeDated(f.path, "# A", 60);
  await f.reconcile();
  expect(await f.found("Touchproof1234")).toEqual(["docs/a.md"]);
  f.published.length = 0;
  const touched = await touch(f.path, 30);
  await f.reconcile();
  expect(process).toHaveBeenCalledTimes(1);
  expect(f.chunks()).toBe(1);
  expect(f.published).toEqual([touched]);
  expect(await f.found("Touchproof1234")).toEqual(["docs/a.md"]);
});

it("stores the new time of a touched file that is processed again only for its missing embeddings", async () => {
  const { process, port } = processor(async () => ({
    ...(await marked()),
    semantic: { unavailable: "no model" },
  }));
  const f = await fixture(Object.assign(port, { modelId: () => "fixture" }));
  await writeDated(f.path, "# A", 60);
  await f.reconcile();
  await f.reopen();
  const touched = await touch(f.path, 30);
  await f.reconcile();
  expect(process).toHaveBeenCalledTimes(2);
  expect(f.rows.get("docs/a.md")).toMatchObject({ status: "indexed", mtime: touched });
  expect(f.chunks()).toBe(1);
  expect(await f.found("Touchproof1234")).toEqual(["docs/a.md"]);
});

it("reads a file again when it was indexed right after its last write", async () => {
  const { inspect, process, port } = processor(indexed);
  const f = await fixture(port);
  await writeFile(f.path, "# A");
  await f.reconcile();
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(2);
  expect(process).toHaveBeenCalledTimes(1);
});

it("tries a failed document once per open, then only after a content change or Reindex", async () => {
  const { process, port } = processor(async () => {
    throw Error("corrupt");
  });
  const f = await fixture(port);
  await writeFile(f.path, "# A");
  await f.reconcile();
  expect(f.rows.get("docs/a.md")).toMatchObject({ status: "failed", error: "PROCESSING" });
  await f.reconcile();
  expect(process).toHaveBeenCalledTimes(1);
  expect(f.rows.get("docs/a.md")?.status).toBe("failed");
  await f.reopen();
  await f.reconcile();
  await f.reconcile();
  expect(process).toHaveBeenCalledTimes(2);
  expect(f.rows.get("docs/a.md")?.status).toBe("failed");
  await f.ingest.reindex();
  expect(process).toHaveBeenCalledTimes(3);
  await writeFile(f.path, "# A, repaired");
  await f.reconcile();
  expect(process).toHaveBeenCalledTimes(4);
});

it("tries a document again after a read failure", async () => {
  const { inspect, port } = processor(indexed);
  inspect.mockRejectedValueOnce(Object.assign(Error("locked"), { code: "EBUSY" }));
  const f = await fixture(port);
  await writeFile(f.path, "# A");
  await f.reconcile();
  expect(f.rows.get("docs/a.md")).toMatchObject({ status: "failed", error: "IO" });
  await f.reconcile();
  expect(f.rows.get("docs/a.md")?.status).toBe("indexed");
});

it.each([
  ["needs OCR", async (): Promise<DocumentResult> => ({ status: "needs_ocr" })],
  [
    "failed",
    async (): Promise<DocumentResult> => {
      throw Error("corrupt");
    },
  ],
])("does not read a document that %s again in the same open until it changes", async (_name, result) => {
  const { inspect, process, port } = processor(result);
  const f = await fixture(port);
  await writeDated(f.path, "# A", 60);
  await f.reconcile();
  await f.reconcile();
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(1);
  expect(process).toHaveBeenCalledTimes(1);
  await f.reopen();
  await f.reconcile();
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(2);
  await writeDated(f.path, "# B", 30);
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(3);
});

it("does not read a binary file again in the same open until it changes", async () => {
  const { inspect, process, port } = processor(indexed);
  const f = await fixture(port);
  const binary = join(f.path, "..", "b.txt");
  await writeFile(binary, Buffer.from([0, 1, 2, 0, 3, 4, 0, 5]));
  const at = new Date(Date.now() - 60_000);
  await utimes(binary, at, at);
  await f.reconcile();
  expect(f.rows.get("docs/b.txt")).toMatchObject({ status: "unsupported", error: "BINARY" });
  await f.reconcile();
  await f.reconcile();
  expect(inspect).toHaveBeenCalledTimes(1);
  expect(process).not.toHaveBeenCalled();
});
