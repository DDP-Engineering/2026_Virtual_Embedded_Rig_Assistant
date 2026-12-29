import { resolve } from "node:path";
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

it("browses local references, confirms provider shortcuts and imports only after review", async () => {
  const { session } = fixture();
  const token = "00000000-0000-4000-8000-000000000001";
  let connected = false;
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "releases")
      return [
        {
          version: "0.10.0",
          date: null,
          groups: [
            {
              category: "new",
              items: Array.from({ length: 20 }, (_, i) => ({ topic: "Item" + i, text: "Board" })),
            },
          ],
        },
      ];
    if (call.op === "reload") return { skills: 4, plugins: 3 };
    if (call.op === "providers" && call.request.action === "remove") {
      connected = false;
      return null;
    }
    if (call.op === "providers" && call.request.action === "list")
      return {
        openai: { id: "openai", configured: false, hint: null, storage: null, enabledModels: [] },
        chatgpt: { id: "chatgpt" },
        custom: [],
        secureStorage: true,
        connected,
      };
    if (call.op === "reviewImport")
      return { token, count: 3, title: "Probe", workbench: "Board", digest: "a".repeat(64) };
    if (call.op === "import") return null;
    throw Error("unexpected");
  });
  session.control = control;
  const run = (command: string) => terminalControl(command, session, model, copy);
  const help = await run("/help");
  expect(help).not.toContain("/quit");
  for (const name of ["hotkeys", "login", "logout", "import", "reload", "changelog", "exit"])
    expect(help).toContain("/" + name);
  async function panel(cmd: string) {
    const result = await run(cmd);
    if (typeof result === "string" || !("input" in result)) throw Error("missing " + cmd);
    return result;
  }
  const log = await panel("/changelog");
  expect(log.render(80)).toContain("Item0");
  await log.input("\x1b[6~");
  expect(log.render(80)).not.toContain("Item0");
  expect(log.input("\x1b")).toBe("close");
  expect((await panel("/hotkeys")).render(80)).toContain("Ctrl+End");
  expect(await run("/reload")).toContain("4");
  const login = await panel("/login");
  expect(login.render(80)).toContain("ChatGPT");
  expect(login.input("\x1b")).toBe("close");
  expect(control).toHaveBeenLastCalledWith({ op: "providers", request: { action: "list" } });
  connected = true;
  const logout = await panel("/logout");
  expect(logout.render(80)).toContain("chatgpt?");
  expect(logout.input("\x1b")).toBe("close");
  expect(connected).toBe(true);
  await (await panel("/logout")).input("\r");
  expect(control).toHaveBeenLastCalledWith({ op: "providers", request: { action: "remove", id: "chatgpt" } });
  expect(connected).toBe(false);
  const command = "/import " + resolve("board.json");
  const review = await panel(command);
  expect(review.render(80)).toContain("Probe");
  expect(review.input("\x1b")).toBe("close");
  expect(control).toHaveBeenLastCalledWith({ op: "reviewImport", path: resolve("board.json") });
  await (await panel(command)).input("\r");
  expect(control).toHaveBeenLastCalledWith({ op: "import", token });
  expect(session.send).not.toHaveBeenCalled();
});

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
    [["/q"], 2],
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

