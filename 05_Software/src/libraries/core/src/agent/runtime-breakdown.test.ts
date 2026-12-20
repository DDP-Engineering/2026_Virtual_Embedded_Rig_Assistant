// REQ-FUNC-d1ba52d3, REQ-FUNC-66feb27c
import type { AssistantMessage, Message } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { LlmGateway, LlmRequest } from "../llm/gateway.js";
import { conservativeCompactor } from "./conservative-counting.test-support.js";
import { ContextPolicy } from "./context.js";
import type { PromptSection } from "./prompt.js";
import { ReferenceRuntime, zeroUsage } from "./runtime.js";
import type { PreparedRequest, RuntimeEvent, ToolDef } from "./types.js";

const reply = (): AssistantMessage => ({
  role: "assistant",
  content: [{ type: "text", text: "Answer" }],
  stopReason: "stop",
  usage: { ...zeroUsage(), input: 10 },
  timestamp: 1,
  api: "replay",
  provider: "replay",
  model: "scenario",
});
const system = "You are VERA.\n\n<workbench>\nBoard notes\n</workbench>\n\nEnvironment:\n- Date";
const sections: PromptSection[] = [
  {
    kind: "workbench",
    start: system.indexOf("<workbench>"),
    end: system.indexOf("</workbench>") + "</workbench>".length,
  },
  { kind: "environment", start: system.indexOf("Environment:"), end: system.length },
];
const tool: ToolDef = {
  name: "read",
  description: "Read a file.",
  params: z.object({ path: z.string() }),
  mode: "read",
  execute: async () => "",
} as unknown as ToolDef;

function fixture(contextWindow = 60_000, messages: Message[] = []) {
  const events: RuntimeEvent[] = [];
  const requests: LlmRequest[] = [];
  const prepared: PreparedRequest[] = [];
  let id = 0;
  const gateway: LlmGateway = {
    selectedModel: () => "scenario",
    models: async () => ({ reachability: "pass", models: [] }),
    capabilities: () => ({
      contextWindow,
      maxOutputTokens: 1000,
      safetyMargin: 1024,
      input: ["text" as const],
      inputBudget: contextWindow - 2024,
      supportsTools: true,
    }),
    async *stream(request) {
      requests.push(request);
      yield { type: "done", message: reply() };
    },
  };
  // No summary request: these tests measure the chat request itself.
  const compactor = conservativeCompactor();
  compactor.settings = { ...compactor.settings, automatic: false };
  const runtime = new ReferenceRuntime({
    gateway,
    now: () => 1,
    nextId: () => `id${++id}`,
    approve: async () => "approved",
    requestPrepared: (request) => prepared.push(request),
  });
  runtime.onEvent((event) => events.push(event));
  runtime.start({
    systemPrompt: system,
    systemSections: sections,
    model: "replay/scenario",
    tools: [tool],
    messages,
    contextPolicy: new ContextPolicy(),
    contextCompactor: compactor,
  });
  return { runtime, events, requests, prepared };
}
const preflight = (events: RuntimeEvent[]) =>
  events.filter(
    (e): e is Extract<RuntimeEvent, { type: "usage.updated" }> =>
      e.type === "usage.updated" && e.contextTokens !== undefined,
  );

describe("request breakdown in the runtime", () => {
  it("attaches a breakdown that adds up to the counted request (REQ-FUNC-d1ba52d3)", async () => {
    const f = fixture();
    await f.runtime.send("Which pin drives the LED?");
    const [usage] = preflight(f.events);
    const breakdown = usage?.breakdown ?? {};
    const sum = Object.values(breakdown).reduce<number>((n, value) => n + (value ?? 0), 0);
    expect(sum).toBe(usage?.contextTokens);
    expect(breakdown.workbench).toBeGreaterThan(0);
    expect(breakdown.environment).toBeGreaterThan(0);
    expect(breakdown.system).toBeGreaterThan(0);
    expect(breakdown.tools).toBeGreaterThan(0);
    expect(breakdown.user).toBeGreaterThan(0);
    // Consumption-only updates after the reply carry no breakdown of their own.
    const consumption = f.events.filter((e) => e.type === "usage.updated" && e.contextTokens === undefined);
    expect(consumption.length).toBeGreaterThan(0);
    expect(consumption.some((e) => e.type === "usage.updated" && e.breakdown)).toBe(false);
  });

  it("measures a request refused for exceeding the input budget", async () => {
    const f = fixture(3000);
    await f.runtime.send(`Long question ${"x".repeat(8000)}`);
    expect(f.requests).toHaveLength(0);
    const [usage] = preflight(f.events);
    expect(usage?.breakdown?.user).toBeGreaterThan(0);
    // The viewer then shows this refused request, the one the breakdown describes (RULING-002).
    expect(f.prepared).toHaveLength(1);
    expect(f.prepared[0]?.system).toBe(system);
    expect(f.prepared[0]?.sections).toEqual(sections);
  });

  it("measures a tool result as shortened to fit, not as stored", async () => {
    const stored = JSON.stringify({ body: "x".repeat(20_000), ref: "src/main.c#L1-L400" });
    const history: Message[] = [
      { role: "user", content: "Read main.c", timestamp: 1 },
      {
        ...reply(),
        content: [{ type: "toolCall", id: "a", name: "read", arguments: { path: "src/main.c" } }],
      },
      {
        role: "toolResult",
        toolCallId: "a",
        toolName: "read",
        content: [{ type: "text", text: stored }],
        isError: false,
        timestamp: 1,
      },
      reply(),
    ];
    const f = fixture(8000, history);
    await f.runtime.send("Which pin drives the LED?");
    expect(f.requests).toHaveLength(1);
    const [usage] = preflight(f.events);
    const sent = JSON.stringify(f.requests[0]?.messages);
    expect(sent).toContain("[context truncated]");
    expect(sent).not.toContain(stored);
    // Counted against the request as sent: the files share stays within the reduced request's total.
    const files = usage?.breakdown?.files ?? 0;
    expect(files).toBeGreaterThan(0);
    expect(files).toBeLessThan(stored.length / 4);
    expect(usage?.contextTokens).toBeLessThanOrEqual(8000 - 2024);
  });

  it("hands the exact system prompt, sections and tool specs of each sent request to the host (REQ-FUNC-66feb27c)", async () => {
    const f = fixture();
    await f.runtime.send("First");
    await f.runtime.send("Second");
    expect(f.prepared).toHaveLength(f.requests.length);
    for (const [index, request] of f.requests.entries()) {
      expect(f.prepared[index]?.system).toBe(request.system);
      expect(f.prepared[index]?.tools).toEqual(request.tools);
      expect(f.prepared[index]?.sections).toEqual(sections);
    }
  });
});
