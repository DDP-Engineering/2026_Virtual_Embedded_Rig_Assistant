import { z } from "zod";
import type { Extraction } from "./extraction.js";
import { defaultPassageBudget, type PassageBudget } from "./token-budget.js";

export const CHUNK_CHARS = 1400;
export const locatorSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("page"), page: z.number().int().positive() }).strict(),
  z
    .object({
      type: z.literal("lines"),
      start: z.number().int().positive(),
      end: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      type: z.literal("heading"),
      path: z.array(z.string()),
      slug: z.string(),
      start: z.number().int().positive().optional(),
      end: z.number().int().positive().optional(),
    })
    .strict(),
]);
export const chunkSchema = z
  .object({
    text: z.string().max(CHUNK_CHARS),
    locator: locatorSchema,
  })
  .strict();
export type Chunk = z.infer<typeof chunkSchema>;

/** Prefer paragraphs, then lines, then spaces. Preserve every character, even in long unbroken strings. */
function split(
  text: string,
  limit: number,
  fits: PassageBudget,
  prefix: string,
  overlap: number,
): { part: string; offset: number; lineOffset: number }[] {
  if (limit < 2 || !fits(prefix)) throw Error("Heading or CSV prefix exceeds chunk budget.");
  const result: { part: string; offset: number; lineOffset: number }[] = [];
  let offset = 0;
  let lineOffset = 0;
  while (text) {
    let ceiling = Math.min(limit, text.length);
    if (!fits(prefix + text.slice(0, ceiling))) {
      let low = 0,
        high = ceiling;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (fits(prefix + text.slice(0, middle))) low = middle;
        else high = middle - 1;
      }
      ceiling = low;
    }
    let end = ceiling;
    if (ceiling < text.length) {
      for (const boundary of ["\n\n", "\n", " "]) {
        const index = text.lastIndexOf(boundary, ceiling - boundary.length);
        if (index >= ceiling / 2) {
          end = index + boundary.length;
          break;
        }
      }
    }
    // Do not split a UTF16 surrogate pair.
    if (end > 0 && /[\uD800-\uDBFF]/.test(text[end - 1] ?? "")) end--;
    // WordPiece boundaries are not monotonic (long words can become UNK).
    while (end > 0 && !fits(prefix + text.slice(0, end))) {
      end = Math.floor(end / 2);
      if (end > 0 && /[\uD800-\uDBFF]/.test(text[end - 1] ?? "")) end--;
    }
    if (!end) throw Error("Heading or CSV prefix leaves no chunk budget.");
    result.push({ part: text.slice(0, end), offset, lineOffset });
    if (end === text.length) break;
    let consumed = Math.max(1, end - Math.min(overlap, Math.floor(end / 2)));
    if (/[\uD800-\uDBFF]/.test(text[consumed - 1] ?? "")) consumed++;
    lineOffset += text.slice(0, consumed).match(/\n/g)?.length ?? 0;
    offset += consumed;
    text = text.slice(consumed);
  }
  return result;
}
/** Fewer characters than this on a PDF page: a scanned image without a text layer, or nearly so. */
export const SCANNED_PAGE_CHARS = 20;
export function needsOcr(extraction: Extraction): boolean {
  return (
    extraction.kind === "pdf" &&
    extraction.pages.reduce((n, page) => n + page.trim().length, 0) / extraction.pages.length <
      SCANNED_PAGE_CHARS
  );
}
export function chunkDocument(
  extraction: Extraction,
  csv = false,
  settings?: { chunkSize: number; overlap: number },
  fits: PassageBudget = defaultPassageBudget,
): Chunk[] {
  const maxChars = settings?.chunkSize ?? CHUNK_CHARS;
  const overlap = settings?.overlap ?? 0;
  if (
    !Number.isInteger(maxChars) ||
    maxChars < 200 ||
    maxChars > CHUNK_CHARS ||
    !Number.isInteger(overlap) ||
    overlap < 0 ||
    overlap >= maxChars
  )
    throw Error("Invalid chunk configuration");
  const result: Chunk[] = [];
  if (extraction.kind === "pdf") {
    if (needsOcr(extraction)) return result;
    extraction.pages.forEach((text, index) => {
      for (const { part } of split(text, maxChars, fits, "", overlap))
        if (part.trim()) result.push({ text: part, locator: { type: "page", page: index + 1 } });
    });
  } else if (extraction.kind === "text") {
    const { lines } = extraction;
    const first = csv ? 1 : 0;
    const prefix = csv && lines.length ? `${lines[0]}\n` : "";
    // A header is repeated verbatim; a header wider than the budget is an extraction failure.
    if (prefix.length > maxChars - 2) throw Error("CSV header exceeds chunk budget.");
    if (!fits(csv && lines.length === 1 ? (lines[0] ?? "") : prefix))
      throw Error("CSV header exceeds token budget.");
    if (csv && lines.length === 1)
      result.push({ text: lines[0] ?? "", locator: { type: "lines", start: 1, end: 1 } });
    for (let start = first; start < lines.length; start += settings ? 60 : 50) {
      const end = settings ? lines.length : Math.min(start + 60, lines.length);
      const text = lines.slice(start, end).join("\n");
      for (const { part, lineOffset } of split(text, maxChars - prefix.length, fits, prefix, overlap)) {
        const lineStart = start + 1 + lineOffset;
        const lineEnd = lineStart + (part.replace(/\n$/, "").match(/\n/g)?.length ?? 0);
        if (part.trim())
          result.push({ text: prefix + part, locator: { type: "lines", start: lineStart, end: lineEnd } });
      }
      if (end === lines.length) break;
    }
  } else if (extraction.kind === "presentation") {
    // A slide is the presentation's page: citations and reads address slides by number.
    extraction.slides.forEach((text, index) => {
      for (const { part } of split(text, maxChars, fits, "", overlap))
        if (part.trim()) result.push({ text: part, locator: { type: "page", page: index + 1 } });
    });
  } else {
    for (const section of extraction.sections) {
      const heading = section.path.join(" > ");
      const prefix = heading ? `${heading}\n` : "";
      for (const { part, lineOffset } of split(
        section.text,
        maxChars - prefix.length,
        fits,
        prefix,
        overlap,
      )) {
        const start = section.start + lineOffset;
        const end = start + (part.replace(/\n$/, "").match(/\n/g)?.length ?? 0);
        if (part.trim())
          result.push({
            text: prefix + part,
            locator: {
              type: "heading",
              path: section.path,
              slug: section.slug,
              ...(extraction.kind === "markdown" ? { start, end } : {}),
            },
          });
      }
    }
  }
  return result;
}
