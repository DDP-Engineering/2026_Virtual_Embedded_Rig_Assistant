import http from "node:http";
import https from "node:https";
import { advancedSettings, DOWNLOAD_MAX_BYTES } from "@vera/shared";
import { webUrl } from "./provider.js";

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
  write(chunk: Uint8Array, signal: AbortSignal): Promise<void>;
  connect?(
    url: URL,
    requestHeaders: DownloadRequestHeaders,
    signal: AbortSignal,
  ): Promise<DownloadHttpResponse>;
  maxBytes?: number;
  deadlineMs?: number;
}
export const connectDownload: NonNullable<DownloadTransferPorts["connect"]> = (url, requestHeaders, signal) =>
  new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    // A connection of its own, through the proxy that this process follows: vera-cli sets one at
    // start-up, and Node then gives the global agent of each protocol with a proxy the configuration.
    // Node's types declare the options of the https agent only.
    const { proxyEnv } = (client.globalAgent as https.Agent).options;
    const request = client.request(
      url,
      { method: "GET", headers: requestHeaders, agent: new client.Agent({ proxyEnv }), signal },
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
        const next = new URL(webUrl(new URL(location, url).href, true));
        if (!next.username && !next.password && next.origin === url.origin) {
          next.username = url.username;
          next.password = url.password;
        }
        url = next;
        continue;
      }
      if (response.status !== 200) throw Error(`Download failed (HTTP ${response.status}).`);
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
