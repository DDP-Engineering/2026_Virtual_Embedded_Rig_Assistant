import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeHost, FakeProcess } from "./fake-process-host.test-support.js";
import {
  ProgramRunner,
  type ProgramRunnerOptions,
  programEnvironment,
  RUN_LOG_NOT_KEPT,
  RUN_NOT_STARTED,
  type RunRequest,
} from "./runner.js";

// REQ-PLAT-2ab2eb65: EIM/PowerShell needs executable extensions even for a known launcher.
it("preserves only Windows PATHEXT case-insensitively for plugin launchers", () => {
  const env = { PathExt: ".COM;.EXE;.BAT;.CMD", OPENAI_API_KEY: "secret" };
  expect(programEnvironment(new FakeHost("win32", env), [])).toEqual({
    PATHEXT: env.PathExt,
    PYTHONUTF8: "1",
    NO_COLOR: "1",
  });
  expect(programEnvironment(new FakeHost("linux", env), [])).not.toHaveProperty("PATHEXT");
});

// REQ-SEC-adb91424, REQ-SEC-f5c114de: SSH_AUTH_SOCK only for a run that inherits it.
it("copies an inherited host variable such as SSH_AUTH_SOCK only when the run asks for it", () => {
  const env = { SSH_AUTH_SOCK: "/run/user/1000/agent.sock", HOME: "/home/me" };
  expect(programEnvironment(new FakeHost("linux", env), [])).not.toHaveProperty("SSH_AUTH_SOCK");
  expect(programEnvironment(new FakeHost("linux", env), [], {}, false, ["SSH_AUTH_SOCK"])).toEqual({
    HOME: "/home/me",
    SSH_AUTH_SOCK: "/run/user/1000/agent.sock",
    PYTHONUTF8: "1",
    NO_COLOR: "1",
  });
  expect(
    programEnvironment(new FakeHost("win32", { ssh_auth_sock: "x" }), [], {}, false, ["SSH_AUTH_SOCK"]),
  ).toEqual({
    SSH_AUTH_SOCK: "x",
    PYTHONUTF8: "1",
    NO_COLOR: "1",
  });
  expect(programEnvironment(new FakeHost("linux", {}), [], {}, false, ["SSH_AUTH_SOCK"])).not.toHaveProperty(
    "SSH_AUTH_SOCK",
  );
});

// REQ-PLAT-e0d8f3cf: only a program that declares windows (gui: true) gets the desktop's display variables.
it("passes the display variables only to a program that opens windows", () => {
  const env = {
    PATH: "/usr/bin",
    DISPLAY: ":0",
    WAYLAND_DISPLAY: "wayland-0",
    XAUTHORITY: "/home/u/.Xauthority",
    XDG_RUNTIME_DIR: "/run/user/1000",
    DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus",
  };
  const plain = programEnvironment(new FakeHost("linux", env), []);
  for (const name of ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR"])
    expect(plain).not.toHaveProperty(name);
  expect(programEnvironment(new FakeHost("linux", env), [], {}, true)).toEqual({
    PATH: "/usr/bin",
    DISPLAY: ":0",
    WAYLAND_DISPLAY: "wayland-0",
    XAUTHORITY: "/home/u/.Xauthority",
    XDG_RUNTIME_DIR: "/run/user/1000",
    PYTHONUTF8: "1",
    NO_COLOR: "1",
  });
});

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
let root = "";
let host: FakeHost;
let runner: ProgramRunner;
const request = (overrides: Partial<RunRequest> = {}): RunRequest => ({
  sessionId: "s1",
  workbench: root,
  executable: "/opt/tool",
  args: [],
  ...overrides,
});
const runners: ProgramRunner[] = [];
function make(options: ProgramRunnerOptions) {
  const created = new ProgramRunner(options);
  runners.push(created);
  return created;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "vera-runner-")));
  await mkdir(join(root, ".vera"));
  host = new FakeHost();
  runner = make({ host, clock: { sleep: async () => {} } });
});
afterEach(async () => {
  await Promise.all(runners.splice(0).map((created) => created.stopAll()));
  await rm(root, { recursive: true, force: true });
});

it("admits a host-private cwd only when its canonical directory stays within the workbench", async () => {
  const profile = join(root, ".vera", "captures", "private", "profile");
  await mkdir(profile, { recursive: true });
  await expect(runner.start(request({ privateCwd: tmpdir() }))).rejects.toMatchObject({ code: "DENIED" });
  const link = join(root, ".vera", "outside");
  await symlink(tmpdir(), link, process.platform === "win32" ? "junction" : "dir");
  await expect(runner.start(request({ privateCwd: link }))).rejects.toMatchObject({ code: "DENIED" });
  const run = await runner.start(request({ privateCwd: profile }));
  expect(host.programs[0]?.options.cwd).toBe(profile);
  host.programs[0]?.finish({ code: 0, signal: null });
  await run.done;
});

