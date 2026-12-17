import { spawn } from "node:child_process";
import { once } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { ProcessHost, ProcessSpawnOptions } from "../ports.js";
import { NodeProcessHost } from "./node-process-host.js";
import { killProcessTree, processStartTime } from "./process-tree.js";

function fakeHost(platform: string, env: Record<string, string> = {}) {
  const spawns: { executable: string; args: readonly string[]; options: ProcessSpawnOptions }[] = [];
  const signals: [number, string][] = [];
  const host: ProcessHost = {
    platform,
    env,
    spawn(executable, args, options) {
      spawns.push({ executable, args, options });
      return { pid: 99, exit: Promise.resolve({ code: 0, signal: null }) };
    },
    signal(pid, signal) {
      signals.push([pid, signal]);
      return true;
    },
  };
  return { host, spawns, signals };
}

function manualClock() {
  const waits: { ms: number; release: () => void }[] = [];
  return {
    waits,
    sleep: (ms: number) => new Promise<void>((release) => waits.push({ ms, release })),
  };
}

describe("killProcessTree", () => {
  it("runs System32 tree termination with a late-child sweep on Windows", async () => {
    const { host, spawns, signals } = fakeHost("win32", { SYSTEMROOT: "D:\\Win" });
    expect(await killProcessTree(host, 4242, manualClock())).toBe(true);
    expect(spawns).toHaveLength(1);
    expect(spawns[0]?.executable).toBe("D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    const script = Buffer.from(spawns[0]?.args[3] ?? "", "base64").toString("utf16le");
    expect(script).toContain("$targetPid = 4242");
    expect(script).toContain("& 'D:\\Win\\System32\\taskkill.exe' /T /F /PID $targetPid");
    expect(script).toContain("Get-CimInstance Win32_Process");
    expect(spawns[0]?.options.group).toBe(false);
    expect(signals).toEqual([]);
  });

  it.skipIf(process.platform !== "win32").each(["taskkill", "late-child sweep"])(
    "confirms a parent and child stopped in ConstrainedLanguage using %s",
    async (termination) => {
      const host = new NodeProcessHost((executable, args, options) => {
        let script = Buffer.from(args[3] ?? "", "base64").toString("utf16le");
        // Simulate taskkill missing a child in its snapshot. The sweep still runs against real processes.
        if (termination === "late-child sweep") script = script.replaceAll(" /T /F /PID ", " /F /PID ");
        const constrained = '$ExecutionContext.SessionState.LanguageMode = "ConstrainedLanguage"\n';
        return spawn(
          executable,
          [...args.slice(0, 3), Buffer.from(constrained + script, "utf16le").toString("base64")],
          options,
        );
      });
      const parent = spawn(
        process.execPath,
        [
          "-e",
          "const { spawn } = require('node:child_process');" +
            "const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });" +
            "child.once('spawn', () => process.stdout.write(String(child.pid)));",
        ],
        { stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
      );
      let childPid: number | undefined;
      try {
        const [data] = await once(parent.stdout, "data");
        const pid = Number(String(data));
        expect(pid).toBeGreaterThan(0);
        childPid = pid;
        if (parent.pid === undefined) throw Error("The fixture parent did not start.");
        const exited = once(parent, "exit");
        expect(process.kill(pid, 0)).toBe(true);

        expect(await killProcessTree(host, parent.pid, manualClock())).toBe(true);
        await exited;
        expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
        childPid = undefined;
      } finally {
        if (childPid) host.signal(childPid, "SIGKILL");
        if (parent.exitCode === null && parent.signalCode === null) parent.kill();
      }
    },
    30000,
  );

  it("stops waiting for a Windows tree termination that hangs, then runs taskkill directly", async () => {
    const { host } = fakeHost("win32", { SystemRoot: "D:\\Win" });
    const terminate = vi.fn();
    const spawned: string[] = [];
    let taskkillCode = 0;
    host.spawn = (executable, args) => {
      spawned.push(executable);
      if (executable.endsWith("powershell.exe")) return { pid: 99, exit: new Promise(() => {}), terminate };
      expect(args).toEqual(["/T", "/F", "/PID", "4242"]);
      return { pid: 100, exit: Promise.resolve({ code: taskkillCode, signal: null }) };
    };
    vi.useFakeTimers();
    try {
      let settled = false;
      const killing = killProcessTree(host, 4242, manualClock()).then((confirmed) => {
        settled = true;
        return confirmed;
      });
      await vi.advanceTimersByTimeAsync(19_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await killing).toBe(true);
      expect(terminate).toHaveBeenCalledTimes(1);
      expect(spawned).toEqual([
        "D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        "D:\\Win\\System32\\taskkill.exe",
      ]);
      // A taskkill that fails leaves the stop unconfirmed.
      taskkillCode = 128;
      const failing = killProcessTree(host, 4242, manualClock());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await failing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs taskkill directly when PowerShell cannot start", async () => {
    const { host } = fakeHost("win32", { SystemRoot: "D:\\Win" });
    const spawned: string[] = [];
    host.spawn = (executable) => {
      spawned.push(executable);
      return executable.endsWith("powershell.exe")
        ? { pid: undefined, exit: Promise.resolve({ code: null, signal: null, error: "EACCES" }) }
        : { pid: 100, exit: Promise.resolve({ code: 0, signal: null }) };
    };
    expect(await killProcessTree(host, 4242, manualClock())).toBe(true);
    expect(spawned.at(-1)).toBe("D:\\Win\\System32\\taskkill.exe");
  });

  it("bounds every CIM query in the Windows helper", () => {
    const { host, spawns } = fakeHost("win32");
    void killProcessTree(host, 4242, manualClock());
    const script = Buffer.from(spawns[0]?.args[3] ?? "", "base64").toString("utf16le");
    expect(script.match(/Get-CimInstance Win32_Process(?! -OperationTimeoutSec 5)/g)).toBeNull();
  });

  it("sends SIGTERM to the Linux process group, then SIGKILL after the 3 s grace", async () => {
    const { host, spawns, signals } = fakeHost("linux");
    const clock = manualClock();
    const killing = killProcessTree(host, 4242, clock);
    await Promise.resolve();
    expect(signals).toEqual([[-4242, "SIGTERM"]]);
    expect(clock.waits.map((wait) => wait.ms)).toEqual([3000]);
    clock.waits[0]?.release();
    await killing;
    expect(signals).toEqual([
      [-4242, "SIGTERM"],
      [-4242, "SIGKILL"],
    ]);
    expect(spawns).toEqual([]);
  });

  it("skips the grace when the Linux group no longer exists", async () => {
    const { host, signals } = fakeHost("linux");
    host.signal = (pid, signal) => {
      signals.push([pid, signal]);
      return false;
    };
    const clock = manualClock();
    await killProcessTree(host, 7, clock);
    expect(signals).toEqual([[-7, "SIGTERM"]]);
    expect(clock.waits).toEqual([]);
  });
});

// C15: a lease compares its holder's start with the start of the process now using that id.
describe("processStartTime", () => {
  it("dates this process from the system's own process list", { timeout: 15_000 }, async () => {
    const host = new NodeProcessHost(spawn as never);
    const started = await processStartTime(host, process.pid);
    expect(started).toBeDefined();
    expect(Math.abs((started ?? 0) - (Date.now() - process.uptime() * 1000))).toBeLessThan(10_000);
  });

  it("answers undefined when the system cannot date the process", async () => {
    const failing = (code: number, out: string) => {
      const { host } = fakeHost("linux");
      host.spawn = (_executable, _args, options) => {
        options.output("stdout", new TextEncoder().encode(out));
        return { pid: 5, exit: Promise.resolve({ code, signal: null }) };
      };
      return host;
    };
    expect(await processStartTime(failing(1, ""), 4242)).toBeUndefined();
    expect(await processStartTime(failing(0, "not a number"), 4242)).toBeUndefined();
    expect(await processStartTime(failing(0, " 30\n"), 4242, () => 100_000)).toBe(70_000);
    expect(await processStartTime(failing(0, "1"), 0)).toBeUndefined();
  });
});
