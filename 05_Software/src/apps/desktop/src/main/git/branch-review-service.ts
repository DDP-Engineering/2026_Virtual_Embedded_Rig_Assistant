// REQ-SEC-c10a8e90 REQ-SEC-8c40250d
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { type GitDiffResult, type Request, type Response, veraError } from "@vera/shared";
import type { BranchChange } from "./branch-review.js";
import type { GitReader } from "./read.js";
import { containingRepository, GitReadError, type GitRepository } from "./repository.js";

type Scope = Request<"git.branchTips"> & { folder: string; enabled: boolean };
type Tip = { label: string; oid: string };
const same = (a: Scope | undefined, b: Scope | undefined) =>
  !!a && !!b && a.workbenchId === b.workbenchId && a.indexLease === b.indexLease && a.folder === b.folder;
const limited = (error: unknown) => error instanceof GitReadError && error.reason === "output-limit";
const notice = (error: unknown) => ({ state: limited(error) ? "truncated" : "unavailable" }) as const;

/** Keeps raw refs, pinned object IDs and paths in main; IPC selects only issued handles. */
export class BranchReviewService {
  private owner: Scope | undefined;
  private readonly pending = new Set<AbortController>();
  private catalogueGeneration = 0;
  private identityKey = randomBytes(32);
  private catalogue: { repo: GitRepository; head: Tip; branches: Map<string, Tip> } | undefined;
  private commitGeneration = 0;
  private commitIds = new Map<string, string>();
  private commitCatalogue: { repo: GitRepository; commits: Map<string, string> } | undefined;
  private readonly reviews = new Map<
    string,
    { base: Tip; head: Tip; repo: GitRepository; files: BranchChange[]; comparison?: "commits" }
  >();

  constructor(
    private readonly options: {
      scope: () => Scope | undefined;
      reader: Pick<GitReader, "branchTips" | "commitTips" | "branchChanges" | "branchPatch">;
      label: (id: string, value: string) => string;
      patch: (
        id: string,
        path: string,
        result: GitDiffResult,
      ) => Pick<Response<"git.branchPatch">, "displayPath" | "result">;
    },
  ) {}

