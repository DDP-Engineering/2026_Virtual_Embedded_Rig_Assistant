import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";
import { formatPatch, structuredPatch } from "diff";
import { z } from "zod";
import type { LoadedPlugin } from "../plugins/store.js";
import { isBinary } from "./binary.js";
import { assertAgentWritable, commitChange, type PreparedChange, protectedPath } from "./changes.js";
import type { ToolContext, ToolDefinition } from "./context.js";
import { toolPathGuard, toolSignal } from "./context.js";
import { documentXml } from "./fcstd.js";

/** The official plugin whose candidates apply_candidate writes (spec REQ-DATA-891d5b5d §10). */
export const kicadLayoutPluginId = "kicad-layout";
/** Only the reviewed official package enables apply_candidate; a local copy with the same id does not. */
export function officialLayoutPlugin(plugin: Pick<LoadedPlugin, "manifest" | "record">): boolean {
  return plugin.manifest.id === kicadLayoutPluginId && plugin.record.tier === "official";
}

/** The official plugin whose FreeCAD candidates apply_candidate writes (spec REQ-DATA-10208140 §6). */
export const freecadPluginId = "freecad";
export function officialFreecadPlugin(plugin: Pick<LoadedPlugin, "manifest" | "record">): boolean {
  return plugin.manifest.id === freecadPluginId && plugin.record.tier === "official";
}
/** IDs of the loaded official plugins whose candidates apply_candidate writes. */
export function officialCandidatePlugins(
  plugins: readonly Pick<LoadedPlugin, "manifest" | "record">[],
): string[] {
  return plugins.filter((p) => officialLayoutPlugin(p) || officialFreecadPlugin(p)).map((p) => p.manifest.id);
}

export const applyCandidateParams = z.strictObject({
  run: z.string().min(1),
  target: z.string().min(1).optional(),
});
const FCSTD_LIMIT = 256 * 1024 * 1024;
const CANDIDATE_LIMIT = 64 * 1024 * 1024;
const DIFF_LINES = 2000;
const DIFF_EDITS = 20000;
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const stateSchema = z.object({
  format: z.literal(1),
  kind: z.literal("kicad-layout-state"),
  runId: z.string(),
  source: z.object({ path: z.string().min(1), sha256: sha }),
  candidate: z.object({ path: z.string().min(1), sha256: sha }),
  edits: z.number().int().nonnegative(),
  objectives: z.object({ status: z.string() }),
});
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
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const lockFile = (board: string) => join(dirname(board), `~${basename(board)}.lck`);
async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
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
/** A unified diff of the board text (or a FreeCAD Document.xml), cut to DIFF_LINES lines; the run's report lists every change. */
function boardDiff(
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

/**
 * Prepares writing a kicad-layout candidate over its source board: the run folder, its state, the candidate and the
 * target are checked here, and the apply step (the write flow's commitChange) checks the hashes and KiCad's lock file
 * again right before it writes.
 */
export async function prepareApplyCandidate(
  ctx: ToolContext,
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  signal = toolSignal(ctx, signal);
  signal.throwIfAborted();
  const args = applyCandidateParams.parse(raw);
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  host.assertWritable?.();
  const workbench = await toolPathGuard(ctx);
  const run = await workbench.resolve(args.run);
  if (run.relative === "." || !(await lstat(run.absolute)).isDirectory())
    throw Error("Choose a kicad-layout run folder allowed by the current permission mode.");
  const statePath = await workbench.resolve(`${run.relative}/state.json`);
  const noState = () =>
    Error("The folder holds no kicad-layout state or freecad state (state.json, format 1).");
  let stateJson: unknown;
  try {
    stateJson = JSON.parse(await readFile(statePath.absolute, "utf8"));
  } catch {
    throw noState();
  }
  if ((stateJson as { kind?: unknown } | null)?.kind === "freecad-state")
    return prepareFreecad(ctx, args, signal, workbench, run, stateJson);
  const parsed = stateSchema.safeParse(stateJson);
  if (!parsed.success) throw noState();
  const state = parsed.data;
  if (args.target !== undefined) throw Error("A target is given only for a generated FreeCAD candidate.");
  if (ctx.candidatePlugins && !ctx.candidatePlugins.includes(kicadLayoutPluginId))
    throw Error("The official kicad-layout plugin is not loaded in this workbench.");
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

type Guard = Awaited<ReturnType<typeof toolPathGuard>>;
type Resolved = Awaited<ReturnType<Guard["resolve"]>>;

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
async function prepareFreecad(
  ctx: ToolContext,
  args: z.infer<typeof applyCandidateParams>,
  signal: AbortSignal,
  workbench: Guard,
  run: Resolved,
  raw: unknown,
): Promise<PreparedChange> {
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  if (ctx.candidatePlugins && !ctx.candidatePlugins.includes(freecadPluginId))
    throw Error("The official freecad plugin is not loaded in this workbench.");
  const parsed = freecadStateSchema.safeParse(raw);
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

export const applyCandidateTool: ToolDefinition = {
  name: "apply_candidate",
  class: "write",
  description:
    "Write a candidate after the user asks to apply it: give the run folder (`run`). A kicad-layout run (electronics-results/<run-id>) replaces its board when its objectives passed and the board is unchanged and closed in KiCad. A freecad-tool run (mechanical-results/<run-id>) whose verdict passed replaces its source FCStd (modify) or, with `target` (a new .FCStd path), creates the generated model; ask the user to close the document in FreeCAD first. The change needs approval like a write.",
  params: applyCandidateParams,
  prepare: (ctx, args, signal) => prepareApplyCandidate(ctx, args, signal),
  execute: async (ctx, args, signal) => (await prepareApplyCandidate(ctx, args, signal)).apply(signal),
};
