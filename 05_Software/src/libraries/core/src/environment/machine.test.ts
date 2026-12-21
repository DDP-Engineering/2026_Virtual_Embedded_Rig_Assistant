import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type MachineSnapshot, machineSnapshotSchema } from "@vera/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NodeProcessHost } from "../plugins/node-process-host.js";
import type { ProcessHost, SpawnedProcess } from "../ports.js";
import {
  collectMachineSnapshot,
  immediateMachineSnapshot,
  linuxSerialPorts,
  localTimeLine,
  parseGitStatus,
  parseWindowsDeviceXml,
  parseWindowsPorts,
  readSystem,
  renderMachineBlock,
} from "./machine.js";

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
async function folder(prefix: string) {
  const path = await mkdtemp(join(tmpdir(), prefix));
  temporary.push(path);
  return path;
}
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=VERA", "-c", "user.email=vera@example.invalid", ...args], {
    cwd,
    stdio: "pipe",
  });

const full: MachineSnapshot = {
  system: {
    state: "known",
    os: "Windows 11 Enterprise",
    version: "10.0.26300",
    build: "26300",
    arch: "x64",
    cpu: "13th Gen Intel(R) Core(TM) i7-13700H",
    cores: 20,
    memoryBytes: 34_037_276_672,
  },
  folders: { workbench: "F:\\bench", additional: ["D:\\Temp", "E:\\logs"] },
  git: { state: "repository", branch: "master", commit: "7e5cb85", changes: true },
  serial: {
    state: "listed",
    ports: [
      {
        name: "COM5",
        description: "USB Serial Device",
        manufacturer: "Microsoft",
        usb: { vendorId: "2341", productId: "0043" },
      },
    ],
  },
};

// REQ-FUNC-90aa3568
describe("Machine block", () => {
  it("renders a full snapshot as the literal block of the spec", () => {
    expect(renderMachineBlock(full)).toBe(
      [
        "Machine (recorded when this session started; not refreshed):",
        "- OS: Windows 11 Enterprise, version 10.0.26300, build 26300, x64",
        "- CPU: 13th Gen Intel(R) Core(TM) i7-13700H, 20 logical cores",
        "- RAM: 31.7 GiB total",
        "- Workbench folder: F:\\bench",
        "- Additional folders: D:\\Temp; E:\\logs",
        "- Git: branch master, commit 7e5cb85, uncommitted changes",
        "- Serial ports:",
        "  - COM5: USB Serial Device; Microsoft; USB 2341:0043",
      ].join("\n"),
    );
  });
  it("writes unavailable, unknown and empty parts as their literal lines", () => {
    const lines = (snapshot: MachineSnapshot) => renderMachineBlock(snapshot).split("\n").slice(1);
    expect(
      lines({
        system: { state: "unavailable" },
        folders: { workbench: "/bench", additional: [] },
        git: { state: "none" },
        serial: { state: "listed", ports: [] },
      }),
    ).toEqual([
      "- OS, CPU and RAM: unavailable",
      "- Workbench folder: /bench",
      "- Additional folders: none",
      "- Git: not a Git repository",
      "- Serial ports: none found",
    ]);
    expect(
      lines({
        ...full,
        system: { ...full.system, build: undefined } as MachineSnapshot["system"],
        git: { state: "unavailable" },
        serial: { state: "unavailable" },
      }).filter((line) => /^- (OS|Git|Serial)/.test(line)),
    ).toEqual([
      "- OS: Windows 11 Enterprise, version 10.0.26300, x64",
      "- Git: unavailable",
      "- Serial ports: unavailable",
    ]);
    const gitLine = (part: MachineSnapshot["git"]) =>
      lines({ ...full, git: part }).find((line) => line.startsWith("- Git"));
    expect(gitLine({ state: "repository", commit: "abc1234", changes: false })).toBe(
      "- Git: detached, commit abc1234, no uncommitted changes",
    );
    expect(gitLine({ state: "repository", branch: "main" })).toBe(
      "- Git: branch main, uncommitted changes unavailable",
    );
    expect(
      lines({ ...full, serial: { state: "listed", ports: [{ name: "/dev/ttyS0" }] } }).slice(-2),
    ).toEqual(["- Serial ports:", "  - /dev/ttyS0"]);
  });
});

