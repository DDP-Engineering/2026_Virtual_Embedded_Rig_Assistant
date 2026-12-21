import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as nodeOs from "node:os";
import { basename, dirname, join, resolve, win32 } from "node:path";
import {
  MACHINE_LIST_MAX,
  MACHINE_PATH_MAX,
  MACHINE_TEXT_MAX,
  type MachineSerialPort,
  type MachineSnapshot,
  machineSnapshotSchema,
} from "@vera/shared";
import { hostVariable } from "../plugins/process-tree.js";
import type { ProcessExit, ProcessHost, SpawnedProcess } from "../ports.js";
import { gitHead } from "../workbench/git-head.js";

/** Each probe of a machine snapshot settles within this time (REQ-REL-88f80f78). */
export const MACHINE_PROBE_TIMEOUT_MS = 5000;
const OUTPUT_LIMIT = 256 * 1024;
const WINDOWS_11_BUILD = 22_000;

type System = MachineSnapshot["system"];
type Git = MachineSnapshot["git"];
type Serial = MachineSnapshot["serial"];

/** The `node:os` functions the system part reads; tests supply their own. */
export interface OsReader {
  version(): string;
  release(): string;
  arch(): string;
  cpus(): readonly { model: string }[];
  availableParallelism(): number;
  totalmem(): number;
}

const cut = (value: string, max = MACHINE_TEXT_MAX) => value.trim().slice(0, max);
const optional = (value: string | null | undefined) => {
  const text = cut(value ?? "");
  return text ? text : undefined;
};

