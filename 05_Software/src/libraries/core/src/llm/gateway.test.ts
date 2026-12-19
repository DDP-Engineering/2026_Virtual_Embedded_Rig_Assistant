import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import { defaultSettings } from "@vera/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { CredentialStore } from "../ports.js";
import type { LlmEvent, LlmGateway } from "./gateway.js";
import { scrub } from "./scrub.js";

let createPiAiGateway: typeof import("./providers.js")["createPiAiGateway"];
let resolveModelReference: typeof import("./gateway.js")["resolveModelReference"];
let testConnection: typeof import("./connection.js")["testConnection"];
beforeAll(async () => {
  expect(existsSync(new URL("./providers.ts", import.meta.url)), "configured model gateway exists").toBe(
    true,
  );
  ({ createPiAiGateway } = await import("./providers.js"));
  ({ resolveModelReference } = await import("./gateway.js"));
  ({ testConnection } = await import("./connection.js"));
});
const secret = "fictional-credential-private-123456";
const credentials: CredentialStore = {
  read: async () => ({ type: "api_key", key: secret }),
  list: async () => [],
  modify: async (_id, fn) => fn(undefined),
  delete: async () => {},
};
let servers: Server[] = [];
afterEach(async () => {
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
  servers = [];
});
async function endpoint(handler: RequestListener) {
  const server = createServer(handler);
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("address");
  return { server, url: `http://127.0.0.1:${address.port}/v1` };
}
function setup(url: string) {
  const settings = defaultSettings("00000000-0000-4000-8000-000000000001");
  settings.providers.custom = [
    {
      slug: "local",
      name: "Local",
      baseUrl: url,
      model: "org/model",
      contextWindow: 32768,
      maxOutputTokens: 4096,
    },
  ];
  const gateway = createPiAiGateway({
    settings: () => settings,
    credentials,
    scrub: (s) => scrub(s, [secret]),
    now: () => 0,
  });
  return { settings, gateway };
}
async function events(
  gateway: LlmGateway,
  output?: number,
  reasoning?: string,
  model = "custom:local/org/model",
  maskOutput?: () => boolean,
) {
  const results: LlmEvent[] = [];
  for await (const event of gateway.stream({
    model,
    ...(maskOutput ? { maskOutput } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    system: "system",
    messages: [{ role: "user", content: "hi", timestamp: 0 }],
    tools: [],
    signal: new AbortController().signal,
    ...(output ? { maxOutputTokens: output } : {}),
  }))
    results.push(event);
  return results;
}
describe("model gateway", () => {
  it("filters a browser tool revoked during credential resolution from the actual provider request", async () => {
    let browserAllowed = true;
    const received: string[] = [];
    const { url } = await endpoint(async (req, res) => {
      const parts: Buffer[] = [];
      for await (const chunk of req) parts.push(chunk);
      const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
      received.push(...body.tools.map((tool: { function: { name: string } }) => tool.function.name));
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        'data: {"id":"fixture","choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\n',
      );
      res.end("data: [DONE]\n\n");
    });
    const { settings } = setup(url);
    const gateway = createPiAiGateway({
      settings: () => settings,
      credentials: {
        ...credentials,
        async read(id, options) {
          await Promise.resolve();
          browserAllowed = false;
          return credentials.read(id, options);
        },
      },
      scrub: (text) => text,
      now: () => 0,
    });
    const emitted: LlmEvent[] = [];
    for await (const event of gateway.stream({
      model: "custom:local/org/model",
      system: "system",
      messages: [{ role: "user", content: "hi", timestamp: 0 }],
      tools: ["browser_open", "web_read"].map((name) => ({
        name,
        description: name,
        parameters: { type: "object", properties: {} },
      })),
      toolAvailable: (name) => name !== "browser_open" || browserAllowed,
      signal: new AbortController().signal,
    }))
      emitted.push(event);
    expect(received).toEqual(["web_read"]);
    expect(emitted.at(-1)?.type).toBe("done");
  });

  it("exposes the pinned OpenAI model list's input modalities", async () => {
    const { gateway } = setup("http://127.0.0.1:1/v1");
    const { models } = await gateway.models("openai");
    for (const [id, input] of [
      ["gpt-4.1", ["text", "image"]],
      ["gpt-5.4", ["text", "image"]],
    ] as const) {
      expect(models.find((model) => model.id === id)?.input).toEqual(input);
      expect(gateway.capabilities(`openai/${id}`).input).toEqual(input);
    }
  });

  it.each(["lmstudio", "ollama", "compatible"] as const)(
    "opts in to image input by exact model ID on a %s connection",
    async (provider) => {
      const modelIds = ["org/model", "org/model-text"];
      const { url } = await endpoint((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: modelIds.map((id) => ({ id })) }));
      });
      const { settings, gateway } = setup(url);
      const connection = settings.providers.custom[0];
      if (!connection) throw Error("custom configuration");
      connection.slug = provider;
      if (provider === "lmstudio") {
        connection.protocol = "lmstudio";
        connection.models = modelIds.map((id) => ({
          id,
          name: id,
          contextWindow: 32768,
          maxOutputTokens: 4096,
          reasoningOptions: [],
        }));
      }
      const slot = `custom:${provider}`;
      const vision = `${slot}/org/model`;
      const text = `${slot}/org/model-text`;
      expect(gateway.capabilities(vision).input).toEqual(["text"]);
      settings.providers.custom.push({ ...connection, slug: "second", name: "Second" });
      connection.imageModels = ["org/model"];
      expect(gateway.capabilities(vision).input).toEqual(["text", "image"]);
      expect(gateway.collections.api.getModel(slot, "org/model")?.input).toEqual(["text", "image"]);
      expect(gateway.capabilities(text).input).toEqual(["text"]);
      expect(gateway.capabilities("custom:second/org/model").input).toEqual(["text"]);
      expect((await gateway.models(slot)).models).toEqual([
        expect.objectContaining({ reference: vision, input: ["text", "image"] }),
        expect.objectContaining({ reference: text, input: ["text"] }),
      ]);
    },
  );

  it.each(["stop", secret])("scrubs all assistant metadata on terminal reason %s", async (finish) => {
    const retained = "fictional-retained-key-do-not-return";
    const { url } = await endpoint((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({ id: secret, model: retained, choices: [{ index: 0, delta: { content: "OK", reasoning_details: [{ type: "reasoning.encrypted", data: retained, id: secret }] }, finish_reason: finish }] })}\n\n`,
      );
      res.end("data: [DONE]\n\n");
    });
    const { settings } = setup(url);
    const gateway = createPiAiGateway({
      settings: () => settings,
      credentials,
      now: () => 0,
      knownSecrets: () => [secret, retained],
      scrub: (s) => scrub(s, [secret, retained]),
    });
    const out = await events(gateway);
    expect(JSON.stringify(out)).not.toContain(secret);
    expect(JSON.stringify(out)).not.toContain(retained);
    const last = out.at(-1);
    // An unknown finish reason ends a complete reply normally (U20 of the 2026-12-19 review), still scrubbed.
    expect(last?.type).toBe("done");
    if (last?.type === "done" || last?.type === "error") {
      const message = last.type === "done" ? last.message : last.partial;
      expect(message).toMatchObject({
        role: "assistant",
        responseId: "[REDACTED]",
        responseModel: "[REDACTED]",
      });
      expect(message?.content.find((c) => c.type === "thinking")).toHaveProperty("thinkingSignature");
    }
  });
  it.each([200, 500])("uses host Clock for terminal assistant messages on HTTP %i", async (status) => {
    const { url } = await endpoint((_req, res) => {
      if (status === 500)
        return void res
          .writeHead(500, { "content-type": "application/json" })
          .end(JSON.stringify({ error: { message: "unavailable" } }));
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({ id: "clock", choices: [{ index: 0, delta: { content: "OK" }, finish_reason: "stop" }] })}\n\n`,
      );
      res.end("data: [DONE]\n\n");
    });
    const last = (await events(setup(url).gateway)).at(-1);
    if (last?.type !== "done" && last?.type !== "error") throw Error("terminal response");
    expect(last.type === "done" ? last.message.timestamp : last.partial?.timestamp).toBe(0);
  });
  it("scrubs host and injected gateway failures in connection results", async () => {
    const { gateway } = setup("http://127.0.0.1:1/v1");
    const failing: LlmGateway = {
      ...gateway,
      models: async () => {
        throw new Error(secret);
      },
      capabilities: () => {
        throw new Error(secret);
      },
    };
    const result = await testConnection(
      failing,
      "custom:local",
      undefined,
      undefined,
      () => 0,
      (s) => scrub(s, [secret]),
    );
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(result.steps).toHaveLength(4);
  });
  it("lists the static OpenAI catalog before auth without network and ignores ambient keys", async () => {
    const { gateway } = setup("http://127.0.0.1:1/v1");
    expect((await gateway.models("openai")).models.length).toBeGreaterThan(0);
    const cols = gateway.collections;
    expect(cols.api.getModels("openai").length).toBeGreaterThan(0);
  });
  it("scrubs secrets spanning text deltas and preserves final usage", async () => {
    const { url } = await endpoint((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const text of [secret.slice(0, 12), secret.slice(12), " safe"])
        res.write(
          `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "org/model", choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`,
        );
      res.write(
        `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "org/model", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 6, total_tokens: 11 } })}\n\n`,
      );
      res.end("data: [DONE]\n\n");
    });
    const out = await events(setup(url).gateway);
    const text = out
      .filter((e) => e.type === "text")
      .map((e) => (e.type === "text" ? e.delta : ""))
      .join("");
    expect(text).not.toContain(secret);
    expect(text).toContain("[REDACTED]");
    expect(out.at(-1)).toMatchObject({ type: "done", message: { usage: { input: 5, output: 6 } } });
  });
  it("resolves exact session then workbench then app references, keeping model slashes", () => {
    expect(resolveModelReference("custom:a/org/model", "openai/b", "openai/c")).toBe("custom:a/org/model");
    expect(resolveModelReference(null, "openai/b", "openai/c")).toBe("openai/b");
    expect(resolveModelReference(undefined, null, "openai/c")).toBe("openai/c");
    // No model anywhere names the setup step instead of "The request is invalid."
    expect(() => resolveModelReference(null, null, null)).toThrow(
      expect.objectContaining({ code: "INVALID", messageKey: "provider.noModel" }),
    );
    expect(() => resolveModelReference("invalid", null, "openai/c")).toThrow();
  });
  it("keeps subscription OAuth-only and exposes fresh bounded capabilities before streaming", () => {
    const { settings, gateway } = setup("http://127.0.0.1:1/v1");
    expect(gateway.collections.subscription.getProviders().map((p) => p.id)).toEqual(["openai"]);
    expect(Object.keys(gateway.collections.subscription.getProviders()[0]?.auth ?? {})).toEqual(["oauth"]);
    expect(gateway.collections.api.getProviders().map((p) => p.id)).toEqual(["openai", "custom:local"]);
    expect(gateway.capabilities("custom:local/org/model")).toMatchObject({
      contextWindow: 32768,
      maxOutputTokens: 4096,
      inputBudget: 27033,
      safetyMargin: 1639,
    });
    expect(gateway.capabilities("custom:local/org/model", 99999).maxOutputTokens).toBe(4096);
    const custom = settings.providers.custom[0];
    if (!custom) throw Error("custom configuration");
    custom.contextWindow = 8192;
    custom.maxOutputTokens = 2048;
    expect(gateway.capabilities("custom:local/org/model")).toMatchObject({
      contextWindow: 8192,
      inputBudget: 5120,
    });
    custom.contextWindow = 1000;
    expect(() => gateway.capabilities("custom:local/org/model")).toThrow();
  });
  it("lists actual custom IDs with configured budgets and retains configured model", async () => {
    const { url } = await endpoint((_req, res) =>
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ data: [{ id: "found" }] })),
    );
    const { gateway } = setup(url);
    const catalog = await gateway.models("custom:local");
    expect(catalog.reachability).toBe("pass");
    expect(catalog.models.map((m) => m.id)).toEqual(["org/model", "found"]);
    expect(catalog.models[1]).toMatchObject({ contextWindow: 32768, maxOutputTokens: 4096 });
  });
  it.each(["bad model", "bad\nmodel"])(
    "rejects malformed discovered ID %j at the core catalog boundary",
    async (id) => {
      const { url } = await endpoint((req, res) => {
        if (req.url?.endsWith("/models"))
          return void res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify({ data: [{ id }] }));
        res
          .writeHead(401, { "content-type": "application/json" })
          .end(JSON.stringify({ error: { message: "denied" } }));
      });
      const { gateway } = setup(url);
      await expect(gateway.models("custom:local")).rejects.toMatchObject({ code: "PROVIDER" });
      const result = await testConnection(gateway, "custom:local");
      expect(result.steps).toHaveLength(4);
      expect(result.steps[0]).toMatchObject({
        step: "reachability",
        status: "fail",
        error: { code: "PROVIDER" },
      });
    },
  );
  it("skips unsupported listing and runs conservative scripted tool/stream requests through pi-ai", async () => {
    const payloads: Record<string, unknown>[] = [];
    const { url } = await endpoint((req, res) => {
      if (req.url?.endsWith("/models")) return void res.writeHead(404).end();
      let data = "";
      req.on("data", (b) => (data += b));
      req.on("end", () => {
        const body = JSON.parse(data);
        payloads.push(body);
        res.writeHead(200, { "content-type": "text/event-stream" });
        const send = (delta: unknown, finish: unknown = null) =>
          res.write(
            `data: ${JSON.stringify({ id: "script", object: "chat.completion.chunk", created: 0, model: "org/model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
          );
        if (body.tools) {
          send({
            tool_calls: [
              {
                index: 0,
                id: "call_echo",
                type: "function",
                function: { name: "echo", arguments: '{"text":"OK"}' },
              },
            ],
          });
          send({}, "tool_calls");
        } else {
          send({ content: "O" });
          send({ content: "K" });
          send({}, "stop");
        }
        res.end("data: [DONE]\n\n");
      });
    });
    const { gateway } = setup(url);
    const result = await testConnection(gateway, "custom:local");
    expect(result.steps.map((s) => [s.step, s.status])).toEqual([
      ["reachability", "skipped"],
      ["authentication", "pass"],
      ["tools", "pass"],
      ["streaming", "pass"],
    ]);
    expect(payloads.length).toBe(3);
    for (const body of payloads) {
      expect(body).not.toHaveProperty("store");
      expect(body).not.toHaveProperty("reasoning_effort");
      expect(JSON.stringify(body)).not.toContain('"developer"');
    }
  });
  it.each([true, false])(
    "probes streaming beyond a single-token OK and still rejects coalesced text (chunked=%s)",
    async (chunked) => {
      const { url } = await endpoint((req, res) => {
        if (req.method === "GET")
          return void res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify({ data: [{ id: "org/model" }] }));
        let data = "";
        req.on("data", (part) => {
          data += part;
        });
        req.on("end", () => {
          const body = JSON.parse(data);
          res.writeHead(200, { "content-type": "text/event-stream" });
          const send = (delta: unknown, finish: string | null = null) =>
            res.write(
              `data: ${JSON.stringify({ id: "short-ok", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
            );
          if (body.tools) {
            send({
              tool_calls: [
                {
                  index: 0,
                  id: "echo",
                  type: "function",
                  function: { name: "echo", arguments: '{"text":"OK"}' },
                },
              ],
            });
            send({}, "tool_calls");
          } else {
            const short = body.messages.at(-1)?.content === "Reply with OK.";
            const words = short
              ? ["OK"]
              : ["This ", "connection ", "supports ", "incremental ", "streaming."];
            for (const content of chunked ? words : [words.join("")]) send({ content });
            send({}, "stop");
          }
          res.end("data: [DONE]\n\n");
        });
      });
      const result = await testConnection(setup(url).gateway, "custom:local");
      expect(result.steps.map((s) => s.status)).toEqual(["pass", "pass", "pass", chunked ? "pass" : "fail"]);
    },
  );
  it.each([
    [401, "auth"],
    [403, "auth"],
    [429, "rate_limit"],
    [400, "context"],
    [500, "provider"],
  ])("maps HTTP %i safely with retry-after and no automatic retry", async (status, reason) => {
    let calls = 0;
    const { url } = await endpoint((_req, res) => {
      calls++;
      res.writeHead(status, { "content-type": "application/json", "retry-after": "7" }).end(
        JSON.stringify({
          error: {
            message: `${status === 400 ? "maximum context length exceeded" : "rejected"} ${secret}`,
          },
        }),
      );
    });
    const result = await events(setup(url).gateway);
    const last = result.at(-1);
    expect(last).toMatchObject({ type: "error", error: { code: "PROVIDER", params: { reason } } });
    if (status === 429) expect(last).toMatchObject({ error: { params: { retryAfter: "7" } } });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(calls).toBe(1);
  });
  it.each([
    "the request exceeds the available context size, try increasing it",
    "prompt is too long: 210000 tokens > 200000 maximum",
  ])("recognizes the context overflow wording %j", async (message) => {
    const { url } = await endpoint((_req, res) => {
      res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: { message } }));
    });
    expect((await events(setup(url).gateway)).at(-1)).toMatchObject({
      type: "error",
      error: { code: "PROVIDER", messageKey: "provider.context", params: { reason: "context" } },
    });
  });
  it.each([
    [413, { message: "rejected" }],
    [400, { code: "image_too_large", message: "rejected" }],
    [422, { message: "Too many images" }],
  ])("identifies a size refusal with HTTP %i", async (status, error) => {
    let calls = 0;
    const { url } = await endpoint((_req, res) => {
      calls++;
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error }));
    });
    expect((await events(setup(url).gateway)).at(-1)).toMatchObject({
      type: "error",
      error: { code: "PROVIDER", messageKey: "provider.requestTooLarge" },
    });
    expect(calls).toBe(1);
  });
  it("maps refused connection OFFLINE and rejects unknown providers/models without network", async () => {
    const { url, server } = await endpoint((_req, res) => res.end());
    await new Promise<void>((r) => server.close(() => r()));
    servers = [];
    expect((await events(setup(url).gateway)).at(-1)).toMatchObject({
      type: "error",
      error: { code: "OFFLINE" },
    });
    const gateway = setup(url).gateway;
    expect(() => gateway.capabilities("chatgpt/model")).toThrow();
    expect(() => gateway.capabilities("openai/invented-model")).toThrow();
  });
  it("asks for a new sign-in when the ChatGPT subscription has none", async () => {
    const { gateway } = setup("http://127.0.0.1:9/v1");
    const signedOut = { code: "PROVIDER", messageKey: "provider.signedOut" };
    await expect(gateway.prepareModel?.("chatgpt/model")).rejects.toMatchObject(signedOut);
    expect((await events(gateway, undefined, undefined, "chatgpt/model")).at(-1)).toMatchObject({
      type: "error",
      error: signedOut,
    });
  });
  it("maps a connection that closes during the reply OFFLINE, not as a provider failure", async () => {
    const { url } = await endpoint((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({ id: "cut", choices: [{ index: 0, delta: { content: "Partial" }, finish_reason: null }] })}\n\n`,
        () => res.socket?.destroy(),
      );
    });
    expect((await events(setup(url).gateway)).at(-1)).toMatchObject({
      type: "error",
      error: { code: "OFFLINE", messageKey: "errors.OFFLINE" },
    });
  });
});

// REQ-NFR-543124b7, REQ-FUNC-25254fe8
it("waits for response headers up to the custom connection's timeout, 300 s by default and 30 s for OpenAI", async () => {
  const settings = defaultSettings("00000000-0000-4000-8000-000000000001");
  const custom = {
    baseUrl: "http://127.0.0.1:1/v1",
    model: "m",
    contextWindow: 32768,
    maxOutputTokens: 4096,
  };
  const curatedSlug = "preset-deadbeef-0000-4000-8000-000000000002";
  const curatedRef = `custom:${curatedSlug}/m`;
  const curatedBase = "https://models.example.test/v1";
  settings.providers.custom = [
    { ...custom, slug: "slow", name: "Slow", responseTimeoutSeconds: 45 },
    { ...custom, slug: "plain", name: "Plain" },
    {
      ...custom,
      slug: curatedSlug,
      name: "Curated",
      baseUrl: curatedBase,
      preset: { id: "test-timeout", binding: "default" },
      responseTimeoutSeconds: 17,
    },
  ];
  let calls = 0;
  // A server that never answers: the request ends only when the SDK's own timer aborts it.
  const hang: typeof fetch = (_input, init) => {
    calls++;
    return new Promise((_resolve, reject) =>
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), {
        once: true,
      }),
    );
  };
  const gateway = createPiAiGateway({
    settings: () => settings,
    credentials,
    scrub: (s) => s,
    now: () => 0,
    fetch: hang,
    presets: [
      {
        id: "test-timeout",
        label: "Curated",
        protocol: "openai-completions",
        authentication: "bearer",
        bindings: [{ id: "default", inference: curatedBase, catalog: { kind: "manual" } }],
      },
    ],
  });
  expect(gateway.responseTimeoutMs?.("custom:slow/m")).toBe(45000);
  expect(gateway.responseTimeoutMs?.("custom:plain/m")).toBe(300000);
  expect(gateway.responseTimeoutMs?.(curatedRef)).toBe(17000);
  expect(gateway.responseTimeoutMs?.("openai/gpt-4.1")).toBeUndefined();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    for (const [model, seconds] of [
      ["custom:slow/m", 45],
      ["custom:plain/m", 300],
      [curatedRef, 17],
      ["openai/gpt-4.1", 30],
    ] as const) {
      const before = calls;
      let settled = false;
      const result = events(gateway, undefined, undefined, model).finally(() => {
        settled = true;
      });
      while (calls === before) await new Promise((resolve) => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(settled, model).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect((await result).at(-1), model).toMatchObject({
        type: "error",
        aborted: false,
        error: { code: "PROVIDER", messageKey: "provider.timeout", params: { reason: "timeout", seconds } },
      });
    }
    // A caller abort during the header wait stays an abort, not a timeout.
    const before = calls;
    const caller = new AbortController();
    const seen: LlmEvent[] = [];
    const run = (async () => {
      for await (const event of gateway.stream({
        model: "custom:slow/m",
        system: "system",
        messages: [{ role: "user", content: "hi", timestamp: 0 }],
        tools: [],
        signal: caller.signal,
      }))
        seen.push(event);
    })();
    while (calls === before) await new Promise((resolve) => setImmediate(resolve));
    caller.abort();
    await run;
    expect(seen.at(-1)).toMatchObject({ type: "error", aborted: true });
    expect(
      seen.some((event) => event.type === "error" && event.error.messageKey === "provider.timeout"),
    ).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

// REQ-FUNC-73ca575e
it("waits for hosted response headers as long as the host's header wait, read at each request", async () => {
  const settings = defaultSettings("00000000-0000-4000-8000-000000000001");
  settings.providers.custom = [
    {
      baseUrl: "http://127.0.0.1:1/v1",
      model: "m",
      contextWindow: 32768,
      maxOutputTokens: 4096,
      slug: "slow",
      name: "Slow",
      responseTimeoutSeconds: 45,
    },
  ];
  let calls = 0;
  const hang: typeof fetch = (_input, init) => {
    calls++;
    return new Promise((_resolve, reject) =>
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), {
        once: true,
      }),
    );
  };
  let wait = 12_000;
  const gateway = createPiAiGateway({
    settings: () => settings,
    credentials,
    scrub: (s) => s,
    now: () => 0,
    fetch: hang,
    headerWaitMs: () => wait,
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    for (const [model, seconds, next] of [
      ["openai/gpt-4.1", 12, 90_000],
      ["openai/gpt-4.1", 90, 90_000],
      // A custom endpoint keeps its own wait.
      ["custom:slow/m", 45, 90_000],
    ] as const) {
      const before = calls;
      let settled = false;
      const result = events(gateway, undefined, undefined, model).finally(() => {
        settled = true;
      });
      while (calls === before) await new Promise((resolve) => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(settled, model).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect((await result).at(-1), model).toMatchObject({
        error: { messageKey: "provider.timeout", params: { reason: "timeout", seconds } },
      });
      wait = next;
    }
  } finally {
    vi.useRealTimers();
  }
});

// REQ-REL-25ceaa1d
it("reports provider activity for every streamed reasoning delta", async () => {
  const chunk = (delta: object, finish: string | null = null) =>
    `data: ${JSON.stringify({ id: "test", model: "org/model", choices: [{ index: 0, delta, finish_reason: finish }] })}

`;
  const answer = `${chunk({ content: "OK" }, "stop")}data: [DONE]

`;
  const count = async (body: string) => {
    const { url } = await endpoint((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(body);
    });
    let activity = 0;
    const seen: LlmEvent[] = [];
    for await (const event of setup(url).gateway.stream({
      model: "custom:local/org/model",
      system: "system",
      messages: [{ role: "user", content: "hi", timestamp: 0 }],
      tools: [],
      signal: new AbortController().signal,
      onActivity: () => {
        activity++;
      },
    }))
      seen.push(event);
    expect(seen.at(-1)?.type).toBe("done");
    return activity;
  };
  const plain = await count(answer);
  const reasoning = await count(
    `${chunk({ reasoning_content: "a" })}${chunk({ reasoning_content: "b" })}${chunk({ reasoning_content: "c" })}${answer}`,
  );
  // The three reasoning deltas each add at least one activity report beyond the same answer without them.
  expect(reasoning - plain).toBeGreaterThanOrEqual(3);
});

// H2 of the 2026-12-18 review: 1,048,576 tokens saved at setup, 96,000 loaded by LM Studio.
it("budgets an LM Studio model for the context the server loaded when it is smaller than the saved one", async () => {
  const { url } = await endpoint((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ id: "t", model: "org/model", choices: [{ index: 0, delta: { content: "OK" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  const settings = defaultSettings("00000000-0000-4000-8000-000000000001");
  settings.providers.custom = [
    {
      slug: "local",
      name: "Local",
      baseUrl: url,
      model: "org/model",
      contextWindow: 32768,
      maxOutputTokens: 4096,
      protocol: "lmstudio",
      models: [
        {
          id: "org/model",
          name: "Big",
          maxContextWindow: 1048576,
          contextWindow: 1048576,
          maxOutputTokens: 16384,
          reasoningOptions: [],
        },
      ],
    },
  ];
  const loaded = new Map<string, number>();
  const used: string[] = [];
  const gateway = createPiAiGateway({
    settings: () => settings,
    credentials,
    scrub: (s) => s,
    now: () => 0,
    loadedContextWindow: (provider, id) => loaded.get(`${provider}/${id}`),
    localModelUsed: (provider) => used.push(provider),
  });
  // Unknown until the server reports a loaded instance: the saved value stands.
  expect(gateway.capabilities("custom:local/org/model").contextWindow).toBe(1048576);
  await events(gateway);
  // Reading the limits and ending a request both let the host read the loaded context again.
  expect(used).toEqual(["custom:local", "custom:local"]);
  loaded.set("custom:local/org/model", 96000);
  expect(gateway.capabilities("custom:local/org/model").contextWindow).toBe(96000);
  expect((await gateway.models("custom:local")).models[0]?.contextWindow).toBe(96000);
  // A loaded context larger than the saved one does not raise it: the user's value is a ceiling.
  loaded.set("custom:local/org/model", 2_000_000);
  expect(gateway.capabilities("custom:local/org/model").contextWindow).toBe(1048576);
  // A small loaded context lowers the saved output too, so input room remains and the model answers.
  loaded.set("custom:local/org/model", 8192);
  const small = gateway.capabilities("custom:local/org/model");
  expect(small).toMatchObject({ contextWindow: 8192, maxOutputTokens: 2048 });
  expect(small.inputBudget).toBeGreaterThan(5000);
  expect((await events(gateway)).at(-1)?.type).toBe("done");
});

it("uses per-model discovered context and optional LM Studio generation parameters", async () => {
  const payloads: Record<string, unknown>[] = [];
  const { url } = await endpoint((req, res) => {
    let raw = "";
    req.on("data", (part) => {
      raw += part;
    });
    req.on("end", () => {
      payloads.push(JSON.parse(raw));
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ id: "test", model: "org/model", choices: [{ index: 0, delta: { content: "OK" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  const { settings, gateway } = setup(url);
  const local = settings.providers.custom[0];
  if (!local) throw Error("Missing local provider");
  local.protocol = "lmstudio";
  local.models = [
    {
      id: "org/model",
      name: "First",
      maxContextWindow: 262144,
      loadedContextWindow: 65536,
      contextWindow: 65536,
      maxOutputTokens: 4096,
      reasoningOptions: ["off", "on", "xhigh"],
      reasoningDefault: "xhigh",
      reasoning: "off",
      temperature: 0,
    },
    { id: "other", name: "Second", contextWindow: 32768, maxOutputTokens: 2048, reasoningOptions: [] },
  ];
  expect(gateway.capabilities("custom:local/org/model").reasoningOptions).toEqual(["off", "on", "xhigh"]);
  expect(gateway.capabilities("custom:local/org/model").contextWindow).toBe(65536);
  expect(gateway.capabilities("custom:local/other").contextWindow).toBe(32768);
  expect((await gateway.models("custom:local")).models.map((m) => m.contextWindow)).toEqual([65536, 32768]);
  await events(gateway);
  expect(payloads[0]).toMatchObject({ temperature: 0, reasoning_effort: "none" });
  const profile = local.models[0];
  if (!profile) throw Error("Missing model");
  profile.reasoning = "on";
  await events(gateway);
  expect(payloads[1]).toMatchObject({ reasoning_effort: "xhigh" });
  delete profile.reasoning;
  delete profile.temperature;
  await events(gateway);
  expect(payloads[2]).not.toHaveProperty("temperature");
  expect(payloads[2]).not.toHaveProperty("reasoning_effort");
  profile.reasoning = "off";
  await events(gateway, undefined, "xhigh");
  expect(payloads[3]).toMatchObject({ reasoning_effort: "xhigh" });
  await events(gateway, undefined, "invented");
  expect(payloads).toHaveLength(4);
  expect((await gateway.models("custom:local")).models[0]?.reasoningOptions).toEqual(["off", "on", "xhigh"]);
});

it("sends the OpenAI API model's output budget and keeps input room on smaller models", async () => {
  const payloads: Record<string, unknown>[] = [];
  const gateway = createPiAiGateway({
    settings: () => defaultSettings("00000000-0000-4000-8000-000000000001"),
    now: () => 0,
    scrub: (text) => text,
    credentials: {
      ...credentials,
      read: async () => ({ type: "api_key", key: "sk-synthetic-openai-test-key" }),
    },
    fetch: async (input, init) => {
      expect(String(input)).toBe("https://api.openai.com/v1/responses");
      payloads.push(JSON.parse(String(init?.body)));
      return Response.json({ error: { message: "fixture" } }, { status: 500 });
    },
  });
  expect(gateway.capabilities("openai/gpt-5.4").maxOutputTokens).toBe(128_000);
  // o3 declares 100k output in a 200k window: the output is capped so half the usable window stays for input.
  expect(gateway.capabilities("openai/o3")).toMatchObject({
    maxOutputTokens: 95_000,
    inputBudget: 95_000,
  });
  await events(gateway, undefined, undefined, "openai/gpt-5.4");
  await events(gateway, 32_000, undefined, "openai/gpt-5.4");
  expect(payloads.map((payload) => payload.max_output_tokens)).toEqual([128_000, 32_000]);
});

it("loads ChatGPT models and native reasoning from the account catalog, including future models", async () => {
  const settings = defaultSettings("00000000-0000-4000-8000-000000000001");
  let access = "fictional-oauth-a",
    loads = 0;
  let now = 0;
  let catalogStatus = 200;
  let cacheControl = "max-age=1";
  const payloads: Record<string, unknown>[] = [];
  const gateway = createPiAiGateway({
    settings: () => settings,
    now: () => now,
    scrub: (s) => s,
    credentials: {
      ...credentials,
      read: async () => ({
        type: "oauth",
        access,
        refresh: "fictional-refresh",
        expires: Date.now() + 3600000,
      }),
    },
    fetch: async (input, init) => {
      const url = String(input);
      if (url === "https://api.openai.com/v1/models") {
        loads++;
        if (catalogStatus !== 200) return Response.json({}, { status: catalogStatus });
        expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${access}`);
        return Response.json(
          {
            models: [
              {
                slug: "future-reasoner",
                display_name: "Future reasoner",
                visibility: "list",
                context_window: 128000,
                max_output_tokens: 48_000,
                supported_reasoning_levels: [
                  { effort: "ultra", description: "Codex client orchestration" },
                  { effort: access.endsWith("a") ? "future_effort" : "low", description: "From server" },
                ],
                default_reasoning_level: "future_effort",
              },
            ],
          },
          { headers: { "cache-control": cacheControl } },
        );
      }
      expect(url).toBe("https://api.openai.com/v1/responses");
      payloads.push(JSON.parse(String(init?.body)));
      return Response.json({ error: { message: "fixture" } }, { status: 500 });
    },
  });
  expect((await gateway.models("chatgpt")).models.map((m) => m.id)).toEqual(["future-reasoner"]);
  expect(gateway.selectedModel("chatgpt")).toBe("future-reasoner");
  expect(gateway.capabilities("chatgpt/future-reasoner")).toMatchObject({
    maxOutputTokens: 48_000,
    inputBudget: 73_600,
  });
  expect(gateway.capabilities("chatgpt/future-reasoner").reasoningOptions).toEqual(["future_effort"]);
  await gateway.models("chatgpt");
  expect(loads).toBe(1);
  await events(gateway, undefined, "future_effort", "chatgpt/future-reasoner");
  expect(payloads.at(-1)).toMatchObject({ reasoning: { effort: "future_effort" } });
  expect(payloads.at(-1)).not.toHaveProperty("max_output_tokens");
  await events(gateway, undefined, undefined, "chatgpt/future-reasoner");
  expect(payloads.at(-1)).not.toHaveProperty("reasoning.effort");
  now = 1_001;
  catalogStatus = 503;
  await gateway.prepareModel?.("chatgpt/future-reasoner");
  expect(gateway.capabilities("chatgpt/future-reasoner").reasoningOptions).toEqual(["future_effort"]);

  catalogStatus = 401;
  await expect(gateway.models("chatgpt")).rejects.toBeDefined();
  catalogStatus = 503;
  await expect(gateway.models("chatgpt")).rejects.toBeDefined();
  expect(() => gateway.capabilities("chatgpt/future-reasoner")).toThrow();

  access = "fictional-oauth-b";
  catalogStatus = 200;
  cacheControl = "max-age=1, must-revalidate";
  await gateway.models("chatgpt");
  expect(gateway.capabilities("chatgpt/future-reasoner").reasoningOptions).toEqual(["low"]);
  now = 2_002;
  catalogStatus = 503;
  await expect(gateway.models("chatgpt")).rejects.toBeDefined();

  access = "fictional-oauth-c";
  await expect(gateway.models("chatgpt")).rejects.toBeDefined();
  expect(() => gateway.capabilities("chatgpt/future-reasoner")).toThrow();
});

