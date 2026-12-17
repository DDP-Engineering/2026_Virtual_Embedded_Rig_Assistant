import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Message } from "@earendil-works/pi-ai";
import { type MaskingArea, workbenchSchema } from "@vera/shared";
import { afterEach, expect, it } from "vitest";
import { conservativeCounting } from "../agent/conservative-counting.test-support.js";
import {
  ContextPolicy,
  createMaskingResolver,
  openDb,
  type SessionHost,
  SessionService,
  ToolRegistry,
} from "../index.js";
import type { LlmEvent, LlmRequest } from "../llm/gateway.js";
import { ReplayGateway } from "../llm/replay.js";
import { readTool } from "../tools/read.js";
import { MaskingContextPolicy, maskModelStream, maskToolOutput } from "./masking.js";

const secret = "fixture-mqtt-private-password-283";
it("keeps masked document search within the live result limit", () => {
  const result = {
    coverage: "partial",
    usage: { mode: "keyword" },
    results: Array.from({ length: 20 }, () => ({ snippet: "stub ".repeat(60) })),
  };
  const masked = maskToolOutput(
    "search_docs",
    JSON.stringify(result),
    (text) => text.replaceAll("stub", "[REDACTED]"),
    8000,
  );
  expect(masked.length).toBeLessThanOrEqual(8000);
  expect(JSON.parse(masked)).toMatchObject({
    coverage: "partial",
    usage: { mode: "keyword" },
    truncated: true,
  });
});

it.each(["search_docs", "read_doc"])("omits a copyable %s citation when masking changes its ref", (tool) => {
  const ref = `docs/${secret}.md#h=power`;
  const result = { ref, citation: `[[${ref}]]`, text: "Power specifications" };
  const safe = { ref: "docs/board.md#h=power", citation: "[[docs/board.md#h=power]]" };
  const payload =
    tool === "read_doc"
      ? result
      : {
          coverage: "complete",
          usage: { mode: "keyword" },
          results: [result, safe],
        };
  const masked = maskToolOutput(tool, JSON.stringify(payload), (text) =>
    text.replaceAll(secret, "[REDACTED]"),
  );
  const parsed = JSON.parse(masked);
  const after = tool === "read_doc" ? parsed : parsed.results[0];
  expect(after.ref).toBe("docs/[REDACTED].md#h=power");
  expect(after.citation).toBeUndefined();
  expect(masked).not.toContain(secret);
  if (tool === "search_docs") expect(parsed.results[1]).toEqual(safe);
});

it("updates read pagination if masking expands the serialized page", () => {
  const value = Array.from({ length: 200 }, (_, index) => `${index + 1}: ${"stub".repeat(10)}`).join("\n");
  const masked = maskToolOutput(
    "read",
    JSON.stringify({ text: value, totalLines: 200, ref: "input.txt#L1-L200" }),
    (text) => text.replaceAll("stub", "[REDACTED]"),
    10_000,
  );
  const page = JSON.parse(masked) as { text: string; nextOffset: number; ref: string };
  const lines = page.text.split("\n");
  expect(masked.length).toBeLessThanOrEqual(10_000);
  expect(lines.at(-1)).toBe(`${lines.length}: ${"[REDACTED]".repeat(10)}`);
  expect(page.nextOffset).toBe(lines.length + 1);
  expect(page.ref).toBe(`input.txt#L1-L${lines.length}`);
});

