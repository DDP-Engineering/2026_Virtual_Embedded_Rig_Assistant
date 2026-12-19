import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { BranchReviewService } from "./branch-review-service.js";
import { GitReader, installedGit } from "./read.js";
import { containingRepository } from "./repository.js";

let temporary: string;
let root: string;
let executable: string;
let reader: GitReader;
const signal = () => new AbortController().signal;
const git = (...args: string[]) =>
  execFileSync(
    executable,
    ["--literal-pathspecs", "-c", "user.name=VERA", "-c", "user.email=test@example.invalid", ...args],
    {
      cwd: root,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
const file = (path: string, value: string | Buffer) => writeFile(join(root, path), value);
async function diff(
  path: string,
  comparison: "staged" | "unstaged",
  scope = "bench",
  requestSignal = signal(),
) {
  const repo = await containingRepository(join(root, scope), requestSignal);
  if (!repo) throw Error("Fixture has no repository");
  return reader.diff(repo, path, comparison, requestSignal);
}

beforeEach(async () => {
  temporary = await mkdtemp(join(tmpdir(), "vera-git-diff-"));
  root = join(temporary, "repo");
  const app = join(temporary, "app");
  await Promise.all([mkdir(join(root, "bench"), { recursive: true }), mkdir(app)]);
  executable = (await installedGit(app, signal())) ?? "";
  expect(executable).not.toBe("");
  reader = new GitReader(app);
  git("init", "-b", "main");
});
afterEach(async () => {
  await rm(temporary, { recursive: true, force: true });
});

it("distinguishes unborn, detached without refs, broken HEAD and an oversized packed catalogue", async () => {
  const repo = await containingRepository(root, signal());
  if (!repo) throw Error("Missing fixture repo");
  const request = { workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", indexLease: 1 };
  const review = new BranchReviewService({
    scope: () => ({ ...request, folder: repo.scope, enabled: true }),
    reader,
    label: (_id, label) => label,
    patch: (_id, displayPath, result) => ({ displayPath, result }),
  });
  expect(await review.tips(request)).toEqual({
    state: "empty",
    head: { label: "refs/heads/main", oid: null },
  });
  git("commit", "--allow-empty", "-m", "Tip");
  const tip = git("rev-parse", "HEAD").toString().trim();
  git("switch", "--detach", tip);
  git("branch", "-D", "main");
  expect(await review.tips(request)).toEqual({ state: "empty", head: { label: "HEAD", oid: tip } });
  git("branch", "other", tip);
  git("symbolic-ref", "HEAD", "refs/heads/unborn");
  expect(await review.tips(request)).toEqual({ state: "unavailable" });
  await file(".git/HEAD", `${tip}\n`);
  await file(".git/packed-refs", Buffer.alloc(8 * 1024 * 1024 + 1, 32));
  expect(await review.tips(request)).toEqual({ state: "truncated" });
  await expect(reader.status(repo, signal())).rejects.toMatchObject({ reason: "unsupported" });
  expect(await reader.history(repo, "file.txt", signal())).toMatchObject({ state: "unavailable" });
});

it("compares pinned committed tips with exact scoped file patches and local-only branch discovery", async () => {
  await file("bench/[review].txt", "base\n");
  await file("bench/overlap", "removed file\n");
  await file("sibling", "outside base\n");
  git("add", ".");
  git("commit", "-m", "Base");
  git("switch", "-c", "packed/base");
  await file("bench/[review].txt", "branch-only\n");
  git("commit", "-am", "Branch tip");
  const base = git("rev-parse", "HEAD").toString().trim();
  git("switch", "main");
  git("pack-refs", "--all");
  git("update-ref", "refs/remotes/origin/other", base);
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/other");
  git("config", "remote.origin.url", "https://example.invalid/never-fetch");
  git("config", "diff.external", "must-never-run");
  await file("bench/[review].txt", "committed\n");
  await rm(join(root, "bench/overlap"));
  await mkdir(join(root, "bench/overlap"));
  await file("bench/overlap/child", "descendant content\n");
  await file("bench/oversized", "line\n".repeat(4100));
  await file("sibling", "outside head\n");
  git("add", ".");
  const blob = git("rev-parse", ":bench/[review].txt").toString().trim();
  git("update-index", "--add", "--cacheinfo", `120000,${blob},bench/link`);
  git("update-index", "--add", "--cacheinfo", `160000,${base},bench/submodule`);
  git("commit", "-m", "Head");
  await file("bench/[review].txt", "unstaged\n");
  const index = await readFile(join(root, ".git", "index"));
  const repo = await containingRepository(join(root, "bench"), signal());
  if (!repo) throw Error("Missing fixture repo");
  const catalogue = await reader.branchTips(repo, signal());
  if (catalogue.head.oid === null) throw Error("Missing committed fixture HEAD");
  expect(catalogue.head.label).toBe("refs/heads/main");
  expect(catalogue.branches).toContainEqual({ label: "refs/heads/packed/base", oid: base });
  expect(catalogue.branches).toContainEqual({ label: "refs/remotes/origin/other", oid: base });
  expect(catalogue.branches.some((tip) => tip.label.endsWith("/HEAD"))).toBe(false);
  git("update-ref", "refs/remotes/origin/other", catalogue.head.oid);
  const changes = await reader.branchChanges(repo, base, catalogue.head.oid, signal());
  expect(changes.map(({ path }) => path)).toEqual(["[review].txt", "overlap", "overlap/child", "oversized"]);
  expect(await reader.branchChanges(repo, base, base, signal())).toEqual([]);
  const change = changes[0];
  if (!change) throw Error("Missing fixture change");
  const patch = await reader.branchPatch(repo, base, catalogue.head.oid, change, signal());
  expect(patch).toMatchObject({ state: "patch", patch: expect.stringContaining("-branch-only\n+committed") });
  expect(JSON.stringify(patch)).not.toMatch(/outside|unstaged|\[review\]/);
  const deletion = changes.find(({ path }) => path === "overlap");
  const oversized = changes.find(({ path }) => path === "oversized");
  if (!deletion || !oversized) throw Error("Missing fixture changes");
  const removed = await reader.branchPatch(repo, base, catalogue.head.oid, deletion, signal());
  expect(removed).toMatchObject({ state: "patch", patch: expect.stringContaining("-removed file") });
  expect(JSON.stringify(removed)).not.toContain("descendant content");
  expect(await reader.branchPatch(repo, base, catalogue.head.oid, oversized, signal())).toEqual({
    state: "too-large",
    base: "branch",
  });
  expect(await readFile(join(root, ".git", "index"))).toEqual(index);
  git("switch", "--detach", catalogue.head.oid);
  expect((await reader.branchTips(repo, signal())).head).toEqual({ label: "HEAD", oid: catalogue.head.oid });
});

it("keeps the shallow HEAD history boundary even when its parent is stored locally", async () => {
  git("commit", "--allow-empty", "-m", "Older than shallow boundary");
  const older = git("rev-parse", "HEAD").toString().trim();
  git("commit", "--allow-empty", "-m", "Shallow boundary");
  const boundary = git("rev-parse", "HEAD").toString().trim();
  git("commit", "--allow-empty", "-m", "Tip");
  const head = git("rev-parse", "HEAD").toString().trim();
  await file(".git/shallow", `${boundary}\n`);
  expect(git("cat-file", "-t", older).toString().trim()).toBe("commit");
  expect(git("rev-list", "HEAD").toString().trim().split(/\r?\n/)).toEqual([head, boundary]);
  const repo = await containingRepository(root, signal());
  if (!repo) throw Error("Missing fixture repo");
  const request = { workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", indexLease: 1 };
  const review = new BranchReviewService({
    scope: () => ({ ...request, folder: repo.scope, enabled: true }),
    reader,
    label: (_id, label) => label,
    patch: (_id, displayPath, result) => ({ displayPath, result }),
  });
  expect(await review.commitTips(request)).toMatchObject({
    state: "ready",
    commits: [{ oid: head }, { oid: boundary }],
  });
  await file(".git/shallow", "not an object id\n");
  expect(await review.commitTips(request)).toEqual({ state: "unavailable" });
});

it("compares two non-HEAD commits from a bounded local catalogue after HEAD moves", async () => {
  const repo = await containingRepository(join(root, "bench"), signal());
  if (!repo) throw Error("Missing fixture repo");
  const request = { workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", indexLease: 1 };
  const review = new BranchReviewService({
    scope: () => ({ ...request, folder: repo.scope, enabled: true }),
    reader,
    label: (_id, label) => label,
    patch: (_id, displayPath, result) => ({ displayPath, result }),
  });
  expect(await review.commitTips(request)).toEqual({ state: "unborn" });
  const oid = () => git("rev-parse", "HEAD").toString().trim();
  git("commit", "--allow-empty", "-m", "Oldest");
  const oldest = oid();
  await file("bench/board.txt", "base\n");
  await file("sibling.txt", "outside base\n");
  git("add", ".");
  git("commit", "-m", "Base");
  const base = oid();
  await file("bench/board.txt", "target\n");
  await file("sibling.txt", "outside target\n");
  git("commit", "-am", "Target");
  const target = oid();
  await file("bench/board.txt", "at HEAD\n");
  git("commit", "-am", "Later HEAD");
  // Fixed identities and tree; extend the chain without touching the index or running hooks.
  const tree = git("rev-parse", "HEAD^{tree}").toString().trim();
  let tip = oid();
  for (let n = 0; n < 47; n++) {
    tip = git("commit-tree", tree, "-p", tip, "-m", `Later ${n}`).toString().trim();
  }
  git("update-ref", "HEAD", tip);
  git("pack-refs", "--all");
  const unrelated = git("commit-tree", tree, "-m", "Unrelated").toString().trim();
  git("branch", "unrelated", unrelated);
  await file("bench/board.txt", "staged\n");
  git("add", "bench/board.txt");
  await file("bench/board.txt", "unstaged\n");
  const index = await readFile(join(root, ".git", "index"));
  const catalogue = await review.commitTips(request);
  if (catalogue.state !== "ready") throw Error("Missing commit catalogue");
  const order = catalogue.commits.map(({ oid }) => oid);
  expect(order).toEqual(git("rev-list", "--max-count=50", tip).toString().trim().split(/\r?\n/));
  expect(order).toHaveLength(50);
  expect(order).not.toContain(oldest);
  expect(order).not.toContain(unrelated);
  const pick = (oid: string) => {
    const commit = catalogue.commits.find((entry) => entry.oid === oid);
    if (!commit) throw Error("Missing fixture commit");
    return commit.commitId;
  };
  const selection = { ...request, baseId: pick(base), targetId: pick(target) };
  git("update-ref", "HEAD", unrelated);
  expect(await review.commitChanges({ ...selection, targetId: selection.baseId })).toMatchObject({
    state: "empty",
    base: { oid: base },
    head: { oid: base },
  });
  const result = await review.commitChanges(selection);
  if (result.state !== "ready") throw Error("Missing pinned comparison");
  expect(result.files).toEqual([
    { row: 0, label: "board.txt", fileId: expect.stringMatching(/^[a-f0-9]{64}$/) },
  ]);
  const patch = await review.patch({ ...request, reviewId: result.reviewId, row: 0 });
  expect(patch).toMatchObject({
    comparison: "commits",
    base: { oid: base },
    head: { oid: target },
    result: { state: "patch", patch: expect.stringContaining("-base\n+target") },
  });
  expect(JSON.stringify(patch)).not.toMatch(/outside|staged|at HEAD/);
  expect(await readFile(join(root, ".git", "index"))).toEqual(index);
  expect(await readFile(join(root, "bench/board.txt"), "utf8")).toBe("unstaged\n");
  expect(oid()).toBe(unrelated);
  await rm(join(root, ".git", "objects", target.slice(0, 2), target.slice(2)));
  expect(await review.commitChanges(selection)).toEqual({ state: "unavailable" });
  expect(await review.patch({ ...request, reviewId: result.reviewId, row: 0 })).toMatchObject({
    result: { state: "unavailable" },
  });
}, 30_000);

it("reads combined comparisons independently, treats pathspec syntax literally, and preserves the index", async () => {
  const name = process.platform === "win32" ? "[mix].txt" : ":(glob)[mix]*.txt";
  await file(`bench/${name}`, "base\n");
  await file("bench/m.txt", "unrelated base\n");
  git("add", ".");
  git("commit", "-m", "Fixture");
  await file(`bench/${name}`, "staged\n");
  git("add", "--", `bench/${name}`);
  await file(`bench/${name}`, "working tree\n");
  await file("bench/m.txt", "unrelated change\n");
  const before = await readFile(join(root, ".git", "index"));
  expect(await diff(name, "staged")).toMatchObject({
    state: "patch",
    base: "head",
    patch: expect.stringContaining("-base\n+staged"),
  });
  const unstaged = await diff(name, "unstaged");
  expect(unstaged).toMatchObject({
    state: "patch",
    base: "index",
    patch: expect.stringContaining("-staged\n+working tree"),
  });
  expect(JSON.stringify(unstaged)).not.toContain("unrelated");
  expect(await readFile(join(root, ".git", "index"))).toEqual(before);
});

// B1 of the 2026-12-18 review: with autocrlf=true Git warns on stderr about an LF file and exits 0.
it("compares an LF file under core.autocrlf=true despite Git's line-ending warning", async () => {
  await file("bench/lf.txt", "a\nb\n");
  git("add", ".");
  git("commit", "-m", "Fixture");
  git("config", "core.autocrlf", "true");
  git("config", "core.safecrlf", "true");
  await file("bench/lf.txt", "a\nb\nc\n");
  expect(await diff("lf.txt", "unstaged")).toMatchObject({
    state: "patch",
    patch: expect.stringContaining("+c"),
  });
});

it("supports unborn additions and shows an untracked file as added, never an ignored one", async () => {
  await file("bench/added", "new line\n");
  git("add", "bench/added");
  await file("bench/untracked", "untracked content\nlast line");
  await file("bench/.gitignore", "local.env\n");
  await file("bench/local.env", "TOKEN=fake-local-value\n");
  await file("bench/empty", "");
  expect(await diff("added", "staged")).toMatchObject({
    state: "patch",
    base: "empty-tree",
    patch: expect.stringContaining("+new line"),
  });
  expect(await diff("untracked", "unstaged")).toEqual({
    state: "patch",
    base: "index",
    patch:
      "new file mode 100644\n@@ -0,0 +1,2 @@\n+untracked content\n+last line\n\\ No newline at end of file",
  });
  expect(await diff("empty", "unstaged")).toEqual({
    state: "patch",
    base: "index",
    patch: "new file mode 100644",
  });
  // An ignored file never reaches the comparison.
  expect(await diff("local.env", "unstaged")).toMatchObject({ state: "empty" });
  expect(await diff("untracked", "staged")).toMatchObject({ state: "empty" });
  expect(await diff("added", "unstaged")).toMatchObject({ state: "empty" });
});

it("reads staged and worktree deletions and both sides of a confined rename", async () => {
  await file("bench/old name", "one\ntwo\nthree\nfour\n");
  await file("bench/staged-deletion", "staged deletion\n");
  await file("bench/unstaged-deletion", "unstaged deletion\n");
  git("add", ".");
  git("commit", "-m", "Fixture");
  git("mv", "bench/old name", "bench/new name");
  await file("bench/new name", "one\ntwo\nthree\nfive\n");
  git("add", "bench/new name");
  git("rm", "bench/staged-deletion");
  await rm(join(root, "bench", "unstaged-deletion"));
  for (const endpoint of ["old name", "new name"])
    expect(await diff(endpoint, "staged")).toMatchObject({
      state: "patch",
      rename: { from: "old name", to: "new name" },
      patch: expect.stringContaining("-four\n+five"),
    });
  expect(await diff("staged-deletion", "staged")).toMatchObject({
    state: "patch",
    patch: expect.stringContaining("-staged deletion"),
  });
  expect(await diff("unstaged-deletion", "unstaged")).toMatchObject({
    state: "patch",
    patch: expect.stringContaining("-unstaged deletion"),
  });
});

it("keeps cross-scope rename endpoints, traversal, nested repositories and gitlinks unavailable", async () => {
  await file("bench/outgoing", "outgoing private\n");
  await file("incoming", "outside private\n");
  await mkdir(join(root, "bench", "nested"));
  await file("bench/nested/file", "tracked\n");
  git("add", ".");
  git("commit", "-m", "Fixture");
  git("mv", "incoming", "bench/incoming");
  git("mv", "bench/outgoing", "outside-name");
  expect(await diff("outgoing", "staged")).toMatchObject({ state: "unavailable" });
  expect(await diff("incoming", "staged")).toMatchObject({ state: "unavailable" });
  await expect(diff("../outside-name", "staged")).rejects.toThrow();
  const oid = git("rev-parse", "HEAD").toString().trim();
  git("update-index", "--add", "--cacheinfo", `160000,${oid},bench/submodule`);
  await expect(diff("submodule", "staged")).rejects.toThrow();
  await mkdir(join(root, "bench", "nested", ".git"));
  await expect(diff("nested/file", "unstaged")).rejects.toThrow();
});

it("reports binary and oversized changes without patch text and ignores unsafe diff drivers", async () => {
  await file("bench/binary", Buffer.from([0, 1, 2]));
  await file("bench/large", "x".repeat(600_000));
  await file("bench/text", "base\n");
  git("add", ".");
  git("commit", "-m", "Fixture");
  await file("bench/binary", Buffer.from([0, 2, 3]));
  await file("bench/large", "y".repeat(600_000));
  await file("bench/text", "working tree\n");
  await file("bench/.gitattributes", "text diff=evil\nbinary diff\n");
  git("config", "diff.evil.command", "must-not-run");
  git("config", "diff.evil.textconv", "must-not-run");
  git("config", "diff.external", "must-not-run");
  expect(await diff("binary", "unstaged")).toEqual({ state: "binary", base: "index" });
  expect(await diff("large", "unstaged")).toEqual({ state: "too-large", base: "index" });
  expect(await diff("text", "unstaged")).toMatchObject({
    state: "patch",
    patch: expect.stringContaining("+working tree"),
  });
});

it("shows conflicts explicitly for either comparison", async () => {
  await file("bench/conflict", "base\n");
  git("add", ".");
  git("commit", "-m", "Fixture");
  git("checkout", "-b", "other");
  await file("bench/conflict", "other\n");
  git("commit", "-am", "Other");
  git("checkout", "main");
  await file("bench/conflict", "main\n");
  git("commit", "-am", "Main");
  expect(() => git("merge", "other")).toThrow();
  expect(await diff("conflict", "staged")).toMatchObject({ state: "conflict" });
  expect(await diff("conflict", "unstaged")).toMatchObject({ state: "conflict" });
});

it("isolates a staged file replaced by a tracked directory and the inverse replacement", async () => {
  await file("bench/former-file", "former file line\n");
  await mkdir(join(root, "bench", "former-dir"));
  await file("bench/former-dir/child", "former child line\n");
  git("add", ".");
  git("commit", "-m", "Fixture");
  await rm(join(root, "bench", "former-file"));
  await mkdir(join(root, "bench", "former-file"));
  await file("bench/former-file/child", "replacement child line\n");
  await rm(join(root, "bench", "former-dir/child"));
  await rm(join(root, "bench", "former-dir"), { recursive: true });
  await file("bench/former-dir", "replacement file line\n");
  git("add", "-A");
  expect(await diff("former-file", "staged")).toMatchObject({
    state: "patch",
    patch: expect.stringContaining("-former file line"),
  });
  expect(await diff("former-dir", "staged")).toMatchObject({
    state: "patch",
    patch: expect.stringContaining("+replacement file line"),
  });
});

it("keeps the empty-base comparison when an unborn index blob is unavailable", async () => {
  git(
    "update-index",
    "--add",
    "--cacheinfo",
    "100644,1111111111111111111111111111111111111111,bench/missing",
  );
  expect(await diff("missing", "staged")).toEqual({ state: "unavailable", base: "empty-tree" });
});

it("keeps a deletion admitted before another old file is paired with its replacement child", async () => {
  const common = Array.from({ length: 16 }, () => "shared line").join("\n");
  const removed = `${common}\nformer description\n`;
  const source = `${common}\nmatching source\n`;
  await file("bench/retired", removed);
  await file("bench/rename-source", source);
  git("add", ".");
  git("commit", "-m", "Fixture");
  await rm(join(root, "bench", "retired"));
  await mkdir(join(root, "bench", "retired"));
  await file("bench/retired/child", source);
  await rm(join(root, "bench", "rename-source"));
  git("add", "-A");
  const result = await diff("retired", "staged");
  expect(result).toMatchObject({ state: "patch", patch: expect.stringContaining("-former description") });
  expect(JSON.stringify(result)).not.toContain("matching source");
});

it("shows each confined rename when the two selected paths also contain another rename", async () => {
  await file("bench/[left]", "left one\nleft two\nleft three\nleft four\n");
  await mkdir(join(root, "bench", "right"));
  await file("bench/right/child", "right one\nright two\nright three\n");
  git("add", ".");
  git("commit", "-m", "Fixture");
  await rm(join(root, "bench", "[left]"));
  await rm(join(root, "bench", "right"), { recursive: true });
  await mkdir(join(root, "bench", "[left]"));
  await file("bench/right", "left one\nleft two\nleft three\nleft five\n");
  await file("bench/[left]/child", "right one\nright two\nright three\n");
  git("add", "-A");
  for (const endpoint of ["[left]", "right"]) {
    const result = await diff(endpoint, "staged");
    expect(result).toMatchObject({
      state: "patch",
      rename: { from: "[left]", to: "right" },
      patch: expect.stringContaining("-left four\n+left five"),
    });
    expect(JSON.stringify(result)).not.toContain("right three");
  }
});