it("separates regular preferences from advanced controls and saves the shared language", async () => {
  const { session } = fixture();
  const expected = { key: "language", value: "en", origin: "profile" };
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "settings")
      return [
        expected,
        { key: "theme", value: "dark", origin: "profile" },
        { key: "webAccess", value: true, origin: "profile" },
        { key: "dictationLanguage", value: "auto", origin: "profile" },
        { key: "approvalRequests", value: true, origin: "profile" },
        { key: "toolCallsPerTurn", value: 45, origin: "profile" },
        { key: "transcriptRows", value: 40, origin: "profile" },
        { key: "webSearchResults", value: 5, origin: "profile" },
        { key: "docVolumeMB", value: 2048, origin: "profile" },
      ];
    if (call.op === "setSetting") return null;
    throw Error("unexpected operation");
  });
  session.control = control;
  const panel = await terminalControl("/settings", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("Expected settings browser");
  expect(panel.render()).toContain("Language");
  expect(panel.render()).toContain("--lang");
  expect(panel.render()).toContain("Web access");
  expect(panel.render()).not.toMatch(/theme|dictation|notifications/i);
  expect(panel.render()).not.toContain("toolCallsPerTurn");
  for (const key of ["\r", "\x1b[B", "\r"]) await panel.input(key);
  expect(control).toHaveBeenCalledWith({ op: "setSetting", scope: "profile", expected, value: "ro" });
  const advanced = await terminalControl("/advanced profile", session, model, copy);
  if (typeof advanced === "string" || !("input" in advanced)) throw Error("Expected Advanced");
  expect(advanced.render()).toContain("toolCallsPerTurn");
  expect(advanced.render()).toContain("webSearchResults");
  expect(advanced.render()).not.toMatch(/transcriptRows|docVolumeMB/);
  expect(advanced.render()).not.toContain("Language");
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
  const browser = await terminalControl("/advanced", session, model, copy);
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
      scope === "session" ? "/permissions" : "/settings workbench",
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

it("toggles the filtered tool in place with Space and keeps Enter for details", async () => {
  const { session } = fixture();
  let enabled = false;
  const revision = "a".repeat(64);
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "capabilities")
      return [
        { name: "read", source: "core", enabled: true, revision },
        { name: "write", source: "core", enabled, revision, reason: "readOnly" },
      ];
    if (call.op !== "setCapability") throw Error("unexpected");
    enabled = call.enabled;
  });
  session.control = control;
  const panel = await terminalControl("/tools", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("Expected tool picker");
  expect(panel.render()).toContain("› [×] read");
  await panel.input("w");
  expect(panel.render()).toContain("› [ ] write");
  await panel.input(" ");
  expect(control).toHaveBeenCalledWith({
    op: "setCapability",
    kind: "tools",
    name: "write",
    revision,
    enabled: true,
  });
  expect(panel.render()).toContain("› [×] write");
  expect(panel.render()).toContain(copy.capability.readOnly);
  await panel.input("\x1b[32;1:2u");
  expect(enabled).toBe(true);
  await panel.input(" ");
  expect(panel.render()).toContain("› [ ] write");
  await panel.input("\r");
  expect(panel.render()).toContain(copy.capability.enable);
  expect(session.send).not.toHaveBeenCalled();
});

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