// REQ-FUNC-4f6389c5
describe("machine snapshot parts", () => {
  it("reads the system part from the operating system", () => {
    const os = {
      version: () => "Windows 10 Enterprise",
      release: () => "10.0.26300",
      arch: () => "x64",
      cpus: () => [{ model: " Intel CPU  " }],
      availableParallelism: () => 20,
      totalmem: () => 34_037_276_672,
    };
    expect(readSystem("win32", os)).toEqual({
      state: "known",
      os: "Windows 11 Enterprise",
      version: "10.0.26300",
      build: "26300",
      arch: "x64",
      cpu: "Intel CPU",
      cores: 20,
      memoryBytes: 34_037_276_672,
    });
    expect(readSystem("win32", { ...os, release: () => "10.0.19045" })).toMatchObject({
      os: "Windows 10 Enterprise",
      build: "19045",
    });
    expect(
      readSystem(
        "linux",
        { ...os, version: () => "#45-Ubuntu SMP", release: () => "6.8.0-45-generic" },
        () => 'NAME="Ubuntu"\nPRETTY_NAME="Ubuntu 24.04.1 LTS"\n',
      ),
    ).toMatchObject({ os: "Ubuntu 24.04.1 LTS", version: "6.8.0-45-generic", build: "#45-Ubuntu SMP" });
    expect(
      readSystem("win32", {
        ...os,
        cpus: () => {
          throw new Error("no cpu");
        },
      }),
    ).toEqual({ state: "unavailable" });
  });
  it("parses Git status for a clean, changed, detached and initial repository and outside one", () => {
    const head = "# branch.oid 7e5cb85b3487f034b8996de34070e16d2cb0bae3\n# branch.head master\n";
    expect(parseGitStatus({ code: 0, stdout: head, stderr: "" })).toEqual({
      state: "repository",
      branch: "master",
      commit: "7e5cb85",
      changes: false,
    });
    expect(
      parseGitStatus({ code: 0, stdout: `${head}1 .M N... 100644 100644 100644 a b file.c\n`, stderr: "" }),
    ).toMatchObject({ changes: true });
    expect(
      parseGitStatus({
        code: 0,
        stdout: "# branch.oid 7e5cb85b3487\n# branch.head (detached)\n",
        stderr: "",
      }),
    ).toEqual({ state: "repository", commit: "7e5cb85", changes: false });
    expect(
      parseGitStatus({ code: 0, stdout: "# branch.oid (initial)\n# branch.head main\n", stderr: "" }),
    ).toEqual({ state: "repository", branch: "main", changes: false });
    expect(
      parseGitStatus({
        code: 128,
        stdout: "",
        stderr: "fatal: not a git repository (or any of the parent directories): .git\n",
      }),
    ).toEqual({ state: "none" });
    expect(parseGitStatus({ code: 128, stdout: "", stderr: "fatal: detected dubious ownership" })).toEqual({
      state: "unavailable",
    });
  });
  it("collects Git from a real repository with and without uncommitted changes and outside one", async () => {
    const repo = await folder("vera-machine-git-");
    git(repo, "init", "-q", "-b", "bench");
    await writeFile(join(repo, "main.c"), "int main(void) { return 0; }\n");
    git(repo, "add", "main.c");
    git(repo, "commit", "-q", "-m", "first");
    const processes = new NodeProcessHost(spawn);
    const collect = (workbench: string) =>
      collectMachineSnapshot({
        processes,
        folder: workbench,
        additionalFolders: [],
        probes: { serial: async () => ({ state: "listed", ports: [] }) },
      });
    const clean = await collect(repo);
    expect(clean.git).toMatchObject({ state: "repository", branch: "bench", changes: false });
    expect((clean.git as { commit?: string }).commit).toMatch(/^[0-9a-f]{7}$/);
    await writeFile(join(repo, "untracked.txt"), "not a change\n");
    expect((await collect(repo)).git).toMatchObject({ changes: false });
    await writeFile(join(repo, "main.c"), "int main(void) { return 1; }\n");
    expect((await collect(repo)).git).toMatchObject({ changes: true });
    const outside = await folder("vera-machine-plain-");
    expect((await collect(outside)).git).toEqual({ state: "none" });
    expect(machineSnapshotSchema.safeParse(clean).success).toBe(true);
    expect(clean.folders).toEqual({ workbench: repo, additional: [] });
  });
  it("parses Windows serial ports from the device query", () => {
    expect(
      parseWindowsPorts(
        JSON.stringify([
          {
            Name: "USB Serial Device (COM5)",
            Manufacturer: "Microsoft",
            PNPDeviceID: "USB\\VID_2341&PID_0043\\7&1",
          },
          {
            Name: "USB Serial Port (COM7)",
            Manufacturer: "FTDI",
            PNPDeviceID: "FTDIBUS\\VID_0403+PID_6001+A10\\0000",
          },
          {
            Name: "Communications Port (COM1)",
            Manufacturer: "(Standard port types)",
            PNPDeviceID: "ACPI\\PNP0501\\0",
          },
          { Name: "Printer Port (LPT1)", Manufacturer: "x", PNPDeviceID: "ACPI\\PNP0400\\0" },
        ]),
      ),
    ).toEqual([
      { name: "COM1", description: "Communications Port", manufacturer: "(Standard port types)" },
      {
        name: "COM5",
        description: "USB Serial Device",
        manufacturer: "Microsoft",
        usb: { vendorId: "2341", productId: "0043" },
      },
      {
        name: "COM7",
        description: "USB Serial Port",
        manufacturer: "FTDI",
        usb: { vendorId: "0403", productId: "6001" },
      },
    ]);
    expect(parseWindowsPorts("")).toEqual([]);
    expect(
      parseWindowsPorts(JSON.stringify({ Name: "Port (COM3)", Manufacturer: null, PNPDeviceID: null })),
    ).toEqual([{ name: "COM3", description: "Port" }]);
  });
  it("lists Linux serial ports from a sysfs tree, skipping serial8250 placeholders and virtual terminals", async () => {
    const root = await folder("vera-machine-sysfs-");
    const devices = join(root, "devices");
    const usbDevice = join(devices, "usb1", "1-1");
    const usbInterface = join(usbDevice, "1-1_1.0");
    const usbSerial = join(usbInterface, "ttyUSB0");
    const acmInterface = join(devices, "usb1", "1-2", "1-2_1.0");
    const pnp = join(devices, "pnp0", "00_05");
    const platform = join(devices, "platform", "serial8250");
    const uart = join(devices, "platform", "fe201000.serial");
    const driver = (name: string) => join(root, "bus", "platform", "drivers", name);
    const bus = (name: string) => join(root, "bus", name);
    for (const path of [
      usbSerial,
      acmInterface,
      pnp,
      platform,
      uart,
      driver("serial8250"),
      driver("uart-pl011"),
      bus("usb-serial"),
      bus("usb"),
      bus("pnp"),
      bus("platform"),
    ])
      await mkdir(path, { recursive: true });
    await writeFile(join(usbDevice, "idVendor"), "0403\n");
    await writeFile(join(usbDevice, "idProduct"), "6001\n");
    await writeFile(join(usbDevice, "manufacturer"), "FTDI\n");
    await writeFile(join(usbDevice, "product"), "FT232R USB UART\n");
    await writeFile(join(devices, "usb1", "1-2", "idVendor"), "2341\n");
    await writeFile(join(devices, "usb1", "1-2", "idProduct"), "0043\n");
    const tty = join(root, "class", "tty");
    const link = async (from: string, to: string) => symlink(to, from, "junction");
    const port = async (name: string, device?: string, subsystem?: string, driverName?: string) => {
      await mkdir(join(tty, name), { recursive: true });
      if (!device || !subsystem) return;
      await link(join(tty, name, "device"), device);
      await link(join(device, "subsystem"), bus(subsystem));
      if (driverName) await link(join(device, "driver"), driver(driverName));
    };
    await port("ttyUSB0", usbSerial, "usb-serial");
    await port("ttyACM0", acmInterface, "usb");
    await port("ttyS0", pnp, "pnp");
    await port("ttyS1", platform, "platform", "serial8250");
    // A board UART (Raspberry Pi PL011) is a platform device with real hardware behind it.
    await port("ttyAMA0", uart, "platform", "uart-pl011");
    await port("tty1");
    expect(linuxSerialPorts(tty)).toEqual([
      { name: "/dev/ttyACM0", usb: { vendorId: "2341", productId: "0043" } },
      { name: "/dev/ttyAMA0" },
      { name: "/dev/ttyS0" },
      {
        name: "/dev/ttyUSB0",
        description: "FT232R USB UART",
        manufacturer: "FTDI",
        usb: { vendorId: "0403", productId: "6001" },
      },
    ]);
    // An unreadable tree is not an empty one: the collector writes the ports as unavailable.
    expect(linuxSerialPorts(join(root, "missing"))).toBeUndefined();
  });
});

