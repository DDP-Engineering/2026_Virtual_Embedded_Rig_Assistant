import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

let CredentialFile: typeof import("./credentials.js").CredentialFile;
beforeAll(async () => {
  expect(existsSync(new URL("./credentials.ts", import.meta.url)), "encrypted credential store exists").toBe(
    true,
  );
  ({ CredentialFile } = await import("./credentials.js"));
}, 30000);
const secret = "fake-WP08-only-middle-private-9Zx4";
function harness(secure = true, backend = "gnome_libsecret", platform = "linux") {
  const disk = new Map<string, string>();
  const logger = { log: vi.fn(), flush: vi.fn(async () => {}) };
  const files = {
    read: vi.fn(async (p: string) => disk.get(p)),
    writeAtomic: vi.fn(async (p: string, text: string) => {
      disk.set(p, text);
    }),
  };
  const crypto = {
    isAsyncEncryptionAvailable: async () => secure,
    getSelectedStorageBackend: () => backend,
    encryptStringAsync: vi.fn(async (text: string) => Buffer.from(Buffer.from(text).map((x) => x ^ 0x5a))),
    decryptStringAsync: vi.fn(async (value: Buffer) => ({
      shouldReEncrypt: false,
      result: Buffer.from(value.map((x) => x ^ 0x5a)).toString(),
    })),
  };
  const store = new CredentialFile({ file: "/data/credentials.json", files, crypto, logger, platform });
  return {
    store,
    disk,
    files,
    logger,
    crypto,
    reload: () => new CredentialFile({ file: "/data/credentials.json", files, crypto, logger, platform }),
  };
}
describe("main encrypted credential store", () => {
  it("opens the current schema1 synthetic encrypted fixture without rewriting it", async () => {
    const raw = readFileSync(
      new URL("../../../../../tests/fixtures/app-data/credentials.json", import.meta.url),
      "utf8",
    );
    const h = harness();
    h.disk.set("/data/credentials.json", raw);
    expect(await h.store.list()).toEqual([
      { providerId: "openai", type: "api_key" },
      { providerId: "chatgpt", type: "oauth" },
    ]);
    expect(await h.store.read("openai")).toEqual({ type: "api_key", key: "synthetic-WP32-key-only" });
    expect(await h.store.read("chatgpt")).toMatchObject({ type: "oauth", expires: 1900000000000 });
    expect(h.disk.get("/data/credentials.json")).toBe(raw);
    expect(h.files.writeAtomic).not.toHaveBeenCalled();
    await h.store.modify("openai", async () => ({ type: "api_key", key: "synthetic-WP32-replacement" }));
    expect(Object.keys(JSON.parse(h.disk.get("/data/credentials.json")!))).toEqual([
      "schemaVersion",
      "entries",
    ]);
    expect(await h.reload().read("chatgpt")).toMatchObject({
      type: "oauth",
      access: "synthetic-WP32-access",
    });
    expect(h.logger.log).not.toHaveBeenCalled();
  });
  it("persists ciphertext only and roundtrips detached API and OAuth credentials", async () => {
    const h = harness();
    await h.store.modify("openai", async () => ({ type: "api_key", key: secret }));
    await h.store.modify("chatgpt", async () => ({
      type: "oauth",
      access: "fake-access-private",
      refresh: "fake-refresh-private",
      expires: 42,
      extra: { token: "fake-extension-private" },
    }));
    const raw = h.disk.get("/data/credentials.json") ?? "";
    for (const key of [secret, "fake-access-private", "fake-refresh-private", "fake-extension-private"])
      expect(raw).not.toContain(key);
    expect(JSON.parse(raw).schemaVersion).toBe(1);
    expect(h.crypto.encryptStringAsync).toHaveBeenCalledTimes(2);
    const reload = h.reload();
    expect(await reload.read("openai")).toEqual({ type: "api_key", key: secret });
    const read = await reload.read("openai");
    if (read?.type === "api_key") read.key = "mutated";
    expect(await reload.read("openai")).toEqual({ type: "api_key", key: secret });
    expect(await reload.list()).toEqual([
      { providerId: "openai", type: "api_key" },
      { providerId: "chatgpt", type: "oauth" },
    ]);
  });
  it("lists the stored secret values for the diagnostics bundle, without user names or public OAuth scopes", async () => {
    const h = harness();
    await h.store.modify("mqtt:bench", async () => ({
      type: "api_key",
      key: "fake-broker-private",
      env: { username: "bench-operator" },
    }));
    await h.store.modify("chatgpt", async () => ({
      type: "oauth",
      access: "private-access-CAP03",
      refresh: "private-refresh-CAP03",
      expires: 42,
      scopes: ["openid", "private-custom-scope-CAP03"],
    }));
    for (const store of [h.store, h.reload()]) {
      await store.load();
      const values = store.secretValues();
      expect(values).toEqual(
        expect.arrayContaining([
          "fake-broker-private",
          "private-access-CAP03",
          "private-refresh-CAP03",
          "private-custom-scope-CAP03",
        ]),
      );
      for (const visible of ["bench-operator", "openid"]) expect(values).not.toContain(visible);
    }
  });
  it("serializes async modify and delete, undefined leaves unchanged, failures recover", async () => {
    const h = harness();
    await h.store.modify("openai", async () => ({ type: "api_key", key: "0" }));
    await Promise.all(
      Array.from({ length: 20 }, () =>
        h.store.modify("openai", async (current) => {
          await Promise.resolve();
          return { type: "api_key", key: String(Number(current?.type === "api_key" ? current.key : 0) + 1) };
        }),
      ),
    );
    expect(await h.store.read("openai")).toEqual({ type: "api_key", key: "20" });
    const raw = h.disk.get("/data/credentials.json");
    expect(await h.store.modify("openai", async () => undefined)).toEqual({ type: "api_key", key: "20" });
    expect(h.disk.get("/data/credentials.json")).toBe(raw);
    const callbackError = new Error(secret);
    await expect(
      h.store.modify("openai", async () => {
        throw callbackError;
      }),
    ).rejects.toBe(callbackError);
    const cancellation = new DOMException("refresh cancelled", "AbortError");
    await expect(
      h.store.modify("openai", async () => {
        throw cancellation;
      }),
    ).rejects.toBe(cancellation);
    expect(h.disk.get("/data/credentials.json")).toBe(raw);
    await Promise.all([
      h.store.modify("openai", async () => ({ type: "api_key", key: secret })),
      h.store.delete("openai"),
    ]);
    expect(await h.store.read("openai")).toBeUndefined();
    expect(await h.reload().list()).toEqual([]);
  });
  it.each([
    [false, "unknown"],
    [true, "basic_text"],
  ])(
    "saves without a storage choice when the system cannot encrypt, available=%s backend=%s",
    async (available, backend) => {
      // REQ-SEC-47e726a7
      const h = harness(available, backend);
      await h.store.load();
      expect(h.store.secureStorage).toBe(false);
      await h.store.modify("openai", async () => ({ type: "api_key", key: secret }));
      expect(JSON.parse(h.disk.get("/data/credentials.json") ?? "").entries.openai).toMatchObject({
        encoding: available ? "safeStorage" : "unprotected",
        weak: true,
      });
      expect(await h.reload().read("openai")).toEqual({ type: "api_key", key: secret });
      expect(h.crypto.encryptStringAsync).toHaveBeenCalledTimes(available ? 1 : 0);
      expect(h.store.storage("openai")).toBe("unprotected");
    },
  );
  it("reports a credential saved on a system that encrypts as encrypted", async () => {
    // REQ-SEC-47e726a7
    const h = harness();
    await h.store.modify("openai", async () => ({ type: "api_key", key: secret }));
    expect(JSON.parse(h.disk.get("/data/credentials.json") ?? "").entries.openai).toMatchObject({
      encoding: "safeStorage",
      weak: false,
    });
    expect(h.store.secureStorage).toBe(true);
    expect(h.store.storage("openai")).toBe("encrypted");
  });
  it.each([
    // Version 1 is the only credentials format during development (AGENTS.md).
    '{"schemaVersion":2,"entries":{}}',
    "broken",
  ])("starts empty on a damaged file %s and keeps a copy of it", async (raw) => {
    const h = harness();
    h.disk.set("/data/credentials.json", raw);
    expect(await h.store.list()).toEqual([]);
    expect(h.disk.get("/data/credentials.json")).toBe(raw);
    expect(h.disk.get("/data/credentials.json.damaged")).toBe(raw);
    expect(h.logger.log).toHaveBeenCalledWith("warn", "credentials.file.damaged");
    await h.store.modify("openai", async () => ({ type: "api_key", key: secret }));
    expect(await h.reload().read("openai")).toEqual({ type: "api_key", key: secret });
    expect(h.disk.get("/data/credentials.json.damaged")).toBe(raw);
  });
  it.each([true, false])(
    "seals an entry under a rotated key again at the next save, never while loading (sealed=%s)",
    async (sealed) => {
      const h = harness();
      await h.store.modify("openai", async () => ({ type: "api_key", key: secret }));
      const before = JSON.parse(h.disk.get("/data/credentials.json") ?? "").entries.openai;
      const xor = (value: Buffer) => Buffer.from(value.map((x) => x ^ 0x5a)).toString();
      h.crypto.decryptStringAsync.mockImplementation(async (value: Buffer) => ({
        shouldReEncrypt: true,
        result: xor(value),
      }));
      h.crypto.encryptStringAsync.mockImplementation(async (text: string) => {
        if (!sealed) throw new Error("keyring cannot encrypt");
        return Buffer.from(`resealed:${text}`);
      });
      const store = h.reload();
      expect(await store.read("openai")).toEqual({ type: "api_key", key: secret });
      expect(h.files.writeAtomic).toHaveBeenCalledTimes(1);
      h.crypto.encryptStringAsync.mockImplementation(async (text: string) =>
        Buffer.from(Buffer.from(text).map((x) => x ^ 0x5a)),
      );
      await store.modify("mqtt:bench", async () => ({ type: "api_key", key: "fake-broker-private" }));
      const after = JSON.parse(h.disk.get("/data/credentials.json") ?? "").entries.openai;
      expect(after).toEqual(
        sealed
          ? {
              ...before,
              value: Buffer.from(`resealed:${JSON.stringify({ type: "api_key", key: secret })}`).toString(
                "base64",
              ),
            }
          : before,
      );
    },
  );
  it("loads the readable entries, skips and keeps the unreadable ones, and lets them be entered again", async () => {
    const h = harness();
    await h.store.modify("openai", async () => ({ type: "api_key", key: secret }));
    await h.store.modify("mqtt:bench", async () => ({ type: "api_key", key: "fake-broker-private" }));
    const document = JSON.parse(h.disk.get("/data/credentials.json") ?? "");
    const undecryptable = document.entries["mqtt:bench"];
    document.entries.malformed = { encoding: "safeStorage", value: "invalid%" };
    h.disk.set("/data/credentials.json", JSON.stringify(document));
    h.crypto.decryptStringAsync.mockImplementation(async (value: Buffer) => {
      const text = Buffer.from(value.map((x) => x ^ 0x5a)).toString();
      if (text.includes("fake-broker-private")) throw new Error("keyring cannot decrypt");
      return { shouldReEncrypt: false, result: text };
    });
    const store = h.reload();
    expect(await store.list()).toEqual([{ providerId: "openai", type: "api_key" }]);
    expect(await store.read("mqtt:bench")).toBeUndefined();
    expect(h.logger.log.mock.calls).toEqual([
      ["warn", "credentials.entries.skipped", { ids: ["mqtt:bench", "malformed"] }],
    ]);
    expect(h.files.writeAtomic).toHaveBeenCalledTimes(2);
    // U11: the settings views can tell the user to enter an unreadable key again; a new key clears it.
    expect([
      store.unreadable("mqtt:bench"),
      store.unreadable("malformed"),
      store.unreadable("openai"),
    ]).toEqual([true, true, false]);
    await store.modify("malformed", async () => ({ type: "api_key", key: "fake-entered-again" }));
    expect(store.unreadable("malformed")).toBe(false);
    expect(store.unreadable("mqtt:bench")).toBe(true);
    const saved = JSON.parse(h.disk.get("/data/credentials.json") ?? "");
    expect(saved.entries["mqtt:bench"]).toEqual(undecryptable);
    expect(await h.reload().list()).toEqual([
      { providerId: "openai", type: "api_key" },
      { providerId: "malformed", type: "api_key" },
    ]);
  });
  it("failed atomic save and cancellation preserve both memory and disk and close drains mutations", async () => {
    const h = harness();
    await h.store.modify("openai", async () => ({ type: "api_key", key: secret }));
    const raw = h.disk.get("/data/credentials.json");
    h.files.writeAtomic.mockRejectedValueOnce(new Error(secret));
    await expect(
      h.store.modify("openai", async () => ({ type: "api_key", key: "fake-next-private" })),
      // The message names the file problem, not an internal error (U11).
    ).rejects.toMatchObject({ code: "INTERNAL", messageKey: "provider.credentialsUnsaved" });
    expect(await h.store.read("openai")).toEqual({ type: "api_key", key: secret });
    expect(h.disk.get("/data/credentials.json")).toBe(raw);
    const abort = new AbortController();
    abort.abort();
    await expect(h.store.delete("openai", { signal: abort.signal })).rejects.toBeDefined();
    const pending = h.store.modify("openai", async () => ({ type: "api_key", key: "fake-final-private" }));
    await h.store.close();
    await pending;
    await expect(h.store.delete("openai")).rejects.toMatchObject({ code: "DENIED" });
    expect(await h.reload().read("openai")).toEqual({ type: "api_key", key: "fake-final-private" });
  });
});

it("reads the credential file again after a failed read instead of staying unavailable (B6)", async () => {
  const raw = readFileSync(
    new URL("../../../../../tests/fixtures/app-data/credentials.json", import.meta.url),
    "utf8",
  );
  const h = harness();
  h.disk.set("/data/credentials.json", raw);
  h.files.read.mockRejectedValueOnce(Object.assign(new Error("locked"), { code: "EBUSY" }));
  await expect(h.store.list()).rejects.toThrow("locked");
  expect(await h.store.list()).toEqual([
    { providerId: "openai", type: "api_key" },
    { providerId: "chatgpt", type: "oauth" },
  ]);
  expect(await h.store.read("openai")).toEqual({ type: "api_key", key: "synthetic-WP32-key-only" });
});