  private async run<T, R>(
    request: Request<"git.branchTips">,
    read: (scope: Scope, signal: AbortSignal) => Promise<T>,
    project: (scope: Scope, value: T) => R,
  ): Promise<R> {
    this.reconcile();
    const scope = this.options.scope();
    if (!scope || scope.workbenchId !== request.workbenchId || scope.indexLease !== request.indexLease)
      throw veraError("CONFLICT");
    if (!scope.enabled) throw veraError("DENIED");
    if (this.pending.size >= 4) throw veraError("BUSY");
    const controller = new AbortController();
    this.pending.add(controller);
    this.owner = scope;
    try {
      const value = await read(scope, AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]));
      const current = this.options.scope();
      if (controller.signal.aborted || !same(scope, current)) throw veraError("CONFLICT");
      if (!current?.enabled) throw veraError("DENIED");
      return project(scope, value);
    } finally {
      this.pending.delete(controller);
    }
  }

  private tip(id: string, value: Tip): Tip {
    return { label: this.options.label(id, value.label), oid: this.options.label(id, value.oid) };
  }

  private identity(kind: "ref" | "file", value: string) {
    return createHmac("sha256", this.identityKey).update(kind).update("\0").update(value).digest("hex");
  }

  tips(request: Request<"git.branchTips">): Promise<Response<"git.branchTips">> {
    let generation: number;
    return this.run(
      request,
      async (scope, signal) => {
        generation = ++this.catalogueGeneration;
        this.catalogue = undefined;
        try {
          const repo = await containingRepository(scope.folder, signal);
          if (repo?.scope !== scope.folder) return { state: "unavailable" } as const;
          const result = await this.options.reader.branchTips(repo, signal);
          return { state: "ready", repo, ...result } as const;
        } catch (error) {
          return notice(error);
        }
      },
      ({ workbenchId }, value) => {
        if (generation !== this.catalogueGeneration) throw veraError("CONFLICT");
        if (value.state !== "ready") return value;
        const { repo, head } = value;
        if (head.oid === null)
          return { state: "empty", head: { label: this.options.label(workbenchId, head.label), oid: null } };
        const pinnedHead = { label: head.label, oid: head.oid };
        const branches = new Map(value.branches.map((tip) => [randomUUID(), tip]));
        this.catalogue = { repo, head: pinnedHead, branches };
        return branches.size
          ? {
              state: "ready",
              head: this.tip(workbenchId, pinnedHead),
              branches: [...branches].map(([branchId, tip]) => ({
                branchId,
                refId: this.identity("ref", tip.label),
                remote: tip.label.startsWith("refs/remotes/"),
                ...this.tip(workbenchId, tip),
              })),
            }
          : { state: "empty", head: this.tip(workbenchId, pinnedHead) };
      },
    );
  }

  commitTips(request: Request<"git.commitTips">): Promise<Response<"git.commitTips">> {
    let generation: number;
    return this.run(
      request,
      async (scope, signal) => {
        generation = ++this.commitGeneration;
        this.commitCatalogue = undefined;
        try {
          const repo = await containingRepository(scope.folder, signal);
          if (repo?.scope !== scope.folder) return { state: "unavailable" } as const;
          return { state: "ready", repo, tips: await this.options.reader.commitTips(repo, signal) } as const;
        } catch (error) {
          return notice(error);
        }
      },
      ({ workbenchId }, value) => {
        if (generation !== this.commitGeneration) throw veraError("CONFLICT");
        if (value.state !== "ready") return value;
        if (!value.tips.length) return { state: "unborn" };
        const commits = value.tips.map((tip) => ({
          ...tip,
          commitId: this.commitIds.get(tip.oid) ?? randomUUID(),
        }));
        this.commitIds = new Map(commits.map(({ commitId, oid }) => [oid, commitId]));
        this.commitCatalogue = {
          repo: value.repo,
          commits: new Map(commits.map(({ commitId, oid }) => [commitId, oid])),
        };
        return {
          state: "ready",
          commits: commits.map(({ commitId, oid, subject, date }) => ({
            commitId,
            oid: this.options.label(workbenchId, oid),
            subject: this.options.label(workbenchId, subject).slice(0, 256),
            date,
          })),
        };
      },
    );
  }

  private async checkRepository(scope: Scope, repo: GitRepository, signal: AbortSignal) {
    const current = await containingRepository(scope.folder, signal);
    if (current?.scope !== repo.scope || current.metadata !== repo.metadata || current.common !== repo.common)
      throw new GitReadError("unsupported");
  }

  changes(request: Request<"git.branchChanges">): Promise<Response<"git.branchChanges">> {
    return this.compare(request, () => {
      const catalogue = this.catalogue;
      const base = catalogue?.branches.get(request.branchId);
      if (!catalogue || !base) throw veraError("NOT_FOUND");
      return { repo: catalogue.repo, base, head: catalogue.head };
    });
  }

  commitChanges(request: Request<"git.commitChanges">): Promise<Response<"git.commitChanges">> {
    return this.compare(
      request,
      () => {
        const catalogue = this.commitCatalogue;
        const base = catalogue?.commits.get(request.baseId);
        const target = catalogue?.commits.get(request.targetId);
        if (!catalogue || !base || !target) throw veraError("NOT_FOUND");
        return {
          repo: catalogue.repo,
          base: { label: base, oid: base },
          head: { label: target, oid: target },
        };
      },
      "commits",
    );
  }

  private compare(
    request: Request<"git.branchTips">,
    selection: () => { repo: GitRepository; base: Tip; head: Tip },
    comparison?: "commits",
  ): Promise<Response<"git.branchChanges">> {
    return this.run(
      request,
      async (scope, signal) => {
        const { repo, base, head } = selection();
        try {
          await this.checkRepository(scope, repo, signal);
          const files = await this.options.reader.branchChanges(repo, base.oid, head.oid, signal);
          return { state: "ready", repo, base, head, files } as const;
        } catch (error) {
          return notice(error);
        }
      },
      ({ workbenchId }, value) => {
        if (value.state !== "ready") return value;
        const { repo, base, head, files } = value;
        const labels = { base: this.tip(workbenchId, base), head: this.tip(workbenchId, head) };
        if (!files.length) return { state: "empty", ...labels };
        const id = randomUUID();
        const oldest = this.reviews.keys().next().value;
        if (this.reviews.size >= 8 && oldest !== undefined) this.reviews.delete(oldest);
        this.reviews.set(id, { repo, base, head, files, ...(comparison ? { comparison } : {}) });
        return {
          state: "ready",
          ...labels,
          reviewId: id,
          files: files.map(({ path }, row) => ({
            row,
            label: this.options.label(workbenchId, path),
            fileId: this.identity("file", path),
          })),
        };
      },
    );
  }

  patch(request: Request<"git.branchPatch">): Promise<Response<"git.branchPatch">> {
    return this.run(
      request,
      async (scope, signal) => {
        const review = this.reviews.get(request.reviewId);
        const file = review?.files[request.row];
        if (!review || !file) throw veraError("NOT_FOUND");
        let result: GitDiffResult;
        try {
          await this.checkRepository(scope, review.repo, signal);
          result = await this.options.reader.branchPatch(
            review.repo,
            review.base.oid,
            review.head.oid,
            file,
            signal,
          );
        } catch (error) {
          result = { base: "branch", state: limited(error) ? "too-large" : "unavailable" };
        }
        return { file, result, review };
      },
      ({ workbenchId }, { file, result, review }) => ({
        ...request,
        ...(review.comparison ? { comparison: review.comparison } : {}),
        base: this.tip(workbenchId, review.base),
        head: this.tip(workbenchId, review.head),
        ...this.options.patch(workbenchId, file.path, result),
      }),
    );
  }

  reconcile() {
    const active = this.options.scope();
    if (!active?.enabled || !same(active, this.owner)) this.stop();
  }

  stop() {
    for (const controller of this.pending) controller.abort();
    this.owner = undefined;
    this.catalogue = undefined;
    this.identityKey = randomBytes(32);
    this.commitCatalogue = undefined;
    this.commitIds.clear();
    this.reviews.clear();
  }
}
