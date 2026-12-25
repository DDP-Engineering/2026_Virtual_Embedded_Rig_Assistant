import type { SessionEvent, TodoItem } from "@vera/shared";
import { expect } from "vitest";
import { ContextPolicy } from "../agent/context.js";
import type { LlmRequest } from "../llm/gateway.js";
import { TodosRepository } from "../storage/repos/todos.js";
import { durableSetup, scriptedGateway } from "./durable.test-support.js";
import { SessionHub } from "./hub.js";

const window = 64000;
const plan: TodoItem[] = [{ text: "Measure the reset line", status: "pending" }];
export const oversized = "Log entry: device busy. ".repeat(10_000);
export const long = (label: string) => `${label} ${"words ".repeat(3000)}`;

export type Env = Awaited<ReturnType<typeof branchSetup>>;

/** A real database with a scripted model. `acts` run once, when the model gets a message with their word. */
export async function branchSetup() {
  const gateway = scriptedGateway(
    window,
    (request) =>
      new ContextPolicy().prepare(
        { system: request.system, tools: request.tools, messages: request.messages },
        {
          contextWindow: window,
          maxOutputTokens: 1000,
          safetyMargin: 1024,
          input: ["text"],
          inputBudget: window - 2024,
          supportsTools: true,
        },
        false,
      ).rawTokens,
  );
  const acts = new Map<string, () => void | Promise<void>>();
  const answer = gateway.stream;
  gateway.stream = async function* (request: LlmRequest) {
    const text = String(request.messages.findLast((message) => message.role === "user")?.content);
    for (const [word, act] of acts)
      if (text.includes(word)) {
        acts.delete(word);
        await act();
      }
    yield* answer(request);
  };
  const env = await durableSetup(gateway);
  const record = (id: string, event: SessionEvent) => {
    const now = () => env.host.clock.now().toISOString();
    env.host.db.transaction(() => {
      if (event.type === "todo.updated")
        new TodosRepository(env.host.db).replace(id, event.items, env.host.clock.now().toISOString());
      new SessionHub(env.host.db, now).record(id, event);
    })();
  };
  return {
    gateway,
    acts,
    record,
    host: env.host,
    events: env.events,
    restart: env.restart,
    get service() {
      return env.service;
    },
    async turn(id: string, text: string, stopReason = "end") {
      const started = env.service.send(id, text);
      expect((await env.service.waitIdle(id))?.stopReason).toBe(stopReason);
      await env.service.waitCompaction(id);
      return started.turnId;
    },
    rows(table: string, id: string) {
      return env.host.db
        .prepare(`SELECT * FROM ${table} WHERE session_id=? ORDER BY rowid`)
        .all(id) as Record<string, unknown>[];
    },
  };
}

/** One turn of each kind that a cut has to handle, with what was stored before each of them. */
export async function recordedSession(env: Env) {
  let time = env.host.clock.now().getTime();
  const constant = env.host.clock;
  const now = () => {
    time += 1000;
    return new Date(time);
  };
  env.host.clock = { ...constant, now };
  const id = env.service.create().id;
  const before: { turnId: string; text: string; events: number; messages: number; requests: number }[] = [];
  const stored = (text: string) => ({
    text,
    events: env.events(id).length,
    messages: env.rows("messages", id).length,
    requests: env.gateway.requests.length,
  });
  const turn = async (text: string, stopReason?: string) => {
    const counts = stored(text);
    before.push({ ...counts, turnId: await env.turn(id, text, stopReason) });
  };
  await turn("tools READFILE");
  env.record(id, { type: "change.recorded", changeId: 1, path: "board.txt", added: 1, removed: 0 });
  env.record(id, { type: "artifact.saved", artifactId: "report", name: "report.txt", bytes: 5 });
  env.acts.set("QUEUED", () => void env.service.send(id, "Also the log"));
  await turn("QUEUED READFILE");
  await turn(oversized, "limit");
  env.acts.set("STOPPED", () => {
    env.service.send(id, "Never delivered");
    env.service.stop(id);
  });
  await turn("STOPPED", "aborted");
  env.record(id, { type: "todo.updated", items: plan });
  env.service.savePlanComment(id, {
    action: "create",
    target: { revision: 1, stepIndex: 0, stepText: "Measure the reset line", range: null },
    text: "Use the scope",
    expectedFeedbackRevision: 0,
  });
  const counts = stored("");
  const review = env.service.reviewPlan(id, { expectedPlanRevision: 1, expectedFeedbackRevision: 1 });
  expect((await env.service.waitIdle(id))?.stopReason).toBe("end");
  await env.service.waitCompaction(id);
  before.push({ ...counts, turnId: review.turnId });
  env.record(id, { type: "todo.updated", items: [{ text: "Replace the capacitor", status: "pending" }] });
  for (const label of ["six", "seven", "eight"]) await turn(long(label));
  await turn("What next?");
  env.host.clock = constant;
  return { id, before };
}
