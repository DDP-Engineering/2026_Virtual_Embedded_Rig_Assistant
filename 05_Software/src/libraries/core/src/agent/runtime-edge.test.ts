import type { AssistantMessage, Message } from "@earendil-works/pi-ai";
import { advancedSettings } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { mapProviderError } from "../llm/errors.js";
import type { LlmEvent, LlmGateway, LlmRequest } from "../llm/gateway.js";
import { ContextPolicy } from "./context.js";
import {
  buildContext,
  cutMiddle,
  errorText,
  ReferenceRuntime,
  untilAbandoned,
  zeroUsage,
} from "./runtime.js";
import type { RuntimeEvent, RuntimeHost, RuntimeInit, ToolDef } from "./types.js";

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
function fixture(
  stream: LlmGateway["stream"],
  tools: ToolDef[] = [],
  host: Partial<RuntimeHost> = {},
  init: Partial<RuntimeInit> = {},
) {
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
    ...init,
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

const tool = (name: string, extra: Partial<ToolDef> = {}): ToolDef => ({
  name,
  class: "read",
  description: name,
  params: z.strictObject({}),
  execute: async () => "ran",
  ...extra,
});
const invoke = (name: string, id = name) => ({ type: "toolCall" as const, id, name, arguments: {} });

it.each(["search_docs", "read_doc"])(
  "returns a structured failure when %s exceeds the turn cap",
  async (name) => {
    const ref = "docs/board.pdf#p=2";
    const hit = { text: "evidence".repeat(80), ref, citation: `[[${ref}]]` };
    const output = JSON.stringify(name === "search_docs" ? { results: [hit] } : hit);
    const replies = [message([invoke(name)], "toolUse"), message([{ type: "text", text: "done" }])];
    const f = fixture(
      async function* () {
        yield { type: "done", message: replies.shift()! };
      },
      [tool(name, { execute: async () => output })],
      {},
      { maxToolResultChars: 256 },
    );
    expect((await f.runtime.send("Read")).stopReason).toBe("end");
    const done = f.events.find((event) => event.type === "tool.done");
    expect(done).toMatchObject({ ok: false });
    if (done?.type !== "tool.done") throw Error("Missing tool result");
    expect(done.summary.length).toBeLessThanOrEqual(256);
    expect(JSON.parse(done.summary)).toMatchObject({ isError: true });
    expect(done.summary).not.toContain("[[");
  },
);

it("measures the request view once per model step and sends the counted view (V1)", async () => {
  const replies = [
    message([invoke("read", "a"), invoke("read", "b")], "toolUse"),
    message([{ type: "text", text: "done" }]),
  ];
  const policy = new ContextPolicy();
  const prepare = vi.spyOn(policy, "prepare");
  const f = fixture(
    async function* () {
      yield { type: "done", message: replies.shift()! };
    },
    [tool("read")],
    {},
    { contextPolicy: policy },
  );
  expect((await f.runtime.send("Read twice")).stopReason).toBe("end");
  expect(f.requests).toHaveLength(2);
  expect(prepare).toHaveBeenCalledTimes(2);
  const counted = f.events.filter((event) => event.type === "usage.updated" && event.contextTokens);
  expect(counted.map((event) => event.type === "usage.updated" && event.contextTokens)).toEqual(
    f.requests.map(
      (request) =>
        new ContextPolicy().prepare(
          { system: request.system, tools: request.tools, messages: request.messages },
          {
            contextWindow: 6000,
            maxOutputTokens: 1000,
            safetyMargin: 1024,
            input: ["text" as const],
            inputBudget: 3976,
            supportsTools: true,
          },
          true,
          0.5,
        ).contextTokens,
    ),
  );
});

it("offers compact schemas, expands after published discovery and resets on the next turn", async () => {
  const replies = [
    message([invoke("discover_tools")], "toolUse"),
    message([invoke("decode_register")], "toolUse"),
    message([{ type: "text", text: "done" }]),
    message([{ type: "text", text: "next" }]),
  ];
  const f = fixture(
    async function* () {
      yield { type: "done", message: replies.shift()! };
    },
    [
      tool("read"),
      tool("search_docs"),
      tool("load_skill"),
      tool("decode_register"),
      tool("discover_tools", { execute: async () => "shadowed discovery" }),
      tool("disabled", { available: () => false }),
      tool("view_image", { requiresImages: true }),
    ],
    {},
    { compactToolOffers: true },
  );
  expect((await f.runtime.send("first")).stopReason).toBe("end");
  expect((await f.runtime.send("next")).stopReason).toBe("end");
  expect(f.requests.map((request) => request.tools.map((entry) => entry.name))).toEqual([
    ["read", "search_docs", "load_skill", "discover_tools"],
    ["read", "search_docs", "load_skill", "decode_register"],
    ["read", "search_docs", "load_skill", "decode_register"],
    ["read", "search_docs", "load_skill", "discover_tools"],
  ]);
  expect(f.requests.map((request) => request.system)).toEqual(["rules", "rules", "rules", "rules"]);
  const discovered = f.events.find(
    (event) => event.type === "tool.done" && event.callId === "discover_tools",
  );
  expect(discovered).toMatchObject({ ok: true });
  if (discovered?.type !== "tool.done") throw Error("Missing discovery result");
  expect(JSON.parse(discovered.summary)).toEqual({
    availableTools: ["read", "search_docs", "load_skill", "decode_register"],
    note: expect.stringContaining("can be called from your next step"),
  });
  expect(f.events).toContainEqual(
    expect.objectContaining({ type: "tool.done", callId: "decode_register", ok: true }),
  );
});

it("offers run_program from the start only when the prompt lists plugin programs", async () => {
  const offered = async (kind: "programs" | "skills") => {
    const f = fixture(
      async function* () {
        yield { type: "done", message: message([{ type: "text", text: "done" }]) };
      },
      [tool("read"), tool("run_program", { class: "program" }), tool("decode_register")],
      {},
      { compactToolOffers: true, systemSections: [{ kind, start: 0, end: 5 }] },
    );
    await f.runtime.send("first");
    return f.requests[0]?.tools.map((entry) => entry.name);
  };
  expect(await offered("programs")).toEqual(["read", "run_program", "discover_tools"]);
  expect(await offered("skills")).toEqual(["read", "discover_tools"]);
});

it("refuses a tool filtered out of the provider request even if it becomes available again", async () => {
  let available = true;
  let executed = false;
  let requests = 0;
  const f = fixture(
    async function* (request) {
      if (++requests === 1) {
        available = false;
        expect(request.toolAvailable?.("read")).toBe(false);
        available = true;
        yield { type: "done", message: message([invoke("read")], "toolUse") };
      } else yield { type: "done", message: message([{ type: "text", text: "done" }]) };
    },
    [
      tool("read", {
        available: () => available,
        execute: async () => {
          executed = true;
          return "ran";
        },
      }),
    ],
  );
  expect((await f.runtime.send("read")).stopReason).toBe("end");
  expect(executed).toBe(false);
  expect(f.events).toContainEqual(expect.objectContaining({ type: "tool.done", callId: "read", ok: false }));
});

it("keeps the offered snapshot and approval gate when discovery expands the turn", async () => {
  let executions = 0;
  const approvals: string[] = [];
  let available = true;
  let turn = 0;
  const f = fixture(
    async function* () {
      turn++;
      if (turn === 1) {
        yield {
          type: "done",
          message: message([invoke("discover_tools"), invoke("run_program", "hidden")], "toolUse"),
        };
      } else if (turn === 2) {
        available = false;
        yield {
          type: "done",
          message: message(
            [invoke("run_program", "denied"), invoke("decode_register", "revoked")],
            "toolUse",
          ),
        };
      } else yield { type: "done", message: message([{ type: "text", text: "done" }]) };
    },
    [
      tool("read"),
      tool("run_program", {
        class: "program",
        execute: async () => {
          executions++;
          return "ran";
        },
      }),
      tool("decode_register", {
        available: () => available,
        execute: async () => {
          executions++;
          return "ran";
        },
      }),
    ],
    {
      approve: async (call) => {
        approvals.push(call.id);
        return "denied";
      },
    },
    { compactToolOffers: true },
  );
  await f.runtime.send("run a specialist");
  expect(approvals).toEqual(["denied"]);
  expect(executions).toBe(0);
  expect(
    f.events.flatMap((event) => (event.type === "tool.done" && !event.ok ? [event.callId] : [])),
  ).toEqual(["hidden", "denied", "revoked"]);
  expect(f.events).toContainEqual(
    expect.objectContaining({
      type: "tool.done",
      callId: "hidden",
      summary: expect.stringContaining("Call discover_tools, then call run_program in the next step."),
    }),
  );
  expect(f.requests[2]?.tools.map((entry) => entry.name)).toEqual(["read", "run_program"]);
});
it("calls a disabled tool unknown even when discovery is offered", async () => {
  const replies = [message([invoke("disabled")], "toolUse"), message([{ type: "text", text: "done" }])];
  const f = fixture(
    async function* () {
      yield { type: "done", message: replies.shift()! };
    },
    [tool("read"), tool("decode_register"), tool("disabled", { available: () => false })],
    {},
    { compactToolOffers: true },
  );
  await f.runtime.send("use it");
  expect(f.events).toContainEqual(
    expect.objectContaining({ type: "tool.done", callId: "disabled", ok: false, summary: "Unknown tool" }),
  );
});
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
  expect(JSON.stringify(f.runtime.messages().at(-1))).toMatch(
    /reached the output limit of \d+ tokens[\s\S]*smaller calls/,
  );
});
it("tells only the tool call written when the output limit hit that it was cut", async () => {
  const complete = { ...call, id: "complete" };
  const last = { ...call, id: "last", arguments: { path: "b" } };
  const f = fixture(async function* () {
    yield { type: "done", message: message([complete, last], "length") };
  });
  expect((await f.runtime.send("two calls")).stopReason).toBe("limit");
  const results = f.runtime.messages().filter((m) => m.role === "toolResult");
  const text = (id: string) => JSON.stringify(results.find((m) => m.toolCallId === id));
  expect(text("last")).toMatch(/before this tool call was complete[\s\S]*smaller calls/);
  expect(text("complete")).toMatch(/this tool call was complete[\s\S]*Call it again when you continue/);
  expect(text("complete")).not.toMatch(/before this tool call was complete/);
  const g = fixture(async function* () {
    yield { type: "done", message: message([complete, { type: "text", text: "and then" }], "length") };
  });
  await g.runtime.send("call then text");
  expect(JSON.stringify(g.runtime.messages().at(-1))).toMatch(/this tool call was complete/);
});
it("stops a reply cut at the output limit at once, with the output notice", async () => {
  let n = 0;
  const f = fixture(async function* () {
    n++;
    yield { type: "text", delta: "Steps 1 to 12" };
    yield { type: "done", message: message([{ type: "text", text: "Steps 1 to 12" }], "length") };
  });
  expect((await f.runtime.send("Write 25 steps")).stopReason).toBe("limit");
  expect(n).toBe(1);
  expect(f.events.at(-1)).toMatchObject({ type: "turn.done", stopReason: "limit", limit: "output" });
});
it("tells the user when the model ends a turn without any answer", async () => {
  const f = fixture(async function* () {
    yield { type: "done", message: message([{ type: "thinking", thinking: "..." }], "stop") };
  });
  expect((await f.runtime.send("Hello")).stopReason).toBe("error");
  expect(f.events).toContainEqual({
    type: "error",
    code: "PROVIDER",
    messageKey: "provider.emptyReply",
    retryable: true,
  });
});
it("ends normally when the model's last step is empty after tool work", async () => {
  let n = 0;
  const f = fixture(async function* () {
    n++;
    yield {
      type: "done",
      message: n === 1 ? message([call], "toolUse") : message([], "stop"),
    };
  });
  expect((await f.runtime.send("Do it")).stopReason).toBe("end");
  expect(f.events.some((e) => e.type === "error")).toBe(false);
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
  const messages = capped.runtime.messages();
  const calls = messages.flatMap((m) =>
    m.role === "assistant" ? m.content.filter((c) => c.type === "toolCall") : [],
  );
  expect(messages.filter((m) => m.role === "toolResult")).toHaveLength(calls.length);
  expect(capped.events.filter((event) => event.type === "error")).toEqual([]);
});
it("reports a provider it cannot reach as offline, not as an internal error", async () => {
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
it("names the address of a provider it cannot reach", async () => {
  const refused: LlmGateway["stream"] = async function* () {
    yield {
      type: "error",
      error: mapProviderError(Error("connect ECONNREFUSED 127.0.0.1:1234"), "http://127.0.0.1:1234/v1"),
      aborted: false,
    };
  };
  const run = fixture(refused);
  expect((await run.runtime.send("go")).stopReason).toBe("error");
  expect(run.events).toContainEqual({
    type: "error",
    code: "OFFLINE",
    messageKey: "errors.OFFLINE",
    retryable: true,
    params: { endpoint: "http://127.0.0.1:1234/v1" },
  });
});
it("keeps the provider's reason of a provider failure for the user", async () => {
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

it.each([
  ["provider.signedOut", false],
  ["errors.PROVIDER", true],
])(
  "reports a provider error from preparing the model as itself, not as INTERNAL (%s)",
  async (key, retryable) => {
    const capabilities = {
      contextWindow: 6000,
      maxOutputTokens: 1000,
      safetyMargin: 1024,
      input: ["text" as const],
      inputBudget: 3976,
      supportsTools: true,
    };
    const f = fixture(async function* () {}, [], {
      gateway: {
        selectedModel: () => "scenario",
        models: async () => ({ reachability: "pass", models: [] }),
        capabilities: () => capabilities,
        prepareModel: async () => {
          throw { code: "PROVIDER", messageKey: key };
        },
        stream: async function* () {},
      },
    });
    expect((await f.runtime.send("go")).stopReason).toBe("error");
    expect(f.events.find(({ type }) => type === "error")).toEqual({
      type: "error",
      code: "PROVIDER",
      messageKey: key,
      retryable,
    });
  },
);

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
it("keeps the start and the end of an unshaped result over the limit", () => {
  const text = `BUILD START\n${"x".repeat(50_000)}\nerror: missing symbol\nFAILED`;
  const cut = cutMiddle(text, 8000);
  expect(cut.length).toBeLessThanOrEqual(8000);
  expect(cut.startsWith("BUILD START\n")).toBe(true);
  expect(cut.endsWith("error: missing symbol\nFAILED")).toBe(true);
  const marker = /\n\[truncated: tool result limit; (\d+) characters omitted here\]\n/.exec(cut);
  expect(cut.length - (marker?.[0].length ?? 0) + Number(marker?.[1])).toBe(text.length);
  expect(cutMiddle("😀".repeat(10_000), 8001)).not.toMatch(/[\uD800-\uDBFF]\n\[|\]\n[\uDC00-\uDFFF]/);
});

it("ends the turn after Stop even when a reading tool ignores the abort", async () => {
  vi.useFakeTimers();
  try {
    let replies = 0;
    const f = fixture(
      async function* () {
        replies++;
        yield { type: "done", message: message([call], "toolUse") };
      },
      [
        {
          name: "read",
          class: "read",
          description: "read",
          params: z.strictObject({ path: z.string() }),
          execute: () => new Promise<string>(() => {}),
        },
      ],
    );
    f.runtime.onEvent((e) => {
      if (e.type === "tool.started") f.runtime.abort();
    });
    const sending = f.runtime.send("start");
    await vi.advanceTimersByTimeAsync(2000);
    expect((await sending).stopReason).toBe("aborted");
    expect(f.events.find((e) => e.type === "tool.done")).toMatchObject({ ok: false, aborted: true });
    expect(replies).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps a tool's own outcome when it settles within the grace after Stop", async () => {
  vi.useFakeTimers();
  try {
    const controller = new AbortController();
    let finish!: (value: string) => void;
    const waiting = untilAbandoned(
      new Promise<string>((resolve) => (finish = resolve)),
      controller.signal,
      2000,
    );
    controller.abort();
    await vi.advanceTimersByTimeAsync(1999);
    finish("done");
    await expect(waiting).resolves.toBe("done");
    const ignored = untilAbandoned(new Promise<string>(() => {}), controller.signal, 2000);
    const rejected = expect(ignored).rejects.toThrow("Aborted.");
    await vi.advanceTimersByTimeAsync(2000);
    await rejected;
  } finally {
    vi.useRealTimers();
  }
});

it("logs a VERA error object by its code and message key, not as [object Object]", () => {
  expect(errorText({ code: "INVALID", messageKey: "errors.INVALID" })).toBe(
    '{"code":"INVALID","messageKey":"errors.INVALID"}',
  );
  expect(errorText(Error("socket closed"))).toContain("Error: socket closed");
  expect(errorText("plain")).toBe("plain");
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  expect(errorText(cyclic)).toBe("[object Object]");
});

it("gives repeated, empty and already stored tool-call identities one of their own (G2)", async () => {
  const replies = [
    message(
      [
        invoke("read", "functions.read:0"),
        invoke("read", "functions.read:0"),
        invoke("read", ""),
        invoke("read", "stored"),
        invoke("read", "call_abc|fc_def"),
      ],
      "toolUse",
    ),
    message([{ type: "text", text: "done" }]),
  ];
  const logged: string[] = [];
  const f = fixture(
    async function* () {
      yield { type: "done", message: replies.shift()! };
    },
    [tool("read")],
    { toolCallIdTaken: (id) => id === "stored", log: (text) => void logged.push(text) },
  );
  expect((await f.runtime.send("Read")).stopReason).toBe("end");
  const started = f.events.flatMap((event) => (event.type === "tool.started" ? [event.callId] : []));
  expect(started).toHaveLength(5);
  expect(new Set(started).size).toBe(5);
  expect(started[0]).toBe("functions.read:0");
  expect(started[1]).toMatch(/^functions\.read:0_id\d+$/);
  expect(started[2]).toMatch(/^call_id\d+$/);
  expect(started[3]).toMatch(/^stored_id\d+$/);
  expect(started[4]).toBe("call_abc|fc_def");
  const sent = f.requests[1]?.messages ?? [];
  const calls = sent.flatMap((m) =>
    m.role === "assistant" ? m.content.flatMap((c) => (c.type === "toolCall" ? [c.id] : [])) : [],
  );
  const results = sent.flatMap((m) => (m.role === "toolResult" ? [m.toolCallId] : []));
  expect(calls).toEqual(started);
  expect(results).toEqual(started);
  expect(f.events.filter((event) => event.type === "tool.done")).toHaveLength(5);
  expect(logged.filter((line) => line.startsWith("Tool call identity replaced"))).toHaveLength(3);
});

it("replaces a tool-call identity that the conversation it continues already has", async () => {
  const replies = [
    message([invoke("read", "earlier")], "toolUse"),
    message([{ type: "text", text: "done" }]),
  ];
  const messages = [
    { role: "user" as const, content: "Before", timestamp: 1 },
    message([invoke("read", "earlier")], "toolUse"),
    {
      role: "toolResult" as const,
      toolCallId: "earlier",
      toolName: "read",
      content: [{ type: "text" as const, text: "first" }],
      isError: false,
      timestamp: 1,
    },
  ];
  const f = fixture(
    async function* () {
      yield { type: "done", message: replies.shift()! };
    },
    [tool("read")],
    { toolCallIdTaken: () => false },
    { messages },
  );
  expect((await f.runtime.send("Again")).stopReason).toBe("end");
  const sent = f.requests[1]?.messages ?? [];
  expect(sent.slice(0, 3)).toEqual(messages);
  expect(sent.flatMap((m) => (m.role === "toolResult" ? [m.toolCallId] : []))).toEqual([
    "earlier",
    expect.stringMatching(/^earlier_id\d+$/),
  ]);
});

it("puts the note of the host before the next message in the transcript only", async () => {
  const f = fixture(
    async function* () {
      yield { type: "done", message: message([{ type: "text", text: "done" }]) };
    },
    [],
    {},
    { note: "[Note]", localTime: () => "[Time]" },
  );
  await f.runtime.send("First");
  await f.runtime.send("Second");
  expect(f.runtime.messages().flatMap((m) => (m.role === "user" ? [m.content] : []))).toEqual([
    "[Note]\n[Time]\nFirst",
    "[Time]\nSecond",
  ]);
  expect(f.events.flatMap((event) => (event.type === "message.user" ? [event.text] : []))).toEqual([
    "First",
    "Second",
  ]);
});

it("answers a call whose argument text was not whole JSON without asking or running it (G3)", async () => {
  const written: unknown[] = [];
  let asked = 0;
  const cut = {
    type: "toolCall" as const,
    id: "cut",
    name: "write",
    arguments: { path: "a.c", content: "printf(" },
  };
  const whole = {
    type: "toolCall" as const,
    id: "whole",
    name: "write",
    arguments: { path: "b.c", content: "ok" },
  };
  const replies = [message([cut, whole], "toolUse"), message([{ type: "text", text: "done" }])];
  let first = true;
  const f = fixture(
    async function* () {
      const reply = replies.shift()!;
      yield { type: "done", message: reply, ...(first ? { invalidArguments: [0] } : {}) };
      first = false;
    },
    [
      tool("write", {
        class: "write",
        params: z.strictObject({ path: z.string(), content: z.string() }),
        execute: async (args) => {
          written.push(args);
          return "written";
        },
      }),
    ],
    {
      approve: async () => {
        asked++;
        return "approved";
      },
    },
  );
  expect((await f.runtime.send("Write")).stopReason).toBe("end");
  expect(written).toEqual([{ path: "b.c", content: "ok" }]);
  expect(asked).toBe(1);
  const results = (f.requests[1]?.messages ?? []).flatMap((m) => (m.role === "toolResult" ? [m] : []));
  expect(results.map((r) => [r.toolCallId, r.isError])).toEqual([
    ["cut", true],
    ["whole", false],
  ]);
  expect(JSON.stringify(results[0]?.content)).toContain("Not executed: the arguments were not valid JSON");
});
