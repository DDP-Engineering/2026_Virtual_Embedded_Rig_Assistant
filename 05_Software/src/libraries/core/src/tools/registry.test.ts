import { builtinToolNames, delegatedSessionToolNames } from "@vera/shared";
import { expect, it } from "vitest";
import { z } from "zod";
import * as api from "../index.js";
import { browserToolNames } from "./browser.js";

it("converts every tool schema and validates samples while filtering disabled names", () => {
  expect(api.ToolRegistry).toBeTypeOf("function");
  const registry = new api.ToolRegistry();
  const available = registry.available();
  const expected = [...builtinToolNames, ...delegatedSessionToolNames, ...browserToolNames].sort();
  expect(available.map((tool) => tool.name).sort()).toEqual(expected);
  const samples = {
    ask_user: { question: "Which input?", choices: ["A", "B"] },
    terminal_read: {},
    read: { path: "docs/a.txt" },
    view_image: { path: "docs/board.png" },
    list: {},
    glob: { pattern: "**/*.md" },
    grep: { pattern: "hello" },
    parse_log: { path: "logs/boot-0412.log", profile: "iso" },
    decode_register: { definitionPath: "registers.json", register: "CR1", value: "0x81" },
    write: { path: "notes.txt", content: "hello" },
    edit: { path: "notes.txt", oldString: "hello", newString: "world" },
    artifact_save: { name: "summary.md", content: "hello" },
    artifact_list: {},
    todo: { items: [{ text: "Verify", status: "pending" }] },
    search_docs: { query: "I2C1_CR1" },
    read_doc: { path: "docs/a.pdf", page: 1 },
    load_skill: { name: "reader" },
    web_search: { query: "general topic" },
    web_read: { url: "https://example.com/" },
    web_download: { url: "https://example.com/chip.pdf" },
    parts_search: { query: "N-channel MOSFET" },
    run_program: { program: "esptool", args: ["version"] },
    run_command: { command: 'node -e "console.log(1)"' },
    program_output: { handle: "01JB8Z6Q4M7N2K5R9T3V8X1Y0C", until: "READY", waitMs: 1000 },
    plugin_validate: { path: "plugins/fixture" },
    plugin_install: { path: "plugins/fixture" },
    program_stop: { handle: "01JB8Z6Q4M7N2K5R9T3V8X1Y0C" },
    apply_candidate: { run: "electronics-results/r1" },
    electrical_model: { view: "objects", type: "motor" },
    electrical_model_change: {
      operations: [
        {
          op: "update-object",
          id: "mot-p1",
          properties: { ratedPower: { value: null, unit: "kW", basis: "input" } },
        },
        { op: "import", path: "export.json", mapping: { "mot-x": "new" } },
      ],
    },
    industrial_catalog: {
      view: "select",
      catalog: "cat-schneider-tesys",
      requirements: [{ id: "ie", parameter: "ratedCurrent", op: ">=", value: { value: 9, unit: "A" } }],
    },
    industrial_catalog_import: { path: "tables/contactors.csv", manufacturer: "Schneider Electric" },
    electrical_network: {
      cableTable: "tbl-test-cu-pvc",
      voltageTolerance: 10,
      scenarios: [{ id: "normal", title: "Normal operation", simultaneity: { "brd-main": 0.9 } }],
      voltageDropLimit: { value: 4, unit: "%" },
    },
    protection_coordination: {
      network: "20261115-100000-aaaa",
      catalog: "cat-lv-protection",
      breakingCapacity: "Icu",
      circuits: [{ circuit: "cir-l1", candidates: ["itm-a9f74216"] }],
    },
    motor_drives: {
      protection: "20261115-110000-bbbb",
      catalog: "cat-motor-drives",
      motors: [{ motor: "mot-p2", startingCurrentMax: 70, switchover: 0.8, contactor: "itm-lc1d18p7" }],
    },
    power_quality: {
      board: "brd-main",
      network: "20261115-100000-aaaa",
      measurements: "meas-fictional-mdb-day",
      catalog: "cat-pfc",
      targetPowerFactor: 0.95,
      steps: [{ capacitor: "itm-blrch125a150b48" }],
    },
    lighting_design: {
      project: "lgt-office-a",
      level: "verification",
      report: "rep-office-a",
      catalog: "cat-lighting",
    },
    wireshark_capture: { operation: "capabilities" },
    wireshark_dumpcap: { operation: "discover" },
    wireshark_dumpcap_start: {
      interfaceId: "1",
      filter: "tcp port 502",
      durationSeconds: 10,
      totalBytes: 1_048_576,
    },
    wireshark_derive: { operation: "clean", source: { path: "captures/input.pcapng" }, remove: ["secrets"] },
    wireshark_import: { path: "captures/input.pcapng" },
    help: { page: "permissions" },
    session_launch: { instruction: "Inspect a file.", modelRef: "replay/child", reasoning: "high" },
    session_status: { sessionId: "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C" },
    session_wait: { sessionId: "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", waitMs: 30000 },
    session_stop: { sessionId: "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C" },
    session_send: { sessionId: "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", instruction: "Check the result." },
    session_configure: {
      sessionId: "ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
      modelRef: "replay/child",
      reasoning: null,
    },
    browser_open: { url: "https://example.com/" },
    browser_snapshot: {},
    browser_follow: { ref: "277cb64b-ca1a-42dc-9a35-c4520992b846:1" },
    browser_scroll: { direction: "up" },
    browser_tabs: {},
    browser_switch: { tabId: "277cb64b-ca1a-42dc-9a35-c4520992b846" },
    browser_close: {},
  };
  for (const tool of available) {
    const sample = samples[tool.name as keyof typeof samples];
    expect(tool.params.safeParse(sample).success, tool.name).toBe(true);
    expect(JSON.parse(JSON.stringify(z.toJSONSchema(tool.params)))).toMatchObject({
      type: "object",
      additionalProperties: false,
    });
  }
  const specs = registry.specs(["read"]);
  expect(specs.map((tool) => tool.name).sort()).toEqual(expected.filter((name) => name !== "read"));
  expect(registry.available(["read"]).map((tool) => tool.name)).not.toContain("read");
});
it("validates calls, returns actionable errors and preserves the runtime error outcome", async () => {
  expect(api.ToolRegistry).toBeTypeOf("function");
  const registry = new api.ToolRegistry();
  const ctx = api.createToolContext("unused");
  const signal = new AbortController().signal;
  expect(await registry.execute(ctx, "read", { path: "x" }, signal, ["read"])).toMatchObject({
    isError: true,
  });
  expect(await registry.execute(ctx, "missing", {}, signal)).toMatchObject({ isError: true });
  // The schema accepts up to the Read window lines setting's largest value (REQ-FUNC-150dcb0b).
  expect(await registry.execute(ctx, "read", { path: "x", limit: 10001 }, signal)).toMatchObject({
    isError: true,
    text: expect.stringMatching(/Invalid arguments/),
  });
  const broken = new api.ToolRegistry([
    {
      name: "broken",
      class: "read",
      description: "test",
      params: z.strictObject({}),
      execute: async () => {
        throw Error("Choose another file.");
      },
    },
  ]);
  expect(await broken.execute(ctx, "broken", {}, signal)).toMatchObject({
    isError: true,
    text: expect.stringMatching(/Choose another file/),
  });
  await expect(broken.bind(ctx)[0]?.execute({}, signal)).rejects.toThrow(/Choose another file/);
  // E6: the runtime reads this before calling a tool; it named no field for most tools.
  const read = registry.bind(ctx).find((tool) => tool.name === "read");
  const issues = read?.params.safeParse({ path: 7 }).error?.issues ?? [];
  expect(read?.invalidArguments?.(issues)).toMatch(/^Invalid arguments for read: path: /);
});
it("caps nested text and arrays to valid JSON within32000 characters with truncation", () => {
  expect(api.capToolResult).toBeTypeOf("function");
  for (const value of [
    { text: '"\\\n'.repeat(100000), ref: "docs/x#L1-L1" },
    { rows: Array.from({ length: 2000 }, (_, i) => ({ text: "data".repeat(50), i })) },
    { nested: { huge: "a".repeat(100000) } },
  ]) {
    const result = api.capToolResult(value);
    expect(result.text.length).toBeLessThanOrEqual(32000);
    expect(JSON.parse(result.text).truncated).toBe(true);
    expect(result.truncated).toBe(true);
  }
  expect(api.capToolResult({ x: 1 })).toMatchObject({ text: '{"x":1}', truncated: false });
});
it("shortens the one element an array cannot drop and counts the dropped elements", () => {
  // H4: one very long grep match returned {"matches":[]}.
  const match = {
    path: "logs/boot.log",
    line: 7,
    text: `hit${"x".repeat(40_000)}`,
    ref: "logs/boot.log#L7-L7",
  };
  const one = api.capToolResult({ matches: [match] }, [], 8_000, "grep");
  expect(one.text.length).toBeLessThanOrEqual(8_000);
  const kept = JSON.parse(one.text);
  expect(kept.matches).toHaveLength(1);
  expect(kept.matches[0]).toMatchObject({ path: match.path, line: 7, ref: match.ref });
  expect(kept.matches[0].text).toMatch(/^hitx{1000,}\n\[truncated\]$/);
  const several = { matches: [match, ...Array.from({ length: 5 }, () => ({ ...match, text: "hit" }))] };
  const first = JSON.parse(api.capToolResult(several, [], 8_000, "grep").text);
  expect(first.matches).toHaveLength(1);
  expect(first.matches[0].text).toMatch(/\[truncated\]$/);
  expect(first.matchesOmitted).toBe(5);
  // An array that only needed fewer elements says how many it lost.
  const rows = JSON.parse(
    api.capToolResult(
      { rows: Array.from({ length: 100 }, (_, i) => ({ text: "d".repeat(100), i })) },
      [],
      4_000,
    ).text,
  );
  expect(rows.rows.length + rows.rowsOmitted).toBe(100);
});
it("removes only the excess when a result is slightly over the limit", () => {
  for (const toolName of [undefined, "run_command", "terminal_read"]) {
    const key = toolName === "run_command" ? "output" : "text";
    const result = api.capToolResult({ [key]: "x".repeat(33_000) }, [], 32_000, toolName);
    expect(result.text.length).toBeLessThanOrEqual(32_000);
    expect(result.text.length).toBeGreaterThan(31_000);
  }
  const lines = Array.from({ length: 900 }, (_, i) => `${i + 1}: ${"a".repeat(44)}`).join("\n");
  const read = JSON.parse(
    api.capToolResult({ text: lines, totalLines: 900, ref: "notes.txt#L1-L900" }, [], 32_000, "read").text,
  );
  expect(read.nextOffset).toBeGreaterThan(600);
  // Two large fields share the cut instead of one of them being emptied.
  const shared = JSON.parse(api.capToolResult({ a: "a".repeat(40_000), b: "b".repeat(39_000) }).text);
  expect(shared.a.length).toBeGreaterThan(8_000);
  expect(shared.b.length).toBeGreaterThan(8_000);
});
it.each(["run_command", "run_program", "program_output", "program_stop"])(
  "preserves the final diagnostic and run metadata when %s output needs shortening",
  (name) => {
    const result = api.capToolResult(
      {
        output: `"${"\\\n".repeat(6_000)}Last line: build failed.`,
        exitCode: 1,
        log: ".vera/runs/example.log",
        running: false,
      },
      [],
      8_000,
      name,
    );
    expect(result.text.length).toBeLessThanOrEqual(8_000);
    expect(JSON.parse(result.text)).toMatchObject({
      output: expect.stringMatching(/^\[truncated\][\s\S]*Last line: build failed\.$/),
      exitCode: 1,
      log: ".vera/runs/example.log",
      running: false,
      truncated: true,
    });
  },
);

