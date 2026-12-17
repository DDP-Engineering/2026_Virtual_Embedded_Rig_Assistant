import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type LabResource, labRegistrySchema, labResourceKeys } from "@vera/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeHost, type FakeProcess } from "./fake-process-host.test-support.js";
import { type LeaseClaim, ResourceLeases } from "./leases.js";
import { ProgramRunner, type RunRequest, serialPorts, volumeKeys } from "./runner.js";

let root = "";
let leaseFolder = "";
let host: FakeHost;
let leases: ResourceLeases;
let runner: ProgramRunner;
const runners: ProgramRunner[] = [];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw Error("timed out waiting");
    await wait(5);
  }
}

const claim = (fields: Partial<LeaseClaim> = {}): LeaseClaim => ({
  kind: "visa",
  alias: "psu",
  resource: "USB0::0x1AB1::0x0E11::DP8C1::INSTR",
  keys: ["usb:1ab1:0e11:dp8c1", "serial-number:dp8c1"],
  actuates: true,
  ...fields,
});
const request = (overrides: Partial<RunRequest> = {}): RunRequest => ({
  sessionId: "s1",
  workbench: root,
  executable: "/opt/uv",
  args: ["run", "scpi.py", "output", "--instrument", "psu"],
  lease: {
    claims: [claim()],
    graceMs: 40,
    cleanup: {
      args: ["run", "scpi.py", "close", "--instrument", "psu"],
      shown: ["close", "--instrument", "psu"],
      timeoutMs: 80,
    },
  },
  ...overrides,
});
function make(options: Partial<ConstructorParameters<typeof ProgramRunner>[0]> = {}) {
  const created = new ProgramRunner({ host, clock: { sleep: async () => {} }, leases, ...options });
  runners.push(created);
  return created;
}
/** What the scpi helper writes to its control folder. */
async function report(process: FakeProcess, phase: string, physical: string) {
  const folder = process.options.env.VERA_RUN_CONTROL as string;
  await writeFile(join(folder, "state.json"), JSON.stringify({ format: 1, phase, physical }));
}
const program = (index = 0) => host.programs[index] as FakeProcess;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "vera-runner-leases-")));
  await mkdir(join(root, ".vera"));
  leaseFolder = join(root, "leases");
  host = new FakeHost();
  leases = new ResourceLeases({ root: leaseFolder, app: "test", pid: 4242, alive: () => true });
  runner = make();
});
afterEach(async () => {
  for (const created of runners.splice(0)) {
    for (const process of host.programs) process.finish({ code: 0, signal: null });
    await created.stopAll();
  }
  await rm(root, { recursive: true, force: true });
});

