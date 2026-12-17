import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { lstat, open } from "node:fs/promises";
import { extname, join } from "node:path";
import { binaryDocumentKinds, isDocumentKindIn } from "@vera/shared";
import { z } from "zod";
import { PathGuard } from "../workbench/path-guard.js";
import { chunkDocument, needsOcr } from "./chunk.js";
import { type EmbeddingPort, embeddingModelUnavailable } from "./embedding.js";
import {
  type Extraction,
  extractHtml,
  extractionSchema,
  extractMarkdown,
  extractText,
} from "./extraction.js";
import type { DocumentInput, DocumentProcessor, DocumentResult } from "./ingest.js";
import { sourceLimit } from "./kinds.js";
import { OfficeLimitError, officeFormat } from "./office-format.js";
import { decodeDocumentText, isBinaryDocumentText } from "./text-source.js";
import type { PassageBudget } from "./token-budget.js";
import type { OfficeExtractor, PdfExtractor } from "./worker-host.js";

const cacheSchema = z
  .object({ version: z.literal(1), sha256: z.string().regex(/^[a-f0-9]{64}$/), extraction: extractionSchema })
  .strict();
const CACHE_LIMIT = 128 * 1024 * 1024;
/** Chunks per embedder call: its deadline then covers one batch, not a whole manual. */
const EMBED_BATCH = 64;
const absent = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";
function allowed(input: DocumentInput) {
  input.signal.throwIfAborted();
  input.assertWritable();
}
function cachePath(input: DocumentInput, create: boolean, checkOwnership = true): string {
  if (checkOwnership) allowed(input);
  let directory = input.root;
  for (const segment of [".vera", "cache", "extract"]) {
    directory = join(directory, segment);
    try {
      const stat = lstatSync(directory);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error("Cache directory is redirected.");
    } catch (error) {
      if (!absent(error) || !create) throw error;
      allowed(input);
      mkdirSync(directory);
    }
  }
  return join(directory, `${input.sha256}.json`);
}
function checkCacheFile(path: string) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > CACHE_LIMIT)
    throw Error("Cache file is unsafe.");
  return stat;
}
async function readCache(input: DocumentInput): Promise<Extraction | undefined> {
  let path: string;
  try {
    path = cachePath(input, false);
  } catch (error) {
    if (absent(error)) return;
    throw error;
  }
  let before: ReturnType<typeof checkCacheFile>;
  try {
    before = checkCacheFile(path);
  } catch (error) {
    if (absent(error)) return;
    throw error;
  }
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await handle.stat();
    if (opened.ino !== before.ino || opened.dev !== before.dev || opened.size > CACHE_LIMIT)
      throw Error("Cache changed.");
    allowed(input);
    const bytes = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < bytes.length) {
      allowed(input);
      const read = await handle.read(bytes, offset, Math.min(64 * 1024, bytes.length - offset), offset);
      if (!read.bytesRead) break;
      offset += read.bytesRead;
    }
    allowed(input);
    cachePath(input, false);
    const current = checkCacheFile(path),
      after = await handle.stat();
    if (
      current.ino !== opened.ino ||
      current.dev !== opened.dev ||
      after.size !== opened.size ||
      after.mtimeMs !== opened.mtimeMs ||
      after.ctimeMs !== opened.ctimeMs ||
      offset !== opened.size
    )
      throw Error("Cache changed.");
    try {
      const parsed = cacheSchema.safeParse(JSON.parse(bytes.toString("utf8")));
      if (parsed.success && parsed.data.sha256 === input.sha256 && parsed.data.extraction.kind === input.kind)
        return parsed.data.extraction;
    } catch {
      /* A malformed local cache is regenerated from verified source bytes. */
    }
  } finally {
    await handle.close();
  }
  return;
}
function saveCache(input: DocumentInput, extraction: Extraction) {
  const path = cachePath(input, true);
  try {
    checkCacheFile(path);
  } catch (error) {
    if (!absent(error)) throw error;
  }
  const text = JSON.stringify({ version: 1, sha256: input.sha256, extraction });
  if (Buffer.byteLength(text) > CACHE_LIMIT) throw Error("Extraction cache exceeds budget.");
  const temporary = `${path}.${randomUUID()}.tmp`;
  let owned = false;
  try {
    allowed(input);
    cachePath(input, false);
    const fd = openSync(temporary, "wx", 0o600);
    owned = true;
    try {
      writeFileSync(fd, text, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    allowed(input);
    cachePath(input, false);
    try {
      checkCacheFile(path);
    } catch (error) {
      if (!absent(error)) throw error;
    }
    renameSync(temporary, path);
    owned = false;
  } finally {
    if (owned) {
      cachePath(input, false, false);
      unlinkSync(temporary);
    }
  }
}
/** The source's stat, refusing a link or a non-file anywhere on its path below the root. */
async function ordinarySource(root: string, path: string) {
  const parts = path.split("/");
  for (let n = 1; n <= parts.length; n++) {
    const stat = await lstat(join(root, ...parts.slice(0, n)));
    if (stat.isSymbolicLink() || (n < parts.length ? !stat.isDirectory() : !stat.isFile()))
      throw Error("Source is redirected.");
  }
  return lstat(join(root, ...parts));
}
/**
 * The identity a hash verification depends on: any write or replacement changes the change time,
 * which user code cannot set back, so an unchanged identity means unchanged verified bytes.
 */
export async function documentSourceIdentity(root: string, path: string): Promise<string> {
  const stat = await ordinarySource(root, path);
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
}
/** Verify the whole source, retaining its bytes only for callers that need them. */
export function verifyDocumentSource(input: DocumentInput): Promise<Uint8Array>;
export function verifyDocumentSource(input: DocumentInput, mode: "hash-only"): Promise<undefined>;
export async function verifyDocumentSource(
  input: DocumentInput,
  mode?: "hash-only",
): Promise<Uint8Array | undefined> {
  allowed(input);
  const guard = await PathGuard.create(input.root);
  const target = await guard.resolve(input.path);
  const ordinary = () => ordinarySource(input.root, input.path);
  const before = await ordinary();
  // Up to the largest allowed size: a document a raised setting selected stays readable (REQ-FUNC-486d6a86).
  if (before.size > sourceLimit(input.kind)) throw Error("Source exceeds budget.");
  const handle = await open(target.absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await handle.stat();
    if (
      !opened.isFile() ||
      opened.ino !== before.ino ||
      opened.dev !== before.dev ||
      opened.size !== before.size
    )
      throw Error("Source changed.");
    const bytes = mode === "hash-only" ? undefined : new Uint8Array(before.size);
    const buffer = bytes ?? new Uint8Array(Math.min(before.size, 1024 * 1024));
    const hash = createHash("sha256");
    let offset = 0;
    while (offset < before.size) {
      allowed(input);
      const start = bytes ? offset : 0;
      const size = Math.min(buffer.length - start, before.size - offset);
      const read = await handle.read(buffer, start, size, offset);
      if (!read.bytesRead) break;
      hash.update(buffer.subarray(start, start + read.bytesRead));
      offset += read.bytesRead;
    }
    const after = await handle.stat(),
      current = await ordinary();
    allowed(input);
    if (
      offset !== before.size ||
      current.ino !== opened.ino ||
      current.dev !== opened.dev ||
      current.size !== before.size ||
      current.mtimeMs !== before.mtimeMs ||
      current.ctimeMs !== before.ctimeMs ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      hash.digest("hex") !== input.sha256
    )
      throw Error("Source changed.");
    return bytes;
  } finally {
    await handle.close();
  }
}
/**
 * Hosts pass worker-backed extractors; without an office extractor (tests, tools) office files are
 * parsed in-process with the same limits.
 */
export function createDocumentProcessor(
  pdf: PdfExtractor,
  embeddings?: EmbeddingPort,
  office: OfficeExtractor = async (format, bytes) =>
    (await import("./office.js")).extractOffice(format, bytes),
  fitsPassage?: PassageBudget,
): DocumentProcessor {
  const processor: DocumentProcessor = async (input) => {
    if (!/^[a-f0-9]{64}$/.test(input.sha256)) throw Error("Invalid extraction key.");
    allowed(input);
    let extraction = input.extraction;
    if (extraction && extraction.kind !== input.kind)
      throw Error("The stored extraction has a different document kind.");
    if (!extraction) {
      const bytes = await verifyDocumentSource(input);
      extraction = await readCache(input);
      if (!extraction) extraction = await extract(input, bytes);
      if (!extraction) return { status: "failed", reason: "SIZE_LIMIT" };
    }
    allowed(input);
    const ocr = needsOcr(extraction);
    const pages =
      extraction.kind === "pdf"
        ? { pages: extraction.pages.length }
        : extraction.kind === "presentation"
          ? { pages: extraction.slides.length }
          : {};
    const chunks = ocr
      ? []
      : chunkDocument(
          extraction,
          extname(input.path).toLowerCase() === ".csv",
          input.embeddings,
          fitsPassage,
        );
    let vectors: Float32Array[] | undefined;
    let semantic: DocumentResult["semantic"];
    if (embeddings && chunks.length) {
      vectors = [];
      try {
        for (let start = 0; start < chunks.length; start += EMBED_BATCH) {
          allowed(input);
          const batch = chunks.slice(start, start + EMBED_BATCH).map((c) => c.text);
          vectors.push(...(await embeddings.embed(input.root, batch, input.signal)));
        }
      } catch (error) {
        // The document still gets its keyword index whatever the embedding failure, and search falls
        // back to keyword results for it; the vectors follow on a later pass. A missing or altered model
        // is an installation problem the user is told about; any other failure (a crashed worker, a
        // passage over the token budget) only costs this document its vectors.
        input.signal?.throwIfAborted();
        if ((error as { name?: unknown } | null)?.name === "AbortError") throw error;
        vectors = undefined;
        semantic = {
          unavailable: error instanceof Error ? error.message : "Embedding failed.",
          ...(!embeddingModelUnavailable(error) && { failed: true as const }),
        };
      }
    }
    allowed(input);
    return ocr
      ? { status: "needs_ocr", reason: "NEEDS_OCR", ...pages, chunks: [] }
      : {
          status: "indexed",
          ...pages,
          chunks,
          derived: { extraction, ...(vectors && embeddings ? { vectors, modelId: embeddings.modelId } : {}) },
          ...(semantic && { semantic }),
        };
  };
  async function extract(input: DocumentInput, bytes: Uint8Array): Promise<Extraction | undefined> {
    let extraction: Extraction;
    if (input.kind === "pdf") extraction = await pdf(bytes, input.signal);
    else if (isDocumentKindIn(input.kind, binaryDocumentKinds)) {
      const format = officeFormat(input.path);
      if (!format) throw Error("Unsupported office format.");
      try {
        extraction = await office(format, bytes, input.signal);
      } catch (error) {
        // An archive beyond the limits is a size failure, not a parser failure.
        if (error instanceof OfficeLimitError) return undefined;
        throw error;
      }
    } else {
      if (isBinaryDocumentText(bytes)) throw Error("Binary text source.");
      const text = decodeDocumentText(bytes);
      extraction =
        input.kind === "markdown"
          ? extractMarkdown(text)
          : input.kind === "html"
            ? extractHtml(text)
            : extractText(text);
    }
    allowed(input);
    if (!extraction) throw Error("Extraction failed.");
    saveCache(input, extraction);
    return extraction;
  }
  if (embeddings) {
    processor.modelId = () => embeddings.modelId;
    processor.release = (root) => embeddings.release(root);
  }
  return processor;
}
