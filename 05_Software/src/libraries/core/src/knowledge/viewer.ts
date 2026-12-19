// REQ-FUNC-28ad0001
import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import {
  binaryDocumentKinds,
  type DocumentKind,
  isDocumentKindIn,
  parseRef,
  type ViewerContent,
  veraError,
} from "@vera/shared";
import type Database from "better-sqlite3";
import { DocumentsRepository, keywordEpoch } from "../storage/repos/documents.js";
import { decodeCp1252 } from "../tools/binary.js";
import { readGuardedFile, textLines } from "../tools/files.js";
import { readWindow } from "../tools/read-window.js";
import { PathGuard, runLogLocation } from "../workbench/path-guard.js";
import { extractionSchema } from "./extraction.js";
import { verifyDocumentSource } from "./processor.js";
import { decodeDocumentText, isBinaryDocumentText } from "./text-source.js";

/** The largest PDF rendered without an index row; its base64 form stays inside the viewer content limit. */
export const UNINDEXED_PDF_BYTES = 100 * 1024 * 1024;
const MAX_CACHED_BOUNDS = 128;
type DocumentBounds = { kind: DocumentKind; pages: number; lines: number; slugs: ReadonlySet<string> };

/** Read-only viewer over current guarded source and the full persisted extraction. */
export class DocumentViewer {
  private readonly bounds = new Map<string, { stamp: string; value: DocumentBounds }>();

