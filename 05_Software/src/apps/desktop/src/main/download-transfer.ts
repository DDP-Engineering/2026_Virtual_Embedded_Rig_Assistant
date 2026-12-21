import { connectDownload, type DownloadTransferPorts, transferFile } from "@vera/core";
import { type Session, session } from "electron";

export function createDesktopDownloadTransfer(): typeof transferFile {
  const idle: Session[] = [];
  let number = 0;
  return async (source, signal, ports) => {
    signal.throwIfAborted();
    const client = idle.pop() ?? session.fromPartition(`vera-web-download-${++number}`, { cache: false });
    try {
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
