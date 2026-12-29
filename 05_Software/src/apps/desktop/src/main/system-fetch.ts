import { Readable } from "node:stream";

/** The Chromium sessions that the Desktop network function sends through; a test scripts them. */
export interface ChromiumNetwork {
  /** Resolves with the session of that number once the app is ready: Chromium has none before. */
  session(index: number): Promise<ChromiumSession>;
}
export interface ChromiumSession {
  fetch(input: string, init: RequestInit): Promise<Response>;
  request(options: {
    url: string;
    method: string;
    redirect: "manual";
    credentials: "omit";
    cache: "no-store";
  }): ChromiumRequest;
}
export interface ChromiumRequest {
  setHeader(name: string, value: string): void;
  on(
    event: "redirect",
    listener: (status: number, method: string, url: string, headers: ChromiumHeaders) => void,
  ): unknown;
  on(event: "response", listener: (response: ChromiumResponse) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  abort(): void;
  end(): void;
}
type ChromiumHeaders = Record<string, string | string[] | undefined>;
type ChromiumResponse = AsyncIterable<Uint8Array> & {
  statusCode: number;
  statusMessage: string;
  headers: ChromiumHeaders;
};

// Chromium writes these itself and refuses a request that carries one of them.
const CHROMIUM_HEADERS = [
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];
const BODILESS = new Set([204, 205, 304]);
/**
 * Chromium opens at most six connections to one host in a session, and VERA runs it without HTTP/2. A
 * request goes to the session with the fewest open requests, so that concurrent model streams do not
 * wait for one another.
 */
export const SYSTEM_SESSIONS = 4;
// Read ahead of the caller, so that a short reply whose caller only looks at the status ends by itself.
const READ_AHEAD_BYTES = 65536;

/**
 * Makes a `fetch` that sends through Chromium, so that it follows the system's proxy and certificate
 * store, and that fails, stops and reports redirects the way Node's `fetch` does, as its callers expect.
 */
export function createSystemFetch(network: ChromiumNetwork): typeof fetch {
  const open = new Array<number>(SYSTEM_SESSIONS).fill(0);
  return async (input, init) => {
    const sent = input instanceof Request ? { ...requestInit(input), ...init } : (init ?? {});
    const url = input instanceof Request ? input.url : String(input);
    const caller = sent.signal ?? undefined;
    caller?.throwIfAborted();
    const index = open.indexOf(Math.min(...open));
    open[index] = (open[index] ?? 0) + 1;
    let held = true;
    const release = () => {
      if (held) open[index] = (open[index] ?? 1) - 1;
      held = false;
      caller?.removeEventListener("abort", release);
    };
    // An abort ends the request also while no read of its reply is waiting to see it.
    caller?.addEventListener("abort", release, { once: true });
    // Cancelling the reply must end the request; Chromium only ends a request whose signal aborts.
    const cancelled = new AbortController();
    const signal = caller ? AbortSignal.any([caller, cancelled.signal]) : cancelled.signal;
    try {
      const session = await network.session(index);
      caller?.throwIfAborted();
      const headers = new Headers(sent.headers);
      for (const name of CHROMIUM_HEADERS) headers.delete(name);
      if (!headers.has("accept")) headers.set("accept", "*/*");
      const response =
        sent.redirect === "manual"
          ? await unfollowed(session, url, sent, headers, signal)
          : await session.fetch(url, { ...sent, headers, signal, credentials: "omit", cache: "no-store" });
      return relayed(response, caller, cancelled, release);
    } catch (error) {
      release();
      throw caller?.aborted ? caller.reason : new TypeError("fetch failed", { cause: error });
    }
  };
}

function requestInit(request: Request): RequestInit {
  return {
    method: request.method,
    headers: request.headers,
    redirect: request.redirect,
    signal: request.signal,
    ...(request.body && { body: request.body, duplex: "half" }),
  };
}

/** Sends one request and returns a redirect as the reply, which Chromium's own `fetch` refuses to do. */
function unfollowed(
  session: ChromiumSession,
  url: string,
  init: RequestInit,
  headers: Headers,
  signal: AbortSignal,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    // Its one caller, the dictation model download, sends none.
    if (init.body != null) throw new TypeError('A request with redirect "manual" carries no body.');
    const request = session.request({
      url,
      method: init.method ?? "GET",
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
    });
    headers.forEach((value, name) => {
      request.setHeader(name, value);
    });
    // Chromium reports nothing for a request that is aborted, so the abort itself ends the wait.
    const stop = () => {
      request.abort();
      reject(signal.reason);
    };
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    request.on("redirect", (status, _method, _url, redirect) => {
      resolve(new Response(null, { status, headers: fetchHeaders(redirect) }));
      request.abort();
    });
    request.on("response", (response) => {
      const body = BODILESS.has(response.statusCode)
        ? null
        : (Readable.toWeb(Readable.from(response)) as ReadableStream<Uint8Array>);
      resolve(
        new Response(body, {
          status: response.statusCode,
          statusText: response.statusMessage,
          headers: fetchHeaders(response.headers),
        }),
      );
    });
    request.on("error", reject);
    request.end();
  });
}

function fetchHeaders(headers: ChromiumHeaders): Headers {
  const result = new Headers();
  for (const [name, value] of Object.entries(headers))
    for (const item of [value ?? []].flat()) result.append(name, item);
  return result;
}

/**
 * The same reply, with a body that ends the request when cancelled and fails with the caller's own
 * reason. `done` runs once the reply needs its connection no longer.
 */
function relayed(
  response: Response,
  caller: AbortSignal | undefined,
  cancelled: AbortController,
  done: () => void,
): Response {
  if (!response.body) {
    done();
    return response;
  }
  const reader = response.body.getReader();
  const source: UnderlyingDefaultSource<Uint8Array> = {
    async pull(controller) {
      try {
        const item = await reader.read();
        if (!item.done) return controller.enqueue(item.value);
        done();
        controller.close();
      } catch (error) {
        done();
        controller.error(caller?.aborted ? caller.reason : new TypeError("terminated", { cause: error }));
      }
    },
    cancel(reason) {
      done();
      cancelled.abort(reason);
    },
  };
  const body = new ReadableStream(source, new ByteLengthQueuingStrategy({ highWaterMark: READ_AHEAD_BYTES }));
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
