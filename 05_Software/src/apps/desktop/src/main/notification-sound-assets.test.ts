import { readdirSync, readFileSync } from "node:fs";
import {
  bundledNotificationSounds,
  notificationSoundMaxSeconds,
  notificationSoundMinSeconds,
} from "@vera/shared";
import { expect, it } from "vitest";

it("bundles a distinct PCM WAV sample within 0.3 to 5 seconds for each notification sound", () => {
  const directory = new URL("../renderer/public/notification-sounds/", import.meta.url);
  const files = readdirSync(directory);
  expect(files.sort()).toEqual(bundledNotificationSounds.map((sound) => `${sound}.wav`).sort());
  const samples = new Set<string>();
  for (const file of files) {
    const wav = readFileSync(new URL(file, directory));
    expect(file).toMatch(/^[a-z-]+\.wav$/);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
    expect(wav.toString("ascii", 8, 16)).toBe("WAVEfmt ");
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.toString("ascii", 36, 40)).toBe("data");
    const payload = wav.subarray(44);
    expect(wav.readUInt32LE(40)).toBe(payload.length);
    expect(payload.some((byte) => byte !== 0)).toBe(true);
    const bytesPerFrame = (wav.readUInt16LE(22) * wav.readUInt16LE(34)) / 8;
    const sampleRate = wav.readUInt32LE(24);
    expect(sampleRate).toBeGreaterThan(0);
    expect(bytesPerFrame).toBeGreaterThan(0);
    expect(wav.readUInt16LE(32)).toBe(bytesPerFrame);
    expect(wav.readUInt32LE(28)).toBe(sampleRate * bytesPerFrame);
    expect(payload.length % bytesPerFrame).toBe(0);
    const duration = payload.length / bytesPerFrame / sampleRate;
    expect(duration).toBeGreaterThanOrEqual(notificationSoundMinSeconds);
    expect(duration).toBeLessThanOrEqual(notificationSoundMaxSeconds);
    samples.add(payload.toString("base64"));
  }
  expect(samples.size).toBe(files.length);
});