describe("environment", () => {
  it("copies only allowlisted Windows variables case-insensitively, then program env, then the fixed two", async () => {
    host = new FakeHost("win32", {
      OPENAI_API_KEY: "sk-secret",
      VERA_TOKEN: "t",
      Path: "C:\\sys",
      SystemRoot: "C:\\Windows",
      USERPROFILE: "C:\\Users\\me",
      LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
      TEMP: "C:\\t",
      TMP: "C:\\t2",
      LANG: "ro_RO.UTF-8",
      LC_ALL: "C",
      ComSpec: "C:\\Windows\\cmd.exe",
    });
    runner = make({ host, clock: { sleep: async () => {} }, toolPaths: ["C:\\a", "C:\\b"] });
    const run = await runner.start(request({ env: { MY_VAR: "1", PYTHONUTF8: "0" } }));
    host.programs[0]?.finish({ code: 0, signal: null });
    await run.done;
    expect(host.programs[0]?.options.env).toEqual({
      PATH: "C:\\a;C:\\b;C:\\sys",
      SystemRoot: "C:\\Windows",
      USERPROFILE: "C:\\Users\\me",
      LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
      TEMP: "C:\\t",
      TMP: "C:\\t2",
      LANG: "ro_RO.UTF-8",
      LC_ALL: "C",
      MY_VAR: "1",
      PYTHONUTF8: "1",
      NO_COLOR: "1",
    });
  });

  it("keeps one PATH key on Windows when the program declares Path", async () => {
    host = new FakeHost("win32", { PATH: "C:\\sys" });
    runner = make({ host, clock: { sleep: async () => {} } });
    const run = await runner.start(request({ env: { Path: "C:\\own" } }));
    host.programs[0]?.finish({ code: 0, signal: null });
    await run.done;
    const env = host.programs[0]?.options.env ?? {};
    expect(Object.keys(env).filter((name) => name.toUpperCase() === "PATH")).toEqual(["Path"]);
    expect(env.Path).toBe("C:\\own");
  });

  it("matches names exactly on Linux and joins PATH with colons", async () => {
    host = new FakeHost("linux", {
      PATH: "/usr/bin",
      path: "/nope",
      HOME: "/home/me",
      TMPDIR: "/tmp/x",
      LANGUAGE: "de",
      LC_CTYPE: "C.UTF-8",
      RUSTUP_HOME: "/data/rustup",
      CARGO_HOME: "/data/cargo",
      AWS_SECRET_ACCESS_KEY: "x",
      ANTHROPIC_API_KEY: "y",
    });
    runner = make({ host, clock: { sleep: async () => {} }, toolPaths: ["/opt/t"] });
    const run = await runner.start(request());
    host.programs[0]?.finish({ code: 0, signal: null });
    await run.done;
    expect(host.programs[0]?.options.env).toEqual({
      PATH: "/opt/t:/usr/bin",
      HOME: "/home/me",
      TMPDIR: "/tmp/x",
      LANGUAGE: "de",
      RUSTUP_HOME: "/data/rustup",
      CARGO_HOME: "/data/cargo",
      LC_CTYPE: "C.UTF-8",
      PYTHONUTF8: "1",
      NO_COLOR: "1",
    });
  });
});

describe("working directory", () => {
  it("resolves a workbench-relative cwd and defaults to the root", async () => {
    await mkdir(join(root, "sub"));
    await runner.start(request({ cwd: "sub" }));
    await runner.start(request());
    expect(host.programs.map((process) => process.options.cwd)).toEqual([join(root, "sub"), root]);
  });

  it.each([
    ["..", undefined],
    ["outside", undefined],
    ["secret", "secret/\n"],
    ["file.txt", undefined],
  ])("refuses cwd %s with DENIED and spawns nothing", async (cwd, ignore) => {
    await writeFile(join(root, "file.txt"), "x");
    await mkdir(join(root, "secret"));
    if (ignore) await writeFile(join(root, ".vera", ".veraignore"), ignore);
    const outside = await mkdtemp(join(tmpdir(), "vera-outside-"));
    const value = cwd === "outside" ? outside : cwd;
    await expect(runner.start(request({ cwd: value }))).rejects.toMatchObject({ code: "DENIED" });
    expect(host.processes).toEqual([]);
    await rm(outside, { recursive: true, force: true });
  });
});

describe("process tree", () => {
  it("starts Linux programs as group leaders and Windows programs without a group", async () => {
    await runner.start(request());
    host = new FakeHost("win32", { SystemRoot: "C:\\Windows" });
    runner = make({ host, clock: { sleep: async () => {} } });
    await runner.start(request());
    expect(host.programs[0]?.options.group).toBe(false);
  });

  it("kills the tree when the timeout elapses and not before", async () => {
    const run = await runner.start(request({ timeoutMs: 400 }));
    expect(host.programs[0]?.options.group).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(host.signals).toEqual([]);
    const result = await run.done;
    expect(result.timedOut).toBe(true);
    expect(result.stopped).toBe(false);
    expect(host.signals[0]).toEqual([-100, "SIGTERM"]);
  });

  it("kills the tree on Stop", async () => {
    const run = await runner.start(request({ background: true }));
    const result = await run.stop();
    expect(result).toMatchObject({ stopped: true, timedOut: false, exitCode: null, signal: "SIGTERM" });
    await vi.waitFor(() => expect(host.signals).toHaveLength(2));
    expect(host.signals).toEqual([
      [-100, "SIGTERM"],
      [-100, "SIGKILL"],
    ]);
  });

  it("kills the tree when the caller's signal aborts", async () => {
    const controller = new AbortController();
    const running = runner.run(request({ signal: controller.signal }));
    await tick();
    controller.abort();
    expect(await running).toMatchObject({ stopped: true });
  });

  it("waits for Windows descendant cleanup after the shell has already exited", async () => {
    host = new FakeHost("win32", { SystemRoot: "C:\\Windows" });
    const spawn = host.spawn.bind(host);
    let release!: () => void;
    const cleanup = new Promise<void>((resolve) => {
      release = resolve;
    });
    host.spawn = (executable, args, options) => {
      if (args.includes("-EncodedCommand")) {
        host.programs[0]?.finish({ code: 1, signal: null });
        const killer = new FakeProcess(999, executable, args, options);
        void cleanup.then(() => killer.finish({ code: 0, signal: null }));
        return killer;
      }
      return spawn(executable, args, options);
    };
    runner = make({ host, clock: { sleep: async () => {} } });
    const run = await runner.start(request({ background: true }));
    let settled = false;
    const stopping = run.stop().then((result) => {
      settled = true;
      return result;
    });
    await tick();
    expect(settled).toBe(false);
    release();
    expect(await stopping).toMatchObject({ stopped: true });
  });

  it.each([
    ["stop", "fixture"],
    ["timeout", "fixture"],
    ["stop", undefined],
  ] as const)("bounds Windows %s (command %j) and keeps a live run retryable", async (operation, command) => {
    host = new FakeHost("win32", { SystemRoot: "C:\\Windows" });
    const spawn = host.spawn.bind(host);
    let fail = true;
    host.spawn = (executable, args, options) => {
      if (!fail || !args.includes("-EncodedCommand")) return spawn(executable, args, options);
      const helper = new FakeProcess(999, executable, args, options);
      // A failed helper and a helper that returns success without a child exit both have a deadline.
      helper.finish({ code: operation === "stop" ? 1 : 0, signal: null });
      return helper;
    };
    runner = make({ host, clock: { sleep: async () => {} } });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const run = await runner.start(
        // A plugin program run (no command) has the same deadline as a built-in command.
        request({
          ...(command && { command }),
          ...(operation === "timeout" ? { timeoutMs: 100 } : { background: true }),
        }),
      );
      const waiting = operation === "timeout" ? run.waitForResult() : runner.stopRun(root, run.id);
      const checked =
        operation === "timeout"
          ? expect(waiting).resolves.toMatchObject({
              error: "STOP_UNCONFIRMED",
              timedOut: true,
              stopped: false,
              exitCode: null,
            })
          : expect(waiting).rejects.toMatchObject({ messageKey: "runs.stopUnconfirmed" });
      await vi.advanceTimersByTimeAsync(operation === "timeout" ? 2600 : 2500);
      await checked;
      expect(run.read()).toMatchObject({ running: true, error: "STOP_UNCONFIRMED" });
      expect(await runner.list(root)).toMatchObject([{ state: "running" }]);
      fail = false;
      await runner.stopRun(root, run.id);
      expect(await run.done).not.toHaveProperty("error");
      expect(runner.get(run.id)).toBeUndefined();
    } finally {
      fail = false;
      vi.useRealTimers();
    }
  });

  it("uses taskkill on Windows", async () => {
    host = new FakeHost("win32", { SystemRoot: "C:\\Windows" });
    runner = make({ host, clock: { sleep: async () => {} } });
    const run = await runner.start(request({ background: true }));
    const result = await run.stop();
    expect(result.stopped).toBe(true);
    const kill = host.processes.find((process) => process.args.includes("-EncodedCommand"));
    expect(kill?.executable).toBe("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    expect(Buffer.from(kill?.args[3] ?? "", "base64").toString("utf16le")).toContain("$targetPid = 100");
  });
});