it("isolates cancellation of callers sharing ChatGPT catalog discovery", async () => {
  let finish!: (response: Response) => void,
    started!: () => void,
    loads = 0;
  const ready = new Promise<void>((r) => {
    started = r;
  });
  const gateway = createPiAiGateway({
    settings: () => defaultSettings("00000000-0000-4000-8000-000000000001"),
    now: () => 0,
    scrub: (s) => s,
    credentials: {
      ...credentials,
      read: async () => ({
        type: "oauth",
        access: "fictional-oauth",
        refresh: "fictional-refresh",
        accountId: "account_fixture",
        expires: Date.now() + 3600000,
      }),
    },
    fetch: async (url, init) => {
      expect(String(url)).toBe("https://api.openai.com/v1/models");
      expect(new Headers(init?.headers).get("ChatGPT-Account-ID")).toBe("account_fixture");
      loads++;
      started();
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    },
  });
  const controller = new AbortController();
  const result = Promise.allSettled([
    gateway.models("chatgpt", controller.signal),
    gateway.models("chatgpt"),
  ]);
  await ready;
  await new Promise<void>((r) => setTimeout(r, 0));
  controller.abort();
  finish(
    Response.json({
      models: [
        {
          slug: "future",
          display_name: "Future",
          visibility: "list",
          context_window: 32000,
          supported_reasoning_levels: [{ effort: "high" }],
        },
      ],
    }),
  );
  const [first, second] = await result;
  expect(first?.status).toBe("rejected");
  expect(second?.status).toBe("fulfilled");
  expect(loads).toBe(1);
});

