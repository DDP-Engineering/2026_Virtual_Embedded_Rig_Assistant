import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, realpath, unlink } from "node:fs/promises";
import { basename, join, posix } from "node:path";
import {
  type ComposerImage,
  type ComposerImageSource,
  composerRasterFormat,
  DEFAULT_IMAGE_FILE_BYTES,
  MAX_IMAGE_FILE_BYTES,
  sessionIdSchema,
  veraError,
  veraErrorSchema,
} from "@vera/shared";
import { FileReadLimitError, readGuardedFile } from "../tools/files.js";
import { PathGuard } from "../workbench/path-guard.js";

/** Characters of the random ID that starts the name of every stored image. */
const idLength = 36;
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

async function guardPath(guard: PathGuard, path: string) {
  try {
    return await guard.resolve(path);
  } catch (error) {
    if (veraErrorSchema.safeParse(error).success) throw error;
    throw veraError("DENIED");
  }
}

async function importDirectory(guard: PathGuard, sessionId: string) {
  let relative = ".vera";
  for (const segment of ["attachments", sessionId]) {
    relative += `/${segment}`;
    const directory = join(guard.root, relative);
    const target = await guardPath(guard, relative);
    if (target.absolute !== directory) throw veraError("DENIED");
    guard.assertAuthorized();
    await mkdir(directory, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    if (!(await lstat(directory)).isDirectory() || (await guardPath(guard, relative)).absolute !== directory)
      throw veraError("DENIED");
  }
  return relative;
}

async function storeOriginal(guard: PathGuard, sessionId: string, name: string, bytes: Buffer) {
  const directory = await importDirectory(guard, sessionId);
  const path = `${directory}/${name}`;
  const destination = join(guard.root, path);
  if ((await guardPath(guard, path)).absolute !== destination) throw veraError("DENIED");
  guard.assertAuthorized();
  const handle = await open(destination, "wx", 0o600);
  let identity: Awaited<ReturnType<typeof handle.stat>> | undefined;
  let completed = false;
  const isDestination = async () => {
    if (!identity || (await realpath(destination)) !== destination) return false;
    const entry = await lstat(destination);
    return entry.isFile() && entry.dev === identity.dev && entry.ino === identity.ino;
  };
  try {
    identity = await handle.stat();
    if ((await guardPath(guard, path)).absolute !== destination || !(await isDestination()))
      throw veraError("DENIED");
    guard.assertAuthorized();
    await handle.writeFile(bytes);
    await handle.close();
    if ((await guardPath(guard, path)).absolute !== destination || !(await isDestination()))
      throw veraError("DENIED");
    completed = true;
    return path;
  } finally {
    await handle.close().catch(() => {});
    if (!completed && (await isDestination().catch(() => false))) await unlink(destination).catch(() => {});
  }
}

const attachmentGuard = (root: string, managedRoots: readonly string[] | undefined, authorize: () => void) =>
  PathGuard.create(root, root, "workbench", authorize, managedRoots, [], { allowSessionAttachments: true });

/** Copies the pasted images whose file name starts with one of `ids`. A missing file is skipped. */
export async function copySessionImages(
  root: string,
  from: string,
  to: string,
  ids: ReadonlySet<string>,
  managedRoots: readonly string[] | undefined,
  authorize: () => void,
): Promise<void> {
  if (!ids.size) return;
  const skipMissing = (error: unknown) => {
    if (!missing(error)) throw error;
  };
  const guard = await attachmentGuard(root, managedRoots, authorize);
  const folder = `.vera/attachments/${from}`;
  const names = (await readdir((await guardPath(guard, folder)).absolute).catch(skipMissing)) ?? [];
  const { signal } = new AbortController();
  for (const name of names.filter((name) => ids.has(name.slice(0, idLength)))) {
    const file = await readGuardedFile(guard, `${folder}/${name}`, MAX_IMAGE_FILE_BYTES, signal).catch(
      skipMissing,
    );
    if (file) await storeOriginal(guard, to, name, file.bytes);
  }
}

export async function rasterThumbnail(
  bytes: Buffer,
  format: NonNullable<ReturnType<typeof composerRasterFormat>>,
) {
  const { default: sharp } = await import("sharp");
  try {
    const image = sharp(bytes, { failOn: "warning" });
    if ((await image.metadata()).format !== format) throw veraError("IMAGE_FORMAT");
    return (
      await image.autoOrient().resize(128, 128, { fit: "inside", withoutEnlargement: true }).png().toBuffer()
    ).toString("base64");
  } catch {
    throw veraError("IMAGE_FORMAT");
  }
}

export async function attachComposerImage(
  root: string,
  sessionId: string,
  source: ComposerImageSource,
  managedRoots: readonly string[] | undefined,
  authorize: () => void,
  maxBytes = DEFAULT_IMAGE_FILE_BYTES,
): Promise<ComposerImage> {
  if (!sessionIdSchema.safeParse(sessionId).success) throw veraError("INVALID");
  authorize();
  let guard: PathGuard;
  try {
    guard = await attachmentGuard(root, managedRoots, authorize);
  } catch (error) {
    if (veraErrorSchema.safeParse(error).success) throw error;
    throw veraError("DENIED");
  }
  if ("path" in source) {
    let bytes: Buffer;
    try {
      ({ bytes } = await readGuardedFile(guard, source.path, maxBytes, new AbortController().signal));
    } catch (error) {
      if (veraErrorSchema.safeParse(error).success) throw error;
      if (error instanceof FileReadLimitError)
        throw { ...veraError("IMAGE_TOO_LARGE"), params: { maxMB: maxBytes / (1024 * 1024) } };
      if (missing(error)) throw veraError("NOT_FOUND");
      throw veraError("DENIED");
    }
    const path = posix.normalize(source.path.replaceAll("\\", "/"));
    const format = composerRasterFormat(path, bytes, true);
    if (!format) throw veraError("IMAGE_FORMAT");
    const thumbnail = await rasterThumbnail(bytes, format);
    authorize();
    return { path, name: posix.basename(path), thumbnail };
  }

  const bytes = Buffer.from(source.data, "base64");
  if (bytes.length > maxBytes)
    throw { ...veraError("IMAGE_TOO_LARGE"), params: { maxMB: maxBytes / (1024 * 1024) } };
  const format = composerRasterFormat(source.name, bytes, false);
  if (!format) throw veraError("IMAGE_FORMAT");
  const thumbnail = await rasterThumbnail(bytes, format);
  const extension = format === "jpeg" ? "jpg" : format;
  const stem = basename(source.name)
    .replace(/\.[^.]+$/, "")
    .replace(/[^\p{L}\p{N} _-]/gu, "_")
    .trim();
  const safeStem = [...stem].slice(0, 48).join("");
  const name = `${safeStem || "image"}.${extension}`;
  const path = await storeOriginal(guard, sessionId, `${randomUUID()}-${name}`, bytes);
  return { path, name, thumbnail };
}
