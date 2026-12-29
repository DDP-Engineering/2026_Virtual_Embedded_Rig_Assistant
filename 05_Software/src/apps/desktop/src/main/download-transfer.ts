import {
  connectDownload,
  type DownloadHttpResponse,
  type DownloadRequestHeaders,
  type DownloadTransferPorts,
  transferFile,
} from "@vera/core";
import { net, type Session, session } from "electron";

/** Sends one request through Chromium and hands a redirect back to core instead of following it. */
function connectChromium(
  client: Session,
  url: URL,
  headers: DownloadRequestHeaders,
  caller: AbortSignal,
): Promise<DownloadHttpResponse> {
  return new Promise((resolve, reject) => {
    caller.throwIfAborted();
    const request = net.request({
      session: client,
      url: url.href,
      method: "GET",
      credentials: "omit",
      redirect: "manual",
      cache: "no-store",
    });
    for (const [name, value] of Object.entries(headers)) request.setHeader(name, value);
    const stop = () => {
      request.abort();
      reject(caller.reason);
    };
    const close = () => {
      caller.removeEventListener("abort", stop);
      request.abort();
    };
    caller.addEventListener("abort", stop, { once: true });
    request.on("redirect", (status, _method, location) => {
      resolve({ status, headers: { location }, body: (async function* () {})(), close });
      request.abort();
    });
    request.on("response", (response) => {
      // Chromium has decoded an encoded body, so the stated length no longer counts its bytes.
      const { "content-length": length, ...decoded } = response.headers;
      resolve({
        status: response.statusCode,
        headers: response.headers["content-encoding"] ? decoded : { ...decoded, "content-length": length },
        body: response as unknown as AsyncIterable<Uint8Array>,
        close,
      });
    });
    request.on("error", reject);
    request.end();
  });
}

export function createDesktopDownloadTransfer(): typeof transferFile {
  const idle: Session[] = [];
  let number = 0;
  return async (source, signal, ports) => {
    signal.throwIfAborted();
    const client = idle.pop() ?? session.fromPartition(`vera-web-download-${++number}`, { cache: false });
    try {
      await client.setProxy({ mode: "system" });
      const connect: NonNullable<DownloadTransferPorts["connect"]> = (url, headers, caller) =>
        url.protocol === "http:"
          ? connectDownload(url, headers, caller)
          : connectChromium(client, url, headers, caller);
      return await transferFile(source, signal, {
        write: ports.write,
        connect,
        ...(ports.maxBytes === undefined ? {} : { maxBytes: ports.maxBytes }),
        ...(ports.deadlineMs === undefined ? {} : { deadlineMs: ports.deadlineMs }),
      });
    } finally {
      await client.closeAllConnections();
      idle.push(client);
    }
  };
}
