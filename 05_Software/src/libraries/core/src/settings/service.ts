import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultSettings,
  mergeSettings,
  type Settings,
  type SettingsServicePatch,
  type SettingsSnapshot,
  settingsSchema,
  settingsServicePatchSchema,
  veraError,
} from "@vera/shared";
import { z } from "zod";
import type { FileAccess, PathProvider } from "../ports.js";

const delegatedFullAccessFile = "delegated-full-access.json";
const delegatedFullAccessSchema = z.strictObject({ schemaVersion: z.literal(1), enabled: z.boolean() });

/** Both hosts check the current profile policy inside delegation admission. */
export function delegatedFullAccessEnabled(userData: string): boolean {
  try {
    const saved: unknown = JSON.parse(readFileSync(join(userData, delegatedFullAccessFile), "utf8"));
    return delegatedFullAccessSchema.safeParse(saved).data?.enabled === true;
  } catch {
    return false;
  }
}

/**
 * The stored settings with every problem removed: an unknown key is dropped and a top-level setting
 * with an invalid value takes its default. Anything that is not a settings object gives the defaults.
 */
export function repairSettings(stored: unknown, defaults: Settings): Settings {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return defaults;
  const fallback: Record<string, unknown> = defaults;
  let candidate: Record<string, unknown> = { ...defaults, ...stored, schemaVersion: defaults.schemaVersion };
  for (let pass = 0; pass < 4; pass++) {
    const parsed = settingsSchema.safeParse(candidate);
    if (parsed.success) return parsed.data;
    const next = { ...candidate };
    for (const issue of parsed.error.issues) {
      const [top] = issue.path;
      if (typeof top === "string") {
        if (top in fallback) next[top] = fallback[top];
        else delete next[top];
      } else if (issue.code === "unrecognized_keys") for (const key of issue.keys) delete next[key];
    }
    candidate = next;
  }
  return defaults;
}

export class SettingsService {
  private state: SettingsSnapshot | undefined;
  /** The file content `state` was read from or written as; another process's save changes the file. */
  private stored: string | undefined;
  private loading: Promise<void> | undefined;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly host: {
      files: FileAccess;
      paths: PathProvider;
      uuid: () => string;
      changed: () => void;
    },
  ) {}

  load(): Promise<void> {
    // A failed load (a busy or locked file) is not cached: the next call reads the file again.
    this.loading ??= this.initialize().catch((error) => {
      this.loading = undefined;
      throw error;
    });
    return this.loading;
  }

  private async initialize(): Promise<void> {
    const raw = await this.host.files.read(this.host.paths.settings);
    if (raw === undefined) {
      const defaults = defaultSettings(this.host.uuid());
      const text = JSON.stringify(defaults, null, 2);
      await this.host.files.writeAtomic(this.host.paths.settings, text);
      this.state = { settings: defaults };
      this.stored = text;
      return;
    }
    let stored: unknown;
    try {
      stored = JSON.parse(raw);
    } catch {
      stored = undefined;
    }
    const parsed = settingsSchema.safeParse(stored);
    if (parsed.success) {
      this.state = { settings: parsed.data };
      this.stored = raw;
      return;
    }
    // One stale or mistyped key must not keep the application from starting: the file as found is kept
    // beside the repaired one, which holds every valid stored value and defaults for the rest.
    const repaired = repairSettings(stored, defaultSettings(this.host.uuid()));
    const text = JSON.stringify(repaired, null, 2);
    await this.host.files.writeAtomic(`${this.host.paths.settings}.damaged`, raw);
    await this.host.files.writeAtomic(this.host.paths.settings, text);
    this.state = { settings: repaired };
    this.stored = text;
  }

  /**
   * Adopts a valid file another VERA process (the CLI beside the desktop) saved since this one last read
   * or wrote it, so a save applies its patch to the current settings instead of undoing theirs. An
   * unreadable or invalid file keeps the settings in memory. True when the settings changed.
   */
  private async refresh(): Promise<boolean> {
    const raw = await this.host.files.read(this.host.paths.settings).catch(() => undefined);
    if (raw === undefined || raw === this.stored) return false;
    let parsed: ReturnType<typeof settingsSchema.safeParse>;
    try {
      parsed = settingsSchema.safeParse(JSON.parse(raw));
    } catch {
      return false;
    }
    if (!parsed.success) return false;
    this.stored = raw;
    if (JSON.stringify(parsed.data) === JSON.stringify(this.state?.settings)) return false;
    this.state = { settings: parsed.data };
    return true;
  }

  get(): SettingsSnapshot {
    if (!this.state) throw veraError("BUSY");
    return structuredClone(this.state);
  }

  async update(
    patch: SettingsServicePatch,
    when?: (current: SettingsSnapshot) => boolean,
  ): Promise<SettingsSnapshot> {
    if (this.closed) throw veraError("DENIED");
    const parsed = settingsServicePatchSchema.safeParse(patch);
    if (!parsed.success) throw veraError("INVALID");
    return this.enqueue(async () => {
      await this.load();
      let changed = await this.refresh();
      const current = this.get();
      if (!when || when(current)) {
        const next = mergeSettings(current.settings, parsed.data);
        if (JSON.stringify(next) !== JSON.stringify(current.settings)) {
          const text = JSON.stringify(next, null, 2);
          await this.host.files.writeAtomic(this.host.paths.settings, text);
          this.state = { settings: next };
          this.stored = text;
          changed = true;
        }
      }
      // Observers cannot turn an already committed save into a failed update.
      if (changed)
        try {
          this.host.changed();
        } catch {
          /* delivery is best effort */
        }
      return this.get();
    });
  }

  /** Writes the security policy independently of general preferences shared by CLI and Desktop. */
  async setDelegatedFullAccess(enabled: boolean): Promise<{ enabled: boolean }> {
    if (this.closed) throw veraError("DENIED");
    const value = delegatedFullAccessSchema.parse({ schemaVersion: 1, enabled });
    return this.enqueue(async () => {
      await this.host.files.writeAtomic(
        join(this.host.paths.userData, delegatedFullAccessFile),
        JSON.stringify(value),
      );
      return { enabled };
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(operation);
    this.queue = run.then(
      () => {},
      () => {},
    );
    return run;
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.loading;
    await this.queue;
  }
}
