import { constants, realpathSync } from "node:fs";
import {
  type FileHandle,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";
import {
  type ProgramRunInfo,
  type ProgramRunLog,
  type ProgramRunRecord,
  programRunIdSchema,
  programRunRecordSchema,
  serialPortKey,
  veraError,
} from "@vera/shared";
import { monotonicFactory } from "ulid";
import type { Clock, ProcessExit, ProcessHost } from "../ports.js";
import { PathGuard } from "../workbench/path-guard.js";
import type { HeldLeases, LeaseClaim, ResourceLeases } from "./leases.js";
import { hostVariable, killProcessTree } from "./process-tree.js";
import {
  LineEndTrimmer,
  type OutputDecoder,
  outputDecoders,
  RedrawCollapser,
  TailBuffer,
} from "./run-output.js";
import { commandEnvironment } from "./shell.js";

export interface RunRequest {
  windowsVerbatimArguments?: boolean;
  trimLineEnds?: boolean;
  command?: string;
  commandEnvironment?: () => Record<string, string>;
  launcherCwd?: string;
  sessionId: string;
  workbench: string;
  excludedRoots?: readonly string[];
  pathGuard?: PathGuard;
  executable: string;
  args: readonly string[];
  programArgs?: readonly string[];
  cwd?: string;
  privateCwd?: string;
  env?: Readonly<Record<string, string>>;
  input?: string;
  timeoutMs?: number;
  tailChars?: number;
  background?: boolean;
  signal?: AbortSignal;
  beforeSpawn?: () => Promise<void>;
  label?: { plugin: string; program: string; args: readonly string[] };
  toolCallId?: string;
  turnId?: string;
  parent?: string;
  lease?:
    | {
        claims: readonly LeaseClaim[];
        graceMs: number;
        cleanup?: { args: readonly string[]; timeoutMs: number; shown?: readonly string[] } | undefined;
      }
    | undefined;
}
export type PhysicalState = "unchanged" | "confirmed" | "unknown";
export const RUN_STOP_UNCONFIRMED = "STOP_UNCONFIRMED";
export const RUN_NOT_STARTED = "NOT_STARTED";
const endState = (result: Pick<RunResult, "stopped" | "timedOut">) =>
  result.stopped ? ("stopped" as const) : result.timedOut ? ("timedOut" as const) : ("exited" as const);
const WINDOWS_EXIT_GRACE_MS = 2500;
export interface RunResult {
  runId: string;
  exitCode: number | null;
  signal: string | null;
  error?: string;
  durationMs: number;
  output: string;
  truncated: boolean;
  log: string;
  timedOut: boolean;
  stopped: boolean;
  physical?: PhysicalState;
  cleanup?: "none" | "separate" | "failed";
}
export interface RunRead {
  stopped?: true;
  output: string;
  partial?: string;
  truncated: boolean;
  running: boolean;
  error?: string;
  timedOut?: true;
  acknowledge?: () => void;
  exitCode?: number | null;
  physical?: PhysicalState;
  cleanup?: RunResult["cleanup"];
}
export interface ProgramRun {
  readonly id: string;
  readonly done: Promise<RunResult>;
  read(consume?: boolean, maxChars?: number): RunRead;
  stop(): Promise<RunResult>;
}

function readRun(
  tail: TailBuffer,
  result: RunResult | undefined,
  consume: boolean,
  maxChars?: number,
): RunRead {
  return {
    ...tail.read(consume, maxChars),
    running: !result,
    ...(result?.stopped && { stopped: true }),
    ...(result?.timedOut && { timedOut: true }),
    ...(result?.error && { error: result.error }),
    ...(result && { exitCode: result.exitCode }),
    ...(result?.physical && { physical: result.physical, cleanup: result.cleanup ?? "none" }),
  };
}
export interface ProgramRunnerOptions {
  host: ProcessHost;
  clock: Pick<Clock, "sleep">;
  toolPaths?: readonly string[];
  tailChars?: number;
  maxBackground?: number;
  logsKept?: number;
  logBytes?: number;
  killGraceMs?: number;
  id?: () => string;
  now?: () => Date;
  devicePath?: (path: string) => string;
  leases?: ResourceLeases | undefined;
  limits?: () => Partial<Pick<RunnerSettings, "maxBackground" | "logsKept" | "logBytes">>;
  keepLog?: (workbench: string) => boolean;
  observe?: (event: RunObservation) => void;
}
export interface RunObservation {
  kind: "start" | "end";
  workbench: string;
  runId: string;
  sessionId: string;
  toolCallId?: string;
  turnId?: string;
  plugin?: string;
  program?: string;
  command: boolean;
  background: boolean;
  startedAt: string;
  end?: "exited" | "stopped" | "timedOut";
  exitCode?: number | null;
  error?: string;
  durationMs?: number;
  outputChars?: number;
  resultTruncated?: boolean;
  logTruncated?: boolean;
  logKept?: boolean;
}
type RunnerSettings = Required<
  Omit<ProgramRunnerOptions, "id" | "leases" | "limits" | "keepLog" | "observe">
> &
  Pick<ProgramRunnerOptions, "leases"> & {
    keepLog: ProgramRunnerOptions["keepLog"] | undefined;
    observe: ProgramRunnerOptions["observe"] | undefined;
  };
export const RUN_LOG_NOT_KEPT =
  "[VERA] The output of this successful run was not kept (Settings > Advanced > Keep output of successful runs).\n";

const RUN_FILE = /^([0-9A-HJKMNP-TV-Z]{26})\.(?:log|json)$/;
const PRUNE_BATCH_SIZE = 8;
const RUN_RECORD = /^[0-9A-HJKMNP-TV-Z]{26}\.json$/;
const LISTED = 50;
const RECORD_BYTES = 512 * 1024;
export const RUN_LOG_BYTES = 1024 * 1024;
const LINE_ALIGN_BYTES = 4096;
interface PrivateCaptureRequest {
  executable: string;
  args: readonly string[];
  cwd: string;
  env: Readonly<Record<string, string>>;
  maxBytes: number;
  signal: AbortSignal;
  stopAfterMs?: number;
}
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const COM_PORT = /^(?:\\\\\.\\)?(com\d+)$/i;
const DEVICE_PORT = /^\/dev\/(?:tty\S*|serial\/by-id\/.+)$/;
const CONN = /(?:^|:)conn=([^:]+)/i;
const CONTROL_BYTES = 64 * 1024;
const LOG_TRUNCATED = "\n[VERA] log truncated: size limit reached, the run continues\n";
const thrown = (code: "BUSY" | "DENIED", params: Record<string, string | number>) => ({
  ...veraError(code),
  params,
});

export function serialPorts(args: readonly string[], devicePath?: (path: string) => string): string[] {
  const ports = new Set<string>();
  for (const arg of args) {
    const equals = arg.indexOf("=");
    const values = arg.startsWith("-") && equals > 0 ? [arg, arg.slice(equals + 1)] : [arg];
    for (const value of [...values]) {
      const conn = CONN.exec(value)?.[1];
      if (conn) values.push(conn);
    }
    for (const value of values) {
      const com = COM_PORT.exec(value)?.[1];
      if (com) ports.add(com.toUpperCase());
      else if (DEVICE_PORT.test(value)) ports.add(resolveDevice(value, devicePath));
    }
  }
  return [...ports];
}
const VOLUME_OPTION = "--volume";
const DRIVE = /^([A-Za-z]):[\\/]?$/;
function volumeNames(
  args: readonly string[],
  resolve?: (path: string) => string,
): { alias: string; key: string }[] {
  const found = new Map<string, string>();
  for (const [index, arg] of args.entries()) {
    const value = arg.startsWith(`${VOLUME_OPTION}=`)
      ? arg.slice(VOLUME_OPTION.length + 1)
      : arg === VOLUME_OPTION
        ? args[index + 1]
        : undefined;
    if (!value) continue;
    const drive = DRIVE.exec(value)?.[1];
    let name = drive ? `${drive.toUpperCase()}:` : value;
    if (!drive && resolve && (value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value))) {
      try {
        name = resolve(value);
      } catch {
        name = value;
      }
    }
    if (!drive) name = name.replace(/(?<=.)[\\/]+$/, "");
    const key = `volume:${name}`;
    if (!found.has(key)) found.set(key, value);
  }
  return [...found].map(([key, alias]) => ({ alias, key }));
}
export function volumeKeys(args: readonly string[], resolve?: (path: string) => string): string[] {
  return volumeNames(args, resolve).map((volume) => volume.key);
}
function resolveDevice(path: string, devicePath: ((path: string) => string) | undefined): string {
  if (!devicePath) return path;
  try {
    const resolved = devicePath(path);
    return resolved.startsWith("/dev/") ? resolved : path;
  } catch {
    return path;
  }
}