  constructor(
    private readonly root: string,
    private readonly db: Database.Database,
  ) {}
  async open(
    target: string,
    snippet = "",
    byPath = false,
    utf8Log = false,
    logSha256?: string,
    logBytes?: number,
  ): Promise<ViewerContent> {
    try {
      const parsed = byPath ? undefined : parseRef(target);
      if (!byPath && (!parsed || parsed.kind === "artifact")) throw Error("Invalid document ref.");
      const path = byPath ? target : parsed && "path" in parsed ? parsed.path : "";
      const managedLog = parsed?.kind === "lines" && runLogLocation(path);
      const guard = await PathGuard.create(this.root, this.root, "workbench", undefined, [], [], {
        allowRunLogs: managedLog,
      });
      const current = await guard.resolve(path);
      if (current.relative !== path && !utf8Log) throw Error("Noncanonical source.");
      const rows = new DocumentsRepository(this.db),
        doc = rows.get(path);
      const signal = new AbortController().signal;
      const base = { path, ref: byPath ? null : target, snippet: snippet.slice(0, 12000) };
      if (parsed?.kind === "lines") {
        // File-tool refs also cover ordinary unindexed source files.
        // A cited log may still be written: it is read as a snapshot, and what parse_log analysed of it
        // must be unchanged.
        const window = await readWindow(
          guard,
          path,
          parsed.start,
          1,
          signal,
          utf8Log ? { utf8Log, allowGrowth: true, prefixBytes: logBytes } : {},
        );
        if (parsed.end > window.totalLines) throw Error("Line bounds.");
        if (logSha256 && (window.prefixSha256 ?? window.sha256) !== logSha256)
          throw Error("Log changed since it was parsed.");
        // Only an index can be stale: a file whose indexing failed or is pending is read as it is.
        if (!utf8Log && doc?.status === "indexed" && doc.sha256 !== window.sha256)
          throw Error("Stale index.");
        const bytes =
          utf8Log || managedLog
            ? (await readGuardedFile(guard, path, 50 * 1024 * 1024, signal, { allowGrowth: utf8Log })).bytes
            : await verifyDocumentSource({
                root: this.root,
                path,
                kind: "text",
                sha256: window.sha256,
                signal,
                assertWritable: () => {},
              });
        // A growing log is read twice at different sizes, so the bytes shown are checked by what parse_log
        // analysed of them, not against the first read as a whole.
        const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
        if (
          utf8Log
            ? logSha256 !== undefined &&
              logBytes !== undefined &&
              digest(bytes.subarray(0, logBytes)) !== logSha256
            : managedLog && digest(bytes) !== window.sha256
        )
          throw Error("Source changed.");
        const after = rows.get(path);
        if (
          !utf8Log &&
          (doc
            ? after?.id !== doc.id || after.sha256 !== doc.sha256 || after.status !== doc.status
            : after !== undefined)
        )
          throw Error("Index changed.");
        const encoding = window.encoding === "latin1" && doc ? "windows-1252" : window.encoding;
        const large = bytes.length > 5 * 1024 * 1024;
        const lines = large
          ? []
          : textLines(
              // Single-byte text reads as Windows-1252, as the read tool shows it.
              encoding === "latin1"
                ? decodeCp1252(bytes)
                : new TextDecoder(encoding, { fatal: !utf8Log }).decode(bytes),
            );
        return {
          ...base,
          kind: "text",
          lines,
          start: parsed.start,
          end: parsed.end,
          ...(large
            ? {
                byteSource: {
                  size: window.size,
                  modified: window.modified,
                  revision: window.revision,
                  lines: window.totalLines,
                  utf8Log,
                  encoding,
                },
              }
            : {}),
        };
      }
      let checked: Awaited<ReturnType<DocumentViewer["indexedSource"]>>;
      try {
        checked = await this.indexedSource(path, signal);
      } catch (error) {
        // A PDF opened from Files that is not indexed (yet, any more, or at all) still renders from its
        // bytes. The single empty page tells the viewer to take the page count from the file itself.
        if (!byPath || !/\.pdf$/i.test(path)) throw error;
        const { bytes } = await readGuardedFile(guard, path, UNINDEXED_PDF_BYTES, signal);
        return {
          ...base,
          kind: "pdf",
          data: Buffer.from(bytes).toString("base64"),
          pages: [""],
          page: 1,
          pageEnd: 1,
        };
      }
      const { bytes, extraction } = checked;
      if (extraction.kind === "pdf") {
        if (parsed && parsed.kind !== "page" && parsed.kind !== "page-range")
          throw Error("PDF locator required.");
        const page = parsed?.kind === "page" ? parsed.page : parsed?.kind === "page-range" ? parsed.start : 1;
        const pageEnd = parsed?.kind === "page-range" ? parsed.end : page;
        if (pageEnd > extraction.pages.length || checked.doc.pages !== extraction.pages.length)
          throw Error("Page bounds.");
        return {
          ...base,
          kind: "pdf",
          data: Buffer.from(bytes).toString("base64"),
          pages: extraction.pages,
          page,
          pageEnd,
        };
      }
      if (extraction.kind === "presentation") {
        if (parsed && parsed.kind !== "page" && parsed.kind !== "page-range")
          throw Error("Slide locator required.");
        const page = parsed?.kind === "page" ? parsed.page : parsed?.kind === "page-range" ? parsed.start : 1;
        const pageEnd = parsed?.kind === "page-range" ? parsed.end : page;
        if (pageEnd > extraction.slides.length || checked.doc.pages !== extraction.slides.length)
          throw Error("Slide bounds.");
        return { ...base, kind: "presentation", slides: extraction.slides, page, pageEnd };
      }
      if (extraction.kind === "text") {
        if (parsed) throw Error("Text locator required.");
        if (bytes.length > 5 * 1024 * 1024) {
          const window = await readWindow(guard, path, 1, 1, signal);
          const after = rows.get(path);
          if (
            window.sha256 !== checked.doc.sha256 ||
            after?.id !== checked.doc.id ||
            after.sha256 !== checked.doc.sha256 ||
            after.status !== checked.doc.status
          )
            throw Error("Source or index changed.");
          return {
            ...base,
            kind: "text",
            lines: [],
            start: 1,
            end: window.totalLines,
            byteSource: {
              size: window.size,
              modified: window.modified,
              revision: window.revision,
              lines: window.totalLines,
              utf8Log: false,
              encoding: window.encoding === "latin1" ? "windows-1252" : window.encoding,
            },
          };
        }
        return { ...base, kind: "text", lines: extraction.lines, start: 1, end: extraction.lines.length };
      }
      if (parsed && parsed.kind !== "heading") throw Error("Heading locator required.");
      const anchor = parsed?.kind === "heading" ? parsed.slug : null;
      // An empty anchor is the untitled leading section, which must exist like any heading.
      if (anchor !== null && !extraction.sections.some((s) => s.slug === anchor))
        throw Error("Heading bounds.");
      return { ...base, kind: extraction.kind, sections: extraction.sections, anchor };
    } catch {
      throw veraError("NOT_FOUND");
    }
  }
  private async indexedSource(path: string, signal: AbortSignal) {
    const target = await (await PathGuard.create(this.root)).resolve(path);
    if (target.relative !== path) throw Error("Noncanonical source.");
    const rows = new DocumentsRepository(this.db),
      doc = rows.get(path);
    if (!doc?.sha256 || (doc.status !== "indexed" && doc.status !== "needs_ocr") || doc.kind === "other")
      throw Error("Unavailable document.");
    const bytes = await verifyDocumentSource({
      root: this.root,
      path,
      kind: doc.kind,
      sha256: doc.sha256,
      signal,
      assertWritable: () => {},
    });
    const after = rows.get(path);
    if (
      after?.id !== doc.id ||
      after.sha256 !== doc.sha256 ||
      after.status !== doc.status ||
      after.kind !== doc.kind ||
      after.pages !== doc.pages
    )
      throw Error("Index changed.");
    const stored = this.db
      .prepare("SELECT extraction_json FROM document_extractions WHERE doc_id=?")
      .pluck()
      .get(doc.id);
    const extraction =
      typeof stored === "string"
        ? extractionSchema.parse(JSON.parse(stored))
        : doc.kind === "pdf" && doc.status === "needs_ocr" && doc.pages
          ? { kind: "pdf" as const, pages: Array<string>(doc.pages).fill("") }
          : undefined;
    if (!extraction || extraction.kind !== doc.kind) throw Error("Full extraction unavailable.");
    if (!isDocumentKindIn(extraction.kind, binaryDocumentKinds) && isBinaryDocumentText(bytes))
      throw Error("Binary source.");
    return { doc, bytes, extraction };
  }
  private async boundsStamp(path: string): Promise<string | undefined> {
    const guard = await PathGuard.create(this.root, this.root, "workbench", undefined, [], [], {
      refuseLinks: true,
    });
    const target = await guard.resolve(path);
    if (target.relative !== path) throw Error("Noncanonical source.");
    const info = await lstat(target.absolute, { bigint: true });
    if (!info.isFile() || info.isSymbolicLink()) throw Error("Unavailable document.");
    const doc = new DocumentsRepository(this.db).get(path);
    if (!doc?.sha256 || doc.status !== "indexed" || doc.kind === "other")
      throw Error("Unavailable document.");
    if (info.ino === 0n || info.ctimeNs === 0n) return undefined;
    return [
      info.dev,
      info.ino,
      info.size,
      info.mtimeNs,
      info.ctimeNs,
      doc.id,
      doc.sha256,
      doc.kind,
      doc.pages,
      doc.indexedAt,
      keywordEpoch(this.db),
    ].join(":");
  }
  /** Reuse verified locator bounds while the guarded file identity and index revision still match. */
  async currentBounds(
    path: string,
    signal: AbortSignal = new AbortController().signal,
  ): Promise<DocumentBounds | undefined> {
    try {
      const stamp = await this.boundsStamp(path);
      signal.throwIfAborted();
      const cached = this.bounds.get(path);
      if (cached) this.bounds.delete(path);
      if (cached && stamp === cached.stamp) {
        this.bounds.set(path, cached);
        return cached.value;
      }

      const { doc, bytes, extraction } = await this.indexedSource(path, signal);
      if (doc.status !== "indexed") return undefined;
      const pages =
        extraction.kind === "pdf"
          ? extraction.pages.length
          : extraction.kind === "presentation"
            ? extraction.slides.length
            : 0;
      if ((extraction.kind === "pdf" || extraction.kind === "presentation") && doc.pages !== pages)
        return undefined;
      const value: DocumentBounds = {
        kind: extraction.kind,
        pages,
        // Office sources are archives: they have sections but no line locators.
        lines: isDocumentKindIn(extraction.kind, binaryDocumentKinds)
          ? 0
          : textLines(decodeDocumentText(bytes)).length,
        slugs: new Set("sections" in extraction ? extraction.sections.map((s) => s.slug) : []),
      };
      if (stamp !== undefined) {
        if (stamp !== (await this.boundsStamp(path))) return undefined;
        signal.throwIfAborted();
        if (this.bounds.size >= MAX_CACHED_BOUNDS) {
          const oldest = this.bounds.keys().next();
          if (!oldest.done) this.bounds.delete(oldest.value);
        }
        this.bounds.set(path, { stamp, value });
      }
      return value;
    } catch {
      signal.throwIfAborted();
      return undefined;
    }
  }
  async openPath(path: string): Promise<ViewerContent> {
    return this.open(path, "", true);
  }
}
