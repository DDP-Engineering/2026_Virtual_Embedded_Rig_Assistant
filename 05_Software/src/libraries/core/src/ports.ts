import type {
  DecodeRegisterResult,
  EventEnvelope,
  ParseLogResult,
  SettingsPatch,
  SettingsSnapshot,
  VeraError,
} from "@vera/shared";
import type { PathRootBinding } from "./workbench/path-guard.js";

export interface GrepMatch {
  path: string;
  line: number;
  text: string;
  column?: number;
  lineChars?: number;
  ref?: string;
  context?: { line: number; text: string; lineChars?: number }[];
}
export interface GrepFileResult {
  path: string;
  count: number;
}
export interface WorkerTask {
  kind: "grep" | "parse_log" | "decode_register";
  root: string;
  args: unknown;
  maxFileBytes?: number;
  scope?: "filesystem";
  excludedRoots?: readonly string[];
  additionalRoots?: readonly PathRootBinding[];
}
export interface WorkerResult {
  value?: ParseLogResult | DecodeRegisterResult;
  failure?: { code: VeraError["code"]; reason: string; message: string };
  matches: GrepMatch[];
  files?: GrepFileResult[];
  truncated: boolean;
  skipped?: number;
  reason?: "timeout" | "aborted";
  searchedThrough?: string;
  error?: string;
}
export interface WorkerPool {
  run(task: WorkerTask, signal: AbortSignal, onPartial?: (value: unknown) => void): Promise<WorkerResult>;
  dispose(): Promise<void>;
}

export interface ProcessExit {
  code: number | null;
  signal: string | null;
  error?: string;
  orphaned?: true;
}
export interface SpawnedProcess {
  readonly pid: number | undefined;
  readonly exit: Promise<ProcessExit>;
  terminate?(): void;
}
export interface ProcessSpawnOptions {
  windowsVerbatimArguments?: boolean;
  cwd: string;
  env: Record<string, string>;
  group: boolean;
  output: (stream: "stdout" | "stderr", chunk: Uint8Array) => void;
  input?: string;
}
export interface ProcessHost {
  readonly platform: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  spawn(executable: string, args: readonly string[], options: ProcessSpawnOptions): SpawnedProcess;
  signal(pid: number, signal: "SIGTERM" | "SIGKILL"): boolean;
  /** `TextDecoder` name for program output that is not UTF-8; undefined when there is none. */
  ansiEncoding?(): string | undefined;
}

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
export interface CredentialStore {
  read(providerId: string, options?: AuthOperationOptions): Promise<Credential | undefined>;
  list(options?: AuthOperationOptions): Promise<readonly CredentialInfo[]>;
  modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: AuthOperationOptions,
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
  flush(): Promise<void>;
}
export interface FileAccess {
  read(path: string): Promise<string | undefined>;
  writeAtomic(path: string, content: string): Promise<void>;
}
