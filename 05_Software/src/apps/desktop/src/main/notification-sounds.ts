import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import {
  type ImportedNotificationSound,
  importedNotificationSoundSchema,
  type NotificationSoundImportResult,
  notificationSoundMaxBytes,
  notificationSoundMaxSeconds,
  notificationSoundMinSeconds,
} from "@vera/shared";

type Rejection = NotificationSoundImportResult["rejected"][number]["reason"];
type WaveResult = { wav: Buffer } | { reason: Rejection };
const invalidWave = { reason: "format" } as const;
const storedSound = /^([a-f0-9]{64})--([A-Za-z0-9_-]+)\.wav$/;

/** Validate PCM and keep just the canonical WAV header and audio frames. */
export function normalizeNotificationWave(bytes: Buffer): WaveResult {
  if (
    bytes.length < 44 ||
    bytes.length > notificationSoundMaxBytes ||
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.toString("ascii", 8, 12) !== "WAVE" ||
    bytes.readUInt32LE(4) !== bytes.length - 8
  )
    return invalidWave;
  let format: Buffer | undefined;
  let data: Buffer | undefined;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("ascii", offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const end = offset + 8 + length;
    const next = end + (length % 2);
    if (next > bytes.length) return invalidWave;
    if (type === "fmt ") {
      if (format || length < 16) return invalidWave;
      format = bytes.subarray(offset + 8, end);
    } else if (type === "data") {
      if (data) return invalidWave;
      data = bytes.subarray(offset + 8, end);
    }
    offset = next;
  }
  if (offset !== bytes.length || !format || !data) return invalidWave;

  const channels = format.readUInt16LE(2);
  const sampleRate = format.readUInt32LE(4);
  const depth = format.readUInt16LE(14);
  const frameSize = (channels * depth) / 8;
  if (
    format.readUInt16LE(0) !== 1 ||
    (channels !== 1 && channels !== 2) ||
    ![8, 16, 24, 32].includes(depth) ||
    sampleRate < 8000 ||
    sampleRate > 96000 ||
    format.readUInt16LE(12) !== frameSize ||
    format.readUInt32LE(8) !== frameSize * sampleRate ||
    data.length % frameSize !== 0
  )
    return invalidWave;

  const duration = data.length / (sampleRate * frameSize);
  if (duration < notificationSoundMinSeconds || duration > notificationSoundMaxSeconds)
    return { reason: "duration" };

  const wav = Buffer.alloc(44 + data.length + (data.length % 2));
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8, "ascii");
  wav.writeUInt32LE(16, 16);
  format.copy(wav, 20, 0, 16);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(data.length, 40);
  data.copy(wav, 44);
  return { wav };
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

async function loadWave(path: string): Promise<WaveResult> {
  try {
    if (!(await lstat(path)).isFile()) return { reason: "unreadable" };
    const file = await open(path, "r");
    try {
      const info = await file.stat();
      if (!info.isFile()) return { reason: "unreadable" };
      const { size } = info;
      if (size > notificationSoundMaxBytes) return invalidWave;
      const bytes = Buffer.alloc(size + 1);
      let total = 0;
      while (total < bytes.length) {
        const { bytesRead } = await file.read(bytes, total, bytes.length - total, total);
        if (bytesRead === 0) break;
        total += bytesRead;
      }
      if (total !== size) return { reason: "unreadable" };
      return normalizeNotificationWave(bytes.subarray(0, total));
    } finally {
      await file.close();
    }
  } catch {
    return { reason: "unreadable" };
  }
}

function soundName(path: string): string {
  const label =
    basename(path, extname(path))
      .replace(/[\p{Cc}\p{Cf}]/gu, "")
      .trim() || "WAV";
  const words =
    label.toLowerCase() === label
      ? label.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
      : label;
  let result = "";
  for (const character of words) {
    if (Buffer.byteLength(result + character) > 90) break;
    result += character;
  }
  return result.trim() || "WAV";
}

function digest(wav: Buffer): string {
  return createHash("sha256").update(wav).digest("hex");
}

/** Stores approved, deduplicated PCM snippets in the desktop profile. */
export class NotificationSounds {
  private readonly profile: string;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(profile: string) {
    this.profile = profile;
  }

  async list(): Promise<ImportedNotificationSound[]> {
    return [...(await this.entries()).values()]
      .map(({ sound }) => sound)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  importFiles(paths: readonly string[]): Promise<NotificationSoundImportResult> {
    const operation = this.pending.then(() => this.importSelected(paths));
    this.pending = operation.catch(() => {});
    return operation;
  }

  async read(id: ImportedNotificationSound["id"]): Promise<{ wav: string } | null> {
    const entry = (await this.entries()).get(id);
    if (!entry) return null;
    const result = await loadWave(entry.path);
    return "wav" in result && id === `local:${digest(result.wav)}`
      ? { wav: result.wav.toString("base64") }
      : null;
  }

  private async root(create: boolean): Promise<string> {
    const root = join(await realpath(this.profile), "notification-sounds");
    if (create) await mkdir(root, { mode: 0o700, recursive: true });
    if (!(await lstat(root)).isDirectory() || (await realpath(root)) !== root)
      throw new Error("Invalid notification sound directory");
    return root;
  }

  private async entries() {
    const entries = new Map<
      ImportedNotificationSound["id"],
      { sound: ImportedNotificationSound; path: string }
    >();
    try {
      const root = await this.root(false);
      for (const file of await readdir(root, { withFileTypes: true })) {
        if (!file.isFile()) continue;
        const match = storedSound.exec(file.name);
        if (!match?.[1] || !match[2]) continue;
        const parsed = importedNotificationSoundSchema.safeParse({
          id: `local:${match[1]}`,
          name: Buffer.from(match[2], "base64url").toString("utf8"),
        });
        if (parsed.success) entries.set(parsed.data.id, { sound: parsed.data, path: join(root, file.name) });
      }
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    return entries;
  }

  private async importSelected(paths: readonly string[]): Promise<NotificationSoundImportResult> {
    const root = await this.root(true);
    const known = await this.entries();
    const result: NotificationSoundImportResult = { sounds: [], imported: 0, duplicates: 0, rejected: [] };
    for (const path of paths) {
      const name = soundName(path);
      const input = extname(path).toLowerCase() === ".wav" ? await loadWave(path) : invalidWave;
      if ("reason" in input) {
        result.rejected.push({ name, reason: input.reason });
        continue;
      }
      const hash = digest(input.wav);
      const id = `local:${hash}` as const;
      const prior = known.get(id);
      if (prior) {
        const stored = await loadWave(prior.path);
        if ("wav" in stored && digest(stored.wav) === hash) {
          result.duplicates++;
          continue;
        }
      }
      const target = prior?.path ?? join(root, `${hash}--${Buffer.from(name).toString("base64url")}.wav`);
      const temporary = join(root, `${randomUUID()}.tmp`);
      try {
        await writeFile(temporary, input.wav, { mode: 0o600, flag: "wx" });
        await rename(temporary, target);
        known.set(id, { sound: { id, name }, path: target });
        result.imported++;
      } catch {
        result.rejected.push({ name, reason: "unreadable" });
      } finally {
        await rm(temporary, { force: true }).catch(() => {});
      }
    }
    result.sounds = await this.list();
    return result;
  }
}
