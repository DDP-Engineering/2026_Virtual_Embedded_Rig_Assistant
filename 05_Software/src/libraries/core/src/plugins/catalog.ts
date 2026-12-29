import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CATALOG_LIMITS,
  type CatalogChannel,
  type CatalogEntry,
  type CatalogIndex,
  catalogChannelIndex,
  catalogIndexSchema,
  catalogUrl,
  compareVersions,
  type PluginCatalogReview,
  type PluginCatalogView,
  type PluginInstalled,
  type PluginManifest,
  type PluginReview,
  pluginPlatform,
  type VeraError,
  veraError,
  veraErrorSchema,
} from "@vera/shared";
import { diffArrays } from "diff";
import { type PluginStore, previewPluginZip } from "./store.js";
import { type SignedCatalogProof, verifyCatalogSignature, writeCatalogProof } from "./tool-module-trust.js";

export interface PluginCatalogOptions {
  store: PluginStore;
  root: string;
  location(): string | undefined;
  channel?(): CatalogChannel | undefined;
  publicKey?: string;
  bundled?: string;
  fetch(url: string, init: { signal?: AbortSignal | undefined }): Promise<Response>;
  now?: () => Date;
  uuid?: () => string;
}
type Origin = { kind: "remote"; url: string; channel: CatalogChannel } | { kind: "bundled"; folder: string };
type Problem = NonNullable<PluginCatalogView["problem"]>;
interface Snapshot {
  location: string | undefined;
  origin?: Origin;
  index?: CatalogIndex;
  proof?: SignedCatalogProof;
  problem?: Problem;
  checkedAt: string;
}
const SIGNATURE_BYTES = 1024;
const INDEX_TIMEOUT_MS = 30_000;
const ZIP_TIMEOUT_MS = 15 * 60_000;
class Unreachable extends Error {
  constructor(readonly missing = false) {
    super();
  }
}

const failure = (code: VeraError["code"], key: string, params?: VeraError["params"]): VeraError => ({
  ...veraError(code),
  messageKey: `plugins.catalogError.${key}`,
  ...(params ? { params } : {}),
});
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );
}

function packageSource(origin: Origin, entry: CatalogEntry): string {
  return origin.kind === "remote" ? `${origin.url}${entry.url}` : join(origin.folder, entry.url);
}

function ruleChanges(before: PluginManifest["rules"], after: PluginManifest["rules"]) {
  const positioned = (rules: PluginManifest["rules"]) =>
    rules.map((rule, index) => ({ value: { position: index + 1, rule }, key: canonical(rule) }));
  const diff = diffArrays(positioned(before), positioned(after), { comparator: (a, b) => a.key === b.key });
  const removed = diff.filter((hunk) => hunk.removed).flatMap((hunk) => hunk.value);
  const added = diff.filter((hunk) => hunk.added).flatMap((hunk) => hunk.value);
  const pairs = new Map<number, (typeof added)[number]["value"]>();
  for (const keyOf of [
    (entry: (typeof added)[number]) => entry.key,
    (entry: (typeof added)[number]) => entry.value.rule.match,
  ]) {
    for (const entry of removed) {
      if (pairs.has(entry.value.position)) continue;
      const index = added.findIndex((candidate) => keyOf(candidate) === keyOf(entry));
      if (index < 0) continue;
      const [matched] = added.splice(index, 1);
      if (matched) pairs.set(entry.value.position, matched.value);
    }
  }
  return [
    ...removed.map(({ value }) => ({ before: value, after: pairs.get(value.position) })),
    ...added.map(({ value }) => ({ after: value })),
  ];
}

function securelyServed(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname))
    );
  } catch {
    return false;
  }
}

