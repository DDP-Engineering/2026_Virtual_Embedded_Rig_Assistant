import type { AssistantMessage, Message } from "@earendil-works/pi-ai";
import { advancedSettings } from "@vera/shared";
import { expect, it } from "vitest";
import { z } from "zod";
import type { LlmEvent, LlmGateway, LlmRequest } from "../llm/gateway.js";
import { ContextPolicy } from "./context.js";
import { buildContext, ReferenceRuntime, zeroUsage } from "./runtime.js";
import type { RuntimeEvent, RuntimeHost, ToolDef } from "./types.js";

const message = (
  content: AssistantMessage["content"],
  stopReason: AssistantMessage["stopReason"] = "stop",
): AssistantMessage => ({
  role: "assistant",
  content,
  stopReason,
  usage: { ...zeroUsage(), input: 17, output: 3 },
  timestamp: 123,
  api: "replay",
  provider: "replay",
  model: "scenario",
});
const call = { type: "toolCall" as const, id: "call", name: "read", arguments: { path: "a" } };
function fixture(stream: LlmGateway["stream"], tools: ToolDef[] = [], host: Partial<RuntimeHost> = {}) {
  let id = 0,
    output = 1000,
    window = 6000;
  const events: RuntimeEvent[] = [],
    requests: LlmRequest[] = [];
  const gateway: LlmGateway = {
    selectedModel: () => "scenario",
    models: async () => ({ reachability: "pass", models: [] }),
    capabilities: () => ({
      contextWindow: window,
      maxOutputTokens: output,
      safetyMargin: 1024,
      input: ["text" as const],
      inputBudget: window - output - 1024,
      supportsTools: true,
    }),
    stream: (request) => {
      requests.push(request);
      return stream(request);
    },
  };
  const runtime = new ReferenceRuntime({
    gateway,
    now: () => 123,
    nextId: () => `id${++id}`,
    approve: async () => "approved",
    ...host,
  });
  runtime.onEvent((e) => events.push(e));
  runtime.start({
    systemPrompt: "rules",
    model: "replay/scenario",
    tools,
    messages: [],
    contextPolicy: new ContextPolicy(),
  });
  return {
    runtime,
    events,
    requests,
    setBudget: (c: number, o: number) => {
      window = c;
      output = o;
    },
  };
}
it("retains text on stream abort with no executable partial calls and closes once", async () => {
  const f = fixture(async function* () {
    yield { type: "text", delta: "partial text" };
    yield { type: "error", error: { code: "PROVIDER", messageKey: "errors.PROVIDER" }, aborted: true };
  });
  f.runtime.onEvent((e) => {
    if (e.type === "message.delta") f.runtime.abort();
  });
  expect((await f.runtime.send("start")).stopReason).toBe("aborted");
  expect(JSON.stringify(f.runtime.messages())).toContain("partial text");
  expect(f.events.filter((e) => e.type === "turn.done")).toHaveLength(1);
});
it("retains streamed text on terminal EOF without executing partial tools and closes once", async () => {
  let executions = 0;
  const f = fixture(
    async function* () {
      yield { type: "text", delta: "visible partial" };
      yield { type: "tool", index: 0, delta: '{"path":"a"' };
    },
    [
      {
        name: "read",
        class: "read",
        description: "read",
        params: z.strictObject({ path: z.string() }),
        execute: async () => {
          executions++;
          return "ran";
        },
      },
    ],
  );
  expect((await f.runtime.send("start")).stopReason).toBe("error");
  expect(f.runtime.messages().at(-1)).toMatchObject({
    role: "assistant",
    content: [{ type: "text", text: "visible partial" }],
  });
  expect(executions).toBe(0);
  expect(f.events.filter((e) => e.type === "message.done")).toHaveLength(1);
  expect(f.events.filter((e) => e.type === "error")).toHaveLength(1);
  expect(f.events.filter((e) => e.type === "turn.done")).toEqual([
    expect.objectContaining({ stopReason: "error" }),
  ]);
});
it("stops an executing tool through its signal and closes every call", async () => {
  let resolveStarted!: () => void;
  const started = new Promise<void>((r) => {
    resolveStarted = r;
  });
  const tool: ToolDef = {
    name: "read",
    class: "read",
    description: "read",
    params: z.strictObject({ path: z.string() }),
    execute: async (_args, signal) =>
      new Promise((_resolve, reject) => {
        resolveStarted();
        signal.addEventListener("abort", () => reject(Error("aborted")), { once: true });
      }),
  };
  const f = fixture(
    async function* () {
      yield { type: "done", message: message([call], "toolUse") };
    },
    [tool],
  );
  const turn = f.runtime.send("start");
  await started;
  f.runtime.abort();
  expect((await turn).stopReason).toBe("aborted");
  expect(f.runtime.messages().at(-1)).toMatchObject({
    role: "toolResult",
    toolCallId: "call",
    isError: true,
  });
});
it.each([
  ["write", "written", false],
  ["program", "written", false],
  ["read", "Aborted.", true],
] as const)(
  "reports a completed %s tool as %j when the user stops during it",
  async (toolClass, text, isError) => {
    const tool: ToolDef = {
      name: "read",
      class: toolClass,
      description: "tool",
      params: z.strictObject({ path: z.string() }),
      execute: async () => {
        f.runtime.abort();
        return "written";
      },
    };
    const f = fixture(
      async function* () {
        yield { type: "done", message: message([call], "toolUse") };
      },
      [tool],
    );
    expect((await f.runtime.send("start")).stopReason).toBe("aborted");
    expect(f.runtime.messages().at(-1)).toMatchObject({
      role: "toolResult",
      content: [{ type: "text", text }],
      isError,
    });
  },
);
it("never executes truncated model tool arguments", async () => {
  let executions = 0;
  const tool: ToolDef = {
    name: "read",
    class: "read",
    description: "read",
    params: z.strictObject({ path: z.string() }),
    execute: async () => {
      executions++;
      return "ran";
    },
  };
  const f = fixture(
    async function* () {
      yield { type: "done", message: message([call], "length") };
    },
    [tool],
  );
  expect((await f.runtime.send("truncated")).stopReason).toBe("limit");
  expect(executions).toBe(0);
  expect(f.runtime.messages().at(-1)).toMatchObject({ role: "toolResult", isError: true });
});
it("continues a text reply cut at the output limit by itself and ends normally", async () => {
  let n = 0;
  const f = fixture(async function* () {
    n++;
    const text = n === 1 ? "Steps 1 to 12" : "steps 13 to 25.";
    yield { type: "text", delta: text };
    yield { type: "done", message: message([{ type: "text", text }], n === 1 ? "length" : "stop") };
  });
  expect((await f.runtime.send("Write 25 steps")).stopReason).toBe("end");
  expect(n).toBe(2);
  const continued = f.requests[1]?.messages.at(-1);
  expect(continued).toMatchObject({ role: "user" });
  expect(JSON.stringify(continued)).toContain("Continue exactly where it stopped");
  // The request is the model's only: the user sees no new message, only the reply going on.
  expect(f.events.filter((e) => e.type === "message.user")).toHaveLength(1);
  expect(f.events.filter((e) => e.type === "message.done").map((e) => e.text)).toEqual([
    "Steps 1 to 12",
    "steps 13 to 25.",
  ]);
  expect(f.events.at(-1)).toEqual({ type: "turn.done", turnId: "id1", stopReason: "end" });
});
it("stops at the output limit with Continue after two automatic continuations", async () => {
  let n = 0;
  const f = fixture(async function* () {
    n++;
    yield { type: "done", message: message([{ type: "text", text: `part ${n}` }], "length") };
  });
  expect((await f.runtime.send("Write a long answer")).stopReason).toBe("limit");
  expect(n).toBe(3);
  expect(f.events.at(-1)).toMatchObject({ type: "turn.done", stopReason: "limit", limit: "output" });
});
it("provider context rejection ends limit without retries and keeps actual usage separate", async () => {
  let n = 0;
  const f = fixture(async function* () {
    n++;
    yield {
      type: "error",
      error: { code: "PROVIDER", messageKey: "providers.error.context", params: { reason: "context" } },
      aborted: false,
    };
  });
  expect((await f.runtime.send("start")).stopReason).toBe("limit");
  expect(n).toBe(1);
  expect(f.events).toContainEqual({
    type: "error",
    code: "CONTEXT_LIMIT",
    messageKey: "context.budget_exceeded",
    retryable: false,
  });
});
it("re-resolves output reserve on every model call and preserves actual reported usage", async () => {
  let n = 0;
  const tool: ToolDef = {
    name: "read",
    class: "read",
    description: "read",
    params: z.strictObject({ path: z.string() }),
    execute: async () => {
      f.setBudget(6000, 2000);
      return "done";
    },
  };
  const f = fixture(
    async function* () {
      yield {
        type: "done",
        message: message(n++ ? [{ type: "text", text: "done" }] : [call], n === 1 ? "toolUse" : "stop"),
      };
    },
    [tool],
  );
  expect((await f.runtime.send("start")).stopReason).toBe("end");
  expect(f.requests.map((r) => r.maxOutputTokens)).toEqual([1000, 2000]);
  expect(f.events.filter((e) => e.type === "usage.updated" && e.contextWindow)).toContainEqual(
    expect.objectContaining({
      inputTokens: 17,
      outputTokens: 3,
      reservedOutputTokens: 2000,
      inputBudgetTokens: 2976,
    }),
  );
});
it("interrupted resume repairs only transient pairs and observers cannot corrupt history", async () => {
  const stored: Message[] = [
    message([call], "toolUse"),
    { role: "user", content: "continue", timestamp: 123 },
  ];
  const saved = JSON.stringify(stored),
    view = buildContext(stored, 123);
  expect(JSON.stringify(stored)).toBe(saved);
  expect(view[1]).toMatchObject({ role: "toolResult", toolCallId: "call", isError: true });
  expect(view[2]).toMatchObject({ role: "assistant" });
  const f = fixture(async function* () {
    yield { type: "done", message: message([{ type: "text", text: "done" }]) };
  });
  f.runtime.onEvent(() => {
    throw Error("bad observer");
  });
  expect((await f.runtime.send("start")).stopReason).toBe("end");
});
it("empty terminal stream yields an error and tool cap closes all unexecuted pairs", async () => {
  const empty = fixture(async function* (): AsyncIterable<LlmEvent> {});
  expect((await empty.runtime.send("start")).stopReason).toBe("error");
  let executions = 0;
  const tool: ToolDef = {
    name: "read",
    class: "read",
    description: "read",
    params: z.strictObject({ path: z.string() }),
    execute: async () => {
      executions++;
      return "ok";
    },
  };
  const cap = advancedSettings.toolCallsPerTurn.default;
  const capped = fixture(
    async function* () {
      yield {
        type: "done",
        message: message(
          Array.from({ length: cap + 1 }, (_, i) => ({ ...call, id: `call${i}` })),
          "toolUse",
        ),
      };
    },
    [tool],
  );
  capped.setBudget(32768, 1000);
  expect((await capped.runtime.send("cap")).stopReason).toBe("limit");
  expect(executions).toBe(cap);
  // Every call keeps its result; with this small budget the summary request does not fit and is skipped.
  const messages = capped.runtime.messages();
  const calls = messages.flatMap((m) =>
    m.role === "assistant" ? m.content.filter((c) => c.type === "toolCall") : [],
  );
  expect(messages.filter((m) => m.role === "toolResult")).toHaveLength(calls.length);
  expect(capped.events.filter((event) => event.type === "error")).toEqual([]);
});
it("reports a provider it cannot reach as offline, not as an internal error", async () => {
  // An OAuth token refresh that fails on the network, wrapped by the model library before any stream starts.
  const refresh: LlmGateway["stream"] = () => {
    throw Error("OAuth refresh failed for openai", { cause: new TypeError("fetch failed") });
  };
  const offline = fixture(refresh);
  expect((await offline.runtime.send("go")).stopReason).toBe("error");
  expect(offline.events).toContainEqual({
    type: "error",
    code: "OFFLINE",
    messageKey: "errors.providerOffline",
    retryable: true,
  });
});
it("keeps the provider's scrubbed reason of a provider failure for the user", async () => {
  const failed: LlmGateway["stream"] = async function* () {
    yield {
      type: "error",
      error: {
        code: "PROVIDER",
        messageKey: "provider.failure",
        params: { reason: "provider", message: " overloaded " },
      },
      aborted: false,
    };
  };
  const run = fixture(failed);
  expect((await run.runtime.send("go")).stopReason).toBe("error");
  expect(run.events).toContainEqual({
    type: "error",
    code: "PROVIDER",
    messageKey: "provider.failure",
    retryable: true,
    params: { message: "overloaded" },
  });
});
it("hands swallowed turn-loop exceptions to the host log and survives a failing logger", async () => {
  const failing: LlmGateway["stream"] = async function* () {
    yield { type: "text", delta: "partial" };
    throw Error("socket closed");
  };
  const logged: string[] = [];
  const stream = fixture(failing, [], { log: (text) => void logged.push(text) });
  expect((await stream.runtime.send("go")).stopReason).toBe("error");
  expect(logged).toHaveLength(1);
  expect(logged[0]).toContain("Model stream failed: Error: socket closed");
  // The keys the renderer translates (`errors.<CODE>`), not a key of their own.
  expect(stream.events).toContainEqual({
    type: "error",
    code: "PROVIDER",
    messageKey: "errors.PROVIDER",
    retryable: true,
  });
  let clockReads = 0;
  const internal = fixture(failing, [], {
    now: () => {
      if (++clockReads > 1) throw Error("clock broke");
      return 123;
    },
    log: () => {
      throw Error("log broke");
    },
  });
  expect((await internal.runtime.send("go")).stopReason).toBe("error");
  expect(internal.events).toContainEqual({
    type: "error",
    code: "INTERNAL",
    messageKey: "errors.INTERNAL",
    retryable: false,
  });
});

it.each(["12", "invalid provider header"])(
  "publishes only a valid rate-limit retry hint (%s)",
  async (hint) => {
    const f = fixture(async function* () {
      yield {
        type: "error",
        error: { code: "PROVIDER", messageKey: "provider.rateLimit", params: { retryAfter: hint } },
        aborted: false,
      };
    });
    expect((await f.runtime.send("start")).stopReason).toBe("error");
    expect(f.events.find(({ type }) => type === "error")).toEqual({
      type: "error",
      code: "PROVIDER",
      messageKey: "provider.rateLimit",
      retryable: true,
      ...(hint === "12" ? { retryAfter: hint } : {}),
    });
  },
);