describe("resource leases in one runner", () => {
  it("refuses a second holder through any alias or session before spawning", async () => {
    const run = await runner.start(request({ background: true }));
    const attempts = [
      request({ sessionId: "s2" }),
      request({
        lease: {
          claims: [claim({ alias: "psu-lan", keys: ["tcpip:10.0.0.5", "serial-number:dp8c1"] })],
          graceMs: 40,
        },
      }),
      request({ lease: { claims: [claim({ actuates: false })], graceMs: 40 } }),
    ];
    for (const attempt of attempts)
      await expect(runner.start(attempt)).rejects.toMatchObject({
        code: "BUSY",
        params: { handle: run.id, resource: expect.stringMatching(/^psu/) },
      });
    expect(host.programs).toHaveLength(1);
    const other = await runner.start(
      request({ lease: { claims: [claim({ alias: "dmm", keys: ["usb:2a8d:1301:my1"] })], graceMs: 40 } }),
    );
    expect(host.programs).toHaveLength(2);
    program(1).finish({ code: 0, signal: null });
    await other.done;
  });

  it("makes serial-port runs and ASRL instruments exclude each other", async () => {
    const serial = await runner.start(
      request({ lease: undefined, args: ["capture", "--port", "COM3"], background: true }),
    );
    const asrl = request({
      lease: { claims: [claim({ alias: "meter", keys: ["serial:COM3"] })], graceMs: 40 },
    });
    await expect(runner.start(asrl)).rejects.toMatchObject({
      code: "BUSY",
      params: { handle: serial.id, resource: "meter" },
    });
    program(0).finish({ code: 0, signal: null });
    await serial.done;
    const instrument = await runner.start({ ...asrl, background: true });
    await expect(
      runner.start(request({ lease: undefined, args: ["capture", "--port=com3"] })),
    ).rejects.toMatchObject({
      code: "BUSY",
      params: { handle: instrument.id, port: "COM3" },
    });
  });

  it("reads serial ports inside sigrok driver specifications", () => {
    expect(serialPorts(["--driver", "scpi-pps:conn=COM7:serialcomm=9600/8n1"])).toEqual(["COM7"]);
    expect(serialPorts(["-d", "korad-kaxxxxp:conn=/dev/ttyACM0"])).toEqual(["/dev/ttyACM0"]);
    expect(serialPorts(["--driver=rigol-ds:conn=tcp-raw/10.0.0.5/5555"])).toEqual([]);
  });

  it("refuses a lease when the runner has no lease registry", async () => {
    const bare = make({ leases: undefined });
    await expect(bare.start(request())).rejects.toMatchObject({
      code: "DENIED",
      params: { reason: "leases" },
    });
    expect(host.programs).toHaveLength(0);
  });
});

describe("resource leases across runners", () => {
  it("refuses a key that another process's runner holds", async () => {
    const cliLeases = new ResourceLeases({ root: leaseFolder, app: "cli", pid: 777, alive: () => true });
    const cli = make({ leases: cliLeases });
    const run = await runner.start(request({ background: true }));
    await expect(cli.start(request({ sessionId: "cli" }))).rejects.toMatchObject({
      code: "BUSY",
      params: { resource: "psu", holder: "process 4242" },
    });
    await report(program(), "released", "confirmed");
    program().finish({ code: 0, signal: null });
    await run.done;
    const next = await cli.start(request({ sessionId: "cli" }));
    await report(program(1), "released", "confirmed");
    program(1).finish({ code: 0, signal: null });
    await next.done;
  });
});

