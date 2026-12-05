import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { formatPatch, structuredPatch } from "diff";
import { z } from "zod";
import {
  type ToolContext,
  toolPathGuard,
  toolSignal,
} from "../../../src/libraries/core/src/tools/context.js";

export const applyCandidateParams = z.strictObject({
  run: z.string().min(1),
  target: z.string().min(1).optional(),
});
const DIFF_LINES = 2000;
const DIFF_EDITS = 20000;
export const sha = z.string().regex(/^[0-9a-f]{64}$/);
export const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
/** A unified diff of the board text (or a FreeCAD Document.xml), cut to DIFF_LINES lines; the run's report lists every change. */
export function boardDiff(
  path: string,
  before: string,
  after: string,
  what = "board text",
): { diff: string; added: number; removed: number } {
  const patch = structuredPatch(path, path, before, after, "", "", { maxEditLength: DIFF_EDITS });
  if (!patch)
    return {
      diff: `The ${what} differs in more than ${DIFF_EDITS} lines; the run's report.md lists the changes.\n`,
      added: 0,
      removed: 0,
    };
  const lines = patch.hunks.flatMap((hunk) => hunk.lines);
  const all = formatPatch(patch).split("\n");
  const diff =
    all.length > DIFF_LINES
      ? `${all.slice(0, DIFF_LINES).join("\n")}\n… ${all.length - DIFF_LINES} lines left out; the run's report.md lists the changes.\n`
      : all.join("\n");
  return {
    diff,
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  };
}

export async function candidateRun(ctx: ToolContext, raw: unknown, signal: AbortSignal) {
  signal = toolSignal(ctx, signal);
  signal.throwIfAborted();
  const args = applyCandidateParams.parse(raw);
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  host.assertWritable?.();
  const workbench = await toolPathGuard(ctx);
  const run = await workbench.resolve(args.run);
  if (run.relative === "." || !(await lstat(run.absolute)).isDirectory())
    throw Error("Choose a candidate run folder allowed by the current permission mode.");
  const statePath = await workbench.resolve(`${run.relative}/state.json`);
  const noState = () =>
    Error("The folder holds no kicad-layout state or freecad state (state.json, format 1).");
  let stateJson: unknown;
  try {
    stateJson = JSON.parse(await readFile(statePath.absolute, "utf8"));
  } catch {
    throw noState();
  }
  return { args, host, workbench, run, stateJson, noState, signal };
}

export function candidateMatches(kind: string) {
  return async (ctx: ToolContext, args: unknown, signal: AbortSignal) => {
    const { stateJson } = await candidateRun(ctx, args, signal);
    return (stateJson as { kind?: unknown } | null)?.kind === kind;
  };
}

export async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