export class PluginCatalog {
  private current: Snapshot | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly options: PluginCatalogOptions) {}
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  private async read(
    origin: Origin,
    name: string,
    limit: number,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<{ bytes: Uint8Array; over: boolean }> {
    if (origin.kind === "bundled") {
      const path = join(origin.folder, name);
      try {
        const info = await lstat(path);
        if (!info.isFile()) throw new Unreachable();
        if (info.size > limit) return { bytes: new Uint8Array(), over: true };
        return { bytes: await readFile(path), over: false };
      } catch (error) {
        if (error instanceof Unreachable) throw error;
        throw new Unreachable();
      }
    }
    let response: Response;
    const bounded = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(timeoutMs)]);
    try {
      response = await this.options.fetch(`${origin.url}${name}`, { signal: bounded });
    } catch {
      signal?.throwIfAborted();
      throw new Unreachable();
    }
    const body = response.body;
    if (!response.ok || !body || (response.url && !securelyServed(response.url))) {
      await body?.cancel().catch(() => {});
      throw new Unreachable(response.status === 404);
    }
    if (Number(response.headers.get("content-length") ?? 0) > limit) {
      await body.cancel().catch(() => {});
      return { bytes: new Uint8Array(), over: true };
    }
    const parts: Uint8Array[] = [];
    let total = 0;
    const reader = body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) {
          await reader.cancel().catch(() => {});
          return { bytes: new Uint8Array(), over: true };
        }
        parts.push(value);
      }
    } catch {
      signal?.throwIfAborted();
      throw new Unreachable();
    }
    return { bytes: Buffer.concat(parts), over: false };
  }

  private async readIndex(
    origin: Origin,
    signal?: AbortSignal,
    channel = origin.kind === "remote" ? origin.channel : undefined,
  ): Promise<{ index: CatalogIndex; proof?: SignedCatalogProof } | Problem> {
    const name = channel ? catalogChannelIndex(channel) : "index.json";
    let read: { bytes: Uint8Array; over: boolean };
    try {
      read = await this.read(origin, name, CATALOG_LIMITS.indexBytes, INDEX_TIMEOUT_MS, signal);
    } catch (error) {
      if (error instanceof Unreachable) return "unreachable";
      throw error;
    }
    if (read.over) return "invalid";
    let proof: SignedCatalogProof | undefined;
    if (channel) {
      let signature: { bytes: Uint8Array; over: boolean };
      try {
        signature = await this.read(origin, `${name}.sig`, SIGNATURE_BYTES, INDEX_TIMEOUT_MS, signal);
      } catch (error) {
        if (error instanceof Unreachable) return error.missing ? "unsigned" : "unreachable";
        throw error;
      }
      if (signature.over || !verifyCatalogSignature(this.options.publicKey, read.bytes, signature.bytes))
        return "untrusted";
      proof = { bytes: read.bytes, signature: signature.bytes };
    }
    try {
      const parsed = catalogIndexSchema.safeParse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read.bytes)),
      );
      if (!parsed.success) return "invalid";
      if (channel && parsed.data.channel !== channel) return "untrusted";
      return { index: parsed.data, ...(proof && { proof }) };
    } catch {
      return "invalid";
    }
  }

  /** Keeps a bundled plugin's tools trusted after an app update, whose index.json lists newer packages. */
  private async bundledProof(origin: Origin): Promise<SignedCatalogProof | undefined> {
    const signed = await this.readIndex(origin, undefined, "pre-release");
    return typeof signed === "string" ? undefined : signed.proof;
  }

  private async snapshot(refresh: boolean, signal?: AbortSignal): Promise<Snapshot> {
    const url = catalogUrl(this.options.location() ?? "");
    const channel = this.options.channel?.() ?? "stable";
    const location = url && `${url} ${channel}`;
    if (refresh || this.current?.location !== location || !this.current)
      this.current = await this.readSnapshot(url, channel, signal);
    return this.current;
  }
  private async readSnapshot(
    url: string | undefined,
    channel: CatalogChannel,
    signal?: AbortSignal,
  ): Promise<Snapshot> {
    const checkedAt = (this.options.now?.() ?? new Date()).toISOString();
    const location = url && `${url} ${channel}`;
    let problem: Snapshot["problem"];
    if (url) {
      const origin: Origin = { kind: "remote", url, channel };
      const index = await this.readIndex(origin, signal);
      if (typeof index !== "string") return { location, origin, ...index, checkedAt };
      problem = index;
    }
    if (this.options.bundled) {
      const origin: Origin = { kind: "bundled", folder: this.options.bundled };
      const index = await this.readIndex(origin, signal);
      if (typeof index !== "string")
        return { location, origin, ...index, checkedAt, ...(problem ? { problem } : {}) };
    }
    return { location, checkedAt, ...(problem ? { problem } : {}) };
  }

  async view(options: { refresh?: boolean; signal?: AbortSignal } = {}): Promise<PluginCatalogView> {
    const snapshot = await this.snapshot(options.refresh ?? false, options.signal);
    const installed = new Map((await this.options.store.list()).map((plugin) => [plugin.id, plugin]));
    return {
      source: snapshot.origin?.kind ?? "none",
      ...(snapshot.origin?.kind === "remote" ? { url: snapshot.origin.url } : {}),
      ...(snapshot.problem ? { problem: snapshot.problem } : {}),
      checkedAt: snapshot.checkedAt,
      plugins: (snapshot.index?.plugins ?? []).map((entry) => {
        const local = installed.get(entry.id);
        return {
          ...entry,
          ...(local
            ? {
                installed: {
                  ...(local.version !== undefined ? { version: local.version } : {}),
                  ...(local.tier !== undefined ? { tier: local.tier } : {}),
                },
              }
            : {}),
          update: local?.version !== undefined && compareVersions(entry.version, local.version) > 0,
        };
      }),
      packs: snapshot.index?.packs ?? [],
    };
  }

  private entry(snapshot: Snapshot, id: string): { entry: CatalogEntry; origin: Origin } {
    const entry = snapshot.index?.plugins.find((plugin) => plugin.id === id);
    if (!entry || !snapshot.origin) throw veraError("NOT_FOUND");
    return { entry, origin: snapshot.origin };
  }
  private async refuseDowngrade(entry: CatalogEntry): Promise<void> {
    const installed = await this.options.store.installedSummary(entry.id);
    if (installed?.version !== undefined && compareVersions(entry.version, installed.version) < 0)
      throw failure("CONFLICT", "downgrade");
  }
  private kept(entry: CatalogEntry): string {
    return join(this.options.root, `${entry.sha256}.zip`);
  }
  private async reviewPolicy(
    entry: CatalogEntry,
    review: PluginReview,
    manifest: PluginManifest,
  ): Promise<Pick<PluginCatalogReview, "required" | "changes">> {
    let previous: PluginManifest;
    try {
      previous = (await this.options.store.load(entry.id)).manifest;
    } catch (error) {
      const platform = pluginPlatform(process.platform, process.arch);
      const direct =
        veraErrorSchema.safeParse(error).data?.code === "NOT_FOUND" &&
        !review.installed &&
        entry.tier === "official" &&
        review.skillsAndDocumentationOnly === true &&
        platform !== undefined &&
        entry.platforms.includes(platform) &&
        manifest.platforms.includes(platform);
      return { required: !direct };
    }
    const names = new Set([...Object.keys(previous.programs), ...Object.keys(manifest.programs)]);
    const programs = [...names].flatMap((name) => {
      const before = Object.hasOwn(previous.programs, name) ? previous.programs[name] : undefined;
      const after = Object.hasOwn(manifest.programs, name) ? manifest.programs[name] : undefined;
      return canonical(before) === canonical(after) ? [] : [{ name, before, after }];
    });
    const rules = ruleChanges(previous.rules, manifest.rules);
    if (programs.length || rules.length) return { required: true, changes: { programs, rules } };
    return { required: manifest.tools !== undefined || previous.tools !== undefined };
  }

  review(id: string, signal?: AbortSignal): Promise<PluginCatalogReview> {
    return this.serial(() => this.download(id, signal));
  }

  async preview(id: string, signal?: AbortSignal): Promise<PluginReview> {
    const { entry, origin } = this.entry(await this.snapshot(false, signal), id);
    let read: { bytes: Uint8Array; over: boolean };
    try {
      read = await this.read(origin, entry.url, entry.bytes, ZIP_TIMEOUT_MS, signal);
    } catch (error) {
      if (error instanceof Unreachable) throw failure("OFFLINE", "download");
      throw error;
    }
    if (read.over || read.bytes.length !== entry.bytes || sha256(read.bytes) !== entry.sha256)
      throw failure("INVALID", "sha256");
    return previewPluginZip(read.bytes, entry.url);
  }
  private async download(id: string, signal?: AbortSignal): Promise<PluginCatalogReview> {
    const { entry, origin } = this.entry(await this.snapshot(false, signal), id);
    await this.refuseDowngrade(entry);
    await rm(this.options.root, { recursive: true, force: true });
    let read: { bytes: Uint8Array; over: boolean };
    try {
      read = await this.read(origin, entry.url, entry.bytes, ZIP_TIMEOUT_MS, signal);
    } catch (error) {
      if (error instanceof Unreachable) throw failure("OFFLINE", "download");
      throw error;
    }
    if (read.over || read.bytes.length !== entry.bytes || sha256(read.bytes) !== entry.sha256)
      throw failure("INVALID", "sha256");
    await mkdir(this.options.root, { recursive: true });
    const zip = this.kept(entry);
    const part = join(this.options.root, `${(this.options.uuid ?? randomUUID)()}.part`);
    try {
      await writeFile(part, read.bytes, { flag: "wx" });
      await rename(part, zip);
    } finally {
      await rm(part, { force: true });
    }
    let review: PluginReview;
    try {
      review = await this.options.store.review(zip);
      const manifest = review.manifest;
      if (review.issues.length || manifest?.id !== entry.id || manifest.version !== entry.version)
        throw failure("INVALID", "mismatch", review.issues[0] ? { issue: review.issues[0].code } : undefined);
      return {
        review,
        id: entry.id,
        version: entry.version,
        tier: entry.tier,
        source: packageSource(origin, entry),
        ...(await this.reviewPolicy(entry, review, manifest)),
      };
    } catch (error) {
      await rm(zip, { force: true });
      throw error;
    }
  }

  install(id: string, sha: string): Promise<PluginInstalled> {
    return this.serial(() => this.installKept(id, sha));
  }
  private async installKept(id: string, sha: string): Promise<PluginInstalled> {
    const snapshot = await this.snapshot(false);
    const { entry, origin } = this.entry(snapshot, id);
    await this.refuseDowngrade(entry);
    const zip = this.kept(entry);
    let keep = false;
    try {
      let bytes: Uint8Array;
      try {
        bytes = await readFile(zip);
      } catch {
        throw veraError("CONFLICT");
      }
      if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) throw veraError("CONFLICT");
      if (entry.packageSha256) {
        if (entry.tier !== "official" || entry.packageSha256 !== sha) throw veraError("CONFLICT");
        const proof = snapshot.proof ?? (await this.bundledProof(origin));
        if (proof) await writeCatalogProof(this.options.store.root, sha, proof);
      }
      return await this.options.store.install(zip, sha, {
        tier: entry.tier,
        url: packageSource(origin, entry),
      });
    } catch (error) {
      keep = (error as { code?: unknown } | null)?.code === "BUSY";
      throw error;
    } finally {
      if (!keep) await rm(zip, { force: true });
    }
  }
}
