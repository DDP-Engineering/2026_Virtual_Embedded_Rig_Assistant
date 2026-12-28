import {
  advancedSettings,
  formatRef,
  isDocumentKindIn,
  pagedDocumentKinds,
  parseRef,
  sectionDocumentKinds,
  type WorkbenchRetrieval,
} from "@vera/shared";
import type Database from "better-sqlite3";
import picomatch from "picomatch";
import { z } from "zod";
import { DocumentsRepository } from "../storage/repos/documents.js";
import { validateGlob } from "../tools/discovery.js";
import { PathGuard } from "../workbench/path-guard.js";
import { SCANNED_PAGE_CHARS } from "./chunk.js";
import type { EmbeddingPort } from "./embedding.js";
import { extractionSchema } from "./extraction.js";
import type { DocumentIndexPhase } from "./ingest.js";
import { documentPatternOptions } from "./kinds.js";
import { documentSourceIdentity, verifyDocumentSource } from "./processor.js";
import {
  type DocumentSearchResponse,
  type SearchHitValidator,
  searchPublishedDocuments,
} from "./search-ranking.js";

export {
  type DocumentSearchResponse,
  documentRef,
  fuseRanks,
  type SearchResult,
} from "./search-ranking.js";

export const searchDocsSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .describe("What to look for. A multilingual model can also match passages in other languages."),
    k: z
      .number()
      .int()
      .min(1)
      .max(20)
      .optional()
      .describe("Number of results, 1-20. Omit to use the workbench setting."),
    mode: z
      .enum(["hybrid", "keyword", "semantic"])
      .optional()
      .describe("Ranking mode. Omit to use the workbench setting."),
    pathGlob: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe(
        'Only to restrict the search to some files: a glob relative to the workbench root, such as "docs/**/*.pdf". Omit to search every indexed document.',
      ),
  })
  .strict();
export const readDocSchema = z
  .object({
    path: z
      .string()
      .min(1)
      .max(1000)
      .describe("Indexed document path relative to the workbench, as search_docs returns it."),
    page: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        "First PDF page or presentation slide, from 1. Only for PDF and presentation files; omit otherwise.",
      ),
    pageEnd: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Last page or slide of a range. Only with page; omit otherwise."),
    heading: z
      .string()
      .max(500)
      .optional()
      .describe(
        'Section slug from a search_docs ref (path#h=slug); "" is the text before the first heading. Only for Markdown, HTML, Word/OpenDocument text and spreadsheets; omit otherwise.',
      ),
    lineStart: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("First line, from 1. Only for plain-text files; omit otherwise."),
    lineEnd: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Last line. Only with lineStart; omit otherwise."),
    part: z
      .number()
      .int()
      .optional()
      .describe(
        "Part of a long section, page or line, from 1, as a previous read's parts reports. Omit for part 1.",
      ),
  })
  .strict();
export type SearchArgs = z.input<typeof searchDocsSchema>;
export type ReadDocArgs = z.input<typeof readDocSchema>;
type CitationBounds = { pages: number } | { markdown: boolean; slugs: ReadonlySet<string> };
export type DocumentCitationCache = Map<string, Promise<CitationBounds | undefined>>;
const READ_CHARS = 12000;
const READ_JSON = 28000;
const SCANNED_PAGES_LISTED = 50;
const SCANNED_PAGES_NOTE =
  "These pages have no text layer, or almost none: they are probably scanned images. Their content is not in the index or in this text and needs OCR; tell the user if it matters.";
const fits = (text: string, jsonChars: number) =>
  text.length <= READ_CHARS && JSON.stringify({ text }).length <= jsonChars;
