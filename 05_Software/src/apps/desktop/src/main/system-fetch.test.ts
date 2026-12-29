import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { networkFailure } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { type ChromiumNetwork, type ChromiumRequest, createSystemFetch } from "./system-fetch.js";

type Sent = { input: string; init: RequestInit; session: number };
/** Chromium sessions whose `fetch` answers from `reply` and records what it was sent, and through which session. */
function scripted(reply: (sent: Sent) => Response | Promise<Response> = () => new Response("ok")) {
  const sent: Sent[] = [];
  const requests: (EventEmitter & {
    options: unknown;
    headers: Record<string, string>;
    abort: ReturnType<typeof vi.fn>;
  })[] = [];
  const session = vi.fn(async (index: number) => ({
    fetch: async (input: string, init: RequestInit) => {
      sent.push({ input, init, session: index });
      return reply({ input, init, session: index });
    },
    request: (options: unknown) => {
      const headers: Record<string, string> = {};
      const request = Object.assign(new EventEmitter(), {
        options,
        headers,
        setHeader: (name: string, value: string) => {
          headers[name] = value;
        },
        abort: vi.fn(),
        end: () => {},
      });
      requests.push(request);
      return request as unknown as ChromiumRequest;
    },
  }));
  const network: ChromiumNetwork = { session };
  return { session, sent, requests, fetch: createSystemFetch(network) };
}
const chromiumError = (name: string) => new Error(`net::${name}`);

it("sends the caller's request through Chromium without cookies, cache or the headers Chromium writes", async () => {
  const { fetch, sent, session } = scripted();
  const response = await fetch(new URL("https://api.example.test/v1/chat"), {
    method: "POST",
    body: '{"a":1}',
    headers: {
      "Content-Length": "7",
      Connection: "keep-alive",
      Host: "api.example.test",
      "Transfer-Encoding": "chunked",
      Authorization: "Bearer test",
      "Content-Type": "application/json",
    },
  });
  expect(await response.text()).toBe("ok");
  expect(session).toHaveBeenCalledExactlyOnceWith(0);
  expect(sent[0]?.input).toBe("https://api.example.test/v1/chat");
  expect(sent[0]?.init).toMatchObject({
    method: "POST",
    body: '{"a":1}',
    credentials: "omit",
    cache: "no-store",
  });
  expect(Object.fromEntries(new Headers(sent[0]?.init.headers))).toEqual({
    accept: "*/*",
    authorization: "Bearer test",
    "content-type": "application/json",
  });
});

it("keeps the caller's Accept header and takes method, headers and body from a Request", async () => {
  const { fetch, sent } = scripted();
  await fetch("https://example.test/", { headers: { accept: "application/json" } });
  expect(new Headers(sent[0]?.init.headers).get("accept")).toBe("application/json");
  await fetch(
    new Request("https://example.test/upload", { method: "PUT", body: "abc", headers: { "x-id": "7" } }),
  );
  expect(sent[1]?.input).toBe("https://example.test/upload");
  expect(sent[1]?.init.method).toBe("PUT");
  expect(new Headers(sent[1]?.init.headers).get("x-id")).toBe("7");
  expect(await new Response(sent[1]?.init.body).text()).toBe("abc");
});

it("rejects a failed request as Node's fetch does, with the Chromium error as cause", async () => {
  const refused = chromiumError("ERR_CONNECTION_REFUSED");
  const { fetch } = scripted(() => {
    throw refused;
  });
  const failure = await fetch("https://example.test/").catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(TypeError);
  expect(failure).toMatchObject({ message: "fetch failed", cause: refused });
  expect(networkFailure(failure)).toBe(true);
});

