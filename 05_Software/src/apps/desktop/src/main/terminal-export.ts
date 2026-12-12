import { randomUUID } from "node:crypto";
import { link, open, realpath, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import type { SessionService } from "@vera/core";
import { type TerminalCall, veraError } from "@vera/shared";
import { exportSession } from "./session-export.js";

type Destination = Extract<TerminalCall, { op: "export" }>;

export function local(path: string) {
  if (!isAbsolute(path) || /^[\\/]{2}|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path)) return false;
  if (process.platform !== "win32") return true;
  return (
    /^[A-Za-z]:[\\/]/.test(path) &&
    !path.slice(2).includes(":") &&
    !/[. ](?:[\\/]|$)/.test(path) &&
    !/^(?:con|nul|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(basename(path))
  );
}

/** Publish a complete new file without replacing a destination created during review. */
async function writeNew(path: string, content: string, validate: () => void) {
  const temp = join(dirname(path), `.vera-export-${randomUUID()}`);
  const file = await open(temp, "wx", 0o600);
  try {
    try {
      await file.writeFile(content);
    } finally {
      await file.close();
    }
    validate();
    await link(temp, path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw veraError("CONFLICT");
    throw e;
  } finally {
    await unlink(temp);
  }
}

export async function exportTerminalSession(
  service: SessionService,
  id: string,
  call: Destination,
  options: {
    root: string;
    userData: string;
    masking: () => boolean;
    scrub: (value: string) => string;
    signal: AbortSignal;
  },
) {
  const { path, format, masking } = call;
  if (!local(path) || !path.toLowerCase().endsWith(`.${format}`) || options.scrub(path) !== path)
    throw veraError("DENIED");
  function validate() {
    options.signal.throwIfAborted();
    if (options.masking() !== masking) throw veraError("CONFLICT");
  }
  validate();
  const userData = await realpath(options.userData);
  const parent = await realpath(dirname(path));
  const target = join(parent, basename(path));
  const within = relative(userData, target);
  if (!local(target) || !within || (!isAbsolute(within) && within !== ".." && !within.startsWith(`..${sep}`)))
    throw veraError("DENIED");
  await exportSession(service, id, format, {
    root: options.root,
    choose: async () => target,
    masking: () => {
      validate();
      return masking;
    },
    scrub: options.scrub,
    write: async (dest, content) => {
      // The Desktop guard resolves existing aliases. Never follow a final link when creating a file.
      if (dest !== target) throw veraError("DENIED");
      await writeNew(dest, content, validate);
    },
  });
}
