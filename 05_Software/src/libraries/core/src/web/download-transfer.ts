// REQ-FUNC-933f607c, REQ-SEC-740f01ff, REQ-REL-45112294
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { advancedSettings, DOWNLOAD_MAX_BYTES } from "@vera/shared";
import { webUrl } from "./provider.js";

/** The default Download time limit; also the PDF extraction base deadline, which ADV-04 owns. */
export const DOWNLOAD_DEADLINE_MS = advancedSettings.downloadTimeout.default * 1000;
const DEFAULT_MAX_BYTES = advancedSettings.downloadMB.default * 1024 * 1024;
const MAX_DEADLINE_MS = advancedSettings.downloadTimeout.max * 1000;
const headers = { Accept: "*/*", "Accept-Encoding": "identity", "User-Agent": "VERA" } as const;
export type DownloadRequestHeaders = Readonly<Record<string, string>>;
export interface DownloadHttpResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array>;
  close(): void;
}
export interface DownloadTransferPorts {
  /** Backpressure keeps at most the current body chunk in use by the download. */
  write(chunk: Uint8Array, signal: AbortSignal): Promise<void>;
  /**
   * One GET of a hop. The URL carries no user name or password; they arrive as the Authorization header. The
   * connector resolves the host itself, public or on the local network.
   */
  connect?(
    url: URL,
    requestHeaders: DownloadRequestHeaders,
    signal: AbortSignal,
  ): Promise<DownloadHttpResponse>;
  /**
   * The approved request's budget (REQ-FUNC-17f34e4b, REQ-FUNC-dfe84577); the defaults are the settings'
   * defaults and no caller can exceed the settings' largest values.
   */
  maxBytes?: number;
  deadlineMs?: number;
}
/**
 * Node's own resolution and address selection: `autoSelectFamily` (on by default) tries each address of a host,
 * so a network that announces IPv6 without routing it still reaches the IPv4 address.
 */
export const connectDownload: NonNullable<DownloadTransferPorts["connect"]> = (url, requestHeaders, signal) =>
  new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      { method: "GET", headers: requestHeaders, agent: false, signal },
      (response) =>
        resolve({
          status: response.statusCode ?? 0,
          headers: response.headers,
          body: response,
          close: () => response.destroy(),
        }),
    );
    request.on("error", reject);
    request.end();
  });

/** A hop's URL without its user information, and the Basic authentication that carries it. */
function withoutUserInfo(url: URL): { target: URL; requestHeaders: DownloadRequestHeaders } {
  if (!url.username && !url.password) return { target: url, requestHeaders: headers };
  const target = new URL(url.href);
  target.username = "";
  target.password = "";
  const user = `${decoded(url.username)}:${decoded(url.password)}`;
  return {
    target,
    requestHeaders: { ...headers, Authorization: `Basic ${Buffer.from(user, "utf8").toString("base64")}` },
  };
}
function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * No provider client, cookie jar, stored credential or ambient proxy participates in this transport; the only
 * credentials sent are the user name and password written in the URL, to that URL's origin (REQ-SEC-740f01ff).
 */
export async function transferFile(source: string, caller: AbortSignal, ports: DownloadTransferPorts) {
  const maxBytes = Math.min(ports.maxBytes ?? DEFAULT_MAX_BYTES, DOWNLOAD_MAX_BYTES);
  const deadlineMs = Math.min(ports.deadlineMs ?? DOWNLOAD_DEADLINE_MS, MAX_DEADLINE_MS);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isFinite(deadlineMs) || deadlineMs < 1)
    throw Error("Invalid Download budget.");
  const signal = AbortSignal.any([caller, AbortSignal.timeout(deadlineMs)]);
  const connect = ports.connect ?? connectDownload;
  let url = new URL(webUrl(source, true));
  for (let redirects = 0; redirects <= 5; redirects++) {
    signal.throwIfAborted();
    const { target, requestHeaders } = withoutUserInfo(url);
    const response = await cancellable(connect(target, requestHeaders, signal), signal, (late) =>
      late.close(),
    );
    try {
      signal.throwIfAborted();
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.location;
        if (redirects === 5 || typeof location !== "string") throw Error("Download redirect limit exceeded.");
        // A relative Location inherits the user information already; another origin gets none of it.
        const next = new URL(webUrl(new URL(location, url).href, true));
        if (!next.username && !next.password && next.origin === url.origin) {
          next.username = url.username;
          next.password = url.password;
        }
        url = next;
        continue;
      }
      if (response.status !== 200) throw Error(`Download failed (HTTP ${response.status}).`);
      // A missing or malformed content type is a file of unknown kind, not a failed download. A reply that
      // carries a Content-Encoding although identity was asked for is stored as sent, as curl stores it.
      const contentType = response.headers["content-type"];
      const stated =
        typeof contentType === "string" ? contentType.split(";", 1)[0]?.trim().toLowerCase() : "";
      const mime =
        stated && stated.length <= 160 && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(stated)
          ? stated
          : "application/octet-stream";
      const length = response.headers["content-length"];
      if (
        length !== undefined &&
        (typeof length !== "string" || !/^\d+$/.test(length) || Number(length) > maxBytes)
      )
        throw Error("Download exceeds the size limit.");
      let bytes = 0;
      const iterator = response.body[Symbol.asyncIterator]();
      for (;;) {
        const next = await cancellable(iterator.next(), signal);
        if (next.done) break;
        const chunk = next.value;
        signal.throwIfAborted();
        bytes += chunk.byteLength;
        if (bytes > maxBytes) throw Error("Download exceeds the size limit.");
        await ports.write(chunk, signal);
      }
      signal.throwIfAborted();
      if (length !== undefined && bytes !== Number(length)) throw Error("Incomplete download.");
      return { bytes, finalUrl: url.href, mime };
    } finally {
      response.close();
    }
  }
  throw Error("Download redirect limit exceeded.");
}

function cancellable<T>(operation: Promise<T>, signal: AbortSignal, late?: (value: T) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const abort = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    void operation.then(
      (value) => {
        if (settled) {
          late?.(value);
          return;
        }
        settled = true;
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}
