import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, realpath, stat, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type Database from "better-sqlite3";
import { formatPatch, parsePatch, structuredPatch } from "diff";
import { z } from "zod";
import { replaceFile } from "../artifacts/store.js";
import type { ProgramChangeRequest } from "../plugins/program-request.js";
import { type GuardedPath, PathGuard } from "../workbench/path-guard.js";
import type { WriteQueue } from "../workbench/write-queue.js";
import { isBinary, textCodec, utf16Bom } from "./binary.js";
import type { ToolContext } from "./context.js";
import { toolPathGuard } from "./context.js";
import { exactMatches, lineEndingMatches, replaceKeepingLineEndings } from "./line-endings.js";

export const writeParams = z.strictObject({ path: z.string().min(1), content: z.string() });
export const editParams = z.strictObject({
  path: z.string().min(1),
  oldString: z
    .string()
    .min(1)
    .describe("Exact text to replace, copied from the file without the line-number prefix of read."),
  newString: z.string().describe("Replacement text."),
  replaceAll: z.boolean().optional().describe("Replace every match instead of requiring exactly one."),
});
export interface ChangeHost {
  db: Database.Database;
  queue: WriteQueue;
  sessionId: string;
  turnId: string;
  callId: string;
  now(): string;
  assertWritable?(): void;
  /** Persist in the caller's transaction; optional publication runs after commit. */
  recorded(event: ChangeEvent): (() => void) | undefined;
}
export interface PluginChangeHost
  extends Pick<ChangeHost, "queue" | "sessionId" | "turnId" | "callId" | "now" | "assertWritable"> {
  commit(options: CommitOptions): PreparedChange["apply"];
}
/** Line counts of a change, or diffIncomplete when its diff ran out of its calculation budget. */
export type LineCounts = { added: number; removed: number } | { diffIncomplete: true };
export type ChangeEvent = { type: "change.recorded"; changeId: number; path: string } & LineCounts;
/**
 * The line counts of a stored diff. An applied change always differs from its file, so an empty stored diff is
 * one that ran out of its calculation budget: its counts are unknown, not zero.
 */
export function lineCounts(diff: string): LineCounts {
  if (diff === "") return { diffIncomplete: true };
  const lines = parsePatch(diff).flatMap((patch) => patch.hunks.flatMap((hunk) => hunk.lines));
  return {
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  };
}
export interface FileChangeRequest {
  readonly workbench: string;
  readonly sessionId: string;
  readonly turnId: string;
  readonly callId: string;
  readonly tool:
    | "write"
    | "edit"
    | "apply_candidate"
    | "electrical_model_change"
    | "industrial_catalog_import"
    | "electrical_network"
    | "protection_coordination"
    | "motor_drives"
    | "power_quality"
    | "lighting_design";
  readonly path: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly existed: boolean;
  readonly beforeSha256: string | null;
  readonly afterSha256: string;
  readonly diff: string;
  readonly bytes: number;
  readonly protected: boolean;
  readonly scope?: "filesystem";
}
export type ChangeRequest =
  | FileChangeRequest
  | (Omit<FileChangeRequest, "tool" | "afterSha256"> & {
      readonly tool: "web_download";
      readonly afterSha256: null;
      readonly download: { readonly url: string; readonly maxBytes: number };
    })
  | ProgramChangeRequest
  | PluginInstallRequest;
