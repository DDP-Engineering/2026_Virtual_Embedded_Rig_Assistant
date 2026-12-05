import type { PermissionMode } from "@vera/shared";
import type { PreparedChange } from "../tools/changes.js";
import type { ToolContext } from "../tools/context.js";
import type { ProgramChangeRequest } from "./program-request.js";
import type { PreparedCall, ProgramContext, startCall } from "./program-tools.js";
import type { RunResult } from "./runner.js";

/** What program-tools hands over for a `hil check|run` call (spec REQ-DATA-5f714098 §1). */
export interface PluginProgramInput {
  readonly ctx: ToolContext;
  readonly programs: ProgramContext;
  readonly args: {
    program: string;
    args?: string[] | undefined;
    cwd?: string | undefined;
    timeout?: number | undefined;
    background?: boolean | undefined;
  };
  /** The prepared parent program call. */
  readonly first: PreparedCall;
  readonly mode: PermissionMode;
  readonly consume: (request: ProgramChangeRequest) => void;
  readonly signal: AbortSignal;
  readonly revocation?: AbortSignal | undefined;
  readonly refusal: (request: ProgramChangeRequest, mode: string) => Error;
  readonly foreground: (result: RunResult, risk: string) => Record<string, unknown>;
  readonly prepareCall: (
    ctx: ToolContext,
    programs: ProgramContext,
    args: { program: string; args?: string[] | undefined },
    signal: AbortSignal,
    registryLookup?: string,
  ) => Promise<PreparedCall>;
  readonly startCall: typeof startCall;
  readonly timeoutCap: (call: PreparedCall) => number;
  readonly programError: (error: unknown, program?: string) => Error;
}

export type PluginProgramPrepare = (input: PluginProgramInput) => Promise<PreparedChange>;

export interface PluginProgramHook {
  packageSha256: string;
  prepare: PluginProgramPrepare;
}