it.each([
  ["run_command", "output"],
  ["terminal_read", "text"],
])("preserves the final %s diagnostic when masking expands its output past the limit", (name, field) => {
  const value = JSON.stringify({ [field]: `${"stub".repeat(1500)}\nLast line.` });
  expect(value.length).toBeLessThan(8000);
  const masked = maskToolOutput(name, value, (text) => text.replaceAll("stub", "[REDACTED]"), 8000);
  expect(masked.length).toBeLessThanOrEqual(8000);
  expect(masked).not.toContain("stub");
  expect(JSON.parse(masked)).toMatchObject({
    [field]: expect.stringMatching(/Last line\.$/),
    truncated: true,
  });
});

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});
async function setup(agent: boolean, exports: boolean, artifact = false, value = secret) {
  const root = await mkdtemp(join(tmpdir(), "vera-mask04-"));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, ".vera"));
  await mkdir(join(root, "scripts"));
  await writeFile(join(root, "input.txt"), `password=${value}`);
  await writeFile(
    join(root, "scripts/mask.jsonl"),
    [
      {
        toolCalls: [
          {
            name: artifact ? "artifact_save" : "read",
            args: artifact
              ? { name: "report.txt", content: value, description: value }
              : { path: "input.txt" },
          },
        ],
      },
      { text: `Result ${value} tail` },
    ]
      .map((step) => JSON.stringify(step))
      .join("\n"),
  );
  const handle = await openDb(join(root, ".vera/vera.db"), {
    workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    appVersion: "0",
  });
  cleanups.push(async () => handle.close());
  const replay = new ReplayGateway({ dir: join(root, "scripts"), now: () => 0 });
  const app = { privacy: { mask: { agent, exports } } };
  let config = workbenchSchema.parse({ format: 1, id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Mask" });
  const resolve = createMaskingResolver(() => app);
  const requests: LlmRequest[] = [];
  const host: SessionHost = {
    root,
    db: handle.db,
    clock: { now: () => new Date(), sleep: async () => {} },
    model: () => "replay/mask",
    prompt: () => "Test",
    scrub: (s) => s.replaceAll(value, "[REDACTED]"),
    gateway: {
      selectedModel: (p) => replay.selectedModel(p),
      capabilities: (m, o) => replay.capabilities(m, o),
      models: (p, s) => replay.models(p, s),
      stream: async function* (request) {
        requests.push({ ...request, messages: structuredClone(request.messages) });
        yield* replay.stream(request);
      },
    },
  };
  Object.assign(host, {
    masking: (area: MaskingArea) => resolve(config, area),
    knownSecrets: () => [value],
  });
  const service = new SessionService(host);
  cleanups.push(() => service.close());
  await service.waitReady();
  return {
    service,
    root,
    requests,
    app,
    host,
    override: (value: "default" | "on" | "off") => {
      config = workbenchSchema.parse({ ...config, privacy: { mask: { agent: value } } });
    },
  };
}

it.each([true, false])("sends the real read result to the fake provider using agent=%s", async (agent) => {
  const f = await setup(agent, !agent);
  const id = f.service.create().id;
  f.service.send(id, "Read input");
  expect(await f.service.waitIdle(id)).toEqual({ stopReason: "end" });
  const result = f.requests.at(-1)?.messages.find((m) => m.role === "toolResult");
  expect(JSON.stringify(result)).toContain(agent ? "[REDACTED]" : secret);
  if (agent) expect(JSON.stringify(result)).not.toContain(secret);
  const text = f.service
    .get(id)
    .snapshot.items.filter((i) => i.kind === "assistant")
    .at(-1);
  expect(JSON.stringify(text)).toContain(agent ? "[REDACTED]" : secret);
});

it.each([true, false])("stores artifact bytes using exports=%s independently of agent", async (exports) => {
  const f = await setup(!exports, exports, true);
  const id = f.service.create().id;
  f.service.send(id, "Save artifact");
  expect(await f.service.waitIdle(id)).toEqual({ stopReason: "end" });
  const artifact = f.service.listArtifacts(id)[0];
  expect(artifact).toBeDefined();
  expect(await readFile(join(f.root, ".vera/artifacts", id, "report.txt"), "utf8")).toBe(
    exports ? "[REDACTED]" : secret,
  );
  expect(artifact?.description).toBe(exports ? "[REDACTED]" : secret);
});

it("searches retained history with live inheritance and overrides, isolated per workbench", async () => {
  const a = await setup(false, true),
    b = await setup(true, false);
  const id = a.service.create().id;
  a.service.send(id, "Read input");
  await a.service.waitIdle(id);
  expect(a.service.search(secret).map((s) => s.id)).toEqual([id]);
  a.app.privacy.mask.agent = true;
  expect(a.service.search(secret)).toEqual([]);
  a.override("off");
  expect(a.service.search(secret).map((s) => s.id)).toEqual([id]);
  expect(b.service.search(secret)).toEqual([]);
  a.override("on");
  a.app.privacy.mask.agent = false;
  expect(a.service.search(secret)).toEqual([]);
});

it.each([true, false])(
  "resolves agent policy at async tool publication after initial=%s",
  async (initial) => {
    const f = await setup(initial, !initial);
    let release = () => {},
      entered = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    f.host.registry = new ToolRegistry([
      {
        ...readTool,
        execute: async (ctx, args, signal) => {
          const result = await readTool.execute(ctx, args, signal);
          entered();
          await held;
          return result;
        },
        publish: (_ctx, _args, result) => {
          expect(result).toContain(secret);
          return result;
        },
      },
    ]);
    const id = f.service.create().id;
    f.service.send(id, "Read input");
    await started;
    f.app.privacy.mask.agent = !initial;
    release();
    await f.service.waitIdle(id);
    const result = f.requests.at(-1)?.messages.find((m) => m.role === "toolResult");
    expect(JSON.stringify(result)).toContain(initial ? secret : "[REDACTED]");
  },
);

it("masks a raw artifact export when read by the agent and reprojects retained raw history", async () => {
  const f = await setup(false, false, true);
  const id = f.service.create().id;
  f.service.send(id, "Save artifact");
  await f.service.waitIdle(id);
  const artifact = f.service.listArtifacts(id)[0];
  const raw = await f.service.openArtifact(artifact?.artifactId ?? "");
  expect(raw.content).toBe(secret);
  await writeFile(join(f.root, "input.txt"), raw.content);
  await writeFile(
    join(f.root, "scripts/mask.jsonl"),
    [{ toolCalls: [{ name: "read", args: { path: "input.txt" } }] }, { text: "Read" }]
      .map((step) => JSON.stringify(step))
      .join("\n"),
  );
  f.app.privacy.mask.agent = true;
  f.service.send(id, "Read exported artifact");
  await f.service.waitIdle(id);
  const request = f.requests.at(-1);
  expect(JSON.stringify(request?.messages)).not.toContain(secret);
  expect(JSON.stringify(request?.messages)).toContain("[REDACTED]");
  expect((await f.service.openArtifact(artifact?.artifactId ?? "")).content).toBe(secret);
});

it("budgets actual masked historical and compaction requests after a short-secret off-to-on change", async () => {
  const f = await setup(false, false, false, "q");
  f.host.advanced = conservativeCounting;
  f.host.registry = new ToolRegistry([readTool]);
  await writeFile(join(f.root, "input.txt"), "safe");
  const id = f.service.create().id;
  for (let turn = 0; turn < 2; turn++) {
    f.service.send(id, `${"q".repeat(500)} ${turn}`);
    expect(await f.service.waitIdle(id)).toEqual({ stopReason: "end" });
  }
  const before = f.requests.length;
  f.host.gateway.capabilities = () => ({
    contextWindow: 10000,
    maxOutputTokens: 1000,
    safetyMargin: 1024,
    input: ["text" as const],
    inputBudget: 7976,
    supportsTools: true,
  });
  f.app.privacy.mask.agent = true;
  f.service.send(id, "Read again");
  await f.service.waitIdle(id);
  const sent = f.requests.slice(before);
  expect(sent.length).toBeGreaterThan(0);
  for (const request of sent)
    expect(new ContextPolicy().prepare(request, f.host.gateway.capabilities(request.model), false).fits).toBe(
      true,
    );
  expect(sent.some((request) => request.tools.length === 0)).toBe(true);
});

it("rechecks masking expansion after async durable publication before provider dispatch", async () => {
  const f = await setup(false, false, false, "q");
  f.host.registry = new ToolRegistry([readTool]);
  f.host.gateway.capabilities = () => ({
    contextWindow: 6000,
    maxOutputTokens: 1000,
    safetyMargin: 1024,
    input: ["text" as const],
    inputBudget: 3976,
    supportsTools: true,
  });
  const id = f.service.create().id;
  f.service.subscribe(id, 0, (_seq, event) => {
    if (event.type === "usage.updated" && event.contextTokens) f.app.privacy.mask.agent = true;
  });
  f.service.send(id, "q".repeat(1000));
  expect(await f.service.waitIdle(id)).toEqual({ stopReason: "limit" });
  expect(f.requests).toHaveLength(0);
});

const toolTurns = (count: number): Message[] => [
  { role: "user", content: `Use ${secret}`, timestamp: 1 },
  ...Array.from({ length: count }, (_, index): Message[] => [
    {
      role: "assistant",
      content: [
        {
          type: "toolCall",
          id: `call-${index}`,
          name: "read",
          arguments: { path: `${secret}-${index}.txt` },
        },
      ],
      api: "replay",
      provider: "replay",
      model: "mask",
      usage: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 2,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "toolUse",
      timestamp: 1,
    },
    {
      role: "toolResult",
      toolCallId: `call-${index}`,
      toolName: "read",
      content: [{ type: "text", text: JSON.stringify({ text: `password=${secret}` }) }],
      isError: false,
      timestamp: 1,
    },
  ]).flat(),
];
const roomy = {
  contextWindow: 1_000_000,
  maxOutputTokens: 1000,
  safetyMargin: 1024,
  input: ["text" as const],
  inputBudget: 900_000,
  supportsTools: true,
};

it.each([1, 50])("reads the masking choice once while preparing %i retained tool calls", (calls) => {
  let reads = 0,
    enabled = false;
  const policy = new MaskingContextPolicy(new ContextPolicy(), () => {
    reads++;
    return enabled ? (text) => text.replaceAll(secret, "[REDACTED]") : (text) => text;
  });
  const input = { system: "", tools: [], messages: toolTurns(calls) };
  expect(JSON.stringify(policy.prepare(input, roomy).messages)).toContain(secret);
  expect(reads).toBe(1);
  // The choice is read again at the next preparation, so a saved change applies there.
  enabled = true;
  const masked = JSON.stringify(policy.prepare(input, roomy).messages);
  expect(reads).toBe(2);
  expect(masked).not.toContain(secret);
  expect(masked).toContain("[REDACTED]");
});

it("reads the agent masking choice for a turn independently of the retained tool history", async () => {
  const f = await setup(true, false);
  const resolve = f.host.masking;
  let reads = 0;
  f.host.masking = (area) => {
    if (area === "agent") reads++;
    return resolve?.(area) ?? true;
  };
  const id = f.service.create().id;
  const turn = async () => {
    const before = reads;
    f.service.send(id, "Read input");
    expect(await f.service.waitIdle(id)).toEqual({ stopReason: "end" });
    await f.service.waitCompaction(id);
    return reads - before;
  };
  await turn();
  const short = await turn();
  expect(short).toBeGreaterThan(0);
  for (let i = 0; i < 4; i++) await turn();
  expect(await turn()).toBe(short);
  expect(JSON.stringify(f.requests.at(-1)?.messages)).not.toContain(secret);
});

it("masks the model's reasoning as it streams and keeps it apart from the reply text", async () => {
  async function* source(): AsyncIterable<LlmEvent> {
    yield { type: "reasoning", delta: "The key is sk-sec" };
    yield { type: "reasoning", delta: "ret-1234 so" };
    yield { type: "text", delta: "Done." };
    yield {
      type: "error",
      error: { code: "PROVIDER", messageKey: "errors.PROVIDER" },
      aborted: true,
    };
  }
  const events: LlmEvent[] = [];
  for await (const event of maskModelStream(
    source(),
    () => true,
    () => ["sk-secret-1234"],
    (text) => text.replaceAll("sk-secret-1234", "[secret]"),
  ))
    events.push(event);
  const reasoning = events.flatMap((event) => (event.type === "reasoning" ? [event.delta] : [])).join("");
  const text = events.flatMap((event) => (event.type === "text" ? [event.delta] : [])).join("");
  expect(reasoning).toBe("The key is [secret] so");
  expect(text).toBe("Done.");
  expect(events.at(-1)?.type).toBe("error");
});

// C17: the scrubber holds a possible secret prefix; a source that throws used to lose it.
it("releases the text held as a possible secret prefix when the source throws", async () => {
  async function* source(): AsyncIterable<LlmEvent> {
    yield { type: "text", delta: "Use sk-se" };
    throw new Error("connection reset");
  }
  const events: LlmEvent[] = [];
  for await (const event of maskModelStream(
    source(),
    () => true,
    () => ["sk-secret-1234"],
    (text) => text.replaceAll("sk-secret-1234", "[secret]"),
  ))
    events.push(event);
  const text = events.flatMap((event) => (event.type === "text" ? [event.delta] : [])).join("");
  expect(text).toBe("Use sk-se");
  expect(events.at(-1)?.type).toBe("error");
});