it("reviews plugin programs and the destination, cancelling or committing only on explicit input", async () => {
  const { session } = fixture();
  const token = "12345678-9abc-4def-8abc-123456789012";
  const sha256 = "d".repeat(64);
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op !== "pluginSetup") throw Error("unexpected");
    return call.request.action === "review"
      ? {
          token,
          sha256,
          id: "meter",
          source: "/tmp/new meter",
          workbench: "Demo",
          version: "1.0.0",
          programs: ['echo  {"install":{"find":{"windows":["echo.exe"]}}}'],
          issues: [],
          enabled: false,
        }
      : { id: "meter" };
  });
  session.control = control;
  const panel = await terminalControl("/plugins install /tmp/new meter", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing install review");
  expect(panel.render(120)).toContain(sha256);
  expect(panel.render(120)).toContain("Profile");
  expect(panel.render(120)).toContain("◆ echo");
  expect(panel.render(120)).toContain('"install": {');
  for (let i = 0; i < 6; i++) await panel.input("\x1b[B");
  expect(panel.render(120)).toContain("echo.exe");
  expect(panel.input("\x1b")).toBe("close");
  expect(control).toHaveBeenCalledTimes(1);
  const next = await terminalControl("/plugins install /tmp/new meter", session, model, copy);
  if (typeof next === "string" || !("input" in next)) throw Error("missing install review");
  await next.input("\r");
  expect(control).toHaveBeenCalledTimes(2);
  for (const key of ["y", "e", "s", "\r"]) await next.input(key);
  expect(control).toHaveBeenLastCalledWith({ op: "pluginSetup", request: { action: "apply", token } });
  expect(session.send).not.toHaveBeenCalled();
});
it("says why a plugin action failed instead of a generic terminal failure", async () => {
  const { session } = fixture();
  const control = vi.fn<(call: TerminalCall) => Promise<unknown>>();
  session.control = control;
  for (const [error, text] of [
    [
      { code: "CONFLICT", messageKey: "plugins.catalogError.downgrade" },
      "older version than the installed one",
    ],
    [{ code: "OFFLINE", messageKey: "plugins.catalogError.download" }, "could not be downloaded"],
    [{ code: "OFFLINE" }, "catalog cannot be reached"],
    [{ code: "NOT_FOUND" }, "plugin or path was not found"],
    [{ code: "CONFLICT" }, "Package changed. Review it again."],
    [{ code: "INTERNAL" }, "The plugin action could not be completed."],
  ] as const) {
    control.mockRejectedValueOnce(error);
    const panel = await terminalControl("/plugins install /tmp/new meter", session, model, copy);
    if (typeof panel === "string" || !("input" in panel)) throw Error("missing plugin panel");
    await vi.waitFor(() => expect(panel.render(160)).toContain(text));
    expect(panel.render(160)).not.toContain("terminal preview");
  }
});
it("keeps plugin credentials out of the conversation and configuration display", async () => {
  const { session } = fixture();
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op !== "pluginSetup") throw Error("unexpected");
    return {
      id: "meter",
      sha256: "e".repeat(64),
      secure: true,
      settings: { key: { kind: "secret", scope: "wokwi", description: "CI token" } },
      states: [{ name: "key", kind: "secret", state: "stored", refs: ["lab"] }],
    };
  });
  session.control = control;
  const panel = await terminalControl("/plugins configure meter", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing setup");
  expect(panel.render()).toContain("lab");
  for (const data of ["\r", "d", "e", "m", "o", "\r", "\x1b[200~NEVER-RENDER\x1b[201~", "\r"]) {
    await panel.input(data);
    expect(panel.render()).not.toContain("NEVER-RENDER");
  }
  expect(control).toHaveBeenCalledWith({
    op: "pluginSetup",
    request: expect.objectContaining({ action: "credential", ref: "demo", secret: "NEVER-RENDER" }),
  });
  expect(session.send).not.toHaveBeenCalled();
});

it.each([
  [true, "Encrypted"],
  [false, "Unencrypted"],
])("labels hidden secret prompts with the storage they get (secure=%s)", async (secure, label) => {
  const { session } = fixture();
  session.control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "pluginSetup")
      return {
        id: "meter",
        sha256: "e".repeat(64),
        secure,
        settings: { key: { kind: "secret", scope: "wokwi", description: "CI token" } },
        states: [{ name: "key", kind: "secret", state: "missing" }],
      };
    if (call.op === "providers" && call.request.action === "list")
      return {
        openai: { id: "openai", configured: false, hint: null, storage: null },
        chatgpt: { id: "chatgpt" },
        custom: [],
        secureStorage: secure,
        connected: false,
      };
    throw Error("unexpected");
  });
  const setup = await terminalControl("/plugins configure meter", session, model, copy);
  if (typeof setup === "string" || !("input" in setup)) throw Error("missing setup");
  expect(setup.render()).toContain(`wokwi  ·  ${label}`);
  const providers = await terminalControl("/providers add lmstudio", session, model, copy);
  if (typeof providers === "string" || !("input" in providers)) throw Error("missing provider panel");
  for (const data of ["Bench", "\r", "http://localhost:9000/v1", "\r"]) await providers.input(data);
  expect(providers.render()).toContain(`Hidden input  ·  ${label}`);
  expect(`${setup.render()}${providers.render()}`).not.toMatch(/memory/i);
});

