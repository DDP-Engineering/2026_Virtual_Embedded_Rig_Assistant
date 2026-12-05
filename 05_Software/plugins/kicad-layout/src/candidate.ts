import { lstat, readFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";
import { z } from "zod";
import { isBinary } from "../../../src/libraries/core/src/tools/binary.js";
import {
  assertAgentWritable,
  commitChange,
  type PreparedChange,
  protectedPath,
} from "../../../src/libraries/core/src/tools/changes.js";
import {
  type ToolContext,
  type ToolDefinition,
  toolPathGuard,
} from "../../../src/libraries/core/src/tools/context.js";
import {
  applyCandidateParams,
  boardDiff,
  candidateMatches,
  candidateRun,
  exists,
  hash,
  sha,
} from "./candidate-run.js";

const CANDIDATE_LIMIT = 64 * 1024 * 1024;
const stateSchema = z.object({
  format: z.literal(1),
  kind: z.literal("kicad-layout-state"),
  runId: z.string(),
  source: z.object({ path: z.string().min(1), sha256: sha }),
  candidate: z.object({ path: z.string().min(1), sha256: sha }),
  edits: z.number().int().nonnegative(),
  objectives: z.object({ status: z.string() }),
});
const lockFile = (board: string) => join(dirname(board), `~${basename(board)}.lck`);
async function assertClosed(board: string): Promise<void> {
  if (await exists(lockFile(board)))
    throw Error(
      `The board is open in KiCad (${basename(lockFile(board))}): save or discard your changes there and close it, then apply again.`,
    );
}
async function boardBytes(path: string, label: string): Promise<Buffer> {
  const info = await lstat(path);
  if (!info.isFile()) throw Error(`The ${label} is not an ordinary file.`);
  if (info.size > CANDIDATE_LIMIT) throw Error(`The ${label} is larger than 64 MiB.`);
  const bytes = await readFile(path);
  if (isBinary(bytes) || !bytes.toString("utf8").startsWith("(kicad_pcb"))
    throw Error(`The ${label} is not a KiCad board file.`);
  return bytes;
}
/**
 * Prepares writing a kicad-layout candidate over its source board: the run folder, its state, the candidate and the
 * target are checked here, and the apply step (the write flow's commitChange) checks the hashes and KiCad's lock file
 * again right before it writes.
 */
export async function prepareKicad(
  ctx: ToolContext,
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  const {
    args,
    host,
    workbench,
    run,
    stateJson,
    noState,
    signal: scope,
  } = await candidateRun(ctx, raw, signal);
  signal = scope;
  const parsed = stateSchema.safeParse(stateJson);
  if (!parsed.success) throw noState();
  const state = parsed.data;
  if (args.target !== undefined) throw Error("A target is given only for a generated FreeCAD candidate.");
  // state.json is a workbench file the agent can write: these gates catch a failed run, the approval is the control.
  if (state.edits < 1) throw Error("The candidate has no edit to apply.");
  if (state.objectives.status !== "pass")
    throw Error(
      "The candidate did not pass its objectives (DRC and unconnected items); it cannot be applied.",
    );
  const candidatePath = posix.normalize(state.candidate.path.replaceAll("\\", "/"));
  if (
    candidatePath.startsWith("../") ||
    posix.isAbsolute(candidatePath) ||
    !candidatePath.endsWith(".kicad_pcb")
  )
    throw Error("The candidate must be a .kicad_pcb file inside the run folder.");
  const candidate = await workbench.resolve(`${run.relative}/${candidatePath}`);
  if (!candidate.relative.startsWith(`${run.relative}/`))
    throw Error("The candidate must be a .kicad_pcb file inside the run folder.");
  if (!state.source.path.toLowerCase().endsWith(".kicad_pcb"))
    throw Error("The target must be a .kicad_pcb file.");
  const target = await workbench.resolve(state.source.path);
  if (protectedPath(target.relative)) throw Error("The target must be a board that the agent may write.");
  await assertAgentWritable(ctx, target);
  const before = await boardBytes(target.absolute, "source board");
  const beforeSha256 = hash(before);
  if (beforeSha256 !== state.source.sha256)
    throw Error("The source board changed since the candidate was made; open a new candidate.");
  await assertClosed(target.absolute);
  const after = await boardBytes(candidate.absolute, "candidate");
  const afterSha256 = hash(after);
  if (afterSha256 !== state.candidate.sha256)
    throw Error("The candidate changed since its check; edit it again or open a new candidate.");
  const changePath = target.relative;
  const { diff, added, removed } = boardDiff(changePath, before.toString("utf8"), after.toString("utf8"));
  const request = Object.freeze({
    workbench: ctx.root,
    sessionId: host.sessionId,
    turnId: host.turnId,
    callId: host.callId,
    tool: "apply_candidate" as const,
    path: changePath,
    args: Object.freeze({ run: run.relative }),
    existed: true,
    beforeSha256,
    afterSha256,
    diff,
    bytes: after.length,
    protected: false,
  });
  return Object.freeze({
    request,
    apply: commitChange({
      ctx,
      signal,
      target,
      path: state.source.path,
      before,
      beforeSha256,
      after,
      afterSha256,
      changePath,
      diff,
      added,
      removed,
      result: { path: changePath, sha256: afterSha256, bytes: after.length, run: run.relative },
      // The approval covers these bytes: a candidate changed since then, or a board opened in KiCad, stops the write.
      check: async () => {
        workbench.assertAuthorized();
        const guard = await toolPathGuard(ctx);
        signal.throwIfAborted();
        if ((await guard.resolve(candidate.relative)).key !== candidate.key)
          throw Error("Conflict: candidate path changed.");
        const current = await readFile(candidate.absolute).catch(() => null);
        if (current === null || hash(current) !== afterSha256)
          throw Error("Conflict: the candidate changed after approval. Check it again before applying.");
        await assertClosed(target.absolute);
      },
    }),
  });
}

export const kicadCandidateTool: ToolDefinition = {
  name: "apply_candidate",
  class: "write",
  description:
    "Apply a KiCad layout candidate from its run folder (run), after its checks pass and its source board is unchanged and closed.",
  params: applyCandidateParams,
  matches: candidateMatches("kicad-layout-state"),
  prepare: prepareKicad,
  execute: async (ctx, args, signal) => (await prepareKicad(ctx, args, signal)).apply(signal),
};