for (const agent of [true, false])
  for (const exports of [true, false])
    for (const display of [true, false])
      for (const runs of [true, false]) {
        it(`protects provider errors and connection tests with agent=${agent}, exports=${exports}, display=${display}, runs=${runs}`, async () => {
          const { url } = await endpoint((req, res) => {
            if (req.url?.endsWith("/models"))
              return void res
                .writeHead(200, { "content-type": "application/json" })
                .end(JSON.stringify({ data: [{ id: "org/model" }] }));
            res
              .writeHead(500, { "content-type": "application/json" })
              .end(JSON.stringify({ error: { message: secret } }));
          });
          const { gateway, settings } = setup(url);
          settings.privacy = { mask: { agent, exports, display, runs } };
          const output = await events(gateway, undefined, undefined, "custom:local/org/model", () => agent);
          expect(output.at(-1)?.type).toBe("error");
          expect(JSON.stringify(output)).not.toContain(secret);
          const connection = await testConnection(
            gateway,
            "custom:local",
            "org/model",
            undefined,
            () => 0,
            (s) => scrub(s, [secret]),
          );
          expect(connection.steps.some((step) => step.status === "fail")).toBe(true);
          expect(JSON.stringify(connection)).not.toContain(secret);
        });
      }

it.each([true, false])("streams split model text using live request output masking=%s", async (enabled) => {
  const { url } = await endpoint((_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const content of [secret.slice(0, 10), secret.slice(10), " suffix"])
      res.write(
        `data: ${JSON.stringify({ id: "mask", choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`,
      );
    res.write(
      `data: ${JSON.stringify({ id: "mask", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
    );
    res.end("data: [DONE]\n\n");
  });
  const out = await events(setup(url).gateway, undefined, undefined, "custom:local/org/model", () => enabled);
  const text = out
    .filter((event) => event.type === "text")
    .map((event) => (event.type === "text" ? event.delta : ""))
    .join("");
  expect(text).toContain(enabled ? "[REDACTED]" : secret);
  expect(JSON.stringify(out.at(-1))).toContain(enabled ? "[REDACTED]" : secret);
});

it("gives a curated connection's other models the limits saved for them, capped by the model's own", () => {
  const settings = defaultSettings("00000000-0000-4000-8000-000000000001");
  const slug = "preset-deadbeef-0000-4000-8000-000000000003";
  const base = "https://models.example.test/v1";
  settings.providers.custom = [
    {
      slug,
      name: "Curated",
      baseUrl: base,
      preset: { id: "test-limits", binding: "default" },
      model: "main",
      contextWindow: 65536,
      maxOutputTokens: 8192,
      enabledModels: ["main", "open", "capped", "unset"],
      modelLimits: [
        { id: "open", contextWindow: 131072, maxOutputTokens: 32768 },
        { id: "capped", contextWindow: 131072, maxOutputTokens: 32768 },
      ],
    },
  ];
  const gateway = createPiAiGateway({
    settings: () => settings,
    credentials,
    scrub: (s) => s,
    now: () => 0,
    presets: [
      {
        id: "test-limits",
        label: "Curated",
        protocol: "openai-completions",
        authentication: "bearer",
        bindings: [
          {
            id: "default",
            inference: base,
            catalog: { kind: "manual" },
            models: [
              { id: "main", name: "Main" },
              { id: "open", name: "Open", contextWindow: 131072 },
              { id: "capped", name: "Capped", contextWindow: 131072, maxOutputTokens: 16384 },
              { id: "unset", name: "Unset", contextWindow: 131072 },
            ],
          },
        ],
      },
    ],
  });
  const limits = (id: string) => gateway.capabilities(`custom:${slug}/${id}`);
  expect(limits("main")).toMatchObject({ contextWindow: 65536, maxOutputTokens: 8192 });
  expect(limits("open")).toMatchObject({ contextWindow: 131072, maxOutputTokens: 32768 });
  // The model's documented maximum still caps the saved value.
  expect(limits("capped").maxOutputTokens).toBe(16384);
  // A model without saved limits keeps the independent default.
  expect(limits("unset").maxOutputTokens).toBe(4096);
});

// G3 of the 2026-12-19 review: the arguments are parsed leniently for display, so cut text became a short `write`.
it("flags tool calls whose streamed argument text is not whole JSON, even when the server says tool_calls", async () => {
  const chunk = (delta: object, finish: string | null = null) =>
    `data: ${JSON.stringify({ id: "test", model: "org/model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const call = (index: number, args: string) =>
    chunk({
      tool_calls: [
        { index, id: `call_${index}`, type: "function", function: { name: "write", arguments: args } },
      ],
    });
  const body = [
    call(0, '{"path":"a.c","content":"printf("hi");"}'),
    call(1, '{"path":"b.c","content":"int main(void) {'),
    call(2, '{"path":"c.c","content":"line 1\nline 2"}'),
    call(3, '{"path":"d.c",'),
    chunk({ tool_calls: [{ index: 3, function: { arguments: '"content":"ok"}' } }] }),
    call(4, ""),
    chunk({}, "tool_calls"),
    "data: [DONE]\n\n",
  ].join("");
  const { url } = await endpoint((_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(body);
  });
  const seen: LlmEvent[] = [];
  for await (const event of setup(url).gateway.stream({
    model: "custom:local/org/model",
    system: "system",
    messages: [{ role: "user", content: "write", timestamp: 0 }],
    tools: [],
    signal: new AbortController().signal,
  }))
    seen.push(event);
  const done = seen.at(-1);
  if (done?.type !== "done") throw Error(`Expected done, got ${JSON.stringify(done)}`);
  const calls = done.message.content.flatMap((part, index) =>
    part.type === "toolCall" ? [[index, part.id] as const] : [],
  );
  const flagged = (done.invalidArguments ?? []).map((index) => calls.find(([at]) => at === index)?.[1]);
  // Unescaped quotes and cut text are flagged; a raw newline (repaired), split deltas and no text are not.
  expect(flagged.sort()).toEqual(["call_0", "call_1"]);
});

// U20 of the 2026-12-19 review: these refusals showed the server's raw JSON, and a quota read "rate limit".
it("words a missing, unloaded or loading local model and an exhausted quota plainly", async () => {
  let reply: [number, object] = [404, {}];
  const { url } = await endpoint((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(reply[0], { "content-type": "application/json" });
      res.end(JSON.stringify(reply[1]));
    });
  });
  const { gateway } = setup(url);
  for (const [status, body, messageKey] of [
    [
      404,
      { error: { message: 'Model "org/model" not found', code: "model_not_found" } },
      "provider.modelNotFound",
    ],
    [
      404,
      {
        error: {
          message:
            "No models loaded. Please load a model in the developer page or use the `lms load` command.",
        },
      },
      "provider.noModelLoaded",
    ],
    [
      503,
      { error: { code: 503, message: "Loading model", type: "unavailable_error" } },
      "provider.modelLoading",
    ],
    [
      429,
      {
        error: {
          message: "You exceeded your current quota.",
          type: "insufficient_quota",
          code: "insufficient_quota",
        },
      },
      "provider.quota",
    ],
    [429, { error: { message: "Rate limit reached for requests" } }, "provider.rateLimit"],
    [404, { error: { message: "Unknown route" } }, "provider.failure"],
  ] as const) {
    reply = [status, body];
    expect((await events(gateway)).at(-1), messageKey).toMatchObject({
      type: "error",
      error: { code: "PROVIDER", messageKey },
    });
  }
});

// U20 of the 2026-12-19 review: llama.cpp's "eos_token" finish reason turned a complete reply into an error.
it("keeps a reply whose finish reason is unknown as a normal end, while a content filter still fails", async () => {
  let finish = "eos_token";
  const { url } = await endpoint((_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(
      `data: ${JSON.stringify({ id: "t", model: "org/model", choices: [{ index: 0, delta: { content: "Complete answer." }, finish_reason: null }] })}\n\n` +
        `data: ${JSON.stringify({ id: "t", model: "org/model", choices: [{ index: 0, delta: {}, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`,
    );
  });
  const { gateway } = setup(url);
  const done = (await events(gateway)).at(-1);
  if (done?.type !== "done") throw Error(`Expected done, got ${JSON.stringify(done)}`);
  expect(done.message.stopReason).toBe("stop");
  expect(done.message.errorMessage).toBeUndefined();
  expect(done.message.content).toEqual([expect.objectContaining({ type: "text", text: "Complete answer." })]);
  finish = "content_filter";
  expect((await events(gateway)).at(-1)?.type).toBe("error");
});

// M16 of the 2026-12-19 review: a local model's inline reasoning was shown and stored as the answer.
it("moves a local model's inline <think> block, split across deltas, from the answer to its reasoning", async () => {
  let parts = ["<thi", "nk>Let me", " check.</th", "ink>\n\nThe answer", " is 4."];
  const { url } = await endpoint((_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(
      parts
        .map(
          (content) =>
            `data: ${JSON.stringify({ id: "t", model: "org/model", choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`,
        )
        .join("") +
        `data: ${JSON.stringify({ id: "t", model: "org/model", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    );
  });
  const { gateway } = setup(url);
  const seen = await events(gateway);
  const streamed = (type: "text" | "reasoning") =>
    seen.flatMap((event) => (event.type === type ? [event.delta] : [])).join("");
  expect(streamed("text")).toBe("The answer is 4.");
  expect(streamed("reasoning")).toBe("Let me check.");
  const done = seen.at(-1);
  if (done?.type !== "done") throw Error(`Expected done, got ${JSON.stringify(done)}`);
  expect(done.message.content).toEqual([
    { type: "thinking", thinking: "Let me check." },
    expect.objectContaining({ type: "text", text: "The answer is 4." }),
  ]);
  // A block never closed is reasoning to the end: no answer, rather than the reasoning as one.
  parts = ["<think>Still", " thinking <"];
  const open = await events(gateway);
  expect(open.filter((event) => event.type === "text")).toEqual([]);
  expect(open.flatMap((event) => (event.type === "reasoning" ? [event.delta] : [])).join("")).toBe(
    "Still thinking <",
  );
});
