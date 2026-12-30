import { lstat } from "node:fs/promises";
import { PathGuard } from "@vera/core";
import { opensExternally, veraError } from "@vera/shared";

export const notOpened = () => ({ ...veraError("INTERNAL"), messageKey: "documents.noProgram" });

async function guardedFile(root: string, path: string): Promise<string> {
  let absolute: string;
  let key: string;
  try {
    const target = await (await PathGuard.create(root)).resolve(path);
    if (target.relative === "." || target.relative === "") throw Error("Choose a file.");
    absolute = target.absolute;
    key = target.key;
  } catch {
    throw veraError("DENIED");
  }
  try {
    const info = await lstat(absolute);
    if (!info.isFile() || info.isSymbolicLink()) throw veraError("DENIED");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw veraError("NOT_FOUND");
    throw error;
  }
  try {
    const current = await (await PathGuard.create(root)).resolve(path);
    if (current.key !== key) throw Error("Target changed before use.");
  } catch {
    throw veraError("DENIED");
  }
  return absolute;
}

export async function revealPath(
  root: string,
  path: string,
  show: (path: string) => void,
): Promise<Record<string, never>> {
  show(await guardedFile(root, path));
  return {};
}

export async function revealWorkbench(
  entries: readonly { folder: string; missing?: boolean }[],
  folder: string,
  open: (path: string) => Promise<string>,
): Promise<void> {
  const entry = entries.find((item) => item.folder === folder && !item.missing);
  if (!entry) throw veraError("NOT_FOUND");
  if (await open(entry.folder)) throw veraError("INTERNAL");
}

export async function openPath(
  root: string,
  path: string,
  open: (path: string) => Promise<string>,
): Promise<Record<string, never>> {
  if (!opensExternally(path)) throw veraError("DENIED");
  const absolute = await guardedFile(root, path);
  if (!opensExternally(absolute)) throw veraError("DENIED");
  if (await open(absolute)) throw notOpened();
  return {};
}
