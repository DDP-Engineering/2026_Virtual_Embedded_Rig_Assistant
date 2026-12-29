import { lstatSync, type Stats } from "node:fs";
import { lstat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import {
  type DocumentGuard,
  type DocumentKind,
  type DocumentReason,
  type DocumentRecord,
  type DocumentStatus,
  type DocumentVolume,
  type EmbeddingModelId,
  veraError,
  type WorkbenchConfig,
  type WorkbenchEvent,
} from "@vera/shared";
import type Database from "better-sqlite3";
import { type FSWatcher, watch } from "chokidar";
import picomatch from "picomatch";
import type { DocumentDerived } from "../storage/repos/documents.js";
import { DocumentsRepository } from "../storage/repos/documents.js";
import {
  beginEmbeddingRebuild,
  finishEmbeddingRebuild,
  rebuildingEmbeddings,
} from "../storage/repos/embedding-rebuild.js";
import { createIgnoreRules } from "../workbench/ignore.js";
import { PathGuard } from "../workbench/path-guard.js";
import { WriteQueue } from "../workbench/write-queue.js";
import { pruneExtractionCache } from "./cache-prune.js";
import type { Chunk } from "./chunk.js";
import type { Extraction } from "./extraction.js";
import { documentGuard } from "./guard.js";
import { IndexStatus, type IndexStatusFields } from "./index-status.js";
import { type InspectInput, inspectSource, type SourceInspection } from "./inspect.js";
import {
  documentKind,
  documentPatternOptions,
  documentSelection,
  missing,
  selectionDocs,
  sizeLimit,
} from "./kinds.js";
import {
  ordinaryFile,
  portablePath,
  readIgnorePolicy,
  type SelectInput,
  type Selection,
  selectDocuments,
  skipEntry,
} from "./selection.js";

export { documentKind, documentPatternOptions, documentSelection, PDF_LIMIT, TEXT_LIMIT } from "./kinds.js";

export interface DocumentInput {
  root: string;
  path: string;
  kind: Exclude<DocumentKind, "other">;
  sha256: string;
  embeddings?: WorkbenchConfig["embeddings"];
  extraction?: Extraction;
  signal: AbortSignal;
  assertWritable: () => void;
}
export interface DocumentResult {
  status: "indexed" | "failed" | "unsupported" | "needs_ocr";
  pages?: number;
  reason?: DocumentReason;
  chunks?: Chunk[];
  derived?: DocumentDerived;
  semantic?: { unavailable: string; failed?: true };
}
export type DocumentProcessor = ((input: DocumentInput) => Promise<DocumentResult>) & {
  modelId?(model: EmbeddingModelId): string;
  release?(root: string): Promise<void>;
  select?(input: SelectInput): Promise<Selection>;
  inspect?(input: InspectInput): Promise<SourceInspection>;
};
export type DocumentIndexPhase =
  | "scanning"
  | "indexing"
  | "settled"
  | "settled-with-exceptions"
  | "blocked"
  | "read-only"
  | "unknown";

export interface IngestOptions {
  root: string;
  db: Database.Database;
  config: () => WorkbenchConfig;
  assertWritable: () => void;
  now: () => Date;
  emit: (event: WorkbenchEvent) => void;
  statusChanged?: () => void;
  indexerStopped?: boolean;
  process?: DocumentProcessor;
  pauseMs?: () => number;
  failed?: (detail: {
    kind: string;
    stage: "process" | "crash" | "result" | "embedding";
    error: string;
  }) => void;
  semanticUnavailable?: (reason: string) => void;
}

function failureText(error: unknown, root: string): string {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === "object" && error !== null && "code" in error
        ? `code ${String((error as { code: unknown }).code)}`
        : String(error);
  return text.split(root).join("<workbench>").replace(/\s+/g, " ").slice(0, 300);
}
function watchTargets(root: string, docs: WorkbenchConfig["docs"]): string[] {
  let include: string[] = [];
  try {
    include = documentSelection(docs).include;
  } catch {}
  const gitignores = docs.gitignore ? [join(root, ".gitignore")] : [];
  const roots = include.map((pattern) => {
    const parts = picomatch.scan(pattern).base.split("/").filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      const ancestor = join(root, ...parts.slice(0, i));
      try {
        if (lstatSync(ancestor).isSymbolicLink()) return ancestor;
      } catch (error) {
        if (!missing(error)) return ancestor;
        break;
      }
      if (docs.gitignore) gitignores.push(join(ancestor, ".gitignore"));
    }
    return join(root, ...parts);
  });
  return [
    ...new Set([
      ...roots,
      ...gitignores,
      join(root, ".vera/workbench.yaml"),
      join(root, ".vera/.veraignore"),
    ]),
  ].sort();
}
const isGitignore = (rel: string) => rel === ".gitignore" || rel.endsWith("/.gitignore");
/** The watcher reports a path in the spelling of its pattern, which on Windows can differ from the disk's. */
const watchedKey = (path: string) => (process.platform === "win32" ? path.toLowerCase() : path);
const RACY_MS = 2000;
const MAX_DEFER_MS = 10_000;
const EMBEDDING_RETRY_MS = 10 * 60_000;
const QUIET_MS = 30_000;
const sameFile = (a: Stats, b: Stats) =>
  a.ino === b.ino &&
  a.dev === b.dev &&
  a.size === b.size &&
  a.mtimeMs === b.mtimeMs &&
  a.ctimeMs === b.ctimeMs;
