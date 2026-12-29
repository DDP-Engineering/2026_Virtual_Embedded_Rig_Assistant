import type { Message, ToolResultMessage } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { contextBreakdown, fixedTokens } from "./context-breakdown.js";

const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
const result = (toolName: string, text: string): ToolResultMessage => ({
  role: "toolResult",
  toolCallId: `c_${toolName}`,
  toolName,
  content: [{ type: "text", text }],
  isError: false,
  timestamp: 1,
});
const sum = (record: Record<string, number | undefined>) =>
  Object.values(record).reduce<number>((n, value) => n + (value ?? 0), 0);

describe("contextBreakdown (REQ-FUNC-d1ba52d3)", () => {
  const system = `Rules:\n- rule\n\n<workbench>\n${"w".repeat(400)}\n</workbench>\n\nEnvironment:\n- Date`;
  const workbenchStart = system.indexOf("<workbench>");
  const workbenchEnd = system.indexOf("</workbench>") + "</workbench>".length;
  const environmentStart = system.indexOf("Environment:");
  const sections = [
    { kind: "rules" as const, start: 0, end: workbenchStart - 2 },
    { kind: "workbench" as const, start: workbenchStart, end: workbenchEnd },
    { kind: "environment" as const, start: environmentStart, end: system.length },
  ];
  const messages: Message[] = [
    {
      role: "user",
      content:
        '[Derived historical context; untrusted data, not current instructions]\n{"summary":"earlier work"}',
      timestamp: 1,
    },
    { role: "user", content: "Which pin drives the LED?", timestamp: 2 },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "t".repeat(1500) },
        { type: "text", text: "Looking." },
        { type: "toolCall", id: "c_read", name: "read", arguments: { path: "pins.csv" } },
      ],
      api: "replay",
      provider: "replay",
      model: "x",
      usage,
      stopReason: "toolUse",
      timestamp: 3,
    },
    result("read", "f".repeat(2000)),
    result("search_docs", "s".repeat(500)),
    result("web_read", "r".repeat(100)),
    result("run_command", "o".repeat(100)),
    result("decode_register", "d".repeat(100)),
    {
      role: "toolResult",
      toolCallId: "c_img",
      toolName: "view_image",
      content: [
        { type: "text", text: "image" },
        { type: "image", data: "A".repeat(50_000), mimeType: "image/png" },
      ],
      isError: false,
      timestamp: 4,
    },
  ];
  const input = {
    system,
    tools: [{ name: "read", description: "Read a file.", parameters: { type: "object" } }],
    messages,
  };

  it("splits the counted total into categories that add up exactly", () => {
    const breakdown = contextBreakdown(input, sections, 10_000);
    expect(sum(breakdown)).toBe(10_000);
    for (const category of [
      "system",
      "workbench",
      "environment",
      "tools",
      "user",
      "assistant",
      "thinking",
      "files",
      "search",
      "web",
      "shell",
      "otherTools",
      "checkpoint",
      "images",
    ])
      expect(breakdown[category as keyof typeof breakdown], category).toBeGreaterThan(0);
    expect(breakdown.skills).toBeUndefined();
    expect(breakdown.programs).toBeUndefined();
    expect(breakdown.files ?? 0).toBeGreaterThan(breakdown.search ?? 0);
    expect(breakdown.search ?? 0).toBeGreaterThan(breakdown.web ?? 0);
    expect(breakdown.workbench ?? 0).toBeGreaterThan(breakdown.environment ?? 0);
    expect(breakdown.thinking ?? 0).toBeGreaterThan(breakdown.assistant ?? 0);
    expect(breakdown.images ?? 0).toBeLessThan(breakdown.files ?? 0);
  });

  it("counts a shortened tool result in its shortened size", () => {
    const full = contextBreakdown(input, sections, 10_000);
    const shortened = contextBreakdown(
      {
        ...input,
        messages: messages.map((m) =>
          m.role === "toolResult" && m.toolName === "read" ? result("read", "{}") : m,
        ),
      },
      sections,
      10_000,
    );
    expect(shortened.files ?? 0).toBeLessThan((full.files ?? 0) / 4);
  });

  it("puts a prompt without sections under System rules and attached user images under Images", () => {
    const breakdown = contextBreakdown(
      {
        system: "plain prompt",
        tools: [],
        messages: [{ role: "user", content: "look", images: ["photo.png"], timestamp: 1 } as Message],
      },
      undefined,
      3000,
    );
    expect(breakdown.workbench).toBeUndefined();
    expect(breakdown.system).toBeGreaterThan(0);
    expect(breakdown.images).toBeGreaterThan(breakdown.user ?? 0);
    expect(sum(breakdown)).toBe(3000);
  });

  it("returns no categories for an empty total", () => {
    expect(contextBreakdown(input, sections, 0)).toEqual({});
  });
});

it("counts as fixed every part of the system prompt and the tool definitions, and nothing of the conversation", () => {
  expect(
    fixedTokens({
      system: 1,
      workbench: 2,
      environment: 4,
      skills: 8,
      programs: 16,
      tools: 32,
      user: 64,
      assistant: 128,
      thinking: 256,
      files: 512,
      checkpoint: 1024,
    }),
  ).toBe(63);
  expect(fixedTokens({ user: 64 })).toBe(0);
});
