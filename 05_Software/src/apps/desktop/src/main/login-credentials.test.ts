// REQ-DATA-097b3af5 REQ-FUNC-51d211a6 REQ-FUNC-4e161162 REQ-SEC-0bd8f7f3 REQ-FUNC-200209aa
import { loginCredentialListSchema } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { CredentialFile } from "./credentials.js";
import { LoginCredentialService, terminalLogins } from "./login-credentials.js";

const PASSWORD = "pi-password-4711";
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
      isEncryptionAvailable: () => secure,
      getSelectedStorageBackend: () => (secure ? "gnome_libsecret" : "basic_text"),
      encryptString: (value) => Buffer.from(Buffer.from(value).map((b) => b ^ 90)),
      decryptString: (value) => Buffer.from(value.map((b) => b ^ 90)).toString(),
    },
    logger: { log: vi.fn(), flush: vi.fn(async () => {}) },
  });
  await credentials.load();
  const changed = vi.fn();
  return { service: new LoginCredentialService({ credentials, changed }), credentials, files, changed };
}

it("stores a login as login:<ref>, lists it without the password and removes it", async () => {
  const h = await harness();
  await h.credentials.modify("mqtt:bench", async () => ({
    type: "api_key",
    key: "broker",
    env: { username: "u" },
  }));
  await h.credentials.modify("openai", async () => ({ type: "api_key", key: "provider-key" }));
  await h.credentials.modify("chatgpt", async () => ({
    type: "oauth",
    access: "access-token",
    refresh: "refresh-token",
    expires: 1,
  }));
  expect(
    await h.service.save({
      ref: "bench-pi",
      username: "pi",
      password: PASSWORD,
      host: "192.168.1.40",
      note: "",
    }),
  ).toEqual({ status: "saved" });
  expect(await h.credentials.read("login:bench-pi")).toEqual({
    type: "api_key",
    key: PASSWORD,
    env: { username: "pi", host: "192.168.1.40" },
  });
  await h.service.save({ ref: "alpha", username: "root", password: "alpha-password", note: "Lab switch" });
  const list = loginCredentialListSchema.parse(await h.service.list());
  expect(list).toEqual({
    credentials: [
      { ref: "alpha", username: "root", note: "Lab switch", storage: "encrypted" },
      { ref: "bench-pi", username: "pi", host: "192.168.1.40", storage: "encrypted" },
    ],
    secureStorage: true,
  });
  expect(JSON.stringify(list)).not.toContain(PASSWORD);
  expect(await h.service.remove({ ref: "bench-pi" })).toEqual({});
  expect(await h.credentials.read("login:bench-pi")).toBeUndefined();
  expect(await h.credentials.read("mqtt:bench")).toBeDefined();
  expect(h.changed).toHaveBeenCalledTimes(3);
});

it("keeps the stored password when a login is saved without one", async () => {
  const h = await harness();
  await h.service.save({ ref: "bench-pi", username: "pi", password: PASSWORD, host: "192.168.1.40" });
  await h.service.save({ ref: "bench-pi", username: "root", note: "Bench 2" });
  expect(await h.credentials.read("login:bench-pi")).toEqual({
    type: "api_key",
    key: PASSWORD,
    env: { username: "root", note: "Bench 2" },
  });
  await expect(h.service.save({ ref: "new-one", username: "pi" })).rejects.toMatchObject({ code: "INVALID" });
  expect(await h.credentials.read("login:new-one")).toBeUndefined();
});

it("refuses an invalid login with INVALID and writes nothing", async () => {
  const h = await harness();
  const valid = { ref: "bench-pi", username: "pi", password: PASSWORD };
  for (const request of [
    { ...valid, ref: "Bad Ref" },
    { ...valid, ref: "-x" },
    { ...valid, username: "" },
    { ...valid, password: "tab\there" },
    { ...valid, host: "h".repeat(2049) },
    { ...valid, note: "n".repeat(1025) },
    { ...valid, extra: true },
    { ref: "new-one", username: "pi" },
  ])
    await expect(h.service.save(request)).rejects.toMatchObject({ code: "INVALID" });
  await expect(h.service.remove({ ref: "Bad Ref" })).rejects.toMatchObject({ code: "INVALID" });
  expect(h.files.writeAtomic).not.toHaveBeenCalled();
});

