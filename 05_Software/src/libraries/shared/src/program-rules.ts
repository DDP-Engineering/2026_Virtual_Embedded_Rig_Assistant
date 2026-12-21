import { z } from "zod";
import { gitRuleArguments } from "./git-options.js";
import {
  type PluginProgram,
  type PluginRisk,
  pluginIdSchema,
  pluginProgramNameSchema,
  pluginRiskSchema,
} from "./plugins.js";
import { pymcuprogRuleArguments } from "./pymcuprog-options.js";
import type { PermissionMode } from "./session.js";
import { sigrokRuleArguments } from "./sigrok-options.js";
import { stm32RuleArguments } from "./stm32-options.js";
import { tsharkRuleArguments } from "./tshark-options.js";

export interface ProgramRule {
  readonly match: string;
  readonly risk: PluginRisk;
  readonly note?: string | undefined;
  readonly timeout?: number | undefined;
}
export interface ProgramClassification {
  risk: PluginRisk;
  notes: string[];
  confirm: string | null;
  timeout: number | null;
}
export type ProgramPolicy = "run" | "refuse" | "mode" | "user" | "confirm";
export type ProgramRefusal =
  | { reason: "count" }
  | { reason: "length" | "control" | "argument-file"; index: number };
export const PROGRAM_ARGUMENTS = { count: 64, length: 4096 } as const;

const RANK: Record<PluginRisk, number> = {
  safe: 0,
  "device-read": 1,
  "device-write": 2,
  irreversible: 3,
  blocked: 4,
};
interface Token {
  text: string;
  arg: number;
}
type Part = { any: true } | { any: false; options: { text: string; prefix: boolean }[] };

const normalise = (text: string) => text.toLowerCase().replaceAll("_", "-");
const split = (text: string): string[] => {
  const option = /^(--[^=]+)=(.*)$/s.exec(text);
  return option ? [option[1] as string, option[2] as string] : [text];
};
const option = (text: string) =>
  text.length > 1 && text.endsWith("*") ? { text: text.slice(0, -1), prefix: true } : { text, prefix: false };
function part(token: string): Part {
  if (token === "*") return { any: true };
  const choices = /^\{(.+)\}$/.exec(token)?.[1]?.split(",");
  if (choices?.every((choice) => choice !== "" && choice !== "*"))
    return { any: false, options: choices.map(option) };
  return { any: false, options: [option(token)] };
}
function tokens(program: string, args: readonly string[]): Token[] {
  return [
    { text: normalise(program), arg: -1 },
    ...args.flatMap((arg, index) => split(arg).map((text) => ({ text: normalise(text), arg: index }))),
  ];
}
function pattern(match: string): Part[] {
  return match
    .trim()
    .split(/\s+/)
    .flatMap(split)
    .map((token) => part(normalise(token)))
    .filter((current, index, parts) => !current.any || !parts[index - 1]?.any);
}
function cover(parts: Part[], line: Token[]): (number | null)[] | null {
  const failed = new Set<number>();
  const anyFailedFrom: number[] = [];
  const taken: (number | null)[] = [];
  const walk = (p: number, t: number): boolean => {
    if (p === parts.length) return t === line.length;
    const key = p * (line.length + 1) + t;
    if (failed.has(key)) return false;
    const current = parts[p] as Part;
    if (current.any) {
      const limit = anyFailedFrom[p] ?? line.length + 1;
      if (t >= limit) return false;
      taken[p] = null;
      for (let next = t; next < limit; next++) if (walk(p + 1, next)) return true;
      anyFailedFrom[p] = t;
      return false;
    } else {
      const text = line[t]?.text;
      if (
        text !== undefined &&
        current.options.some((choice) =>
          choice.prefix ? text.startsWith(choice.text) : text === choice.text,
        )
      ) {
        taken[p] = t;
        if (walk(p + 1, t + 1)) return true;
      }
    }
    failed.add(key);
    return false;
  };
  return walk(0, 0) ? taken.slice(0, parts.length) : null;
}

export function ruleNamesProgram(match: string, program: string): boolean {
  if (!match.trim()) return false;
  const first = pattern(match)[0];
  return first !== undefined && cover([first], tokens(program, [])) !== null;
}