describe("serial-port leases across runners", () => {
  // REQ-FUNC-b9a25608: a port named in argv is claimed as kind serial, key serial:<port>, in every VERA process.
  const leaseFiles = async () =>
    existsSync(leaseFolder) ? (await readdir(leaseFolder)).filter((name) => name.endsWith(".lease")) : [];
  const portRun = (args: string[], overrides: Partial<RunRequest> = {}) =>
    request({ lease: undefined, args, ...overrides });

  it("refuses a port that another process's run names, whatever the plugin's argument form", async () => {
    const cli = make({
      leases: new ResourceLeases({ root: leaseFolder, app: "cli", pid: 777, alive: () => true }),
    });
    const upload = await runner.start(
      portRun(["upload", "--build", "b/result.json", "--port", "COM5", "--identity", "usb:2341:0043:1"], {
        background: true,
      }),
    );
    const files = await leaseFiles();
    expect(files).toHaveLength(1);
    const lease = JSON.parse(await readFile(join(leaseFolder, files[0] as string), "utf8"));
    expect(lease).toMatchObject({
      key: "serial:COM5",
      kind: "serial",
      alias: "COM5",
      actuates: false,
      pid: 4242,
    });
    for (const args of [
      ["run-file", "--port", "com5", "--identity", "usb:2e8a:0005:e661", "--source", "t.py"],
      ["capture", "--port=\\\\.\\COM5"],
    ])
      await expect(cli.start(portRun(args, { sessionId: "cli" }))).rejects.toMatchObject({
        code: "BUSY",
        params: { resource: "COM5", holder: "process 4242" },
      });
    expect(host.programs).toHaveLength(1);
    program().finish({ code: 0, signal: null });
    await upload.done;
    expect(await leaseFiles()).toEqual([]);
    const next = await cli.start(portRun(["capture", "--port", "COM5"], { sessionId: "cli" }));
    expect(host.programs).toHaveLength(2);
    program(1).finish({ code: 0, signal: null });
    expect(await next.done).toMatchObject({ exitCode: 0 });
    expect(await leaseFiles()).toEqual([]);
  });

  it("replaces the port lease of a process that no longer runs without recording a state", async () => {
    const lost = await runner.start(portRun(["capture", "--port", "/dev/ttyACM0"], { background: true }));
    const cli = make({
      leases: new ResourceLeases({ root: leaseFolder, app: "cli", pid: 777, alive: (pid) => pid !== 4242 }),
    });
    const next = await cli.start(portRun(["capture", "--port", "/dev/ttyACM0"], { sessionId: "cli" }));
    expect(host.programs).toHaveLength(2);
    expect((await readdir(leaseFolder)).filter((name) => name.endsWith(".state"))).toEqual([]);
    program(1).finish({ code: 0, signal: null });
    await next.done;
    program(0).finish({ code: 0, signal: null });
    await lost.done;
  });

  it("takes no lease for a run without a serial port, and one per port beside a run's registry claims", async () => {
    const plain = await runner.start(portRun(["ports"], { background: true }));
    expect(await leaseFiles()).toEqual([]);
    program().finish({ code: 0, signal: null });
    await plain.done;
    const both = await runner.start(
      request({ args: ["run", "scpi.py", "read", "--instrument", "psu", "--port", "COM9"] }),
    );
    expect(await leaseFiles()).toHaveLength(3);
    await report(program(1), "released", "confirmed");
    program(1).finish({ code: 0, signal: null });
    await both.done;
    expect(await leaseFiles()).toEqual([]);
  });

  it("keeps the in-process guard alone when the runner has no lease registry", async () => {
    const bare = make({ leases: undefined });
    const run = await bare.start(portRun(["capture", "--port", "COM4"]));
    expect(await leaseFiles()).toEqual([]);
    program().finish({ code: 0, signal: null });
    await run.done;
  });
});

describe("volume leases", () => {
  // REQ-FUNC-96c2f1de: a volume named with --volume is claimed as kind volume, key volume:<volume>, in every process.
  const leaseFiles = async () =>
    existsSync(leaseFolder) ? (await readdir(leaseFolder)).filter((name) => name.endsWith(".lease")) : [];
  const volumeRun = (args: string[], overrides: Partial<RunRequest> = {}) =>
    request({ lease: undefined, args, ...overrides });

  it("normalizes the volumes an argument list names", () => {
    expect(volumeKeys(["deploy", "--volume", "e:\\", "--identity", "k"])).toEqual(["volume:E:"]);
    expect(volumeKeys(["deploy", "--volume=E:"])).toEqual(["volume:E:"]);
    expect(volumeKeys(["deploy", "--volume", "f:/"])).toEqual(["volume:F:"]);
    expect(volumeKeys(["deploy", "--volume", "/media/u/CIRCUITPY/"], (path) => path)).toEqual([
      "volume:/media/u/CIRCUITPY",
    ]);
    expect(volumeKeys(["deploy", "--volume", "/run/media/CIRCUITPY"], () => "/media/real/CIRCUITPY")).toEqual(
      ["volume:/media/real/CIRCUITPY"],
    );
    expect(
      volumeKeys(["deploy", "--volume", "/missing/CIRCUITPY"], () => {
        throw Error("ENOENT");
      }),
    ).toEqual(["volume:/missing/CIRCUITPY"]);
    expect(volumeKeys(["devices", "E:", "--identity", "--volume"])).toEqual([]);
  });

  it("refuses a volume that a run of this or another process names until that run settles", async () => {
    const cli = make({
      leases: new ResourceLeases({ root: leaseFolder, app: "cli", pid: 777, alive: () => true }),
    });
    const deploy = await runner.start(
      volumeRun(["deploy", "--volume", "e:\\", "--identity", "usb:239a:80f4:e661"], { background: true }),
    );
    const files = await leaseFiles();
    expect(files).toHaveLength(1);
    const lease = JSON.parse(await readFile(join(leaseFolder, files[0] as string), "utf8"));
    expect(lease).toMatchObject({
      key: "volume:E:",
      kind: "volume",
      alias: "e:\\",
      actuates: false,
      pid: 4242,
    });
    await expect(
      runner.start(volumeRun(["identify", "--volume", "E:"], { sessionId: "s2" })),
    ).rejects.toMatchObject({ code: "BUSY", params: { handle: deploy.id, resource: "E:" } });
    await expect(cli.start(volumeRun(["deploy", "--volume=E:"], { sessionId: "cli" }))).rejects.toMatchObject(
      {
        code: "BUSY",
        params: { resource: "E:", holder: "process 4242" },
      },
    );
    expect(host.programs).toHaveLength(1);
    program().finish({ code: 0, signal: null });
    await deploy.done;
    expect(await leaseFiles()).toEqual([]);
    const next = await cli.start(volumeRun(["deploy", "--volume", "E:"], { sessionId: "cli" }));
    program(1).finish({ code: 0, signal: null });
    expect(await next.done).toMatchObject({ exitCode: 0 });
    expect(await leaseFiles()).toEqual([]);
  });

  it("claims a volume and a serial port of one run side by side", async () => {
    const run = await runner.start(
      volumeRun(["deploy", "--volume", "E:", "--capture", "5", "--port", "COM7"], { background: true }),
    );
    expect(await leaseFiles()).toHaveLength(2);
    await expect(
      runner.start(volumeRun(["capture-output", "--port", "COM7"], { sessionId: "s2" })),
    ).rejects.toMatchObject({ code: "BUSY" });
    program().finish({ code: 0, signal: null });
    await run.done;
    expect(await leaseFiles()).toEqual([]);
  });
});

