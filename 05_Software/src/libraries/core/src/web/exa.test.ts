// REQ-FUNC-39dc23b2 REQ-FUNC-a0ed7785 REQ-REL-ee363d68 REQ-SEC-6cf2d0e1
import { expect, it, vi } from "vitest";
import * as api from "../index.js";

function mcp(
  reply: (name: string, args: Record<string, unknown>, signal: AbortSignal) => unknown,
  key?: string,
  withSession = false,
) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const methods: string[] = [];
  let session = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const request = new Request(input, init);
    expect(request.url).toBe("https://mcp.exa.ai/mcp");
    expect(request.redirect).toBe("error");
    expect(request.headers.has("authorization")).toBe(false);
    expect(request.headers.get("x-api-key")).toBe(key ?? null);
    if (request.method === "GET") return new Response(null, { status: 405 });
    if (request.method === "DELETE") return new Response(null, { status: 204 });
    const body = (await request.json()) as {
      id?: number;
      method: string;
      params: {
        capabilities: unknown;
        protocolVersion: string;
        name: string;
        arguments: Record<string, unknown>;
      };
    };
    methods.push(body.method);
    if (body.id === undefined) return new Response(null, { status: 202 });
    let result: unknown;
    if (body.method === "initialize") {
      session++;
      expect(body.params.capabilities).toEqual({});
      result = {
        protocolVersion: body.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "fixture", version: "1" },
      };
    } else if (body.method === "tools/list") result = { tools: [] };
    else {
      calls.push({ name: body.params.name, args: body.params.arguments });
      result = await reply(body.params.name, body.params.arguments, request.signal);
      if (result instanceof Response) return result;
    }
    return Response.json(
      { jsonrpc: "2.0", id: body.id, result },
      withSession && body.method === "initialize"
        ? { headers: { "Mcp-Session-Id": `test-${session}` } }
        : undefined,
    );
  });
  return { calls, fetch, methods };
}
const text = (value: string) => ({ content: [{ type: "text", text: value }] });
const source =
  "Title: Reliable source\nURL: https://example.com/docs\nPublished: N/A\nAuthor: N/A\nHighlights:\nUseful facts.";

it("sends an explicit API key only in the fixed-endpoint header", async () => {
  const key = "exa-header-fixture-key-012345";
  const fixture = mcp(() => text(source), key);
  const result = await new api.ExaWebProvider({ fetch: fixture.fetch, apiKey: key }).search(
    { query: "public topic" },
    new AbortController().signal,
  );
  expect(JSON.stringify(result)).not.toContain(key);
  expect(JSON.stringify(fixture.calls)).not.toContain(key);
});

it("searches anonymously and normalizes Exa source blocks with bounded content", async () => {
  expect(api.ExaWebProvider).toBeTypeOf("function");
  const fixture = mcp(() =>
    text(`${source}\n\n---\n\nTitle: Second\nURL: https://example.org/\nHighlights:\n${"x".repeat(9000)}`),
  );
  const provider = new api.ExaWebProvider({
    fetch: fixture.fetch,
    now: () => new Date("2026-10-30T12:00:00Z"),
  });
  const result = await provider.search({ query: "general topic", limit: 2 }, new AbortController().signal);
  expect(fixture.calls).toEqual([
    {
      name: "web_search_exa",
      args: { query: "general topic", objective: expect.any(String), numResults: 2 },
    },
  ]);
  expect(result).toMatchObject({
    provider: "exa",
    retrievedAt: "2026-10-30T12:00:00.000Z",
    truncated: true,
    sources: [
      { title: "Reliable source", url: "https://example.com/docs", content: "Useful facts." },
      { title: "Second" },
    ],
  });
  expect(result.sources[1]!.content.length).toBeLessThanOrEqual(3500);
});

it("accepts source blocks with further and multi-line metadata before the content", async () => {
  const fixture = mcp(() =>
    text(
      "Title: Regulator\nURL: https://example.com/lm317.pdf\nPublished: 2020-01-01\nAuthor: Vendor [SLVS044,Z\n]\nScore: 0.9\nText:\nOutput range.",
    ),
  );
  const result = await new api.ExaWebProvider({ fetch: fixture.fetch }).search(
    { query: "topic" },
    new AbortController().signal,
  );
  expect(result.sources).toEqual([
    { title: "Regulator", url: "https://example.com/lm317.pdf", content: "Output range." },
  ]);
});