it.each(["session_status", "session_wait"])(
  "keeps both reply ends in %s without cutting through known credentials",
  (name) => {
    const marker = "\n[truncated]\n";
    const opening = "H".repeat(55);
    const conclusion = "T".repeat(55);
    const secret = "credential-very-long";
    const value = {
      status: "completed",
      reply: `${opening}${secret}${'"'.repeat(300)}${secret}${conclusion}`,
    };
    const limit = JSON.stringify({ ...value, reply: marker, truncated: true }).length + 120;
    const result = api.capToolResult(value, [secret], limit, name);
    expect(result.text.length).toBeLessThanOrEqual(limit);
    expect(JSON.parse(result.text)).toEqual({
      status: "completed",
      reply: `${opening}${marker}${conclusion}`,
      truncated: true,
    });
  },
);

it("contains serialization failures and honors explicit tool error results", async () => {
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  const ctx = api.createToolContext("unused");
  for (const result of [cycle, { value: 1n }, { isError: true, error: "Read a file first." }]) {
    const registry = new api.ToolRegistry([
      {
        name: "test",
        class: "read",
        description: "test",
        params: z.strictObject({}),
        execute: async () => result,
      },
    ]);
    expect(await registry.execute(ctx, "test", {}, new AbortController().signal)).toMatchObject({
      isError: true,
    });
  }
});

it("exposes parse_log as a read tool and excludes it when disabled", () => {
  const registry = new api.ToolRegistry();
  expect(registry.available().find((tool) => tool.name === "parse_log")?.class).toBe("read");
  expect(registry.specs(["parse_log"]).map((tool) => tool.name)).not.toContain("parse_log");
});

it("keeps delegated session tools unavailable without a host authority", async () => {
  const registry = new api.ToolRegistry();
  const ctx = api.createToolContext("unused");
  const signal = new AbortController().signal;
  for (const name of delegatedSessionToolNames) {
    expect(registry.bind(ctx).map((tool) => tool.name)).not.toContain(name);
    expect(await registry.execute(ctx, name, {}, signal)).toMatchObject({ isError: true });
  }
});

// REQ-FUNC-19554499
it("describes tools without a limit number that an Advanced setting changes", () => {
  const descriptions = new Map(
    new api.ToolRegistry().available().map((tool) => [tool.name, tool.description]),
  );
  for (const name of ["read", "grep", "glob", "parse_log", "run_command"]) {
    const text = descriptions.get(name) ?? "";
    expect(text, name).not.toBe("");
    expect(text, name).not.toMatch(/\b(500|600|2000)\b|10 second|256\s?KiB/);
  }
});