describe("output, log and retention", () => {
  it("returns the beginning and the end of a long output while the ULID log keeps everything", async () => {
    const run = await runner.start(request());
    const full = `${"x".repeat(25_000)}${"\x1b[31my\x1b[0m".repeat(1)}${"z".repeat(24_998)}END`;
    host.programs[0]?.print(full.slice(0, 30_000));
    host.programs[0]?.print(full.slice(30_000), "stderr");
    host.programs[0]?.finish({ code: 3, signal: null });
    const result = await run.done;
    const clean = `${"x".repeat(25_000)}y${"z".repeat(24_998)}END`;
    expect(result.runId).toMatch(ULID);
    expect(result).toMatchObject({ exitCode: 3, truncated: true, log: `.vera/runs/${result.runId}.log` });
    const note = /\n\[(\d+) characters omitted here; the log has all of them\]\n/.exec(result.output);
    const end = result.output.slice((note?.index ?? 0) + (note?.[0].length ?? 0));
    expect(result.output.length).toBeLessThanOrEqual(12_000);
    expect(result.output.slice(0, note?.index)).toBe("x".repeat(3000));
    expect(end.length).toBeGreaterThan(8500);
    expect(clean.endsWith(end)).toBe(true);
    expect(3000 + Number(note?.[1]) + end.length).toBe(clean.length);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(await readFile(join(root, result.log), "utf8")).toBe(clean);
  });

  it("stops writing the log at its size cap with one marker while the run and its tail go on", async () => {
    runner = make({ host, clock: { sleep: async () => {} }, logBytes: 10 });
    const run = await runner.start(request());
    for (const letter of ["a", "b", "c", "d"]) host.programs[0]?.print(letter.repeat(8));
    host.programs[0]?.finish({ code: 0, signal: null });
    const result = await run.done;
    expect(result).toMatchObject({ exitCode: 0, truncated: false });
    expect(result.output).toBe(`${"a".repeat(8)}${"b".repeat(8)}${"c".repeat(8)}${"d".repeat(8)}`);
    expect(await readFile(join(root, result.log), "utf8")).toBe(
      `${"a".repeat(8)}${"b".repeat(8)}\n[VERA] log truncated: size limit reached, the run continues\n`,
    );
  });

  it("removes the console padding of PowerShell lines from the result and the log when asked", async () => {
    const padded = `Name${" ".repeat(60)}\r\nboard.c${" ".repeat(57)}`;
    const trimmed = await runner.start(request({ trimLineEnds: true }));
    host.programs[0]?.print(padded);
    host.programs[0]?.print(`\r\nPassword: `);
    host.programs[0]?.finish({ code: 0, signal: null });
    const result = await trimmed.done;
    // The prompt's own trailing space at the end of the stream stays.
    expect(result.output).toBe("Name\nboard.c\nPassword: ");
    expect(await readFile(join(root, result.log), "utf8")).toBe("Name\r\nboard.c\r\nPassword: ");
    // Other runs keep their spaces.
    const plain = await runner.start(request());
    host.programs[1]?.print("a  \n");
    host.programs[1]?.finish({ code: 0, signal: null });
    expect((await plain.done).output).toBe("a  \n");
  });

  it("returns the whole output untruncated when it is short", async () => {
    const run = await runner.start(request());
    host.programs[0]?.print("a".repeat(100));
    host.programs[0]?.finish({ code: 0, signal: null });
    expect(await run.done).toMatchObject({ output: "a".repeat(100), truncated: false, exitCode: 0 });
  });

  it("keeps the newest 200 ULID logs, the active run's log and other files", async () => {
    const ids = ["00000000000000000000000000", "7ZZZZZZZZZZZZZZZZZZZZZZZZZ"];
    runner = make({ host, clock: { sleep: async () => {} }, id: () => ids.shift() ?? "" });
    const active = await runner.start(request({ background: true }));
    const runs = join(root, ".vera", "runs");
    const seeded = Array.from({ length: 205 }, (_, index) => `01J${String(index).padStart(23, "0")}.log`);
    for (const name of seeded) await writeFile(join(runs, name), "old");
    await writeFile(join(runs, "keep.txt"), "x");
    const latest = await runner.start(request());
    const names = (await readdir(runs)).sort();
    expect(names).toContain(`${active.id}.log`);
    expect(names).toContain(`${latest.id}.log`);
    expect(names).toContain("keep.txt");
    expect(names.filter((name) => name.endsWith(".log"))).toHaveLength(201);
    expect(names).not.toContain(seeded[5]);
    expect(names).toContain(seeded[6]);
  });

  it("keeps starting runs when an old log cannot be deleted", async () => {
    const runs = join(root, ".vera", "runs");
    await mkdir(join(runs, "00000000000000000000000000.log"), { recursive: true });
    runner = make({ host, clock: { sleep: async () => {} }, logsKept: 1 });
    const run = await runner.start(request());
    host.programs[0]?.finish({ code: 0, signal: null });
    expect(await run.done).toMatchObject({ exitCode: 0 });
  });

  it("refuses a run log folder that is a link", async () => {
    const elsewhere = await mkdtemp(join(tmpdir(), "vera-runs-target-"));
    await symlink(elsewhere, join(root, ".vera", "runs"), "junction");
    await expect(runner.start(request())).rejects.toMatchObject({ code: "DENIED" });
    expect(host.processes).toEqual([]);
    expect(await readdir(elsewhere)).toEqual([]);
    await rm(elsewhere, { recursive: true, force: true });
  });

  it("reports a program that cannot start in the result and the log", async () => {
    host.failNext = "ENOENT";
    const run = await runner.start(request());
    const result = await run.done;
    expect(result).toMatchObject({ exitCode: null, error: "ENOENT", stopped: false });
    expect(await readFile(join(root, result.log), "utf8")).toContain("ENOENT");
    expect(runner.get(run.id)).toBeUndefined();
  });
});