const embeddingFailureKey = (path: string, sha256: string | null, modelId: string) =>
  JSON.stringify([path, sha256, modelId]);

export class Ingester {
  private semanticReported = false;
  private semanticUnavailable = false;
  private readonly embeddingFailures = new Map<string, number>();
  private readonly rows: DocumentsRepository;
  private readonly queue = new WriteQueue();
  private readonly publications = new WriteQueue();
  private readonly abort = new AbortController();
  private watcher: FSWatcher;
  private ready: Promise<void>;
  private cancelReady: () => void;
  private targets: string[];
  private watcherUpdates: Promise<void> = Promise.resolve();
  private watcherFailed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private deferredSince: number | undefined;
  private closed = false;
  private active = false;
  private requested = false;
  private reindexRuns = 0;
  private passPhase: DocumentIndexPhase = "scanning";
  private readonly status: IndexStatus;
  private stopped: boolean;
  private rebuilding = false;
  private closePromise: Promise<void> | undefined;
  private ignored = createIgnoreRules();
  private ignoreText = "";
  private gitignoreEdits = 0;
  private patterns = "";
  private matches = (_path: string) => false;
  private excluded = (_path: string) => false;
  private selectedVolume: DocumentVolume | null = null;
  private selectedGuard: DocumentGuard | null = null;
  private readonly crashes = new Map<string, number>();
  private readonly attempted = new Set<string>();
  private readonly settled = new Map<string, number>();
  /** Files that changed during their last attempts; from the second in a row each waits while `quiet` runs. */
  private readonly changing = new Map<
    string,
    { attempts: number; quiet?: ReturnType<typeof setTimeout> | undefined }
  >();
  private skipped(rel: string, directory: boolean): boolean {
    return skipEntry(rel, directory, this.ignored, this.excluded);
  }
  private refreshPolicy(): void {
    const docs = this.options.config().docs;
    const policy = readIgnorePolicy(this.options.root, docs.gitignore);
    this.ignoreText = policy.text;
    this.ignored = policy.ignored;
    const key = JSON.stringify([docs.include, docs.exclude, docs.gitignore]);
    if (key === this.patterns) return;
    this.patterns = key;
    try {
      const patterns = documentSelection(docs);
      const include = picomatch(patterns.include, documentPatternOptions);
      const exclude = picomatch(patterns.exclude, documentPatternOptions);
      this.matches = (path) => include(path) && !exclude(path);
      this.excluded = (path) => exclude(path);
    } catch {
      this.matches = () => false;
      this.excluded = () => false;
    }
  }