it("rejects with the caller's own reason when the caller aborted", async () => {
  const reason = new Error("user stopped");
  const before = scripted();
  await expect(before.fetch("https://example.test/", { signal: AbortSignal.abort(reason) })).rejects.toBe(
    reason,
  );
  expect(before.session).not.toHaveBeenCalled();
  expect(before.sent).toHaveLength(0);

  const stop = new AbortController();
  const during = scripted(({ init }) => {
    stop.abort(reason);
    expect(init.signal?.aborted).toBe(true);
    throw new DOMException("This operation was aborted", "AbortError");
  });
  await expect(during.fetch("https://example.test/", { signal: stop.signal })).rejects.toBe(reason);

  // Aborted while the app was not ready yet: nothing is sent.
  const early = new AbortController();
  const waiting = scripted();
  waiting.session.mockImplementationOnce(async (index) => {
    early.abort(reason);
    return waiting.session(index);
  });
  await expect(waiting.fetch("https://example.test/", { signal: early.signal })).rejects.toBe(reason);
  expect(waiting.sent).toHaveLength(0);
});

it("gives a request the session with the fewest open requests", async () => {
  const stream = () => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(1)) }));
  const { fetch, sent } = scripted(({ input }) => {
    if (input.endsWith("/fail")) throw chromiumError("ERR_CONNECTION_REFUSED");
    if (input.endsWith("/empty")) return new Response(null, { status: 204 });
    return input.endsWith("/short") ? new Response("all") : stream();
  });
  const replies = [];
  for (let request = 0; request < 5; request++) replies.push(await fetch("https://example.test/stream"));
  expect(sent.map((item) => item.session)).toEqual([0, 1, 2, 3, 0]);
  // A cancelled reply, a reply without a body, a failed request and a reply read to its end free their session.
  await replies[2]?.body?.cancel();
  await fetch("https://example.test/empty");
  await fetch("https://example.test/fail").catch(() => {});
  await (await fetch("https://example.test/short")).text();
  await fetch("https://example.test/stream");
  expect(sent.slice(5).map((item) => item.session)).toEqual([2, 2, 2, 2]);
  // The first session holds two streams and the others one each.
  await fetch("https://example.test/stream");
  expect(sent.at(-1)?.session).toBe(1);
});

it("frees a session after a short reply nobody reads and when the caller aborts", async () => {
  const { fetch, sent } = scripted(({ input }) =>
    input.endsWith("/denied")
      ? new Response("no access", { status: 401 })
      : new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(1)) })),
  );
  const turn = () => new Promise((done) => setTimeout(done));
  // One request after another uses the first session, also when the caller only looks at the status.
  for (let request = 0; request < 3; request++) {
    await fetch("https://example.test/denied");
    await turn();
  }
  await (await fetch("https://example.test/denied")).text();
  expect(sent.map((item) => item.session)).toEqual([0, 0, 0, 0]);
  // A reply with a piece that waits unread: the caller stops and leaves the body alone.
  const stop = new AbortController();
  await fetch("https://example.test/stream", { signal: stop.signal });
  stop.abort(new Error("user stopped"));
  await fetch("https://example.test/stream");
  expect(sent.slice(4).map((item) => item.session)).toEqual([0, 0]);
});

it("ends the Chromium request when the reply is cancelled", async () => {
  const { fetch, sent } = scripted(
    () => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(1)) })),
  );
  const response = await fetch("https://example.test/stream");
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  await reader.read();
  expect(sent[0]?.init.signal?.aborted).toBe(false);
  await reader.cancel();
  expect(sent[0]?.init.signal?.aborted).toBe(true);
});

it("fails a broken reply as terminated, and as the caller's reason after an abort", async () => {
  const broken = () =>
    new Response(
      new ReadableStream({
        pull() {
          throw chromiumError("ERR_CONNECTION_RESET");
        },
      }),
    );
  const lost = await (await scripted(broken).fetch("https://example.test/"))
    .text()
    .catch((error: unknown) => error);
  expect(lost).toBeInstanceOf(TypeError);
  expect(lost).toMatchObject({ message: "terminated", cause: { message: "net::ERR_CONNECTION_RESET" } });
  expect(networkFailure(lost)).toBe(true);

  const stop = new AbortController();
  const reason = new Error("user stopped");
  const response = await scripted(broken).fetch("https://example.test/", { signal: stop.signal });
  stop.abort(reason);
  await expect(response.text()).rejects.toBe(reason);
});