it("offers setup from the keyboard picker, names mismatched package folders and hides obsolete hints", async () => {
  const { session } = fixture();
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "capabilities") return [];
    if (call.op !== "pluginSetup") throw Error("unexpected");
    if (call.request.action === "catalog") return ["meter"];
    if (call.request.action === "review")
      return {
        id: "meter",
        sha256: "e".repeat(64),
        version: "1.0",
        source: "/tmp/board",
        workbench: "Demo",
        enabled: false,
        programs: ["echo"],
        ...(call.request.source === "local"
          ? { issues: ["id"] }
          : { token: "12345678-9abc-4def-8abc-123456789012", issues: [] }),
      };
    return { id: "meter", programs: [{ name: "echo", kind: "find", state: "ready", hint: "Install Node" }] };
  });
  session.control = control;
  const page = await terminalControl("/plugins", session, model, copy);
  if (typeof page === "string" || !("input" in page)) throw Error("missing picker");
  await page.input("\x1bOR");
  expect(page.render()).toContain("meter");
  await page.input("\r");
  expect(page.render()).toContain("SHA-256");
  await page.input("\x1b");
  await page.input("\x1bOS");
  await page.input("/tmp/board");
  await page.input("\r");
  expect(page.render()).toContain("folder");
  await page.input("\r");
  expect(control.mock.calls.some(([r]) => r.op === "pluginSetup" && r.request.action === "apply")).toBe(
    false,
  );
  const setup = await terminalControl("/plugins provision meter", session, model, copy);
  if (typeof setup === "string" || !("input" in setup)) throw Error("missing review");
  for (const key of ["y", "e", "s", "\r"]) await setup.input(key);
  expect(setup.result).toContain("Ready");
  expect(setup.result).not.toContain("Install Node");
});

