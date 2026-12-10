import { channels } from "@vera/shared";
import { expect, test, vi } from "vitest";
import { ProviderGateway } from "./provider-gateway.js";
import { providerSettingsHarness } from "./provider-settings.test-support.js";

const reference = "openai/gpt-5.4";
const otherModel = "openai/gpt-4.1";
const time = 1_800_000_000_000;
const key = "fictional-openai-test-key";

function reply(fields: Record<string, string> = {}) {
  const item = {
    type: "message",
    id: "msg-test",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text: "OK", annotations: [] }],
  };
  const events = [
    { type: "response.created", response: { id: "resp-test" } },
    { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
    { type: "response.output_text.delta", output_index: 0, delta: "OK" },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { id: "resp-test", status: "completed", output: [item] } },
  ];
  return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream", ...fields },
  });
}

async function setup(fetcher: typeof fetch) {
  const h = providerSettingsHarness();
  await h.settings.load();
  await h.service.save({ provider: "openai", model: "gpt-5.4", apiKey: key });
  const gateway = new ProviderGateway(
    h.settings,
    h.credentials,
    h.service,
    { now: () => new Date(time), sleep: async () => {} },
    undefined,
    undefined,
    fetcher,
  );
  return {
    ...h,
    read: (model = reference) => h.service.openAiRateLimits.read(model),
    async run(model = reference) {
      const events = [];
      for await (const event of gateway.api.stream({
        model,
        system: "system",
        tools: [],
        signal: new AbortController().signal,
        messages: [{ role: "user", content: "hi", timestamp: 0 }],
      }))
        events.push(event);
      return events;
    },
  };
}