export function probeKeys(args: readonly string[]): string[] {
  const keys = new Set<string>();
  for (const [index, arg] of args.entries()) {
    const value = arg === "--probe" ? args[index + 1] : arg.startsWith("--probe=") ? arg.slice(8) : undefined;
    if (value) keys.add(`probe:${value.toLowerCase()}`);
  }
  return [...keys];
}

export function sameProbe(left: string, right: string): boolean {
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  return long === short || long.startsWith(`${short}:`) || long.startsWith(`${short}-`);
}

const UV_OWNED = /^(?:UV_|PYTHONHOME$|PYTHONPATH$|VIRTUAL_ENV$)/i;

export function programEnvironment(
  host: ProcessHost,
  toolPaths: readonly string[],
  own: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const windows = host.platform === "win32";
  const same = (left: string, right: string) =>
    windows ? left.toUpperCase() === right.toUpperCase() : left === right;
  const env: Record<string, string> = {};
  const set = (name: string, value: string) => {
    for (const key of Object.keys(env)) if (same(key, name)) delete env[key];
    env[name] = value;
  };
  const uv = Object.keys(own).some((name) => /^UV_/i.test(name));
  for (const [name, value] of Object.entries(commandEnvironment(host.env)))
    if (!name.startsWith("=") && !(uv && UV_OWNED.test(name))) set(name, value);
  const path = [...toolPaths, hostVariable(host, "PATH")].filter(Boolean).join(windows ? ";" : ":");
  if (path) set("PATH", path);
  for (const [name, value] of Object.entries(own)) set(name, value);
  set("PYTHONUTF8", "1");
  set("NO_COLOR", "1");
  return env;
}

interface ActiveRun extends ProgramRun {
  readonly background: boolean;
  readonly sessionId: string;
  readonly workbench: string;
  readonly ports: readonly string[];
  readonly claimKeys: ReadonlySet<string>;
  readonly portKeys: ReadonlySet<string>;
  readonly volumeKeys: ReadonlySet<string>;
}

class Run implements ActiveRun {
  readonly done: Promise<RunResult>;
  readonly background: boolean;
  readonly workbench: string;
  readonly ports: string[];
  readonly claimKeys: Set<string>;
  readonly portKeys: Set<string>;
  readonly probes: string[];
  readonly volumes: { alias: string; key: string }[];
  readonly volumeKeys: Set<string>;
  held: HeldLeases | undefined;
  control: string | undefined;
  private physical: PhysicalState | undefined;
  private cleanup: RunResult["cleanup"];
  private cwd: string | undefined;
  private graceTimer: ReturnType<typeof setTimeout> | undefined;
  private settle!: (result: RunResult) => void;
  private result: RunResult | undefined;
  private reason: "timedOut" | "stopped" | undefined;
  private pid: number | undefined;
  private processExit: Promise<ProcessExit> | undefined;
  private exited = false;
  private started = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private file: FileHandle | undefined;
  private folder: string | undefined;
  private startedAt: string | undefined;
  private writing = Promise.resolve();
  private logged = 0;
  private logKept = true;
  private observedStart = false;
  private recorded = false;
  private readonly decoders: Record<"stdout" | "stderr", OutputDecoder>;
  private readonly redraws = { stdout: new RedrawCollapser(), stderr: new RedrawCollapser() };
  private readonly lineEnds: Record<"stdout" | "stderr", LineEndTrimmer> | undefined;
  private readonly tail: TailBuffer;
  private readonly abort = () => this.kill("stopped");
  private stopUnconfirmed = false;
  private stopOutcome: Promise<RunResult> | undefined;
  private notifyStopFailure: ((result: RunResult) => void) | undefined;
  private readonly boundedWindowsStop: boolean;

