// REQ-FUNC-bc5072f7
import { expect, it } from "vitest";
import type { LlmEvent, LlmGateway, LlmRequest } from "../llm/gateway.js";
import type { DiagnosticEvent } from "./events.js";
import { observeGateway } from "./gateway.js";

const request = (signal = new AbortController().signal): LlmRequest => ({
  model: "replay/test",
  system: "SYSTEM PROMPT TEXT",
  messages: [{ role: "user", content: "private question", timestamp: 0 }],
  tools: [],
  signal,
  sessionId: "ses_1",
});
function gateway(events: LlmEvent[], fail?: Error): LlmGateway {
  return {
    selectedModel: () => "m",
    capabilities: () => ({}) as ReturnType<LlmGateway["capabilities"]>,
    models: async () => ({}) as Awaited<ReturnType<LlmGateway["models"]>>,
    async *stream() {
      for (const event of events) yield event;
      if (fail) throw fail;
    },
  };
}

it("adds one start and one end per request with timings and outcome, never prompt or reply text", async () => {
  const seen: DiagnosticEvent[] = [];
  let time = 0;
  const observed = observeGateway(
    gateway([
      { type: "text", delta: "secret reply" },
      {
        type: "done",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "secret reply" }],
          stopReason: "stop",
          usage: { input: 10, output: 4 },
        } as unknown as Extract<LlmEvent, { type: "done" }>["message"],
      },
    ]),
    (event) => seen.push(event),
    { now: () => (time += 5), id: () => "REQ1" },
  );
  const events: LlmEvent[] = [];
  for await (const event of observed.stream(request())) events.push(event);
  expect(events).toHaveLength(2);
  expect(seen).toEqual([
    expect.objectContaining({ type: "model.request.started", requestId: "REQ1", sessionId: "ses_1" }),
    expect.objectContaining({
      type: "model.request.ended",
      requestId: "REQ1",
      data: expect.objectContaining({ outcome: "done", stopReason: "stop", inputTokens: 10, textChars: 12 }),
    }),
  ]);
  expect(JSON.stringify(seen)).not.toMatch(/secret reply|SYSTEM PROMPT|private question/);
  expect(observed.selectedModel("x")).toBe("m");
});

it("reports provider errors and thrown streams, and survives a throwing observer", async () => {
  const seen: DiagnosticEvent[] = [];
  const failing = observeGateway(
    gateway([
      { type: "error", error: { code: "PROVIDER", messageKey: "provider.rateLimited" }, aborted: false },
    ]),
    (event) => seen.push(event),
  );
  for await (const _ of failing.stream(request()));
  expect(seen.at(-1)?.data).toMatchObject({ outcome: "error", errorCode: "PROVIDER" });
  const thrown = observeGateway(gateway([], Error("boom")), () => {
    throw Error("observer broken");
  });
  await expect(
    (async () => {
      for await (const _ of thrown.stream(request()));
    })(),
  ).rejects.toThrow("boom");
});