it("lists file, fixed value and credential state, pointing a missing program to setup", async () => {
  const { session } = fixture();
  session.control = async (call) => {
    if (call.op === "capabilities")
      return [
        { name: "meter", enabled: true, source: "folder", missing: ["echo"], revision: "a".repeat(64) },
      ];
    if (call.op !== "pluginSetup") throw Error("unexpected");
    return {
      id: "meter",
      sha256: "e".repeat(64),
      secure: true,
      settings: {
        board: { kind: "workbench-file", path: "lab/bench.json", description: "Board configuration" },
        region: { kind: "value", value: "test-region", description: "Region" },
        key: { kind: "secret", scope: "wokwi", description: "CI token" },
      },
      states: [
        { name: "board", kind: "workbench-file", state: "missing" },
        { name: "region", kind: "value", state: "value" },
        { name: "key", kind: "secret", state: "stored", refs: ["lab"] },
      ],
    };
  };
  expect(await terminalControl("/plugins info meter", session, model, copy)).toContain(
    "/plugins provision meter",
  );
  const panel = await terminalControl("/plugins configure meter", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing config");
  expect(panel.render()).toContain("Missing");
  expect(panel.render()).toContain("lab/bench.json");
  await panel.input("\x1b[B");
  expect(panel.render()).toContain("test-region");
  await panel.input("\x1b[B");
  expect(panel.render()).toContain("Stored");
  expect(panel.render()).toContain("lab");
});

it("offers profile navigation and saves a discovered endpoint without echoing the draft key", async () => {
  const { session } = fixture();
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "providers") {
      switch (call.request.action) {
        case "list":
          return {
            openai: { id: "openai", configured: false, hint: null, storage: null },
            chatgpt: { id: "chatgpt" },
            custom: [],
            secureStorage: true,
            connected: false,
          };
        case "discover":
          return {
            baseUrl: "http://localhost:9000/v1",
            models: [
              {
                id: "one",
                name: "One",
                reasoningOptions: [],
                maxContextWindow: 1_048_576,
                supportsImages: true,
              },
              {
                id: "two",
                name: "Two",
                reasoningOptions: [],
                maxContextWindow: 262144,
                loadedContextWindow: 65536,
              },
            ],
          };
        case "save":
          return null;
      }
    }
    throw Error("unexpected");
  });
  session.control = control;
  const help = await terminalControl("/help", session, model, copy);
  for (const cmd of ["providers", "workbench", "new", "rename", "resume", "archive"])
    expect(help).toContain(`/${cmd}`);
  const panel = await terminalControl("/providers add lmstudio", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing provider panel");
  for (const data of [
    "Bench",
    "\r",
    "http://localhost:9000/v1",
    "\r",
    "private-key",
    "\r",
    "\r",
    "\r",
    "\r",
    "\r",
  ]) {
    await panel.input(data);
    expect(panel.render()).not.toContain("private-key");
  }
  expect(control).toHaveBeenLastCalledWith({
    op: "providers",
    request: {
      action: "save",
      value: expect.objectContaining({
        apiKey: "private-key",
        // The model is not loaded: it starts at 32,768 tokens, not at its maximum of 1,048,576.
        config: expect.objectContaining({
          model: "one",
          protocol: "lmstudio",
          contextWindow: 32768,
          // LM Studio reports that the first model accepts images; it says nothing about the second.
          imageModels: ["one"],
          models: [
            expect.objectContaining({ id: "one", contextWindow: 32768, maxOutputTokens: 8192 }),
            // A loaded model keeps the context it is loaded with.
            expect.objectContaining({ id: "two", contextWindow: 65536, maxOutputTokens: 16384 }),
          ],
        }),
      }),
    },
  });
  expect(session.send).not.toHaveBeenCalled();
});
it("keeps the image choices of a saved LM Studio connection when it is edited", async () => {
  const { session } = fixture();
  const limits = { reasoningOptions: [], contextWindow: 32768, maxOutputTokens: 8192 };
  const baseUrl = "http://localhost:9000/v1";
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op !== "providers") throw Error("unexpected");
    if (call.request.action === "list")
      return {
        openai: { id: "openai", configured: false, hint: null, storage: null },
        chatgpt: { id: "chatgpt" },
        custom: [
          {
            id: "custom:bench",
            slug: "bench",
            name: "Bench",
            baseUrl,
            model: "off",
            contextWindow: 32768,
            maxOutputTokens: 8192,
            protocol: "lmstudio",
            // The user turned "off" off and "manual" on.
            models: [
              { id: "off", name: "Off", supportsImages: true, ...limits },
              { id: "manual", name: "Manual", ...limits },
            ],
            imageModels: ["manual"],
            configured: true,
            hint: null,
            storage: null,
          },
        ],
        secureStorage: true,
        connected: false,
      };
    if (call.request.action === "discover")
      return {
        baseUrl,
        models: [
          { id: "off", name: "Off", reasoningOptions: [], supportsImages: true },
          { id: "manual", name: "Manual", reasoningOptions: [] },
          { id: "new", name: "New", reasoningOptions: [], supportsImages: true },
        ],
      };
    return null;
  });
  session.control = control;
  const panel = await terminalControl("/providers edit custom:bench", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing provider panel");
  for (let step = 0; step < 7; step++) await panel.input("\r");
  expect(control).toHaveBeenLastCalledWith({
    op: "providers",
    request: {
      action: "save",
      value: expect.objectContaining({
        config: expect.objectContaining({ imageModels: ["manual", "new"] }),
      }),
    },
  });
});
it("confirms archive, renames the current session and switches through the keyboard picker", async () => {
  const { session } = fixture();
  const id = "ses_00000000000000000000000001";
  const control = vi.fn(async (request: TerminalCall) =>
    request.op === "sessions" ? [{ id, title: "Another" }] : null,
  );
  session.control = control;
  await terminalControl("/rename A title", session, model, copy);
  expect(control).toHaveBeenCalledWith({ op: "rename", title: "A title" });
  const panel = async (cmd: string) => {
    const p = await terminalControl(cmd, session, model, copy);
    if (typeof p === "string" || !("input" in p)) throw Error("missing panel");
    return p;
  };
  const first = await panel("/archive");
  expect(first.input("\x1b")).toBe("close");
  expect(control).toHaveBeenCalledTimes(1);
  const confirm = await panel("/archive");
  await confirm.input("\r");
  expect(control).toHaveBeenLastCalledWith({ op: "archive" });
  const choose = await panel("/resume");
  expect(choose.render()).toContain("Another");
  await choose.input("\r");
  expect(control).toHaveBeenLastCalledWith({ op: "navigate", session: id });
  await terminalControl("/new", session, model, copy);
  expect(control).toHaveBeenLastCalledWith({ op: "navigate" });
});
it("cancels model edits and sign-in without changing the model or leaking the manual response", async () => {
  let complete = () => {};
  const wait = new Promise<void>((done) => {
    complete = done;
  });
  const { session } = fixture();
  const control = vi.fn(async (request: TerminalCall) => {
    if (request.op !== "providers") throw Error("unexpected");
    switch (request.request.action) {
      case "list":
        return {
          openai: { id: "openai", configured: true, hint: null, storage: null, enabledModels: ["one"] },
          chatgpt: { id: "chatgpt" },
          custom: [],
          secureStorage: true,
          connected: false,
        };
      case "models":
        return ["one", "two"];
      case "login":
        return { prompt: "manual" };
      case "wait":
        return wait;
      case "cancel":
        complete();
        return null;
      default:
        return null;
    }
  });
  session.control = control;
  for (const cmd of ["/providers models openai", "/providers login chatgpt"]) {
    const p = await terminalControl(cmd, session, model, copy);
    if (typeof p === "string" || !("input" in p)) throw Error("missing provider panel");
    if (cmd.includes("login")) {
      const signing = p.input("\r");
      await vi.waitFor(() => expect(p.render()).toContain(copy.navigation.code));
      await p.input("private");
      expect(p.render()).not.toContain("private");
      await p.input("\x1b");
      await signing;
      continue;
    } else {
      await p.input("\x1b[B");
      const before = p.render();
      await p.input("\x1b[32;1:1u");
      expect(p.render()).not.toBe(before);
      await p.input(" ");
      expect(p.render()).toBe(before);
    }
    await p.input("\x1b");
  }
  expect(control.mock.calls.map(([r]) => (r.op === "providers" ? r.request.action : r.op))).toEqual([
    "list",
    "models",
    "list",
    "login",
    "wait",
    "cancel",
  ]);
});

