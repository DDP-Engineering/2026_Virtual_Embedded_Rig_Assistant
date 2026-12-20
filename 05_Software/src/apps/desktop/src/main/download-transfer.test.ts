// REQ-SEC-e857b89c, REQ-FUNC-933f607c, REQ-SEC-740f01ff
import { session } from "electron";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDesktopDownloadTransfer } from "./download-transfer.js";

vi.mock("electron", () => ({ session: { fromPartition: vi.fn() } }));
const fetch = vi.fn();
const setProxy = vi.fn(async () => {});
const closeAllConnections = vi.fn(async () => {});
beforeEach(() => {
  vi.mocked(session.fromPartition).mockReturnValue({ fetch, setProxy, closeAllConnections } as never);
});
afterEach(() => vi.resetAllMocks());
const discard = { write: async () => {} };

it("uses a direct anonymous Chromium fetch, lets core follow redirects and reuses only cleaned sessions", async () => {
  fetch
    .mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: "https://cdn.example.org/data.zip" } }),
    )
    .mockResolvedValueOnce(
      new Response(new Uint8Array([80, 75, 0, 255]), { headers: { "content-type": "application/zip" } }),
    )
    .mockResolvedValueOnce(new Response("text", { headers: { "content-type": "text/plain" } }));
  const transfer = createDesktopDownloadTransfer();
  const chunks: Uint8Array[] = [];
  const first = await transfer("https://example.org/data.zip", new AbortController().signal, {
    write: async (chunk) => {
      chunks.push(chunk);
    },
  });
  expect(first).toMatchObject({ mime: "application/zip", bytes: 4 });
  expect(Buffer.concat(chunks)).toEqual(Buffer.from([80, 75, 0, 255]));
  expect(setProxy).toHaveBeenCalledExactlyOnceWith({ mode: "direct" });
  expect(setProxy.mock.invocationCallOrder[0]).toBeLessThan(fetch.mock.invocationCallOrder[0] ?? 0);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "https://example.org/data.zip",
    "https://cdn.example.org/data.zip",
  ]);
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    credentials: "omit",
    redirect: "manual",
    cache: "no-store",
  });
  expect(fetch.mock.calls[0]?.[1].headers).not.toHaveProperty("Authorization");
  expect(fetch.mock.calls[0]?.[1].headers).not.toHaveProperty("Cookie");
  expect(closeAllConnections).toHaveBeenCalledOnce();
  await transfer("https://example.org/notes.txt", new AbortController().signal, discard);
  expect(session.fromPartition).toHaveBeenCalledTimes(1);
  expect(closeAllConnections).toHaveBeenCalledTimes(2);
});

it("fetches a local-network host itself and sends the URL's user name and password as Basic authentication", async () => {
  fetch.mockResolvedValueOnce(new Response("{}", { headers: { "content-type": "application/json" } }));
  await createDesktopDownloadTransfer()(
    "https://admin:pw@192.168.1.20:8443/config.json",
    new AbortController().signal,
    discard,
  );
  expect(fetch).toHaveBeenCalledOnce();
  const [url, options] = fetch.mock.calls[0] ?? [];
  expect(url).toBe("https://192.168.1.20:8443/config.json");
  expect(options).toMatchObject({ credentials: "omit", redirect: "manual", cache: "no-store" });
  expect(options.headers).toEqual({
    Accept: "*/*",
    "Accept-Encoding": "identity",
    "User-Agent": "VERA",
    Authorization: `Basic ${Buffer.from("admin:pw").toString("base64")}`,
  });
});

it("aborts a stalled Chromium request and closes the session's connections", async () => {
  const controller = new AbortController();
  fetch.mockImplementation(
    async (_url, options: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
      }),
  );
  const pending = createDesktopDownloadTransfer()("https://example.org/file", controller.signal, discard);
  const outcome = expect(pending).rejects.toBeDefined();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  controller.abort();
  await outcome;
  expect(closeAllConnections).toHaveBeenCalledOnce();
});
