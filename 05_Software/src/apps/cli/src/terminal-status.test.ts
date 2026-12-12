import { visibleWidth } from "@earendil-works/pi-tui";
import type { TerminalCall, TerminalStatus } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { openSettings } from "./terminal-settings.js";
import { statusDetails, statusEditor, statusLine } from "./terminal-status.js";

const state: TerminalStatus = {
  model: "custom:lab/a-wide-測試-model-identifier-with-a-long-label-supported-on-version-v42",
  reasoning: null,
  workbench: "Fixture",
  title: "Board",
  mode: "ask",
  tools: 3,
  turns: 2,
  layouts: {},
  usage: { tokens: 302, window: 1000, budget: 800, estimated: true, input: 10, output: 4 },
};
const copy = terminalControlCopy.en;

it.each([60, 80, 120])("fits the status line in %i cells and keeps a distinguishing suffix", (width) => {
  const line = statusLine(state, copy.status, width);
  expect(visibleWidth(line)).toBeLessThanOrEqual(width);
  expect(line).toContain("v42");
  expect(line).toContain("~30%");
  expect(line).toContain("Ask");
  expect(line).not.toContain("Default");
  expect(statusDetails(state, copy.status)).toContain(state.model);
  expect(statusLine({ ...state, usage: {}, reasoning: "high" }, copy.status, width)).toMatch(/high.*—/);
  expect(statusLine({ ...state, model: "custom:lab/\x1b[31mred\ntext" }, copy.status, width)).not.toMatch(
    /\p{Cc}/u,
  );
  expect(statusLine({ ...state, usage: { tokens: 1001, window: 1000 } }, copy.status, width)).toContain(
    "101%",
  );
});

it("reorders and resets session fields from settings", async () => {
  const call = vi.fn(async (req: TerminalCall) => {
    if (req.op === "settings") return [{ key: "statusline", value: "compact", origin: "default" }];
    if (req.op === "status") return state;
    if (req.op === "setLayout") return;
    throw Error("Unexpected operation");
  });
  const browser = await openSettings(call, copy, "session", "/settings");
  if (typeof browser === "string") throw Error("Expected settings browser");
  await browser.input("\r");
  expect(browser.render()).toContain("Preview");
  await browser.input("+");
  await browser.input(" ");
  await browser.input("\r");
  expect(call).toHaveBeenLastCalledWith({
    op: "setLayout",
    scope: "session",
    layout: { preset: "custom", fields: ["reasoning", "context", "mode", "workbench"] },
    expected: {},
  });
  expect(browser.closed).toBe(true);
  const editor = await statusEditor(call, copy, "profile");
  await editor.input("\x1b[C");
  await editor.input("\x1b[3~");
  await editor.input("\r");
  expect(call).toHaveBeenLastCalledWith({ op: "setLayout", scope: "workbench", layout: null, expected: {} });
});