export function classifyCommand(
  rules: readonly ProgramRule[],
  program: string,
  args: readonly string[],
  optionSyntax?: PluginProgram["optionSyntax"],
  subcommandHelp?: PluginProgram["subcommandHelp"],
): ProgramClassification {
  const projected =
    optionSyntax === "sigrok-cli"
      ? sigrokRuleArguments(args)
      : optionSyntax === "git"
        ? gitRuleArguments(args)
        : optionSyntax === "tshark"
          ? tsharkRuleArguments(args)
          : optionSyntax === "pymcuprog"
            ? pymcuprogRuleArguments(args)
            : optionSyntax === "stm32cubeprog"
              ? stm32RuleArguments(args)
              : args;
  const line = tokens(program, projected);
  let risk: PluginRisk | undefined;
  let confirm: string | undefined;
  let timeout: number | null = null;
  const notes: string[] = [];
  for (const rule of rules) {
    const taken = cover(pattern(rule.match), line);
    if (!taken) continue;
    if (risk === undefined || RANK[rule.risk] > RANK[risk]) risk = rule.risk;
    if (rule.note !== undefined && !notes.includes(rule.note)) notes.push(rule.note);
    if (rule.timeout !== undefined && (timeout === null || rule.timeout > timeout)) timeout = rule.timeout;
    if (rule.risk === "irreversible" && confirm === undefined) {
      const index = taken.find((t) => t !== null && (line[t] as Token).arg >= 0);
      const token = line[index ?? 0] as Token;
      const role = (text: string) => /^<.+>$/.test(text);
      confirm = (role(token.text) ? (line.find((item) => item.arg >= 0 && !role(item.text)) ?? token) : token)
        .text;
    }
  }
  const [command, flag] = args;
  if (
    risk !== undefined &&
    risk !== "blocked" &&
    subcommandHelp &&
    args.length === 2 &&
    command !== undefined &&
    flag === subcommandHelp.flag &&
    subcommandHelp.commands.includes(command)
  )
    return { risk: "safe", notes: [], confirm: null, timeout: null };
  return {
    risk: risk ?? "device-write",
    notes,
    confirm: risk === "irreversible" ? (confirm ?? null) : null,
    timeout,
  };
}
export function programArgumentRefusal(
  args: readonly string[],
  optionSyntax?: PluginProgram["optionSyntax"],
): ProgramRefusal | null {
  if (args.length > PROGRAM_ARGUMENTS.count) return { reason: "count" };
  const git = optionSyntax === "git";
  for (const [index, arg] of args.entries()) {
    if (arg.length > PROGRAM_ARGUMENTS.length) return { reason: "length", index };
    if ((git ? /\0/ : /[\0\r\n]/).test(arg)) return { reason: "control", index };
    if (!git && arg.startsWith("@")) return { reason: "argument-file", index };
  }
  return null;
}
export function programPolicy(mode: PermissionMode, risk: PluginRisk, trial: boolean): ProgramPolicy {
  if (risk === "blocked" || (mode === "read-only" && (trial || risk !== "safe"))) return "refuse";
  if (trial) return risk === "irreversible" ? "confirm" : "user";
  if (risk === "safe") return "run";
  if (mode === "bypass" || (mode === "auto-edit" && risk === "device-read")) return "mode";
  return risk === "irreversible" ? "confirm" : "user";
}
export function confirmationMatches(word: string | null, typed: string | undefined): boolean {
  const text = normalise(typed?.trim() ?? "");
  return word !== null && text !== "" && text === word;
}

export function programCommandLine(program: string, args: readonly string[]): string {
  return [program, ...args.map((arg) => (/^[^\s"'\\]+$/.test(arg) ? arg : JSON.stringify(arg)))].join(" ");
}

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
export const programApprovalSchema = z
  .strictObject({
    pluginId: pluginIdSchema,
    trial: z.boolean(),
    program: pluginProgramNameSchema,
    programVersion: z.string().min(1).max(128).nullable(),
    executable: z.string().min(1),
    args: z.array(z.string()).max(PROGRAM_ARGUMENTS.count),
    cwd: z.string().min(1),
    risk: pluginRiskSchema,
    explicitUserApproval: z.literal(true).optional(),
    confirm: z.string().min(1).max(PROGRAM_ARGUMENTS.length).nullable(),
    notes: z.array(z.string().min(1)).max(512),
    files: z
      .array(
        z.strictObject({
          arg: z
            .number()
            .int()
            .min(0)
            .max(PROGRAM_ARGUMENTS.count - 1),
          path: z.string().min(1),
          sha256,
        }),
      )
      .max(PROGRAM_ARGUMENTS.count),
    directories: z
      .array(
        z.strictObject({
          arg: z
            .number()
            .int()
            .min(0)
            .max(PROGRAM_ARGUMENTS.count - 1),
          path: z.string().min(1),
        }),
      )
      .max(PROGRAM_ARGUMENTS.count)
      .optional(),
    resources: z
      .array(
        z.strictObject({
          alias: z.string().min(1).max(32),
          kind: z.string().min(1).max(32),
          resource: z.string().min(1),
        }),
      )
      .min(1)
      .max(PROGRAM_ARGUMENTS.count)
      .optional(),
    registry: z.strictObject({ path: z.string().min(1), sha256 }).optional(),
    preview: z.string().min(1).max(8192).optional(),
  })
  .refine((value) => (value.resources === undefined) === (value.registry === undefined), {
    message: "Reserved resources come with their registry.",
    path: ["registry"],
  });
export type ProgramApproval = z.infer<typeof programApprovalSchema>;
export function validProgramApproval(value: {
  tool: string;
  bytes: number;
  diff: string;
  program?: unknown;
}): boolean {
  return value.tool === "run_program" || value.tool === "run_command"
    ? !!value.program && value.bytes === 0 && value.diff === ""
    : value.program === undefined;
}