  constructor(
    readonly id: string,
    readonly request: RunRequest,
    private readonly runner: ProgramRunner,
    private readonly settings: RunnerSettings,
  ) {
    this.decoders = outputDecoders(settings.host);
    this.background = request.background === true;
    this.boundedWindowsStop = settings.host.platform === "win32";
    this.workbench = runner.key(request.workbench);
    this.ports = serialPorts(
      request.programArgs ?? request.args,
      settings.host.platform === "win32" ? undefined : settings.devicePath,
    );
    this.claimKeys = new Set(request.lease?.claims.flatMap((claim) => claim.keys) ?? []);
    this.probes = probeKeys(request.programArgs ?? request.args);
    this.portKeys = new Set([...this.ports.map(serialPortKey), ...this.probes]);
    this.volumes = volumeNames(request.programArgs ?? request.args, settings.devicePath);
    this.volumeKeys = new Set(this.volumes.map((volume) => volume.key));
    this.tail = new TailBuffer(request.tailChars ?? settings.tailChars);
    this.lineEnds = request.trimLineEnds
      ? { stdout: new LineEndTrimmer(), stderr: new LineEndTrimmer() }
      : undefined;
    this.done = new Promise((resolve) => {
      this.settle = resolve;
    });
  }

  get log(): string {
    return `.vera/runs/${this.id}.log`;
  }

  get sessionId(): string {
    return this.request.sessionId;
  }