describe("background runs", () => {
  it("returns at once and reads output incrementally", async () => {
    const run = await runner.start(request({ background: true }));
    expect(runner.get(run.id)).toBe(run);
    host.programs[0]?.print("one\n");
    expect(run.read()).toEqual({ output: "one\n", truncated: false, running: true });
    host.programs[0]?.print("two\n");
    expect(run.read()).toEqual({ output: "two\n", truncated: false, running: true });
    host.programs[0]?.finish({ code: 0, signal: null });
    await run.done;
    expect(run.read()).toEqual({ output: "", truncated: false, running: false, exitCode: 0 });
  });

  it("refuses a fifth background run in a session with BUSY", async () => {
    const first = await runner.start(request({ background: true }));
    for (let index = 0; index < 3; index++) await runner.start(request({ background: true }));
    await expect(runner.start(request({ background: true }))).rejects.toMatchObject({
      code: "BUSY",
      params: { limit: 4 },
    });
    expect(host.programs).toHaveLength(4);
    await runner.start(request({ sessionId: "s2", background: true }));
    await runner.start(request());
    host.programs[0]?.finish({ code: 0, signal: null });
    await first.done;
    await runner.start(request({ background: true }));
    expect(host.programs).toHaveLength(7);
  });

  it("stops the runs of a session, of a workbench, or all of them", async () => {
    const other = await realpath(await mkdtemp(join(tmpdir(), "vera-runner-b-")));
    const a1 = await runner.start(request({ sessionId: "a", background: true }));
    const a2 = await runner.start(request({ sessionId: "a" }));
    const b1 = await runner.start(request({ sessionId: "b", background: true }));
    const c1 = await runner.start(request({ sessionId: "c", workbench: other, background: true }));
    const d1 = await runner.start(request({ sessionId: "d", workbench: other }));
    await runner.stopSession("a");
    expect((await a1.done).stopped && (await a2.done).stopped).toBe(true);
    expect(b1.read().running && c1.read().running).toBe(true);
    await runner.stopWorkbench(other);
    expect((await c1.done).stopped && (await d1.done).stopped).toBe(true);
    expect(b1.read().running).toBe(true);
    await runner.stopAll();
    expect((await b1.done).stopped).toBe(true);
    await rm(other, { recursive: true, force: true });
  });
});

describe("serial-port guard", () => {
  // REQ-SEC-10e10006
  it.each(["COM3", "/dev/ttyUSB0", "/dev/serial/by-id/usb-probe"])(
    "locks original program arguments behind string launchers: %s",
    async (port) => {
      const run = await runner.start(
        request({
          args: ["run", `"serial" "--port=${port}"`],
          programArgs: [`--port=${port}`],
          background: true,
        }),
      );
      await expect(
        runner.start(
          request({ args: ["run", `"idf.py" "-p" "${port}" "flash"`], programArgs: ["-p", port, "flash"] }),
        ),
      ).rejects.toMatchObject({ code: "BUSY", params: { port, handle: run.id } });
      expect(host.programs).toHaveLength(1);
    },
  );
  it.each([
    [["--port", "COM3"], ["--port=com3"], "COM3", ["--port", "COM4"]],
    [["-p", "\\\\.\\COM12"], ["COM12"], "COM12", ["COM1"]],
    [["/dev/ttyUSB0"], ["--port=/dev/ttyUSB0"], "/dev/ttyUSB0", ["/dev/ttyUSB1"]],
    [["/dev/serial/by-id/usb-x"], ["/dev/serial/by-id/usb-x"], "/dev/serial/by-id/usb-x", ["/dev/ttyACM0"]],
  ])("refuses %j while a background run holds it", async (held, second, port, free) => {
    const monitor = await runner.start(request({ sessionId: "m", background: true, args: held }));
    await expect(runner.start(request({ args: second }))).rejects.toMatchObject({
      code: "BUSY",
      params: { handle: monitor.id, port },
    });
    expect(host.programs).toHaveLength(1);
    await runner.start(request({ args: free }));
    await monitor.stop();
    await runner.start(request({ args: second }));
    expect(host.programs).toHaveLength(3);
  });

  // REQ-SEC-016c9aad: a foreground run holds its port until it ends, against foreground and background runs.
  it("holds a port for an unfinished foreground run", async () => {
    const upload = await runner.start(request({ sessionId: "a", args: ["upload", "--port", "COM3"] }));
    for (const background of [false, true])
      await expect(
        runner.start(request({ sessionId: "b", args: ["capture", "--port=com3"], background })),
      ).rejects.toMatchObject({ code: "BUSY", params: { handle: upload.id, port: "COM3" } });
    expect(host.programs).toHaveLength(1);
    host.programs[0]?.finish({ code: 0, signal: null });
    await upload.done;
    await runner.start(request({ sessionId: "b", args: ["capture", "--port=com3"] }));
    expect(host.programs).toHaveLength(2);
  });

  // REQ-FUNC-868fc8ab: a /dev/serial/by-id link and its device are one port; an unresolvable path stays as written.
  it("compares Linux device paths after resolving their links", async () => {
    const links: Record<string, string> = { "/dev/serial/by-id/usb-Arduino-if00": "/dev/ttyACM0" };
    const resolving = make({
      host,
      clock: { sleep: async () => {} },
      devicePath: (path) => {
        const target = links[path];
        if (target) return target;
        if (path === "/dev/ttyACM0" || path === "/dev/ttyUSB0") return path;
        throw Error("ENOENT");
      },
    });
    const monitor = await resolving.start(
      request({ background: true, args: ["--port", "/dev/serial/by-id/usb-Arduino-if00"] }),
    );
    await expect(resolving.start(request({ args: ["/dev/ttyACM0"] }))).rejects.toMatchObject({
      code: "BUSY",
      params: { handle: monitor.id, port: "/dev/ttyACM0" },
    });
    await resolving.start(request({ background: true, args: ["/dev/ttyUSB9"] }));
    await resolving.start(request({ args: ["/dev/ttyUSB0"] }));
    expect(host.programs).toHaveLength(3);
  });
});