function lineFits(text: string, from: number, jsonChars: number): boolean {
  const window = text.slice(from, from + READ_CHARS + 1);
  const newline = window.indexOf("\n");
  if (newline === -1) return from + window.length === text.length && fits(window, jsonChars);
  return fits(window.slice(0, newline + 1), jsonChars);
}
export function sectionParts(text: string, jsonChars = READ_JSON): string[] {
  if (!text) return [""];
  const parts: string[] = [];
  for (let start = 0; start < text.length; ) {
    let low = start + 1,
      high = Math.min(text.length, start + READ_CHARS);
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(text.slice(start, middle), jsonChars)) low = middle;
      else high = middle - 1;
    }
    let end = low;
    if (end < text.length) {
      const newline = text.slice(start, end).lastIndexOf("\n");
      if (newline >= 0 && lineFits(text, start + newline + 1, jsonChars)) end = start + newline + 1;
      else if (/[\uD800-\uDBFF]/.test(text[end - 1] ?? "") && end - 1 > start) end--;
    }
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts;
}
function unreadable(doc: { status: string; kind: string; error: string | null } | undefined): Error {
  const text = " For a text file use read or grep.";
  if (!doc)
    return Error(
      `Document not indexed: it is not among the workbench documents.${text} A PDF or Office file must be in a folder listed under Edit workbench > Documents; tell the user to add its folder.`,
    );
  if (doc.status === "pending")
    return Error(`Document not indexed yet: it is waiting to be indexed. Retry shortly.${text}`);
  if (doc.status === "needs_ocr" || doc.error === "NEEDS_OCR")
    return Error(
      "Document has no text: this PDF is scanned pages without a text layer. It needs OCR before it can be read; tell the user.",
    );
  if (doc.error === "SIZE_LIMIT")
    return Error(
      `Document not indexed: it is larger than the workbench's document size limit.${text} The user can raise the limit under Edit workbench > Documents.`,
    );
  if (doc.status === "unsupported" || doc.kind === "other" || doc.error === "TYPE_UNSUPPORTED")
    return Error(`Document not indexed: this file type is not read as a document.${text}`);
  if (doc.status === "failed")
    return Error(
      `Document not indexed: indexing this file failed${doc.error ? ` (${doc.error})` : ""}. Tell the user; Files shows the reason and Reindex retries it.${text}`,
    );
  return Error(`Document not indexed.${text}`);
}

const HEADINGS_LISTED = 200;

export function copyableDocumentCitation(ref: string): { citation?: string } {
  return ref.includes("]") ? {} : { citation: `[[${ref}]]` };
}

const VERIFIED_KEPT = 64;

export class DocumentKnowledge {
  private readonly verified = new Map<string, string>();
  private parsed: { key: string; extraction: z.infer<typeof extractionSchema> } | undefined;
  constructor(
    private readonly root: string,
    private readonly db: Database.Database,
    private readonly embeddings?: () => EmbeddingPort | undefined,
    private readonly defaults: () => WorkbenchRetrieval | undefined = () => undefined,
    private readonly phase?: () => DocumentIndexPhase,
  ) {}

  async search(
    raw: SearchArgs,
    signal: AbortSignal,
    excludedRoots: readonly string[] = [],
    createHitValidator?: () => SearchHitValidator,
    panelK?: number,
  ): Promise<DocumentSearchResponse> {
    signal.throwIfAborted();
    const parsed = searchDocsSchema.parse(raw);
    const configured = this.defaults();
    if (parsed.pathGlob) validateGlob(parsed.pathGlob);
    return searchPublishedDocuments({
      root: this.root,
      db: this.db,
      query: parsed.query,
      k: panelK ?? parsed.k ?? configured?.results ?? 8,
      mode: parsed.mode ?? configured?.mode ?? "hybrid",
      pathGlob: parsed.pathGlob,
      acceptPath: parsed.pathGlob ? picomatch(parsed.pathGlob, documentPatternOptions) : undefined,
      signal,
      excludedRoots,
      embeddings: this.embeddings,
      phase: this.phase,
      createHitValidator,
    });
  }

