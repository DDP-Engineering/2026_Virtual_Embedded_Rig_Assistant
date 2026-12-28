import { extname, posix } from "node:path";
import {
  advancedSettings,
  binaryDocumentKinds,
  type DocumentKind,
  isDocumentKindIn,
  resolveAdvanced,
  type WorkbenchConfig,
} from "@vera/shared";
import { validateGlob } from "../tools/discovery.js";
import { officeFormat } from "./office-format.js";

const MIB = 1024 * 1024;
export const PDF_LIMIT = 100 * MIB;
export const TEXT_LIMIT = advancedSettings.textFileMB.default * MIB;
export const MAX_BINARY_BYTES = 500 * MIB;
export const MAX_TEXT_BYTES = advancedSettings.textFileMB.max * MIB;
const textExtensions = new Set([".txt", ".csv", ".tsv"]);
export function documentKind(path: string): DocumentKind {
  const ext = extname(path).toLowerCase();
  if (ext === ".pdf") return "pdf";
  if (ext === ".md" || ext === ".markdown") return "markdown";
  if (ext === ".html" || ext === ".htm") return "html";
  const office = officeFormat(path);
  if (office === "docx" || office === "odt") return "document";
  if (office === "pptx" || office === "odp") return "presentation";
  if (office === "xlsx" || office === "ods") return "spreadsheet";
  return textExtensions.has(ext) ? "text" : "other";
}
export const sourceLimit = (kind: DocumentKind) =>
  isDocumentKindIn(kind, binaryDocumentKinds) ? MAX_BINARY_BYTES : MAX_TEXT_BYTES;
export type SelectionDocs = Pick<WorkbenchConfig["docs"], "maxFileMB"> & { maxTextMB?: number };
export const sizeLimit = (kind: DocumentKind, docs: SelectionDocs) =>
  isDocumentKindIn(kind, binaryDocumentKinds)
    ? Math.floor((docs.maxFileMB ?? PDF_LIMIT / MIB) * MIB)
    : (docs.maxTextMB ?? TEXT_LIMIT / MIB) * MIB;
export function selectionDocs<D extends WorkbenchConfig["docs"]>(config: {
  docs: D;
  advanced?: WorkbenchConfig["advanced"];
}): D & { maxTextMB: number } {
  return { ...config.docs, maxTextMB: resolveAdvanced("textFileMB", { workbench: config.advanced }).value };
}
export const missing = (error: unknown) =>
  ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "");

/** How document path patterns match: Windows file names have no letter case, like in the file tools. */
export const documentPatternOptions = {
  dot: true,
  posix: true,
  nocase: process.platform === "win32",
} as const;
export function documentSelection(docs: Pick<WorkbenchConfig["docs"], "include" | "exclude">): {
  include: string[];
  exclude: string[];
} {
  const include: string[] = [],
    exclude: string[] = [];
  const normalize = (pattern: string) => {
    validateGlob(pattern);
    let result = pattern.endsWith("/") ? pattern.slice(0, -1) : pattern;
    if (!result.endsWith("*")) result += "/**";
    return posix.normalize(result);
  };
  for (const pattern of docs.exclude) {
    if (pattern && (!pattern.startsWith("!") || pattern.startsWith("!("))) exclude.push(normalize(pattern));
  }
  for (const pattern of docs.include) {
    if (!pattern) continue;
    if (!pattern.startsWith("!") || pattern.startsWith("!(")) include.push(normalize(pattern));
    else if (!pattern.startsWith("!!") || pattern.startsWith("!!("))
      exclude.push(normalize(pattern.slice(1)));
  }
  return { include, exclude };
}