// REQ-REL-88f80f78
describe("bounded collection", () => {
  const plain = async () => folder("vera-machine-bound-");
  it("records a serial probe that never settles or throws as unavailable and keeps Git", async () => {
    const processes = new NodeProcessHost(spawn);
    const workbench = await plain();
    const never = await collectMachineSnapshot({
      processes,
      folder: workbench,
      additionalFolders: ["D:\\Temp"],
      timeoutMs: 50,
      probes: { git: async () => ({ state: "none" }), serial: () => new Promise(() => {}) },
    });
    expect(never.serial).toEqual({ state: "unavailable" });
    expect(never.git).toEqual({ state: "none" });
    expect(never.folders.additional).toEqual(["D:\\Temp"]);
    const failing = await collectMachineSnapshot({
      processes,
      folder: workbench,
      additionalFolders: [],
      probes: {
        serial: async () => {
          throw new Error("enumeration failed");
        },
      },
    });
    expect(failing.serial).toEqual({ state: "unavailable" });
  });
  it("terminates a late process and records its part unavailable", async () => {
    const terminate = vi.fn();
    const hung: ProcessHost = {
      platform: "win32",
      env: { PATH: "C:\\Windows" },
      spawn: () => ({ pid: 4242, exit: new Promise(() => {}), terminate }) as SpawnedProcess,
      signal: () => false,
    };
    const snapshot = await collectMachineSnapshot({
      processes: hung,
      folder: await plain(),
      additionalFolders: [],
      timeoutMs: 30,
    });
    expect(snapshot.git).toEqual({ state: "unavailable" });
    expect(snapshot.serial).toEqual({ state: "unavailable" });
    // Git, and pnputil after half the limit; what remains is too little to start the PowerShell query.
    expect(terminate).toHaveBeenCalledTimes(2);
  });
  it("records a Git process that exits with another error or cannot start as unavailable", async () => {
    const exits = (code: number | null, error?: string): ProcessHost => ({
      platform: "linux",
      env: {},
      spawn: (_executable, _args, options) => {
        options.output("stderr", new TextEncoder().encode("fatal: bad config line 1\n"));
        return {
          pid: 1,
          exit: Promise.resolve({ code, signal: null, ...(error && { error }) }),
        } as SpawnedProcess;
      },
      signal: () => false,
    });
    const snapshot = (processes: ProcessHost) =>
      collectMachineSnapshot({
        processes,
        folder: "/bench",
        additionalFolders: [],
        probes: { serial: async () => ({ state: "listed", ports: [] }) },
      });
    expect((await snapshot(exits(128))).git).toEqual({ state: "unavailable" });
    expect((await snapshot(exits(null, "ENOENT"))).git).toEqual({ state: "unavailable" });
  });
});

