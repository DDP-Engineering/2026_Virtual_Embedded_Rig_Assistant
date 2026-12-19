import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PermissionMode } from "@vera/shared";
import { builtinToolNames, settingsPatchSchema } from "@vera/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ToolContext } from "../tools/context.js";
import { ToolRegistry } from "../tools/registry.js";
import { runCommandTool } from "./command-tools.js";
import { FakeHost } from "./fake-process-host.test-support.js";
import { ProgramSession, programOutputTool, programStopTool } from "./program-tools.js";
import { ProgramRunner } from "./runner.js";

let root: string;
let host: FakeHost;
let runner: ProgramRunner;
let ctx: ToolContext;
let mode: PermissionMode;
let epoch: AbortController;
let shell: string;
const consume = vi.fn();
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "vera-command-")));
  await mkdir(join(root, ".vera"));
  await mkdir(join(root, "cwd"));
  host = new FakeHost();
  runner = new ProgramRunner({ host, clock: { sleep: async () => {} }, killGraceMs: 0 });
  mode = "ask";
  epoch = new AbortController();
  shell = "/bin/bash";
  consume.mockReset();
  ctx = {
    root,
    lastReads: new Map(),
    permissionMode: () => mode,
    bypassSignal: () => epoch.signal,
    programs: {
      sessionId: "ses_1",
      turnId: "turn_1",
      callId: "call_1",
      session: new ProgramSession(),
      consume,
      host: {
        runner,
        clock: { sleep: async () => {} },
        plugins: async () => [],
        resolver: { resolve: async () => undefined },
        shell: {
          resolve: async () => ({ executable: shell, kind: "bash" }),
          environment: () => ({ PATH: "/bin", USER_FLAG: "yes" }),
        },
      },
    },
  };
});
afterEach(async () => {
  await runner.stopAll();
  await rm(root, { recursive: true, force: true });
});
const signal = () => new AbortController().signal;
const prepare = (args: unknown, lifetime = signal()) =>
  runCommandTool.prepare?.(ctx, args, lifetime).then((prepared) => {
    if (!prepared) throw Error("Missing prepared command");
    return prepared;
  }) as NonNullable<ReturnType<NonNullable<typeof runCommandTool.prepare>>>;

it("offers the built-in shell command and accepts a user shell setting", () => {
  expect(builtinToolNames).toContain("run_command");
  expect(new ToolRegistry().available().some((tool) => tool.name === "run_command")).toBe(true);
  expect(settingsPatchSchema.safeParse({ shell: "pwsh" }).success).toBe(true);
});

it("carries host-owned Cmd quoting through the runner without adding model-controlled flags", async () => {
  if (!ctx.programs?.host.shell) throw Error("Missing shell host");
  ctx.programs.host.shell.resolve = async () => ({
    executable: "C:\\Windows\\System32\\cmd.exe",
    kind: "cmd",
  });
  const command = 'echo "A&B"';
  const call = await prepare({ command, background: true });
  const result = await call.apply(signal());
  expect(host.programs[0]?.options.windowsVerbatimArguments).toBe(true);
  expect(call.request).toMatchObject({ executableArgs: ["/d", "/s", "/c", `"${command}"`] });
  await runner.stopRun(root, String(result.handle));
});