test("observes the existing native Responses SSE request with independent normalized fields", async () => {
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    expect(String(input)).toBe("https://api.openai.com/v1/responses");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body)).stream).toBe(true);
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${key}`);
    return reply({
      "X-RateLimit-Limit-Requests": "100",
      "x-ratelimit-remaining-requests": "0",
      "x-ratelimit-reset-requests": "1s",
      "x-ratelimit-limit-tokens": "-1",
      "x-ratelimit-remaining-tokens": "25",
      "x-ratelimit-reset-tokens": "6m0s",
      "x-ratelimit-limit-project-tokens": "2000",
      "x-ratelimit-remaining-project-tokens": "1e3",
      "x-ratelimit-reset-project-tokens": "1.025s",
      "x-unrelated": key,
    });
  });
  const h = await setup(fetcher);
  expect(await h.run()).toContainEqual(expect.objectContaining({ type: "text", delta: "OK" }));
  expect(fetcher).toHaveBeenCalledTimes(1);
  const snapshot = {
    observedAt: time,
    requests: { limit: 100, remaining: 0, resetsAt: time + 1000 },
    tokens: { remaining: 25, resetsAt: time + 360000 },
    projectTokens: { limit: 2000, resetsAt: time + 1025 },
  };
  expect(h.read()).toEqual(snapshot);
  expect(h.read(otherModel)).toBeNull();
  const channel = channels["providers.openaiRateLimits"];
  expect(channel.response.parse(snapshot)).toEqual(snapshot);
  expect(channel.response.safeParse({ ...snapshot, headers: {} }).success).toBe(false);
  expect(channel.request.safeParse({ modelRef: "chatgpt/gpt-5.4" }).success).toBe(false);
  expect(channel.request.safeParse({ modelRef: "custom:proxy/gpt-5.4" }).success).toBe(false);
});

test("replaces a snapshot on a headerless response and rejects malformed or unsafe fields", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply({ "x-ratelimit-limit-requests": "8" }))
    .mockResolvedValueOnce(
      reply({
        "x-ratelimit-limit-requests": "9007199254740992",
        "x-ratelimit-remaining-requests": "1.0",
        "x-ratelimit-reset-requests": "1s1m",
        "x-ratelimit-reset-tokens": "999999999999999999999d",
        "x-ratelimit-reset-project-tokens": "-1s",
        "x-ratelimit-limit-tokens": "10, 20",
      }),
    )
    .mockResolvedValueOnce(reply({ "x-ratelimit-limit-requests": "7" }))
    .mockResolvedValueOnce(reply());
  const h = await setup(fetcher);
  await h.run();
  expect(h.read()?.requests).toEqual({ limit: 8 });
  await h.run();
  expect(h.read()).toBeNull();
  await h.run();
  expect(h.read()?.requests).toEqual({ limit: 7 });
  await h.run();
  expect(h.read()).toBeNull();
});

test("never publishes a late response from a superseded request or credential", async () => {
  const pending: ((response: Response) => void)[] = [];
  const fetcher = vi.fn<typeof fetch>(() => new Promise((resolve) => pending.push(resolve)));
  const h = await setup(fetcher);
  const first = h.run();
  await vi.waitFor(() => expect(pending).toHaveLength(1));
  const second = h.run();
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  pending[1]?.(reply({ "x-ratelimit-limit-requests": "9" }));
  await second;
  pending[0]?.(reply({ "x-ratelimit-limit-requests": "8" }));
  await first;
  expect(h.read()?.requests).toEqual({ limit: 9 });
  const late = h.run();
  await vi.waitFor(() => expect(pending).toHaveLength(3));
  await h.service.save({ provider: "openai", apiKey: `${key}-replacement` });
  expect(h.read()).toBeNull();
  pending[2]?.(reply({ "x-ratelimit-limit-requests": "7" }));
  await late;
  expect(h.read()).toBeNull();
  const fresh = h.run(otherModel);
  await vi.waitFor(() => expect(pending).toHaveLength(4));
  pending[3]?.(reply({ "x-ratelimit-limit-requests": "6" }));
  await fresh;
  expect(h.read()).toBeNull();
  expect(h.read(otherModel)?.requests).toEqual({ limit: 6 });
  await h.service.remove({ id: "openai" });
  expect(h.read(otherModel)).toBeNull();
});

test("does not observe ChatGPT OAuth or a custom connection on the OpenAI API origin", async () => {
  const headers = { "x-ratelimit-remaining-requests": "99" };
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    switch (String(input)) {
      case "https://api.openai.com/v1/models":
        return Response.json(
          {
            models: [
              {
                slug: "gpt-4.1",
                display_name: "GPT 4.1",
                visibility: "list",
                context_window: 8192,
                supported_reasoning_levels: [],
              },
            ],
          },
          { headers },
        );
      case "https://api.openai.com/v1/responses":
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fictional-access");
        return reply(headers);
      case "https://api.openai.com/v1/chat/completions":
        return Response.json({ error: { message: "fixture" } }, { status: 429, headers });
      default:
        throw new Error(`Unexpected mock request to ${String(input)}`);
    }
  });
  const h = await setup(fetcher);
  await h.credentials.modify("chatgpt", async () => ({
    type: "oauth",
    access: "fictional-access",
    refresh: "fictional-refresh",
    expires: Date.now() + 3600000,
  }));
  await h.service.save({
    provider: "custom",
    config: { name: "Fixture", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1" },
  });
  await h.run("chatgpt/gpt-4.1");
  await h.run("custom:fixture/gpt-4.1");
  expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
    "https://api.openai.com/v1/models",
    "https://api.openai.com/v1/responses",
    "https://api.openai.com/v1/chat/completions",
  ]);
  for (const model of [reference, otherModel, "chatgpt/gpt-4.1", "custom:fixture/gpt-4.1"])
    expect(h.read(model)).toBeNull();
});

test("captures native 429 limits without changing the existing rate-limit error", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json(
      { error: { message: "fixture" } },
      {
        status: 429,
        headers: {
          "retry-after": "7",
          "x-ratelimit-remaining-requests": "0",
          "x-ratelimit-reset-requests": "7s",
        },
      },
    ),
  );
  const h = await setup(fetcher);
  expect((await h.run()).at(-1)).toMatchObject({
    type: "error",
    error: { code: "PROVIDER", params: { reason: "rate_limit", retryAfter: "7" } },
  });
  expect(h.read()).toEqual({ observedAt: time, requests: { remaining: 0, resetsAt: time + 7000 } });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("ignores responses during a credential transaction and late responses after removal", async () => {
  const pending: ((response: Response) => void)[] = [];
  const h = await setup(() => new Promise((resolve) => pending.push(resolve)));
  let releaseSettingsWrite!: () => void;
  const settingsWrite = new Promise<void>((resolve) => {
    releaseSettingsWrite = resolve;
  });
  const update = h.settings.update.bind(h.settings);
  const held = vi.spyOn(h.settings, "update").mockImplementationOnce(async (input) => {
    await settingsWrite;
    return update(input);
  });
  const save = h.service.save({ provider: "openai", model: "gpt-4.1", apiKey: `${key}-replacement` });
  await vi.waitFor(() => expect(held).toHaveBeenCalledTimes(1));
  const duringSave = h.run();
  await vi.waitFor(() => expect(pending).toHaveLength(1));
  pending[0]?.(reply({ "x-ratelimit-limit-requests": "7" }));
  await duringSave;
  expect(h.read()).toBeNull();
  releaseSettingsWrite();
  await save;
  const fresh = h.run();
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  pending[1]?.(reply({ "x-ratelimit-limit-requests": "6" }));
  await fresh;
  expect(h.read()?.requests).toEqual({ limit: 6 });
  const late = h.run();
  await vi.waitFor(() => expect(pending).toHaveLength(3));
  await h.service.remove({ id: "openai" });
  expect(h.read()).toBeNull();
  pending[2]?.(reply({ "x-ratelimit-limit-requests": "5" }));
  await late;
  expect(h.read()).toBeNull();
});