// REQ-FUNC-23917ffb
it("takes the immediate parts with Git changes unknown and serial ports unavailable", async () => {
  const repo = await folder("vera-machine-immediate-");
  git(repo, "init", "-q", "-b", "trunk");
  const snapshot = immediateMachineSnapshot(repo, ["D:\\Temp"]);
  expect(snapshot.git).toEqual({ state: "repository", branch: "trunk" });
  expect(snapshot.serial).toEqual({ state: "unavailable" });
  expect(snapshot.folders).toEqual({ workbench: repo, additional: ["D:\\Temp"] });
  expect(snapshot.system.state).toBe("known");
  expect(immediateMachineSnapshot(await folder("vera-machine-none-"), []).git).toEqual({ state: "none" });
  // gitHead refuses a branch name over 120 characters, so the snapshot stays valid with Git unavailable.
  const long = await folder("vera-machine-long-");
  await mkdir(join(long, ".git"));
  await writeFile(join(long, ".git", "HEAD"), `ref: refs/heads/${"b".repeat(300)}\n`);
  expect(immediateMachineSnapshot(long, []).git).toEqual({ state: "unavailable" });
});

// REQ-FUNC-ccb22310
it("writes the local time line with date, time, zone and UTC offset", () => {
  const instant = Date.UTC(2026, 11, 20, 13, 42, 30);
  expect(localTimeLine(instant, "Europe/Bucharest")).toBe(
    "[Local time: 2026-12-20 15:42 Europe/Bucharest (UTC+02:00)]",
  );
  expect(localTimeLine(instant, "UTC")).toBe("[Local time: 2026-12-20 13:42 UTC (UTC+00:00)]");
  expect(localTimeLine(instant, "America/St_Johns")).toBe(
    "[Local time: 2026-12-20 10:12 America/St_Johns (UTC-03:30)]",
  );
});

