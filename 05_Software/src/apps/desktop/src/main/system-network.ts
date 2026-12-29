import { app, net, session } from "electron";
import type { ChromiumNetwork, ChromiumRequest, ChromiumSession } from "./system-fetch.js";

/**
 * The Chromium sessions for requests of the main process: the system's proxy and certificate store,
 * no cookie and no cache, and the headers Node's `fetch` sends.
 */
export function chromiumNetwork(): ChromiumNetwork {
  const sessions = new Map<number, ChromiumSession>();
  return {
    async session(index) {
      await app.whenReady();
      let opened = sessions.get(index);
      if (!opened) {
        const client = session.fromPartition(`vera-network-${index}`, { cache: false });
        client.setUserAgent("node", "*");
        opened = {
          fetch: (input, init) => client.fetch(input, init),
          // Electron types the reply as a text stream; it yields bytes.
          request: (options) => net.request({ ...options, session: client }) as unknown as ChromiumRequest,
        };
        sessions.set(index, opened);
      }
      return opened;
    },
  };
}
