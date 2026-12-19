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
import { LineEndTrimmer, OutputDecoder, RedrawCollapser, TailBuffer } from "./run-output.js";

export interface RunRequest {
  /** Host-quoted Windows Cmd invocation from the built-in command tool only. */
  windowsVerbatimArguments?: boolean;
  /**
   * Remove spaces and tabs at line ends from the log and the result: Windows PowerShell pads its formatted
   * lines to the width of the console the built-in command tool widens.
   */
  trimLineEnds?: boolean;
  /** Original command text, supplied only by the built-in command tool. */
  command?: string;
  /** Host-filtered full user environment for built-in shell commands only. */
  commandEnvironment?: () => Record<string, string>;
  /**
   * Where the built-in command tool's launcher process starts when it cannot start in the checked cwd
   * (Cmd in a network path); the launcher then enters the checked cwd itself.
   */
  launcherCwd?: string;
  sessionId: string;
  /** Absolute workbench root. */
  workbench: string;
  /** Host-owned agent exclusions; internal program loading retains its own authority. */
  excludedRoots?: readonly string[];
  /** Current host-owned tool policy; standalone callers remain workbench-confined. */
  pathGuard?: PathGuard;
  /** Resolved executable path; the runner never looks a program up by name. */
  executable: string;
  args: readonly string[];
  /** Original program tokens for serial-port locking when args contains a launcher command string. */
  programArgs?: readonly string[];
  /** Workbench-relative cwd, or an absolute outside cwd accepted by the host policy. */
  cwd?: string;
  /** Host-created, link-free directory within the workbench, reserved from ordinary tools. */
  privateCwd?: string;
  /** The program's own variables, already resolved. */
  env?: Readonly<Record<string, string>>;
  /**
   * Host variables this run also receives beyond the allowlist (SSH_AUTH_SOCK for a program declaring sshAgent,
   * REQ-SEC-adb91424), copied when the host has them; the cleanup run receives them too.
   */
  inherit?: readonly string[];
  /**
   * Written to stdin, which is then closed (a credential line, spec REQ-DATA-96d18686 section 1); never logged or
   * recorded. Without it stdin is closed from the start.
   */
  input?: string;
  /** The program opens windows (manifest `gui: true`): pass the host's display variables. */
  display?: boolean;
  /** Kill the process tree after this many milliseconds; no limit when absent. */
  timeoutMs?: number;
  /** Characters of output kept for the result; the runner's own setting when absent. */
  tailChars?: number;
  background?: boolean;
  signal?: AbortSignal;
  /**
   * Awaited after the log opens and immediately before the process starts; a throw abandons the run
   * without starting a process (callers re-check what an approval covered here).
   */
  beforeSpawn?: () => Promise<void>;
  /** What the Runs list shows: the plugin, the program and the agent's arguments (never the executable). */
  label?: { plugin: string; program: string; args: readonly string[] };
  /** The agent tool call and turn that start this run, written into its record (REQ-DATA-a539f49a). */
  toolCallId?: string;
  turnId?: string;
  /**
   * The id of an unfinished plan hold (`ProgramRunner.hold`) of the same session whose operation this run is: the
   * hold's reservations never refuse it, and its lease claims borrow the hold's lease files.
   */
  parent?: string;
  /**
   * Bench resources the run reserves and how it is supervised (spec REQ-DATA-f2cbfc23 §5-6): a stop request
   * `graceMs` before the tree kill, and the authorized cleanup run (full arguments of the same executable).
   */
  lease?:
    | {
        claims: readonly LeaseClaim[];
        graceMs: number;
        cleanup?: { args: readonly string[]; timeoutMs: number; shown?: readonly string[] } | undefined;
      }
    | undefined;
}
/** The physical state of a supervised run's resources when it ended. */
export type PhysicalState = "unchanged" | "confirmed" | "unknown";
export const RUN_STOP_UNCONFIRMED = "STOP_UNCONFIRMED";
/** The end record's error of a run refused by a check after its start record was written. */
export const RUN_NOT_STARTED = "NOT_STARTED";
const endState = (result: Pick<RunResult, "stopped" | "timedOut">) =>
  result.stopped ? ("stopped" as const) : result.timedOut ? ("timedOut" as const) : ("exited" as const);
