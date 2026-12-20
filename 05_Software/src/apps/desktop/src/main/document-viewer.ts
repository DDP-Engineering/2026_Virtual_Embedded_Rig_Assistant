import {
  type DocumentRecord,
  documentSearchHitSchema,
  type Response,
  type ViewerContent,
  type WebDownload,
  webDownloadSchema,
} from "@vera/shared";

/** Preserve only structurally usable provenance. */
export function publicWebDownload(download: WebDownload): WebDownload | undefined {
  const result = webDownloadSchema.safeParse(download);
  return result.success ? result.data : undefined;
}

export function publicDocument(document: DocumentRecord, identity: (path: string) => string): DocumentRecord {
  return { ...document, path: identity(document.path), displayPath: document.path };
}
export function publicDocumentHit(
  hit: Response<"docs.search">["results"][number],
  identity: (path: string) => string,
  reference: (ref: string) => string,
): Response<"docs.search">["results"][number] {
  return documentSearchHitSchema.parse({
    ...hit,
    path: identity(hit.path),
    ref: reference(hit.ref),
    displayPath: hit.path,
    displayRef: hit.ref,
    snippet: bounded(hit.snippet, 300),
  });
}
function bounded(text: string, limit: number): string {
  const value = text.slice(0, limit);
  return /[\uD800-\uDBFF]$/.test(value) ? value.slice(0, -1) : value;
}

/** The viewer content with its snippet bounded; PDF bytes and text stay exact. */
export function publicViewer(content: ViewerContent): ViewerContent {
  return { ...content, snippet: bounded(content.snippet, 12000) };
}