it.each(["browser", "manual"])("finishes %s sign-in with a fallback field open", async (mode) => {
  const { session } = fixture();
  let complete = () => {};
  const wait = new Promise<void>((done) => {
    complete = done;
  });
  const control = vi.fn(async (request: TerminalCall) => {
    if (request.op !== "providers") throw Error("unexpected");
    switch (request.request.action) {
      case "list":
        return {
          openai: { id: "openai", configured: false, hint: null, storage: null },
          chatgpt: { id: "chatgpt" },
          custom: [],
          secureStorage: true,
          connected: false,
        };
      case "login":
        return { prompt: "fallback" };
      case "wait":
        return wait;
      case "redirect":
        complete();
        return null;
      default:
        throw Error("unexpected");
    }
  });
  session.control = control;
  const redraw = vi.fn();
  const panel = await terminalControl("/providers login chatgpt", session, model, copy, redraw);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing provider panel");
  const pending = panel.input("\r");
  await vi.waitFor(() => expect(redraw).toHaveBeenCalledOnce());
  expect(panel.render()).toContain(copy.navigation.code);
  await panel.input("private");
  expect(panel.render()).not.toContain("private");
  if (mode === "browser") complete();
  else await panel.input("\r");
  await pending;
  expect(panel.closed).toBe(true);
  expect(panel.result).toBe(copy.settings.saved);
  expect(control).toHaveBeenCalledTimes(mode === "browser" ? 3 : 4);
  expect(session.send).not.toHaveBeenCalled();
});