const WINDOWS_EXIT_GRACE_MS = 2500;
export interface RunResult {
  runId: string;
  exitCode: number | null;
  signal: string | null;
  /** System error code when the executable could not start, or STOP_UNCONFIRMED. */
  error?: string;
  durationMs: number;
  /** The last `tailChars` characters of interleaved stdout and stderr. */
  output: string;
  truncated: boolean;
  /** Workbench-relative path of the full output. */
  log: string;
  timedOut: boolean;
  stopped: boolean;
  /** Supervised runs only: the resources' physical state and whether a separate cleanup ran. */
  physical?: PhysicalState;
  cleanup?: "none" | "separate" | "failed";
}
export interface RunRead {
  /** Present after the run was stopped, including Stop from Runs. */
  stopped?: true;
  /** Output since the previous read, at most `tailChars` characters. */
  output: string;
  /**
   * A running program's line still being redrawn with CR (a progress line): its latest state, which
   * `output` gets only when the line ends. Never consumed by the read (S8).
   */
  partial?: string;
  truncated: boolean;
  running: boolean;
  error?: string;
  timedOut?: true;
  /** Present on a deferred read. Advances through this snapshot once it is delivered. */
  acknowledge?: () => void;
  exitCode?: number | null;
  /** Supervised runs that ended: their physical state and cleanup. */
  physical?: PhysicalState;
  cleanup?: RunResult["cleanup"];
}
export interface ProgramRun {
  /** Run id and background handle; also the log file name. */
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
  /** Managed tool directories, placed before the system PATH. */
  toolPaths?: readonly string[];
  tailChars?: number;
  maxBackground?: number;
  logsKept?: number;
  /** Program output a run log keeps on disk; 64 MiB by default. */
  logBytes?: number;
  killGraceMs?: number;
  /** Run id factory; ULIDs by default, so log names sort by age. */
  id?: () => string;
  /** Start time of run records; the system time by default. */
  now?: () => Date;
  /**
   * The device a Linux serial path names after its links (`/dev/serial/by-id/...` -> `/dev/ttyACM0`); a throw keeps
   * the path as written. The file system's realpath by default.
   */
  devicePath?: (path: string) => string;
  /** The lease registry; runs that claim resources are DENIED without one. */
  leases?: ResourceLeases | undefined;
  /**
   * The host's current Background programs per session, Run logs kept and Run log size, read at each start, hold
   * and prune (REQ-FUNC-dd50ebed, REQ-FUNC-ddcd96b8, REQ-FUNC-1e7d6449); invalid values keep the previous ones.
   */
  limits?: () => Partial<Pick<RunnerSettings, "maxBackground" | "logsKept" | "logBytes">>;
  /**
   * Whether a run of this workbench that exits with code 0 keeps its log, read when the run ends; absent or
   * throwing means it does (REQ-DATA-4b201b44). Every other run always keeps its log.
   */
  keepLog?: (workbench: string) => boolean;
  /** Sees each run's start and end once its record is written (REQ-FUNC-3d74b52d); a throw is ignored. */
  observe?: (event: RunObservation) => void;
}
/** A run's metadata as an observer sees it: identifiers and outcome, never arguments, command text or output. */
export interface RunObservation {
  kind: "start" | "end";
  /** The workbench root the request named. */
  workbench: string;
  runId: string;
  sessionId: string;
  toolCallId?: string;
  turnId?: string;
  plugin?: string;
  program?: string;
  /** A built-in shell command rather than a plugin program. */
  command: boolean;
  background: boolean;
  startedAt: string;
  /** The fields below are present at the end only. */
  end?: "exited" | "stopped" | "timedOut";
  exitCode?: number | null;
  error?: string;
  durationMs?: number;
  /** Characters the program printed, and whether the text returned to the agent left some out. */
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
/** The whole log of a successful run when Keep output of successful runs is off. */
export const RUN_LOG_NOT_KEPT =
  "[VERA] The output of this successful run was not kept (Settings > Advanced > Keep output of successful runs).\n";

/** Variables copied from the host environment (plugins architecture §3.2), plus every LC_* variable. */
// APPDATA and LOCALAPPDATA are where Windows tools keep their per-user data (arduino-cli logs "Unable to get Local App
// Data Folder" without them); they name folders, like USERPROFILE, and hold no secret.
const INHERITED = [
  "SystemRoot",
  "HOME",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LANGUAGE",
  // Where rustup keeps its toolchains and cargo its home: a moved Rust install is found on PATH but runs only with them.
  "RUSTUP_HOME",
  "CARGO_HOME",
  // Behind a corporate proxy a tool reaches its package index or device cloud only with these; they are
  // read in either case, so both spellings are listed for the platforms that tell them apart.
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "all_proxy",
  "SSL_CERT_FILE",
  "REQUESTS_CA_BUNDLE",
  "CURL_CA_BUNDLE",
  // Where an installed SDK or runtime lives: its tools are found on PATH but run only with these.
  "JAVA_HOME",
  "ZEPHYR_BASE",
  "ZEPHYR_SDK_INSTALL_DIR",
  "IDF_PATH",
  "IDF_TOOLS_PATH",
  "PICO_SDK_PATH",
];
/** The desktop session variables a program that opens windows needs (manifest `gui: true`), and only such a program. */
export const DISPLAY_VARIABLES = ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR"] as const;
const RUN_FILE = /^([0-9A-HJKMNP-TV-Z]{26})\.(?:log|json)$/;
const PRUNE_BATCH_SIZE = 8;
const RUN_RECORD = /^[0-9A-HJKMNP-TV-Z]{26}\.json$/;
/** Runs the Runs list returns, newest first. */
const LISTED = 50;
const RECORD_BYTES = 512 * 1024;
/** Default tail of a run log read for the Runs tab. */
export const RUN_LOG_BYTES = 1024 * 1024;
/** A cut log tail starts after its first line break only when the break is this near its start. */
const LINE_ALIGN_BYTES = 4096;
interface PrivateCaptureRequest {
  executable: string;
  args: readonly string[];
  cwd: string;
  env: Readonly<Record<string, string>>;
  maxBytes: number;
  signal: AbortSignal;
  /** End the command after this long and return what it printed until then; for commands that never end. */
  stopAfterMs?: number;
}
/** Opening a log never follows a link (where the system supports it) and never blocks on a FIFO. */
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const COM_PORT = /^(?:\\\\\.\\)?(com\d+)$/i;
const DEVICE_PORT = /^\/dev\/(?:tty\S*|serial\/by-id\/.+)$/;
/** A serial port inside a sigrok-cli driver specification (`driver:conn=COM3:...`). */
const CONN = /(?:^|:)conn=([^:]+)/i;
const CONTROL_BYTES = 64 * 1024;
const LOG_TRUNCATED = "\n[VERA] log truncated: size limit reached, the run continues\n";
const thrown = (code: "BUSY" | "DENIED", params: Record<string, string | number>) => ({
  ...veraError(code),
  params,
});

/**
 * Serial ports an argument list names, alone, as the value of `--name=value` or as `conn=` of a sigrok-cli driver
 * specification; COM names upper-cased, device paths as `devicePath` resolves them (as written when it throws or
 * names no device path).
 */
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
/**
 * Volumes an argument list names with `--volume <value>` or `--volume=<value>` (spec REQ-DATA-f2cbfc23 §2), with
 * their lease keys: a Windows drive as `volume:<LETTER>:`, an absolute path as `resolve` resolves it (as written when
 * it throws), without trailing separators.
 */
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
/** The lease keys of the volumes an argument list names (`volume:<volume>`). */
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

/** The `probe:<selector>` keys of the values of `--probe` (alone or `--probe=value`), selectors lower-cased. */
export function probeKeys(args: readonly string[]): string[] {
  const keys = new Set<string>();
  for (const [index, arg] of args.entries()) {
    const value = arg === "--probe" ? args[index + 1] : arg.startsWith("--probe=") ? arg.slice(8) : undefined;
    if (value) keys.add(`probe:${value.toLowerCase()}`);
  }
  return [...keys];
}

/**
 * Whether two `probe:` keys of `--probe` selectors can name one probe: the same selector, or one is only the model
 * (`VID:PID`) of the other (`VID:PID:SERIAL`, `VID:PID-INTERFACE`), which cannot tell two probes of a model apart.
 */
export function sameProbe(left: string, right: string): boolean {
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  return long === short || long.startsWith(`${short}:`) || long.startsWith(`${short}-`);
}

/**
 * The minimal environment of a run: allowlisted host variables (with `display`, also the desktop session's display
 * variables), the program's own, then the fixed two.
 */
export function programEnvironment(
  host: ProcessHost,
  toolPaths: readonly string[],
  own: Readonly<Record<string, string>> = {},
  display = false,
  inherit: readonly string[] = [],
): Record<string, string> {
  const windows = host.platform === "win32";
  const same = (left: string, right: string) =>
    windows ? left.toUpperCase() === right.toUpperCase() : left === right;
  const env: Record<string, string> = {};
  const set = (name: string, value: string) => {
    for (const key of Object.keys(env)) if (same(key, name)) delete env[key];
    env[name] = value;
  };
  const path = [...toolPaths, hostVariable(host, "PATH")].filter(Boolean).join(windows ? ";" : ":");
  if (path) set("PATH", path);
  for (const [name, value] of Object.entries(host.env)) {
    if (value === undefined) continue;
    const inherited = [...INHERITED, ...(display ? DISPLAY_VARIABLES : [])].find((candidate) =>
      same(candidate, name),
    );
    const requested = inherit.find((candidate) => same(candidate, name));
    if (inherited) set(inherited, value);
    else if (requested) set(requested, value);
    else if (windows && same(name, "PATHEXT")) set("PATHEXT", value);
    else if ((windows ? name.toUpperCase() : name).startsWith("LC_")) set(name, value);
  }
  for (const [name, value] of Object.entries(own)) set(name, value);
  set("PYTHONUTF8", "1");
  set("NO_COLOR", "1");
  return env;
}

/** What the runner's in-process reservation checks need of an unfinished run or plan hold. */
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
  /** Identity keys this run claims, and its serial ports and probes as keys. */
  readonly claimKeys: Set<string>;
  readonly portKeys: Set<string>;
  /** `probe:<selector>` keys of the debug probes the arguments name. */
  readonly probes: string[];
  /** Volumes the run names with --volume, as lease aliases and keys. */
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
  /** Set once the host reports the exit, so a late timeout never signals a reused pid. */
  private exited = false;
  private started = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private file: FileHandle | undefined;
  private folder: string | undefined;
  private startedAt: string | undefined;
  private writing = Promise.resolve();
  private logged = 0;
  /** False once a successful run's log was reduced to one line. */
  private logKept = true;
  private observedStart = false;
  /** The start record is on disk, so the Runs tab lists this run until an end record replaces it. */
  private recorded = false;
  private readonly decoders = { stdout: new OutputDecoder(), stderr: new OutputDecoder() };
  /** The model's copy drops progress redraws; the log keeps them. */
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
    this.background = request.background === true;
    // Every Windows stop has a deadline: a caller (program_stop, Runs, session delete, app exit) stops
    // waiting with STOP_UNCONFIRMED while the run, and any lease it holds, stays tracked until it exits.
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

