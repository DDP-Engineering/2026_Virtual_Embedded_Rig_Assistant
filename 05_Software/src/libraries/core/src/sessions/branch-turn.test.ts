import type { ToolCall } from "@earendil-works/pi-ai";
import type { MachineSnapshot } from "@vera/shared";
import { expect, it } from "vitest";
import type { LlmRequest } from "../llm/gateway.js";
import { branchSetup, type Env, oversized, recordedSession } from "./branch.test-support.js";

const note =
  "[This session was branched. The conversation above was copied from another session. Workbench files may have changed since: read a file again before you rely on its content. Terminals, background runs, browser pages and delegated sessions mentioned above are not available here.]";
const branch = async (env: Env, id: string, beforeTurnId: string | null = null) =>
  (await env.service.branch(id, { beforeTurnId, takeMessage: false })).session.id;
const sent = ({ system, tools, messages }: LlmRequest) => ({
  system,
  tools,
  messages: messages.map(({ timestamp: _, ...message }) => message),
});
const userTexts = (request: LlmRequest | undefined) =>
  request?.messages.filter((message) => message.role === "user").map((message) => message.content);
const storedTexts = (env: Env, id: string) =>
  env
    .rows("messages", id)
    .filter((row) => row.role === "user")
    .map((row) => (JSON.parse(String(row.content_json)) as { content: string }).content);
/** Lets the test change the tool calls of the scripted model. */
function changeCalls(env: Env, change: (call: ToolCall, request: LlmRequest) => void) {
  const answer = env.gateway.stream;
  env.gateway.stream = async function* (request) {
    for await (const event of answer(request)) {
      if (event.type === "done")
        for (const part of event.message.content) if (part.type === "toolCall") change(part, request);
      yield event;
    }
  };
}

it("sends the request the original sent, apart from the note, and reuses its summary", async () => {
  const env = await branchSetup();
  const { id, before } = await recordedSession(env);
  const originals = [...env.gateway.requests];
  const compared: string[] = [];
  for (const { turnId, text, messages, requests } of before) {
    if (!text || text === oversized) continue;
    const copy = await branch(env, id, turnId);
    const from = env.gateway.requests.length;
    const summaries = env.gateway.summaries.length;
    await env.turn(copy, text);
    const request = env.gateway.requests[from];
    const own = request && sent(request);
    const last = own?.messages.at(-1);
    if (last && messages) {
      expect(last.content).toBe(`${note}\n${text}`);
      last.content = text;
    }
    expect(own).toEqual(sent(originals[requests] as LlmRequest));
    if (text === "What next?") {
      expect(JSON.stringify(own?.messages)).toContain("Earlier work.");
      expect(env.gateway.summaries).toHaveLength(summaries);
    }
    compared.push(text.slice(0, 6));
  }
  expect(compared).toEqual(["tools ", "QUEUED", "STOPPE", "six wo", "seven ", "eight ", "What n"]);
}, 60_000);

it("sends the same request after the original is deleted, and still reuses its summary", async () => {
  const env = await branchSetup();
  const { id, before } = await recordedSession(env);
  const last = before.at(-1);
  const original = env.gateway.requests[last?.requests ?? -1] as LlmRequest;
  const copy = await branch(env, id, last?.turnId ?? "");
  await env.service.delete(id);
  await env.restart();
  const summaries = env.gateway.summaries.length;
  await env.turn(copy, "What next?");
  const own = sent(env.gateway.requests.at(-1) as LlmRequest);
  expect(own.messages.at(-1)?.content).toBe(`${note}\nWhat next?`);
  expect(own.messages.slice(0, -1)).toEqual(sent(original).messages.slice(0, -1));
  expect(env.gateway.summaries).toHaveLength(summaries);
}, 60_000);

it("asks for the provider's cache under the key of the first original, also in a branch of a branch", async () => {
  const env = await branchSetup();
  env.host.advanced = { app: () => ({ recentTailTokens: 0 }), workbench: () => ({}) };
  const id = env.service.create().id;
  await env.turn(id, "First");
  const first = await branch(env, id);
  const second = await branch(env, first);
  const keys = ({ sessionId, cacheKey }: LlmRequest) => ({ sessionId, cacheKey });
  expect(env.gateway.requests.map(keys)).toEqual([{ sessionId: id, cacheKey: undefined }]);
  env.gateway.requests.length = 0;
  await env.service.delete(first);
  await env.service.delete(id);
  await env.restart();
  await env.turn(second, "Second");
  expect(await env.service.compactNow(second)).toBe("completed");
  expect(env.gateway.requests.map(keys)).toEqual([{ sessionId: second, cacheKey: id }]);
  expect(env.gateway.summaries.map(keys)).toEqual([{ sessionId: second, cacheKey: id }]);
}, 60_000);

it("puts the note before the first message only, and not in the conversation the user sees", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  const first = await env.turn(id, "First");
  const copy = await branch(env, id);
  await env.turn(copy, "Second");
  await env.turn(copy, "Third");
  expect(userTexts(env.gateway.requests.at(-1))).toEqual(["First", `${note}\nSecond`, "Third"]);
  expect(storedTexts(env, copy)).toEqual(["First", `${note}\nSecond`, "Third"]);
  expect(env.events(copy).flatMap((event) => (event.type === "message.user" ? [event.text] : []))).toEqual([
    "First",
    "Second",
    "Third",
  ]);
  const again = await branch(env, copy);
  await env.turn(again, "Fourth");
  expect(storedTexts(env, again).at(-1)).toBe(`${note}\nFourth`);
  const empty = await branch(env, id, first);
  await env.turn(empty, "First again");
  expect(storedTexts(env, empty)).toEqual(["First again"]);
});

