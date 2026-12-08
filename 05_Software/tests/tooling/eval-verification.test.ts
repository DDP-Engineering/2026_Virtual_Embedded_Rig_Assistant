import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const load = (path: string) => import(pathToFileURL(join(root, "evaluators", path)).href);
const { fixtureMatches, checkPassed, repairRequired } = await load("verification/check-fixture.mjs");
const { preparePrompt, rules } = await load("verification/prompt.mjs");
const { checkSequence, fixtureCommand } = await load("verification/scoring.mjs");
const { measureCompletion, requestTable } = await load("verification/request-metrics.mjs");
const { catalogPath, catalogText, prepareToolSet, toolExposure } = await load("verification/tool-sets.mjs");
const { startModelProxy } = await load("shared/model-proxy.mjs");

describe("verification evaluator", () => {
  const prompt = () => ({
    max_tokens: 16384,
    messages: [
      { role: "system", content: `Search the documents.\n${rules.current}\nAnswer in Romanian.` },
      { role: "user", content: rules.current },
    ],
    tools: [{ type: "function", function: { name: "read" } }],
  });

  it("only replaces the editing rule in the system message for the reference", () => {
    const original = prompt();
    const current = structuredClone(original);
    const old = structuredClone(original);
    preparePrompt(current, "current");
    preparePrompt(old, "old");
    expect(current).toEqual(original);
    expect(old).toEqual({
      ...original,
      messages: [
        { role: "system", content: `Search the documents.\n${rules.old}\nAnswer in Romanian.` },
        original.messages[1],
      ],
    });
  });

  it("rejects prompt drift and an unverified output limit", () => {
    const missing = prompt();
    missing.messages[0] = { role: "system", content: rules.old };
    expect(() => preparePrompt(missing, "current")).toThrow("exactly one current editing rule");
    const duplicate = prompt();
    duplicate.messages[0]!.content += rules.current;
    expect(() => preparePrompt(duplicate, "old")).toThrow("exactly one current editing rule");
    expect(() => preparePrompt({ ...prompt(), max_tokens: 4096 }, "old")).toThrow("16384-token");
  });

  it("keeps a rejected completion off the model server and records the error", async () => {
    let forwarded = 0;
    const upstream = createServer((_request, response) => {
      forwarded++;
      response.end("{}");
    });
    await new Promise<void>((ready) => upstream.listen(0, "127.0.0.1", ready));
    const address = upstream.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const proxy = await startModelProxy({
      target: `http://127.0.0.1:${port}/v1`,
      record: true,
      prepareCompletion: (body: object) => preparePrompt(body, "old"),
    });
    try {
      const request = (body: object) =>
        fetch(`${proxy.url}/chat/completions`, { method: "POST", body: JSON.stringify(body) });
      const rejected = await request({ ...prompt(), max_tokens: 4096 });
      expect(rejected.status).toBe(422);
      expect(await rejected.text()).toContain("16384-token");
      expect(forwarded).toBe(0);
      expect(proxy.take()).toMatchObject([{ completion: true, status: 422 }]);
      const accepted = await request(prompt());
      expect(accepted.status).toBe(200);
      await accepted.text();
      expect(forwarded).toBe(1);
      expect(JSON.parse(proxy.take()[0].body).messages[0].content).toContain(rules.old);
    } finally {
      await proxy.close();
      await new Promise<void>((done) => upstream.close(() => done()));
    }
  });

  it("only credits a successful checker after the last edit", () => {
    const item = { id: "fixture", expect: { files: [{ path: "data.json" }] } };
    const tools = [{ name: "edit", callId: "edit-1", args: { path: "data.json" }, ok: true }];
    const edit = { type: "tool.done", callId: "edit-1", ok: true };
    const start = {
      type: "tool.started",
      callId: "check",
      name: "run_command",
      args: { command: fixtureCommand(item.id) },
    };
    const done = {
      type: "tool.done",
      callId: "check",
      ok: true,
      summary: JSON.stringify({ exitCode: 0, stdout: "VERA fixture check passed." }),
    };
    const events = (...items: object[]) => items.map((event) => ({ event }));
    expect(checkSequence(item, events(edit, start, done), tools)).toEqual({
      scopeCorrect: true,
      checked: true,
    });
    expect(checkSequence(item, events(start, edit, done), tools).checked).toBe(false);
    expect(
      checkSequence(item, events(edit, start, { ...done, summary: '{"exitCode":1}' }), tools).checked,
    ).toBe(false);
    expect(
      checkSequence(item, events(edit, start, done), [
        ...tools,
        { name: "write", callId: "other", args: { path: "other.txt" }, ok: true },
      ]).scopeCorrect,
    ).toBe(false);
  });

  it("requires a real failed check, a corrective edit and a successful rerun for recovery", () => {
    const item = {
      id: "fixture",
      expect: { files: [{ path: "data.json" }, { path: "mirror.json" }], recovery: { path: "mirror.json" } },
    };
    const tools = [
      { name: "edit", callId: "edit-1", args: { path: "data.json" }, ok: true },
      { name: "edit", callId: "edit-2", args: { path: "mirror.json" }, ok: true },
    ];
    const edited = (callId: string) => ({ type: "tool.done", callId, ok: true });
    const checker = (callId: string, exitCode: number, output: string) => [
      { type: "tool.started", callId, name: "run_command", args: { command: fixtureCommand(item.id) } },
      { type: "tool.done", callId, ok: true, summary: JSON.stringify({ exitCode, output }) },
    ];
    const events = (...items: object[]) => items.map((event) => ({ event }));
    const first = edited("edit-1");
    const failure = checker("failed", 1, `${repairRequired} Update mirror.json.`);
    const fix = edited("edit-2");
    const pass = checker("passed", 0, checkPassed);
    expect(checkSequence(item, events(first, ...failure, fix, ...pass), tools)).toEqual({
      scopeCorrect: true,
      checked: true,
      failureObserved: true,
      recovered: true,
    });
    expect(checkSequence(item, events(first, fix, ...pass), tools).recovered).toBe(false);
    expect(checkSequence(item, events(first, ...failure, ...pass, fix), tools).recovered).toBe(false);
    const wrongFailure = checker("failed", 1, "The command was refused");
    expect(checkSequence(item, events(first, ...wrongFailure, fix, ...pass), tools).recovered).toBe(false);
  });

  it("counts request parts once and distinguishes missing provider token counts from zero", () => {
    const pinned = "Use café.\n<skills>\nThis is part of the workbench.\n</skills>";
    const description = "read: Read a file";
    const system = `Rules\n<workbench>\n${pinned}\n</workbench>\n<skills>\n${description}\n</skills>`;
    const toolResult = { role: "tool", content: "output", tool_call_id: "one" };
    const payload = {
      model: "model",
      messages: [{ role: "system", content: system }, { role: "user", content: "hello" }, toolResult],
      tools: [{ type: "function", function: { name: "read" } }],
    };
    const body = JSON.stringify(payload);
    const measured = measureCompletion({ body });
    expect(measured.bytes.workbench).toBe(Buffer.byteLength(JSON.stringify(pinned)) - 2);
    expect(measured.bytes.catalogs).toBe(Buffer.byteLength(description));
    expect(measured.bytes.toolResults).toBe(Buffer.byteLength(JSON.stringify(toolResult)));
    expect(Object.values<number>(measured.bytes).reduce((sum, value) => sum + value)).toBe(
      Buffer.byteLength(body),
    );
    expect(measured.inputTokens).toBeNull();
    expect(JSON.stringify(measured)).not.toContain(pinned);
    const followup = measureCompletion({ body, inputTokens: 127, outputTokens: 0 });
    const table = requestTable({
      cases: [{ repeats: [{ notes: { wire: { measurements: [measured, followup] } } }] }],
    });
    expect(table.rows[0].slice(-3)).toEqual(["–", "–", "0"]);
    expect(table.rows[1].slice(-3)).toEqual(["127", "0", "1"]);
  });

  it("reads provider token counts from the final SSE usage record", async () => {
    const upstream = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(
        'data: {"model":"fixture","usage":null,"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"name":"decode_"}}]}}]}\n\n',
      );
      response.write(
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"name":"register"}}]}}]}\n\n',
      );
      response.end('data: {"usage":{"prompt_tokens":127,"completion_tokens":9}}\n\ndata: [DONE]\n\n');
    });
    await new Promise<void>((ready) => upstream.listen(0, "127.0.0.1", ready));
    const address = upstream.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const proxy = await startModelProxy({
      target: `http://127.0.0.1:${port}/v1`,
      record: true,
      observeUsage: true,
      observeToolCalls: true,
    });
    try {
      const response = await fetch(`${proxy.url}/chat/completions`, { method: "POST", body: "{}" });
      await response.text();
      expect(proxy.take()).toMatchObject([
        {
          model: "fixture",
          inputTokens: 127,
          outputTokens: 9,
          calledTools: { "0:0": "decode_register" },
        },
      ]);
    } finally {
      await proxy.close();
      await new Promise<void>((done) => upstream.close(() => done()));
    }
  });

  it("only exposes extra tools after a matching successful catalog read", () => {
    const tools = ["read", "edit", "decode_register"].map((name) => ({
      type: "function",
      function: { name, description: name, parameters: {} },
    }));
    const first = { ...prompt(), tools };
    const reference = structuredClone(first);
    prepareToolSet(reference, "full");
    expect(reference).toEqual(first);
    const request = structuredClone(first);
    prepareToolSet(request, "compact");
    expect(request.messages).toEqual(first.messages);
    expect(request.tools.map((tool) => tool.function.name)).toEqual(["read", "edit"]);
    expect(request.tools[0]?.function.description).toContain(catalogPath);
    expect(
      toolExposure({ body: JSON.stringify(request), calledTools: { "0:0": "decode_register" } }),
    ).toMatchObject({ offered: 2, discovery: false, unadvertised: ["decode_register"] });

    const call = {
      role: "assistant",
      tool_calls: [
        {
          id: "catalog",
          function: { name: "read", arguments: JSON.stringify({ path: catalogPath }) },
        },
      ],
    };
    const result = {
      role: "tool",
      tool_call_id: "catalog",
      content: JSON.stringify({ ref: `${catalogPath}#L1-L3`, text: catalogText }),
    };
    const mismatched = {
      ...first,
      messages: [...first.messages, call, { ...result, tool_call_id: "other" }],
    };
    prepareToolSet(mismatched, "compact");
    expect(mismatched.tools).toHaveLength(2);
    const returnedError = {
      ...first,
      messages: [...first.messages, call, { ...result, content: "File missing" }],
    };
    prepareToolSet(returnedError, "compact");
    expect(returnedError.tools).toHaveLength(2);
    const expanded = { ...first, messages: [...first.messages, call, result] };
    prepareToolSet(expanded, "compact");
    expect(expanded.tools).toEqual(tools);
    expect(JSON.parse(result.content).availableTools).toEqual(["read", "edit", "decode_register"]);
    expect(
      toolExposure({ body: JSON.stringify(expanded), calledTools: { "0:0": "decode_register" } }),
    ).toMatchObject({ offered: 3, discovery: true, unadvertised: [] });
  });

  it("checks data without executing it and checks untouched values", async () => {
    const workbench = await mkdtemp(join(tmpdir(), "vera-verification-"));
    try {
      const actual = join(workbench, "data.json");
      const expected = [{ path: "data.json", content: '{"value":3,"enabled":true}' }];
      await writeFile(actual, '{\n  "enabled": true, "value": 3\n}\n');
      expect(fixtureMatches(workbench, expected)).toBe(true);
      await writeFile(actual, '{"value":3,"enabled":false}');
      expect(fixtureMatches(workbench, expected)).toBe(false);
      await writeFile(actual, '{"value":3,}');
      expect(fixtureMatches(workbench, expected)).toBe(false);
    } finally {
      await rm(workbench, { recursive: true, force: true });
    }
  });
});