it("starts Windows PowerShell under Cmd with the UTF-8 code page while the approval names PowerShell", async () => {
  if (!ctx.programs?.host.shell) throw Error("Missing shell host");
  const powershell = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
  ctx.programs.host.shell.resolve = async () => ({ executable: powershell, kind: "powershell" });
  ctx.programs.host.shell.environment = () => ({ ComSpec: "D:\\Win\\System32\\cmd.exe", PATH: "C:\\bin" });
  const command = `Get-Content -Encoding UTF8 "a & b.txt" | Select-String '%PATH%'`;
  const call = await prepare({ command, background: true });
  const result = await call.apply(signal());
  expect(call.request).toMatchObject({ executable: powershell, args: [command] });
  const started = host.programs[0];
  expect(started?.executable).toBe("D:\\Win\\System32\\cmd.exe");
  expect(started?.options.windowsVerbatimArguments).toBe(true);
  // The console is widened so that Out-Default formats whole tables and native output passes straight.
  expect(started?.args.at(-1)).toMatch(
    /^"chcp 65001 >nul & mode con cols=4096 >nul & "C:\\Windows\\.*powershell\.exe" -NoLogo/,
  );
  expect(started?.options.env.VERA_COMMAND_SCRIPT).toMatch(/\| Out-Default \}/);
  expect(started?.options.env.VERA_COMMAND_SCRIPT).not.toContain("Out-String");
  // The command itself never reaches Cmd's parser; it travels in the environment.
  expect(started?.args.join(" ")).not.toContain("a & b.txt");
  // Python writes UTF-8 to the captured pipe instead of failing in the ANSI code page, line by line.
  expect(started?.options.env).toMatchObject({
    PATH: "C:\\bin",
    PYTHONIOENCODING: "utf-8",
    PYTHONUNBUFFERED: "1",
  });
  expect(started?.options.env.VERA_COMMAND_SCRIPT).toContain(command.replaceAll("'", "''"));
  // A local directory needs no detour past Cmd.
  expect(started?.options.cwd).toBe(root);
  expect(started?.options.env.VERA_COMMAND_CWD).toBeUndefined();
  await runner.stopRun(root, String(result.handle));
});

it("keeps the user's own Python output encoding", async () => {
  if (!ctx.programs?.host.shell) throw Error("Missing shell host");
  ctx.programs.host.shell.environment = () => ({
    PATH: "/bin",
    PYTHONIOENCODING: "latin-1",
    PYTHONUNBUFFERED: "",
  });
  const call = await prepare({ command: "python tool.py", background: true });
  const result = await call.apply(signal());
  expect(host.programs[0]?.options.env).toMatchObject({ PYTHONIOENCODING: "latin-1", PYTHONUNBUFFERED: "" });
  await runner.stopRun(root, String(result.handle));
});

it("keeps command output in proportion to the tool result size setting", async () => {
  const base = ctx;
  ctx = {
    ...ctx,
    advanced: ((key: string) => (key === "toolResultChars" ? 8000 : base.advanced?.(key as never))) as never,
  };
  const call = await prepare({ command: "echo long", background: true });
  const result = await call.apply(signal());
  host.programs[0]?.print(`${"x".repeat(5000)}\nlast line\n`);
  const read = (await programOutputTool.execute(ctx, { handle: result.handle }, signal())) as {
    output: string;
  };
  // 3/8 of 8,000: 3,000 characters, ending with the newest output.
  expect(read.output.length).toBeLessThanOrEqual(3000);
  expect(read.output).toMatch(/last line\n$/);
  await runner.stopRun(root, String(result.handle));
});

it("records explicit command identity and canonical cwd, and shares UI Stop with the agent handle", async () => {
  const command = "echo 'ready'";
  const call = await prepare({ command, cwd: "cwd", background: true });
  const result = await call.apply(signal());
  expect(await runner.list(root)).toMatchObject([
    { command: { text: command, cwd: join(root, "cwd") }, state: "running" },
  ]);
  host.programs[0]?.print("ready\n");
  await runner.stopRun(root, String(result.handle));
  expect(await programOutputTool.execute(ctx, { handle: result.handle }, signal())).toMatchObject({
    running: false,
    stopped: true,
  });
  expect(await runner.list(root)).toMatchObject([
    { command: { text: command, cwd: join(root, "cwd") }, state: "stopped", durationMs: expect.any(Number) },
  ]);
});

// REQ-FUNC-ae2806b9
it("binds the smaller of the requested timeout and the Shell command timeout ceiling into the approval", async () => {
  const limits: Record<string, number> = { commandTimeout: 1200 };
  ctx = { ...ctx, advanced: ((key: string) => limits[key]) as never };
  const timeoutOf = async (args: Record<string, unknown>) =>
    ((await prepare({ command: "echo ok", ...args })).request as { command: { timeoutMs: number } }).command
      .timeoutMs;
  expect(await timeoutOf({ timeout: 3000 })).toBe(1_200_000);
  expect(await timeoutOf({})).toBe(1_200_000);
  expect(await timeoutOf({ timeout: 90 })).toBe(90_000);
  // Without a session's value the built-in 600 s applies.
  const { advanced: _resolved, ...plain } = ctx;
  ctx = plain;
  expect(await timeoutOf({})).toBe(600_000);
});