it("skips a malformed source block and keeps the sources that parse", async () => {
  const fixture = mcp(() =>
    text(
      [
        source,
        "Title: Broken block without a link",
        "Title: Third\nURL: https://example.org/\nText:\nMore.",
      ].join("\n\n---\n\n"),
    ),
  );
  const result = await new api.ExaWebProvider({ fetch: fixture.fetch }).search(
    { query: "topic" },
    new AbortController().signal,
  );
  expect(result.sources.map((item) => item.title)).toEqual(["Reliable source", "Third"]);
});

it("reads one public page through MCP and supports a different provider behind the same tools", async () => {
  expect(api.ExaWebProvider).toBeTypeOf("function");
  const fixture = mcp(() => text("# Example\nURL: https://example.com/\n\nPublic page."));
  const provider = new api.ExaWebProvider({ fetch: fixture.fetch });
  const result = await provider.read(
    { url: "https://example.com/", maxCharacters: 1000 },
    new AbortController().signal,
  );
  expect(fixture.calls[0]).toEqual({
    name: "web_fetch_exa",
    // The whole page is asked for; the window is cut locally.
    args: { urls: ["https://example.com/"], maxCharacters: api.WEB_PAGE_CHARACTERS },
  });
  expect(result.sources[0]).toMatchObject({ url: "https://example.com/", content: "Public page." });
  const ctx = api.createToolContext("unused");
  ctx.web = { search: vi.fn().mockResolvedValue(result), read: vi.fn().mockResolvedValue(result) };
  const registry = new api.ToolRegistry();
  expect(
    (await registry.execute(ctx, "web_search", { query: "topic" }, new AbortController().signal)).isError,
  ).toBe(false);
  expect(ctx.web.search).toHaveBeenCalledOnce();
  await registry.execute(ctx, "web_search", { query: "topic" }, new AbortController().signal, ["web_search"]);
  expect(ctx.web.search).toHaveBeenCalledOnce();
});

it.each([
  ["a publication date", "Published: 2026-11-16\n"],
  ["a date and an author", "Published: 2023-04-05\nAuthor: by: A Writer\n"],
  ["an author that spans lines", "Author: Vendor, Incorporated [SLVS044,Z\n]\n"],
])("reads a page whose header carries %s", async (_label, metadata) => {
  const fixture = mcp(() =>
    text(`# Page\nURL: https://example.com/page\n${metadata}\nFirst line.\n\nSecond.`),
  );
  const result = await new api.ExaWebProvider({ fetch: fixture.fetch }).read(
    { url: "https://example.com/page" },
    new AbortController().signal,
  );
  expect(result).toMatchObject({
    truncated: false,
    sources: [{ title: "Page", url: "https://example.com/page", content: "First line.\n\nSecond." }],
  });
});

it("returns windows of a long page with where to continue and the page's length", async () => {
  const page = `${"a".repeat(999)} ${"b".repeat(1500)}${"c".repeat(500)}`;
  const fixture = mcp(() => text(`# Long\nURL: https://example.com/long.pdf\n\n${page}`));
  const provider = new api.ExaWebProvider({ fetch: fixture.fetch });
  const read = (request: { maxCharacters: number; offset?: number }) =>
    provider.read({ url: "https://example.com/long.pdf", ...request }, new AbortController().signal);
  const first = await read({ maxCharacters: 1000 });
  expect(first).toMatchObject({ truncated: true, nextOffset: 1000, totalCharacters: 3000 });
  expect(first.sources[0]?.content).toBe(`${"a".repeat(999)} `);
  const last = await read({ maxCharacters: 1000, offset: 2500 });
  expect(last.sources[0]?.content).toBe("c".repeat(500));
  expect(last).toMatchObject({ truncated: false });
  expect(last).not.toHaveProperty("nextOffset");
  expect(last).not.toHaveProperty("totalCharacters");
  await expect(read({ maxCharacters: 1000, offset: 3000 })).rejects.toThrow(/has 3000 characters/);
});

it("reads later windows of a page from the recently fetched text instead of fetching it again (V4)", async () => {
  const page = `${"a".repeat(1000)}${"b".repeat(1000)}`;
  let reply = `# Long\nURL: https://example.com/long.pdf\n\n${page}`;
  const fixture = mcp(() => text(reply));
  let clock = 0;
  const pages = new api.WebPageCache(4, 10 * 60_000, () => clock);
  const provider = new api.ExaWebProvider({ fetch: fixture.fetch, pages });
  const read = (offset: number, url = "https://example.com/long.pdf") =>
    provider.read({ url, maxCharacters: 1000, offset }, new AbortController().signal);
  expect((await read(0)).sources[0]?.content).toBe("a".repeat(1000));
  expect((await read(1000)).sources[0]?.content).toBe("b".repeat(1000));
  expect(fixture.calls).toHaveLength(1);
  // Another page is fetched; an invalid reply is not kept, so the next read fetches again.
  reply = "no header";
  await expect(read(0, "https://example.com/other")).rejects.toThrow(/invalid response/);
  await expect(read(0, "https://example.com/other")).rejects.toThrow(/invalid response/);
  expect(fixture.calls).toHaveLength(3);
  // After ten minutes the page is fetched again.
  reply = `# Long\nURL: https://example.com/long.pdf\n\n${"c".repeat(2000)}`;
  clock = 10 * 60_000;
  expect((await read(1000)).sources[0]?.content).toBe("c".repeat(1000));
  expect(fixture.calls).toHaveLength(4);
});