  async read(
    raw: ReadDocArgs,
    signal: AbortSignal,
    excludedRoots: readonly string[] = [],
    output: {
      limit?: number;
      copyableCitation?: boolean;
    } = {},
  ): Promise<Record<string, unknown>> {
    signal.throwIfAborted();
    const args = readDocSchema.parse(raw);
    const guard = await PathGuard.create(this.root, this.root, "workbench", undefined, excludedRoots),
      target = await guard.resolve(args.path);
    const doc = new DocumentsRepository(this.db).get(target.relative);
    if (doc?.status !== "indexed" || !doc.sha256 || doc.kind === "other") throw unreadable(doc);
    const key = `${doc.id}:${doc.sha256}`;
    const kept = this.parsed?.key === key ? this.parsed.extraction : undefined;
    const stored = kept
      ? undefined
      : this.db
          .prepare("SELECT extraction_json FROM document_extractions WHERE doc_id=?")
          .pluck()
          .get(doc.id);
    if (!kept && typeof stored !== "string") throw Error("Full extraction unavailable. Reindex documents.");
    const identity = await documentSourceIdentity(this.root, target.relative);
    if (this.verified.get(key) !== identity) {
      this.verified.delete(key);
      await verifyDocumentSource(
        {
          root: this.root,
          path: target.relative,
          kind: doc.kind,
          sha256: doc.sha256,
          signal,
          assertWritable: () => {},
        },
        "hash-only",
      );
      if ((await documentSourceIdentity(this.root, target.relative)) === identity) {
        if (this.verified.size >= VERIFIED_KEPT)
          this.verified.delete(this.verified.keys().next().value ?? "");
        this.verified.set(key, identity);
      }
    }
    await guard.resolve(args.path);
    const extraction = kept ?? extractionSchema.parse(JSON.parse(stored as string));
    this.parsed = { key, extraction };
    const pages = args.page !== undefined || args.pageEnd !== undefined;
    const lines = args.lineStart !== undefined || args.lineEnd !== undefined;
    const heading = args.heading !== undefined;
    if (Number(pages) + Number(lines) + Number(heading) > 1) {
      const [label, family, keep] =
        extraction.kind === "pdf"
          ? ["a PDF", "page", ["page", "pageEnd"]]
          : extraction.kind === "presentation"
            ? ["a presentation", "slide page", ["page", "pageEnd"]]
            : extraction.kind === "text"
              ? ["a text file", "lineStart and lineEnd", ["lineStart", "lineEnd"]]
              : [
                  `a ${extraction.kind === "html" ? "HTML" : extraction.kind}`,
                  'heading ("" for text before the first heading)',
                  ["heading"],
                ];
      const extra = (["page", "pageEnd", "heading", "lineStart", "lineEnd"] as const).filter(
        (name) => args[name] !== undefined && !keep.includes(name),
      );
      throw Error(
        `Use one locator family. ${target.relative} is ${label} read by ${family}; remove ${extra.join(", ")}.`,
      );
    }
    const path = target.relative;
    const reference = (ref: string) => ({
      ref,
      ...(output.copyableCitation && copyableDocumentCitation(ref)),
    });
    const textBudget = (ref: string, extra: Record<string, unknown> = {}) => {
      const envelope = JSON.stringify({
        path,
        ...reference(ref),
        text: "",
        truncated: false,
        part: Number.MAX_SAFE_INTEGER,
        parts: Number.MAX_SAFE_INTEGER,
        ...extra,
      });
      const limit = output.limit ?? advancedSettings.toolResultChars.default;
      const jsonChars = Math.min(READ_JSON, limit - envelope.length + JSON.stringify({ text: "" }).length);
      if (jsonChars < JSON.stringify({ text: "\u0000\u0000" }).length)
        throw Error("The tool result limit leaves no room for text with this document reference.");
      return jsonChars;
    };
    const bounded = (units: string[], separator: string, first: string, jsonChars: number) => {
      let text = "",
        count = 0;
      for (const source of units) {
        const unit = count ? source : first;
        const candidate = text + (count ? separator : "") + unit;
        if (!fits(candidate, jsonChars)) break;
        text = candidate;
        count++;
      }
      return { text, count, truncated: count < units.length };
    };
    const inParts = (text: string, unit: string, jsonChars: number) => {
      const parts = sectionParts(text, jsonChars);
      const part = args.part ?? 1;
      if (part < 1 || part > parts.length)
        throw Error(`Part ${part} is outside this ${unit}'s parts 1-${parts.length}.`);
      return { text: parts[part - 1], truncated: part < parts.length, part, parts: parts.length };
    };
    if (extraction.kind === "pdf" || extraction.kind === "presentation") {
      const units = extraction.kind === "pdf" ? extraction.pages : extraction.slides;
      if (lines || heading || (args.pageEnd !== undefined && args.page === undefined))
        throw Error("PDF and presentation reads require page and optional pageEnd.");
      const start = args.page ?? 1,
        end = args.pageEnd ?? start;
      if (end < start || end > units.length)
        throw Error(`Page or slide range is outside the document, which has ${units.length}.`);
      const blank =
        extraction.kind === "pdf"
          ? units
              .slice(start - 1, end)
              .flatMap((page, index) => (page.trim().length < SCANNED_PAGE_CHARS ? [start + index] : []))
              .slice(0, SCANNED_PAGES_LISTED)
          : [];
      const scanned = (last: number) => {
        const listed = blank.filter((page) => page <= last);
        return listed.length ? { pagesWithoutText: listed, pagesWithoutTextNote: SCANNED_PAGES_NOTE } : {};
      };
      const pages = { pages: units.length };
      const budgetRef = `${path}#p=${units.length}-${units.length}`;
      const jsonChars = textBudget(budgetRef, { ...pages, ...scanned(end) });
      const first = units[start - 1] ?? "";
      if (args.part !== undefined || !fits(first, jsonChars)) {
        const result = inParts(
          first,
          extraction.kind === "pdf" ? "page" : "slide",
          textBudget(budgetRef, { ...pages, ...scanned(start) }),
        );
        return {
          path,
          ...result,
          truncated: result.truncated || end > start,
          ...pages,
          ...scanned(start),
          ...reference(formatRef({ kind: "page", path, page: start })),
        };
      }
      const result = bounded(units.slice(start - 1, end), "\n\n", first, jsonChars);
      const actualEnd = start + result.count - 1;
      return {
        path,
        text: result.text,
        truncated: result.truncated,
        ...pages,
        ...scanned(actualEnd),
        ...reference(
          formatRef(
            actualEnd === start
              ? { kind: "page", path, page: start }
              : { kind: "page-range", path, start, end: actualEnd },
          ),
        ),
      };
    }
    if (extraction.kind === "text") {
      if (pages || heading || (args.lineEnd !== undefined && args.lineStart === undefined))
        throw Error("Text reads require lineStart and optional lineEnd.");
      const start = args.lineStart ?? 1,
        end = args.lineEnd ?? extraction.lines.length;
      if (end < start || end > extraction.lines.length)
        throw Error(`Line range is outside the document, which has ${extraction.lines.length} lines.`);
      const totalLines = { totalLines: extraction.lines.length };
      const jsonChars = textBudget(
        `${path}#L${extraction.lines.length}-L${extraction.lines.length}`,
        totalLines,
      );
      const first = extraction.lines[start - 1] ?? "";
      if (args.part !== undefined || !fits(first, jsonChars)) {
        const result = inParts(first, "line", jsonChars);
        return {
          path,
          ...result,
          truncated: result.truncated || end > start,
          ...totalLines,
          ...reference(formatRef({ kind: "lines", path, start, end: start })),
        };
      }
      const result = bounded(extraction.lines.slice(start - 1, end), "\n", first, jsonChars);
      return {
        path,
        text: result.text,
        truncated: result.truncated,
        ...totalLines,
        ...reference(formatRef({ kind: "lines", path, start, end: start + result.count - 1 })),
      };
    }
    if (pages || lines) throw Error("Markdown, HTML, document and spreadsheet reads require a heading slug.");
    const section =
      args.heading === undefined
        ? extraction.sections[0]
        : extraction.sections.find((s) => s.slug === args.heading);
    if (!section)
      throw Error(
        "Heading not found. Use a heading slug from search_docs, or read without heading to list this document's headings.",
      );
    const ref =
      !section.slug && extraction.kind === "markdown"
        ? formatRef({ kind: "lines", path, start: section.start, end: section.end })
        : formatRef({ kind: "heading", path, slug: section.slug });
    const following = extraction.sections[extraction.sections.indexOf(section) + 1];
    const slugs = extraction.sections.map((item) => item.slug);
    const listed: string[] = [];
    let room = Math.floor((output.limit ?? advancedSettings.toolResultChars.default) / 4);
    for (const slug of slugs) {
      room -= JSON.stringify(slug).length + 1;
      if (room < 0 || listed.length === HEADINGS_LISTED) break;
      listed.push(slug);
    }
    const walk = {
      ...(following ? { nextHeading: following.slug } : {}),
      ...(args.heading === undefined
        ? { headings: listed, ...(listed.length < slugs.length ? { headingsTruncated: true } : {}) }
        : {}),
    };
    return {
      path,
      ...inParts(section.text, "section", textBudget(ref, walk)),
      ...walk,
      ...reference(ref),
    };
  }
  async validDocumentRef(ref: string, verified?: DocumentCitationCache): Promise<boolean> {
    const parsed = parseRef(ref);
    if (
      !parsed ||
      parsed.kind === "artifact" ||
      parsed.kind === "lines" ||
      parsed.kind === "help" ||
      parsed.kind === "capture"
    )
      return false;
    try {
      let pending = verified?.get(parsed.path);
      if (!pending) {
        pending = this.citationBounds(parsed.path);
        verified?.set(parsed.path, pending);
      }
      const bounds = await pending;
      if (!bounds) return false;
      if (parsed.kind === "heading")
        return "slugs" in bounds && (!bounds.markdown || !!parsed.slug) && bounds.slugs.has(parsed.slug);
      const end = parsed.kind === "page" ? parsed.page : parsed.end;
      return "pages" in bounds && end <= bounds.pages;
    } catch {
      return false;
    }
  }

