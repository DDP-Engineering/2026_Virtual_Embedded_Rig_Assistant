import { connectDownload, type DownloadTransferPorts, transferFile } from "@vera/core";
import { type Session, session } from "electron";

/**
 * Anonymous in-memory Chromium sessions with a direct connection fetch HTTPS, so Chromium verifies TLS with the
 * operating system's certificate store and resolves the host itself, public or on the local network. A session is
 * reused only after its connections are closed. Core owns redirects, the URL's Basic authentication,
 * MIME/signature/size limits and the total deadline; HTTP uses core's Node connector.
 */
export function createDesktopDownloadTransfer(): typeof transferFile {
  const idle: Session[] = [];
  let number = 0;
  return async (source, signal, ports) => {
    signal.throwIfAborted();
    const client = idle.pop() ?? session.fromPartition(`vera-web-download-${++number}`, { cache: false });
    try {
      // A new partition follows the system proxy; a download goes to the host directly.
      await client.setProxy({ mode: "direct" });
      const connect: NonNullable<DownloadTransferPorts["connect"]> = async (url, headers, caller) => {
        if (url.protocol === "http:") return connectDownload(url, headers, caller);
        const controller = new AbortController();
        const response = await client.fetch(url.href, {
          method: "GET",
          headers,
          credentials: "omit",
          redirect: "manual",
          cache: "no-store",
          signal: AbortSignal.any([caller, controller.signal]),
        });
        const reader = response.body?.getReader();
        return {
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: (async function* () {
            if (!reader) return;
            while (true) {
              const next = await reader.read();
              if (next.done) return;
              yield next.value;
            }
          })(),
          close() {
            controller.abort();
            void reader?.cancel().catch(() => {});
          },
        };
      };
      // The approved size and the time limit travel with the request (REQ-FUNC-17f34e4b).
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