describe("supervised stop and cleanup", () => {
  it("asks the program to stop and does not kill it when it exits within the grace period", async () => {
    const run = await runner.start(request({ background: true }));
    const control = program().options.env.VERA_RUN_CONTROL as string;
    expect(control.startsWith(leaseFolder)).toBe(true);
    const stopping = run.stop();
    await until(() => existsSync(join(control, "stop")));
    expect(host.signals).toEqual([]);
    await report(program(), "released", "confirmed");
    program().finish({ code: 0, signal: null });
    const result = await stopping;
    expect(result).toMatchObject({ stopped: true, physical: "confirmed", cleanup: "none" });
    expect(host.signals).toEqual([]);
    expect(host.programs).toHaveLength(1);
    expect(existsSync(control)).toBe(false);
    expect((await readdir(leaseFolder)).filter((name) => name.endsWith(".lease"))).toEqual([]);
  });

  it("kills a program that stays past the grace period, then runs the declared cleanup once", async () => {
    const run = await runner.start(request({ background: true }));
    const result = run.stop();
    await until(() => host.signals.length > 0);
    expect(host.signals[0]).toEqual([-(program().pid as number), "SIGTERM"]);
    await until(() => host.programs.length === 2);
    const cleanup = program(1);
    expect(cleanup.args).toEqual(["run", "scpi.py", "close", "--instrument", "psu"]);
    expect(cleanup.options.env.VERA_CLEANUP_OF).toBe(run.id);
    await report(cleanup, "released", "confirmed");
    cleanup.print("all outputs off\n");
    cleanup.finish({ code: 0, signal: null });
    expect(await result).toMatchObject({ stopped: true, physical: "confirmed", cleanup: "separate" });
    const log = await readFile(join(root, ".vera", "runs", `${run.id}.log`), "utf8");
    expect(log).toContain("[VERA] Cleanup: close --instrument psu");
    expect(log).toContain("all outputs off");
    expect(log).toContain("[VERA] Physical state: confirmed");
  });

  it("treats a timeout like Stop: stop request, grace, kill and cleanup", async () => {
    const run = await runner.start(request({ timeoutMs: 20 }));
    const control = program().options.env.VERA_RUN_CONTROL as string;
    await until(() => existsSync(join(control, "stop")));
    expect(readFileSync(join(control, "stop"), "utf8")).toBe("timedOut");
    await until(() => host.signals.length > 0);
    await until(() => host.programs.length === 2);
    await report(program(1), "released", "confirmed");
    program(1).finish({ code: 0, signal: null });
    expect(await run.done).toMatchObject({ timedOut: true, physical: "confirmed", cleanup: "separate" });
  });

  it("reports the physical state to a background run's final read", async () => {
    const run = await runner.start(request({ background: true }));
    await report(program(), "released", "confirmed");
    program().finish({ code: 0, signal: null });
    await run.done;
    expect(run.read()).toMatchObject({ running: false, exitCode: 0, physical: "confirmed", cleanup: "none" });
  });

  // C15: a descendant that still held the pipes kept running after the run ended and its leases were released.
  it("stops the process group a program left running before releasing its leases", async () => {
    const run = await runner.start(request());
    await report(program(), "released", "confirmed");
    program().finish({ code: 0, signal: null, orphaned: true });
    expect(await run.done).toMatchObject({ exitCode: 0, physical: "confirmed" });
    expect(host.signals).toContainEqual([-(program().pid as number), "SIGTERM"]);
    const log = await readFile(join(root, ".vera", "runs", `${run.id}.log`), "utf8");
    expect(log).toContain("still running; VERA stopped them.");
  });

  it("leaves a process started by a run without leases running, as a server started on purpose", async () => {
    const run = await runner.start(request({ lease: undefined, args: ["serve"] }));
    program().finish({ code: 0, signal: null, orphaned: true });
    await run.done;
    expect(host.signals).toEqual([]);
  });

  it("records unknown on Windows when a program exits with processes it started still running", async () => {
    const windows = new FakeHost("win32", { SystemRoot: "C:\\Windows" });
    host = windows;
    const run = await make().start(request());
    await report(program(), "released", "confirmed");
    program().finish({ code: 0, signal: null, orphaned: true });
    expect(await run.done).toMatchObject({ exitCode: 0, physical: "unknown" });
    const next = await make().start(request());
    expect(JSON.parse(program(1).options.env.VERA_RESOURCE_STATE as string)).toEqual({
      psu: expect.objectContaining({ state: "unknown", runId: run.id, reason: "descendants-running" }),
    });
    await report(program(1), "released", "confirmed");
    program(1).finish({ code: 0, signal: null });
    await next.done;
  });

  it("cleans up after a crash and records unknown when the cleanup cannot confirm", async () => {
    const run = await runner.start(request());
    program().finish({ code: 3, signal: null });
    await until(() => host.programs.length === 2);
    // The cleanup hangs: it is killed at its timeout.
    const result = await run.done;
    expect(result).toMatchObject({ exitCode: 3, physical: "unknown", cleanup: "failed" });
    expect(host.signals.some(([pid]) => pid === -(program(1).pid as number))).toBe(true);
    const next = await runner.start(request());
    expect(JSON.parse(program(2).options.env.VERA_RESOURCE_STATE as string)).toEqual({
      psu: expect.objectContaining({ state: "unknown", runId: run.id, reason: "cleanup-failed" }),
    });
    await report(program(2), "released", "confirmed");
    program(2).finish({ code: 0, signal: null });
    expect(await next.done).toMatchObject({ physical: "confirmed" });
    const after = await runner.start(request());
    expect(program(3).options.env.VERA_RESOURCE_STATE).toBeUndefined();
    await report(program(3), "released", "confirmed");
    program(3).finish({ code: 0, signal: null });
    await after.done;
  });

  it("needs no cleanup for a read-only run or a run that never started", async () => {
    const read = await runner.start(
      request({
        lease: {
          claims: [claim({ actuates: false })],
          graceMs: 20,
          cleanup: { args: ["close"], timeoutMs: 50 },
        },
      }),
    );
    program().finish({ code: 3, signal: null });
    expect(await read.done).toMatchObject({ physical: "unchanged", cleanup: "none" });
    expect(host.programs).toHaveLength(1);
    const controller = new AbortController();
    controller.abort();
    const never = await runner.run(request({ signal: controller.signal }));
    expect(never).toMatchObject({ stopped: true, physical: "unchanged", cleanup: "none" });
    expect(host.programs).toHaveLength(1);
  });

  it("reports unknown without a cleanup declaration and a run that reports it", async () => {
    const run = await runner.start(request({ lease: { claims: [claim()], graceMs: 20 } }));
    await report(program(), "released", "unknown");
    program().finish({ code: 3, signal: null });
    expect(await run.done).toMatchObject({ physical: "unknown", cleanup: "failed" });
  });
});

