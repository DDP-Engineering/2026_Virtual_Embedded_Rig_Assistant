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
      case "status":
        return {
          model,
          reasoning: "low",
          mode: "ask",
          workbench: "Board",
          title: "demo",
          layouts: {},
          turns: 3,
          tools: 4,
          usage: { tokens: 302, window: 1000, budget: 800, estimated: true },
        };
      case "reasoning":
        return reasoning;
      case "setReasoning":
        return { ...reasoning, selected: call.value };
      case "capabilities":
        return [
          {
            name: { tools: "read", skills: "board", plugins: "probe" }[call.kind],
            source: "workbench",
            enabled: true,
            revision: "a".repeat(64),
          },
        ];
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
  if (typeof menu === "string" || "input" in menu) throw Error("Expected reasoning picker");
  expect(menu.labels).toEqual([copy.default, "low", "high"]);
  await menu.choose(menu.values[0] ?? "");
  expect(control).toHaveBeenLastCalledWith({ op: "setReasoning", model, value: null });
  expect(await terminalControl("/reasoning", fixture([]).session, model, copy)).toBe(copy.noReasoning);
});

it("shows host capabilities, status and available commands without a model turn", async () => {
  const { session } = fixture();
  for (const [command, label] of [
    ["/tools info read", "read"],
    ["/plugins info probe", "probe"],
    ["/skills list", "board"],
    ["/status", "my-board"],
    ["/help", "/reasoning"],
  ] as const) {
    expect(await terminalControl(command, session, model, copy)).toContain(label);
  }
  expect(session.send).not.toHaveBeenCalled();
});

it("edits a local status layout with preview and discards changes with Escape", async () => {
  const { session, control } = fixture();
  const info = await terminalControl("/status", session, model, copy);
  expect(info).toContain("~30%");
  expect(info).toContain("~38%");
  const panel = await terminalControl("/statusline", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing status editor");
  expect(panel.render()).toContain("~30%");
  await panel.input("2");
  expect(panel.render()).toContain("Detailed");
  await panel.input(" ");
  expect(panel.render()).toContain("Custom");
  expect(panel.input("\x1b")).toBe("close");
  expect(control.mock.calls.map(([r]) => r.op)).toEqual(["status", "status"]);
});

it("limits suggestions to available commands at the end of one command name", async () => {
  const { session } = fixture();
  let active = true;
  const provider = commandCompletion(session, () => active);
  const suggestions = (lines: string[], column: number) =>
    provider.getSuggestions(lines, 0, column, { signal: new AbortController().signal });
  expect((await suggestions(["/s"], 2))?.items.map((item) => item.value)).toEqual([
    "/skills",
    "/status",
    "/statusline",
    "/settings",
  ]);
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

it("browses scoped settings without provider calls and refreshes on conflicts", async () => {
  const { session } = fixture();
  let value = 45;
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "settings") return [{ key: "toolCallsPerTurn", value, origin: "profile" }];
    if (call.op === "setSetting") {
      value = 61;
      throw { code: "CONFLICT" };
    }
    throw Error("unexpected provider call");
  });
  session.control = control;
  expect(await terminalControl("/settings other", session, model, copy)).toBe(copy.invalid);
  const browser = await terminalControl("/settings", session, model, copy);
  if (typeof browser === "string" || !("input" in browser)) throw Error("Expected settings browser");
  expect(control).toHaveBeenCalledWith({ op: "settings", scope: "workbench" });
  expect(browser.render()).toMatch(/toolCallsPerTurn.*45/s);
  expect(browser.render()).toContain("10–500");
  expect(browser.render()).toContain("Profile");
  expect(browser.render()).toContain("Applies right away");
  await browser.input("\x1b[C");
  expect(control).toHaveBeenLastCalledWith({ op: "settings", scope: "session" });
  await browser.input("z");
  expect(browser.render()).not.toContain("toolCallsPerTurn");
  await browser.input("\x7f");
  await browser.input("\r");
  await browser.input("9");
  await browser.input("\r");
  expect(control).toHaveBeenCalledTimes(2);
  await browser.input("1");
  await browser.input("\r");
  expect(control).toHaveBeenCalledWith(
    expect.objectContaining({ op: "setSetting", scope: "session", value: 91 }),
  );
  expect(browser.render()).toContain("61");
  expect(session.send).not.toHaveBeenCalled();
});

it.each(["session", "workbench"])(
  "requires review and explicit consent before Bypass in %s",
  async (scope) => {
    const { session } = fixture();
    const control = vi.fn(async (call: TerminalCall) => {
      if (call.op === "settings") return [{ key: "permissions", value: "ask", origin: scope }];
      if (call.op === "bypassRules") return { rules: ["Board: erase"], token: "a".repeat(64) };
      if (call.op === "setSetting") return null;
      throw Error("unexpected operation");
    });
    session.control = control;
    const browser = await terminalControl(
      scope === "session" ? "/permissions" : "/settings",
      session,
      model,
      copy,
    );
    if (typeof browser === "string" || !("input" in browser)) throw Error("Expected picker");
    if (scope === "workbench") await browser.input("\r");
    for (const key of ["\x1b[B", "\x1b[B", "\r"]) await browser.input(key);
    expect(browser.render()).toContain("Board: erase");
    await browser.input("\x1b");
    expect(control.mock.calls.some(([c]) => c.op === "setSetting")).toBe(false);
    for (const key of ["\r", "\x1b[B", "\r"]) await browser.input(key);
    expect(control).toHaveBeenCalledWith(
      expect.objectContaining({ op: "setSetting", scope, value: "bypass", confirmation: "a".repeat(64) }),
    );
  },
);

it("filters the workbench catalog, selects actions, and refreshes a stale selection", async () => {
  const { session } = fixture();
  let enabled = false;
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "capabilities")
      return [{ name: "probe", source: "folder", enabled, programs: ["echo"], revision: "a".repeat(64) }];
    if (call.op === "setCapability") {
      enabled = true;
      throw { code: "CONFLICT" };
    }
    throw Error("unrequested");
  });
  session.control = control;
  const panel = await terminalControl("/plugins", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("Expected capability browser");
  await panel.input("z");
  expect(panel.render()).not.toContain("probe");
  await panel.input("\x7f");
  await panel.input("\r");
  expect(panel.render()).toContain("echo");
  await panel.input("\r");
  expect(control).toHaveBeenCalledWith(
    expect.objectContaining({ op: "setCapability", kind: "plugins", name: "probe", enabled: true }),
  );
  expect(panel.render()).toContain(copy.settings.conflict);
  expect(panel.render()).toContain("Enabled");
  expect(session.send).not.toHaveBeenCalled();
});
it("loads skill contents only on request and keeps commands out of the conversation", async () => {
  const { session } = fixture();
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "capabilities")
      return [
        {
          name: "echo-guide",
          source: "plugin",
          plugin: "echo-tools",
          enabled: true,
          revision: "b".repeat(64),
        },
      ];
    if (call.op === "showSkill") return "SKILL BODY";
    throw Error("unexpected");
  });
  session.control = control;
  expect(await terminalControl("/skills list", session, model, copy)).toContain("echo-tools");
  expect(control).toHaveBeenCalledTimes(1);
  expect(await terminalControl("/skills show echo-guide", session, model, copy)).toContain("SKILL BODY");
  expect(await terminalControl("/skills show ../other", session, model, copy)).toBe(copy.invalid);
  expect(session.send).not.toHaveBeenCalled();
});