  constructor(private readonly options: IngestOptions) {
    this.rows = new DocumentsRepository(options.db);
    this.stopped = options.indexerStopped ?? false;
    this.status = new IndexStatus(() => this.indexStatus(), options.statusChanged ?? (() => {}));
    this.syncIndexingConfig(false);
    this.rebuilding = rebuildingEmbeddings(options.db);
    this.refreshPolicy();
    this.targets = watchTargets(options.root, options.config().docs);
    this.watchKey = this.watcherKey(this.targets);
    const initial = this.createWatcher(this.targets);
    this.watcher = initial.watcher;
    this.ready = initial.ready;
    this.cancelReady = initial.cancelReady;
  }
  private createWatcher(targets: string[]): {
    watcher: FSWatcher;
    ready: Promise<void>;
    cancelReady: () => void;
  } {
    const watcher = watch(targets, {
      ignoreInitial: true,
      followSymlinks: false,
      ignored: (path, stats) => {
        const rel = relative(this.options.root, path).split(sep).join("/");
        const policyPath = watchedKey(rel);
        if (
          policyPath === ".vera" ||
          policyPath === ".vera/.veraignore" ||
          policyPath === ".vera/workbench.yaml"
        )
          return false;
        if (!rel || targets.includes(path)) return false;
        if (this.options.config().docs.gitignore && isGitignore(rel) && !stats?.isDirectory())
          return this.ignored(rel);
        if (stats?.isDirectory()) return this.skipped(rel, true);
        if (stats?.isFile()) return this.skipped(rel, false);
        return this.ignored(rel) && this.ignored(`${rel}/`);
      },
    });
    let settleReady = () => {};
    let cancelled = false;
    let failed = false;
    const ready = new Promise<void>((resolve) => {
      settleReady = resolve;
      watcher.once("ready", () => {
        resolve();
        if (cancelled || failed || this.watcher !== watcher) return;
        this.watcherFailed = false;
        this.request();
      });
      watcher.once("error", () => resolve());
    });
    watcher.on("all", (event, path) => {
      if (cancelled || failed || this.watcher !== watcher) return;
      const rel = relative(this.options.root, path).split(sep).join("/");
      const waits = (event === "change" || event === "add") && this.restartWait(rel);
      if (waits && event === "change") return;
      const policyPath = watchedKey(rel);
      if (policyPath === ".vera/.veraignore" || policyPath === ".vera/workbench.yaml") {
        this.refreshPolicy();
        this.request();
      } else if (this.options.config().docs.gitignore && isGitignore(rel) && !this.ignored(rel)) {
        this.gitignoreEdits++;
        this.refreshPolicy();
        this.request();
      } else if (
        !this.ignored(rel) &&
        (event === "addDir" || event === "unlinkDir" || this.matches(rel) || targets.includes(path))
      )
        this.request();
    });
    watcher.on("error", () => {
      if (cancelled || failed || this.watcher !== watcher) return;
      failed = true;
      this.watcherFailure();
    });
    const cancelReady = () => {
      cancelled = true;
      settleReady();
    };
    return { watcher, ready, cancelReady };
  }
  private watchKey = "";
  private watcherKey(targets: string[]): string {
    const roots = targets.map((target) => {
      try {
        const info = lstatSync(target);
        return [target, info.isSymbolicLink() ? "link" : info.isDirectory() ? "directory" : "file"];
      } catch {
        return [target, "missing"];
      }
    });
    return JSON.stringify([roots, this.ignoreText, this.patterns, this.gitignoreEdits]);
  }
  private refreshWatcher(): void {
    const next = watchTargets(this.options.root, this.options.config().docs);
    const key = this.watcherKey(next);
    if (key === this.watchKey) return;
    this.watchKey = key;
    this.targets = next;
    this.watcherUpdates = this.watcherUpdates
      .then(async () => {
        if (this.closed) return;
        this.cancelReady();
        await this.watcher.close();
        if (this.closed) return;
        const current = this.createWatcher(next);
        this.watcher = current.watcher;
        this.ready = current.ready;
        this.cancelReady = current.cancelReady;
      })
      .catch(() => this.watcherFailure());
  }
  private watcherFailure(): void {
    if (this.closed) return;
    this.watcherFailed = true;
    this.watchKey = "";
    this.status.notify();
    this.emit({ type: "index.progress", pending: 0, done: 0, failed: 1 });
  }
  private emit(event: WorkbenchEvent): void {
    if (this.closed) return;
    try {
      this.options.emit(event);
    } catch {}
  }
  private mutation<T>(action: () => T): T {
    if (this.closed) throw veraError("DENIED");
    this.options.assertWritable();
    return this.options.db.transaction(action)();
  }
  request(): void {
    if (this.closed) return;
    const docs = this.options.config().docs;
    if (this.patterns !== JSON.stringify([docs.include, docs.exclude, docs.gitignore])) this.refreshPolicy();
    this.refreshWatcher();
    const alreadyRequested = this.requested;
    this.requested = true;
    if (!alreadyRequested) this.status.notify();
    if (this.timer) clearTimeout(this.timer);
    const configured = this.options.pauseMs?.();
    const pause =
      configured !== undefined && Number.isFinite(configured) && configured >= 0 ? configured : 1000;
    const now = Date.now();
    this.deferredSince ??= now;
    const left = this.deferredSince + Math.max(MAX_DEFER_MS, pause) - now;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.deferredSince = undefined;
        this.schedule();
      },
      Math.max(0, Math.min(pause, left)),
    );
  }
  private schedule(): void {
    if (this.closed || this.active) return;
    this.active = true;
    void this.queue.run(async () => {
      this.requested = false;
      try {
        this.refreshWatcher();
        await this.waitForWatcher();
        await this.runPass(false);
      } catch {
        this.passPhase = "blocked";
        this.emit({ type: "index.progress", pending: 0, done: 0, failed: 1 });
      } finally {
        this.active = false;
        if (this.requested && !this.timer) this.request();
        if (!this.closed) this.status.notify();
      }
    });
  }
  withStableDocuments<T>(action: () => Promise<T>): Promise<T> {
    return this.publications.run(action);
  }

  embeddingModelChanged(): void {
    try {
      this.mutation(() => {
        beginEmbeddingRebuild(this.options.db);
        this.saveIndexingConfig(JSON.stringify(this.options.config().embeddings));
      });
      this.rebuilding = true;
    } finally {
      this.request();
      this.status.notify();
    }
  }

  private saveIndexingConfig(fingerprint: string): void {
    this.options.db
      .prepare("INSERT OR REPLACE INTO meta(key,value) VALUES('indexing_config',?)")
      .run(fingerprint);
  }

  /** The embedding settings the stored chunks were made with. */
  private indexedSettings(): WorkbenchConfig["embeddings"] | undefined {
    const stored = this.options.db
      .prepare("SELECT value FROM meta WHERE key='indexing_config'")
      .pluck()
      .get();
    return typeof stored === "string" ? JSON.parse(stored) : undefined;
  }

  private chunkingChanged(): boolean {
    const previous = this.indexedSettings();
    const { chunkSize, overlap } = this.options.config().embeddings;
    return previous !== undefined && (previous.chunkSize !== chunkSize || previous.overlap !== overlap);
  }

  private syncIndexingConfig(resetChunks: boolean): void {
    const settings = this.options.config().embeddings;
    const fingerprint = JSON.stringify(settings);
    const previous = this.indexedSettings();
    if (JSON.stringify(previous) === fingerprint) return;
    const changedModel = previous !== undefined && previous.model !== settings.model;
    if (previous && !changedModel && !resetChunks) return;
    this.mutation(() => {
      if (changedModel) beginEmbeddingRebuild(this.options.db);
      this.saveIndexingConfig(fingerprint);
    });
    if (changedModel) this.rebuilding = true;
  }

  reindex(failedOnly = false): Promise<void> {
    if (this.closed) return Promise.reject(veraError("DENIED"));
    this.reindexRuns++;
    this.status.notify();
    return this.queue.run(async () => {
      try {
        if (this.watcherFailed) {
          this.refreshWatcher();
          await this.waitForWatcher();
        }
        if (failedOnly) {
          this.attempted.clear();
          this.crashes.clear();
          this.settled.clear();
        } else this.forgetChanges(() => true);
        await this.runPass(!failedOnly);
      } finally {
        this.reindexRuns--;
        if (!this.closed) this.status.notify();
      }
    });
  }

  phase(): DocumentIndexPhase {
    if (this.closed) return "unknown";
    if (this.stopped || this.watcherFailed) return "blocked";
    if (this.passPhase === "indexing") return "indexing";
    return this.requested || this.reindexRuns > 0 || this.active ? "scanning" : this.passPhase;
  }

  indexStatus(): IndexStatusFields {
    return this.status.snapshot(
      this.phase(),
      this.selectedVolume,
      this.selectedGuard,
      this.stopped,
      this.rebuilding,
      this.semanticUnavailable,
    );
  }

  setIndexerStopped(stopped: boolean): void {
    if (this.closed || this.stopped === stopped) return;
    this.stopped = stopped;
    if (!stopped) this.request();
    this.status.notify();
  }

  private async runPass(clear: boolean): Promise<void> {
    if (this.closed) return;
    this.passPhase = "scanning";
    this.selectedGuard = null;
    this.status.notify();
    try {
      await this.reconcile(clear ? await this.selected() : undefined, clear);
    } catch (error) {
      this.passPhase = "blocked";
      throw error;
    }
  }

  approve(files: number): void {
    this.mutation(() => {
      this.options.db
        .prepare("INSERT OR REPLACE INTO meta(key,value) VALUES('index_approved_files',?)")
        .run(String(files));
    });
    this.request();
  }
  approved(): number | null {
    const value = this.options.db
      .prepare("SELECT value FROM meta WHERE key='index_approved_files'")
      .pluck()
      .get();
    const files = Number(value);
    return typeof value === "string" && Number.isSafeInteger(files) && files > 0 ? files : null;
  }
  guard(): DocumentGuard | null {
    return this.selectedGuard && structuredClone(this.selectedGuard);
  }
  private async waitForWatcher(): Promise<void> {
    while (!this.closed) {
      const updates = this.watcherUpdates;
      await updates;
      const ready = this.ready;
      await ready;
      if (updates === this.watcherUpdates && ready === this.ready) break;
    }
  }
  async waitIdle(): Promise<void> {
    await this.waitForWatcher();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.deferredSince = undefined;
      this.schedule();
    }
    await this.queue.drain();
  }
  private async selected(): Promise<{ guard: PathGuard; paths: string[]; skipped: string[]; bytes: number }> {
    const guard = await PathGuard.create(this.options.root);
    const select = this.options.process?.select ?? selectDocuments;
    const selection = await select({
      root: this.options.root,
      docs: selectionDocs(this.options.config()),
      signal: this.abort.signal,
    });
    if (selection.retry) this.request();
    return {
      guard,
      paths: selection.paths.map((entry) => entry.path),
      skipped: selection.skipped.map((entry) => entry.path),
      bytes: selection.paths.reduce((sum, entry) => sum + entry.size, 0),
    };
  }
  volume(): DocumentVolume | null {
    return this.selectedVolume && { ...this.selectedVolume };
  }
  private async ordinary(guard: PathGuard, path: string) {
    return (await ordinaryFile(this.options.root, guard, path)).target;
  }
  private async reconcile(
    selection?: Awaited<ReturnType<Ingester["selected"]>>,
    clear = false,
  ): Promise<void> {
    this.options.assertWritable();
    await this.publications.run(async () => {
      if (!this.closed) this.syncIndexingConfig(false);
    });
    const { guard, paths, skipped, bytes } = selection ?? (await this.selected());
    if (this.closed) return;
    this.status.seed(this.options.db);
    this.selectedVolume = { files: paths.length, bytes };
    this.emit({ type: "index.volume", files: paths.length, bytes });
    this.selectedGuard = documentGuard(paths, this.options.config().docs.maxFiles, this.approved());
    this.emit({ type: "index.guard", guard: this.selectedGuard });
    if (this.selectedGuard) {
      this.passPhase = "blocked";
      return;
    }
    const selected = new Set([...paths, ...skipped]);
    const present = new Set([...selected].map(watchedKey));
    this.forgetChanges((key) => !present.has(key));
    await this.publications.run(async () => {
      if (this.closed) return;
      const rebuild = clear || this.chunkingChanged();
      const removed = this.rows.list().filter((row) => rebuild || !selected.has(row.path));
      this.mutation(() => {
        for (const row of removed) this.rows.remove(row.path);
      });
      for (const row of removed) {
        this.status.published(row.id, false);
        this.emit({ type: "index.document", path: row.path, document: null });
      }
      this.syncIndexingConfig(rebuild);
    });
    if (this.closed) return;
    this.status.select(selected.size);
    this.passPhase = "indexing";
    this.status.notify();
    let pending = selected.size,
      done = 0,
      failed = 0,
      incomplete = false,
      exceptions = false;
    const progress = () => this.emit({ type: "index.progress", pending, done, failed });
    progress();
    for (const path of [...selected].sort()) {
      if (this.closed) return;
      const status = await this.ingest(guard, path);
      if (this.closed) return;
      this.status.finish(status);
      this.status.notifySoon();
      if (status === "failed") failed++;
      else done++;
      incomplete ||= status === "pending" && !this.waiting(path);
      exceptions ||= status !== "indexed";
      pending--;
      progress();
    }
    await this.publications.run(async () => {
      if (!this.closed && !this.stopped && !this.requested && !incomplete && this.rebuilding) {
        this.mutation(() => finishEmbeddingRebuild(this.options.db));
        this.rebuilding = rebuildingEmbeddings(this.options.db);
      }
    });
    if (!this.closed && !this.requested) await this.pruneCache();
    this.passPhase = incomplete ? "blocked" : exceptions ? "settled-with-exceptions" : "settled";
  }
  private async pruneCache(): Promise<void> {
    try {
      this.options.assertWritable();
      const hashes = this.options.db
        .prepare("SELECT sha256 FROM documents WHERE sha256 IS NOT NULL")
        .pluck()
        .all() as string[];
      await pruneExtractionCache(this.options.root, new Set(hashes));
    } catch {}
  }
  private publish(
    record: Omit<DocumentRecord, "id">,
    invalidate = false,
    chunks?: Chunk[],
    derived?: DocumentDerived,
  ): DocumentRecord {
    const valid = chunks && this.rows.validateChunks(chunks, derived);
    const row = this.mutation(() => {
      const old = this.rows.get(record.path);
      if (invalidate && old) this.rows.clearDerived(old.id);
      const saved = this.rows.save(record);
      if (valid) this.rows.writeChunks(saved.id, valid);
      return saved;
    });
    this.status.published(row.id, row.status === "indexed" && (valid?.chunks.length ?? 0) > 0);
    this.status.notifySoon();
    this.emit({ type: "index.document", path: row.path, document: row });
    return row;
  }
  private publishStatus(record: Omit<DocumentRecord, "id">): Promise<DocumentRecord> {
    return this.publications.run(async () => this.publish(record, true));
  }
  /** Stores the new size and time of a file with unchanged content; search compares them with the file. */
  private keepUnchanged(old: DocumentRecord, file: Pick<DocumentRecord, "bytes" | "mtime">): Promise<void> {
    return this.publications.run(async () => {
      const { id: _, ...kept } = old;
      const indexedAt = old.indexedAt === null ? null : this.options.now().toISOString();
      const row = this.mutation(() =>
        this.rows.save({ ...kept, bytes: file.bytes, mtime: file.mtime, indexedAt }),
      );
      this.emit({ type: "index.document", path: row.path, document: row });
    });
  }

  private waiting(path: string): boolean {
    return this.changing.get(watchedKey(path))?.quiet !== undefined;
  }
  /** Lets a file that changed in two attempts in a row wait from now on; returns false for any other file. */
  private restartWait(path: string): boolean {
    const change = this.changing.get(watchedKey(path));
    if (this.closed || !change || change.attempts < 2) return false;
    clearTimeout(change.quiet);
    change.quiet = setTimeout(() => {
      change.quiet = undefined;
      this.request();
    }, QUIET_MS);
    return true;
  }
  private forgetChanges(matches: (key: string) => boolean): void {
    for (const [key, change] of this.changing)
      if (matches(key)) {
        clearTimeout(change.quiet);
        this.changing.delete(key);
      }
  }
  private changedMeanwhile(path: string): "pending" {
    const change = this.changing.get(watchedKey(path)) ?? { attempts: 0 };
    change.attempts++;
    this.changing.set(watchedKey(path), change);
    if (!this.restartWait(path)) this.request();
    return "pending";
  }

  private needsEmbedding(doc: DocumentRecord): boolean {
    const modelId = this.embeddingModelId();
    const db = this.options.db;
    if (!modelId && !rebuildingEmbeddings(db)) return false;
    const failedAt =
      modelId && this.embeddingFailures.get(embeddingFailureKey(doc.path, doc.sha256, modelId));
    if (failedAt && this.options.now().getTime() - failedAt < EMBEDDING_RETRY_MS && !rebuildingEmbeddings(db))
      return false;
    return (
      db.prepare("SELECT count(*) FROM chunks WHERE doc_id=?").pluck().get(doc.id) !==
      db
        .prepare(
          "SELECT count(*) FROM embeddings e JOIN chunks c ON c.id=e.chunk_id WHERE c.doc_id=? AND e.model_id=?",
        )
        .pluck()
        .get(doc.id, modelId ?? null)
    );
  }
  private embeddingModelId(): string | undefined {
    try {
      return this.options.process?.modelId?.(this.options.config().embeddings.model);
    } catch {
      return undefined;
    }
  }
  private async ingest(guard: PathGuard, path: string): Promise<DocumentStatus> {
    let status = await this.ingestOnce(guard, path);
    // A file that has just begun to wait may still have its old row; the second call records it as pending.
    if (status === "pending" && this.waiting(path) && this.rows.get(path)?.status !== "pending")
      status = await this.ingestOnce(guard, path);
    if (status !== "pending") {
      // A change reported during a successful attempt may be older or newer than what was read.
      if (this.waiting(path)) this.request();
      this.forgetChanges((key) => key === watchedKey(path));
    }
    const row = this.rows.get(path);
    if (row?.sha256 && ["needs_ocr", "failed", "unsupported"].includes(row.status))
      this.settled.set(path, this.options.now().getTime());
    else this.settled.delete(path);
    return status;
  }
  private async ingestOnce(guard: PathGuard, path: string): Promise<DocumentStatus> {
    const old = this.rows.get(path);
    const kind = documentKind(path);
    let record: Omit<DocumentRecord, "id"> = {
      path,
      kind,
      sha256: null,
      bytes: 0,
      mtime: this.options.now().toISOString(),
      pages: null,
      status: "pending",
      error: null,
      indexedAt: null,
    };
    if (!portablePath(path)) {
      if (old?.status !== "unsupported" || old.error !== "NAME_UNSUPPORTED")
        await this.publishStatus({ ...record, status: "unsupported", error: "NAME_UNSUPPORTED" });
      return "unsupported";
    }
    let retainIndex = false;
    let preserveOnInspectionFailure = false;
    let started: Stats | undefined;
    let attemptedSettings = this.options.config().embeddings;
    const attemptKey = (hash: string) => JSON.stringify([path, hash, attemptedSettings]);
    try {
      const target = await this.ordinary(guard, path);
      const before = await lstat(target.absolute);
      started = before;
      record = { ...record, bytes: before.size, mtime: before.mtime.toISOString() };
      preserveOnInspectionFailure =
        old?.status === "indexed" &&
        old.kind === kind &&
        old.bytes === record.bytes &&
        old.mtime === record.mtime;
      if (before.size > sizeLimit(kind, selectionDocs(this.options.config()))) {
        if (
          old?.status !== "unsupported" ||
          old.error !== "SIZE_LIMIT" ||
          old.bytes !== before.size ||
          old.mtime !== record.mtime
        )
          await this.publishStatus({ ...record, status: "unsupported", error: "SIZE_LIMIT" });
        return "unsupported";
      }
      if (kind === "other") {
        await this.publishStatus({ ...record, status: "unsupported", error: "TYPE_UNSUPPORTED" });
        return "unsupported";
      }
      if (this.waiting(path)) {
        if (old?.status !== "pending") await this.publishStatus(record);
        return "pending";
      }
      if (
        old?.status === "indexed" &&
        old.kind === kind &&
        old.bytes === before.size &&
        old.mtime === record.mtime &&
        old.indexedAt !== null &&
        Date.parse(old.indexedAt) - before.mtimeMs > RACY_MS &&
        !this.needsEmbedding(old)
      )
        return "indexed";
      const settledAt = this.settled.get(path);
      if (
        old &&
        settledAt !== undefined &&
        old.status !== "indexed" &&
        old.status !== "pending" &&
        (old.status !== "failed" || (!!old.sha256 && this.attempted.has(attemptKey(old.sha256)))) &&
        old.kind === kind &&
        old.bytes === before.size &&
        old.mtime === record.mtime &&
        settledAt - before.mtimeMs > RACY_MS
      )
        return old.status;
      const inspect = this.options.process?.inspect ?? inspectSource;
      const inspection = await inspect({
        root: this.options.root,
        path,
        kind,
        identity: { ino: before.ino, dev: before.dev },
        signal: this.abort.signal,
      });
      if (inspection.status === "changed") return this.changedMeanwhile(path);
      await this.ordinary(guard, path);
      if (!sameFile(await lstat(target.absolute), before)) return this.changedMeanwhile(path);
      record.sha256 = inspection.sha256;
      const unchanged = old?.sha256 === record.sha256 && old.kind === kind;
      preserveOnInspectionFailure = false;
      retainIndex = unchanged && old.status === "indexed" && this.needsEmbedding(old);
      attemptedSettings = this.options.config().embeddings;
      const touched = unchanged && (old.bytes !== record.bytes || old.mtime !== record.mtime);
      // A kept index is searched whatever the new embeddings do, so its row follows the file first.
      if (touched && retainIndex) await this.keepUnchanged(old, record);
      if ((this.crashes.get(attemptKey(record.sha256)) ?? 0) >= 2) {
        if (!retainIndex && (old?.status !== "failed" || old.sha256 !== record.sha256))
          await this.publishStatus({ ...record, status: "failed", error: "PROCESSING" });
        return "failed";
      }
      const attempt = attemptKey(record.sha256);
      if (
        unchanged &&
        !(old.status === "pending" && this.options.process) &&
        !retainIndex &&
        !(old.status === "failed" && !this.attempted.has(attempt))
      ) {
        if (touched) await this.keepUnchanged(old, record);
        return old.status;
      }
      if (inspection.binary) {
        await this.publishStatus({ ...record, status: "unsupported", error: "BINARY" });
        return "unsupported";
      }
      const pending = retainIndex && old ? old : await this.publishStatus(record);
      if (!this.options.process) return "pending";
      const extraction = retainIndex ? this.rows.extraction(pending.id) : undefined;
      const embeddings = this.options.config().embeddings;
      attemptedSettings = embeddings;
      this.attempted.add(attemptKey(record.sha256));
      const result = await this.options.process({
        embeddings,
        root: this.options.root,
        path,
        kind,
        sha256: record.sha256,
        ...(extraction ? { extraction } : {}),
        signal: this.abort.signal,
        assertWritable: () => {
          if (this.closed) throw veraError("DENIED");
          this.options.assertWritable();
        },
      });
      return await this.publications.run(async () => {
        if (this.closed) return "pending";
        const current = await lstat((await this.ordinary(guard, path)).absolute);
        if (!sameFile(current, before)) return this.changedMeanwhile(path);
        if (this.closed) return "pending";
        if (
          JSON.stringify(embeddings) !== JSON.stringify(this.options.config().embeddings) ||
          this.rows.get(path)?.sha256 !== pending.sha256
        ) {
          this.request();
          return "pending";
        }
        const modelId = this.embeddingModelId();
        if (modelId) {
          const key = embeddingFailureKey(path, pending.sha256, modelId);
          if (result.semantic) this.embeddingFailures.set(key, this.options.now().getTime());
          else this.embeddingFailures.delete(key);
        }
        if (result.semantic?.failed)
          this.options.failed?.({ kind, stage: "embedding", error: result.semantic.unavailable });
        else if (result.semantic && !this.semanticReported) {
          this.semanticReported = true;
          this.options.semanticUnavailable?.(result.semantic.unavailable);
        }
        const unavailable = result.semantic
          ? !result.semantic.failed || this.semanticUnavailable
          : result.chunks?.length && result.derived?.vectors
            ? false
            : this.semanticUnavailable;
        if (unavailable !== this.semanticUnavailable) {
          this.semanticUnavailable = unavailable;
          this.status.notifySoon();
        }
        if (retainIndex) {
          if (result.semantic) return "indexed";
          if (
            result.status !== "indexed" ||
            !result.chunks ||
            (result.chunks.length > 0 && !result.derived?.vectors)
          )
            return "failed";
          const valid = this.rows.validateChunks(result.chunks, result.derived);
          this.mutation(() => this.rows.replaceEmbeddings(pending.id, valid));
          this.status.published(pending.id, valid.chunks.length > 0);
          return "indexed";
        }
        if (result.status === "failed")
          this.options.failed?.({ kind, stage: "result", error: result.reason ?? "PROCESSING" });
        this.publish(
          {
            ...record,
            status: result.status,
            pages: result.pages ?? null,
            error:
              result.reason ??
              (result.status === "needs_ocr"
                ? "NEEDS_OCR"
                : result.status === "failed"
                  ? "PROCESSING"
                  : null),
            indexedAt: result.status === "indexed" ? this.options.now().toISOString() : null,
          },
          false,
          result.status === "indexed" ? result.chunks : [],
          result.status === "indexed" ? result.derived : undefined,
        );
        return result.status;
      });
    } catch (error) {
      return this.publications.run(async () => {
        if (this.closed) return "pending";
        if (JSON.stringify(attemptedSettings) !== JSON.stringify(this.options.config().embeddings)) {
          this.request();
          return "pending";
        }
        const current = await this.ordinary(guard, path)
          .then((target) => lstat(target.absolute))
          .catch(() => undefined);
        if (this.closed) return "pending";
        if (started && current && !sameFile(current, started)) return this.changedMeanwhile(path);
        const lost = error as { retry?: unknown; crashed?: unknown } | null;
        const preserve =
          retainIndex || (preserveOnInspectionFailure && rebuildingEmbeddings(this.options.db));
        const crashHash = record.sha256 ?? (preserve ? old?.sha256 : undefined);
        if (lost?.crashed === true && crashHash) {
          const key = attemptKey(crashHash);
          const count = (this.crashes.get(key) ?? 0) + 1;
          this.crashes.set(key, count);
          if (count >= 2) {
            this.options.failed?.({
              kind: record.kind,
              stage: "crash",
              error: failureText(error, this.options.root),
            });
            if (!preserve) this.publish({ ...record, status: "failed", error: "PROCESSING" }, true);
            return "failed";
          }
        }
        if (missing(error) || lost?.retry === true) {
          this.request();
          return "pending";
        }
        if (record.sha256)
          this.options.failed?.({
            kind: record.kind,
            stage: "process",
            error: failureText(error, this.options.root),
          });
        if (!preserve)
          this.publish({ ...record, status: "failed", error: record.sha256 ? "PROCESSING" : "IO" }, true);
        return "failed";
      });
    }
  }
  close(): Promise<void> {
    this.closePromise ??= (async () => {
      this.closed = true;
      this.status.cancel();
      if (this.timer) clearTimeout(this.timer);
      this.forgetChanges(() => true);
      this.abort.abort();
      this.cancelReady();
      await this.watcherUpdates;
      await this.watcher.close();
      await this.queue.drain();
    })();
    return this.closePromise;
  }
}