it("keeps malformed discovery endpoints out of the authenticated stream", async () => {
  const { session } = fixture();
  const control = vi.fn(async () => ({
    openai: { id: "openai", configured: false, hint: null, storage: null },
    chatgpt: { id: "chatgpt" },
    custom: [],
    secureStorage: true,
    connected: false,
  }));
  session.control = control;
  const panel = await terminalControl("/providers add lmstudio", session, model, copy);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing provider panel");
  for (const data of ["Bench", "\r", "not-a-url", "\r", "\r"]) await panel.input(data);
  expect(panel.render()).toContain(copy.failed);
  expect(control).toHaveBeenCalledTimes(1);
});
it("reports the status projection without provider traffic", async () => {
  const { session, control } = fixture();
  const text = await terminalControl("/context", session, model, copy);
  expect(text).toContain("~30%");
  expect(text).toContain("~38%");
  expect(text).toContain("~302/1000");
  expect(control).toHaveBeenCalledTimes(1);
  const unmeasured = await control({ op: "status" });
  session.control = async () => ({ ...unmeasured, usage: {} });
  expect(await terminalControl("/context", session, model, copy)).toContain("—");
  expect(session.send).not.toHaveBeenCalled();
});

it("confirms local compaction, explains unavailable history and never submits a message", async () => {
  const { session } = fixture();
  const compact = vi
    .fn()
    .mockResolvedValueOnce({ status: "unavailable", reason: "tail" })
    .mockResolvedValueOnce({ status: "unavailable" })
    .mockResolvedValueOnce({ status: "completed" });
  session.control = compact;
  const open = async () => {
    const panel = await terminalControl("/compact", session, model, copy);
    if (typeof panel === "string" || !("input" in panel)) throw Error("compact panel");
    return panel;
  };
  expect((await open()).input("\x1b")).toBe("close");
  expect(compact).not.toHaveBeenCalled();
  for (const pattern of [/recent history/i, /unknown/i, /completed/i]) {
    const panel = await open();
    await panel.input("\r");
    expect(panel.result).toMatch(pattern);
  }
  expect(compact).toHaveBeenCalledWith({ op: "compact" });
  compact.mockResolvedValueOnce({ status: "unavailable", reason: "model" });
  const missing = await open();
  await missing.input("\r");
  expect(missing.result).toMatch(/model/i);
  for (const [code, pattern] of [
    ["BUSY", /busy/i],
    ["DENIED", /denied/i],
    ["NOT_FOUND", /could not be completed/i],
  ] as const) {
    compact.mockRejectedValueOnce({ code });
    const panel = await open();
    await panel.input("\r");
    expect(panel.result).toMatch(pattern);
  }
  expect(session.send).not.toHaveBeenCalled();
});

it("selects format and destination before confirming the export", async () => {
  const { session } = fixture();
  const send = vi.fn(async (_req: TerminalCall) => null);
  session.control = send;
  const path = resolve("new transcript.json");
  const open = async (text: string) => {
    const panel = await terminalControl(text, session, model, copy);
    if (typeof panel === "string" || !("input" in panel)) throw Error("export panel");
    return panel;
  };
  const cancelled = await open("/export");
  await cancelled.input("\r");
  await cancelled.input(resolve("draft.md"));
  await cancelled.input("\r");
  expect(cancelled.render()).toContain(resolve("draft.md"));
  expect(cancelled.input("\x1b")).toBe("close");
  expect(send).not.toHaveBeenCalled();
  const panel = await open(`/export json ${path}`);
  expect(panel.render()).toContain(path);
  await panel.input("\r");
  expect(send).toHaveBeenLastCalledWith({ op: "export", path, format: "json" });
  expect(panel.result).toContain(path);
  expect(session.send).not.toHaveBeenCalled();
});
