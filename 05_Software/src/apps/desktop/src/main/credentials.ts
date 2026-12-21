import {
  type AuthOperationOptions,
  type Credential,
  type CredentialInfo,
  type CredentialStore,
  credentialSecretValues,
  type FileAccess,
  type Logger,
} from "@vera/core";
import { veraError } from "@vera/shared";

export interface CredentialCrypto {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  getSelectedStorageBackend(): string;
  encryptStringAsync(value: string): Promise<Buffer>;
  decryptStringAsync(value: Buffer): Promise<{ shouldReEncrypt: boolean; result: string }>;
}
const unsaved = () => ({ ...veraError("INTERNAL"), messageKey: "provider.credentialsUnsaved" });
export type CredentialStorage = "encrypted" | "unprotected" | null;
type Entry = { encoding: "safeStorage" | "unprotected"; value: string; weak: boolean };
type Document = { schemaVersion: 1; entries: Record<string, unknown> };
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function credential(value: unknown): value is Credential {
  if (!object(value)) return false;
  if (value.type === "api_key")
    return (
      (value.key === undefined || typeof value.key === "string") &&
      (value.env === undefined ||
        (object(value.env) && Object.values(value.env).every((v) => typeof v === "string")))
    );
  return (
    value.type === "oauth" &&
    typeof value.access === "string" &&
    typeof value.refresh === "string" &&
    typeof value.expires === "number" &&
    Number.isFinite(value.expires)
  );
}

