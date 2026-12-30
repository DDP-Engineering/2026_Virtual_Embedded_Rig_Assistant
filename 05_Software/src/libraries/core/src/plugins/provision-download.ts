import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { acquireGuard } from "../workbench/guard.js";

export const DOWNLOAD_LIMIT = 2 * 1024 ** 3;
/** How long an unfinished download is kept. */
export const PARTIAL_AGE = 7 * 24 * 60 * 60_000;
export const partialArchiveName = /^resume-[0-9a-f]{64}\.part$/;

export type DependencyFetch = (
  url: string,
  init: { signal?: AbortSignal | undefined; headers?: Record<string, string> },
) => Promise<Response>;

type Entry = { url: string; sha256: string; bytes?: number | undefined };
type Failure = "download" | "server" | "sha256";
interface DownloadOptions {
  /** Folder of the unfinished download; by default the parent of the destination's folder. */
  partials?: string;
  /** Called with the bytes written so far, first with those of the unfinished download. */
  progress?: (received: number) => void;
}

export const diskFull = (error: unknown) =>
  ["ENOSPC", "EDQUOT"].includes((error as NodeJS.ErrnoException | undefined)?.code ?? "");

export async function prunePartialArchive(path: string): Promise<void> {
  const info = await lstat(path).catch(() => undefined);
  if (!info?.isFile() || info.mtimeMs >= Date.now() - PARTIAL_AGE) return;
  const canonical = join(await realpath(dirname(path)), basename(path));
  const release = await acquireGuard(canonical);
  if (!release) return;
  try {
    const current = await lstat(canonical).catch(() => undefined);
    if (current?.isFile() && current.mtimeMs < Date.now() - PARTIAL_AGE) await rm(canonical, { force: true });
  } finally {
    await release();
  }
}

async function* chunks(body: ReadableStream<Uint8Array>, signal?: AbortSignal) {
  const reader = body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) return;
      yield value;
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    cancel();
  }
}

function identityEncoded(response: Response): boolean {
  const encoding = response.headers.get("content-encoding");
  return encoding === null || encoding.toLowerCase() === "identity";
}

function rangeTotal(response: Response, offset: number, entry: Entry): number | undefined {
  if (!identityEncoded(response)) return undefined;
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(response.headers.get("content-range") ?? "");
  if (!range) return undefined;
  const total = Number(range[3]);
  const length = response.headers.get("content-length");
  if (
    Number(range[1]) !== offset ||
    Number(range[2]) !== total - 1 ||
    !Number.isSafeInteger(total) ||
    total <= offset ||
    total > DOWNLOAD_LIMIT ||
    (entry.bytes !== undefined && total !== entry.bytes) ||
    (length !== null && Number(length) !== total - offset)
  )
    return undefined;
  return total;
}