  async begin(): Promise<void> {
    const { host } = this.settings;
    const guard =
      this.request.pathGuard ??
      (await PathGuard.create(
        this.request.workbench,
        this.request.workbench,
        "workbench",
        undefined,
        this.request.excludedRoots,
      ));
    const locate = async () => {
      const privateCwd = this.request.privateCwd;
      if (privateCwd === undefined) return (await guard.resolve(this.request.cwd ?? ".")).absolute;
      const rest = relative(guard.root, privateCwd);
      if (
        !isAbsolute(privateCwd) ||
        this.request.cwd !== undefined ||
        !rest ||
        rest === ".." ||
        rest.startsWith(`..${sep}`) ||
        isAbsolute(rest) ||
        (await realpath(privateCwd)) !== privateCwd
      )
        throw Error("Private working directory is unavailable.");
      return privateCwd;
    };
    let cwd: string;
    try {
      cwd = await locate();
      if (!(await stat(cwd)).isDirectory()) throw Error("Not a directory.");
    } catch {
      throw thrown("DENIED", { cwd: this.request.cwd ?? "." });
    }
    this.cwd = cwd;
    const runs = join(guard.root, ".vera", "runs");
    await mkdir(runs, { recursive: true });
    const info = await lstat(runs);
    if (!info.isDirectory() || info.isSymbolicLink()) throw thrown("DENIED", { path: ".vera/runs" });
    this.folder = runs;
    this.file = await open(join(runs, `${this.id}.log`), "w");
    await this.runner.prune(runs);
    this.request.signal?.addEventListener("abort", this.abort, { once: true });
    if (this.request.signal?.aborted) this.reason = "stopped";
    if (this.reason) {
      await this.finish({ code: null, signal: null });
      return;
    }
    await this.record();
    this.recorded = true;
    this.observe("start");
    try {
      await this.request.beforeSpawn?.();
    } catch (error) {
      this.write("[VERA] The program did not start: a check before starting it failed.\n");
      await this.writing;
      throw error;
    }
    if ((await locate()) !== cwd) throw thrown("DENIED", { cwd: this.request.cwd ?? "." });
    if (!(await stat(cwd)).isDirectory()) throw thrown("DENIED", { cwd: this.request.cwd ?? "." });
    guard.assertAuthorized();
    if (this.request.signal?.aborted) this.reason = "stopped";
    if (this.reason) {
      await this.finish({ code: null, signal: null });
      return;
    }
    this.started = performance.now();
    const child = host.spawn(this.request.executable, this.request.args, {
      cwd: this.request.launcherCwd ?? cwd,
      env:
        this.request.commandEnvironment?.() ??
        programEnvironment(host, this.settings.toolPaths, { ...this.request.env, ...this.supervisionEnv() }),
      group: host.platform !== "win32",
      output: (stream, chunk) => this.appendStream(stream, this.decoders[stream].write(chunk)),
      ...(this.request.input === undefined ? {} : { input: this.request.input }),
      ...(this.request.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    });
    this.pid = child.pid;
    this.processExit = child.exit;
    if (this.request.timeoutMs !== undefined)
      this.timer = setTimeout(() => this.kill("timedOut"), this.request.timeoutMs);
    void child.exit.then((exit) => this.finish(exit));
  }

  async abandon(): Promise<void> {
    this.request.signal?.removeEventListener("abort", this.abort);
    await this.writing;
    await this.file?.close().catch(() => {});
    const result = this.snapshot({
      code: null,
      signal: null,
      ...(this.recorded ? { error: RUN_NOT_STARTED } : {}),
    });
    if (this.recorded) {
      await this.record(result);
      this.observe("end", result);
    }
    this.settle(result);
  }

  read(consume = true, maxChars?: number): RunRead {
    const partial = this.result
      ? ""
      : [this.redraws.stdout.pending, this.redraws.stderr.pending].filter(Boolean).join("\n");
    return {
      ...readRun(this.tail, this.result, consume, maxChars),
      ...(partial && { partial }),
      ...(this.stopUnconfirmed && {
        error: RUN_STOP_UNCONFIRMED,
        ...(this.reason === "timedOut" && { timedOut: true as const }),
      }),
    };
  }

  stop(): Promise<RunResult> {
    this.kill("stopped");
    return this.waitForResult();
  }

  waitForResult(): Promise<RunResult> {
    if (!this.boundedWindowsStop) return this.done;
    this.stopOutcome ??= new Promise((resolve) => {
      this.notifyStopFailure = resolve;
    });
    return Promise.race([this.done, this.stopOutcome]);
  }

  private killing: Promise<unknown> | undefined;
  private orphaned = false;

  private kill(reason: "timedOut" | "stopped"): void {
    if (this.exited || (this.reason && !(this.boundedWindowsStop && this.stopUnconfirmed))) return;
    this.reason ??= reason;
    if (this.pid === undefined) return;
    const pid = this.pid;
    const { host, clock, killGraceMs } = this.settings;
    const treeKill = () => {
      if (this.exited) return;
      this.stopUnconfirmed = false;
      const killing = killProcessTree(host, pid, clock, killGraceMs);
      this.killing = this.boundedWindowsStop ? this.checkWindowsStop(killing) : killing.catch(() => {});
    };
    const { lease } = this.request;
    if (!lease || !this.control) {
      treeKill();
      return;
    }
    const stop = join(this.control, "stop");
    void writeFile(`${stop}.tmp`, reason)
      .then(() => rename(`${stop}.tmp`, stop))
      .catch(() => {});
    this.graceTimer = setTimeout(treeKill, lease.graceMs);
  }

  private async checkWindowsStop(killing: Promise<boolean>): Promise<void> {
    const confirmed = await killing.catch(() => false);
    if (!this.exited) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const grace = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, WINDOWS_EXIT_GRACE_MS);
      });
      await Promise.race([this.processExit, grace]).finally(() => clearTimeout(timer));
    }
    if (confirmed && this.exited) return;
    this.stopUnconfirmed = true;
    this.write(
      `\n[VERA] Could not confirm that the ${this.request.command === undefined ? "program" : "command"} stopped.\n`,
    );
    if (this.exited) return;
    const notify = this.notifyStopFailure;
    this.stopOutcome = undefined;
    this.notifyStopFailure = undefined;
    notify?.({
      ...this.snapshot({ code: null, signal: null, error: RUN_STOP_UNCONFIRMED }),
      stopped: false,
    });
  }

  private supervisionEnv(): Record<string, string> {
    if (!this.control) return {};
    const states = Object.entries(this.held?.states ?? {});
    return {
      VERA_RUN_CONTROL: this.control,
      ...(states.length > 0
        ? {
            VERA_RESOURCE_STATE: JSON.stringify(
              Object.fromEntries(
                states.map(([alias, { state, since, runId, reason }]) => [
                  alias,
                  { state, since, runId, reason },
                ]),
              ),
            ),
          }
        : {}),
    };
  }

  private async supervise(): Promise<void> {
    const { lease } = this.request;
    const held = this.held;
    if (!held) return;
    if (!lease) {
      await held.release();
      return;
    }
    try {
      const report = this.control ? await readControlState(this.control) : undefined;
      const actuates = lease.claims.some((claim) => claim.actuates);
      const reported = report?.phase === "released" ? report.physical : undefined;
      if (this.pid === undefined || !actuates) {
        this.physical = this.pid !== undefined && reported === "confirmed" ? "confirmed" : "unchanged";
        this.cleanup = "none";
      } else if (reported === "confirmed" || reported === "unchanged") {
        this.physical = reported;
        this.cleanup = "none";
      } else {
        this.physical = (await this.runCleanup()) ? "confirmed" : "unknown";
        this.cleanup = this.physical === "confirmed" ? "separate" : "failed";
      }
      if (this.orphaned && actuates) this.physical = "unknown";
      if (this.physical === "unknown")
        await held.markUnknown(this.orphaned ? "descendants-running" : "cleanup-failed").catch(() => {});
      if (this.physical === "confirmed") await held.clear().catch(() => {});
      this.write(`\n[VERA] Physical state: ${this.physical}\n`);
    } finally {
      await held.release();
      await this.settings.leases?.removeControl(this.id);
    }
  }

  private async runCleanup(): Promise<boolean> {
    const cleanup = this.request.lease?.cleanup;
    const leases = this.settings.leases;
    if (!cleanup || !leases || !this.cwd) return false;
    const { host, clock, killGraceMs } = this.settings;
    const id = `${this.id}-cleanup`;
    let control: string;
    try {
      control = await leases.controlFolder(id);
    } catch {
      return false;
    }
    try {
      this.write(`\n[VERA] Cleanup: ${(cleanup.shown ?? cleanup.args).join(" ")}\n`);
      const decoders = outputDecoders(host);
      const child = host.spawn(this.request.executable, cleanup.args, {
        cwd: this.cwd,
        env: programEnvironment(host, this.settings.toolPaths, {
          ...this.request.env,
          VERA_RUN_CONTROL: control,
          VERA_CLEANUP_OF: this.id,
        }),
        group: host.platform !== "win32",
        output: (stream, chunk) => this.append(decoders[stream].write(chunk)),
      });
      let ended = false;
      const timer = setTimeout(() => {
        if (!ended && child.pid !== undefined)
          void killProcessTree(host, child.pid, clock, killGraceMs).catch(() => {});
      }, cleanup.timeoutMs);
      const exit = await child.exit;
      ended = true;
      clearTimeout(timer);
      this.append(decoders.stdout.end());
      this.append(decoders.stderr.end());
      if (exit.error) this.write(`\n[VERA] The cleanup could not start: ${exit.error}\n`);
      const report = await readControlState(control);
      return report?.phase === "released" && report.physical === "confirmed";
    } finally {
      await leases.removeControl(id);
    }
  }

  private appendStream(stream: "stdout" | "stderr", decoded: string): void {
    const text = this.lineEnds ? this.lineEnds[stream].push(decoded) : decoded;
    this.append(text, this.redraws[stream].push(text));
  }

  private append(text: string, shown = text): void {
    if (shown) this.tail.push(shown);
    if (!text) return;
    if (this.logged > this.settings.logBytes) return;
    this.logged += Buffer.byteLength(text);
    this.write(this.logged > this.settings.logBytes ? `${text}${LOG_TRUNCATED}` : text);
  }

  private write(text: string): void {
    const file = this.file;
    if (!file) return;
    this.writing = this.writing
      .then(() => file.write(text))
      .then(
        () => {},
        () => {},
      );
  }

  private async finish(exit: ProcessExit): Promise<void> {
    this.exited = true;
    if (this.settings.host.platform === "win32") await this.killing;
    clearTimeout(this.timer);
    clearTimeout(this.graceTimer);
    this.request.signal?.removeEventListener("abort", this.abort);
    for (const stream of ["stdout", "stderr"] as const) {
      this.appendStream(stream, this.decoders[stream].end());
      const held = this.lineEnds?.[stream].end() ?? "";
      if (held) this.append(held, this.redraws[stream].push(held));
      this.append("", this.redraws[stream].end());
    }
    if (exit.error) this.write(`\n[VERA] The program could not start: ${exit.error}\n`);
    if (exit.orphaned && this.held) await this.endDescendants();
    await this.supervise();
    await this.writing;
    await this.file?.close().catch(() => {});
    this.result = this.snapshot(this.stopUnconfirmed ? { ...exit, error: RUN_STOP_UNCONFIRMED } : exit);
    await this.reduceLog(this.result);
    if (!this.logKept) this.result = { ...this.result, output: this.tail.text(false) };
    await this.record(this.result);
    this.observe("end", this.result);
    this.runner.release(this.id);
    this.settle(this.result);
  }

  private async endDescendants(): Promise<void> {
    const { host, clock, killGraceMs } = this.settings;
    if (this.pid === undefined) return;
    if (host.platform !== "win32") {
      await killProcessTree(host, this.pid, clock, killGraceMs).catch(() => {});
      this.write(
        "\n[VERA] The program exited while processes it started were still running; VERA stopped them.\n",
      );
      return;
    }
    this.orphaned = true;
    this.write(
      "\n[VERA] The program exited while processes it started were still running; VERA cannot stop them once the program has ended.\n",
    );
  }

  private async reduceLog(result: RunResult): Promise<void> {
    if (!this.folder || result.exitCode !== 0 || endState(result) !== "exited" || result.error !== undefined)
      return;
    let keep = true;
    try {
      keep = this.settings.keepLog?.(this.request.workbench) ?? true;
    } catch {}
    if (keep) return;
    try {
      await writeFile(join(this.folder, `${this.id}.log`), RUN_LOG_NOT_KEPT);
      this.logKept = false;
    } catch {}
  }

  private observe(kind: "start" | "end", result?: RunResult): void {
    const observer = this.settings.observe;
    if (!observer) return;
    this.startedAt ??= this.settings.now().toISOString();
    if (kind === "end" && !this.observedStart) this.observe("start");
    if (kind === "start") this.observedStart = true;
    const { label, toolCallId, turnId } = this.request;
    try {
      observer({
        kind,
        workbench: this.request.workbench,
        runId: this.id,
        sessionId: this.request.sessionId,
        ...(toolCallId ? { toolCallId } : {}),
        ...(turnId ? { turnId } : {}),
        ...(label ? { plugin: label.plugin, program: label.program } : {}),
        command: this.request.command !== undefined,
        background: this.background,
        startedAt: this.startedAt,
        ...(result
          ? {
              end: endState(result),
              exitCode: result.exitCode,
              ...(result.error === undefined ? {} : { error: result.error.slice(0, 256) }),
              durationMs: result.durationMs,
              outputChars: this.tail.total,
              resultTruncated: result.truncated,
              logTruncated: this.logged > this.settings.logBytes,
              logKept: this.logKept,
            }
          : {}),
      });
    } catch {}
  }

  private async record(result?: RunResult): Promise<void> {
    if (!this.folder) return;
    this.startedAt ??= this.settings.now().toISOString();
    const { label } = this.request;
    const record: ProgramRunRecord = {
      format: 1,
      id: this.id,
      sessionId: this.request.sessionId,
      ...(label ? { plugin: label.plugin, program: label.program } : {}),
      args: [...(label?.args ?? [])],
      ...(this.request.command && this.cwd ? { command: { text: this.request.command, cwd: this.cwd } } : {}),
      background: this.background,
      ...(this.request.toolCallId ? { toolCallId: this.request.toolCallId.slice(0, 256) } : {}),
      ...(this.request.turnId ? { turnId: this.request.turnId.slice(0, 256) } : {}),
      startedAt: this.startedAt,
      ...(result
        ? {
            end: endState(result),
            exitCode: result.exitCode,
            ...(result.error === undefined ? {} : { error: result.error.slice(0, 256) }),
            durationMs: result.durationMs,
            logTruncated: this.logged > this.settings.logBytes,
            ...(this.logKept ? {} : { logKept: false as const }),
          }
        : {}),
    };
    const path = join(this.folder, `${this.id}.json`);
    const temporary = `${path}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(record));
      await rename(temporary, path);
    } catch {
      await rm(temporary, { force: true }).catch(() => {});
      await writeFile(path, JSON.stringify(record)).catch(() => {});
    }
  }

  private snapshot(exit: ProcessExit): RunResult {
    const output = this.tail.text();
    return {
      runId: this.id,
      exitCode: exit.code,
      signal: exit.signal,
      ...(exit.error === undefined ? {} : { error: exit.error }),
      durationMs: this.started ? Math.round(performance.now() - this.started) : 0,
      output,
      truncated: this.tail.total > output.length,
      log: this.log,
      timedOut: this.reason === "timedOut",
      stopped: this.reason === "stopped",
      ...(this.physical ? { physical: this.physical, cleanup: this.cleanup ?? "none" } : {}),
    };
  }
}

export interface HoldRequest {
  sessionId: string;
  workbench: string;
  background?: boolean;
  claims: readonly LeaseClaim[];
  label?: { plugin: string; program: string; args: readonly string[] };
  toolCallId?: string;
  turnId?: string;
  onStop(): void;
}
export interface RunHold extends ProgramRun {
  readonly held: HeldLeases | undefined;
  write(text: string): void;
  finish(end: {
    exitCode: number | null;
    stopped?: boolean;
    timedOut?: boolean;
    physical?: PhysicalState;
  }): Promise<RunResult>;
}

class Hold implements ActiveRun, RunHold {
  readonly done: Promise<RunResult>;
  readonly background: boolean;
  readonly workbench: string;
  readonly ports: readonly string[] = [];
  readonly claimKeys: ReadonlySet<string>;
  readonly portKeys: ReadonlySet<string>;
  readonly volumeKeys: ReadonlySet<string> = new Set();
  held: HeldLeases | undefined;
  private settle!: (result: RunResult) => void;
  private result: RunResult | undefined;
  private stopping = false;
  private started = 0;
  private startedAt: string | undefined;
  private file: FileHandle | undefined;
  private folder: string | undefined;
  private writing = Promise.resolve();
  private readonly tail: TailBuffer;

  constructor(
    readonly id: string,
    readonly request: HoldRequest,
    private readonly runner: ProgramRunner,
    private readonly settings: RunnerSettings,
  ) {
    this.background = request.background === true;
    this.workbench = runner.key(request.workbench);
    this.claimKeys = new Set(request.claims.flatMap((claim) => claim.keys));
    this.portKeys = this.claimKeys;
    this.tail = new TailBuffer(settings.tailChars);
    this.done = new Promise((resolve) => {
      this.settle = resolve;
    });
  }

  get sessionId(): string {
    return this.request.sessionId;
  }

  get log(): string {
    return `.vera/runs/${this.id}.log`;
  }

  nameOf(key: string): string {
    return this.request.claims.find((claim) => claim.keys.includes(key))?.alias ?? key;
  }

  async begin(): Promise<void> {
    const guard = await PathGuard.create(this.request.workbench);
    const runs = join(guard.root, ".vera", "runs");
    await mkdir(runs, { recursive: true });
    const info = await lstat(runs);
    if (!info.isDirectory() || info.isSymbolicLink()) throw thrown("DENIED", { path: ".vera/runs" });
    this.folder = runs;
    this.file = await open(join(runs, `${this.id}.log`), "w");
    await this.runner.prune(runs);
    this.started = performance.now();
    await this.record();
    this.observe("start");
  }

  abandon(): void {
    void this.file?.close().catch(() => {});
    this.settle(this.snapshot(null));
  }

  write(text: string): void {
    if (!text || this.result) return;
    this.tail.push(text);
    const file = this.file;
    if (!file) return;
    this.writing = this.writing
      .then(() => file.write(text))
      .then(
        () => {},
        () => {},
      );
  }

  read(consume = true, maxChars?: number): RunRead {
    return readRun(this.tail, this.result, consume, maxChars);
  }

  stop(): Promise<RunResult> {
    if (!this.stopping && !this.result) {
      this.stopping = true;
      try {
        this.request.onStop();
      } catch {}
    }
    return this.done;
  }

  async finish(end: Parameters<RunHold["finish"]>[0]): Promise<RunResult> {
    if (this.result) return this.result;
    await this.writing;
    await this.file?.close().catch(() => {});
    this.result = this.snapshot(end.exitCode, end);
    await this.record(this.result);
    this.observe("end", this.result);
    await this.held?.release();
    this.runner.release(this.id);
    this.settle(this.result);
    return this.result;
  }

  private snapshot(exitCode: number | null, end?: Parameters<RunHold["finish"]>[0]): RunResult {
    const output = this.tail.text();
    return {
      runId: this.id,
      exitCode,
      signal: null,
      durationMs: this.started ? Math.round(performance.now() - this.started) : 0,
      output,
      truncated: this.tail.total > output.length,
      log: this.log,
      timedOut: end?.timedOut === true,
      stopped: end?.stopped === true,
      ...(end?.physical ? { physical: end.physical, cleanup: "none" as const } : {}),
    };
  }

  private observe(kind: "start" | "end", result?: RunResult): void {
    const observer = this.settings.observe;
    if (!observer || !this.startedAt) return;
    const { label, toolCallId, turnId } = this.request;
    try {
      observer({
        kind,
        workbench: this.request.workbench,
        runId: this.id,
        sessionId: this.request.sessionId,
        ...(toolCallId ? { toolCallId } : {}),
        ...(turnId ? { turnId } : {}),
        ...(label ? { plugin: label.plugin, program: label.program } : {}),
        command: false,
        background: this.background,
        startedAt: this.startedAt,
        ...(result
          ? { end: endState(result), exitCode: result.exitCode, durationMs: result.durationMs, logKept: true }
          : {}),
      });
    } catch {}
  }

  private async record(result?: RunResult): Promise<void> {
    if (!this.folder) return;
    this.startedAt ??= this.settings.now().toISOString();
    const { label } = this.request;
    const record: ProgramRunRecord = {
      format: 1,
      id: this.id,
      sessionId: this.request.sessionId,
      ...(label ? { plugin: label.plugin, program: label.program } : {}),
      args: [...(label?.args ?? [])],
      background: this.background,
      ...(this.request.toolCallId ? { toolCallId: this.request.toolCallId.slice(0, 256) } : {}),
      ...(this.request.turnId ? { turnId: this.request.turnId.slice(0, 256) } : {}),
      startedAt: this.startedAt,
      ...(result
        ? {
            end: endState(result),
            exitCode: result.exitCode,
            durationMs: result.durationMs,
          }
        : {}),
    };
    const path = join(this.folder, `${this.id}.json`);
    const temporary = `${path}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(record));
      await rename(temporary, path);
    } catch {
      await rm(temporary, { force: true }).catch(() => {});
      await writeFile(path, JSON.stringify(record)).catch(() => {});
    }
  }
}

