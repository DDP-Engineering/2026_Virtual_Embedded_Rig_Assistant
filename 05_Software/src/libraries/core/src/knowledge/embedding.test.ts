import { getEventListeners } from "node:events";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import Database from "better-sqlite3";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { DocumentsRepository } from "../storage/repos/documents.js";
import { schemaSql } from "../storage/schema.js";
import {
  disableOnnxRuntimeTelemetry,
  EmbeddingHost,
  embeddingModelManifestPath,
  embeddingModelUnavailableCode,
} from "./embedding.js";
import { DocumentKnowledge } from "./search.js";

const software = fileURLToPath(new URL("../../../../../", import.meta.url));
const manifest = JSON.parse(await readFile(embeddingModelManifestPath(join(software, "src/models")), "utf8"));
// REQ-SEC-b4170ade
it("disables native telemetry in the parent before a worker initializes", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-privacy-"));
  const entry = join(temporary, "worker.mjs");
  const prior = {
    ORT_DISABLE_TELEMETRY: process.env.ORT_DISABLE_TELEMETRY,
    ORT_RUNNING_UNIT_TESTS: process.env.ORT_RUNNING_UNIT_TESTS,
  };
  process.env.ORT_DISABLE_TELEMETRY = "0";
  process.env.ORT_RUNNING_UNIT_TESTS = "0";
  const host = new EmbeddingHost(pathToFileURL(entry), "unused", manifest);
  try {
    expect(process.env.ORT_DISABLE_TELEMETRY).toBe("1");
    expect(process.env.ORT_RUNNING_UNIT_TESTS).toBe(process.platform === "win32" ? "1" : "0");
    await writeFile(
      entry,
      `import {parentPort} from 'node:worker_threads';
      const disabledAtStartup = process.env.ORT_DISABLE_TELEMETRY === '1' &&
        (process.platform !== 'win32' || process.env.ORT_RUNNING_UNIT_TESTS === '1');
      parentPort.on('message', () => parentPort.postMessage({ok:disabledAtStartup,
        result:[Array.from({length:384},(_,i)=>Number(i===0))]}));`,
    );
    expect(await host.embed(temporary, ["local"], new AbortController().signal)).toHaveLength(1);
  } finally {
    await host.dispose();
    for (const [name, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(temporary, { recursive: true, force: true });
  }
});
it("adds ONNX Runtime's Windows switch on Windows only, over inherited values", () => {
  const windows: NodeJS.ProcessEnv = { ORT_DISABLE_TELEMETRY: "0", ORT_RUNNING_UNIT_TESTS: "", PATH: "bin" };
  disableOnnxRuntimeTelemetry(windows, "win32");
  expect(windows).toEqual({ ORT_DISABLE_TELEMETRY: "1", ORT_RUNNING_UNIT_TESTS: "1", PATH: "bin" });
  for (const platform of ["linux", "darwin"] as const) {
    const env: NodeJS.ProcessEnv = { ORT_DISABLE_TELEMETRY: "" };
    disableOnnxRuntimeTelemetry(env, platform);
    expect(env).toEqual({ ORT_DISABLE_TELEMETRY: "1" });
  }
});
it("runs local CPU batches32, enforces full query budget and caches deterministic normalized cosine", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-"));
  const entry = join(temporary, "worker.mjs");
  const host = new EmbeddingHost(pathToFileURL(entry), join(software, "src/models"), manifest);
  try {
    await symlink(
      join(software, "node_modules"),
      join(temporary, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await build({
      entryPoints: [join(software, "src/libraries/core/src/knowledge/embedding-worker.ts")],
      outfile: entry,
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      target: "node24",
    });
    const signal = new AbortController().signal;
    const vectors = await host.embed(
      temporary,
      Array.from({ length: 33 }, (_, n) =>
        n % 2 ? "I2C1_CR1 control register enables I2C." : "The supply voltage is 3.3 V.",
      ),
      signal,
    );
    expect(vectors).toHaveLength(33);
    expect(vectors.every((v) => v.length === 384 && Math.abs(Math.hypot(...v) - 1) < 0.0001)).toBe(true);
    const rows = vectors.map((vector, n) => ({ id: n + 1, vector }));
    const first = await host.rank(temporary, "1", rows, "I2C control register", signal);
    expect(first[0]?.id).toBe(2);
    expect(host.cached(temporary, "1")).toBe(true);
    expect(await host.rank(temporary, "1", undefined, "I2C control register", signal)).toEqual(first);
    const db = new Database(":memory:");
    try {
      db.pragma("foreign_keys=ON");
      db.exec(schemaSql);
      await mkdir(join(temporary, "docs"));
      const repository = new DocumentsRepository(db);
      for (const [n, text] of [
        "The supply voltage is 3.3 V.",
        "I2C1_CR1 enables the I2C register.",
      ].entries()) {
        const path = `docs/${n}.txt`;
        await writeFile(join(temporary, path), text);
        const vector = vectors[n];
        if (!vector) throw Error("Fixture vector missing");
        const doc = repository.save({
          path,
          kind: "text",
          sha256: "a".repeat(64),
          bytes: Buffer.byteLength(text),
          mtime: (await stat(join(temporary, path))).mtime.toISOString(),
          pages: null,
          status: "indexed",
          error: null,
          indexedAt: null,
        });
        repository.replaceChunks(doc.id, [{ text, locator: { type: "lines", start: 1, end: 1 } }], {
          modelId: host.modelId,
          vectors: [vector],
          extraction: { kind: "text", lines: [text] },
        });
      }
      const knowledge = new DocumentKnowledge(temporary, db, () => host);
      await knowledge.search({ query: "supply", mode: "semantic", pathGlob: "docs/0.txt" }, signal);
      const concurrent = await Promise.all([
        knowledge.search({ query: "register", mode: "semantic", pathGlob: "docs/1.txt" }, signal),
        knowledge.search({ query: "supply", mode: "semantic", pathGlob: "docs/0.txt" }, signal),
      ]);
      expect(concurrent.map((r) => r.results[0]?.path)).toEqual(["docs/1.txt", "docs/0.txt"]);
    } finally {
      db.close();
    }
    const only = await host.rank(temporary, "2", [{ id: 99, vector: vectors[0]! }], "supply", signal);
    expect(only.map((r) => r.id)).toEqual([99]);
    await expect(host.rank(temporary, "2", undefined, "token ".repeat(520), signal)).rejects.toThrow(
      /budget/,
    );
    expect(host.cached(temporary, "2")).toBe(false);
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
    await host.release(temporary);
  } finally {
    await host.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
}, 30000);
it("lets a busy worker finish its native call before terminating it after abort or release", async () => {
  // ONNX Runtime aborts the whole process (0xE06D7363) when its worker is terminated mid-call.
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-retire-")),
    entry = join(temporary, "worker.mjs"),
    marker = join(temporary, "replied.txt");
  const host = new EmbeddingHost(pathToFileURL(entry), "unused", manifest, 5000);
  try {
    await mkdir(join(temporary, "bench"));
    await writeFile(
      entry,
      `import {parentPort} from 'node:worker_threads'; import {appendFileSync} from 'node:fs';
parentPort.on('message',()=>setTimeout(()=>{appendFileSync(${JSON.stringify(marker)},'x');parentPort.postMessage({ok:true,result:[Array.from({length:384},(_,n)=>Number(n===0))]});},400));`,
    );
    const controller = new AbortController();
    const pending = host.embed(temporary, ["a"], controller.signal);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const aborted = performance.now();
    controller.abort();
    await expect(pending).rejects.toThrow(/abort/);
    // The caller is released at once; the worker keeps running until its reply.
    expect(performance.now() - aborted).toBeLessThan(250);
    await host.release(temporary);
    expect(await readFile(marker, "utf8")).toBe("x");
    // Release of a busy workbench also waits for the reply instead of terminating mid-call.
    const second = host.embed(temporary, ["a"], new AbortController().signal);
    await new Promise((resolve) => setTimeout(resolve, 150));
    await host.release(temporary);
    await second.catch(() => {});
    expect(await readFile(marker, "utf8")).toBe("xx");
  } finally {
    await host.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
}, 20000);
it("stops waiting for a busy worker after the release wait and still lets its call finish", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-release-")),
    entry = join(temporary, "worker.mjs"),
    marker = join(temporary, "replied.txt");
  const host = new EmbeddingHost(pathToFileURL(entry), "unused", manifest, 5000, 100);
  try {
    await writeFile(
      entry,
      `import {parentPort} from 'node:worker_threads'; import {appendFileSync} from 'node:fs';
parentPort.on('message',()=>setTimeout(()=>{appendFileSync(${JSON.stringify(marker)},'x');parentPort.postMessage({ok:true,result:[Array.from({length:384},(_,n)=>Number(n===0))]});},1200));`,
    );
    const pending = host.embed(temporary, ["a"], new AbortController().signal);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const released = performance.now();
    await host.release(temporary);
    // The switch or close goes on; the worker was not terminated inside its call.
    expect(performance.now() - released).toBeLessThan(600);
    await expect(readFile(marker, "utf8")).rejects.toThrow();
    expect(await pending).toHaveLength(1);
    expect(await readFile(marker, "utf8")).toBe("x");
  } finally {
    await host.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
}, 20000);
it("terminates deadline, abort, crash and premature exit jobs and replaces workers", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-failure-")),
    entry = join(temporary, "worker.mjs");
  // Allow Windows worker startup; the nonresponding worker still verifies the deadline.
  const host = new EmbeddingHost(pathToFileURL(entry), "unused", manifest, 1000);
  try {
    await mkdir(join(temporary, "bench"));
    await writeFile(
      entry,
      "import {parentPort} from 'node:worker_threads'; parentPort.on('message',()=>{});",
    );
    const signal = new AbortController().signal;
    const active = host.embed(temporary, ["a"], signal);
    const queued = host.rank(temporary, "queued", [], "regulator", signal);
    await Promise.all([
      expect(active).rejects.toMatchObject({
        code: "EMBEDDING_DEADLINE",
        message: expect.stringMatching(/deadline/i),
      }),
      expect(queued).rejects.toMatchObject({
        code: "EMBEDDING_DEADLINE",
        message: expect.stringMatching(/queue deadline/i),
      }),
    ]);
    const controller = new AbortController(),
      pending = host.embed(temporary, ["a"], controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow(/abort/);
    await host.release(temporary);
    await writeFile(entry, "throw Error('crash');");
    await expect(host.embed(temporary, ["a"], new AbortController().signal)).rejects.toThrow(/failed|exited/);
    await writeFile(entry, "process.exit(0);");
    await expect(host.embed(temporary, ["a"], new AbortController().signal)).rejects.toThrow(/exited/);
    await writeFile(
      entry,
      "import {parentPort} from 'node:worker_threads'; parentPort.on('message',()=>parentPort.postMessage({ok:true,result:[Array.from({length:384},(_,n)=>Number(n===0))]}));",
    );
    expect(await host.embed(temporary, ["a"], new AbortController().signal)).toHaveLength(1);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  } finally {
    await host.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
});

it("shares a model worker across workbenches, isolates rank caches and restarts after idle", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-idle-"));
  const entry = join(temporary, "worker.mjs");
  const marker = join(temporary, "starts.txt");
  const started = join(temporary, "ranking.txt");
  const host = new EmbeddingHost(pathToFileURL(entry), "unused", manifest, 5000, 5000, 800);
  try {
    await writeFile(
      entry,
      `import {parentPort} from 'node:worker_threads'; import {appendFileSync} from 'node:fs';
appendFileSync(${JSON.stringify(marker)},'x');
let id;
parentPort.on('message', ({rows, query}) => {
  if (rows) id = rows[0].id;
  const reply = () => parentPort.postMessage({ok:true,result:[{id,score:1}]});
  if (query === 'pause') {
    appendFileSync(${JSON.stringify(started)},'x');
    setTimeout(reply, 200);
  } else reply();
});`,
    );
    await expect(readFile(marker, "utf8")).rejects.toThrow();
    const signal = new AbortController().signal;
    const vector = new Float32Array(384);
    vector[0] = 1;
    const hits = await Promise.all([
      host.rank("first", "1", [{ id: 1, vector }], "term", signal),
      host.rank("second", "1", [{ id: 2, vector }], "term", signal),
    ]);
    expect(hits.map((rows) => rows[0]?.id)).toEqual([1, 2]);
    expect(await readFile(marker, "utf8")).toBe("x");
    expect(host.cached("first", "1")).toBe(false);
    await host.release("first");
    expect(host.cached("second", "1")).toBe(true);
    const pending = host.rank("first", "1", [{ id: 1, vector }], "pause", signal);
    await expect.poll(() => readFile(started, "utf8").catch(() => "")).toBe("x");
    await host.release("first");
    await pending;
    expect(await host.rank("second", "1", [{ id: 2, vector }], "term", signal)).toEqual([
      { id: 2, score: 1 },
    ]);
    await expect.poll(() => host.cached("second", "1")).toBe(false);
    await host.rank("second", "1", [{ id: 2, vector }], "term", signal);
    expect(await readFile(marker, "utf8")).toBe("xx");
  } finally {
    await host.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
});

// REQ-FUNC-bfbd70b6
it("retires an idle worker after the host's current Embedding worker idle time", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-idle-live-"));
  const entry = join(temporary, "worker.mjs");
  const marker = join(temporary, "starts.txt");
  let idle = 60_000;
  const host = new EmbeddingHost(pathToFileURL(entry), "unused", manifest, 5000, 5000, () => idle);
  try {
    await writeFile(
      entry,
      `import {parentPort} from 'node:worker_threads'; import {appendFileSync} from 'node:fs';
appendFileSync(${JSON.stringify(marker)},'x');
parentPort.on('message', ({rows}) => parentPort.postMessage({ok:true,result:[{id:rows?.[0]?.id ?? 1,score:1}]}));`,
    );
    const signal = new AbortController().signal;
    const vector = new Float32Array(384);
    vector[0] = 1;
    await host.rank("bench", "1", [{ id: 1, vector }], "term", signal);
    // The first idle period started with 60 s: the worker stays.
    await new Promise((resolve) => setTimeout(resolve, 150));
    await host.rank("bench", "1", [{ id: 1, vector }], "term", signal);
    expect(await readFile(marker, "utf8")).toBe("x");
    // A shorter value applies from the next idle period, and a later call starts a new worker.
    idle = 50;
    await host.rank("bench", "1", [{ id: 1, vector }], "term", signal);
    await expect.poll(() => host.cached("bench", "1")).toBe(false);
    await host.rank("bench", "1", [{ id: 1, vector }], "term", signal);
    expect(await readFile(marker, "utf8")).toBe("xx");
  } finally {
    await host.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
});

it("applies the E5 passage and query prefixes before tokenization and inference", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-prefixes-"));
  const entry = join(temporary, "worker.mjs");
  const transformers = join(temporary, "transformers.mjs");
  const id = "Xenova/multilingual-e5-small";
  const e5 = JSON.parse(await readFile(embeddingModelManifestPath(join(software, "src/models"), id), "utf8"));
  const host = new EmbeddingHost(pathToFileURL(entry), "unused", { ...e5, files: [] });
  try {
    await symlink(
      join(software, "node_modules"),
      join(temporary, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await writeFile(
      transformers,
      `
export const env = {};
export async function pipeline() {
  const expected = ['passage: Document text', 'query: Search text'];
  const extractor = async ([text]) => {
    if (text !== expected.shift()) throw Error('Wrong inference input');
    return {data: Array.from({length: 384}, (_, index) => Number(index === 0))};
  };
  extractor.tokenizer = (text) => {
    if (text !== expected[0]) throw Error('Wrong tokenizer input');
    return {input_ids: {dims: [1, 4]}};
  };
  return extractor;
}
`,
    );
    await build({
      entryPoints: [join(software, "src/libraries/core/src/knowledge/embedding-worker.ts")],
      outfile: entry,
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      alias: { "@huggingface/transformers": transformers },
      target: "node24",
    });
    const signal = new AbortController().signal;
    const [vector] = await host.embed(temporary, ["Document text"], signal);
    if (!vector) throw Error("Missing passage vector.");
    expect(await host.rank(temporary, "1", [{ id: 1, vector }], "Search text", signal)).toEqual([
      { id: 1, score: 1 },
    ]);
  } finally {
    await host.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
});

it("reports missing or altered model files as an unavailable model, with the reason, not a generic failure", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "vera-embedding-missing-"));
  const entry = join(temporary, "worker.mjs");
  const models = join(temporary, "models");
  await mkdir(models);
  const host = new EmbeddingHost(pathToFileURL(entry), models, manifest);
  try {
    await symlink(
      join(software, "node_modules"),
      join(temporary, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await build({
      entryPoints: [join(software, "src/libraries/core/src/knowledge/embedding-worker.ts")],
      outfile: entry,
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      target: "node24",
    });
    const signal = new AbortController().signal;
    // The real worker against an empty model folder: the first manifest file is missing.
    await expect(host.embed(temporary, ["text"], signal)).rejects.toMatchObject({
      code: embeddingModelUnavailableCode,
      message: expect.stringContaining("missing"),
    });
    await host.dispose();
    await writeFile(
      entry,
      `import {parentPort} from 'node:worker_threads';
      parentPort.on('message', () => parentPort.postMessage({ok:false, reason:'model-integrity'}));`,
    );
    const altered = new EmbeddingHost(pathToFileURL(entry), models, manifest);
    try {
      await expect(altered.embed(temporary, ["text"], signal)).rejects.toMatchObject({
        code: embeddingModelUnavailableCode,
        message: expect.stringContaining("do not match"),
      });
    } finally {
      await altered.dispose();
    }
  } finally {
    await host.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
}, 30000);
