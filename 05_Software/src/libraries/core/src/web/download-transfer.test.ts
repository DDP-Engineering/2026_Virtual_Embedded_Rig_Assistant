import { once } from "node:events";
import { createServer, setGlobalProxyFromEnv } from "node:http";
import type { Socket } from "node:net";
import { describe, expect, it, vi } from "vitest";
import {
  connectDownload,
  type DownloadHttpResponse,
  type DownloadTransferPorts,
  transferFile,
} from "./download-transfer.js";
import { DOWNLOAD_URL_REQUIRED } from "./provider.js";

const signal = () => new AbortController().signal;
const bytes = Buffer.from("%PDF-1.7\npublic binary\x00\xff\n%%EOF");
function reply(
  status = 200,
  body: Uint8Array[] = [bytes],
  headers: DownloadHttpResponse["headers"] = { "content-type": "application/pdf" },
): DownloadHttpResponse {
  return {
    status,
    headers,
    body: (async function* () {
      yield* body;
    })(),
    close: vi.fn(),
  };
}
function fixture(responses: DownloadHttpResponse[] = [reply()]) {
  const chunks: Uint8Array[] = [];
  const connect = vi.fn<NonNullable<DownloadTransferPorts["connect"]>>(async () => {
    const response = responses.shift();
    if (!response) throw Error("Unexpected HTTP request");
    return response;
  });
  return {
    connect,
    chunks,
    write: async (chunk: Uint8Array) => {
      chunks.push(chunk);
    },
  };
}
const plainHeaders = { Accept: "*/*", "Accept-Encoding": "identity", "User-Agent": "VERA" };
const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;
it("preserves file bytes and hands the URL to the connector without a DNS step or credentials", async () => {
  const f = fixture();
  expect(await transferFile("https://datasheets.example.org/file.pdf", signal(), f)).toEqual({
    bytes: bytes.length,
    finalUrl: "https://datasheets.example.org/file.pdf",
    mime: "application/pdf",
  });
  expect(Buffer.concat(f.chunks)).toEqual(bytes);
  expect(f.connect.mock.calls[0]?.slice(0, 2)).toEqual([
    new URL("https://datasheets.example.org/file.pdf"),
    plainHeaders,
  ]);
});
describe("local-network destinations (REQ-FUNC-933f607c)", () => {
  it.each([
    "http://192.168.1.50/log.csv",
    "http://127.0.0.1:8080/a.bin",
    "http://[::1]/a.bin",
    "http://[fe80::1]/x",
    "http://10.0.0.7/fw.bin",
    "http://169.254.10.20/status.json",
    "http://device/x",
    "https://sensor.local/x",
    "http://metadata.internal/a.pdf",
  ])("transfers %s through the connector unchanged", async (url) => {
    const f = fixture();
    expect((await transferFile(url, signal(), f)).finalUrl).toBe(new URL(url).href);
    expect(f.connect).toHaveBeenCalledOnce();
    expect(f.connect.mock.calls[0]?.[0]).toEqual(new URL(url));
  });
  it("follows a redirect from a public host to a private address", async () => {
    const f = fixture([reply(302, [], { location: "http://10.0.0.7/fw.bin" }), reply()]);
    expect((await transferFile("https://build.example.org/fw.bin", signal(), f)).finalUrl).toBe(
      "http://10.0.0.7/fw.bin",
    );
    expect(f.connect.mock.calls[1]?.[0]).toEqual(new URL("http://10.0.0.7/fw.bin"));
  });
  it.each(["file:///a.pdf", "ftp://device.local/a.bin", `https://example.org/${"a".repeat(4096)}`])(
    "refuses %s before the connector",
    async (url) => {
      const f = fixture();
      await expect(transferFile(url, signal(), f)).rejects.toThrow(DOWNLOAD_URL_REQUIRED);
      expect(f.connect).not.toHaveBeenCalled();
    },
  );
  it("refuses a redirect to a non-http location", async () => {
    const response = reply(302, [], { location: "file:///etc/passwd" }),
      f = fixture([response]);
    await expect(transferFile("https://datasheets.example.org/a.pdf", signal(), f)).rejects.toThrow(
      DOWNLOAD_URL_REQUIRED,
    );
    expect(f.connect).toHaveBeenCalledTimes(1);
    expect(response.close).toHaveBeenCalledOnce();
  });
});
describe("user name and password in the URL (REQ-SEC-740f01ff)", () => {
  it("sends them as Basic authentication and never in the request URL", async () => {
    const f = fixture();
    const result = await transferFile("https://admin:p%40ss@device.local/c.json", signal(), f);
    expect(result.finalUrl).toBe("https://admin:p%40ss@device.local/c.json");
    const [url, headers] = f.connect.mock.calls[0] ?? [];
    expect(url?.href).toBe("https://device.local/c.json");
    expect(headers).toEqual({ ...plainHeaders, Authorization: basic("admin", "p@ss") });
  });
  it("sends a user name without a password, and UTF-8 text", async () => {
    const f = fixture([reply(), reply()]);
    await transferFile("http://operator@192.168.1.20/log.csv", signal(), f);
    await transferFile("http://b%C3%A9n%C3%A9:m%C3%BC@192.168.1.20/log.csv", signal(), f);
    expect(f.connect.mock.calls[0]?.[1]).toMatchObject({ Authorization: basic("operator", "") });
    expect(f.connect.mock.calls[1]?.[1]).toMatchObject({ Authorization: basic("béné", "mü") });
  });
  it("keeps them for a redirect to the same origin", async () => {
    const f = fixture([
      reply(302, [], { location: "/files/c.json" }),
      reply(302, [], { location: "https://device.local/final.json" }),
      reply(),
    ]);
    const result = await transferFile("https://admin:pw@device.local/c.json", signal(), f);
    expect(result.finalUrl).toBe("https://admin:pw@device.local/final.json");
    expect(f.connect).toHaveBeenCalledTimes(3);
    for (const call of f.connect.mock.calls) {
      expect(call[0].username + call[0].password).toBe("");
      expect(call[1]).toMatchObject({ Authorization: basic("admin", "pw") });
    }
  });
  it("sends none to a redirect target of another origin", async () => {
    const f = fixture([
      reply(302, [], { location: "https://cdn.example.org/c.json" }),
      reply(302, [], { location: "https://device.local:8443/c.json" }),
      reply(),
    ]);
    await transferFile("https://admin:pw@device.local/c.json", signal(), f);
    expect(f.connect.mock.calls[1]?.[1]).toEqual(plainHeaders);
    expect(f.connect.mock.calls[2]?.[1]).toEqual(plainHeaders);
  });
  it("uses the credentials a redirect target names itself", async () => {
    const f = fixture([reply(302, [], { location: "https://other:key@cdn.example.org/c.json" }), reply()]);
    await transferFile("https://admin:pw@device.local/c.json", signal(), f);
    expect(f.connect.mock.calls[1]?.[1]).toEqual({ ...plainHeaders, Authorization: basic("other", "key") });
  });
});
it.each([
  ["a missing content type", {}],
  ["an empty content type", { "content-type": "" }],
  ["a malformed content type", { "content-type": "pdf" }],
  ["a repeated content type", { "content-type": "application/pdf, application/pdf" }],
] as const)("stores a reply with %s as a file of unknown kind", async (_name, headers) => {
  const f = fixture([reply(200, [bytes], headers)]);
  expect(await transferFile("https://files.example.org/board.bin", signal(), f)).toMatchObject({
    bytes: bytes.length,
    mime: "application/octet-stream",
  });
  expect(Buffer.concat(f.chunks)).toEqual(bytes);
});
it("stores a reply that carries a Content-Encoding as it was sent", async () => {
  const archive = Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0]);
  const f = fixture([
    reply(200, [archive], { "content-type": "application/x-tar", "content-encoding": "x-gzip" }),
  ]);
  expect((await transferFile("https://files.example.org/sdk.tar.gz", signal(), f)).bytes).toBe(8);
  expect(Buffer.concat(f.chunks)).toEqual(archive);
});
it.each([
  ["oversize header", reply(200, [bytes], { "content-type": "application/pdf", "content-length": "1000" })],
  ["oversize stream", reply(200, [bytes, bytes, bytes])],
  ["short response", reply(200, [bytes], { "content-type": "application/pdf", "content-length": "50" })],
  ["HTTP error", reply(403)],
] as const)("rejects %s and closes the response", async (_name, response) => {
  await expect(
    transferFile("https://datasheets.example.org/a.pdf", signal(), { ...fixture([response]), maxBytes: 64 }),
  ).rejects.toThrow();
  expect(response.close).toHaveBeenCalledOnce();
});
it("bounds redirect loops", async () => {
  const f = fixture(Array.from({ length: 6 }, () => reply(302, [], { location: "/again.pdf" })));
  await expect(transferFile("https://datasheets.example.org/a.pdf", signal(), f)).rejects.toThrow(
    /redirect limit/i,
  );
  expect(f.connect).toHaveBeenCalledTimes(6);
});
it("preserves a binary-download MIME and its original bytes", async () => {
  const f = fixture([reply(200, [bytes], { "content-type": "application/octet-stream" })]);
  expect((await transferFile("https://datasheets.example.org/chip", signal(), f)).bytes).toBe(bytes.length);
  expect(Buffer.concat(f.chunks)).toEqual(bytes);
});
it.each([
  ["application/zip", Buffer.from("PK\x03\x04\x00\xff")],
  ["application/octet-stream", Buffer.from([0, 255, 1, 2])],
  ["text/csv; charset=utf-8", Buffer.from("time,voltage\n1,3.3\n")],
  ["text/plain", Buffer.alloc(0)],
])("transfers %s without imposing a PDF signature", async (mime, data) => {
  const f = fixture([reply(200, [data], { "content-type": mime })]);
  const result = await transferFile("https://example.org/file", signal(), f);
  expect(Buffer.concat(f.chunks)).toEqual(data);
  expect(result.bytes).toBe(data.length);
  expect(result.mime).toBe(mime.split(";")[0]);
});
it("honors an already cancelled caller before connecting", async () => {
  const connect = vi.fn(),
    write = vi.fn(async () => {});
  const controller = new AbortController();
  controller.abort();
  await expect(
    transferFile("https://datasheets.example.org/a.pdf", controller.signal, { connect, write }),
  ).rejects.toThrow();
  expect(connect).not.toHaveBeenCalled();
});
it("bounds a stalled connector or body independently of transport cancellation", async () => {
  const f = fixture();
  await expect(
    transferFile("https://datasheets.example.org/a.pdf", signal(), {
      ...f,
      deadlineMs: 10,
      connect: () => new Promise<never>(() => {}),
    }),
  ).rejects.toThrow();
  const response = reply();
  response.body = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) };
  await expect(
    transferFile("https://datasheets.example.org/a.pdf", signal(), {
      ...fixture([response]),
      deadlineMs: 10,
    }),
  ).rejects.toThrow();
  expect(response.close).toHaveBeenCalledOnce();
}, 500);
it("downloads from a loopback server through Node's own resolution with Basic authentication (REQ-FUNC-933f607c, REQ-SEC-740f01ff)", async () => {
  const seen: { url: string | undefined; host: string | undefined; authorization: string | undefined }[] = [];
  const server = createServer((request, response) => {
    seen.push({ url: request.url, host: request.headers.host, authorization: request.headers.authorization });
    response.writeHead(200, { "content-type": "text/csv" }).end("time,volts\n0,3.3\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing fixture port");
  try {
    const chunks: Uint8Array[] = [];
    const result = await transferFile(`http://bench:volts@localhost:${address.port}/log.csv`, signal(), {
      write: async (chunk) => {
        chunks.push(chunk);
      },
    });
    expect(result).toMatchObject({ bytes: 17, mime: "text/csv" });
    expect(Buffer.concat(chunks).toString()).toBe("time,volts\n0,3.3\n");
    expect(seen).toEqual([
      { url: "/log.csv", host: `localhost:${address.port}`, authorization: basic("bench", "volts") },
    ]);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("connects through the proxy that the process follows, as vera-cli sets it at start-up (REQ-PLAT-f930cdf0)", async () => {
  const asked: string[] = [];
  const proxy = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    response.end("through the proxy");
  }).on("connect", (request, client: Socket) => {
    asked.push(`CONNECT ${request.url}`);
    client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string") throw Error("Missing address");
  const location = `http://127.0.0.1:${address.port}`;
  // Each variable alone: Node configures only the agent of that protocol.
  let restore = setGlobalProxyFromEnv({ HTTP_PROXY: location });
  try {
    // files.test resolves nowhere: only the proxy can answer.
    const response = await connectDownload(new URL("http://files.test/manual.pdf"), {}, signal());
    const received: Uint8Array[] = [];
    for await (const chunk of response.body) received.push(chunk);
    expect(Buffer.concat(received).toString()).toBe("through the proxy");
    restore();
    restore = setGlobalProxyFromEnv({ HTTPS_PROXY: location });
    await expect(connectDownload(new URL("https://files.test/manual.pdf"), {}, signal())).rejects.toThrow();
    expect(asked).toEqual(["GET http://files.test/manual.pdf", "CONNECT files.test:443"]);
  } finally {
    restore();
    proxy.closeAllConnections();
    await new Promise((done) => proxy.close(done));
  }
});
