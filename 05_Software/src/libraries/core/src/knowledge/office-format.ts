import { basename, extname } from "node:path";

export type OfficeFormat = "docx" | "pptx" | "xlsx" | "odt" | "odp" | "ods";
export interface OfficeLimits {
  entries: number;
  bytes: number;
}
export const OFFICE_LIMITS: OfficeLimits = { entries: 10000, bytes: 500 * 1024 * 1024 };
export class OfficeLimitError extends Error {
  constructor() {
    super("Office archive exceeds extraction limits.");
  }
}
const formats: Record<string, OfficeFormat> = {
  ".docx": "docx",
  ".pptx": "pptx",
  ".xlsx": "xlsx",
  ".odt": "odt",
  ".odp": "odp",
  ".ods": "ods",
};
export const isOfficeOwnerFile = (path: string) => basename(path).startsWith("~$");
export function officeFormat(path: string): OfficeFormat | undefined {
  return isOfficeOwnerFile(path) ? undefined : formats[extname(path).toLowerCase()];
}