it("keeps the longest accepted command in the run list and refuses commands exceeding its record limit", async () => {
  const command = "x".repeat(4096);
  const call = await prepare({ command, background: true });
  const run = await call.apply(signal());
  expect(await runner.list(root)).toMatchObject([{ id: run.handle, args: [command] }]);
  await runner.stopRun(root, String(run.handle));
  expect(await runner.list(root)).toMatchObject([{ id: run.handle, args: [command], state: "stopped" }]);
  expect(runCommandTool.params.safeParse({ command: "x".repeat(4097) }).success).toBe(false);
});

it("returns foreground exit, both ends of a long output and the complete log, inheriting only the host-filtered environment", async () => {
  const call = await prepare({ command: "echo 'hello; $HOME'", cwd: "cwd" });
  const result = call.apply(signal());
  await vi.waitFor(() => expect(host.programs).toHaveLength(1));
  const child = host.programs[0];
  expect(child?.args).toEqual(["-lc", "echo 'hello; $HOME'"]);
  expect(child?.options).toMatchObject({ cwd: join(root, "cwd"), env: { PATH: "/bin", USER_FLAG: "yes" } });
  expect(child?.options.input).toBeUndefined();
  child?.print("a".repeat(13_000));
  child?.finish({ code: 7, signal: null });
  const output = await result;
  expect(output).toMatchObject({ exitCode: 7, truncated: true });
  expect(String(output.output)).toMatch(
    /^a{3000}\n\[\d+ characters omitted here; the log has all of them\]\na+$/,
  );
  expect(String(output.output).length).toBeLessThanOrEqual(12_000);
  expect(await readFile(join(root, String(output.log)), "utf8")).toBe("a".repeat(13_000));
  expect(consume).toHaveBeenCalledOnce();
  await expect(call.apply(signal())).rejects.toThrow("already used");
});

it("explains PowerShell's exit code 1 without output, and only then (S9)", async () => {
  if (!ctx.programs?.host.shell) throw Error("Missing shell host");
  ctx.programs.host.shell.resolve = async () => ({ executable: "/usr/bin/pwsh", kind: "powershell" });
  const run = async (finish: (child: NonNullable<(typeof host.programs)[number]>) => void) => {
    const started = host.programs.length;
    const call = await prepare({ command: "Get-Item C:/nope -ErrorAction SilentlyContinue" });
    const result = call.apply(signal());
    await vi.waitFor(() => expect(host.programs.length).toBe(started + 1));
    const child = host.programs.at(-1);
    if (!child) throw Error("Missing child");
    finish(child);
    return result;
  };
  const silent = await run((child) => child.finish({ code: 1, signal: null }));
  expect(silent).toMatchObject({ exitCode: 1, output: "" });
  expect(silent.note).toMatch(/^Exit code 1 without output: .*-ErrorAction SilentlyContinue/);
  const shown = await run((child) => {
    child.print("Get-Item : Cannot find path\n");
    child.finish({ code: 1, signal: null });
  });
  expect(shown.note).toBeUndefined();
  const ok = await run((child) => child.finish({ code: 0, signal: null }));
  expect(ok.note).toBeUndefined();
});

it("shares handles with output/until and stop, survives a completed tool turn, and stops with its session", async () => {
  const turn = new AbortController();
  const call = await prepare({ command: "server", background: true }, turn.signal);
  const result = await call.apply(turn.signal);
  turn.abort();
  expect(host.programs[0]?.exited).toBe(false);
  host.programs[0]?.print("ready on port 1234\n");
  expect(
    await programOutputTool.execute(ctx, { handle: result.handle, until: "ready on", waitMs: 100 }, signal()),
  ).toMatchObject({ matched: true, running: true });
  expect(await programStopTool.execute(ctx, { handle: result.handle }, signal())).toMatchObject({
    stopped: true,
  });
  const next = await prepare({ command: "server", background: true });
  await next.apply(signal());
  await runner.stopSession("ses_1");
  expect(host.programs.every((child) => child.exited)).toBe(true);
});

it("hides and refuses commands in Read-only", async () => {
  mode = "read-only";
  expect(new ToolRegistry().bind(ctx).some((tool) => tool.name === "run_command")).toBe(false);
  await expect(prepare({ command: "echo nope" })).rejects.toThrow("Read-only");
  expect(host.programs).toHaveLength(0);
});