describe("plan holds and their child runs", () => {
  const planClaims = (): LeaseClaim[] => [
    claim(),
    { kind: "serial", alias: "COM5", resource: "COM5", keys: ["serial:COM5"], actuates: true },
  ];
  const hold = (target = runner, fields: Partial<Parameters<ProgramRunner["hold"]>[0]> = {}) =>
    target.hold({
      sessionId: "s1",
      workbench: root,
      claims: planClaims(),
      label: { plugin: "hil-testing", program: "hil", args: ["run", "hil/plan.json"] },
      onStop: () => {},
      ...fields,
    });

  it("lets child runs use the plan's resources and refuses everyone else", async () => {
    const plan = await hold();
    const leaseFiles = (await readdir(leaseFolder)).filter((name) => name.endsWith(".lease"));
    expect(leaseFiles).toHaveLength(3);
    // A child naming the instrument and the port starts: its claim borrows the plan's lease files.
    const child = await runner.start(
      request({ parent: plan.id, args: ["run", "scpi.py", "output", "--instrument", "psu", "COM5"] }),
    );
    expect(host.programs).toHaveLength(1);
    // The same resources outside the plan: another session, a run without the parent, a second plan.
    await expect(runner.start(request({ sessionId: "s2" }))).rejects.toMatchObject({ code: "BUSY" });
    await expect(
      runner.start({
        sessionId: "s1",
        workbench: root,
        executable: "/x",
        args: ["capture", "--port", "COM5"],
      }),
    ).rejects.toMatchObject({ code: "BUSY", params: { port: "COM5" } });
    await expect(hold(runner, { sessionId: "s2" })).rejects.toMatchObject({ code: "BUSY" });
    // Another VERA process (second runner, same lease folder) gets BUSY from the lease files.
    const other = make({
      leases: new ResourceLeases({ root: leaseFolder, app: "cli", pid: 777, alive: () => true }),
    });
    await expect(
      other.hold({ sessionId: "s9", workbench: root, claims: planClaims(), onStop: () => {} }),
    ).rejects.toMatchObject({
      code: "BUSY",
    });
    program().finish({ code: 0, signal: null });
    await report(program(), "released", "confirmed");
    await child.done;
    // The child's end never releases the plan's leases.
    expect((await readdir(leaseFolder)).filter((name) => name.endsWith(".lease"))).toHaveLength(3);
    const result = await plan.finish({ exitCode: 0 });
    expect(result.exitCode).toBe(0);
    expect((await readdir(leaseFolder)).filter((name) => name.endsWith(".lease"))).toHaveLength(0);
    const record = JSON.parse(await readFile(join(root, ".vera", "runs", `${plan.id}.json`), "utf8"));
    expect(record).toMatchObject({ plugin: "hil-testing", program: "hil", end: "exited", exitCode: 0 });
  });

  it("refuses a plan while any run, foreground included, uses one of its ports", async () => {
    const other = await runner.start({
      sessionId: "s2",
      workbench: root,
      executable: "/x",
      args: ["--port", "COM5"],
    });
    await expect(hold()).rejects.toMatchObject({
      code: "BUSY",
      params: { handle: other.id, resource: "COM5" },
    });
    program().finish({ code: 0, signal: null });
    await other.done;
    const plan = await hold();
    await plan.finish({ exitCode: 0 });
  });

  it("keeps stopping the session's other runs when a hold's stop callback throws", async () => {
    const plan = await hold(runner, {
      claims: [],
      onStop: () => {
        throw Error("owner not ready");
      },
    });
    const other = await runner.start({
      sessionId: "s1",
      workbench: root,
      executable: "/x",
      args: [],
      background: true,
    });
    await Promise.race([runner.stopSession("s1"), wait(200)]);
    expect((await other.done).stopped).toBe(true);
    await plan.finish({ exitCode: 3, stopped: true });
  });

  it("refuses a child of an unknown or foreign parent", async () => {
    const plan = await hold();
    await expect(runner.start(request({ parent: "01JUNKNOWNPARENT0000000000" }))).rejects.toMatchObject({
      code: "DENIED",
    });
    await expect(runner.start(request({ parent: plan.id, sessionId: "s2" }))).rejects.toMatchObject({
      code: "DENIED",
    });
    expect(host.programs).toHaveLength(0);
    await plan.finish({ exitCode: 0 });
  });

  it("asks its owner to stop on Stop, session stop and workbench close, and keeps output", async () => {
    let stops = 0;
    const plan: Awaited<ReturnType<typeof hold>> = await hold(runner, {
      background: true,
      onStop: () => {
        stops++;
        void plan.finish({ exitCode: 3, stopped: true, physical: "confirmed" });
      },
    });
    plan.write("[HIL] step flash: pass\n");
    expect(plan.read()).toMatchObject({ output: "[HIL] step flash: pass\n", running: true });
    await runner.stopSession("s1");
    expect(stops).toBe(1);
    const result = await plan.done;
    expect(result).toMatchObject({ exitCode: 3, stopped: true, physical: "confirmed" });
    expect(runner.get(plan.id)).toBeUndefined();
    expect(readFileSync(join(root, ".vera", "runs", `${plan.id}.log`), "utf8")).toContain("step flash");
  });

  it("counts a background hold against the session's background limit", async () => {
    const limited = make({ maxBackground: 1 });
    const plan = await hold(limited, { background: true, claims: [] });
    await expect(
      limited.start({ sessionId: "s1", workbench: root, executable: "/x", args: [], background: true }),
    ).rejects.toMatchObject({ code: "BUSY", params: { limit: 1 } });
    await plan.finish({ exitCode: 0 });
    expect(existsSync(join(root, ".vera", "runs", `${plan.id}.log`))).toBe(true);
  });
});

