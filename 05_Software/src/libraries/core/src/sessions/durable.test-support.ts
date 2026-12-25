import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { SessionEvent } from "@vera/shared";
import { onTestFinished } from "vitest";
import { zeroUsage } from "../agent/runtime.js";
import type { LlmGateway, LlmRequest } from "../llm/gateway.js";
import { openDb } from "../storage/db.js";
import { type SessionHost, SessionService } from "./service.js";

export function scriptedGateway(window: number, reportedInput: (request: LlmRequest) => number) {
  const requests: LlmRequest[] = [];
  const summaries: LlmRequest[] = [];
  const timeline: string[] = [];
  const reply = (text: string, input: number): AssistantMessage => ({
    role: "assistant",
    content: [{ type: "text", text }],
    stopReason: "stop",
    usage: { ...zeroUsage(), input },
    timestamp: 1,
    api: "scripted",
    provider: "scripted",
    model: "model",
  });
  let hold: Promise<void> | undefined;
  const gateway: LlmGateway & {
    requests: LlmRequest[];
    summaries: LlmRequest[];
    timeline: string[];
    hold(p?: Promise<void>): void;
  } = {
    requests,
    summaries,
    timeline,
    hold: (p) => {
      hold = p;
    },
    selectedModel: () => "model",
    models: async () => ({ reachability: "pass", models: [] }),
    capabilities: () => ({
      contextWindow: window,
      maxOutputTokens: 1000,
      safetyMargin: Math.max(1024, Math.ceil(window * 0.05)),
      input: ["text" as const],
      inputBudget: window - 1000 - Math.max(1024, Math.ceil(window * 0.05)),
      supportsTools: true,
    }),
    async *stream(request) {
      const summary =
        request.tools.length === 0 && request.system.includes("Summarize the completed historical");
      (summary ? summaries : requests).push(request);
      const last = request.messages.findLast((message) => message.role === "user");
      timeline.push(
        summary
          ? "summary-start"
          : `normal:${typeof last?.content === "string" ? last.content.slice(0, 12) : ""}`,
      );
      if (summary && hold) await hold;
      if (request.signal.aborted) {
        yield {
          type: "error",
          error: { code: "PROVIDER" as const, messageKey: "errors.PROVIDER" },
          aborted: true,
        };
        return;
      }
      if (summary) timeline.push("summary-done");
      const lastMessage = request.messages.at(-1);
      if (
        !summary &&
        lastMessage?.role === "user" &&
        typeof lastMessage.content === "string" &&
        lastMessage.content.includes("READFILE")
      ) {
        yield {
          type: "done",
          message: {
            ...reply("", reportedInput(request)),
            content: [
              {
                type: "toolCall",
                id: `call${requests.length}`,
                name: "read",
                arguments: { path: "big.txt" },
              },
            ],
            stopReason: "toolUse",
          },
        };
        return;
      }
      yield {
        type: "done",
        message: summary
          ? reply(JSON.stringify({ summary: "Earlier work.", decisions: ["kept"], outstandingWork: [] }), 50)
          : reply("Answer", reportedInput(request)),
      };
    },
  };
  return gateway;
}

export async function durableSetup(gateway: LlmGateway) {
  const root = await mkdtemp(join(tmpdir(), "vera-compaction-"));
  await mkdir(join(root, ".vera"));
  await writeFile(
    join(root, "big.txt"),
    Array.from({ length: 300 }, (_, line) => `line ${line} SECRETVALUE ${"x".repeat(60)}`).join("\n"),
  );
  const path = join(root, ".vera/vera.db");
  const options = { workbenchId: "wb_test", appVersion: "0" };
  let storage = await openDb(path, options);
  const host: SessionHost = {
    root,
    db: storage.db,
    gateway,
    clock: { now: () => new Date(1_763_657_640_000), sleep: async () => {} },
    model: () => "scripted/model",
    prompt: () => "rules",
  };
  let service = new SessionService(host);
  await service.waitReady();
  onTestFinished(async () => {
    await service.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  });
  return {
    host,
    get service() {
      return service;
    },
    events: (id: string): SessionEvent[] => service.exportSession(id).events.map((row) => row.event),
    async restart() {
      await service.close();
      storage.close();
      storage = await openDb(path, options);
      host.db = storage.db;
      service = new SessionService(host);
      await service.waitReady();
    },
  };
}
