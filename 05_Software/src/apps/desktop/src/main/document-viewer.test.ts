// REQ-FUNC-28ad0001

import { channels, documentSchema, documentSearchHitSchema, viewerContentSchema } from "@vera/shared";
import { expect, it } from "vitest";
import { publicDocument, publicDocumentHit, publicViewer, publicWebDownload } from "./document-viewer.js";

it("keeps download provenance as stored and drops a record that does not validate", () => {
  const downloadId = "32332d81-4efa-4b94-838b-f40d1fc701d8";
  const record = {
    downloadId,
    name: "chip.pdf",
    path: `.vera/downloads/${downloadId}/chip.pdf`,
    sessionId: `ses_${"0".repeat(26)}`,
    callId: "call-1",
    sourceUrl: "https://example.org/chip.pdf?ticket=abc",
    finalUrl: "https://example.org/chip.pdf",
    mime: "application/pdf" as const,
    bytes: 20,
    pages: 1,
    sha256: "a".repeat(64),
    createdAt: "2026-10-30T12:00:00.000Z",
  };
  expect(publicWebDownload(record)).toEqual(record);
  expect(publicWebDownload({ ...record, downloadId: "not-an-id" })).toBeUndefined();
});

it("keeps document content verbatim while retaining exact PDF bytes and locator identity", () => {
  const result = publicViewer({
    kind: "pdf",
    data: "BASE64",
    path: "docs/a.pdf",
    ref: "docs/a.pdf#p=1",
    snippet: "token=abc",
    pages: ["token=abc text"],
    page: 1,
    pageEnd: 1,
  });
  expect(result).toMatchObject({
    data: "BASE64",
    snippet: "token=abc",
    pages: ["token=abc text"],
    ref: "docs/a.pdf#p=1",
  });
});
// REQ-UX-64738341
it("keeps office slides and sections, slide bounds and the document kind", () => {
  const slides = publicViewer({
    kind: "presentation",
    path: "docs/a.pptx",
    ref: "docs/a.pptx#p=2",
    snippet: "",
    slides: ["one", "two"],
    page: 2,
    pageEnd: 2,
  });
  expect(viewerContentSchema.parse(slides)).toMatchObject({ slides: ["one", "two"], page: 2 });
  for (const kind of ["document", "spreadsheet"] as const) {
    const sections = publicViewer({
      kind,
      path: "docs/a.docx",
      ref: null,
      snippet: "",
      anchor: null,
      sections: [{ slug: "power", path: ["Power"], text: "rail", start: 1, end: 1 }],
    });
    expect(viewerContentSchema.parse(sections)).toMatchObject({ kind, sections: [{ text: "rail" }] });
  }
});
it("shows Docs paths, refs and snippets as stored and retains identities and snippet bounds", () => {
  const doc = documentSchema.parse({
    id: 42,
    path: "docs/notes.md",
    kind: "markdown",
    sha256: "a".repeat(64),
    bytes: 300,
    mtime: "2026-10-13T00:00:00.000Z",
    pages: null,
    status: "indexed",
    error: null,
    indexedAt: null,
  });
  expect(publicDocument(doc, (path) => path.replaceAll("notes", "opaque"))).toMatchObject({
    path: "docs/opaque.md",
    displayPath: "docs/notes.md",
  });
  expect(publicDocument({ ...doc, path: "docs/a.md" }, (path) => path)).toMatchObject({
    ...doc,
    path: "docs/a.md",
  });
  const hit = publicDocumentHit(
    { ref: "docs/notes.md#h=power", path: "docs/notes.md", snippet: "power ".repeat(60), score: 1 },
    (path) => path.replaceAll("notes", "opaque"),
    (ref) => ref.replaceAll("notes", "opaque"),
  );
  expect(hit).toMatchObject({
    path: "docs/opaque.md",
    ref: "docs/opaque.md#h=power",
    displayPath: "docs/notes.md",
    displayRef: "docs/notes.md#h=power",
  });
  expect(hit.snippet.length).toBe(300);
  const content = publicViewer({
    kind: "markdown",
    path: "docs/a.md",
    ref: null,
    snippet: "",
    anchor: "power",
    sections: [{ slug: "power", text: "# power", path: ["power"], start: 1, end: 1 }],
  });
  expect(content).toMatchObject({ anchor: "power", sections: [{ slug: "power", text: "# power" }] });
});
it("returns a valid complete search response and bounds snippets", () => {
  const hits = [
    { ref: "docs/a.md#h=heading", path: "docs/a.md", snippet: "heading", score: 2 },
    { ref: "docs/a.md#h=power", path: "docs/a.md", snippet: "key ".repeat(100), score: 1 },
  ].map((hit) =>
    publicDocumentHit(
      hit,
      (path) => path,
      (ref) => ref.replaceAll("heading", "opaque"),
    ),
  );
  const response = channels["docs.search"].response.parse({
    workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    coverage: "complete",
    usage: { mode: "keyword" },
    results: hits,
  });
  expect(response.results).toHaveLength(2);
  expect(response.results[0]?.ref).toBe("docs/a.md#h=opaque");
  expect(documentSearchHitSchema.safeParse(response.results[0]).success).toBe(true);
  expect(response.results[1]?.snippet.length).toBe(300);
  const content = publicViewer({
    kind: "text",
    path: "a.txt",
    ref: "a.txt#L1-L1",
    snippet: "key".repeat(5000),
    lines: ["key"],
    start: 1,
    end: 1,
  });
  expect(content.snippet.length).toBe(12000);
  expect(content).toMatchObject({ lines: ["key"] });
  expect(viewerContentSchema.safeParse(content).success).toBe(true);
});