it("binds shell resolution and cwd before consuming an approval", async () => {
  const call = await prepare({ command: "echo yes", cwd: "cwd" });
  shell = "/different/bash";
  await expect(call.apply(signal())).rejects.toMatchObject({ code: "CONFLICT" });
  expect(consume).not.toHaveBeenCalled();
});

it("revalidates the original cwd input immediately before spawn", async () => {
  const call = await prepare({ command: "echo yes", cwd: "cwd" });
  await rename(join(root, "cwd"), join(root, "old"));
  await expect(call.apply(signal())).rejects.toThrow();
  expect(host.programs).toHaveLength(0);
});

it("refuses an original cwd redirected into protected data during runner admission", async () => {
  mode = "bypass";
  const protectedRoot = join(root, "protected");
  await mkdir(protectedRoot);
  ctx.managedRoots = [protectedRoot];
  const call = await prepare({ command: "echo no", cwd: "cwd" });
  const start = runner.start.bind(runner);
  vi.spyOn(runner, "start").mockImplementationOnce(async (request) => {
    await rename(join(root, "cwd"), join(root, "old-cwd"));
    await symlink(protectedRoot, join(root, "cwd"), process.platform === "win32" ? "junction" : "dir");
    return start(request);
  });
  await expect(call.apply(signal())).rejects.toMatchObject({ code: "DENIED" });
  expect(host.programs).toHaveLength(0);
  expect(consume).not.toHaveBeenCalled();
});

it("refuses outside folders without Bypass and protected application-data cwd in every mode", async () => {
  await expect(prepare({ command: "echo no", cwd: tmpdir() })).rejects.toThrow();
  ctx.managedRoots = [join(root, "cwd")];
  for (const value of ["ask", "auto-edit", "bypass"] as const) {
    mode = value;
    await expect(prepare({ command: "echo no", cwd: "cwd" })).rejects.toThrow("application data");
  }
});

it("accepts Bypass outside cwd and stops background commands on epoch revocation", async () => {
  mode = "bypass";
  const call = await prepare({ command: "server", cwd: tmpdir(), background: true });
  await call.apply(signal());
  expect(host.programs[0]?.options.cwd).toBe(await realpath(tmpdir()));
  mode = "ask";
  epoch.abort();
  await vi.waitFor(() => expect(host.programs[0]?.exited).toBe(true));
});

it("rejects a prepared Bypass request after downgrade and kills a timed-out command", async () => {
  mode = "bypass";
  const revoked = await prepare({ command: "echo yes" });
  epoch.abort();
  mode = "ask";
  await expect(revoked.apply(signal())).rejects.toThrow();
  const timed = await prepare({ command: "sleep", timeout: 1, background: true });
  const result = await timed.apply(signal());
  await vi.waitFor(() => expect(host.programs[0]?.exited).toBe(true), { timeout: 2000 });
  await vi.waitFor(
    async () => {
      expect(await programOutputTool.execute(ctx, { handle: result.handle }, signal())).toMatchObject({
        running: false,
      });
    },
    { timeout: 2000 },
  );
});

// REQ-SEC-f0170302, REQ-SEC-f0170303
it("accepts an added sibling cwd and refuses pending commands after removal at apply and spawn", async () => {
  const sibling = await mkdtemp(join(tmpdir(), "vera-command-sibling-"));
  let folders = [sibling];
  ctx.additionalFolders = () => folders;
  try {
    const call = await prepare({ command: "echo sibling", cwd: sibling, background: true });
    await call.apply(signal());
    expect(host.programs[0]?.options.cwd).toBe(await realpath(sibling));
    const pending = await prepare({ command: "echo pending", cwd: sibling, background: true });
    folders = [];
    await expect(pending.apply(signal())).rejects.toThrow();
    expect(host.programs).toHaveLength(1);
    folders = [sibling];
    const next = await prepare({ command: "echo late", cwd: sibling, background: true });
    const start = runner.start.bind(runner);
    vi.spyOn(runner, "start").mockImplementationOnce(async (request) => {
      folders = [];
      return start(request);
    });
    await expect(next.apply(signal())).rejects.toThrow();
    expect(host.programs).toHaveLength(1);
  } finally {
    await runner.stopAll();
    await rm(sibling, { recursive: true, force: true });
  }
});