async function spool(
  response: Response,
  entry: Entry,
  destination: string,
  partial: string,
  offset: number,
  expected: number | undefined,
  signal: AbortSignal | undefined,
  progress: DownloadOptions["progress"],
): Promise<Failure | undefined> {
  const length = response.headers.get("content-length");
  if (!response.body || Number(length) > DOWNLOAD_LIMIT) {
    await response.body?.cancel().catch(() => {});
    return "download";
  }
  const ranges = response.headers.get("accept-ranges")?.toLowerCase();
  const identity = identityEncoded(response);
  const resumable =
    offset > 0 || (identity && (ranges === "bytes" || (ranges !== "none" && length !== null)));
  const path = resumable ? partial : destination;
  const contentLength = identity && length !== null ? Number(length) : undefined;
  const totalBytes = expected ?? entry.bytes ?? contentLength;
  const hash = createHash("sha256");
  let written = 0;
  let keep = false;
  try {
    const seen = offset > 0 ? await lstat(path) : undefined;
    if (seen && (!seen.isFile() || seen.nlink !== 1 || seen.size !== offset)) return "download";
    const handle = await open(
      path,
      offset > 0
        ? constants.O_RDWR | constants.O_APPEND | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
        : "wx",
      0o600,
    );
    try {
      if (seen) {
        const info = await handle.stat();
        if (
          !info.isFile() ||
          info.nlink !== 1 ||
          info.size !== offset ||
          info.dev !== seen.dev ||
          info.ino !== seen.ino
        )
          return "download";
        try {
          for await (const chunk of handle.createReadStream({
            autoClose: false,
            start: 0,
            end: offset - 1,
          })) {
            signal?.throwIfAborted();
            hash.update(chunk as Uint8Array);
          }
        } catch (error) {
          keep = signal?.aborted === true;
          throw error;
        }
        written = offset;
      }
      progress?.(written);
      try {
        for await (const chunk of chunks(response.body, signal)) {
          const end = written + chunk.length;
          if (entry.bytes !== undefined && end > entry.bytes) return "sha256";
          if (end > DOWNLOAD_LIMIT || (totalBytes !== undefined && end > totalBytes)) return "download";
          await handle.writeFile(chunk);
          written = end;
          hash.update(chunk);
          progress?.(written);
        }
      } catch (error) {
        keep = resumable && written > 0 && !diskFull(error);
        if (signal?.aborted) throw signal.reason;
        if ((error as Error | undefined)?.name === "AbortError" || diskFull(error)) throw error;
        return "download";
      }
    } finally {
      await handle.close();
    }
    if (totalBytes !== undefined && written < totalBytes) {
      keep = resumable && written > 0;
      return "download";
    }
    if (hash.digest("hex") !== entry.sha256) return "sha256";
    signal?.throwIfAborted();
    if (resumable) await rename(partial, destination);
    return undefined;
  } finally {
    if (resumable && !keep) await rm(partial, { force: true });
    void response.body.cancel().catch(() => {});
  }
}

export const partialArchive = (folder: string, sha256: string) => join(folder, `resume-${sha256}.part`);

/** Downloads a pinned file, continuing an earlier unfinished download of it. */
export async function fetchDependencyArchive(
  entry: Entry,
  destination: string,
  fetch: DependencyFetch,
  signal?: AbortSignal,
  { partials = join(dirname(destination), ".."), progress }: DownloadOptions = {},
): Promise<Failure | undefined> {
  const partial = partialArchive(await realpath(partials), entry.sha256);
  signal?.throwIfAborted();
  let release = await acquireGuard(partial);
  while (!release) {
    await wait(50, undefined, { signal });
    release = await acquireGuard(partial);
  }
  try {
    const info = await lstat(partial).catch(() => undefined);
    let offset = 0;
    if (info) {
      if (
        info.isFile() &&
        info.nlink === 1 &&
        info.mtimeMs >= Date.now() - PARTIAL_AGE &&
        info.size > 0 &&
        info.size < Math.min(entry.bytes ?? DOWNLOAD_LIMIT, DOWNLOAD_LIMIT)
      )
        offset = info.size;
      else await rm(partial, { force: true });
    }
    progress?.(offset);
    const get = async (start: number) => {
      signal?.throwIfAborted();
      try {
        return await fetch(entry.url, {
          signal,
          headers: { "accept-encoding": "identity", ...(start > 0 && { range: `bytes=${start}-` }) },
        });
      } catch (error) {
        signal?.throwIfAborted();
        if ((error as Error | undefined)?.name === "AbortError" || diskFull(error)) throw error;
        return undefined;
      }
    };
    let response = await get(offset);
    if (offset && response?.status === 206) {
      const total = rangeTotal(response, offset, entry);
      if (total !== undefined) {
        const result = await spool(response, entry, destination, partial, offset, total, signal, progress);
        if (result !== "sha256") return result;
      } else await response.body?.cancel().catch(() => {});
      await rm(partial, { force: true });
      response = await get(0);
    } else if (offset && response?.status === 416) {
      await response.body?.cancel().catch(() => {});
      await rm(partial, { force: true });
      response = await get(0);
    }
    if (response?.status !== 200) {
      await response?.body?.cancel().catch(() => {});
      return response ? "server" : "download";
    }
    if (offset) await rm(partial, { force: true });
    return await spool(response, entry, destination, partial, 0, undefined, signal, progress);
  } finally {
    await release();
  }
}
