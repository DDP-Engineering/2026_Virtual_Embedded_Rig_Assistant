// REQ-SEC-1ffb429b, REQ-SEC-2fda27e4

import { pluginCredentialListSchema } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { CredentialFile } from "./credentials.js";
import { PluginCredentialService, programCredentials } from "./plugin-credentials.js";

const PASSWORD = "broker-password-4711";
/** `file`: the credentials file as found at load. */
async function harness(secure = true, file?: string) {
  const disk = new Map<string, string>(file === undefined ? [] : [["/data/credentials.json", file]]);
  const files = {
    read: vi.fn(async (p: string) => disk.get(p)),
    writeAtomic: vi.fn(async (p: string, value: string) => {
      disk.set(p, value);
    }),
  };
  const credentials = new CredentialFile({
    file: "/data/credentials.json",
    files,
    platform: "linux",
    crypto: {
      isAsyncEncryptionAvailable: async () => secure,
      getSelectedStorageBackend: () => (secure ? "gnome_libsecret" : "basic_text"),
      encryptStringAsync: async (value: string) => Buffer.from(Buffer.from(value).map((b) => b ^ 90)),
      decryptStringAsync: async (value: Buffer) => ({
        shouldReEncrypt: false,
        result: Buffer.from(value.map((b) => b ^ 90)).toString(),
      }),
    },
    logger: { log: vi.fn(), flush: vi.fn(async () => {}) },
  });
  // Main-process IPC waits for the load (credentialsReady), which also asks whether the OS can encrypt.
  await credentials.load();
  const changed = vi.fn();
  return {
    service: new PluginCredentialService("mqtt", { credentials, changed }),
    wokwi: new PluginCredentialService("wokwi", { credentials, changed }),
    codesys: new PluginCredentialService("codesys", { credentials, changed }),
    credentials,
    disk,
    changed,
  };
}

it("stores, lists without secrets and removes an MQTT credential", async () => {
  const h = await harness();
  expect(await h.service.list()).toEqual({ credentials: [], secureStorage: true });
  expect(await h.service.save({ ref: "bench", username: "bench-user", password: PASSWORD })).toEqual({
    status: "saved",
  });
  expect(await h.credentials.read("mqtt:bench")).toEqual({
    type: "api_key",
    key: PASSWORD,
    env: { username: "bench-user" },
  });
  const list = await h.service.list();
  expect(list).toEqual({ credentials: [{ ref: "bench", storage: "encrypted" }], secureStorage: true });
  expect(JSON.stringify(list)).not.toContain(PASSWORD);
  expect(JSON.stringify(list)).not.toContain("bench-user");
  expect([...h.disk.values()].join("")).not.toContain(PASSWORD);
  const port = programCredentials(h.credentials);
  expect(await port.has("mqtt", "bench")).toBe(true);
  expect(await port.read("mqtt", "bench")).toEqual({ username: "bench-user", password: PASSWORD });
  expect(await port.has("mqtt", "other")).toBe(false);
  expect(await h.service.remove({ ref: "bench" })).toEqual({});
  expect(await port.read("mqtt", "bench")).toBeUndefined();
  expect(h.changed).toHaveBeenCalledTimes(2);
});

it("stores a credential unprotected without a storage prompt when the system cannot encrypt", async () => {
  const h = await harness(false);
  expect(await h.service.save({ ref: "bench", password: PASSWORD })).toEqual({ status: "saved" });
  expect(await h.service.list()).toEqual({
    credentials: [{ ref: "bench", storage: "unprotected" }],
    secureStorage: false,
  });
  await expect(
    h.service.save({ ref: "bench", password: PASSWORD, storageConsent: true }),
  ).rejects.toMatchObject({ code: "INVALID" });
});

it("refuses invalid references and passwords with control characters", async () => {
  const h = await harness();
  await expect(h.service.save({ ref: "Bad_Ref", password: PASSWORD })).rejects.toMatchObject({
    code: "INVALID",
  });
  await expect(h.service.save({ ref: "bench", password: "a\nb" })).rejects.toMatchObject({ code: "INVALID" });
  await expect(h.service.save({ ref: "bench", password: "" })).rejects.toMatchObject({ code: "INVALID" });
  await expect(h.service.remove({ ref: "../x" })).rejects.toMatchObject({ code: "INVALID" });
  expect(await h.service.list()).toEqual({ credentials: [], secureStorage: true });
});