it("puts the note before the local time, and keeps the machine the original described", async () => {
  const env = await branchSetup();
  const machine = (branch: string): MachineSnapshot => ({
    system: { state: "unavailable" },
    folders: { workbench: "/bench", additional: [] },
    git: { state: "repository", branch },
    serial: { state: "unavailable" },
  });
  let described = machine("before");
  env.host.environment = { enabled: () => true, collect: async () => described, immediate: () => described };
  env.host.prompt = (_mode, prompt) => `rules ${JSON.stringify(prompt?.machine)}`;
  const id = env.service.create().id;
  const first = await env.turn(id, "First");
  described = machine("after");
  const copy = await branch(env, id);
  await env.turn(copy, "Second");
  const request = env.gateway.requests.at(-1);
  expect(request?.system).toBe(env.gateway.requests[0]?.system);
  const [time, second] = userTexts(request)?.map(String) ?? [];
  expect(time).toMatch(/^\[Local time: .+\]\nFirst$/);
  expect(second).toBe(`${note}\n${time?.split("\n")[0]}\nSecond`);
  await env.turn(await branch(env, id, first), "First");
  expect(sent(env.gateway.requests.at(-1) as LlmRequest)).toEqual(
    sent(env.gateway.requests[0] as LlmRequest),
  );
});

it("keeps the note for the next message when the first one is rejected for its size", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  await env.turn(id, "First");
  const copy = await branch(env, id);
  await env.turn(copy, oversized, "limit");
  await env.restart();
  await env.turn(copy, "Shorter");
  await env.turn(copy, "Next");
  expect(storedTexts(env, copy)).toEqual(["First", `${note}\nShorter`, "Next"]);
});

it("puts the note before a plan review that is sent first", async () => {
  const env = await branchSetup();
  const id = env.service.create().id;
  await env.turn(id, "First");
  env.record(id, { type: "todo.updated", items: [{ text: "Measure", status: "pending" }] });
  const copy = await branch(env, id);
  env.service.savePlanComment(copy, {
    action: "create",
    target: { revision: 1, stepIndex: 0, stepText: "Measure", range: null },
    text: "Use the scope",
    expectedFeedbackRevision: 0,
  });
  env.service.reviewPlan(copy, { expectedPlanRevision: 1, expectedFeedbackRevision: 1 });
  expect((await env.service.waitIdle(copy))?.stopReason).toBe("end");
  expect(userTexts(env.gateway.requests.at(-1))?.at(-1)).toMatch(/^\[This session was branched\./);
  expect(storedTexts(env, copy).at(-1)).toBe(userTexts(env.gateway.requests.at(-1))?.at(-1));
  expect(env.service.get(copy).snapshot.items.at(-2)).toMatchObject({
    kind: "user",
    text: expect.not.stringContaining("branched"),
  });
  await env.turn(copy, "Next");
  expect(storedTexts(env, copy).at(-1)).toBe("Next");
});

it("works after the original is deleted, also when the model repeats a call ID of the original", async () => {
  const env = await branchSetup();
  changeCalls(env, (call) => {
    call.id = "call_same";
  });
  const id = env.service.create().id;
  await env.turn(id, "First READFILE");
  const copy = await branch(env, id);
  await env.service.delete(id);
  await env.restart();
  await env.turn(copy, "Second READFILE");
  const messages = env.gateway.requests.at(-1)?.messages ?? [];
  const calls = messages.flatMap((message) =>
    message.role === "assistant"
      ? message.content.flatMap((part) => (part.type === "toolCall" ? part.id : []))
      : [],
  );
  expect(calls).toEqual(["call_same", expect.stringMatching(/^call_same_./)]);
  expect(messages.flatMap((message) => (message.role === "toolResult" ? message.toolCallId : []))).toEqual(
    calls,
  );
  const tools = env.service.get(copy).snapshot.items.filter((item) => item.kind === "tool");
  expect(tools.map((item) => [item.id, item.status])).toEqual(calls.map((call) => [call, "ok"]));
});

it("does not take over which files the original has read", async () => {
  const env = await branchSetup();
  const id = env.service.create(null, "auto-edit").id;
  await env.turn(id, "First READFILE");
  const copy = await branch(env, id);
  changeCalls(env, (call) => {
    call.name = "write";
    call.arguments = { path: "big.txt", content: "replaced" };
  });
  await env.turn(copy, "Second READFILE");
  const result = env.gateway.requests.at(-1)?.messages.findLast((message) => message.role === "toolResult");
  expect(JSON.stringify(result?.content)).toContain("Read the file before overwriting it.");
});

it("offers the tools the original offered at the cut", async () => {
  const env = await branchSetup();
  env.host.compactToolOffers = true;
  changeCalls(env, (call) => {
    call.name = "discover_tools";
    call.arguments = {};
  });
  const id = env.service.create().id;
  const first = await env.turn(id, "First READFILE");
  const second = await env.turn(id, "Second");
  const offered = (request: LlmRequest | undefined) => request?.tools.map((tool) => tool.name);
  const [compact, , full] = env.gateway.requests.map(offered);
  expect(full?.length).toBeGreaterThan(compact?.length ?? 0);
  await env.turn(await branch(env, id, first), "Second");
  expect(offered(env.gateway.requests.at(-1))).toEqual(compact);
  await env.turn(await branch(env, id, second), "Second");
  expect(offered(env.gateway.requests.at(-1))).toEqual(full);
  await env.restart();
  await env.turn(await branch(env, id, second), "Second");
  expect(offered(env.gateway.requests.at(-1))).toEqual(compact);
});