  /** Guards the working directory, opens the log, prunes old logs and starts the program. */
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
    // The last stop check stays right before the spawn: a stop during any await above ends the run here.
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
        programEnvironment(
          host,
          this.settings.toolPaths,
          { ...this.request.env, ...this.supervisionEnv() },
          this.request.display === true,
          this.request.inherit,
        ),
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

  /**
   * Settles a run that never started because `begin` failed. A run whose start record is already written
   * (refused by a check before the spawn) gets an end record too, so the Runs tab shows it as not started
   * instead of "interrupted".
   */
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

  /** A shell caller can stop waiting while the runner keeps tracking an unconfirmed stop. */
  waitForResult(): Promise<RunResult> {
    if (!this.boundedWindowsStop) return this.done;
    this.stopOutcome ??= new Promise((resolve) => {
      this.notifyStopFailure = resolve;
    });
    return Promise.race([this.done, this.stopOutcome]);
  }

  private killing: Promise<unknown> | undefined;
  /** Windows: the program exited while processes it started still ran (C15). */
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
    // A supervised program first gets a stop request and its grace period to clean up itself.
    // Renamed into place, so a program that sees `stop` always reads the whole reason.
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

  /** The variables of a supervised run: its control folder and the recorded unknown states of its resources. */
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

  /**
   * After a supervised program ends: the authorized cleanup when an actuating run did not report a released,
   * confirmed or unchanged resource; then the physical state, the recorded markers and the released leases.
   */
  private async supervise(): Promise<void> {
    const { lease } = this.request;
    const held = this.held;
    if (!held) return;
    if (!lease) {
      // Serial-port leases only: nothing to supervise.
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
      // Processes the program left running on Windows may still drive the resource.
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

  /** Runs the declared cleanup once under its timeout; true when it reported the resource released and confirmed. */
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
      const decoders = { stdout: new OutputDecoder(), stderr: new OutputDecoder() };
      const child = host.spawn(this.request.executable, cleanup.args, {
        cwd: this.cwd,
        env: programEnvironment(
          host,
          this.settings.toolPaths,
          { ...this.request.env, VERA_RUN_CONTROL: control, VERA_CLEANUP_OF: this.id },
          this.request.display === true,
          this.request.inherit,
        ),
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

  /** `text` goes to the log as the program wrote it, `shown` to the output the model reads. */
  private append(text: string, shown = text): void {
    if (shown) this.tail.push(shown);
    if (!text) return;
    // A chatty program never fills the disk: past the cap only the in-memory tail keeps following the run.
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
    // Windows shell exit can precede the cleanup of children started during taskkill enumeration.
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
    // Only a run holding resources: a command may start a server on purpose, and that keeps running.
    if (exit.orphaned && this.held) await this.endDescendants();
    await this.supervise();
    await this.writing;
    await this.file?.close().catch(() => {});
    this.result = this.snapshot(this.stopUnconfirmed ? { ...exit, error: RUN_STOP_UNCONFIRMED } : exit);
    await this.reduceLog(this.result);
    // The output then points to no log for what it leaves out.
    if (!this.logKept) this.result = { ...this.result, output: this.tail.text(false) };
    await this.record(this.result);
    this.observe("end", this.result);
    this.runner.release(this.id);
    this.settle(this.result);
  }

  /**
   * C15: a run holding resource leases exited but a process it started still held its output, and could keep
   * driving the resource once the leases are released. Elsewhere than Windows the program
   * led its own process group, which is stopped before the leases are released. Windows has no group to signal
   * once the program has gone, so an actuating run's resources become unknown instead.
   */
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

  /** A successful run's log becomes one line when the host keeps no successful output (REQ-DATA-4b201b44). */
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

  /** Tells the host's observer about the run's start or end; it never affects the run. */
  private observe(kind: "start" | "end", result?: RunResult): void {
    const observer = this.settings.observe;
    if (!observer) return;
    this.startedAt ??= this.settings.now().toISOString();
    // A run stopped before its first record still reports a start, so every end has one.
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
    } catch {
      /* observers never affect the run */
    }
  }

  /** Writes `<id>.json` beside the log; best effort, like the log, so it never fails the run. */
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
    // Replaced through a temporary file so a concurrent list never reads half a record.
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

/** A run without a process of its own that reserves resources for child runs (a HIL plan). */
export interface HoldRequest {
  sessionId: string;
  /** Absolute workbench root. */
  workbench: string;
  background?: boolean;
  /** Taken in the lease folder for the hold's whole life; child runs borrow them. */
  claims: readonly LeaseClaim[];
  label?: { plugin: string; program: string; args: readonly string[] };
  /** The agent tool call and turn that started the plan, written into its record (REQ-DATA-a539f49a). */
  toolCallId?: string;
  turnId?: string;
  /** Called once when the hold is asked to stop (program_stop, Runs tab, session stop, app exit). */
  onStop(): void;
}
export interface RunHold extends ProgramRun {
  /** The leases the hold took; undefined without claims. */
  readonly held: HeldLeases | undefined;
  /** Appends text to the hold's log and output. */
  write(text: string): void;
  /** Ends the hold: writes its record, releases its leases and settles `done`. */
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

  /** The alias of the claim that holds a key, for BUSY messages. */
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
      } catch {
        // The owner ends the hold itself; a failing stop callback never keeps other runs from stopping.
      }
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

  /** A plan hold's start and end for the host's observer; it never affects the hold. */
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
    } catch {
      /* observers never affect the hold */
    }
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

/** The program's last report in its control folder (`state.json`); undefined when missing or malformed. */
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

/** `.vera/runs` of a workbench when it is a real directory. */
async function runsFolder(workbench: string): Promise<string | undefined> {
  const folder = join(resolve(workbench), ".vera", "runs");
  try {
    const info = await lstat(folder);
    return info.isDirectory() && !info.isSymbolicLink() ? folder : undefined;
  } catch {
    return undefined;
  }
}
/** A run record named after its id; undefined when missing, linked, oversized or malformed. */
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

/**
 * Runs resolved executables for plugins (plugins architecture §3.2) through the host's ProcessHost:
 * guarded working directory, minimal environment, decoded output with a capped tail and a full log in
 * `.vera/runs/`, timeouts and Stop that kill the whole process tree, at most `maxBackground` background
 * runs per session and a serial-port guard against ports held by unfinished runs.
 */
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

  /** Private bounded stdout for host-owned analysis. The process and its text never enter Runs. */
  async captureOutput(request: PrivateCaptureRequest) {
    const { stdout, ...result } = await this.captureBytes(request);
    return { ...result, stdout: stdout.toString("utf8") };
  }

  /** Private bounded binary stdout from a host-owned command. */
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

  /** Runs share the settings object, so a refreshed log size applies to every run's next write. */
  private refreshLimits(): void {
    const next = this.limits?.() ?? {};
    for (const key of ["maxBackground", "logsKept", "logBytes"] as const) {
      const value = next[key];
      if (value !== undefined && Number.isSafeInteger(value) && value > 0) this.settings[key] = value;
    }
  }

  /**
   * Starts a run. Refuses with BUSY `{limit}` a background run beyond the session's limit, with BUSY
   * `{handle, port}` a run naming a serial port that another unfinished run names (foreground or background) or claims through a lease,
   * with BUSY `{handle, resource}` a run naming a volume (`--volume`) that another unfinished run names or claims,
   * and with DENIED a working directory outside the workbench; none of these starts a process.
   */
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
      // A plan's operation may use what the plan reserved; its siblings still exclude it.
      runs = runs.filter((other) => other !== parent);
    }
    this.checkBackground(run.background, request.sessionId, runs);
    for (const port of run.ports) {
      const key = serialPortKey(port);
      const holder = runs.find((other) => other.ports.includes(port) || other.claimKeys.has(key));
      if (holder) throw thrown("BUSY", { handle: holder.id, port });
    }
    // A probe a plan reserved (or a background run uses) is BUSY like a serial port.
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
    // Identity kind serial: every port the run names is also reserved across VERA processes (never actuating; the
    // physical state of a serial device is not supervised). Without a lease registry the in-process guard alone holds.
    const portClaims: LeaseClaim[] = run.ports.map((port) => ({
      kind: "serial",
      alias: port,
      resource: port,
      keys: [serialPortKey(port)],
      actuates: false,
    }));
    // Identity kind volume: a mass-storage volume named with --volume (a CircuitPython drive), never actuating.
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

  /**
   * Registers a run without a process of its own (a HIL plan): it reserves `claims` in the lease folder and its keys
   * in this process, so other runs and sessions get BUSY while its child runs (`RunRequest.parent`) use them. It has
   * a log and a run record like any run; `finish` ends it and releases the leases. Refusals as for `start`.
   */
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
          // Any unfinished run on a port the plan will use, foreground ones of other sessions included.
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

  /** A run that has not finished yet. */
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

  /** @internal Comparable form of a workbench root. */
  key(workbench: string): string {
    const absolute = resolve(workbench);
    return this.settings.host.platform === "win32" ? absolute.toLowerCase() : absolute;
  }

  /**
   * @internal Deletes the logs and records of the oldest runs beyond `logsKept`, never those of an
   * unfinished run. Best effort: a file another program holds or that cannot be removed never blocks a run.
   */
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

  /**
   * The runs of a workbench from its run records, newest first and at most 50: `running` while this runner
   * holds the run unfinished, else how it ended, else `interrupted`. Malformed records are skipped.
   */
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

  /** The last `maxBytes` of a run's log as UTF-8 text; NOT_FOUND for a run id without a log. */
  async log(workbench: string, id: string, maxBytes = RUN_LOG_BYTES): Promise<ProgramRunLog> {
    const folder = programRunIdSchema.safeParse(id).success ? await runsFolder(workbench) : undefined;
    if (!folder) throw veraError("NOT_FOUND");
    const path = join(folder, `${id}.log`);
    let file: FileHandle;
    try {
      // Windows has no O_NOFOLLOW: a link in place of a log is refused before opening it.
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
        // A cut tail starts after its first line break, never inside a line (a character or a secret).
        // A log ending in one long line (minified JSON, a progress bar) keeps that line instead, from
        // its first whole character: the next break can be at the very end.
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

  /** Stops an unfinished run of the workbench and waits for it to end; NOT_FOUND otherwise. */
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

  /** @internal */
  release(id: string): void {
    this.active.delete(id);
  }

  private async stopWhere(match: (run: ActiveRun) => boolean): Promise<void> {
    await Promise.all([...this.active.values()].filter(match).map((run) => run.stop()));
  }
}
