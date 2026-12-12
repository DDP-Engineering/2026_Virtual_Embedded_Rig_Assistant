import { afterEach, expect, it, vi } from "vitest";
import { profileLanguage, terminalCommand } from "./terminal-command.js";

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
