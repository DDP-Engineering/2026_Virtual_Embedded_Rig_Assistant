import { afterEach, expect, it, vi } from "vitest";
import { workbenchInUse } from "./host-ports.js";
import { withProfileSession } from "./profile-terminal.js";
import { withSessionHost } from "./session-host.js";
import { profileLanguage, terminalCommand } from "./terminal-command.js";
import { runPreview } from "./terminal-preview.js";

vi.mock("./terminal-preview.js", () => ({ runPreview: vi.fn(async () => {}) }));
vi.mock("./session-host.js", () => ({ withSessionHost: vi.fn() }));
vi.mock("./profile-terminal.js", () => ({
  profileOptions: vi.fn((args: string[]) => (args.includes("--provider") ? undefined : { open: {} })),
  withProfileSession: vi.fn(),
}));
vi.mock("./terminal-chatgpt.js", () => ({
  takeSignInKeys: vi.fn(() => ({ handoff() {}, restore() {} })),
  readHiddenRedirect: vi.fn(),
}));

it("prefers an explicit language then the shared profile then the system", async () => {
  const control = vi.fn(async () => [{ key: "language", value: "ro", origin: "profile" }]);
  expect(await profileLanguage("de", true, control)).toBe("de");
  expect(control).not.toHaveBeenCalled();
  expect(await profileLanguage("de", false, control)).toBe("ro");
  control.mockResolvedValue([{ key: "language", value: "system", origin: "profile" }]);
  expect(await profileLanguage("de", false, control)).toBe("de");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it.each([
  [false, true, "xterm"],
  [true, false, "xterm"],
  [true, true, "dumb"],
] as const)("rejects stdinTTY=%s stdoutTTY=%s TERM=%s before rendering", async (input, output, term) => {
  vi.stubEnv("TERM", term);
  const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  const stdin = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  const out = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
  try {
    Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: input });
    Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: output });
    expect(await terminalCommand(["--lang", "fr"])).toBe(2);
    expect(stderr).toHaveBeenCalledWith("VERA: Ouvrez chat dans un terminal interactif.\n");
    expect(stdout).not.toHaveBeenCalled();
  } finally {
    if (stdin) Object.defineProperty(process.stdin, "isTTY", stdin);
    else Reflect.deleteProperty(process.stdin, "isTTY");
    if (out) Object.defineProperty(process.stdout, "isTTY", out);
    else Reflect.deleteProperty(process.stdout, "isTTY");
  }
});

it("describes multi-turn chat without opening a console or workbench", async () => {
  const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  expect(await terminalCommand(["--help", "--lang", "en"])).toBe(0);
  expect(stdout.mock.calls.flat().join("")).toContain("--workbench");
  expect(stdout.mock.calls.flat().join("")).toContain("--provider");
});

it("finds the nearest workbench above the terminal directory", async () => {
  const { workbenchAncestor } = await import("./terminal-command.js");
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const root = await mkdtemp(join(tmpdir(), "vera-cli-entry-"));
  try {
    const nested = join(root, "board", "docs");
    await mkdir(nested, { recursive: true });
    expect(await workbenchAncestor(nested)).toBeUndefined();
    await mkdir(join(root, "board", ".vera"));
    await writeFile(join(root, "board", ".vera", "workbench.yaml"), "format: 1");
    expect(await workbenchAncestor(nested)).toBe(join(root, "board"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function interactive(
  body: (added: (signal: NodeJS.Signals) => ((s: NodeJS.Signals) => void)[]) => Promise<void>,
) {
  vi.stubEnv("TERM", "xterm");
  const stdin = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  const out = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
  const before = new Map<NodeJS.Signals, unknown[]>(
    (["SIGINT", "SIGTERM", "SIGHUP"] as const).map((signal) => [signal, process.listeners(signal)]),
  );
  try {
    Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: true });
    Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: true });
    await body(
      (signal) =>
        process.listeners(signal).filter((listener) => !before.get(signal)?.includes(listener)) as ((
          s: NodeJS.Signals,
        ) => void)[],
    );
  } finally {
    if (stdin) Object.defineProperty(process.stdin, "isTTY", stdin);
    else Reflect.deleteProperty(process.stdin, "isTTY");
    if (out) Object.defineProperty(process.stdout, "isTTY", out);
    else Reflect.deleteProperty(process.stdout, "isTTY");
  }
}

it("exits at once on a Ctrl+C during cleanup after the chat screen closed, and removes its handlers", async () => {
  await interactive(async (added) => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.mocked(withSessionHost).mockImplementationOnce(async (_options, _logger, signal, _key, use) => {
      await use({} as never);
      expect(signal.aborted).toBe(false);
      for (const listener of added("SIGINT")) listener("SIGINT");
      expect(exit).toHaveBeenCalledWith(130);
    });
    expect(
      await terminalCommand(["--workbench", "bench", "--provider", "replay", "--script", "script.json"]),
    ).toBe(0);
    expect(withSessionHost).toHaveBeenCalledOnce();
    expect(added("SIGINT")).toEqual([]);
    expect(added("SIGHUP")).toEqual([]);
  });
});

it("says that the workbench is open in another VERA", async () => {
  await interactive(async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    vi.mocked(withSessionHost).mockRejectedValueOnce(workbenchInUse);
    const args = ["--workbench", "bench", "--provider", "replay", "--script", "script.json", "--lang", "de"];
    expect(await terminalCommand(args)).toBe(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("in einem anderen VERA geöffnet"));
  });
});

it("starts cleanup when the terminal closes (SIGHUP) or its output breaks, without exiting first", async () => {
  await interactive(async (added) => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.mocked(runPreview).mockImplementationOnce(async (_language, signal) => {
      for (const listener of added("SIGHUP")) listener("SIGHUP");
      expect(signal?.aborted).toBe(true);
      for (const listener of added("SIGHUP")) listener("SIGHUP");
    });
    vi.mocked(withSessionHost).mockImplementationOnce(async (_options, _logger, signal, _key, use) => {
      await use({} as never);
      expect(signal.aborted).toBe(true);
    });
    await terminalCommand(["--workbench", "bench", "--provider", "replay", "--script", "script.json"]);
    expect(exit).not.toHaveBeenCalled();
    vi.mocked(withSessionHost).mockImplementationOnce(async (_options, _logger, signal) => {
      process.stdout.emit("error", Object.assign(Error("write EPIPE"), { code: "EPIPE" }));
      expect(signal.aborted).toBe(true);
    });
    await terminalCommand(["--workbench", "bench", "--provider", "replay", "--script", "script.json"]);
    expect(process.stdout.listenerCount("error")).toBe(0);
  });
});

it("says the desktop app closed the connection and exits 1 when the host goes away", async () => {
  await interactive(async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    vi.mocked(withProfileSession).mockRejectedValueOnce(
      Object.assign(Error("The desktop host closed the connection."), { name: "TerminalHostLost" }),
    );
    expect(await terminalCommand(["--workbench", "bench", "--lang", "en"])).toBe(1);
    expect(stderr).toHaveBeenCalledWith(
      "VERA: The VERA app closed the connection, so the chat ended. Start it again with vera-cli chat.\n",
    );
  });
});
