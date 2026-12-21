import { unzipSync } from "fflate";

export const DOCUMENT_XML_LIMIT = 128 * 1024 * 1024;

export function documentXml(bytes: Uint8Array, label: string): string {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (file) => file.name === "Document.xml" && file.originalSize <= DOCUMENT_XML_LIMIT,
    });
  } catch {
    throw Error(`The ${label} is not a FreeCAD document (an FCStd zip archive).`);
  }
  const xml = entries["Document.xml"];
  if (!xml)
    throw Error(`The ${label} is not a FreeCAD document: it holds no Document.xml of at most 128 MiB.`);
  return new TextDecoder("utf-8", { fatal: false }).decode(xml);
}
