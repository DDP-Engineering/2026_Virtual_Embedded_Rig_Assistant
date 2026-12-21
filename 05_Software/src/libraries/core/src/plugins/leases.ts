import { createHash, randomUUID } from "node:crypto";
import { chmod, link, lstat, mkdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { uptime } from "node:os";
import { join, posix, win32 } from "node:path";
import { veraError } from "@vera/shared";

export interface LeaseClaim {
  readonly kind: string;
  readonly alias: string;
  readonly resource: string;
  readonly keys: readonly string[];
  readonly actuates: boolean;
}
export interface LeaseOwner {
  readonly sessionId: string;
  readonly runId: string;
  readonly parent?: string | undefined;
}
export interface ResourceState {
  readonly key: string;
  readonly state: "unknown";
  readonly since: string;
  readonly runId: string;
  readonly reason: string;
}
export interface HeldLeases {
  readonly states: Readonly<Record<string, ResourceState>>;
  markUnknown(reason: string): Promise<void>;
  clear(): Promise<void>;
  release(): Promise<void>;
}
export interface ResourceLeasesOptions {
  root: string;
  app: string;
  pid?: number;
  alive?: (pid: number) => boolean;
  processStarted?: (pid: number) => Promise<number | undefined>;
  started?: number;
  now?: () => Date;
  uptime?: () => number;
  platform?: NodeJS.Platform;
}
interface LeaseFile {
  format: 1;
  key: string;
  kind: string;
  alias: string;
  pid: number;
  app: string;
  sessionId: string;
  runId: string;
  actuates: boolean;
  acquiredAt: string;
  startedAt?: string;
}

export function leaseRoot(input: {
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  tmpdir: string;
  uid?: number | undefined;
}): string {
  if (input.platform === "win32") {
    const local = input.env.LOCALAPPDATA;
    return local && win32.isAbsolute(local)
      ? win32.join(local, "VERA", "leases")
      : win32.join(input.tmpdir, "vera-leases");
  }
  const runtime = input.env.XDG_RUNTIME_DIR;
  if (runtime?.startsWith("/")) return posix.join(runtime, "vera-leases");
  return posix.join(input.tmpdir, `vera-leases-${input.uid ?? "user"}`);
}

export function leaseFileName(key: string): string {
  return `${createHash("sha256").update(key).digest("hex").slice(0, 32)}.lease`;
}
const stateFileName = (key: string) => leaseFileName(key).replace(/\.lease$/, ".state");
const RUN_ID = /^[0-9A-Za-z_-]{1,64}$/;
const BOOT_MARGIN_MS = 60_000;
const PID_REUSE_MARGIN_MS = 10_000;

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
const busy = (resource: string, holder: string) => ({ ...veraError("BUSY"), params: { resource, holder } });
const denied = () => ({ ...veraError("DENIED"), params: { reason: "leases" } });

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}
function validLease(value: unknown, key: string): value is LeaseFile {
  const lease = value as Partial<LeaseFile> | null;
  return (
    !!lease &&
    lease.format === 1 &&
    lease.key === key &&
    Number.isInteger(lease.pid) &&
    typeof lease.runId === "string" &&
    typeof lease.actuates === "boolean"
  );
}

export class ResourceLeases {
  private readonly pid: number;
  private readonly alive: (pid: number) => boolean;
  private readonly now: () => Date;
  private readonly uptime: () => number;
  private readonly platform: NodeJS.Platform;
  private readonly started: number;
  private ready: Promise<void> | undefined;

  constructor(private readonly options: ResourceLeasesOptions) {
    this.pid = options.pid ?? process.pid;
    this.alive = options.alive ?? processAlive;
    this.now = options.now ?? (() => new Date());
    this.uptime = options.uptime ?? uptime;
    this.platform = options.platform ?? process.platform;
    this.started = options.started ?? Date.now() - process.uptime() * 1000;
  }

  get root(): string {
    return this.options.root;
  }

  private folder(): Promise<void> {
    this.ready ??= (async () => {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      const info = await lstat(this.root);
      if (!info.isDirectory() || info.isSymbolicLink()) throw denied();
      if (this.platform !== "win32") {
        const uid = process.getuid?.();
        if ((uid !== undefined && info.uid !== uid) || (info.mode & 0o077) !== 0) throw denied();
      }
    })().catch((error) => {
      this.ready = undefined;
      throw error?.code === "DENIED" ? error : denied();
    });
    return this.ready;
  }