it("stores a Wokwi token without a username and keeps the scopes apart", async () => {
  const h = await harness();
  const TOKEN = "wokwi-ci-token-0815";
  await h.service.save({ ref: "bench", password: PASSWORD });
  expect(await h.wokwi.save({ ref: "bench", token: TOKEN })).toEqual({ status: "saved" });
  expect(await h.credentials.read("wokwi:bench")).toEqual({ type: "api_key", key: TOKEN });
  expect(await h.wokwi.list()).toEqual({
    credentials: [{ ref: "bench", storage: "encrypted" }],
    secureStorage: true,
  });
  expect(JSON.stringify(await h.wokwi.list())).not.toContain(TOKEN);
  const port = programCredentials(h.credentials);
  expect(await port.read("wokwi", "bench")).toEqual({ password: TOKEN });
  expect(await port.read("mqtt", "bench")).toEqual({ password: PASSWORD });
  await expect(h.wokwi.save({ ref: "bench", token: TOKEN, username: "x" })).rejects.toMatchObject({
    code: "INVALID",
  });
  await expect(h.wokwi.save({ ref: "bench", password: TOKEN })).rejects.toMatchObject({ code: "INVALID" });
  expect(await h.wokwi.remove({ ref: "bench" })).toEqual({});
  expect(await h.credentials.read("wokwi:bench")).toBeUndefined();
  expect(await h.credentials.read("mqtt:bench")).toBeDefined();
});

it("stores a Wokwi token unprotected without a storage prompt when the system cannot encrypt", async () => {
  const h = await harness(false);
  expect(await h.wokwi.save({ ref: "ci", token: "t-1" })).toEqual({ status: "saved" });
  expect(await h.credentials.read("wokwi:ci")).toEqual({ type: "api_key", key: "t-1" });
  expect(h.credentials.storage("wokwi:ci")).toBe("unprotected");
});

it("stores a CODESYS device user only with its username and keeps it apart from MQTT (REQ-SEC-0787c32a)", async () => {
  const h = await harness();
  const DEVICE_PASSWORD = "device-user-placeholder-7";
  await expect(h.codesys.save({ ref: "lab", password: DEVICE_PASSWORD })).rejects.toMatchObject({
    code: "INVALID",
  });
  expect(await h.codesys.save({ ref: "lab", username: "operator", password: DEVICE_PASSWORD })).toEqual({
    status: "saved",
  });
  expect(await h.codesys.list()).toEqual({
    credentials: [{ ref: "lab", storage: "encrypted" }],
    secureStorage: true,
  });
  expect(JSON.stringify(await h.codesys.list())).not.toContain(DEVICE_PASSWORD);
  const port = programCredentials(h.credentials);
  expect(await port.read("codesys", "lab")).toEqual({ username: "operator", password: DEVICE_PASSWORD });
  expect(await port.read("mqtt", "lab")).toBeUndefined();
  expect(await h.codesys.remove({ ref: "lab" })).toEqual({});
  expect(await port.read("codesys", "lab")).toBeUndefined();
});

it("lists a saved credential that cannot be decrypted here, until it is entered again (U11)", async () => {
  const entry = { encoding: "safeStorage", value: Buffer.from("other-pc").toString("base64"), weak: false };
  const h = await harness(
    true,
    JSON.stringify({ schemaVersion: 1, entries: { "mqtt:bench": entry, "wokwi:ci": entry } }),
  );
  const list = pluginCredentialListSchema.parse(await h.service.list());
  expect(list.credentials).toEqual([{ ref: "bench", storage: null, keyUnreadable: true }]);
  await h.service.save({ ref: "bench", password: PASSWORD });
  expect((await h.service.list()).credentials).toEqual([{ ref: "bench", storage: "encrypted" }]);
  expect((await h.wokwi.list()).credentials).toEqual([{ ref: "ci", storage: null, keyUnreadable: true }]);
});
