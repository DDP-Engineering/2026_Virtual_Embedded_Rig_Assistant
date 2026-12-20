import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { channels, GIT_REVIEW_LIMIT } from "@vera/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readBranchChanges } from "./branch-review.js";
import { BranchReviewService } from "./branch-review-service.js";
import { GitReadError } from "./repository.js";

const workbenchId = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
const forged = "00000000-0000-4000-8000-000000000001";
const base = "a".repeat(40);
const head = "b".repeat(40);
let folder: string;

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), "vera-branch-review-")));
  await mkdir(join(folder, ".git"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function setup() {
  const scope = { folder, workbenchId, indexLease: 1, enabled: true };
  const request = { workbenchId, indexLease: 1 };
  const file = {
    path: "confidential.txt",
    record: {
      raw: "",
      oldMode: "100644",
      newMode: "100644",
      oldOid: base,
      newOid: head,
      from: "confidential.txt",
      to: "confidential.txt",
    },
  };
  const reader = {
    commitTips: vi.fn<import("./read.js").GitReader["commitTips"]>(async () =>
      [head, base].map((oid) => ({
        oid,
        subject: "confidential subject",
        date: "2026-12-17T10:00:00.000Z",
      })),
    ),
    branchTips: vi.fn(async () => ({
      head: { label: "refs/heads/main", oid: head },
      branches: [{ label: "refs/remotes/origin/confidential", oid: base }],
    })),
    branchChanges: vi.fn<import("./read.js").GitReader["branchChanges"]>(async () => [file]),
    branchPatch: vi.fn<import("./read.js").GitReader["branchPatch"]>(async () => ({
      base: "branch",
      state: "patch",
      patch: "+fixture",
    })),
  };
  let labelled = true;
  const label = (_id: string, value: string) =>
    labelled ? value.replaceAll("confidential", "[REDACTED]").replaceAll(base, "[REDACTED]") : value;
  const service = new BranchReviewService({
    scope: () => ({ ...scope }),
    reader,
    label,
    patch: (id, path, result) => ({
      displayPath: label(id, path),
      result: result.state === "patch" ? { ...result, patch: label(id, result.patch) } : result,
    }),
  });
  return {
    scope,
    request,
    reader,
    file,
    service,
    setLabelled: (value: boolean) => {
      labelled = value;
    },
  };
}

it("validates typed requests and never issues raw refs, revisions or paths as authority", async () => {
  const { request, scope, reader, file, service } = setup();
  const { branchChanges, branchPatch } = {
    branchChanges: channels["git.branchChanges"],
    branchPatch: channels["git.branchPatch"],
  };
  expect(branchChanges.request.safeParse({ ...request, branchId: "refs/heads/main" }).success).toBe(false);
  expect(
    branchPatch.request.safeParse({ ...request, reviewId: forged, row: 0, path: file.path }).success,
  ).toBe(false);
  const tips = channels["git.branchTips"].response.parse(await service.tips(request));
  if (tips.state !== "ready" || !tips.branches[0]) throw Error("Missing fixture branch");
  const branch = tips.branches[0];
  expect(branch).toMatchObject({ label: "refs/remotes/origin/[REDACTED]", remote: true, oid: "[REDACTED]" });
  await expect(service.changes({ ...request, branchId: forged })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  const review = branchChanges.response.parse(
    await service.changes({ ...request, branchId: branch.branchId }),
  );
  if (review.state !== "ready") throw Error("Missing fixture comparison");
  expect(review.files).toEqual([
    { row: 0, label: "[REDACTED].txt", fileId: expect.stringMatching(/^[a-f0-9]{64}$/) },
  ]);
  const select = { ...request, reviewId: review.reviewId, row: 0 };
  expect(branchPatch.response.parse(await service.patch(select))).toMatchObject({
    displayPath: "[REDACTED].txt",
    result: { patch: "+fixture" },
  });
  expect(reader.branchPatch).toHaveBeenCalledWith(
    expect.objectContaining({ scope: folder }),
    base,
    head,
    file,
    expect.any(AbortSignal),
  );
  scope.indexLease++;
  service.reconcile();
  await expect(service.patch(select)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(service.patch({ ...select, indexLease: 2 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(reader.branchPatch).toHaveBeenCalledTimes(1);
});

it("distinguishes empty, unavailable and truncated catalogue and comparison results", async () => {
  const { request, reader, service } = setup();
  reader.branchTips.mockRejectedValueOnce(new GitReadError("output-limit"));
  expect(await service.tips(request)).toEqual({ state: "truncated" });
  reader.branchTips.mockRejectedValueOnce(new Error("private diagnostics"));
  expect(await service.tips(request)).toEqual({ state: "unavailable" });
  reader.branchTips.mockResolvedValueOnce({ head: { label: "HEAD", oid: head }, branches: [] });
  expect(await service.tips(request)).toMatchObject({ state: "empty" });
  const tips = await service.tips(request);
  if (tips.state !== "ready" || !tips.branches[0]) throw Error("Missing fixture branch");
  const select = { ...request, branchId: tips.branches[0].branchId };
  reader.branchChanges.mockResolvedValueOnce([]);
  expect(await service.changes(select)).toMatchObject({ state: "empty" });
  reader.branchChanges.mockRejectedValueOnce(new GitReadError("output-limit"));
  expect(await service.changes(select)).toEqual({ state: "truncated" });
});

it("projects commit review labels while rejecting arbitrary, forged and stale selections", async () => {
  const { request, scope, reader, service, file } = setup();
  const schema = channels["git.commitChanges"].request;
  expect(schema.safeParse({ ...request, baseId: head, targetId: forged }).success).toBe(false);
  expect(schema.safeParse({ ...request, baseId: forged, targetId: forged, path: file.path }).success).toBe(
    false,
  );
  const catalogue = channels["git.commitTips"].response.parse(await service.commitTips(request));
  if (catalogue.state !== "ready" || !catalogue.commits[0] || !catalogue.commits[1])
    throw Error("Missing fixture commits");
  const [target, start] = catalogue.commits;
  expect(target.oid).toBe(head);
  expect(start.oid).toBe("[REDACTED]");
  expect(start.subject).toBe("[REDACTED] subject");
  const selection = { ...request, baseId: start.commitId, targetId: target.commitId };
  await expect(service.commitChanges({ ...selection, targetId: forged })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  expect(reader.branchChanges).not.toHaveBeenCalled();
  const review = channels["git.commitChanges"].response.parse(await service.commitChanges(selection));
  if (review.state !== "ready") throw Error("Missing fixture comparison");
  expect(review.files).toEqual([
    { row: 0, label: "[REDACTED].txt", fileId: expect.stringMatching(/^[a-f0-9]{64}$/) },
  ]);
  expect(reader.branchChanges).toHaveBeenCalledWith(
    expect.objectContaining({ scope: folder }),
    base,
    head,
    expect.any(AbortSignal),
  );
  const patch = { ...request, reviewId: review.reviewId, row: 0 };
  reader.branchPatch.mockResolvedValueOnce({ base: "branch", state: "patch", patch: "+confidential" });
  expect(channels["git.branchPatch"].response.parse(await service.patch(patch))).toMatchObject({
    comparison: "commits",
    result: { patch: "+[REDACTED]" },
  });
  reader.branchChanges.mockRejectedValueOnce(new Error("private diagnostics"));
  expect(await service.commitChanges(selection)).toEqual({ state: "unavailable" });
  reader.branchChanges.mockRejectedValueOnce(new GitReadError("output-limit"));
  expect(await service.commitChanges(selection)).toEqual({ state: "truncated" });
  reader.commitTips.mockRejectedValueOnce(new Error("private diagnostics"));
  expect(await service.commitTips(request)).toEqual({ state: "unavailable" });
  reader.commitTips.mockRejectedValueOnce(new GitReadError("output-limit"));
  expect(await service.commitTips(request)).toEqual({ state: "truncated" });
  await expect(service.commitChanges(selection)).rejects.toMatchObject({ code: "NOT_FOUND" });
  scope.indexLease++;
  await expect(service.patch(patch)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(service.patch({ ...patch, indexLease: 2 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(service.commitChanges({ ...selection, indexLease: 2 })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  scope.enabled = false;
  await expect(service.commitTips({ ...request, indexLease: 2 })).rejects.toMatchObject({ code: "DENIED" });
  expect(reader.branchChanges).toHaveBeenCalledTimes(3);
});

it("rejects mode and zero-object mismatches before issuing file rows", async () => {
  const { request, reader, service } = setup();
  reader.branchChanges.mockImplementation((repo, left, right) =>
    readBranchChanges(repo, left, right, async () => {
      const zero = "0".repeat(40);
      return Buffer.from(
        `:000000 100644 ${left} ${right} A\0not-absent\0` +
          `:100644 100755 ${zero} ${right} M\0not-a-blob\0` +
          `:000000 100644 ${zero} ${right} A\0present\0`,
      );
    }),
  );
  const tips = await service.tips(request);
  if (tips.state !== "ready" || !tips.branches[0]) throw Error("Missing fixture branch");
  expect(await service.changes({ ...request, branchId: tips.branches[0].branchId })).toMatchObject({
    state: "ready",
    files: [{ row: 0, label: "present" }],
  });
});

it.each([GIT_REVIEW_LIMIT + 1, 20_001])("reports %i raw records as truncated", async (count) => {
  const { request, reader, service } = setup();
  reader.branchChanges.mockImplementation((repo, left, right) =>
    readBranchChanges(repo, left, right, async () =>
      Buffer.from(
        Array.from({ length: count }, (_, i) => `:100644 100644 ${left} ${right} M\0f${i}\0`).join(""),
      ),
    ),
  );
  const tips = await service.tips(request);
  if (tips.state !== "ready" || !tips.branches[0]) throw Error("Missing fixture branch");
  expect(await service.changes({ ...request, branchId: tips.branches[0].branchId })).toEqual({
    state: "truncated",
  });
});

it("runs a patch during catalogue refresh, projects current labels, and suppresses superseded handles", async () => {
  const { request, reader, service, setLabelled } = setup();
  const tips = await service.tips(request);
  if (tips.state !== "ready" || !tips.branches[0]) throw Error("Missing fixture branch");
  const review = await service.changes({ ...request, branchId: tips.branches[0].branchId });
  if (review.state !== "ready") throw Error("Missing fixture comparison");
  const slow = deferred<Awaited<ReturnType<typeof reader.branchTips>>>();
  const started = deferred<void>();
  reader.branchTips.mockImplementationOnce(() => {
    started.resolve();
    return slow.promise;
  });
  const stale = service.tips(request);
  const rejected = expect(stale).rejects.toMatchObject({ code: "CONFLICT" });
  await started.promise;
  setLabelled(false);
  expect(await service.patch({ ...request, reviewId: review.reviewId, row: 0 })).toMatchObject({
    displayPath: "confidential.txt",
  });
  const patchRead = deferred<Awaited<ReturnType<typeof reader.branchPatch>>>();
  const patchStarted = deferred<void>();
  reader.branchPatch.mockImplementationOnce(() => {
    patchStarted.resolve();
    return patchRead.promise;
  });
  const projected = service.patch({ ...request, reviewId: review.reviewId, row: 0 });
  await patchStarted.promise;
  setLabelled(true);
  const newest = await service.tips(request);
  if (newest.state !== "ready" || !newest.branches[0]) throw Error("Missing current branch");
  expect(newest.branches[0].refId).toBe(tips.branches[0].refId);
  expect(newest.branches[0].branchId).not.toBe(tips.branches[0].branchId);
  slow.resolve({ head: { label: "HEAD", oid: head }, branches: [] });
  await rejected;
  patchRead.resolve({ base: "branch", state: "patch", patch: "+fixture" });
  expect(await projected).toMatchObject({
    displayPath: "[REDACTED].txt",
    base: { label: "refs/remotes/origin/[REDACTED]" },
  });
  expect(await service.changes({ ...request, branchId: newest.branches[0].branchId })).toMatchObject({
    state: "ready",
    files: [{ fileId: review.files[0]?.fileId }],
  });
});
