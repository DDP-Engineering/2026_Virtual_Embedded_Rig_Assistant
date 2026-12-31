// Runs in a real Electron main process: Desktop's network function behind a local forwarding proxy.
// Prints one line, "RESULT <json>", that tests/integration/system-network.test.ts asserts on.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { app, session } from "electron";
import { createSystemFetch, SYSTEM_SESSIONS } from "../../src/apps/desktop/src/main/system-fetch.js";
import { chromiumNetwork } from "../../src/apps/desktop/src/main/system-network.js";

app.disableHardwareAcceleration();
const results: Record<string, unknown> = {};
const seen: { url: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
let streamsClosed = 0;

/** Stands for any server on the network; the proxy below is the only way to it. */
const origin = http.createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => {
    body += chunk;
  });
  request.on("end", () => {
    seen.push({ url: request.url ?? "", headers: request.headers, body });
    switch (request.url) {
      case "/stream": {
        response.setHeader("content-type", "text/event-stream");
        let count = 0;
        const timer = setInterval(() => response.write(`data: ${count++}\n\n`), 100);
        response.on("close", () => {
          clearInterval(timer);
          streamsClosed++;
        });
        return;
      }
      case "/hang":
        return;
      case "/redirect":
        response.writeHead(302, { location: "/final" }).end();
        return;
      case "/cookie":
        response.writeHead(200, { "set-cookie": "sid=1; Path=/" }).end("ok");
        return;
      case "/cached":
        response.writeHead(200, { "cache-control": "public, max-age=3600" }).end(`reply ${seen.length}`);
        return;
      default:
        response.end(JSON.stringify({ received: body.length }));
    }
  });
});
const proxied: string[] = [];
const proxy = http.createServer((request, response) => {
  proxied.push(request.url ?? "");
  const forward = http.request(
    {
      host: "127.0.0.1",
      port: (origin.address() as AddressInfo).port,
      path: new URL(request.url ?? "").pathname,
      method: request.method,
      headers: request.headers,
      agent: false,
    },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    },
  );
  forward.on("error", () => response.destroy());
  response.on("close", () => forward.destroy());
  request.pipe(forward);
});
const listen = (server: http.Server) =>
  new Promise<number>((done) =>
    server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)),
  );
/** Waits until the server saw that many streams closed; a stream that stays open is reported as such. */
async function closedSince(before: number, expected: number) {
  for (let wait = 0; wait < 100 && streamsClosed - before < expected; wait++)
    await new Promise((done) => setTimeout(done, 50));
  return streamsClosed - before;
}
// Chromium has no session before the app is ready.
const partitions = () =>
  Array.from({ length: SYSTEM_SESSIONS }, (_, index) => session.fromPartition(`vera-network-${index}`));
const failure = (error: unknown) => {
  const { name, message, cause } = error as Error & { cause?: Error };
  return { type: (error as Error).constructor.name, name, message, cause: cause?.message };
};
async function step(name: string, run: () => Promise<unknown>) {
  results[name] = await run().catch(failure);
}

void (async () => {
  const originPort = await listen(origin);
  const proxyPort = await listen(proxy);
  // These switches stand for the system's proxy settings, which a session also knows before its first
  // request; model.test resolves nowhere.
  app.commandLine.appendSwitch("proxy-server", `http://127.0.0.1:${proxyPort}`);
  app.commandLine.appendSwitch("proxy-bypass-list", "localhost");
  const systemFetch = createSystemFetch(chromiumNetwork());
  // Sent before the app is ready, with the header the provider library adds and Chromium refuses.
  const early = systemFetch("http://model.test/v1/chat", {
    method: "POST",
    body: '{"a":1}',
    headers: { "content-length": "7", "content-type": "application/json", authorization: "Bearer test" },
  });
  await app.whenReady();

  await step("early", async () => (await early).json());
  results.earlyHeaders = seen.at(-1)?.headers;
  results.earlyProxied = proxied.at(-1);
  await step("loopback", async () => {
    const before = proxied.length;
    await (await systemFetch(`http://localhost:${originPort}/direct`)).text();
    return { proxied: proxied.length - before, reached: seen.at(-1)?.url };
  });
  await step("stream", async () => {
    const response = await systemFetch("http://model.test/stream");
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    // The server never ends this reply, so every piece read here arrived while it was still open.
    let pieces = 0;
    while (pieces < 3) if (!(await reader.read()).done) pieces++;
    const closedBefore = streamsClosed;
    await reader.cancel();
    return { pieces, closed: await closedSince(closedBefore, 1) };
  });
  await step("stop", async () => {
    const stop = new AbortController();
    const response = await systemFetch("http://model.test/stream", { signal: stop.signal });
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    await reader.read();
    const closedBefore = streamsClosed;
    stop.abort(new Error("user stopped"));
    const read = await reader.read().catch((error: Error) => error.message);
    return { read, closed: await closedSince(closedBefore, 1) };
  });
  await step("timeout", () => systemFetch("http://model.test/hang", { signal: AbortSignal.timeout(300) }));
  await step("manualStop", async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(new Error("user stopped")), 300);
    const started = Date.now();
    const outcome = await systemFetch("http://model.test/hang", {
      redirect: "manual",
      signal: stop.signal,
    }).then(
      () => "answered",
      (error: Error) => error.message,
    );
    return { outcome, ended: Date.now() - started < 5000 };
  });
  await step("concurrent", async () => {
    // More streams to one host than one Chromium session opens connections.
    const closedBefore = streamsClosed;
    const limit = AbortSignal.timeout(10_000);
    const readers = await Promise.all(
      Array.from({ length: 12 }, async () => {
        const response = await systemFetch("http://model.test/stream", { signal: limit });
        const reader = (response.body as ReadableStream<Uint8Array>).getReader();
        await reader.read();
        return reader;
      }),
    );
    for (const reader of readers) await reader.cancel();
    return { streaming: readers.length, closed: await closedSince(closedBefore, 12) };
  });
  await step("afterStops", async () => (await systemFetch("http://model.test/next")).json());
  await step("redirectError", () => systemFetch("http://model.test/redirect", { redirect: "error" }));
  await step("redirectManual", async () => {
    const response = await systemFetch("http://model.test/redirect", { redirect: "manual" });
    return { status: response.status, location: response.headers.get("location") };
  });
  await step("manualReply", async () => {
    const response = await systemFetch("http://model.test/file", {
      redirect: "manual",
      headers: { range: "bytes=0-" },
    });
    return { status: response.status, body: await response.json(), range: seen.at(-1)?.headers.range };
  });
  await step("cookie", async () => {
    await (await systemFetch("http://model.test/cookie")).text();
    await (await systemFetch("http://model.test/after-cookie")).text();
    return {
      sent: seen.at(-1)?.headers.cookie ?? null,
      stored: (await Promise.all(partitions().map((partition) => partition.cookies.get({})))).flat().length,
    };
  });
  await step("cache", async () => {
    const first = await (await systemFetch("http://model.test/cached")).text();
    const second = await (await systemFetch("http://model.test/cached")).text();
    return first !== second;
  });
  console.log(`RESULT ${JSON.stringify(results)}`);
  app.exit(0);
})();