// REQ-PLAT-a5616a03, REQ-REL-ce814ccd
describe("Windows serial ports", () => {
  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<PnpUtil Version="10.0.26300" Command="/enum-devices /class Ports /connected /format xml">',
    '    <Device InstanceId="USB\\VID_2341&amp;PID_0043\\7&amp;1">',
    "        <DeviceDescription>USB Serial Device (COM5)</DeviceDescription>",
    "        <ManufacturerName>Microsoft</ManufacturerName>",
    "    </Device>",
    '    <Device InstanceId="FTDIBUS\\VID_0403+PID_6001+A10\\0000">',
    "        <DeviceDescription>USB Serial Port (COM7)</DeviceDescription>",
    "        <ManufacturerName>FTDI &amp; Co</ManufacturerName>",
    "    </Device>",
    '    <Device InstanceId="ACPI\\PNP0501\\0">',
    "        <DeviceDescription>Communications Port (COM1)</DeviceDescription>",
    "        <ManufacturerName>(Standard port types)</ManufacturerName>",
    "    </Device>",
    '    <Device InstanceId="BTHENUM\\{00001101-0000-1000-8000-00805f9b34fb}_VID&amp;000105d6_PID&amp;000a\\7&amp;1">',
    "        <DeviceDescription>Standard Serial over Bluetooth link (COM3)</DeviceDescription>",
    "        <ManufacturerName>Microsoft</ManufacturerName>",
    "    </Device>",
    '    <Device InstanceId="ACPI\\PNP0400\\0">',
    "        <DeviceDescription>Printer Port (LPT1)</DeviceDescription>",
    "        <ManufacturerName>x</ManufacturerName>",
    "    </Device>",
    "</PnpUtil>",
  ].join("\r\n");
  const listed = [
    { name: "COM1", description: "Communications Port", manufacturer: "(Standard port types)" },
    {
      name: "COM3",
      description: "Standard Serial over Bluetooth link",
      manufacturer: "Microsoft",
    },
    {
      name: "COM5",
      description: "USB Serial Device",
      manufacturer: "Microsoft",
      usb: { vendorId: "2341", productId: "0043" },
    },
    {
      name: "COM7",
      description: "USB Serial Port",
      manufacturer: "FTDI & Co",
      usb: { vendorId: "0403", productId: "6001" },
    },
  ];
  const query = JSON.stringify([{ Name: "Fallback Port (COM9)", Manufacturer: "PS", PNPDeviceID: null }]);
  type Reply = { code?: number | null; error?: string; stdout?: string; hang?: boolean; throws?: boolean };
  function windows(replies: { pnputil: Reply; powershell?: Reply }) {
    const started: string[] = [];
    const terminate = vi.fn();
    const processes: ProcessHost = {
      platform: "win32",
      env: { SystemRoot: "C:\\Windows" },
      spawn: (executable, args, options) => {
        const name = executable.toLowerCase().endsWith("pnputil.exe")
          ? "pnputil"
          : executable.toLowerCase().endsWith("powershell.exe")
            ? "powershell"
            : "git";
        started.push(
          name === "pnputil" ? `pnputil ${args.join(" ")}${options.group ? " (own group)" : ""}` : name,
        );
        const reply: Reply = name === "git" ? { code: 128 } : (replies[name as "pnputil"] ?? { code: 1 });
        if (reply.throws) throw Error("spawn ENOENT");
        if (reply.stdout) options.output("stdout", new TextEncoder().encode(reply.stdout));
        return {
          pid: 1,
          exit: reply.hang
            ? new Promise(() => {})
            : Promise.resolve({
                code: reply.code ?? 0,
                signal: null,
                ...(reply.error && { error: reply.error }),
              }),
          terminate,
        } as SpawnedProcess;
      },
      signal: () => false,
    };
    return { processes, started, terminate };
  }
  const serial = async (host: ReturnType<typeof windows>, timeoutMs?: number) =>
    (
      await collectMachineSnapshot({
        processes: host.processes,
        folder: "C:\\bench",
        additionalFolders: [],
        ...(timeoutMs && { timeoutMs }),
        probes: { git: async () => ({ state: "none" }) },
      })
    ).serial;

  it("parses pnputil's device XML into COM ports in number order", () => {
    expect(parseWindowsDeviceXml(xml)).toEqual(listed);
    // What pnputil prints, with exit code 0, for a class with no present device.
    const none = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<PnpUtil Version="10.0.26300" Command="/enum-devices /class Ports /connected /format xml">',
      "No devices were found on the system.",
      "</PnpUtil>",
    ].join("\r\n");
    expect(parseWindowsDeviceXml(none)).toEqual([]);
    expect(parseWindowsDeviceXml("Microsoft PnP Utility\r\n\r\nUnknown option /format")).toBeUndefined();
    const device = (open: string, name: string) =>
      [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<PnpUtil Version="10.0">',
        `    ${open}`,
        `        <DeviceDescription>${name}</DeviceDescription>`,
        "        <ManufacturerName>Acme</ManufacturerName>",
        "    </Device>",
        "</PnpUtil>",
      ].join("\r\n");
    expect(
      parseWindowsDeviceXml(device('<Device Class="Ports" InstanceId="ACPI\\PNP0501\\0">', "Port (COM2)")),
    ).toEqual([{ name: "COM2", description: "Port", manufacturer: "Acme" }]);
    // A device element in a shape this parser does not know is not "no ports".
    expect(parseWindowsDeviceXml(device("<Device>", "Port (COM2)"))).toBeUndefined();
    // pnputil writes the ANSI code page under its UTF-8 declaration; such text decodes to U+FFFD.
    expect(parseWindowsDeviceXml(device('<Device InstanceId="X">', "Port\uFFFD (COM2)"))).toBeUndefined();
  });
  it("lists the ports from pnputil without starting Windows PowerShell", async () => {
    const host = windows({ pnputil: { stdout: xml } });
    expect(await serial(host)).toEqual({ state: "listed", ports: listed });
    // Detached from the console it would share with VERA's terminal UI.
    expect(host.started).toEqual(["pnputil /enum-devices /class Ports /connected /format xml (own group)"]);
  });
  it.each([
    ["exits with an error", { code: 1, stdout: "Invalid option" }],
    ["cannot start", { throws: true }],
    ["is missing", { code: null, error: "ENOENT" }],
    ["prints text that is not its XML", { code: 0, stdout: "Microsoft PnP Utility\r\nUsage: ..." }],
  ] as const)("falls back to the PowerShell device query when pnputil %s", async (_case, pnputil) => {
    const host = windows({ pnputil, powershell: { stdout: query } });
    expect(await serial(host)).toEqual({
      state: "listed",
      ports: [{ name: "COM9", description: "Fallback Port", manufacturer: "PS" }],
    });
    expect(host.started.at(-1)).toBe("powershell");
  });
  it("records the ports unavailable when both fail, and gives a hung pnputil's fallback the rest of the limit", async () => {
    expect(await serial(windows({ pnputil: { code: 1 }, powershell: { code: 1 } }))).toEqual({
      state: "unavailable",
    });
    const hung = windows({ pnputil: { hang: true }, powershell: { stdout: query } });
    const started = Date.now();
    expect(await serial(hung, 400)).toMatchObject({ state: "listed", ports: [{ name: "COM9" }] });
    expect(Date.now() - started).toBeLessThan(400 + 100);
    expect(hung.terminate).toHaveBeenCalledTimes(1);
    expect(hung.started.at(-1)).toBe("powershell");
  });
  it("gives the PowerShell query only the time pnputil left, and skips it when too little is left", async () => {
    // Both hang: pnputil is stopped at half the limit, the query at the limit, before the part's guard.
    const both = windows({ pnputil: { hang: true }, powershell: { hang: true } });
    expect(await serial(both, 400)).toEqual({ state: "unavailable" });
    expect(both.terminate).toHaveBeenCalledTimes(2);
    // With a 60 ms limit pnputil takes 30 ms, which leaves the query less than it needs to start.
    const short = windows({ pnputil: { hang: true }, powershell: { stdout: query } });
    expect(await serial(short, 60)).toEqual({ state: "unavailable" });
    expect(short.started).toEqual(["pnputil /enum-devices /class Ports /connected /format xml (own group)"]);
  });
});