  private async citationBounds(path: string): Promise<CitationBounds | undefined> {
    const target = await (await PathGuard.create(this.root)).resolve(path);
    const rows = new DocumentsRepository(this.db);
    const doc = rows.get(target.relative);
    if (doc?.status !== "indexed" || !doc.sha256 || doc.kind === "other") return;
    if (!isDocumentKindIn(doc.kind, pagedDocumentKinds) && !isDocumentKindIn(doc.kind, sectionDocumentKinds))
      return;
    await verifyDocumentSource(
      {
        root: this.root,
        path,
        kind: doc.kind,
        sha256: doc.sha256,
        signal: new AbortController().signal,
        assertWritable: () => {},
      },
      "hash-only",
    );
    const current = rows.get(target.relative);
    if (
      current?.id !== doc.id ||
      current.sha256 !== doc.sha256 ||
      current.kind !== doc.kind ||
      current.status !== "indexed"
    )
      return;
    const extraction = rows.extraction(doc.id);
    if (extraction?.kind !== current.kind) return;
    if ("sections" in extraction)
      return {
        markdown: extraction.kind === "markdown",
        slugs: new Set(extraction.sections.map((s) => s.slug)),
      };
    const pages =
      extraction.kind === "pdf"
        ? extraction.pages.length
        : extraction.kind === "presentation"
          ? extraction.slides.length
          : undefined;
    return pages === current.pages && pages !== undefined ? { pages } : undefined;
  }
}
