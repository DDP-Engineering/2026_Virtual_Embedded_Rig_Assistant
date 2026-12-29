import type { ElectronApplication } from "@playwright/test";

export async function installNetworkGuard(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electron, session }) => {
    const attempts: string[] = [];
    Object.assign(globalThis, { veraTestOutbound: attempts });
    const local = (host: string) =>
      host === "localhost" || host === "::1" || host === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(host);
    const outside = (url: URL) =>
      ["http:", "https:", "ws:", "wss:"].includes(url.protocol) && !local(url.hostname);
    const watch = (watched: Electron.Session) =>
      watched.webRequest.onBeforeRequest((details, callback) => {
        const blocked = outside(new URL(details.url));
        if (blocked) attempts.push(details.url);
        callback({ cancel: blocked });
      });
    watch(session.defaultSession);
    // The main process sends its own requests through sessions it creates when it needs them.
    electron.on("session-created", watch);
    // And the sessions of its network function (main/system-network.ts) that exist already: a service
    // that took `fetch` before this guard replaced it still sends through them.
    for (let index = 0; index < 4; index++)
      watch(session.fromPartition(`vera-network-${index}`, { cache: false }));
    // Its fetch is refused here as well, for a session that exists already.
    const send = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (outside(url)) {
        attempts.push(url.href);
        throw new TypeError("fetch failed", {
          cause: Error("Non-loopback connection blocked by VERA test guard"),
        });
      }
      return send(input, init);
    };
    const { Socket } = process.getBuiltinModule("node:net");
    const connect = Socket.prototype.connect;
    Socket.prototype.connect = function (this: import("node:net").Socket, ...args: unknown[]) {
      const first: unknown = Array.isArray(args[0]) ? args[0][0] : args[0];
      const options =
        first && typeof first === "object" ? (first as { host?: string; port?: number | string }) : undefined;
      const port =
        options?.port ??
        (typeof first === "number" || (typeof first === "string" && /^\d+$/.test(first)) ? first : undefined);
      const host = options?.host ?? (typeof args[1] === "string" ? args[1] : "localhost");
      if (port !== undefined && !local(host)) {
        attempts.push(`node://${host}:${port}`);
        throw new Error("Non-loopback connection blocked by VERA test guard");
      }
      return Reflect.apply(connect, this, args);
    } as typeof connect;
  });
}

export async function outboundAttempts(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => Reflect.get(globalThis, "veraTestOutbound") as string[]);
}
