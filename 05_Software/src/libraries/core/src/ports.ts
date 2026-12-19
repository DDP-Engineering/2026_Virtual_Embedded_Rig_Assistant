/** Host-owned data locations; core does not resolve Electron paths. */

import type {
  DecodeRegisterResult,
  EventEnvelope,
  ParseLogResult,
  SettingsPatch,
  SettingsSnapshot,
  VeraError,
} from "@vera/shared";
import type { PathRootBinding } from "./workbench/path-guard.js";

/** Host-owned isolated file analysis; matching never executes on the main thread. */
export interface GrepMatch {
  path: string;
  line: number;
  text: string;
  /** A long line is returned in part: the 1-based column of the first returned character. */
  column?: number;
  /** Set when the text is part of a longer line: the line's full length in characters. */
  lineChars?: number;
  ref?: string;
  context?: { line: number; text: string; lineChars?: number }[];
}
/** One matching file, or its complete matching-line count in count mode. */
export interface GrepFileResult {
  path: string;
  count: number;
}
export interface WorkerTask {
  kind: "grep" | "parse_log" | "decode_register";
  root: string;
  args: unknown;
  /** Grep skips files larger than this (the session's Grep file size, REQ-FUNC-820e2701); 5 MiB when absent. */
  maxFileBytes?: number;
  scope?: "filesystem";
  /** Host-owned application-data exclusions; never model arguments. */
  excludedRoots?: readonly string[];
  additionalRoots?: readonly PathRootBinding[];
}
export interface WorkerResult {
  value?: ParseLogResult | DecodeRegisterResult;
  failure?: { code: VeraError["code"]; reason: string; message: string };
  matches: GrepMatch[];
  files?: GrepFileResult[];
  truncated: boolean;
  /** Grep: files not searched because they are too large, binary or unreadable. */
  skipped?: number;
  reason?: "timeout" | "aborted";
  /** Grep stopped at the deadline: files are searched in path order, and this one was the last. */
  searchedThrough?: string;
  error?: string;
}
export interface WorkerPool {
  run(task: WorkerTask, signal: AbortSignal, onPartial?: (value: unknown) => void): Promise<WorkerResult>;
  dispose(): Promise<void>;
}

/** Host-owned process execution; core never imports child_process (plugins architecture §3.2). */
export interface ProcessExit {
  code: number | null;
  signal: string | null;
  /** System error code (ENOENT, EACCES, …) when the executable could not start. */
  error?: string;
  /** The program exited, but a process it started still held its output pipes when the host stopped waiting. */
  orphaned?: true;
}
export interface SpawnedProcess {
  readonly pid: number | undefined;
  /** Settles once the process has exited and both pipes have closed, or it failed to start. */
  readonly exit: Promise<ProcessExit>;
  /** Terminates this child through its original handle, when the host still owns it. */
  terminate?(): void;
}
export interface ProcessSpawnOptions {
  /** Host-quoted Cmd command string; never supplied by a plugin or tool request. */
  windowsVerbatimArguments?: boolean;
  cwd: string;
  env: Record<string, string>;
  /** Start the program as the leader of its own process group (Linux tree kill). */
  group: boolean;
  /** Raw output bytes in arrival order. */
  output: (stream: "stdout" | "stderr", chunk: Uint8Array) => void;
  /** Written to the program's stdin, which is then closed; without it stdin is closed from the start. */
  input?: string;
}
export interface ProcessHost {
  readonly platform: string;
  /** The host's own environment; the runner copies only allowlisted names from it. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** No shell, hidden window, closed stdin (or the run's input, then closed), piped stdout and stderr. */
  spawn(executable: string, args: readonly string[], options: ProcessSpawnOptions): SpawnedProcess;
  /** Signals a process (pid > 0) or a process group (pid < 0); false when none exists. */
  signal(pid: number, signal: "SIGTERM" | "SIGKILL"): boolean;
}

/** Structural pi-ai 1.1.0 auth/types contract; no Electron or model runtime dependency. */
export type Credential =
  | { type: "api_key"; key?: string; env?: Record<string, string> }
  | { type: "oauth"; access: string; refresh: string; expires: number; [key: string]: unknown };
export interface CredentialInfo {
  providerId: string;
  type: Credential["type"];
}
export interface AuthOperationOptions {
  signal?: AbortSignal;
}
/** Host extension used only for an explicit weak-storage choice. */
export interface CredentialWriteOptions extends AuthOperationOptions {
  storageConsent?: boolean;
}
export interface CredentialStore {
  read(providerId: string, options?: AuthOperationOptions): Promise<Credential | undefined>;
  list(options?: AuthOperationOptions): Promise<readonly CredentialInfo[]>;
  modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: CredentialWriteOptions,
  ): Promise<Credential | undefined>;
  delete(providerId: string, options?: AuthOperationOptions): Promise<void>;
}

export interface WorkbenchHost {
  userData?: string;
  files: FileAccess;
  settings: { get(): SettingsSnapshot; update(patch: SettingsPatch): Promise<SettingsSnapshot> };
  pid: number;
  appVersion: string;
  now(): Date;
  token(): string;
  catalogs?: { skills: readonly string[]; tools: readonly string[] };
  changed(event: Extract<EventEnvelope, { topic: "workbench" }>): void;
  /** The application log, for failures the workbench state records only as a code. */
  log?(level: LogLevel, message: string, data?: unknown): void;
}
export interface PathProvider {
  readonly userData: string;
  readonly settings: string;
  readonly logs: string;
}
export interface Clock {
  now(): Date;
  sleep(milliseconds: number): Promise<void>;
}
export type LogLevel = "debug" | "info" | "warn" | "error";
export interface Logger {
  log(level: LogLevel, message: string, data?: unknown): void;
  registerSecret(secret: string): () => void;
  flush(): Promise<void>;
}
export interface FileAccess {
  /** undefined means ENOENT only; permission and other I/O failures reject. */
  read(path: string): Promise<string | undefined>;
  writeAtomic(path: string, content: string): Promise<void>;
}