it("keeps at most 64 logins but still replaces a stored one", async () => {
  const h = await harness();
  for (let i = 0; i < 64; i++) await h.service.save({ ref: `pi-${i}`, username: "pi", password: PASSWORD });
  await expect(h.service.save({ ref: "pi-64", username: "pi", password: PASSWORD })).rejects.toMatchObject({
    code: "INVALID",
  });
  expect(await h.service.save({ ref: "pi-1", username: "root", password: PASSWORD })).toEqual({
    status: "saved",
  });
  expect((await h.service.list()).credentials).toHaveLength(64);
});

it("stores a login unprotected without a storage prompt when the system cannot encrypt", async () => {
  const h = await harness(false);
  const login = { ref: "bench-pi", username: "pi", password: PASSWORD };
  expect(await h.service.save(login)).toEqual({ status: "saved" });
  expect(h.files.writeAtomic).toHaveBeenCalledTimes(1);
  expect(await h.service.list()).toEqual({
    credentials: [{ ref: "bench-pi", username: "pi", storage: "unprotected" }],
    secureStorage: false,
  });
  // A storage choice is no longer part of the request.
  await expect(h.service.save({ ...login, storageConsent: false })).rejects.toMatchObject({
    code: "INVALID",
  });
});

it("lists a saved login that cannot be decrypted here by reference only", async () => {
  const entry = { encoding: "safeStorage", value: Buffer.from("other-pc").toString("base64"), weak: false };
  const h = await harness(true, JSON.stringify({ schemaVersion: 1, entries: { "login:bench-pi": entry } }));
  expect((await h.service.list()).credentials).toEqual([
    { ref: "bench-pi", storage: null, keyUnreadable: true },
  ]);
  await expect(h.service.save({ ref: "bench-pi", username: "pi" })).rejects.toMatchObject({
    code: "INVALID",
  });
  await h.service.save({ ref: "bench-pi", username: "pi", password: PASSWORD });
  expect((await h.service.list()).credentials).toEqual([
    { ref: "bench-pi", username: "pi", storage: "encrypted" },
  ]);
});

it("lists, saves like Settings and removes logins for the terminal", async () => {
  const h = await harness(false);
  const save = vi.spyOn(h.service, "save");
  const login = { ref: "bench-pi", username: "pi", password: PASSWORD };
  expect(await terminalLogins({ action: "save", login }, h.service)).toEqual({
    credentials: [{ ref: "bench-pi", username: "pi", storage: "unprotected" }],
    secureStorage: false,
  });
  expect(save).toHaveBeenCalledWith(login);
  expect((await terminalLogins({ action: "list" }, h.service)).credentials).toHaveLength(1);
  expect((await terminalLogins({ action: "remove", ref: "bench-pi" }, h.service)).credentials).toEqual([]);
});

it("keeps an unprotected login in the file when the terminal edits it", async () => {
  const h = await harness(false);
  await h.service.save({ ref: "bench-pi", username: "pi", password: PASSWORD });
  expect(h.files.writeAtomic).toHaveBeenCalledTimes(1);
  const result = await terminalLogins(
    { action: "save", login: { ref: "bench-pi", username: "root" } },
    h.service,
  );
  expect(result.credentials).toEqual([{ ref: "bench-pi", username: "root", storage: "unprotected" }]);
  const file = JSON.parse(String(h.files.writeAtomic.mock.calls.at(-1)?.[1])) as { entries: object };
  expect(Object.keys(file.entries)).toEqual(["login:bench-pi"]);
  expect(await h.credentials.read("login:bench-pi")).toMatchObject({
    key: PASSWORD,
    env: { username: "root" },
  });
});

it("refuses a 65th login saved concurrently from two hosts", async () => {
  const h = await harness();
  for (let i = 0; i < 63; i++) await h.service.save({ ref: `pi-${i}`, username: "pi", password: PASSWORD });
  const results = await Promise.allSettled([
    h.service.save({ ref: "desktop", username: "pi", password: PASSWORD }),
    terminalLogins(
      { action: "save", login: { ref: "terminal", username: "pi", password: PASSWORD } },
      h.service,
    ),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect((await h.credentials.list()).filter((entry) => entry.providerId.startsWith("login:"))).toHaveLength(
    64,
  );
});
