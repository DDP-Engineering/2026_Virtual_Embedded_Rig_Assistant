import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { NotificationSounds, normalizeNotificationWave } from "./notification-sounds.js";

function wave(frames: number): Buffer {
  const wav = Buffer.alloc(44 + frames * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(frames * 2, 40);
  wav.writeInt16LE(4000, 50);
  return wav;
}

it("checks exact PCM duration at the import boundary", () => {
  for (const frames of [2400, 40000]) {
    const wav = wave(frames);
    expect(normalizeNotificationWave(wav)).toEqual({ wav });
  }
  for (const frames of [2399, 40001]) {
    expect(normalizeNotificationWave(wave(frames))).toEqual({ reason: "duration" });
  }
  const malformed = wave(2400);
  malformed.writeUInt32LE(0xffffffff, 40);
  expect(normalizeNotificationWave(malformed)).toEqual({ reason: "format" });
});

it("persists one copy of each sound across imports and reports invalid selections", async () => {
  const profile = await mkdtemp(join(tmpdir(), "vera-notification-sounds-"));
  try {
    const sample = wave(2400);
    const first = join(profile, "First sound.wav");
    const duplicate = join(profile, "Another name.wav");
    const short = join(profile, "Too short.wav");
    const invalid = join(profile, "Invalid.wav");
    await Promise.all([
      writeFile(first, sample),
      writeFile(duplicate, sample),
      writeFile(short, wave(2399)),
      writeFile(invalid, "Not a WAV"),
    ]);
    const library = new NotificationSounds(profile);
    expect(await library.list()).toEqual([]);
    const [result, second] = await Promise.all([
      library.importFiles([first, short, invalid]),
      library.importFiles([duplicate]),
    ]);
    expect(result).toMatchObject({
      sounds: [{ name: "First sound" }],
      imported: 1,
      duplicates: 0,
      rejected: [
        { name: "Too short", reason: "duration" },
        { name: "Invalid", reason: "format" },
      ],
    });
    expect(second).toMatchObject({ imported: 0, duplicates: 1, sounds: result.sounds });
    await rm(first);
    const renewed = new NotificationSounds(profile);
    const [item] = await renewed.list();
    expect(item?.name).toBe("First sound");
    if (!item) throw new Error("Missing imported sound");
    expect(await renewed.read(item.id)).toEqual({ wav: sample.toString("base64") });
    expect(await renewed.read(`local:${"0".repeat(64)}`)).toBeNull();
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
