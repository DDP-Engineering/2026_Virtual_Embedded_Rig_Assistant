import { expect, test, vi } from "vitest";
import { ProviderGateway } from "./provider-gateway.js";
import { providerSettingsHarness } from "./provider-settings.test-support.js";

const base = "http://127.0.0.1:1234";
const models = (loaded?: number) => ({
  models: [
    {
      type: "llm",
      key: "qwen/big",
      display_name: "Big",
      max_context_length: 1048576,
      loaded_instances: loaded ? [{ id: "qwen/big", config: { context_length: loaded } }] : [],
    },
  ],
});
const reply = () =>
  new Response(
    `data: ${JSON.stringify({ id: "t", model: "qwen/big", choices: [{ index: 0, delta: { content: "OK" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } },
  );

// H2 of the 2026-12-18 review: the setup saved the model's maximum; the server loaded it with far less.
test("reads LM Studio's loaded context in the background and budgets the next request with it", async () => {
  let loaded: number | undefined;
  const fetcher = vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/api/v1/models")) return Response.json(models(loaded));
    return reply();
  }) as unknown as typeof fetch;
  const h = providerSettingsHarness();
  await h.settings.load();
  await h.service.save({
    provider: "custom",
    config: {
      name: "LM Studio",
      baseUrl: `${base}/v1`,
      model: "qwen/big",
      contextWindow: 1048576,
      maxOutputTokens: 16384,
      protocol: "lmstudio",
      models: [
        {
          id: "qwen/big",
          name: "Big",
          maxContextWindow: 1048576,
          contextWindow: 1048576,
          maxOutputTokens: 16384,
          reasoningOptions: [],
        },
      ],
    },
  });
  const gateway = new ProviderGateway(
    h.settings,
    h.credentials,
    h.service,
    { now: () => new Date(0), sleep: async () => {} },
    undefined,
    undefined,
    fetcher,
  );
  const reference = "custom:lm-studio/qwen/big";
  const discoveries = () =>
    vi.mocked(fetcher).mock.calls.filter(([url]) => String(url).endsWith("/api/v1/models"));
  // Not loaded yet: the saved value stands, and reading the limits asks the server in the background.
  expect(gateway.api.capabilities(reference).contextWindow).toBe(1048576);
  await vi.waitFor(() => expect(discoveries()).toHaveLength(1));
  // The request makes LM Studio load the model; when it ends, the loaded context is read again.
  loaded = 96000;
  for await (const _event of gateway.api.stream({
    model: reference,
    system: "system",
    tools: [],
    signal: new AbortController().signal,
    messages: [{ role: "user", content: "hi", timestamp: 0 }],
  }));
  await vi.waitFor(() => expect(gateway.api.capabilities(reference).contextWindow).toBe(96000));
  // A server that stops answering keeps the last known value.
  vi.mocked(fetcher).mockImplementation(async () => {
    throw Error("offline");
  });
  gateway.api.capabilities(reference);
  await vi.waitFor(() => expect(discoveries().length).toBeGreaterThanOrEqual(3));
  expect(gateway.api.capabilities(reference).contextWindow).toBe(96000);
  await gateway.close();
});
