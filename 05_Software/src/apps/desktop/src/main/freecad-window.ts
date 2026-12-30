import { access, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { cadModelExtensions, hasExtension, type VeraError, veraError } from "@vera/shared";
import type { EntryLocation, Launch } from "./openers.js";

const reported = (code: VeraError["code"], key: string): VeraError => ({
  ...veraError(code),
  messageKey: key,
});

/** The window program that belongs to a found freecadcmd: beside it, or the start script of an extracted AppImage. */
export async function freecadWindow(command: string, windows: boolean): Promise<string | undefined> {
  const folders = [...new Set([dirname(command), dirname(await realpath(command).catch(() => command))])];
  const candidates = folders.flatMap((folder) =>
    windows
      ? [join(folder, "freecad.exe")]
      : [
          ...(basename(folder) === "bin" && basename(dirname(folder)) === "usr"
            ? [join(folder, "..", "..", "AppRun")]
            : []),
          join(folder, "freecad"),
          join(folder, "FreeCAD"),
        ],
  );
  for (const candidate of candidates)
    if (
      await access(candidate).then(
        () => true,
        () => false,
      )
    )
      return candidate;
  return undefined;
}

/** Gives the file to a FreeCAD that is already open, otherwise starts one; it keeps running when VERA ends. */
const show = (program: string, path: string, launch: Launch) =>
  launch(program, ["--single-instance", path], { cwd: dirname(program) });

export async function openInFreecad(
  locate: () => Promise<EntryLocation>,
  program: () => Promise<string | undefined>,
  launch: Launch,
): Promise<Record<string, never>> {
  const entry = await locate();
  if (entry.type !== "file" || !hasExtension(entry.absolute, cadModelExtensions)) throw veraError("INVALID");
  const found = await program();
  if (!found) throw reported("NOT_FOUND", "documents.freecadMissing");
  try {
    await show(found, entry.absolute, launch);
  } catch {
    throw veraError("INTERNAL");
  }
  return {};
}

/** Opens a checked file: a CAD model in FreeCAD when it was found, everything else in the system's default program. */
export async function openDocument(
  absolute: string,
  program: () => Promise<string | undefined>,
  launch: Launch,
  openDefault: (path: string) => Promise<string>,
): Promise<string> {
  if (hasExtension(absolute, cadModelExtensions)) {
    const found = await program().catch(() => undefined);
    if (found)
      return show(found, absolute, launch).then(
        () => "",
        () => "FreeCAD did not start.",
      );
  }
  return openDefault(absolute);
}