export interface PluginInstallRequest extends Omit<FileChangeRequest, "tool"> {
  readonly tool: "plugin_install";
}
export interface PreparedChange {
  readonly request: ChangeRequest;
  readonly unchanged?: true;
  apply(signal: AbortSignal): Promise<Record<string, unknown>>;
}
// A larger bound lets the diff of two long, different texts hold the host for many seconds.
const DIFF_EDITS = 4000;
const DIFF_TIMEOUT_MS = 100;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const conflict = () => Error("Conflict: the file changed. Read it again before preparing a new change.");
async function contents(target: GuardedPath): Promise<Buffer | null> {
  try {
    if (!(await lstat(target.absolute)).isFile()) throw Error("Choose an ordinary workbench file.");
    return await readFile(target.absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
export function protectedPath(path: string): boolean {
  const key = process.platform === "win32" ? path.toLowerCase() : path;
  return key === ".vera" || key.startsWith(".vera/");
}
/** Agent writes cannot exercise the user's plugin/settings/session management authority. */
export async function assertAgentWritable(ctx: ToolContext, target: GuardedPath): Promise<void> {
  const identity = (path: string) => (process.platform === "win32" ? path.toLowerCase() : path);
  const path = identity(target.absolute);
  if (/(?:^|[\\/])\.vera[\\/]workbench\.yaml$/.test(path))
    throw Error("Workbench configuration is managed by the user.");
  if (/(?:^|[\\/])\.vera[\\/]plugins(?:[\\/]|$)/.test(path))
    throw Error("Workbench plugins are managed by the user. Draft plugins outside .vera/plugins.");
  for (const managed of [
    ...(ctx.managedRoots ?? []),
    ...(ctx.pluginBuilder ? [ctx.pluginBuilder.root] : []),
  ]) {
    const root = identity(
      await realpath(managed).catch((error) => {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        return resolve(managed);
      }),
    );
    const rel = relative(root, path);
    if (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
      throw Error("Application and installed plugin files are managed by the user.");
  }
  try {
    if ((await lstat(target.absolute)).nlink > 1) throw Error("Linked files cannot be changed by the agent.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
/** Output bytes live only in this closure, never in an observer-mutable request. */
export async function prepareChange(
  ctx: ToolContext,
  tool: "write" | "edit",
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  signal.throwIfAborted();
  const args = tool === "write" ? writeParams.parse(raw) : editParams.parse(raw);
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  host.assertWritable?.();
  const guard = await toolPathGuard(ctx, true);
  const target = await guard.resolve(args.path);
  await assertAgentWritable(ctx, target);
  if (target.relative === ".") throw Error("Choose a workbench file.");
  const before = await contents(target);
  const beforeSha256 = before === null ? null : hash(before);
  const read = ctx.lastReads.get(target.key);
  // The encoding read decoded the file with (M14): edit and write keep it.
  const recorded = before === null ? undefined : read?.encoding;
  const utf16 = recorded === "utf-16le" || recorded === "utf-16be";
  // What the file is comes first: a binary read keeps no fingerprint, so "read it first" sent the model
  // back to a read that answered binary again.
  if (before !== null && utf16Bom(before) && !utf16)
    throw Error("This file is UTF-16. Read it with read first; edit and write then keep its encoding.");
  if (before !== null && !utf16 && isBinary(before)) {
    // Without NUL bytes it may be text in a single-byte encoding, which read shows with asText and edit
    // changes byte for byte in that encoding. A file with NUL bytes is never changed as text.
    if (before.includes(0)) throw Error("Cannot change a binary file with text tools.");
    if (!read?.asText)
      throw Error(
        "This file looks binary but has no NUL bytes: if it is text in a single-byte encoding, read it with asText: true first.",
      );
  }
  if (before !== null && !read)
    throw Error(
      tool === "write" ? "Read the file before overwriting it." : "Read the file before editing it.",
    );
  if (before !== null && read?.sha256 !== beforeSha256) throw conflict();
  let replacements = 0;
  let output: string;
  // A file that is not valid UTF-8 is changed byte for byte in the encoding read showed it in: the one
  // read recorded (a chosen encoding, UTF-16), else Windows-1252 (cp1252 vendor sources). Decoding it as
  // UTF-8 would turn every such byte in the whole file into U+FFFD on save. A change keeps that encoding,
  // and a character the encoding lacks is refused rather than turning the file into UTF-8.
  const legacy = before !== null && !Buffer.from(before.toString("utf8"), "utf8").equals(before);
  const encoding = recorded && recorded !== "utf-8" ? recorded : legacy ? "windows-1252" : undefined;
  const codec = encoding ? textCodec(encoding) : undefined;
  if (encoding && !codec)
    throw Error(
      `Edit and write cannot write ${encoding}; they keep UTF-8, UTF-16 and single-byte encodings.`,
    );
  const original = before === null ? "" : codec ? codec.decode(before) : before.toString("utf8");
  if (before !== null && codec && !codec.encode(original)?.equals(before))
    throw Error(`This file has bytes that are not valid ${encoding}, so a change would alter them.`);
  // The first character the file's encoding lacks, named in a short refusal.
  const unencodable = (text: string) => {
    const char = Array.from(text).find((each) => !codec?.encode(each));
    return Error(
      `This file is ${encoding}, which has no "${char}". Use only characters ${encoding} can hold.`,
    );
  };
  if (codec && "newString" in args && !codec.encode(args.newString)) throw unencodable(args.newString);
  if ("content" in args) {
    output = args.content;
    if (before !== null) {
      // An overwrite keeps the file's format, as edit does: models write LF and no BOM, and a file that
      // silently changes its line endings shows every line as changed in the approval and in Git.
      const bom = original.startsWith("\ufeff") && !output.startsWith("\ufeff");
      if (original.includes("\r\n") && !/(?<!\r)\n/.test(original) && !output.includes("\r"))
        output = output.replace(/\n/g, "\r\n");
      if (bom) output = `\ufeff${output}`;
    }
  } else {
    if (before === null) throw Error("File not found. Read an existing file before editing it.");
    const bom = original.startsWith("\ufeff") ? "\ufeff" : "";
    const text = bom ? original.slice(1) : original;
    const crlf = text.includes("\r\n");
    const normalize = (value: string) => (crlf ? value.replace(/\r?\n/g, "\r\n") : value);
    // The exact text first: in a file with mixed line endings an LF passage matches only as written.
    // Then the CRLF form, for a model that sends LF for a CRLF file. In a file with only CRLF the CRLF
    // form comes first: an LF passage that starts with a line break matched after the line's CR, and
    // the replacement then brought bare LF lines into the file (G6).
    const onlyCrlf = crlf && !/(?<!\r)\n/.test(text);
    const forms = onlyCrlf
      ? [normalize(args.oldString), args.oldString]
      : [args.oldString, normalize(args.oldString)];
    const found = forms.map((form) => exactMatches(text, form)).find((ranges) => ranges.length);
    // Last, with CRLF and LF alike: a passage that crosses from CRLF lines into LF lines.
    const matches = found ?? lineEndingMatches(text, args.oldString);
    replacements = matches.length;
    if (!replacements)
      throw Error(
        "oldString was not found. Read the file and use its exact text, without the line-number prefix.",
      );
    if (replacements > 1 && !args.replaceAll)
      throw Error(`oldString has ${replacements} matches. Use unique text or replaceAll.`);
    // The replacement follows the line endings of what it replaces, or of the line it is in.
    output = bom + replaceKeepingLineEndings(text, matches, args.newString);
  }
  const after = codec ? codec.encode(output) : Buffer.from(output, "utf8");
  if (!after) throw unencodable(output);
  const afterSha256 = hash(after);
  const unchanged = beforeSha256 === afterSha256;
  const changePath = guard.scope === "filesystem" ? target.absolute.replaceAll("\\", "/") : target.relative;
  // An unbounded diff of two large, different texts blocks the process; the change stays possible without it.
  const patch = unchanged
    ? undefined
    : structuredPatch(changePath, changePath, original, output, "", "", {
        maxEditLength: DIFF_EDITS,
        timeout: DIFF_TIMEOUT_MS,
      });
  const lines = patch?.hunks.flatMap((hunk) => hunk.lines) ?? [];
  const added = lines.filter((line) => line.startsWith("+")).length;
  const removed = lines.filter((line) => line.startsWith("-")).length;
  const diff = patch ? formatPatch(patch) : "";
  guard.assertAuthorized();
  const request = Object.freeze({
    workbench: ctx.root,
    sessionId: host.sessionId,
    turnId: host.turnId,
    callId: host.callId,
    tool,
    path: changePath,
    args: Object.freeze({ ...args }),
    existed: before !== null,
    beforeSha256,
    afterSha256,
    diff,
    bytes: after.length,
    protected: protectedPath(target.relative),
    ...(guard.scope === "filesystem" ? { scope: "filesystem" as const } : {}),
  });
  // A diff that ran out of its budget counted nothing: the line counts are unknown, not zero.
  const result =
    tool === "write"
      ? { path: changePath, bytes: after.length, created: before === null }
      : !unchanged && !patch
        ? { path: changePath, replacements, diffIncomplete: true }
        : { path: changePath, replacements, added, removed };
  if (unchanged)
    return Object.freeze({
      request,
      unchanged: true as const,
      async apply(applySignal: AbortSignal) {
        signal.throwIfAborted();
        applySignal.throwIfAborted();
        host.assertWritable?.();
        guard.assertAuthorized();
        return { ...result, unchanged: true };
      },
    });
  return Object.freeze({
    request,
    apply: commitChange({
      ctx,
      signal,
      target,
      path: args.path,
      before,
      beforeSha256,
      after,
      afterSha256,
      changePath,
      diff,
      added,
      removed,
      result,
    }),
  });
}

/** What `commitChange` writes and how it checks the target again; `check` adds a caller's own conditions. */
export interface CommitOptions {
  readonly ctx: ToolContext;
  readonly signal: AbortSignal;
  readonly target: GuardedPath;
  readonly path: string;
  readonly before: Buffer | null;
  readonly beforeSha256: string | null;
  readonly after: Buffer;
  readonly afterSha256: string;
  readonly changePath: string;
  readonly diff: string;
  readonly added: number;
  readonly removed: number;
  readonly result: Record<string, unknown>;
  readonly check?: () => Promise<void>;
}

/** Writes prepared bytes once, inside the write queue: the target must still hold the before hash (and pass the
 * caller's check) before the temporary file, after it and right before the rename; the change row records it. */
export function commitChange(options: CommitOptions): PreparedChange["apply"] {
  const {
    ctx,
    signal,
    target,
    before,
    beforeSha256,
    after,
    afterSha256,
    changePath,
    diff,
    added,
    removed,
    result,
  } = options;
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  if ("commit" in host) return host.commit(options);
  // Capture host identity as well: caller changes to its next call cannot retarget this row.
  const identity = { sessionId: host.sessionId, callId: host.callId };
  let consumed = false;
  return async (applySignal: AbortSignal) => {
    if (consumed) throw Error("Prepared change was already consumed.");
    consumed = true;
    return host.queue.run(async () => {
      let currentGuard: PathGuard | undefined;
      const check = async () => {
        signal.throwIfAborted();
        applySignal.throwIfAborted();
        host.assertWritable?.();
        const guard = await toolPathGuard(ctx, true);
        const current = await guard.resolve(options.path);
        await assertAgentWritable(ctx, current);
        if (current.key !== target.key || current.relative !== target.relative) throw conflict();
        const currentBytes = await contents(current);
        if ((currentBytes === null ? null : hash(currentBytes)) !== beforeSha256) throw conflict();
        await options.check?.();
        guard.assertAuthorized();
        currentGuard = guard;
        return current;
      };
      await check();
      currentGuard?.assertAuthorized();
      await mkdir(dirname(target.absolute), { recursive: true });
      await check();
      currentGuard?.assertAuthorized();
      const id = Number(
        host.db
          .prepare(
            "INSERT INTO changes(session_id,tool_call_id,path,before_sha256,after_sha256,diff,status,created_at) VALUES (?,?,?,?,?,?,'pending',?)",
          )
          .run(identity.sessionId, identity.callId, changePath, beforeSha256, afterSha256, diff, host.now())
          .lastInsertRowid,
      );
      const temporary = join(dirname(target.absolute), `.vera-change-${randomUUID()}.tmp`);
      let renamed = false;
      try {
        const mode =
          before !== null && process.platform !== "win32"
            ? (await stat(target.absolute)).mode & 0o777
            : undefined;
        currentGuard?.assertAuthorized();
        const file = await open(temporary, "wx", 0o600);
        let mtimeMs: number;
        try {
          await file.writeFile(after);
          if (mode !== undefined) await file.chmod(mode);
          await file.sync();
          mtimeMs = (await file.stat()).mtimeMs;
        } finally {
          await file.close();
        }
        await check();
        currentGuard?.assertAuthorized();
        await replaceFile(temporary, target.absolute);
        renamed = true;
        // A file read with asText stays text, in the encoding it was read in, for the next edit.
        const { asText, encoding } = ctx.lastReads.get(target.key) ?? {};
        ctx.lastReads.set(target.key, {
          sha256: afterSha256,
          mtimeMs,
          ...(asText ? { asText } : {}),
          ...(encoding ? { encoding } : {}),
        });
        let publish: (() => void) | undefined;
        try {
          publish = host.db.transaction(() => {
            host.assertWritable?.();
            host.db.prepare("UPDATE changes SET status='applied' WHERE id=?").run(id);
            return host.recorded({
              type: "change.recorded",
              changeId: id,
              path: changePath,
              ...(diff === "" ? { diffIncomplete: true as const } : { added, removed }),
            });
          })();
        } catch {
          // The pending row lets recovery reconcile the history after the committed rename.
          return { ...result, historyPending: true };
        }
        publish?.();
        return result;
      } finally {
        if (!renamed)
          await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") throw error;
          });
      }
    });
  };
}
export async function recoverChanges(
  root: string,
  db: Database.Database,
  signal: AbortSignal,
  host?: {
    assertWritable?(): void;
    recorded?(sessionId: string, event: ChangeEvent): (() => void) | undefined;
  },
): Promise<void> {
  const rows = db
    .prepare(
      "SELECT id,session_id,path,before_sha256,after_sha256,diff FROM changes WHERE status='pending' ORDER BY id",
    )
    .all() as {
    id: number;
    session_id: string;
    path: string;
    before_sha256: string | null;
    after_sha256: string;
    diff: string;
  }[];
  for (const row of rows) {
    signal.throwIfAborted();
    let current: string | null | undefined;
    try {
      // Bypass records canonical absolute paths. Recovery only checks hashes; it never rewrites targets.
      const bytes = await contents(
        await (await PathGuard.create(root, root, isAbsolute(row.path) ? "filesystem" : "workbench")).resolve(
          row.path,
        ),
      );
      current = bytes === null ? null : hash(bytes);
    } catch {
      current = undefined;
    }
    signal.throwIfAborted();
    host?.assertWritable?.();
    if (current === row.after_sha256) {
      const publish = db.transaction(() => {
        db.prepare("UPDATE changes SET status='applied' WHERE id=? AND status='pending'").run(row.id);
        return host?.recorded?.(row.session_id, {
          type: "change.recorded",
          changeId: row.id,
          path: row.path,
          ...lineCounts(row.diff),
        });
      })();
      publish?.();
    } else if (current === row.before_sha256)
      db.prepare("DELETE FROM changes WHERE id=? AND status='pending'").run(row.id);
    else db.prepare("UPDATE changes SET status='conflict' WHERE id=? AND status='pending'").run(row.id);
  }
}