it("keeps only the last few pages", async () => {
  const pages = new api.WebPageCache(2);
  const fetchPage = vi.fn(async () => "text");
  for (const key of ["a", "b", "a", "c", "a", "b"]) await pages.get(key, fetchPage);
  // "a" stays the most recent; "b" fell out when "c" came in.
  expect(fetchPage).toHaveBeenCalledTimes(4);
});

it.each([
  "https://user:pass@example.com/",
  "https://user@example.com/",
  "file:///secret",
  "ftp://example.com/a",
  `https://example.com/${"a".repeat(4096)}`,
])("rejects URL %s before provider contact (REQ-SEC-6cf2d0e1)", async (url) => {
  expect(api.ExaWebProvider).toBeTypeOf("function");
  const fixture = mcp(() => text(source));
  await expect(
    new api.ExaWebProvider({ fetch: fixture.fetch }).read({ url }, new AbortController().signal),
  ).rejects.toThrow(api.WEB_URL_REQUIRED);
  expect(fixture.fetch).not.toHaveBeenCalled();
});

it.each(["http://192.168.1.2/", "http://[::1]/", "https://router.local/", "https://singlehost/"])(
  "passes the local-network URL %s to the provider unchanged, where it fails (REQ-SEC-6cf2d0e1)",
  async (url) => {
    const fixture = mcp(() => {
      throw Error("Exa could not reach the page");
    });
    await expect(
      new api.ExaWebProvider({ fetch: fixture.fetch }).read({ url }, new AbortController().signal),
    ).rejects.toThrow();
    expect(JSON.stringify(fixture.calls)).toContain(JSON.stringify(new URL(url).href));
  },
);

it.each([402, 429, 401, 503])(
  "handles HTTP %s without exposing remote details and can retry",
  async (status) => {
    expect(api.ExaWebProvider).toBeTypeOf("function");
    let fail = true;
    const fixture = mcp(() => (fail ? new Response("sensitive remote details", { status }) : text(source)));
    const provider = new api.ExaWebProvider({ fetch: fixture.fetch });
    const error = await provider
      .search({ query: "topic" }, new AbortController().signal)
      .catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toContain("sensitive");
    expect(String(error)).toMatch(
      // No key is configured here: the limit is that of access without one.
      status === 402 || status === 429
        ? /limit reached for access without an API key/i
        : status === 401
          ? /authentication/i
          : /unavailable/i,
    );
    fail = false;
    expect((await provider.search({ query: "retry" }, new AbortController().signal)).sources).toHaveLength(1);
  },
);

it("bounds oversized and malformed responses and provider tool failures", async () => {
  expect(api.ExaWebProvider).toBeTypeOf("function");
  for (const response of [
    new Response("x".repeat(api.WEB_PAGE_BYTES + 1), { headers: { "Content-Type": "text/event-stream" } }),
    text("unparseable"),
    { ...text("remote error"), isError: true },
  ]) {
    const fixture = mcp(() => response);
    await expect(
      new api.ExaWebProvider({ fetch: fixture.fetch }).search(
        { query: "topic" },
        new AbortController().signal,
      ),
    ).rejects.toThrow(/response|unavailable|could not complete/i);
  }
});

it("settles cancellation and a total deadline without retaining in-flight transport", async () => {
  const deadline = new AbortController();
  const caller = new AbortController();
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockReturnValue(new AbortController().signal)
    .mockReturnValueOnce(deadline.signal);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let onTransportStart: () => void = () => {};
  const transportStarted = () =>
    new Promise<void>((resolve) => {
      onTransportStart = resolve;
    });
  const aborted = vi.fn();
  const fixture = mcp(
    (_name, _args, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            aborted();
            reject(signal.reason);
          },
          { once: true },
        );
        onTransportStart();
      }),
  );
  const provider = new api.ExaWebProvider({ fetch: fixture.fetch, timeoutMs: 500 });
  try {
    const deadlineStarted = transportStarted();
    const timedOut = expect(provider.search({ query: "deadline" }, caller.signal)).rejects.toThrow(
      /timed out/i,
    );
    await deadlineStarted;
    expect(timeout).toHaveBeenCalledWith(500);
    deadline.abort();
    await timedOut;

    const callerStarted = transportStarted();
    const cancelled = expect(provider.search({ query: "cancel" }, caller.signal)).rejects.toThrow(/cancel/i);
    await callerStarted;
    caller.abort();
    await cancelled;
    expect(aborted).toHaveBeenCalledTimes(2);
  } finally {
    deadline.abort();
    caller.abort();
    timeout.mockRestore();
    vi.useRealTimers();
  }
});