it("keeps status and headers of the reply, and a reply without a body", async () => {
  const { fetch } = scripted(({ input }) => {
    if (input.endsWith("/none")) return new Response(null, { status: 204 });
    return new Response("late", { status: 429, statusText: "Slow", headers: { "retry-after": "3" } });
  });
  const limited = await fetch("https://example.test/");
  expect([limited.status, limited.statusText, limited.headers.get("retry-after")]).toEqual([
    429,
    "Slow",
    "3",
  ]);
  expect(await limited.text()).toBe("late");
  const empty = await fetch("https://example.test/none");
  expect([empty.status, empty.body]).toEqual([204, null]);
});

it("returns a redirect unfollowed when the caller asks for manual redirects", async () => {
  const { fetch, requests, sent } = scripted();
  const pending = fetch("https://example.test/file", { redirect: "manual", headers: { range: "bytes=0-" } });
  await vi.waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0]?.headers).toEqual({ accept: "*/*", range: "bytes=0-" });
  expect(requests[0]?.options).toEqual({
    url: "https://example.test/file",
    method: "GET",
    redirect: "manual",
    credentials: "omit",
    cache: "no-store",
  });
  requests[0]?.emit("redirect", 302, "GET", "https://cdn.example.test/file", {
    location: ["/elsewhere"],
    "x-hop": ["1", "2"],
  });
  const redirect = await pending;
  expect([redirect.status, redirect.headers.get("location"), redirect.headers.get("x-hop")]).toEqual([
    302,
    "/elsewhere",
    "1, 2",
  ]);
  expect(requests[0]?.abort).toHaveBeenCalled();
  expect(sent).toHaveLength(0);

  const second = fetch("https://example.test/file", { redirect: "manual" });
  await vi.waitFor(() => expect(requests).toHaveLength(2));
  requests[1]?.emit(
    "response",
    Object.assign(Readable.from([Buffer.from("content")]), {
      statusCode: 200,
      statusMessage: "OK",
      headers: { "content-type": "text/plain" },
    }),
  );
  const reply = await second;
  expect([reply.status, reply.headers.get("content-type"), await reply.text()]).toEqual([
    200,
    "text/plain",
    "content",
  ]);

  const failing = fetch("https://example.test/file", { redirect: "manual" });
  await vi.waitFor(() => expect(requests).toHaveLength(3));
  requests[2]?.emit("error", chromiumError("ERR_NAME_NOT_RESOLVED"));
  await expect(failing).rejects.toMatchObject({ message: "fetch failed" });
  await expect(
    fetch("https://example.test/file", { redirect: "manual", method: "POST", body: "x" }),
  ).rejects.toThrow(TypeError);
});

it("ends an unfollowed request with the caller's reason when the caller aborts before the reply", async () => {
  const reason = new Error("user stopped");
  const { fetch, requests } = scripted();
  const stop = new AbortController();
  const pending = fetch("https://example.test/file", { redirect: "manual", signal: stop.signal });
  await vi.waitFor(() => expect(requests).toHaveLength(1));
  stop.abort(reason);
  await expect(pending).rejects.toBe(reason);
  expect(requests[0]?.abort).toHaveBeenCalled();

  // Aborted by a time limit: the limit's own error, as from Node's fetch.
  const timed = fetch("https://example.test/file", { redirect: "manual", signal: AbortSignal.timeout(20) });
  await expect(timed).rejects.toMatchObject({ name: "TimeoutError" });
  expect(requests[1]?.abort).toHaveBeenCalled();
});
