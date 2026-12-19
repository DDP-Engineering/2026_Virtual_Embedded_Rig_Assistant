import { existsSync } from "node:fs";
import type { Message, ToolResultMessage } from "@earendil-works/pi-ai";
import { beforeAll, describe, expect, it } from "vitest";
import type * as Context from "./context.js";

let policy: typeof Context;
beforeAll(async () => {
  expect(existsSync(new URL("./context.ts", import.meta.url)), "M1 context policy exists").toBe(true);
  policy = await import("./context.js");
});
const caps = {
  contextWindow: 6000,
  maxOutputTokens: 1000,
  safetyMargin: 1024,
  input: ["text" as const],
  inputBudget: 3976,
  supportsTools: true,
};
const input = (messages: Message[] = []) => ({
  system: "system",
  tools: [{ name: "read", description: "read", parameters: { type: "object" } }],
  messages,
});
const assistant = (ids: string[]): Message => ({
  role: "assistant",
  content: ids.map((id) => ({ type: "toolCall", id, name: "read", arguments: { path: id } })),
  api: "replay",
  provider: "replay",
  model: "x",
  usage: {
    input: 17,
    output: 3,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 20,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason: "toolUse",
  timestamp: 1,
});
const result = (id: string, length: number, isError = false): ToolResultMessage => ({
  role: "toolResult",
  toolCallId: id,
  toolName: "read",
  content: [{ type: "text", text: JSON.stringify({ body: "x".repeat(length), ref: `${id}#L1-L2` }) }],
  isError,
  timestamp: 1,
});
describe("context budget", () => {
  it("counts system, tool schemas, framing, calls and results", () => {
    const counter = policy.conservativeCounter;
    const baseline = counter(input());
    expect(baseline.estimated).toBe(true);
    expect(counter({ ...input(), system: "s".repeat(100) }).tokens).toBeGreaterThan(baseline.tokens);
    expect(counter({ ...input(), tools: [] }).tokens).toBeLessThan(baseline.tokens);
    expect(counter(input([assistant(["a"]), result("a", 100)])).tokens).toBeGreaterThan(
      baseline.tokens + 100,
    );
    expect(counter(input([{ role: "user", content: "é", timestamp: 0 }])).tokens).toBeGreaterThan(
      counter(input([{ role: "user", content: "a", timestamp: 0 }])).tokens,
    );
  });
  it("reserves effective output and safety, using an injected whole-request counter", () => {
    const p = new policy.ContextPolicy(() => ({ tokens: 25, estimated: false }));
    expect(p.prepare(input(), caps)).toMatchObject({
      fits: true,
      contextTokens: 25,
      inputBudgetTokens: 3976,
      reservedOutputTokens: 1000,
      safetyMarginTokens: 1024,
      estimated: false,
    });
    expect(p.prepare(input(), { ...caps, contextWindow: 40000, maxOutputTokens: 3000 })).toMatchObject({
      inputBudgetTokens: 35000,
      safetyMarginTokens: 2000,
    });
  });
  it("enforces a provider input limit below the available context window", () => {
    let tokens = 101;
    const p = new policy.ContextPolicy(() => ({ tokens, estimated: false }));
    const limited = { ...caps, maxInputTokens: 100 };
    expect(p.prepare(input(), limited)).toMatchObject({ fits: false, inputBudgetTokens: 100 });
    tokens = 100;
    expect(p.prepare(input(), limited)).toMatchObject({ fits: true, inputBudgetTokens: 100 });
  });
  it("reduces completed results oldest-first, preserving refs, outcomes and pairs without mutations", () => {
    const messages: Message[] = [
      { role: "user", content: "keep", timestamp: 0 },
      assistant(["a", "b", "c"]),
      result("a", 3000, true),
      result("b", 3000),
      result("c", 3000),
    ];
    const saved = JSON.stringify(messages);
    const p = new policy.ContextPolicy((request) => ({
      tokens: JSON.stringify(request).length,
      estimated: false,
    }));
    const reduced = p.prepare(input(messages), caps);
    expect(reduced.fits).toBe(true);
    expect(reduced.contextTokens).toBeLessThanOrEqual(3976);
    expect(JSON.stringify(messages)).toBe(saved);
    const results = reduced.messages.filter((m): m is ToolResultMessage => m.role === "toolResult");
    expect(results.map((r) => r.toolCallId)).toEqual(["a", "b", "c"]);
    expect(results[0]?.isError).toBe(true);
    expect(JSON.stringify(results[0])).toContain("[context truncated]");
    expect(JSON.stringify(results[0])).toContain("Request a smaller part");
    expect(JSON.stringify(results)).toContain("a#L1-L2");
    expect(JSON.stringify(results)).toContain("b#L1-L2");
    expect(JSON.stringify(reduced.messages[1])).toBe(JSON.stringify(messages[1]));
  });
  it("measures the whole request at most twice while it reduces many results (P5)", () => {
    const ids = Array.from({ length: 6 }, (_, index) => `r${index}`);
    const messages: Message[] = [
      { role: "user", content: "keep", timestamp: 0 },
      assistant(ids),
      ...ids.map((id) => result(id, 1500)),
    ];
    let whole = 0;
    const p = new policy.ContextPolicy((request) => {
      if (request.messages.length > 1) whole++;
      return policy.conservativeCounter(request);
    });
    const reduced = p.prepare(input(messages), caps);
    expect(whole).toBe(2);
    expect(reduced.fits).toBe(true);
    // The same count as measuring the reduced request whole, and the oldest results reduced first.
    expect(reduced.contextTokens).toBe(policy.conservativeCounter(input(reduced.messages)).tokens);
    const truncated = reduced.messages.slice(2).map((m) => JSON.stringify(m).includes("[context truncated]"));
    expect(truncated[0]).toBe(true);
    expect(truncated).toEqual([...truncated].sort((a, b) => Number(b) - Number(a)));
  });
  it("keeps mandatory system/current user/unresolved calls and declines irreducible input", () => {
    const p = new policy.ContextPolicy();
    const request = {
      ...input([assistant(["pending"]), { role: "user" as const, content: "x".repeat(6000), timestamp: 0 }]),
      system: "rules",
    };
    const reduced = p.prepare(request, caps);
    expect(reduced.fits).toBe(false);
    expect(reduced.messages).toEqual(request.messages);
    expect(p.prepare({ ...input(), system: "x".repeat(6000) }, caps).fits).toBe(false);
    expect(
      p.prepare({ ...input(), tools: [{ name: "r", description: "x".repeat(6000), parameters: {} }] }, caps)
        .fits,
    ).toBe(false);
  });
});

// REQ-NFR-4721c12f
describe("calibrated counting", () => {
  const big = (id: string): ToolResultMessage => ({
    role: "toolResult",
    toolCallId: id,
    toolName: "read",
    content: [{ type: "text", text: "x".repeat(3000) }],
    isError: false,
    timestamp: 1,
  });
  it("scales an estimated count, keeps the raw count and avoids reduction that the scaled count does not need", () => {
    const request = input([{ role: "user", content: "q", timestamp: 1 }, assistant(["a"]), big("a")]);
    const raw = new policy.ContextPolicy().prepare(request, caps);
    expect(raw.fits).toBe(true);
    const unscaled = new policy.ContextPolicy().prepare(
      input([...request.messages, assistant(["b"]), big("b")]),
      caps,
    );
    // Over budget raw: M1 reduces a result.
    expect(JSON.stringify(unscaled.messages)).toContain("[context truncated]");
    const scaled = new policy.ContextPolicy().prepare(
      input([...request.messages, assistant(["b"]), big("b")]),
      caps,
      true,
      undefined,
      0.25,
    );
    expect(scaled.rawTokens).toBeGreaterThan(caps.inputBudget);
    expect(scaled.contextTokens).toBe(Math.ceil(scaled.rawTokens * 0.25));
    expect(scaled.fits).toBe(true);
    expect(JSON.stringify(scaled.messages)).not.toContain("[context truncated]");
  });
  it("never counts above the conservative estimate and leaves exact counts unscaled", () => {
    const request = input([{ role: "user", content: "q", timestamp: 1 }]);
    const conservative = new policy.ContextPolicy().prepare(request, caps);
    expect(new policy.ContextPolicy().prepare(request, caps, true, undefined, 3).contextTokens).toBe(
      conservative.contextTokens,
    );
    const exact = new policy.ContextPolicy(() => ({ tokens: 1000, estimated: false }));
    const view = exact.prepare(request, caps, true, undefined, 0.25);
    expect(view.contextTokens).toBe(1000);
    expect(view.rawTokens).toBe(1000);
  });
});