it("reuses an idle stateless connection, then reconnects after a cancelled call", async () => {
  const fixture = mcp((_name, args, signal) => {
    if (args.query !== "wait") return text(source);
    return new Promise((_resolve, reject) => {
      signal.throwIfAborted();
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  const provider = new api.ExaWebProvider({ fetch: fixture.fetch, reuseConnection: true });
  const controller = new AbortController();
  const initializations = () => fixture.methods.filter((method) => method === "initialize").length;
  try {
    await provider.search({ query: "first" }, controller.signal);
    await provider.search({ query: "second" }, controller.signal);
    expect(initializations()).toBe(1);
    const pending = provider.search({ query: "wait" }, controller.signal);
    const cancelled = expect(pending).rejects.toThrow(/cancel/i);
    await vi.waitFor(() => expect(fixture.calls).toHaveLength(3));
    controller.abort();
    await cancelled;
    expect(initializations()).toBe(1);
    await provider.search({ query: "after Stop" }, new AbortController().signal);
    expect(initializations()).toBe(2);
  } finally {
    await provider.close();
  }
});

it("discards the idle Exa connection when the Web access configuration is revoked", async () => {
  const fixture = mcp(() => text(source));
  vi.stubGlobal("fetch", fixture.fetch);
  const provider = new api.ConfiguredWebProvider({
    config: () => ({ enabled: true, provider: "exa", authentication: "anonymous" }),
    getKey: async () => undefined,
  });
  const turn = provider.forTurn();
  const signal = new AbortController().signal;
  const initializations = () => fixture.methods.filter((method) => method === "initialize").length;
  try {
    await turn.search({ query: "first" }, signal);
    await turn.search({ query: "second" }, signal);
    expect(initializations()).toBe(1);
    provider.revoke();
    await turn.search({ query: "after revocation" }, signal);
    expect(initializations()).toBe(2);
    turn.close();
    await expect(turn.search({ query: "closed" }, signal)).rejects.toThrow(/cancel/i);
    const next = provider.forTurn();
    await next.search({ query: "another turn" }, signal);
    expect(initializations()).toBe(3);
    next.close();
  } finally {
    turn.close();
    await provider.close();
    vi.unstubAllGlobals();
  }
});

it("reopens an expired MCP session once before completing the web request", async () => {
  let expired = false;
  const fixture = mcp(
    (_name, args) => {
      if (args.query === "retry" && !expired) {
        expired = true;
        return new Response(null, { status: 404 });
      }
      return text(source);
    },
    undefined,
    true,
  );
  const provider = new api.ExaWebProvider({ fetch: fixture.fetch, reuseConnection: true });
  const signal = new AbortController().signal;
  try {
    await provider.search({ query: "first" }, signal);
    expect((await provider.search({ query: "retry" }, signal)).sources).toHaveLength(1);
    expect(fixture.methods.filter((method) => method === "initialize")).toHaveLength(2);
    expect(fixture.calls.map(({ args }) => args.query)).toEqual(["first", "retry", "retry"]);
  } finally {
    await provider.close();
  }
});

it("cancels initialization before any tool call and rejects redirects", async () => {
  const controller = new AbortController();
  const stalled = vi.fn<typeof fetch>(
    (_input, init) =>
      new Promise((_resolve, reject) => {
        init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true });
      }),
  );
  const pending = new api.ExaWebProvider({ fetch: stalled }).search({ query: "topic" }, controller.signal);
  await vi.waitFor(() => expect(stalled).toHaveBeenCalledOnce());
  controller.abort();
  await expect(pending).rejects.toThrow(/cancel/i);
  const redirect = vi.fn<typeof fetch>(async (_input, init) => {
    expect(init?.redirect).toBe("error");
    return new Response(null, { status: 302, headers: { location: "https://other.example/" } });
  });
  await expect(
    new api.ExaWebProvider({ fetch: redirect }).search({ query: "topic" }, new AbortController().signal),
  ).rejects.toThrow(/unavailable/);
  expect(redirect).toHaveBeenCalledOnce();
});
