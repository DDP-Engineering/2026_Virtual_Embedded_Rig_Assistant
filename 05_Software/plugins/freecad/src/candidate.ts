import { lstat, readFile } from "node:fs/promises";
import { posix } from "node:path";
import { z } from "zod";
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
} from "../../kicad-layout/src/candidate-run.js";
import { documentXml } from "./fcstd.js";

const FCSTD_LIMIT = 256 * 1024 * 1024;
const freecadStateSchema = z.object({
  format: z.literal(1),
  kind: z.literal("freecad-state"),
  runId: z.string(),
  operation: z.enum(["generate", "modify"]),
  source: z.object({ path: z.string().min(1), sha256: sha }).nullable(),
  candidate: z.object({ path: z.string().min(1), sha256: sha }),
  verdict: z.string(),
  changes: z.array(z.string().max(400)).max(200).default([]),
});
async function fcstdBytes(path: string, label: string): Promise<Buffer> {
  const info = await lstat(path);
  if (!info.isFile()) throw Error(`The ${label} is not an ordinary file.`);
  if (info.size > FCSTD_LIMIT) throw Error(`The ${label} is larger than 256 MiB.`);
  return readFile(path);
}
const isFcstd = (path: string) => /\.fcstd$/i.test(path);

/**
 * A freecad-tool candidate (spec REQ-DATA-10208140 §6): a passing modify run replaces its source FCStd, a passing
 * generate run becomes a new FCStd at `target`. FreeCAD writes no lock file; the base hash guards against a document
 * saved since the run, and commitChange checks it again right before the write.
 */
export async function prepareFreecad(
  ctx: ToolContext,
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  const { args, host, workbench, run, stateJson, signal: scope } = await candidateRun(ctx, raw, signal);
  signal = scope;
  const parsed = freecadStateSchema.safeParse(stateJson);
  if (!parsed.success)
    throw Error("The folder holds no kicad-layout state or freecad state (state.json, format 1).");
  const state = parsed.data;
  if (state.verdict !== "pass")
    throw Error("The FreeCAD candidate did not pass its checks; it cannot be applied.");
  const candidatePath = posix.normalize(state.candidate.path.replaceAll("\\", "/"));
  if (candidatePath.startsWith("../") || posix.isAbsolute(candidatePath) || !isFcstd(candidatePath))
    throw Error("The candidate must be an .FCStd file inside the run folder.");
  const candidate = await workbench.resolve(`${run.relative}/${candidatePath}`);
  if (!candidate.relative.startsWith(`${run.relative}/`))
    throw Error("The candidate must be an .FCStd file inside the run folder.");
  const after = await fcstdBytes(candidate.absolute, "candidate");
  const afterSha256 = hash(after);
  if (afterSha256 !== state.candidate.sha256)
    throw Error("The candidate changed since its run; run freecad-tool again.");
  const afterXml = documentXml(after, "candidate");
  let targetPath: string;
  if (state.operation === "modify") {
    if (args.target !== undefined) throw Error("A modify candidate replaces its source; no target is given.");
    if (!state.source || !isFcstd(state.source.path)) throw Error("The source must be an .FCStd file.");
    targetPath = state.source.path;
  } else {
    if (state.source !== null) throw Error("A generated candidate has no source.");
    if (args.target === undefined)
      throw Error("Give target, the new .FCStd path the generated candidate is written to.");
    if (!isFcstd(args.target)) throw Error("The target must be an .FCStd path.");
    targetPath = args.target;
  }
  const target = await workbench.resolve(targetPath);
  if (protectedPath(target.relative)) throw Error("The target must be a file that the agent may write.");
  await assertAgentWritable(ctx, target);
  let before: Buffer | null = null;
  let beforeSha256: string | null = null;
  if (state.operation === "modify") {
    before = await fcstdBytes(target.absolute, "source document");
    beforeSha256 = hash(before);
    if (beforeSha256 !== state.source?.sha256)
      throw Error("The source document changed since the candidate was made; run freecad-tool modify again.");
  } else if (await exists(target.absolute)) {
    throw Error(`${target.relative} already exists; give a new .FCStd path as target.`);
  }
  const beforeXml = before ? documentXml(before, "source document") : "";
  const changePath = target.relative;
  const patch = boardDiff(changePath, beforeXml, afterXml, "Document.xml");
  const summary = state.changes.map((line) => `# ${line}`).join("\n");
  const diff = `${summary ? `${summary}\n` : ""}${patch.diff}`;
  const request = Object.freeze({
    workbench: ctx.root,
    sessionId: host.sessionId,
    turnId: host.turnId,
    callId: host.callId,
    tool: "apply_candidate" as const,
    path: changePath,
    args: Object.freeze({ run: run.relative, ...(args.target !== undefined ? { target: args.target } : {}) }),
    existed: before !== null,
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
      path: targetPath,
      before,
      beforeSha256,
      after,
      afterSha256,
      changePath,
      diff,
      added: patch.added,
      removed: patch.removed,
      result: { path: changePath, sha256: afterSha256, bytes: after.length, run: run.relative },
      // The approval covers these bytes: a candidate changed since then stops the write.
      check: async () => {
        workbench.assertAuthorized();
        const guard = await toolPathGuard(ctx);
        signal.throwIfAborted();
        if ((await guard.resolve(candidate.relative)).key !== candidate.key)
          throw Error("Conflict: candidate path changed.");
        const current = await readFile(candidate.absolute).catch(() => null);
        if (current === null || hash(current) !== afterSha256)
          throw Error(
            "Conflict: the candidate changed after approval. Run freecad-tool again before applying.",
          );
      },
    }),
  });
}

export const freecadCandidateTool: ToolDefinition = {
  name: "apply_candidate",
  class: "write",
  description:
    "Apply a passing FreeCAD candidate from its run folder (run). Modify replaces the source. Generate requires a new .FCStd target.",
  params: applyCandidateParams,
  matches: candidateMatches("freecad-state"),
  prepare: prepareFreecad,
  execute: async (ctx, args, signal) => (await prepareFreecad(ctx, args, signal)).apply(signal),
};