describe("debug probe reservations of gdb-debug (REQ-SEC-ad412ce8)", () => {
  const PROBE = "0483:374B:066DFF4851";
  const probeKeys = labResourceKeys(
    labRegistrySchema.parse({
      format: 1,
      resources: [{ alias: "stlink1", kind: "probe", resource: PROBE, profile: "stm32f4-stlink" }],
    }).resources[0] as LabResource,
  );
  const debug = (overrides: Partial<RunRequest> = {}): RunRequest => ({
    sessionId: "s1",
    workbench: root,
    executable: "/py",
    args: ["gdb_debug.py", "snapshot", "--probe", "stlink1", "--elf", "app.elf"],
    lease: {
      claims: [{ kind: "probe", alias: "stlink1", resource: PROBE, keys: probeKeys, actuates: true }],
      graceMs: 40,
      cleanup: {
        args: ["gdb_debug.py", "release", "--probe", "stlink1"],
        shown: ["release", "--probe", "stlink1"],
        timeoutMs: 80,
      },
    },
    ...overrides,
  });
  const flash = (selector: string, sessionId = "s1"): RunRequest => ({
    sessionId,
    workbench: root,
    executable: "/probe-rs",
    args: ["download", "--chip", "STM32F401RE", "--probe", selector, "app.elf"],
  });
  const plan = (selector: string, target = runner) =>
    target.hold({
      sessionId: "s2",
      workbench: root,
      claims: [
        {
          kind: "probe",
          alias: selector,
          resource: selector,
          keys: [`probe:${selector.toLowerCase()}`],
          actuates: true,
        },
      ],
      label: { plugin: "hil-testing", program: "hil", args: ["run", "hil/plan.json"] },
      onStop: () => {},
    });

  it("refuses probe-rs on the probe, a second debug run and a HIL plan while a debug run holds it", async () => {
    await runner.start(debug());
    for (const selector of ["0483:374b:066DFF4851", "0483:374B:066dff4851", "0483:374b"]) {
      await expect(runner.start(flash(selector)), selector).rejects.toMatchObject({ code: "BUSY" });
      await expect(runner.start(flash(selector, "s2")), selector).rejects.toMatchObject({ code: "BUSY" });
    }
    await expect(
      runner.start({ ...flash("x"), args: ["download", "--probe=0483:374b:066dff4851", "app.elf"] }),
    ).rejects.toMatchObject({ code: "BUSY" });
    await expect(runner.start(debug({ sessionId: "s2" }))).rejects.toMatchObject({ code: "BUSY" });
    await expect(plan("0483:374b:066DFF4851")).rejects.toMatchObject({ code: "BUSY" });
    // Another runner (another VERA process) sees the lease file.
    await expect(make().start(debug({ sessionId: "s3" }))).rejects.toMatchObject({ code: "BUSY" });
    // A probe of another model is free.
    await runner.start(flash("1366:0105:000123456789"));
    expect(host.programs).toHaveLength(2);
    // A second probe of the same model is reserved too: a VID:PID selector cannot tell the two apart (documented).
    const twin = labResourceKeys(
      labRegistrySchema.parse({
        format: 1,
        resources: [
          { alias: "stlink2", kind: "probe", resource: "0483:374B:OTHERSERIAL", profile: "stm32f4-stlink" },
        ],
      }).resources[0] as LabResource,
    );
    await expect(
      runner.start(
        debug({
          sessionId: "s4",
          lease: {
            claims: [
              {
                kind: "probe",
                alias: "stlink2",
                resource: "0483:374B:OTHERSERIAL",
                keys: twin,
                actuates: true,
              },
            ],
            graceMs: 40,
          },
        }),
      ),
    ).rejects.toMatchObject({ code: "BUSY" });
  });

  it("refuses a probe-rs run naming only the model of the probe a background run follows, and the reverse", async () => {
    const attach = (selector: string): RunRequest => ({
      ...flash(selector),
      args: ["attach", "--probe", selector, "app.elf"],
      background: true,
    });
    const first = await runner.start(attach("0483:374b:066DFF4851"));
    for (const selector of ["0483:374b:066dff4851", "0483:374B"])
      await expect(runner.start(flash(selector)), selector).rejects.toMatchObject({
        code: "BUSY",
        params: { handle: first.id },
      });
    // A second probe of that model, named in full, and another model are free.
    await runner.start(flash("0483:374b:OTHERSERIAL"));
    await runner.start(flash("0483:3748:066DFF4851"));
    expect(host.programs).toHaveLength(3);
    await runner.stopAll();
    // A background run that names only the model holds every probe of it: the selector cannot tell them apart.
    await runner.start(attach("0403:6010"));
    for (const selector of ["0403:6010:FT123", "0403:6010-1"])
      await expect(runner.start(flash(selector)), selector).rejects.toMatchObject({ code: "BUSY" });
  });

  it("refuses a debug run while probe-rs or a HIL plan uses the probe", async () => {
    const flashing = await runner.start(flash("0483:374b:066dff4851"));
    await expect(runner.start(debug())).rejects.toMatchObject({ code: "BUSY" });
    host.programs[0]?.finish({ code: 0, signal: null });
    await flashing.done;
    const held = await plan("0483:374b");
    await expect(runner.start(debug())).rejects.toMatchObject({ code: "BUSY" });
    await held.finish({ exitCode: 0 });
    await runner.start(debug());
    expect(host.programs).toHaveLength(2);
  });
});
