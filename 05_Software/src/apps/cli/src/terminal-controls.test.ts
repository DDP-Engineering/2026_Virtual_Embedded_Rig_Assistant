import type { TerminalCall } from "@vera/shared";
import { expect, it, vi } from "vitest";
import type { CliSession } from "./session-host.js";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { terminalControl } from "./terminal-controls.js";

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