export class CredentialFile implements CredentialStore {
  private document: Document = { schemaVersion: 1, entries: {} };
  private values = new Map<string, Credential>();
  private locations = new Map<string, CredentialStorage>();
  private unreadableIds = new Set<string>();
  private loading: Promise<void> | undefined;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  private encryption = false;
  constructor(
    private readonly host: {
      file: string;
      files: FileAccess;
      crypto: CredentialCrypto;
      logger: Logger;
      platform: string;
    },
  ) {}
  get secureStorage(): boolean {
    return (
      this.encryption &&
      (this.host.platform !== "linux" || this.host.crypto.getSelectedStorageBackend() !== "basic_text")
    );
  }
  storage(id: string): CredentialStorage {
    return this.locations.get(id) ?? null;
  }
  unreadable(id: string): boolean {
    return this.unreadableIds.has(id);
  }
  unreadableEntries(): readonly string[] {
    return [...this.unreadableIds];
  }
  secretValues(): string[] {
    return [...this.values.values()].flatMap(credentialSecretValues);
  }
  load(): Promise<void> {
    this.loading ??= this.initialize().catch((error: unknown) => {
      this.loading = undefined;
      throw error;
    });
    return this.loading;
  }
  private async initialize(): Promise<void> {
    this.encryption = await this.host.crypto.isAsyncEncryptionAvailable().catch(() => false);
    const raw = await this.host.files.read(this.host.file);
    if (raw === undefined) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    if (!object(parsed) || parsed.schemaVersion !== 1 || !object(parsed.entries)) {
      await this.host.files.writeAtomic(`${this.host.file}.damaged`, raw).catch(() => {});
      this.host.logger.log("warn", "credentials.file.damaged");
      return;
    }
    const entries: Record<string, unknown> = {};
    const values = new Map<string, Credential>();
    const locations = new Map<string, CredentialStorage>();
    const skipped: string[] = [];
    for (const [id, entry] of Object.entries(parsed.entries)) {
      entries[id] = entry;
      const decoded = await this.decode(id, entry);
      if (decoded === undefined) {
        skipped.push(id);
        continue;
      }
      const { value, reseal } = decoded;
      const { encoding, value: encoded, weak } = entry as Entry;
      values.set(id, value);
      locations.set(id, weak ? "unprotected" : "encrypted");
      entries[id] = { encoding, value: (reseal && (await this.seal(value))) || encoded, weak };
    }
    if (skipped.length) this.host.logger.log("warn", "credentials.entries.skipped", { ids: skipped });
    this.document = { schemaVersion: 1, entries };
    this.values = values;
    this.locations = locations;
    this.unreadableIds = new Set(skipped);
  }
  private async seal(value: Credential): Promise<string | undefined> {
    if (!this.encryption) return undefined;
    try {
      return (await this.host.crypto.encryptStringAsync(JSON.stringify(value))).toString("base64");
    } catch {
      return undefined;
    }
  }
  private async decode(
    id: string,
    entry: unknown,
  ): Promise<{ value: Credential; reseal: boolean } | undefined> {
    if (
      !id ||
      !object(entry) ||
      !["safeStorage", "unprotected"].includes(String(entry.encoding)) ||
      typeof entry.value !== "string" ||
      typeof entry.weak !== "boolean" ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(entry.value) ||
      !entry.value ||
      (entry.encoding === "unprotected" && !entry.weak)
    )
      return undefined;
    try {
      const buffer = Buffer.from(entry.value, "base64");
      const decrypted =
        entry.encoding === "safeStorage"
          ? await this.host.crypto.decryptStringAsync(buffer)
          : { shouldReEncrypt: false, result: buffer.toString("utf8") };
      const value: unknown = JSON.parse(decrypted.result);
      return credential(value) ? { value, reseal: decrypted.shouldReEncrypt } : undefined;
    } catch {
      return undefined;
    }
  }
  async read(id: string, options?: AuthOperationOptions): Promise<Credential | undefined> {
    options?.signal?.throwIfAborted();
    await this.load();
    const value = this.values.get(id);
    return value === undefined ? undefined : structuredClone(value);
  }
  async list(options?: AuthOperationOptions): Promise<readonly CredentialInfo[]> {
    options?.signal?.throwIfAborted();
    await this.load();
    return [...this.values].map(([providerId, value]) => ({ providerId, type: value.type }));
  }
  private enqueue<T>(operation: () => Promise<T>, options?: AuthOperationOptions): Promise<T> {
    if (this.closed) return Promise.reject(veraError("DENIED"));
    const run = this.queue.then(async () => {
      options?.signal?.throwIfAborted();
      await this.load();
      return operation();
    });
    this.queue = run.then(
      () => {},
      () => {},
    );
    return run;
  }
  modify(
    id: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: AuthOperationOptions,
  ): Promise<Credential | undefined> {
    return this.enqueue(async () => {
      if (!id || id === "__proto__" || id === "constructor" || id === "prototype") throw veraError("INVALID");
      const current = await this.read(id);
      let next = await fn(current);
      if (next === undefined) return this.read(id);
      if (!credential(next)) throw veraError("INVALID");
      next = structuredClone(next);
      options?.signal?.throwIfAborted();
      this.encryption = await this.host.crypto.isAsyncEncryptionAvailable().catch(() => false);
      const secure = this.secureStorage;
      const entries = { ...this.document.entries };
      try {
        const text = JSON.stringify(next);
        const available = this.encryption;
        entries[id] = {
          encoding: available ? "safeStorage" : "unprotected",
          value: (available ? await this.host.crypto.encryptStringAsync(text) : Buffer.from(text)).toString(
            "base64",
          ),
          weak: !secure,
        } satisfies Entry;
      } catch {
        throw veraError("INTERNAL");
      }
      const document = { ...this.document, entries };
      try {
        await this.host.files.writeAtomic(this.host.file, JSON.stringify(document, null, 2));
      } catch {
        throw unsaved();
      }
      this.document = document;
      this.values.set(id, next);
      this.locations.set(id, secure ? "encrypted" : "unprotected");
      this.unreadableIds.delete(id);
      return structuredClone(next);
    }, options);
  }
  delete(id: string, options?: AuthOperationOptions): Promise<void> {
    return this.enqueue(async () => {
      const entries = { ...this.document.entries };
      delete entries[id];
      const document = { ...this.document, entries };
      options?.signal?.throwIfAborted();
      if (Object.hasOwn(this.document.entries, id)) {
        try {
          await this.host.files.writeAtomic(this.host.file, JSON.stringify(document, null, 2));
        } catch {
          throw unsaved();
        }
      }
      this.document = document;
      this.values.delete(id);
      this.locations.delete(id);
      this.unreadableIds.delete(id);
    }, options);
  }
  checkpoint(id: string): Promise<() => Promise<void>> {
    return this.enqueue(async () => {
      const value = await this.read(id);
      const entry = this.document.entries[id];
      const previousEntry = entry === undefined ? undefined : structuredClone(entry);
      const location = this.locations.get(id);
      const unreadable = this.unreadableIds.has(id);
      return () =>
        this.enqueue(async () => {
          const entries = { ...this.document.entries };
          if (previousEntry === undefined) delete entries[id];
          else entries[id] = structuredClone(previousEntry);
          const document = { ...this.document, entries };
          if (previousEntry !== undefined || Object.hasOwn(this.document.entries, id)) {
            try {
              await this.host.files.writeAtomic(this.host.file, JSON.stringify(document, null, 2));
            } catch {
              throw unsaved();
            }
          }
          this.document = document;
          if (value === undefined) this.values.delete(id);
          else this.values.set(id, structuredClone(value));
          if (location === undefined) this.locations.delete(id);
          else this.locations.set(id, location);
          if (unreadable) this.unreadableIds.add(id);
          else this.unreadableIds.delete(id);
        });
    });
  }
  async close(): Promise<void> {
    this.closed = true;
    await this.loading?.catch(() => {});
    await this.queue;
  }
}