describe("settlement", () => {
  it("spawns nothing when the caller's signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runner.run(request({ signal: controller.signal }));
    expect(result).toMatchObject({ stopped: true, exitCode: null, durationMs: 0 });
    expect(host.processes).toEqual([]);
    expect(await readFile(join(root, result.log), "utf8")).toBe("");
  });

  it("spawns nothing when Stop arrives while the run is being prepared", async () => {
    const starting = runner.start(request({ sessionId: "early" }));
    const stopping = runner.stopSession("early");
    const run = await starting;
    await stopping;
    expect(await run.done).toMatchObject({ stopped: true, exitCode: null });
    expect(host.processes).toEqual([]);
    expect(runner.get(run.id)).toBeUndefined();
  });

  it("forgets a refused run so later stops and limits ignore it", async () => {
    await expect(runner.start(request({ cwd: "..", background: true }))).rejects.toMatchObject({
      code: "DENIED",
    });
    await runner.stopAll();
    for (let index = 0; index < 4; index++) await runner.start(request({ background: true }));
    expect(host.programs).toHaveLength(4);
  });
});

describe("beforeSpawn (REQ-SEC-370f2d9b)", () => {
  it("runs after the log opens and right before spawn; a failure starts nothing", async () => {
    const logs: string[][] = [];
    await expect(
      runner.start(
        request({
          beforeSpawn: async () => {
            logs.push(await readdir(join(root, ".vera/runs")));
            throw { code: "CONFLICT", messageKey: "errors.CONFLICT" };
          },
        }),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(logs[0]?.some((name) => name.endsWith(".log"))).toBe(true);
    expect(host.programs).toHaveLength(0);
    const run = await runner.start(request({ beforeSpawn: async () => {} }));
    expect(host.programs).toHaveLength(1);
    host.programs[0]?.finish({ code: 0, signal: null });
    expect((await run.done).exitCode).toBe(0);
  });

  // C16: a refused run already had a start record; without an end record the Runs tab showed it as interrupted.
  it("records a run refused before its spawn as not started, not interrupted", async () => {
    await expect(
      runner.start(
        request({
          beforeSpawn: async () => {
            throw { code: "CONFLICT", messageKey: "errors.CONFLICT" };
          },
        }),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const [listed] = await runner.list(root);
    expect(listed).toMatchObject({ state: "exited", exitCode: null, error: RUN_NOT_STARTED });
    expect((await runner.log(root, listed?.id ?? "")).text).toContain("did not start");
  });
});

describe("per-drive directories (REQ-SEC-0e45a496)", () => {
  it("never pass =X: variables, so drive-relative paths resolve from the run's cwd or the drive root", () => {
    const host = new FakeHost("win32", { "=C:": "C:/Users/me", "=F:": "F:/x", Path: "C:/bin" });
    const env = programEnvironment(host, []);
    expect(Object.keys(env).filter((name) => name.startsWith("="))).toEqual([]);
  });
});

describe("run records, list, log and stop (spec REQ-DATA-f563074f)", () => {
  const label = { plugin: "echo-tools", program: "echo", args: ["serve", "--port", "COM3"] };
  const now = () => new Date("2026-11-03T10:00:00.000Z");
  const record = async (id: string) =>
    JSON.parse(await readFile(join(root, ".vera", "runs", `${id}.json`), "utf8")) as Record<string, unknown>;

  // REQ-DATA-f563074f
  it("records the plugin, program, agent arguments and start, then the end of each run", async () => {
    runner = make({ host, clock: { sleep: async () => {} }, now });
    const run = await runner.start(request({ label, background: true, executable: "/opt/node" }));
    expect(await record(run.id)).toEqual({
      format: 1,
      id: run.id,
      sessionId: "s1",
      plugin: "echo-tools",
      program: "echo",
      args: ["serve", "--port", "COM3"],
      background: true,
      startedAt: "2026-11-03T10:00:00.000Z",
    });
    host.programs[0]?.finish({ code: 3, signal: null });
    await run.done;
    expect(await record(run.id)).toMatchObject({
      end: "exited",
      exitCode: 3,
      durationMs: expect.any(Number),
    });

    const stopped = await runner.start(request({ label, background: true }));
    await stopped.stop();
    expect(await record(stopped.id)).toMatchObject({ end: "stopped", exitCode: null });

    host.failNext = "ENOENT";
    const failed = await runner.start(request({ label }));
    await failed.done;
    expect(await record(failed.id)).toMatchObject({ end: "exited", exitCode: null, error: "ENOENT" });

    const timed = await runner.start(request({ label, timeoutMs: 10 }));
    await timed.done;
    expect(await record(timed.id)).toMatchObject({ end: "timedOut" });
  });

  // REQ-DATA-f563074f
  it("prunes a run's record together with its log", async () => {
    runner = make({ host, clock: { sleep: async () => {} }, logsKept: 2 });
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const run = await runner.start(request({ label }));
      host.programs.at(-1)?.finish({ code: 0, signal: null });
      await run.done;
      ids.push(run.id);
    }
    await runner.start(request({ label }));
    const names = await readdir(join(root, ".vera", "runs"));
    expect(names.filter((name) => name.startsWith(ids[0] as string))).toEqual([]);
    expect(names).toContain(`${ids[2]}.json`);
  });

  it("prunes multiple batches without deleting active runs or unrelated files", async () => {
    const id = (value: number) => String(value).padStart(26, "0");
    runner = make({ host, clock: { sleep: async () => {} }, logsKept: 2, id: () => id(1) });
    const active = await runner.start(request({ background: true }));
    const folder = join(root, ".vera", "runs");
    const names = Array.from({ length: 12 }, (_, index) => id(index + 2)).flatMap((runId) => [
      `${runId}.log`,
      `${runId}.json`,
    ]);
    await Promise.all([...names, "keep.txt"].map((name) => writeFile(join(folder, name), "")));
    await runner.prune(folder);
    expect((await readdir(folder)).sort()).toEqual(
      [`${active.id}.log`, `${active.id}.json`, ...names.slice(-4), "keep.txt"].sort(),
    );
    expect(active.read().running).toBe(true);
  });

  // REQ-FUNC-dd50ebed REQ-FUNC-ddcd96b8 REQ-FUNC-1e7d6449
  it("reads the host's background, log count and log size limits at each start", async () => {
    const limits = { backgroundPrograms: 2, runLogsKept: 2, runLogBytes: 10 };
    runner = make({
      host,
      clock: { sleep: async () => {} },
      limits: () => ({
        maxBackground: limits.backgroundPrograms,
        logsKept: limits.runLogsKept,
        logBytes: limits.runLogBytes,
      }),
    });
    for (let index = 0; index < 2; index++) await runner.start(request({ background: true }));
    await expect(runner.start(request({ background: true }))).rejects.toMatchObject({
      code: "BUSY",
      params: { limit: 2 },
    });
    limits.backgroundPrograms = 3;
    await runner.start(request({ background: true }));
    // The log stops at the size read when the run started.
    const logged = await runner.start(request({ label }));
    // Whole chunks are written until the one that crosses the size, then the marker.
    for (let chunk = 0; chunk < 4; chunk++) host.programs.at(-1)?.print("x".repeat(8));
    host.programs.at(-1)?.finish({ code: 0, signal: null });
    const result = await logged.done;
    expect(await readFile(join(root, result.log), "utf8")).toMatch(/^x{16}\n\[VERA\] log truncated/);
    // Two run folders are kept once more runs end.
    const ids: string[] = [result.runId];
    for (let i = 0; i < 2; i++) {
      const run = await runner.start(request({ label }));
      host.programs.at(-1)?.finish({ code: 0, signal: null });
      await run.done;
      ids.push(run.id);
    }
    await runner.start(request({ label }));
    const names = await readdir(join(root, ".vera", "runs"));
    expect(names.filter((name) => name.startsWith(ids[0] as string))).toEqual([]);
  });

  // REQ-FUNC-39617f81
  it("lists one workbench's runs newest first, running, ended or interrupted, at most 50", async () => {
    const other = await realpath(await mkdtemp(join(tmpdir(), "vera-runner-other-")));
    await mkdir(join(other, ".vera"));
    runner = make({ host, clock: { sleep: async () => {} }, now });
    const ended = await runner.start(request({ label }));
    host.programs[0]?.finish({ code: 0, signal: null });
    await ended.done;
    const running = await runner.start(request({ label, background: true }));
    await runner.start(request({ label, background: true, workbench: other, sessionId: "s2" }));
    const runs = join(root, ".vera", "runs");
    const interrupted = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
    await writeFile(
      join(runs, `${interrupted}.json`),
      JSON.stringify({
        format: 1,
        id: interrupted,
        sessionId: "s0",
        args: [],
        background: true,
        startedAt: "2026-11-01T00:00:00.000Z",
      }),
    );
    await writeFile(join(runs, "01ARZ3NDEKTSV4RRFFQ69G5FAW.json"), "{not json");
    const listed = await runner.list(root);
    expect(listed.map((run) => [run.id, run.state])).toEqual([
      [running.id, "running"],
      [ended.id, "exited"],
      [interrupted, "interrupted"],
    ]);
    expect(listed[0]).toMatchObject({
      program: "echo",
      args: label.args,
      log: `.vera/runs/${running.id}.log`,
    });
    expect((await runner.list(other)).map((run) => run.sessionId)).toEqual(["s2"]);

    for (let i = 0; i < 55; i++) {
      const id = `01ARZ3NDEKTSV4RRFFQ69G${String(i).padStart(4, "0")}`;
      await writeFile(
        join(runs, `${id}.json`),
        JSON.stringify({
          format: 1,
          id,
          sessionId: "s0",
          args: [],
          background: false,
          startedAt: "2026-11-01T00:00:00.000Z",
          end: "exited",
          exitCode: 0,
          durationMs: 1,
        }),
      );
    }
    expect(await runner.list(root)).toHaveLength(50);
    expect(await runner.list(join(root, "missing"))).toEqual([]);
    await runner.stopAll();
    await rm(other, { recursive: true, force: true });
  });

  // REQ-FUNC-f024d73c
  it("reads the tail of a run log with whether it was truncated and is running", async () => {
    runner = make({ host, clock: { sleep: async () => {} } });
    const run = await runner.start(request({ label, background: true }));
    host.programs[0]?.print("boot\nREADY\n");
    await vi.waitFor(async () =>
      expect(await runner.log(root, run.id)).toEqual({
        id: run.id,
        text: "boot\nREADY\n",
        truncated: false,
        running: true,
      }),
    );
    host.programs[0]?.print("x".repeat(30));
    await run.stop();
    const tail = await runner.log(root, run.id, 16);
    expect(tail).toMatchObject({ truncated: true, running: false });
    expect(tail.text).toHaveLength(16);
    await expect(runner.log(root, "01ARZ3NDEKTSV4RRFFQ69G5FAV")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(runner.log(root, "../secret")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("reads the entire retained log beyond the default tail without following links", async () => {
    runner = make({ host, clock: { sleep: async () => {} } });
    const run = await runner.start(request({ label, background: true }));
    const output = `FIRST\n${"line\n".repeat(250000)}LAST\n`;
    host.programs[0]?.print(output);
    await run.stop();
    expect(await runner.log(root, run.id)).toMatchObject({ truncated: true });
    expect(await runner.log(root, run.id, Number.POSITIVE_INFINITY)).toMatchObject({
      text: output,
      truncated: false,
      running: false,
    });
    await expect(runner.log(root, "../outside", Number.POSITIVE_INFINITY)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  // REQ-FUNC-8c38d223
  it("stops a running run of the workbench and refuses a run that is not running there", async () => {
    const other = await realpath(await mkdtemp(join(tmpdir(), "vera-runner-other-")));
    runner = make({ host, clock: { sleep: async () => {} } });
    const run = await runner.start(request({ label, background: true }));
    await expect(runner.stopRun(other, run.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await runner.stopRun(root, run.id);
    expect(host.signals[0]).toEqual([-100, "SIGTERM"]);
    expect(await record(run.id)).toMatchObject({ end: "stopped" });
    expect((await runner.list(root))[0]?.state).toBe("stopped");
    await expect(runner.stopRun(root, run.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await rm(other, { recursive: true, force: true });
  });
});

describe("review round 1 (spec REQ-DATA-f563074f)", () => {
  // REQ-FUNC-8c38d223: a stop that lands while the record is written before spawn still prevents the spawn.
  it("never spawns a run stopped during its pre-spawn record write", async () => {
    runner = make({ host, clock: { sleep: async () => {} } });
    for (let attempt = 0; attempt < 20; attempt++) {
      const run = await runner.start(
        request({
          background: true,
          beforeSpawn: async () => {
            setImmediate(() => void runner.stopSession("s1"));
          },
        }),
      );
      expect(await run.done).toMatchObject({ stopped: true });
    }
    expect(host.programs).toEqual([]);
  });

  // REQ-FUNC-f024d73c: a truncated tail starts at a line boundary, never inside a line.
  it("starts a truncated log tail after its first line break", async () => {
    runner = make({ host, clock: { sleep: async () => {} } });
    const run = await runner.start(request({ background: true }));
    host.programs[0]?.print("aaaa\nbbbb\ncccc\n");
    await run.stop();
    expect(await runner.log(root, run.id, 7)).toMatchObject({ text: "cccc\n", truncated: true });
    expect(await runner.log(root, run.id)).toMatchObject({ text: "aaaa\nbbbb\ncccc\n", truncated: false });
  });

  it("keeps a log tail inside one long last line, from its first whole character", async () => {
    runner = make({ host, clock: { sleep: async () => {} } });
    const run = await runner.start(request({ background: true }));
    host.programs[0]?.print(`start\n${"é".repeat(10000)}\n`);
    await run.stop();
    const tail = await runner.log(root, run.id, 9002);
    expect(tail.truncated).toBe(true);
    expect(tail.text).toMatch(/^é{4000,}\n/);
    expect(tail.text).not.toContain("�");
  });
});

// REQ-SEC-3856567c
it("refuses an application-data working directory and its alias before spawn", async () => {
  const data = join(root, "data");
  await mkdir(data);
  await symlink(data, join(root, "alias"), process.platform === "win32" ? "junction" : "dir");
  for (const cwd of ["data", "alias"])
    await expect(runner.start(request({ cwd, excludedRoots: [data] }))).rejects.toMatchObject({
      code: "DENIED",
    });
  expect(host.programs).toHaveLength(0);
});
it("rechecks application-data cwd exclusion after asynchronous pre-spawn work", async () => {
  const data = join(root, "data"),
    work = join(root, "work");
  await mkdir(data);
  await mkdir(work);
  await expect(
    runner.start(
      request({
        cwd: "work",
        excludedRoots: [data],
        beforeSpawn: async () => {
          await rm(work, { recursive: true });
          await symlink(data, work, process.platform === "win32" ? "junction" : "dir");
        },
      }),
    ),
  ).rejects.toThrow(/VERA application data/);
  expect(host.programs).toHaveLength(0);
});

describe("diagnostic metadata", () => {
  const records = async (id: string) =>
    JSON.parse(await readFile(join(root, ".vera", "runs", `${id}.json`), "utf8")) as Record<string, unknown>;

  // REQ-DATA-a539f49a
  it("writes the starting tool call and turn into the record, and whether the log reached its limit", async () => {
    runner = make({ host, clock: { sleep: async () => {} }, logBytes: 10 });
    const linked = await runner.start(request({ toolCallId: "call_7", turnId: "01TURN" }));
    host.programs[0]?.print("x".repeat(40));
    host.programs[0]?.finish({ code: 3, signal: null });
    await linked.done;
    expect(await records(linked.id)).toMatchObject({
      toolCallId: "call_7",
      turnId: "01TURN",
      end: "exited",
      exitCode: 3,
      logTruncated: true,
    });
    const plain = await runner.start(request());
    host.programs[1]?.finish({ code: 0, signal: null });
    await plain.done;
    const record = await records(plain.id);
    expect(record).toMatchObject({ logTruncated: false });
    expect(record).not.toHaveProperty("toolCallId");
    expect(record).not.toHaveProperty("turnId");
  });

  // REQ-FUNC-3d74b52d: the observer sees identifiers and outcomes, never arguments or output.
  it("tells its observer about each start and end without arguments or output", async () => {
    const seen: unknown[] = [];
    runner = make({ host, clock: { sleep: async () => {} }, observe: (event) => seen.push(event) });
    const run = await runner.start(
      request({
        toolCallId: "call_1",
        turnId: "t1",
        args: ["--token=abc"],
        label: { plugin: "p", program: "q", args: ["--token=abc"] },
      }),
    );
    host.programs[0]?.print("secret output");
    host.programs[0]?.finish({ code: 2, signal: null });
    await run.done;
    expect(seen).toEqual([
      expect.objectContaining({
        kind: "start",
        runId: run.id,
        toolCallId: "call_1",
        turnId: "t1",
        plugin: "p",
      }),
      expect.objectContaining({
        kind: "end",
        runId: run.id,
        exitCode: 2,
        end: "exited",
        outputChars: 13,
        logKept: true,
      }),
    ]);
    expect(JSON.stringify(seen)).not.toContain("abc");
    expect(JSON.stringify(seen)).not.toContain("secret output");
  });

  it("reports a start before the end of a run stopped before it spawned", async () => {
    const seen: string[] = [];
    runner = make({ host, clock: { sleep: async () => {} }, observe: (event) => seen.push(event.kind) });
    const controller = new AbortController();
    controller.abort();
    await runner.run(request({ signal: controller.signal }));
    expect(seen).toEqual(["start", "end"]);
  });

  // REQ-DATA-a539f49a REQ-FUNC-3d74b52d: a HIL plan hold names its call and turn and is observed like a run.
  it("links and observes a plan hold", async () => {
    const seen: unknown[] = [];
    runner = make({ host, clock: { sleep: async () => {} }, observe: (event) => seen.push(event) });
    const plan = await runner.hold({
      sessionId: "s1",
      workbench: root,
      claims: [],
      label: { plugin: "hil-testing", program: "hil", args: ["run", "plan.json"] },
      toolCallId: "call_plan",
      turnId: "t_plan",
      onStop: () => {},
    });
    await plan.finish({ exitCode: 1 });
    expect(await records(plan.id)).toMatchObject({
      toolCallId: "call_plan",
      turnId: "t_plan",
      exitCode: 1,
      end: "exited",
    });
    expect(seen).toEqual([
      expect.objectContaining({
        kind: "start",
        runId: plan.id,
        toolCallId: "call_plan",
        plugin: "hil-testing",
      }),
      expect.objectContaining({ kind: "end", runId: plan.id, exitCode: 1, end: "exited" }),
    ]);
  });

  it("ignores an observer that throws", async () => {
    runner = make({
      host,
      clock: { sleep: async () => {} },
      observe: () => {
        throw Error("broken");
      },
    });
    const run = await runner.start(request());
    host.programs[0]?.finish({ code: 0, signal: null });
    expect(await run.done).toMatchObject({ exitCode: 0 });
  });

  // REQ-DATA-4b201b44
  it("reduces only a successful run's log, and only when its workbench keeps no successful output", async () => {
    let keep = false;
    runner = make({ host, clock: { sleep: async () => {} }, keepLog: () => keep });
    const finished = async (exit: { code: number | null; signal: string | null }, timeout = false) => {
      const run = await runner.start(request(timeout ? { timeoutMs: 1 } : {}));
      const program = host.programs.at(-1);
      program?.print("built firmware.elf\n");
      if (timeout) await new Promise((resolve) => setTimeout(resolve, 20));
      program?.finish(exit);
      const result = await run.done;
      return { result, log: await readFile(join(root, result.log), "utf8"), record: await records(run.id) };
    };
    const success = await finished({ code: 0, signal: null });
    expect(success.log).toBe(RUN_LOG_NOT_KEPT);
    expect(success.record).toMatchObject({ exitCode: 0, logKept: false });
    expect(success.result.output).toBe("built firmware.elf\n");
    const failure = await finished({ code: 3, signal: null });
    expect(failure.log).toBe("built firmware.elf\n");
    expect(failure.record).not.toHaveProperty("logKept");
    const timedOut = await finished({ code: 0, signal: null }, true);
    expect(timedOut.result.timedOut).toBe(true);
    expect(timedOut.log).toContain("built firmware.elf");
    keep = true;
    const kept = await finished({ code: 0, signal: null });
    expect(kept.log).toBe("built firmware.elf\n");
  });

  it("does not point a long successful output to a log that is not kept", async () => {
    let keep = false;
    runner = make({ host, clock: { sleep: async () => {} }, keepLog: () => keep });
    const finished = async () => {
      const run = await runner.start(request());
      host.programs.at(-1)?.print("x".repeat(30_000));
      host.programs.at(-1)?.finish({ code: 0, signal: null });
      return run.done;
    };
    const reduced = await finished();
    expect(reduced.truncated).toBe(true);
    expect(reduced.output).not.toContain("the log has all of them");
    expect(reduced.output).toMatch(
      /\[\d+ characters omitted here; the log of this successful run was not kept\]/,
    );
    keep = true;
    expect((await finished()).output).toContain("characters omitted here; the log has all of them]");
  });

  it("keeps the log when the keep decision throws", async () => {
    runner = make({
      host,
      clock: { sleep: async () => {} },
      keepLog: () => {
        throw Error("settings unavailable");
      },
    });
    const run = await runner.start(request());
    host.programs[0]?.print("ok\n");
    host.programs[0]?.finish({ code: 0, signal: null });
    const result = await run.done;
    expect(await readFile(join(root, result.log), "utf8")).toBe("ok\n");
  });
});

it("passes proxy and SDK location variables on to a plugin program, and still no credential", () => {
  const env = programEnvironment(
    new FakeHost("linux", {
      PATH: "/usr/bin",
      https_proxy: "http://proxy:8080",
      NO_PROXY: "localhost",
      JAVA_HOME: "/opt/java",
      ZEPHYR_BASE: "/opt/zephyr",
      GH_TOKEN: "secret",
    }),
    [],
  );
  expect(env).toMatchObject({
    https_proxy: "http://proxy:8080",
    NO_PROXY: "localhost",
    JAVA_HOME: "/opt/java",
    ZEPHYR_BASE: "/opt/zephyr",
  });
  expect(env).not.toHaveProperty("GH_TOKEN");
});
