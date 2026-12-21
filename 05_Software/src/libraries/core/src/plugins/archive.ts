import { createReadStream, existsSync } from "node:fs";
import { type FileHandle, lstat, mkdir, open, readdir, readlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep, win32 } from "node:path";
import { isPluginRelativePath } from "@vera/shared";
import { Unzip, type UnzipFile, UnzipInflate } from "fflate";
import type { ProcessHost } from "../ports.js";
import { hostVariable } from "./process-tree.js";

export class ArchiveError extends Error {
  override name = "ArchiveError";
}

function escapes(path: string): boolean {
  return (
    !path ||
    path.startsWith("/") ||
    /^[a-z]:/i.test(path) ||
    /\p{Cc}/u.test(path) ||
    path.split("/").some((part) => part === "" || part === "." || part === "..")
  );
}

const ZIP_LIMITS = { bytes: 16 * 1024 ** 3, entries: 1_000_000 };

export async function extractZip(
  file: string,
  target: string,
  signal?: AbortSignal,
  limits = ZIP_LIMITS,
  windows = process.platform === "win32",
): Promise<void> {
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  const handles = new Set<FileHandle>();
  let failure: unknown;
  let entries = 0;
  let bytes = 0;
  let pending: Promise<void> = Promise.resolve();
  const fail = (error: unknown) => {
    failure ??=
      error instanceof ArchiveError
        ? error
        : new ArchiveError("The zip archive cannot be read.", { cause: error });
  };
  const chain = (task: () => Promise<void>) => {
    pending = pending.then(() => (failure ? undefined : task())).catch(fail);
  };
  unzip.onfile = (entry: UnzipFile) => {
    const name = entry.name.replaceAll("\\", "/");
    const folder = name.endsWith("/");
    const path = folder ? name.slice(0, -1) : name;
    if (escapes(path)) {
      fail(new ArchiveError(`The zip entry ${JSON.stringify(entry.name)} leaves its folder.`));
      return;
    }
    if (windows && !isPluginRelativePath(path)) {
      fail(
        new ArchiveError(
          `The zip entry ${JSON.stringify(entry.name)} has a name Windows cannot hold (a device name such as AUX, CON or NUL, a trailing dot or space, or a reserved character).`,
        ),
      );
      return;
    }
    if (++entries > limits.entries) {
      fail(new ArchiveError("The zip archive holds too many entries."));
      return;
    }
    const destination = join(target, ...path.split("/"));
    if (folder) {
      chain(async () => {
        await mkdir(destination, { recursive: true });
      });
      return;
    }
    let handle: Promise<FileHandle> | undefined;
    entry.ondata = (error, data, final) => {
      if (error) {
        fail(error);
        return;
      }
      bytes += data.length;
      if (bytes > limits.bytes) {
        fail(new ArchiveError("The zip archive is too large when extracted."));
        return;
      }
      chain(async () => {
        handle ??= mkdir(dirname(destination), { recursive: true }).then(async () => {
          const opened = await open(destination, "wx");
          handles.add(opened);
          return opened;
        });
        const opened = await handle;
        if (data.length) await opened.write(data);
        if (final) {
          handles.delete(opened);
          await opened.close();
        }
      });
    };
    entry.start();
  };
  try {
    for await (const chunk of createReadStream(file)) {
      signal?.throwIfAborted();
      try {
        unzip.push(chunk as Uint8Array);
      } catch (error) {
        fail(error);
      }
      await pending;
      if (failure) throw failure;
    }
    try {
      unzip.push(new Uint8Array(), true);
    } catch (error) {
      fail(error);
    }
    await pending;
    if (failure) throw failure;
    if (!entries) throw new ArchiveError("The zip archive holds no entries.");
  } finally {
    for (const handle of handles) await handle.close().catch(() => {});
  }
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!isAbsolute(rel) && rel.split(sep)[0] !== "..");
}

export async function checkTree(root: string): Promise<void> {
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder)) {
      const path = join(folder, entry);
      const info = await lstat(path);
      if (info.isSymbolicLink()) {
        const target = (await readlink(path)).replace(/^\\\\\?\\/, "");
        if (!inside(root, resolve(dirname(path), target)))
          throw new ArchiveError(`The archive link ${entry} points outside its folder.`);
      } else if (info.isDirectory()) await walk(path);
      else if (!info.isFile()) throw new ArchiveError(`The archive entry ${entry} is not a file.`);
    }
  };
  await walk(root);
}

export function bsdtarSkipsOnly(output: string): boolean {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    lines.some((line) => line.includes("Archive entry has empty or unreadable filename")) &&
    lines.every((line) =>
      /^tar(?:\.exe)?: (?:Archive entry has empty or unreadable filename \.\.\. skipping|Error exit delayed from previous errors)\.?$/.test(
        line,
      ),
    )
  );
}

export function tarCommand(
  host: Pick<ProcessHost, "platform" | "env">,
  file: string,
  target: string,
  exists: (path: string) => boolean = existsSync,
): { executable: string; args: string[] } {
  const executable =
    host.platform === "win32"
      ? win32.join(hostVariable(host as ProcessHost, "SystemRoot") ?? "C:\\Windows", "System32", "tar.exe")
      : exists("/usr/bin/tar")
        ? "/usr/bin/tar"
        : "/bin/tar";
  return { executable, args: ["-x", "-f", file, "-C", target] };
}