  async acquire(claims: readonly LeaseClaim[], owner: LeaseOwner): Promise<HeldLeases> {
    await this.folder();
    const byKey = new Map<string, LeaseClaim>();
    for (const claim of claims) for (const key of claim.keys) if (!byKey.has(key)) byKey.set(key, claim);
    const keys = [...byKey.keys()].sort();
    const taken: string[] = [];
    try {
      for (const key of keys) {
        await this.take(key, byKey.get(key) as LeaseClaim, owner);
        taken.push(key);
      }
    } catch (error) {
      await Promise.all(taken.map((key) => this.drop(key, owner.runId)));
      throw error;
    }
    const states: Record<string, ResourceState> = {};
    for (const key of keys) {
      const state = await this.state(key);
      const alias = (byKey.get(key) as LeaseClaim).alias;
      if (state && !states[alias]) states[alias] = state;
    }
    const write = async (key: string, reason: string) => {
      const marker: ResourceState & { format: 1 } = {
        format: 1,
        key,
        state: "unknown",
        since: this.now().toISOString(),
        runId: owner.runId,
        reason,
      };
      await this.writeAtomic(join(this.root, stateFileName(key)), JSON.stringify(marker));
    };
    return {
      states,
      markUnknown: async (reason) => {
        for (const key of keys) await write(key, reason);
      },
      clear: async () => {
        for (const key of keys) await rm(join(this.root, stateFileName(key)), { force: true });
      },
      release: async () => {
        await Promise.all(keys.map((key) => this.drop(key, owner.runId)));
      },
    };
  }

  async controlFolder(runId: string): Promise<string> {
    if (!RUN_ID.test(runId)) throw denied();
    await this.folder();
    const folder = join(this.root, "runs", runId);
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true, mode: 0o700 });
    return folder;
  }

  async removeControl(runId: string): Promise<void> {
    if (!RUN_ID.test(runId)) return;
    await rm(join(this.root, "runs", runId), { recursive: true, force: true }).catch(() => {});
  }

  private async take(key: string, claim: LeaseClaim, owner: LeaseOwner): Promise<void> {
    const path = join(this.root, leaseFileName(key));
    const lease: LeaseFile = {
      format: 1,
      key,
      kind: claim.kind,
      alias: claim.alias,
      pid: this.pid,
      app: this.options.app,
      sessionId: owner.sessionId,
      runId: owner.runId,
      actuates: claim.actuates,
      acquiredAt: this.now().toISOString(),
      startedAt: new Date(this.started).toISOString(),
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      const temporary = `${path}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(lease), { mode: 0o600 });
      try {
        await link(temporary, path);
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      } finally {
        await unlink(temporary).catch(() => {});
      }
      let existing: unknown;
      let text = "";
      try {
        text = await readFile(path, "utf8");
        existing = JSON.parse(text);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw busy(claim.alias, "an unreadable lease");
      }
      if (!validLease(existing, key)) throw busy(claim.alias, "an unreadable lease");
      if (owner.parent !== undefined && existing.runId === owner.parent && existing.pid === this.pid) return;
      const started = this.now().getTime() - this.uptime() * 1000;
      const beforeStart = Date.parse(String(existing.acquiredAt)) < started - BOOT_MARGIN_MS;
      if (!beforeStart && this.alive(existing.pid) && !(await this.reused(existing)))
        throw busy(claim.alias, `process ${existing.pid}`);
      const tomb = `${path}.${randomUUID()}.stale`;
      try {
        await rename(path, tomb);
      } catch {
        continue;
      }
      const moved = await readFile(tomb, "utf8").catch(() => "");
      if (moved !== text) {
        await link(tomb, path).catch(() => {});
        await unlink(tomb).catch(() => {});
        throw busy(claim.alias, "another VERA process");
      }
      await unlink(tomb).catch(() => {});
      if (existing.actuates) {
        const marker = {
          format: 1,
          key,
          state: "unknown",
          since: this.now().toISOString(),
          runId: existing.runId,
          reason: "holder-lost",
        };
        await this.writeAtomic(join(this.root, stateFileName(key)), JSON.stringify(marker));
      }
    }
    throw busy(claim.alias, "another VERA process");
  }

  private async reused(lease: LeaseFile): Promise<boolean> {
    const recorded = lease.startedAt === undefined ? Number.NaN : Date.parse(lease.startedAt);
    if (!Number.isFinite(recorded) || !this.options.processStarted) return false;
    const actual = await this.options.processStarted(lease.pid).catch(() => undefined);
    return actual !== undefined && Math.abs(actual - recorded) > PID_REUSE_MARGIN_MS;
  }

  private async drop(key: string, runId: string): Promise<void> {
    const path = join(this.root, leaseFileName(key));
    try {
      const lease = await readJson(path);
      if (validLease(lease, key) && lease.runId === runId && lease.pid === this.pid) await unlink(path);
    } catch {}
  }

  private async state(key: string): Promise<ResourceState | undefined> {
    try {
      const value = (await readJson(join(this.root, stateFileName(key)))) as Partial<ResourceState> & {
        format?: number;
      };
      if (value.format !== 1 || value.key !== key || value.state !== "unknown") return undefined;
      return {
        key,
        state: "unknown",
        since: String(value.since ?? ""),
        runId: String(value.runId ?? ""),
        reason: String(value.reason ?? ""),
      };
    } catch {
      return undefined;
    }
  }

  private async writeAtomic(path: string, text: string): Promise<void> {
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, text, { mode: 0o600 });
    try {
      await rename(temporary, path);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    if (this.platform !== "win32") await chmod(path, 0o600).catch(() => {});
  }
}
