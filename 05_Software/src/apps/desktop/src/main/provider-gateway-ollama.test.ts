import type { ProviderSave } from "@vera/shared";
import { expect, test, vi } from "vitest";
import { ProviderGateway } from "./provider-gateway.js";
import { providerSettingsHarness } from "./provider-settings.test-support.js";

const sse = (...choices: object[]) =>
  new Response(
    `${choices.map((choice) => `data: ${JSON.stringify({ id: "t", choices: [{ index: 0, ...choice }] })}\n\n`).join("")}data: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } },
  );
const reply = () => sse({ delta: { content: "OK" }, finish_reason: "stop" });

async function setup(protocol?: "ollama", answer: (body: { tools?: unknown[] }) => Response = reply) {
  const state = { running: [] as { name: string; model: string; context_length?: number }[], online: true };
  const asked: string[] = [];
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.endsWith("/chat/completions")) asked.push(url);
    if (!state.online) throw Error("offline");
    if (url.endsWith("/api/ps")) return Response.json({ models: state.running });
    if (url.endsWith("/v1/models"))
      return Response.json({ data: state.running.map(({ name }) => ({ id: name })) });
    if (!url.endsWith("/chat/completions")) return new Response("", { status: 404 });
    return answer(JSON.parse(String(init?.body)));
  }) as unknown as typeof fetch;
  const h = providerSettingsHarness();
  await h.settings.load();
  await h.service.save({
    provider: "custom",
    config: {
      name: "Ollama",
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "qwen3",
      contextWindow: 32768,
      maxOutputTokens: 8192,
      ...(protocol ? { protocol } : {}),
    },
  } as ProviderSave);
  const gateway = new ProviderGateway(
    h.settings,
    h.credentials,
    h.service,
    { now: () => new Date(0), sleep: async () => {} },
    undefined,
    undefined,
    fetcher,
  );
  const reference = "custom:ollama/qwen3";
  const send = async () => {
    const before = asked.length;
    for await (const _event of gateway.api.stream({
      model: reference,
      system: "system",
      tools: [],
      signal: new AbortController().signal,
      messages: [{ role: "user", content: "hi", timestamp: 0 }],
    }));
    if (protocol) await vi.waitFor(() => expect(asked.length).toBeGreaterThan(before));
  };
  const capabilities = () => gateway.api.capabilities(reference);
  const supportsTools = () => h.settings.get().settings.providers.custom[0]?.supportsTools;
  return { state, asked, gateway, send, capabilities, supportsTools };
}

test("budgets an Ollama model with the context the server loaded it with", async () => {
  const s = await setup("ollama");
  await s.send();
  expect(s.capabilities()).toMatchObject({ contextWindow: 32768, maxOutputTokens: 8192 });
  s.state.running = [
    { name: "other:7b", model: "other:7b", context_length: 2048 },
    { name: "speech:latest", model: "speech:latest", context_length: 0 },
    { name: "qwen3:latest", model: "qwen3:latest", context_length: 4096 },
  ];
  await s.send();
  await vi.waitFor(() =>
    expect(s.capabilities()).toMatchObject({ contextWindow: 4096, maxOutputTokens: 1024 }),
  );
  const listed = (await s.gateway.models("custom:ollama")).models[0];
  expect(listed).toMatchObject({ id: "qwen3", contextWindow: 4096 });
  s.state.online = false;
  await s.send();
  expect(s.capabilities().contextWindow).toBe(4096);
  s.state.online = true;
  s.state.running = [{ name: "qwen3:latest", model: "qwen3:latest", context_length: 262144 }];
  await s.send();
  await vi.waitFor(() => expect(s.capabilities().contextWindow).toBe(32768));
  expect(new Set(s.asked.filter((url) => !url.endsWith("/v1/models")))).toEqual(
    new Set(["http://127.0.0.1:11434/api/ps"]),
  );
  await s.gateway.close();
});

test("lists and uses the models when one is loaded with a context too small for a budget", async () => {
  const s = await setup("ollama");
  const running = (name: string, context_length: number) => ({ name, model: name, context_length });
  s.state.running = [running("qwen3:latest", 1366), running("all-minilm:latest", 1365)];
  await s.send();
  await vi.waitFor(() => expect(s.capabilities().contextWindow).toBe(1366));
  const { models } = await s.gateway.models("custom:ollama");
  expect(models.map(({ id, contextWindow }) => [id, contextWindow])).toEqual([
    ["qwen3", 1366],
    ["qwen3:latest", 1366],
    ["all-minilm:latest", 32768],
  ]);
  await s.gateway.close();
});

test("keeps the saved window when Ollama reports no context, and asks no other server for one", async () => {
  const old = await setup("ollama");
  old.state.running = [{ name: "qwen3:latest", model: "qwen3:latest" }];
  await old.send();
  await old.gateway.close();
  expect(old.capabilities().contextWindow).toBe(32768);
  const other = await setup();
  await other.send();
  await other.gateway.close();
  expect(other.asked).toEqual([]);
});

test("records missing tool support from an ordinary answer, but not from one cut at the output limit", async () => {
  let cut = true;
  const s = await setup(undefined, (body) =>
    body.tools?.length && cut
      ? sse({ delta: { reasoning_content: "Let me think" }, finish_reason: "length" })
      : reply(),
  );
  const tools = async () =>
    (await s.gateway.test("custom:ollama")).steps.find((step) => step.step === "tools");
  expect(await tools()).toMatchObject({ status: "fail", error: { messageKey: "provider.emptyReply" } });
  expect(s.supportsTools()).toBeUndefined();
  cut = false;
  expect((await tools())?.status).toBe("fail");
  expect(s.supportsTools()).toBe(false);
  await s.gateway.close();
});
