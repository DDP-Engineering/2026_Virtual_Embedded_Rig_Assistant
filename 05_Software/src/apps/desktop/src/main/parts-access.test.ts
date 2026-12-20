import { partsAccessSnapshotSchema } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { CredentialFile } from "./credentials.js";
import { PartsAccessService } from "./parts-access.js";

it("flags a saved supplier key that cannot be decrypted on this computer until it is removed (U11)", async () => {
  const disk = new Map<string, string>();
  const files = {
    read: vi.fn(async (p: string) => disk.get(p)),
    writeAtomic: vi.fn(async (p: string, value: string) => {
      disk.set(p, value);
    }),
  };
  const credentials = new CredentialFile({
    file: "/data/credentials.json",
    files,
    platform: "win32",
    crypto: {
      isAsyncEncryptionAvailable: async () => true,
      getSelectedStorageBackend: () => "unknown",
      encryptStringAsync: async (value: string) => Buffer.from(Buffer.from(value).map((b) => b ^ 90)),
      decryptStringAsync: async (value: Buffer) => ({
        shouldReEncrypt: false,
        result: Buffer.from(value.map((b) => b ^ 90)).toString(),
      }),
    },
    logger: { log: vi.fn(), flush: vi.fn(async () => {}) },
  });
  const entry = { encoding: "safeStorage", value: Buffer.from("other-pc").toString("base64"), weak: false };
  disk.set(
    "/data/credentials.json",
    JSON.stringify({ schemaVersion: 1, entries: { "parts:mouser": entry } }),
  );
  const service = new PartsAccessService({
    settings: { get: () => ({ settings: { webAccess: { enabled: true } } }) },
    credentials,
    createProvider: () => ({ revoke: vi.fn() }),
    changed: vi.fn(),
  } as unknown as ConstructorParameters<typeof PartsAccessService>[0]);
  const before = partsAccessSnapshotSchema.parse(await service.get());
  expect(before.keys.mouser).toEqual({ keyConfigured: false, storage: null, keyUnreadable: true });
  expect(before.keys.digikey).toEqual({ keyConfigured: false, storage: null });
  await credentials.delete("parts:mouser");
  expect((await service.get()).keys.mouser).toEqual({ keyConfigured: false, storage: null });
});
