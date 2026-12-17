// REQ-FUNC-1038fc3b REQ-FUNC-0fa72521 REQ-FUNC-9ea1dadf REQ-SEC-c10a8e90
import {
  GIT_DIFF_PATCH_LIMIT,
  GIT_HISTORY_PAGE_SIZE,
  GIT_REVIEW_LIMIT,
  type GitDiffResult,
} from "@vera/shared";
import { isText, patchResult, rawDiffRecords } from "./diff.js";
import { exactFilePathspec, scoped } from "./index-scope.js";
import type { GitCommand } from "./read.js";
import { GitReadError, type GitRepository, safeBranchRef } from "./repository.js";

const oid = /^[0-9a-f]{40}$/;
const zeroOid = "0".repeat(40);
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Validate branch metadata from the isolated refs snapshot, never from IPC. */
export async function readBranchTips(run: GitCommand, head: string, looseBranches: boolean) {
  const symbolic = head.startsWith("ref: ");
  const label = symbolic ? head.slice(5) : "HEAD";
  const headOid = utf8
    .decode(await run(["rev-parse", "--verify", "--quiet", "HEAD"], 64, "allow-unborn-head"))
    .trimEnd();
  const listed = await run(
    [
      "for-each-ref",
      "--format=%(refname)%00%(objectname)%00%(objecttype)%00%(symref)",
      "refs/heads/",
      "refs/remotes/",
    ],
    1024 * 1024,
  );
  const records = utf8.decode(listed).split("\n");
  if (records.pop() !== "") throw new GitReadError("failed");
  const branches = records.flatMap((record) => {
    const [label, value, kind, symbolic, ...rest] = record.split("\0");
    if (
      !label ||
      !safeBranchRef(label) ||
      !value ||
      !oid.test(value) ||
      !kind ||
      symbolic === undefined ||
      rest.length
    )
      throw new GitReadError("failed");
    return symbolic || kind !== "commit" ? [] : [{ label, oid: value }];
  });
  if (!headOid && symbolic && !looseBranches && !records.length)
    return { head: { label, oid: null }, branches };
  if (!oid.test(headOid)) throw new GitReadError("failed");
  const commit = utf8.decode(await run(["rev-parse", "--verify", "HEAD^{commit}"], 64)).trimEnd();
  if (commit !== headOid) throw new GitReadError("failed");
  if (branches.length > GIT_REVIEW_LIMIT) throw new GitReadError("output-limit");
  return { head: { label, oid: headOid }, branches };
}

/** Read bounded commit summaries from the local HEAD snapshot. */
export async function readCommitTips(run: GitCommand, head: string) {
  const revision = utf8
    .decode(await run(["rev-parse", "--verify", "--quiet", "HEAD"], 64, "allow-unborn-head"))
    .trimEnd();
  if (!revision && head.startsWith("ref: ")) return [];
  if (!oid.test(revision)) throw new GitReadError("failed");
  const commit = utf8.decode(await run(["rev-parse", "--verify", "HEAD^{commit}"], 64)).trimEnd();
  if (commit !== revision) throw new GitReadError("failed");
  const output = await run(
    ["log", "-z", `--max-count=${GIT_HISTORY_PAGE_SIZE}`, "--format=%H%x00%cI%x00%s", revision, "--"],
    256 * 1024,
  );
  const fields = utf8.decode(output).split("\0");
  if (fields.pop() !== "" || fields.length % 3 || fields[0] !== revision) throw new GitReadError("failed");
  if (fields.length > GIT_HISTORY_PAGE_SIZE * 3) throw new GitReadError("output-limit");
  const revisions = [];
  const seen = new Set<string>();
  for (let index = 0; index < fields.length; index += 3) {
    const [value, date, subject] = fields.slice(index, index + 3);
    if (!value || !oid.test(value) || seen.has(value) || !date || subject === undefined)
      throw new GitReadError("failed");
    const timestamp = new Date(date);
    if (!Number.isFinite(timestamp.getTime())) throw new GitReadError("failed");
    seen.add(value);
    revisions.push({
      oid: value,
      date: timestamp.toISOString(),
      subject: subject.replace(/[\p{Cc}\p{Cf}]/gu, " "),
    });
  }
  return revisions;
}

function comparison(base: string, head: string) {
  if (!oid.test(base) || !oid.test(head)) throw new GitReadError("failed");
  return [
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--no-relative",
    "--ignore-submodules=all",
    "--no-abbrev",
    "--no-renames",
    "-z",
    base,
    head,
  ];
}

function regularChange(record: ReturnType<typeof rawDiffRecords>[number]) {
  const validSide = (mode: string, value: string) =>
    mode === "000000" ? value === zeroOid : /^(100644|100755)$/.test(mode) && value !== zeroOid;
  return (
    validSide(record.oldMode, record.oldOid) &&
    validSide(record.newMode, record.newOid) &&
    (record.oldMode !== "000000" || record.newMode !== "000000")
  );
}

export async function readBranchChanges(repo: GitRepository, base: string, head: string, run: GitCommand) {
  const [command = "", ...args] = comparison(base, head);
  const raw = await run(
    [command, "--raw", ...args, "--", ...(repo.prefix ? [repo.prefix] : [])],
    4 * 1024 * 1024,
  );
  const changes = rawDiffRecords(raw).flatMap((record) => {
    const path = scoped(record.from, repo.prefix);
    if (path === undefined || /^\.vera(?:\/|$)/i.test(path)) return [];
    if (record.from !== record.to || !/^:(?:[^ ]+ ){4}[ADMT]$/.test(record.raw))
      throw new GitReadError("failed");
    return regularChange(record) ? [{ path, record }] : [];
  });
  if (changes.length > GIT_REVIEW_LIMIT) throw new GitReadError("output-limit");
  return changes;
}

export type BranchChange = Awaited<ReturnType<typeof readBranchChanges>>[number];

/** Extract hunks for one admitted record; confirm Git returned that exact record again. */
export async function readBranchPatch(
  repo: GitRepository,
  base: string,
  head: string,
  change: BranchChange,
  run: GitCommand,
): Promise<GitDiffResult> {
  const context = { base: "branch" } as const;
  const { path, record } = change;
  if (scoped(record.from, repo.prefix) !== path || record.from !== record.to || !regularChange(record))
    return { ...context, state: "unavailable" };
  for (const value of new Set([record.oldOid, record.newOid])) {
    if (!oid.test(value)) throw new GitReadError("failed");
    if (value !== zeroOid && !isText(await run(["cat-file", "blob", value], 512 * 1024)))
      return { ...context, state: "binary" };
  }
  const [command = "", ...args] = comparison(base, head);
  const patch = await run(
    [command, "--patch-with-raw", "--numstat", ...args, "--", exactFilePathspec(record.from)],
    GIT_DIFF_PATCH_LIMIT,
    "exact-file-paths",
  );
  return patchResult(patch, record, context);
}