async function readControlState(folder: string): Promise<{ phase: string; physical: string } | undefined> {
  try {
    const path = join(folder, "state.json");
    const info = await lstat(path);
    if (!info.isFile() || info.size > CONTROL_BYTES) return undefined;
    const value = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
    if (value.format !== 1 || typeof value.phase !== "string" || typeof value.physical !== "string")
      return undefined;
    return { phase: value.phase, physical: value.physical };
  } catch {
    return undefined;
  }
}

async function runsFolder(workbench: string): Promise<string | undefined> {
  const folder = join(resolve(workbench), ".vera", "runs");
  try {
    const info = await lstat(folder);
    return info.isDirectory() && !info.isSymbolicLink() ? folder : undefined;
  } catch {
    return undefined;
  }
}
async function readRecord(path: string, id: string): Promise<ProgramRunRecord | undefined> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > RECORD_BYTES) return undefined;
    const parsed = programRunRecordSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
    return parsed.success && parsed.data.id === id ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export class ProgramRunner {
  private readonly active = new Map<string, ActiveRun>();
  private readonly settings: RunnerSettings;
  private readonly nextId: () => string;
  private readonly limits: ProgramRunnerOptions["limits"];

  constructor(options: ProgramRunnerOptions) {
    this.limits = options.limits;
    this.settings = {
      host: options.host,
      clock: options.clock,
      toolPaths: options.toolPaths ?? [],
      tailChars: options.tailChars ?? 12_000,
      maxBackground: options.maxBackground ?? 4,
      logsKept: options.logsKept ?? 200,
      logBytes: options.logBytes ?? 64 * 1024 * 1024,
      killGraceMs: options.killGraceMs ?? 3000,
      now: options.now ?? (() => new Date()),
      devicePath: options.devicePath ?? ((path) => realpathSync(path)),
      leases: options.leases,
      keepLog: options.keepLog,
      observe: options.observe,
    };
    this.nextId = options.id ?? monotonicFactory();
  }

  async captureOutput(request: PrivateCaptureRequest) {
    const { stdout, ...result } = await this.captureBytes(request);
    return { ...result, stdout: stdout.toString("utf8") };
  }

  async captureBytes(request: PrivateCaptureRequest) {
    const { host, clock, killGraceMs } = this.settings;
    const { executable, args, cwd, env, maxBytes, signal } = request;
    signal.throwIfAborted();
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let exceeded = false;
    let killing: Promise<unknown> | undefined;
    const kill = () => {
      if (child.pid !== undefined)
        killing ??= killProcessTree(host, child.pid, clock, killGraceMs).catch(() => {});
    };
    const child = host.spawn(executable, args, {
      cwd,
      env: programEnvironment(host, [], env),
      group: host.platform !== "win32",
      output(stream, chunk) {
        if (exceeded) return;
        const remaining = stream === "stdout" ? maxBytes - stdoutBytes : 16_384 - stderrBytes;
        const captured = stream === "stdout" ? stdout : stderr;
        if (remaining > 0) captured.push(Buffer.from(chunk.subarray(0, remaining)));
        if (stream === "stdout") stdoutBytes += chunk.length;
        else stderrBytes += chunk.length;
        if (stdoutBytes > maxBytes || stderrBytes > 16_384) {
          exceeded = true;
          queueMicrotask(kill);
        }
      },
    });
    signal.addEventListener("abort", kill, { once: true });
    if (signal.aborted) kill();
    let exited = false;
    if (request.stopAfterMs !== undefined)
      void clock.sleep(request.stopAfterMs).then(() => {
        if (!exited) kill();
      });
    try {
      const exit = await child.exit;
      exited = true;
      await killing;
      signal.throwIfAborted();
      return {
        exit,
        exceeded,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr).toString("utf8"),
      };
    } finally {
      signal.removeEventListener("abort", kill);
    }
  }

  private refreshLimits(): void {
    const next = this.limits?.() ?? {};
    for (const key of ["maxBackground", "logsKept", "logBytes"] as const) {
      const value = next[key];
      if (value !== undefined && Number.isSafeInteger(value) && value > 0) this.settings[key] = value;
    }
  }

  async start(request: RunRequest): Promise<ProgramRun & { waitForResult(): Promise<RunResult> }> {
    this.refreshLimits();
    const run = new Run(this.nextId(), request, this, this.settings);
    let runs = [...this.active.values()];
    if (request.parent !== undefined) {
      const parent = this.active.get(request.parent);
      if (
        !(parent instanceof Hold) ||
        parent.sessionId !== request.sessionId ||
        parent.workbench !== run.workbench
      )
        throw thrown("DENIED", { reason: "parent" });
      runs = runs.filter((other) => other !== parent);
    }
    this.checkBackground(run.background, request.sessionId, runs);
    for (const port of run.ports) {
      const key = serialPortKey(port);
      const holder = runs.find((other) => other.ports.includes(port) || other.claimKeys.has(key));
      if (holder) throw thrown("BUSY", { handle: holder.id, port });
    }
    for (const key of run.probes) {
      const holder = runs.find(
        (other) =>
          other.claimKeys.has(key) ||
          (other.background && [...other.portKeys].some((held) => sameProbe(held, key))),
      );
      if (holder) throw thrown("BUSY", { handle: holder.id, resource: key.slice("probe:".length) });
    }
    for (const volume of run.volumes) {
      const holder = runs.find(
        (other) => other.volumeKeys.has(volume.key) || other.claimKeys.has(volume.key),
      );
      if (holder) throw thrown("BUSY", { handle: holder.id, resource: volume.alias });
    }
    const { lease } = request;
    const leases = this.settings.leases;
    if (lease) {
      for (const claim of lease.claims) {
        const holder = runs.find((other) =>
          claim.keys.some(
            (key) => other.claimKeys.has(key) || other.portKeys.has(key) || other.volumeKeys.has(key),
          ),
        );
        if (holder) throw thrown("BUSY", { handle: holder.id, resource: claim.alias });
      }
      if (!leases) throw thrown("DENIED", { reason: "leases" });
    }
    const portClaims: LeaseClaim[] = run.ports.map((port) => ({
      kind: "serial",
      alias: port,
      resource: port,
      keys: [serialPortKey(port)],
      actuates: false,
    }));
    for (const volume of run.volumes)
      portClaims.push({
        kind: "volume",
        alias: volume.alias,
        resource: volume.alias,
        keys: [volume.key],
        actuates: false,
      });
    this.active.set(run.id, run);
    try {
      if (leases && (lease || portClaims.length > 0))
        run.held = await leases.acquire([...(lease?.claims ?? []), ...portClaims], {
          sessionId: request.sessionId,
          runId: run.id,
          parent: request.parent,
        });
      if (lease && leases) run.control = await leases.controlFolder(run.id);
      await run.begin();
    } catch (error) {
      this.active.delete(run.id);
      await run.held?.release();
      if (run.control) await leases?.removeControl(run.id);
      await run.abandon();
      throw error;
    }
    return run;
  }

  async run(request: RunRequest): Promise<RunResult> {
    return (await this.start(request)).done;
  }

  private checkBackground(background: boolean, sessionId: string, runs: readonly ActiveRun[]): void {
    if (
      background &&
      runs.filter((other) => other.background && other.sessionId === sessionId).length >=
        this.settings.maxBackground
    )
      throw thrown("BUSY", { limit: this.settings.maxBackground });
  }

  async hold(request: HoldRequest): Promise<RunHold> {
    this.refreshLimits();
    const hold = new Hold(this.nextId(), request, this, this.settings);
    const runs = [...this.active.values()];
    this.checkBackground(hold.background, request.sessionId, runs);
    for (const key of hold.claimKeys) {
      const holder = runs.find(
        (other) =>
          other.claimKeys.has(key) ||
          other.portKeys.has(key) ||
          other.ports.some((port) => serialPortKey(port) === key),
      );
      if (holder) throw thrown("BUSY", { handle: holder.id, resource: hold.nameOf(key) });
    }
    const leases = this.settings.leases;
    if (request.claims.length > 0 && !leases) throw thrown("DENIED", { reason: "leases" });
    this.active.set(hold.id, hold);
    try {
      if (leases && request.claims.length > 0)
        hold.held = await leases.acquire(request.claims, { sessionId: request.sessionId, runId: hold.id });
      await hold.begin();
    } catch (error) {
      this.active.delete(hold.id);
      await hold.held?.release();
      hold.abandon();
      throw error;
    }
    return hold;
  }

  get(handle: string): ProgramRun | undefined {
    return this.active.get(handle);
  }

  stopSession(sessionId: string): Promise<void> {
    return this.stopWhere((run) => run.sessionId === sessionId);
  }

  stopWorkbench(workbench: string): Promise<void> {
    const key = this.key(workbench);
    return this.stopWhere((run) => run.workbench === key);
  }

  stopAll(): Promise<void> {
    return this.stopWhere(() => true);
  }

  /** Whether any run or hold is active. */
  hasRuns(): boolean {
    return this.active.size > 0;
  }

  key(workbench: string): string {
    const absolute = resolve(workbench);
    return this.settings.host.platform === "win32" ? absolute.toLowerCase() : absolute;
  }

  async prune(folder: string): Promise<void> {
    this.refreshLimits();
    const names = await readdir(folder);
    const ids = [...new Set(names.flatMap((name) => RUN_FILE.exec(name)?.[1] ?? []))];
    const excess = ids.length - this.settings.logsKept;
    if (excess <= 0) return;
    ids.sort();
    const files = new Set(names);
    for (let index = 0; index < excess; index += PRUNE_BATCH_SIZE) {
      const batch = ids.slice(index, Math.min(index + PRUNE_BATCH_SIZE, excess));
      await Promise.all(
        batch
          .filter((id) => !this.active.has(id))
          .flatMap((id) => [`${id}.log`, `${id}.json`])
          .filter((name) => files.has(name))
          .map((name) => rm(join(folder, name), { force: true }).catch(() => {})),
      );
    }
  }

  async list(workbench: string): Promise<ProgramRunInfo[]> {
    const folder = await runsFolder(workbench);
    if (!folder) return [];
    const ids = (await readdir(folder))
      .filter((name) => RUN_RECORD.test(name))
      .map((name) => name.slice(0, -5))
      .sort()
      .reverse();
    const runs: ProgramRunInfo[] = [];
    for (const id of ids) {
      if (runs.length >= LISTED) break;
      const record = await readRecord(join(folder, `${id}.json`), id);
      if (!record) continue;
      const { format: _format, ...rest } = record;
      runs.push({
        ...rest,
        state: this.running(workbench, id) ? "running" : (record.end ?? "interrupted"),
        log: `.vera/runs/${id}.log`,
      });
    }
    return runs;
  }

  async log(workbench: string, id: string, maxBytes = RUN_LOG_BYTES): Promise<ProgramRunLog> {
    const folder = programRunIdSchema.safeParse(id).success ? await runsFolder(workbench) : undefined;
    if (!folder) throw veraError("NOT_FOUND");
    const path = join(folder, `${id}.log`);
    let file: FileHandle;
    try {
      if (!(await lstat(path)).isFile()) throw veraError("NOT_FOUND");
      file = await open(path, READ_FLAGS);
    } catch {
      throw veraError("NOT_FOUND");
    }
    try {
      const info = await file.stat();
      if (!info.isFile()) throw veraError("NOT_FOUND");
      const length = Math.min(info.size, maxBytes);
      const buffer = Buffer.alloc(length);
      let total = 0;
      while (total < length) {
        const { bytesRead } = await file.read(buffer, total, length - total, info.size - length + total);
        if (!bytesRead) break;
        total += bytesRead;
      }
      let bytes = buffer.subarray(0, total);
      if (info.size > length) {
        const newline = bytes.indexOf(10);
        let start = 0;
        if (newline >= 0 && newline < LINE_ALIGN_BYTES) start = newline + 1;
        else while (start < 3 && ((bytes[start] ?? 0) & 0xc0) === 0x80) start++;
        bytes = bytes.subarray(start);
      }
      return {
        id,
        text: new TextDecoder().decode(bytes),
        truncated: info.size > length,
        running: this.running(workbench, id),
      };
    } finally {
      await file.close().catch(() => {});
    }
  }

  async stopRun(workbench: string, id: string): Promise<void> {
    const run = this.active.get(id);
    if (!run || !this.running(workbench, id)) throw veraError("NOT_FOUND");
    const result = await run.stop();
    if (result.error === RUN_STOP_UNCONFIRMED)
      throw { ...veraError("INTERNAL"), messageKey: "runs.stopUnconfirmed" };
  }

  private running(workbench: string, id: string): boolean {
    return this.active.get(id)?.workbench === this.key(workbench);
  }

  release(id: string): void {
    this.active.delete(id);
  }

  private async stopWhere(match: (run: ActiveRun) => boolean): Promise<void> {
    await Promise.all([...this.active.values()].filter(match).map((run) => run.stop()));
  }
}
