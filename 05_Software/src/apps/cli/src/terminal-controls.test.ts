import type { TerminalCall } from "@vera/shared";
import { expect, it, vi } from "vitest";
import type { CliSession } from "./session-host.js";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { commandCompletion, terminalControl } from "./terminal-controls.js";

const model = "custom:lab/two";
const copy = terminalControlCopy.en;

function fixture(options = ["low", "high"]) {
  const reasoning = { modelRef: model, options, selected: "low" };
  const control = vi.fn(async (call: TerminalCall) => {
    switch (call.op) {
      case "models":
        return [model];
      case "reasoning":
        return reasoning;
      case "setReasoning":
        return { ...reasoning, selected: call.value };
      case "capabilities":
        return { tools: ["read"], skills: ["board"], plugins: ["probe"] };
      default:
        throw Error("Unexpected request");
    }
  });
  const session: CliSession = {
    model,
    id: "active-session",
    workbench: "my-board",
    control,
    send: vi.fn(),
    stop: vi.fn(),
    subscribe: () => () => {},
    waitIdle: async () => null,
    decide: vi.fn(),
    isPending: () => false,
  };
  return { session, control };
}

it("limits direct selections to enabled models and the current model's offered reasoning", async () => {
  const { session, control } = fixture();
  expect(await terminalControl("/model openai/hidden", session, model, copy)).toBe(copy.invalid);
  expect(await terminalControl("/reasoning unsupported", session, model, copy)).toBe(copy.invalid);
  expect(await terminalControl("/reasoning high", session, model, copy)).toContain("high");
  expect(control).toHaveBeenLastCalledWith({ op: "setReasoning", model, value: "high" });
  const menu = await terminalControl("/reasoning", session, model, copy);
  if (typeof menu === "string") throw Error("Expected reasoning picker");
  expect(menu.labels).toEqual([copy.default, "low", "high"]);
  await menu.choose(menu.values[0] ?? "");
  expect(control).toHaveBeenLastCalledWith({ op: "setReasoning", model, value: null });
  expect(await terminalControl("/reasoning", fixture([]).session, model, copy)).toBe(copy.noReasoning);
});

it("shows host capabilities, status and available commands without a model turn", async () => {
  const { session } = fixture();
  for (const [command, label] of [
    ["/tools", "read"],
    ["/plugins", "probe"],
    ["/skills", "board"],
    ["/status", "my-board"],
    ["/help", "/reasoning"],
  ] as const) {
    expect(await terminalControl(command, session, model, copy)).toContain(label);
  }
  expect(session.send).not.toHaveBeenCalled();
});

it("limits suggestions to available commands at the end of one command name", async () => {
  const { session } = fixture();
  let active = true;
  const provider = commandCompletion(session, () => active);
  const suggestions = (lines: string[], column: number) =>
    provider.getSuggestions(lines, 0, column, { signal: new AbortController().signal });
  expect((await suggestions(["/s"], 2))?.items.map((item) => item.value)).toEqual(["/skills", "/status"]);
  for (const [lines, column] of [
    [["/model "], 7],
    [["say /s"], 6],
    [["/s", ""], 2],
    [["/status"], 2],
    [["/none"], 5],
  ] as const)
    expect(await suggestions([...lines], column)).toBeNull();
  const item = { value: "/skills", label: "/skills" };
  expect(provider.applyCompletion(["/status"], 0, 7, item, "/s").lines).toEqual(["/status"]);
  active = false;
  expect(await suggestions(["/s"], 2)).toBeNull();
  const { control: _control, ...standalone } = session;
  const offered = await commandCompletion(standalone, () => true).getSuggestions(["/"], 0, 1, {
    signal: new AbortController().signal,
  });
  expect(offered?.items.map((item) => item.value)).toEqual(["/help", "/status", "/exit"]);
});
