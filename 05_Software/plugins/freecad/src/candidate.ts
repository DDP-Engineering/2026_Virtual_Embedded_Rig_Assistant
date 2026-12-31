import { lstat, readFile } from "node:fs/promises";
import { posix } from "node:path";
import { z } from "zod";
import {
  applyCandidateParams,
  candidateDiff,
  candidateMatches,
  candidateRun,
  exists,
  hash,
  sha,
} from "../../../src/libraries/core/src/tools/candidate-run.js";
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
import { documentXml } from "./fcstd.js";
import { reload, windowsWith } from "./window.js";

const FCSTD_LIMIT = 256 * 1024 * 1024;
const freecadStateSchema = z.object({
  format: z.literal(1),
  kind: z.literal("freecad-state"),
  runId: z.string(),
  operation: z.enum(["modify", "script"]),
  source: z.object({ path: z.string().min(1), sha256: sha }).nullable(),
  candidate: z.object({ path: z.string().min(1), sha256: sha }),
  verdict: z.string(),
  changes: z.array(z.string().max(400)).max(200).default([]),
  live: z.unknown().optional(),
});
async function fcstdBytes(path: string, label: string): Promise<Buffer> {
  const info = await lstat(path);
  if (!info.isFile()) throw Error(`The ${label} is not an ordinary file.`);
  if (info.size > FCSTD_LIMIT) throw Error(`The ${label} is larger than 256 MiB.`);
  return readFile(path);
}
const isFcstd = (path: string) => /\.fcstd$/i.test(path);

export async function prepareFreecad(
  ctx: ToolContext,
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  const { args, host, workbench, run, stateJson, signal: scope } = await candidateRun(ctx, raw, signal);
  signal = scope;
  const parsed = freecadStateSchema.safeParse(stateJson);
  if (!parsed.success) throw Error("The folder holds no freecad state (state.json, format 1).");
  const state = parsed.data;
  if (state.verdict !== "pass")
    throw Error("The FreeCAD candidate did not pass its checks; it cannot be applied.");
  if (state.live !== undefined)
    throw Error(
      "The change was proven on a snapshot of a document that is open in FreeCAD, and the snapshot is not the user's file. Put it into the open document with freecad-tool live apply, or prove it on the saved file.",
    );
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
  if (state.source) {
    if (args.target !== undefined)
      throw Error("The candidate of a changed model replaces its source; no target is given.");
    if (!isFcstd(state.source.path)) throw Error("The source must be an .FCStd file.");
    targetPath = state.source.path;
  } else {
    if (state.operation === "modify") throw Error("The state of a changed model names no source.");
    if (args.target === undefined)
      throw Error("Give target, the new .FCStd path the new model is written to.");
    if (!isFcstd(args.target)) throw Error("The target must be an .FCStd path.");
    targetPath = args.target;
  }
  const target = await workbench.resolve(targetPath);
  if (protectedPath(target.relative)) throw Error("The target must be a file that the agent may write.");
  await assertAgentWritable(ctx, target);
  let before: Buffer | null = null;
  let beforeSha256: string | null = null;
  if (state.source) {
    before = await fcstdBytes(target.absolute, "source document");
    beforeSha256 = hash(before);
    await windowsWith(target.absolute);
    if (beforeSha256 !== state.source.sha256)
      throw Error(
        `The source document changed since the candidate was made; run freecad-tool ${state.operation} again.`,
      );
  } else if (await exists(target.absolute)) {
    throw Error(`${target.relative} already exists; give a new .FCStd path as target.`);
  }
  const beforeXml = before ? documentXml(before, "source document") : "";
  const changePath = target.relative;
  const patch = candidateDiff(changePath, beforeXml, afterXml, "Document.xml");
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
  let open: string[] = [];
  const commit = commitChange({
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
      if (before) open = await windowsWith(target.absolute);
    },
  });
  return Object.freeze({
    request,
    apply: async (applySignal: AbortSignal) => {
      const written = await commit(applySignal);
      return open.length > 0 ? { ...written, freecad: await reload(open, target.absolute) } : written;
    },
  });
}

export const freecadCandidateTool: ToolDefinition = {
  name: "apply_candidate",
  class: "write",
  description:
    "Apply a passing FreeCAD candidate from its run folder (run). The candidate of a changed model replaces its source. A new model requires a new .FCStd target. A change proven on a snapshot of the open document goes there with freecad-tool live apply instead.",
  params: applyCandidateParams,
  matches: candidateMatches("freecad-state"),
  prepare: prepareFreecad,
  execute: async (ctx, args, signal) => (await prepareFreecad(ctx, args, signal)).apply(signal),
};
