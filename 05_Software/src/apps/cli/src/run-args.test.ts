import { expect, it } from "vitest";
import { parseCommand, type RunOptions, UsageError } from "./args.js";

const base = ["run", "--workbench", "wb", "--prompt", "Go", "--provider", "replay", "--script", "s.jsonl"];

it("accepts repeated --advanced key=value flags; the last value for a key wins", () => {
  const options = parseCommand([
    ...base,
    "--advanced",
    "toolCallsPerTurn=20",
    "--advanced",
    "toolCallsPerTurn=30",
  ]) as RunOptions;
  expect(options.advanced).toEqual({ toolCallsPerTurn: 30 });
  expect((parseCommand(base) as RunOptions).advanced).toBeUndefined();
});

it("accepts the session switch and timeout keys, a switch as on or off", () => {
  const options = parseCommand([
    ...base,
    "--advanced",
    "autoCompaction=off",
    "--advanced",
    "noOutputTimeout=600",
  ]) as RunOptions;
  expect(options.advanced).toEqual({ autoCompaction: false, noOutputTimeout: 600 });
  for (const flag of ["compactionTrigger=60", "autoCompaction=maybe", "autoCompaction=1"])
    expect(() => parseCommand([...base, "--advanced", flag])).toThrow(UsageError);
});

it("takes a permission mode for the run, never bypass", () => {
  for (const mode of ["read-only", "ask", "auto-edit"])
    expect(parseCommand([...base, "--permission-mode", mode])).toMatchObject({ permissionMode: mode });
  expect(parseCommand(base)).not.toHaveProperty("permissionMode");
  for (const mode of ["bypass", "write"])
    expect(() => parseCommand([...base, "--permission-mode", mode])).toThrow(UsageError);
});

it.each([["help"], ["--help"], ["run", "--help"], ["search", "-h"], ["plugin", "install", "--help"]])(
  "asks for the usage with %j",
  (...argv) => expect(parseCommand(argv as string[])).toBeUndefined(),
);

it("names every command when it does not know one", () => {
  expect(() => parseCommand(["wrong"])).toThrow(
    "Unknown command wrong. Expected chat, run, index, search, plugin or catalog.",
  );
});

it("refuses an unknown key or an out-of-range value as a usage error", () => {
  for (const flag of ["toolCallsPerTurn=0", "toolCallsPerTurn=501", "unknown=1", "toolCallsPerTurn"])
    expect(() => parseCommand([...base, "--advanced", flag])).toThrow(UsageError);
});

it("sizes a custom endpoint with --context-window and --max-output, and refuses them elsewhere", () => {
  const custom = ["run", "--workbench", "wb", "--prompt", "Go", "--provider", "custom"];
  const endpoint = ["--base-url", "http://127.0.0.1:1234/v1", "--model", "qwen/qwen3.8-27b"];
  const options = parseCommand([
    ...custom,
    ...endpoint,
    "--context-window",
    "65536",
    "--max-output",
    "16384",
  ]) as RunOptions;
  expect(options).toMatchObject({ contextWindow: 65536, maxOutputTokens: 16384 });
  expect((parseCommand([...custom, ...endpoint]) as RunOptions).contextWindow).toBeUndefined();
  for (const extra of [
    ["--context-window", "8192", "--max-output", "8192"],
    ["--context-window", "64k"],
  ])
    expect(() => parseCommand([...custom, ...endpoint, ...extra])).toThrow(UsageError);
  expect(() => parseCommand([...base, "--context-window", "65536"])).toThrow(UsageError);
});