function readOsRelease(): string | undefined {
  try {
    return readFileSync("/etc/os-release", "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Operating system, CPU and memory, read without a process (spec "System"). Windows reports Windows 11 as
 * "Windows 10" in its product name, so builds from 22000 are named Windows 11.
 */
export function readSystem(
  platform: string = process.platform,
  os: OsReader = nodeOs,
  osRelease: () => string | undefined = readOsRelease,
): System {
  try {
    const release = os.release();
    let name: string;
    let build: string | undefined;
    if (platform === "win32") {
      build = release.split(".")[2];
      name = os.version();
      if (Number(build) >= WINDOWS_11_BUILD) name = name.replace(/^Windows 10\b/, "Windows 11");
    } else {
      name = /^PRETTY_NAME="?([^"\n]*)"?$/m.exec(osRelease() ?? "")?.[1] ?? nodeOs.type();
      build = os.version();
    }
    const cpus = os.cpus();
    return {
      state: "known",
      os: cut(name),
      version: cut(release),
      ...(optional(build) && { build: optional(build) }),
      arch: cut(os.arch(), 40),
      cpu: cut(cpus[0]?.model ?? "unknown"),
      cores: Math.max(1, Math.min(65_536, Math.trunc(os.availableParallelism() || cpus.length || 1))),
      memoryBytes: Math.max(0, Math.trunc(os.totalmem())),
    };
  } catch {
    return { state: "unavailable" };
  }
}

function folders(folder: string, additional: readonly string[]): MachineSnapshot["folders"] {
  return {
    workbench: folder.slice(0, MACHINE_PATH_MAX),
    additional: additional.slice(0, MACHINE_LIST_MAX).map((path) => path.slice(0, MACHINE_PATH_MAX)),
  };
}

/** Git state from `git status --porcelain=v2 --branch --untracked-files=no` (spec "Git"). */
export function parseGitStatus(run: { code: number | null; stdout: string; stderr: string }): Git {
  if (run.code === 128 && /not a git repository/i.test(run.stderr)) return { state: "none" };
  if (run.code !== 0) return { state: "unavailable" };
  let branch: string | undefined;
  let commit: string | undefined;
  let changes = false;
  for (const line of run.stdout.split(/\r?\n/)) {
    if (!line) continue;
    const head = /^# branch\.head (.+)$/.exec(line)?.[1];
    const oid = /^# branch\.oid (.+)$/.exec(line)?.[1];
    if (head !== undefined) branch = head === "(detached)" ? undefined : head.slice(0, 250);
    else if (oid !== undefined) commit = oid === "(initial)" ? undefined : oid.slice(0, 7);
    else if (!line.startsWith("#")) changes = true;
  }
  return { state: "repository", ...(branch && { branch }), ...(commit && { commit }), changes };
}

interface WindowsDevice {
  Name?: string | null | undefined;
  Manufacturer?: string | null | undefined;
  PNPDeviceID?: string | null | undefined;
}

/** Serial ports from the Windows PowerShell device query's JSON (spec "Serial, Windows"), sorted by COM number. */
export function parseWindowsPorts(json: string): MachineSerialPort[] {
  if (!json.trim()) return [];
  const parsed: unknown = JSON.parse(json);
  return windowsPorts((Array.isArray(parsed) ? parsed : [parsed]) as WindowsDevice[]);
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function xmlText(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (name[0] !== "#") return XML_ENTITIES[name] ?? entity;
    const code =
      name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

/**
 * Serial ports from `pnputil /enum-devices ... /format xml` (spec "Serial, Windows"), sorted by COM number;
 * undefined, which sends the probe to the PowerShell query, when the output is not pnputil's XML document,
 * holds a device element this parser cannot read, or a device's text did not decode as UTF-8 (pnputil writes
 * the ANSI code page while it declares UTF-8).
 */
export function parseWindowsDeviceXml(xml: string): MachineSerialPort[] | undefined {
  if (!/<PnpUtil[\s>]/.test(xml) || !xml.includes("</PnpUtil>")) return undefined;
  const element = (body: string, name: string) => {
    const text = new RegExp(`<${name}>([^<]*)</${name}>`).exec(body)?.[1];
    return text === undefined ? undefined : xmlText(text);
  };
  const devices: WindowsDevice[] = [];
  for (const device of xml.matchAll(/<Device\s[^>]*?\bInstanceId="([^"]*)"[^>]*>([\s\S]*?)<\/Device>/g)) {
    const body = device[2] as string;
    devices.push({
      Name: element(body, "DeviceDescription"),
      Manufacturer: element(body, "ManufacturerName"),
      PNPDeviceID: xmlText(device[1] as string),
    });
  }
  if (devices.length !== (xml.match(/<Device[\s>]/g)?.length ?? 0)) return undefined;
  if (devices.some((device) => Object.values(device).some((text) => text?.includes("�")))) return undefined;
  return windowsPorts(devices);
}

function windowsPorts(devices: readonly WindowsDevice[]): MachineSerialPort[] {
  const ports: (MachineSerialPort & { number: number })[] = [];
  for (const device of devices) {
    const match = /^(.*?)\s*\((COM(\d+))\)\s*$/.exec(device?.Name ?? "");
    if (!match) continue;
    const usb = /VID_([0-9A-F]{4})[&+]PID_([0-9A-F]{4})/i.exec(device.PNPDeviceID ?? "");
    const description = optional(match[1]);
    const manufacturer = optional(device.Manufacturer);
    ports.push({
      number: Number(match[3]),
      name: match[2] as string,
      ...(description && { description }),
      ...(manufacturer && { manufacturer }),
      ...(usb && {
        usb: { vendorId: (usb[1] as string).toLowerCase(), productId: (usb[2] as string).toLowerCase() },
      }),
    });
  }
  return ports
    .sort((a, b) => a.number - b.number)
    .slice(0, MACHINE_LIST_MAX)
    .map(({ number: _, ...port }) => port);
}

function sysfsLink(path: string): string | undefined {
  try {
    return basename(realpathSync(path));
  } catch {
    return undefined;
  }
}

function sysfsText(path: string): string | undefined {
  try {
    return optional(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Serial ports under `/sys/class/tty` (spec "Serial, Linux"), sorted by device path; undefined when the tree
 * cannot be read, which the collector writes as unavailable.
 */
export function linuxSerialPorts(root = "/sys/class/tty"): MachineSerialPort[] | undefined {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return undefined;
  }
  const ports: MachineSerialPort[] = [];
  for (const name of names) {
    const link = join(root, name, "device");
    if (!statSync(link, { throwIfNoEntry: false })) continue;
    let device: string;
    let subsystem: string;
    try {
      device = realpathSync(link);
      subsystem = basename(realpathSync(join(device, "subsystem")));
    } catch {
      continue;
    }
    // The 8250 driver registers placeholder ttyS ports with no hardware behind them; board UARTs such as a
    // Raspberry Pi's PL011 are platform devices too and stay listed.
    if (subsystem === "platform" && sysfsLink(join(device, "driver")) === "serial8250") continue;
    const port: MachineSerialPort = { name: `/dev/${name}` };
    const usbInterface =
      subsystem === "usb-serial" ? dirname(device) : subsystem === "usb" ? device : undefined;
    if (usbInterface) {
      const usbDevice = dirname(usbInterface);
      const vendorId = sysfsText(join(usbDevice, "idVendor"))?.toLowerCase();
      const productId = sysfsText(join(usbDevice, "idProduct"))?.toLowerCase();
      const description = sysfsText(join(usbDevice, "product"));
      const manufacturer = sysfsText(join(usbDevice, "manufacturer"));
      if (description) port.description = description;
      if (manufacturer) port.manufacturer = manufacturer;
      if (vendorId && productId && /^[0-9a-f]{4}$/.test(vendorId) && /^[0-9a-f]{4}$/.test(productId))
        port.usb = { vendorId, productId };
    }
    ports.push(port);
  }
  return ports.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).slice(0, MACHINE_LIST_MAX);
}

/** Runs one program through the host port; settles with its output, or undefined when late (terminated). */
async function run(
  processes: ProcessHost,
  executable: string,
  args: readonly string[],
  cwd: string,
  env: Record<string, string>,
  timeoutMs: number,
  group = false,
): Promise<{ exit: ProcessExit; stdout: string; stderr: string } | undefined> {
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  const text = { stdout: "", stderr: "" };
  let child: SpawnedProcess;
  try {
    child = processes.spawn(executable, args, {
      cwd,
      env,
      group,
      output: (stream, chunk) => {
        if (text[stream].length < OUTPUT_LIMIT)
          text[stream] += decoders[stream].decode(chunk, { stream: true });
      },
    });
  } catch {
    return undefined;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((settle) => {
    timer = setTimeout(() => settle(undefined), timeoutMs);
  });
  const exit = await Promise.race([child.exit, late]).finally(() => clearTimeout(timer));
  if (!exit) {
    child.terminate?.();
    return undefined;
  }
  return { exit, ...text };
}

function hostEnvironment(processes: ProcessHost): Record<string, string> {
  return Object.fromEntries(
    Object.entries(processes.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

async function probeGit(processes: ProcessHost, folder: string, timeoutMs: number): Promise<Git> {
  const result = await run(
    processes,
    "git",
    ["status", "--porcelain=v2", "--branch", "--untracked-files=no"],
    folder,
    { ...hostEnvironment(processes), LC_ALL: "C", GIT_OPTIONAL_LOCKS: "0" },
    timeoutMs,
  );
  if (!result || result.exit.error !== undefined) return { state: "unavailable" };
  return parseGitStatus({ code: result.exit.code, stdout: result.stdout, stderr: result.stderr });
}

const WINDOWS_PORTS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}",
  "$ports = @(Get-CimInstance -ClassName Win32_PnPEntity -Filter \"PNPClass='Ports'\" | Where-Object { $_.Name -match '\\(COM\\d+\\)\\s*$' } | Select-Object Name, Manufacturer, PNPDeviceID)",
  "ConvertTo-Json -InputObject $ports -Compress",
].join("\n");

/** Below this, the PowerShell query could not even start before its limit; the part is unavailable. */
const FALLBACK_MIN_MS = 50;

async function probeSerial(processes: ProcessHost, timeoutMs: number): Promise<Serial> {
  if (processes.platform !== "win32") {
    const ports = linuxSerialPorts();
    return ports ? { state: "listed", ports } : { state: "unavailable" };
  }
  const systemRoot = hostVariable(processes, "SystemRoot") ?? "C:\\Windows";
  const environment = { ...hostEnvironment(processes), SystemRoot: systemRoot };
  const started = Date.now();
  // pnputil answers in about a tenth of the time Windows PowerShell takes to start; half the limit leaves the
  // query room to run when pnputil hangs.
  const listing = await run(
    processes,
    win32.join(systemRoot, "System32/pnputil.exe"),
    ["/enum-devices", "/class", "Ports", "/connected", "/format", "xml"],
    systemRoot,
    environment,
    Math.floor(timeoutMs / 2),
    // Detached from the console it would share with a terminal UI: pnputil attached to VERA's pseudo console
    // left the CLI's terminal unanswered after the first message.
    true,
  );
  const listed =
    listing?.exit.code === 0 && listing.exit.error === undefined
      ? parseWindowsDeviceXml(listing.stdout)
      : undefined;
  if (listed) return { state: "listed", ports: listed };
  const remaining = timeoutMs - (Date.now() - started);
  if (remaining < FALLBACK_MIN_MS) return { state: "unavailable" };
  const result = await run(
    processes,
    win32.join(systemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(WINDOWS_PORTS_SCRIPT, "utf16le").toString("base64"),
    ],
    systemRoot,
    environment,
    remaining,
  );
  if (result?.exit.code !== 0 || result.exit.error !== undefined) return { state: "unavailable" };
  return { state: "listed", ports: parseWindowsPorts(result.stdout) };
}

/** A probe's own process limit fires first; this margin only catches a probe that ignores its limit. */
const GUARD_MARGIN_MS = 100;

/** Settles with the probe's part, or `unavailable` when it throws or is later than `timeoutMs`. */
async function bounded<T extends { state: string }>(
  probe: () => Promise<T>,
  timeoutMs: number,
): Promise<T | { state: "unavailable" }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ state: "unavailable" }>((settle) => {
    timer = setTimeout(() => settle({ state: "unavailable" }), timeoutMs + GUARD_MARGIN_MS);
  });
  try {
    return await Promise.race([probe().catch(() => ({ state: "unavailable" as const })), late]);
  } finally {
    clearTimeout(timer);
  }
}

export interface MachineCollection {
  processes: ProcessHost;
  folder: string;
  additionalFolders: readonly string[];
  timeoutMs?: number;
  /** Replacement probes for tests (REQ-REL-88f80f78). */
  probes?: { git?: () => Promise<Git>; serial?: () => Promise<Serial> };
}

/**
 * The machine snapshot of REQ-FUNC-4f6389c5. Git and the serial ports are probed in parallel, each bounded by
 * `timeoutMs`; a part that fails or is late is `unavailable` and a late process is terminated. Never rejects.
 */
export async function collectMachineSnapshot(options: MachineCollection): Promise<MachineSnapshot> {
  const timeoutMs = options.timeoutMs ?? MACHINE_PROBE_TIMEOUT_MS;
  const folder = resolve(options.folder);
  const [git, serial] = await Promise.all([
    bounded(options.probes?.git ?? (() => probeGit(options.processes, folder, timeoutMs)), timeoutMs),
    bounded(options.probes?.serial ?? (() => probeSerial(options.processes, timeoutMs)), timeoutMs),
  ]);
  return machineSnapshotSchema.parse({
    system: readSystem(options.processes.platform),
    folders: folders(options.folder, options.additionalFolders),
    git,
    serial,
  });
}

function insideRepository(folder: string): boolean {
  for (let root = resolve(folder); ; root = dirname(root)) {
    if (statSync(join(root, ".git"), { throwIfNoEntry: false })) return true;
    if (dirname(root) === root) return false;
  }
}

/**
 * The parts read without a process, for a session that records Environment context without a prepared
 * snapshot (REQ-FUNC-23917ffb): Git changes unknown, serial ports unavailable.
 */
export function immediateMachineSnapshot(
  folder: string,
  additionalFolders: readonly string[],
): MachineSnapshot {
  let git: Git;
  try {
    const head = gitHead(folder);
    const detached = /^detached at ([0-9a-f]+)$/.exec(head ?? "")?.[1];
    git = !insideRepository(folder)
      ? { state: "none" }
      : head === undefined
        ? { state: "unavailable" }
        : detached
          ? { state: "repository", commit: detached }
          : { state: "repository", branch: head };
  } catch {
    git = { state: "unavailable" };
  }
  return machineSnapshotSchema.parse({
    system: readSystem(),
    folders: folders(folder, additionalFolders),
    git,
    serial: { state: "unavailable" },
  });
}

const GIB = 2 ** 30;

/** The Machine block of the system prompt (REQ-FUNC-90aa3568, spec "Machine block"). */
export function renderMachineBlock(snapshot: MachineSnapshot): string {
  const lines = ["Machine (recorded when this session started; not refreshed):"];
  const { system, git, serial } = snapshot;
  if (system.state === "known") {
    lines.push(
      `- OS: ${system.os}, version ${system.version}${system.build ? `, build ${system.build}` : ""}, ${system.arch}`,
      `- CPU: ${system.cpu}, ${system.cores} logical cores`,
      `- RAM: ${(system.memoryBytes / GIB).toFixed(1)} GiB total`,
    );
  } else lines.push("- OS, CPU and RAM: unavailable");
  lines.push(`- Workbench folder: ${snapshot.folders.workbench}`);
  lines.push(
    `- Additional folders: ${snapshot.folders.additional.length ? snapshot.folders.additional.join("; ") : "none"}`,
  );
  if (git.state === "repository") {
    const parts = [git.branch ? `branch ${git.branch}` : "detached"];
    if (git.commit) parts.push(`commit ${git.commit}`);
    parts.push(
      git.changes === undefined
        ? "uncommitted changes unavailable"
        : git.changes
          ? "uncommitted changes"
          : "no uncommitted changes",
    );
    lines.push(`- Git: ${parts.join(", ")}`);
  } else lines.push(`- Git: ${git.state === "none" ? "not a Git repository" : "unavailable"}`);
  if (serial.state === "unavailable") lines.push("- Serial ports: unavailable");
  else if (!serial.ports.length) lines.push("- Serial ports: none found");
  else {
    lines.push("- Serial ports:");
    for (const port of serial.ports) {
      const parts = [
        port.description,
        port.manufacturer,
        port.usb && `USB ${port.usb.vendorId}:${port.usb.productId}`,
      ].filter((part): part is string => !!part);
      lines.push(`  - ${port.name}${parts.length ? `: ${parts.join("; ")}` : ""}`);
    }
  }
  return lines.join("\n");
}

/**
 * The line that starts the model's copy of a user message while Environment context is on (REQ-FUNC-ccb22310):
 * local date, time, IANA zone and UTC offset at the message's send time.
 */
export function localTimeLine(
  timestamp: number,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    })
      .formatToParts(new Date(timestamp))
      .map((part) => [part.type, part.value]),
  );
  const offset = /^GMT([+-]\d{2}:\d{2})$/.exec(parts.timeZoneName ?? "")?.[1] ?? "+00:00";
  return `[Local time: ${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} ${timeZone} (UTC${offset})]`;
}
