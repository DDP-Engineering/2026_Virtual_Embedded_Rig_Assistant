import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { net, session } from "electron";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDesktopDownloadTransfer } from "./download-transfer.js";

vi.mock("electron", () => ({ net: { request: vi.fn() }, session: { fromPartition: vi.fn() } }));
const setProxy = vi.fn(async () => {});
const closeAllConnections = vi.fn(async () => {});
const client = { setProxy, closeAllConnections };
beforeEach(() => {
  vi.mocked(session.fromPartition).mockReturnValue(client as never);
});
afterEach(() => vi.resetAllMocks());
const discard = { write: async () => {} };

function scripted(reply: (request: EventEmitter) => void = () => {}) {
  const headers: Record<string, string> = {};
  const request = Object.assign(new EventEmitter(), {
    headers,
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
    end: () => queueMicrotask(() => reply(request)),
    abort: vi.fn(),
  });
  return request;
}
const redirect = (location: string) =>
  scripted((request) => request.emit("redirect", 302, "GET", location, {}));
const reply = (headers: Record<string, string>, body: Uint8Array | string) =>
  scripted((request) =>
    request.emit("response", Object.assign(Readable.from([Buffer.from(body)]), { statusCode: 200, headers })),
  );
function requests(...scripts: ReturnType<typeof scripted>[]) {
  for (const script of scripts) vi.mocked(net.request).mockReturnValueOnce(script as never);
  return scripts;
}
const options = (call: number) => vi.mocked(net.request).mock.calls[call]?.[0];

it("requests through an anonymous Chromium session on the system's proxy, hands a redirect to core and reuses only cleaned sessions", async () => {
  const [first] = requests(
    redirect("https://cdn.example.org/data.zip"),
    reply({ "content-type": "application/zip", "content-length": "4" }, new Uint8Array([80, 75, 0, 255])),
    reply({ "content-type": "text/plain" }, "text"),
  );
  const transfer = createDesktopDownloadTransfer();
  const chunks: Uint8Array[] = [];
  const result = await transfer("https://example.org/data.zip", new AbortController().signal, {
    write: async (chunk) => {
      chunks.push(chunk);
    },
  });
  expect(result).toMatchObject({
    mime: "application/zip",
    bytes: 4,
    finalUrl: "https://cdn.example.org/data.zip",
  });
  expect(Buffer.concat(chunks)).toEqual(Buffer.from([80, 75, 0, 255]));
  expect(setProxy).toHaveBeenCalledExactlyOnceWith({ mode: "system" });
  expect(setProxy.mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(net.request).mock.invocationCallOrder[0] ?? 0,
  );
  expect([options(0), options(1)]).toEqual(
    ["https://example.org/data.zip", "https://cdn.example.org/data.zip"].map((url) => ({
      session: client,
      url,
      method: "GET",
      credentials: "omit",
      redirect: "manual",
      cache: "no-store",
    })),
  );
  expect(first?.headers).toEqual({ Accept: "*/*", "Accept-Encoding": "identity", "User-Agent": "VERA" });
  expect(first?.abort).toHaveBeenCalled();
  expect(closeAllConnections).toHaveBeenCalledOnce();
  await transfer("https://example.org/notes.txt", new AbortController().signal, discard);
  expect(session.fromPartition).toHaveBeenCalledTimes(1);
  expect(closeAllConnections).toHaveBeenCalledTimes(2);
});

it("accepts a body that Chromium decoded, whose stated length counts the encoded bytes", async () => {
  requests(reply({ "content-encoding": "gzip", "content-length": "2" }, "decoded text"));
  const result = await createDesktopDownloadTransfer()(
    "https://example.org/notes.txt",
    new AbortController().signal,
    discard,
  );
  expect(result.bytes).toBe(12);
});

it("requests a local-network host itself and sends the URL's user name and password as Basic authentication", async () => {
  const [request] = requests(reply({ "content-type": "application/json" }, "{}"));
  await createDesktopDownloadTransfer()(
    "https://admin:pw@192.168.1.20:8443/config.json",
    new AbortController().signal,
    discard,
  );
  expect(net.request).toHaveBeenCalledOnce();
  expect(options(0)).toMatchObject({
    url: "https://192.168.1.20:8443/config.json",
    credentials: "omit",
    redirect: "manual",
    cache: "no-store",
  });
  expect(request?.headers).toEqual({
    Accept: "*/*",
    "Accept-Encoding": "identity",
    "User-Agent": "VERA",
    Authorization: `Basic ${Buffer.from("admin:pw").toString("base64")}`,
  });
});

it("aborts a stalled Chromium request and closes the session's connections", async () => {
  const controller = new AbortController();
  const [stalled] = requests(scripted());
  const pending = createDesktopDownloadTransfer()("https://example.org/file", controller.signal, discard);
  const outcome = expect(pending).rejects.toBeDefined();
  await vi.waitFor(() => expect(net.request).toHaveBeenCalledOnce());
  controller.abort();
  await outcome;
  expect(stalled?.abort).toHaveBeenCalled();
  expect(closeAllConnections).toHaveBeenCalledOnce();
});
