import { expect, it, vi } from "vitest";
import * as api from "../index.js";

const result = { provider: "fixture", retrievedAt: "2026-10-30T12:00:00Z", sources: [], truncated: false };
function harness() {
  let config: import("@vera/shared").WebAccessSettings = {
    enabled: true,
    provider: "exa" as const,
    authentication: "anonymous" as "anonymous" | "api-key",
  };
  let key: string | undefined = "private-fixture-key";
  const search = vi.fn().mockResolvedValue(result),
    read = vi.fn().mockResolvedValue(result);
  const getKey = vi.fn(async () => key);
  const create = vi.fn(() => ({ search, read }));
  expect(api.ConfiguredWebProvider).toBeTypeOf("function");
  const provider = new api.ConfiguredWebProvider({ config: () => config, getKey, create });
  return {
    provider,
    search,
    read,
    create,
    getKey,
    set: (patch: Partial<typeof config>) => {
      config = { ...config, ...patch };
    },
    clearKey: () => {
      key = undefined;
    },
  };
}

it("gates both web methods globally and anonymous mode ignores saved keys", async () => {
  const h = harness();
  const signal = new AbortController().signal;
  await h.provider.search({ query: "topic" }, signal);
  expect(h.getKey).not.toHaveBeenCalled();
  expect(h.create).toHaveBeenCalledExactlyOnceWith("exa", undefined, {});
  h.set({ enabled: false });
  await expect(h.provider.search({ query: "blocked" }, signal)).rejects.toThrow(/disabled/i);
  await expect(h.provider.read({ url: "https://example.com" }, signal)).rejects.toThrow(/disabled/i);
  expect(h.create).toHaveBeenCalledTimes(1);
});

it("uses selected stored or draft keys and never silently falls back to anonymous", async () => {
  const h = harness(),
    signal = new AbortController().signal;
  h.set({ authentication: "api-key" });
  await h.provider.search({ query: "topic" }, signal);
  expect(h.create).toHaveBeenLastCalledWith("exa", "private-fixture-key", {});
  await h.provider.test({ provider: "exa", authentication: "api-key", apiKey: "temporary-key" }, signal);
  expect(h.create).toHaveBeenLastCalledWith("exa", "temporary-key", {});
  await h.provider.test({ provider: "exa", authentication: "anonymous" }, signal);
  expect(h.create).toHaveBeenLastCalledWith("exa", undefined, {});
  h.clearKey();
  await expect(h.provider.search({ query: "missing" }, signal)).rejects.toThrow(/key.*required/i);
});

it("revokes active calls and calls still resolving a credential, then permits new authorized work", async () => {
  const h = harness();
  h.search.mockImplementation(
    (_args, signal: AbortSignal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
  );
  const pending = h.provider.search({ query: "pending" }, new AbortController().signal);
  await vi.waitFor(() => expect(h.search).toHaveBeenCalledOnce());
  h.provider.revoke();
  await expect(pending).rejects.toThrow();
  h.search.mockResolvedValue(result);
  h.set({ authentication: "api-key" });
  let release!: (key: string) => void;
  h.getKey.mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const late = h.provider.search({ query: "late" }, new AbortController().signal);
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  h.provider.revoke();
  release("old-key");
  await expect(late).rejects.toThrow();
  expect(h.create).toHaveBeenCalledOnce();
  h.getKey.mockResolvedValue("new-key");
  await h.provider.search({ query: "new" }, new AbortController().signal);
  await h.provider.close();
  await expect(
    h.provider.read({ url: "https://example.com" }, new AbortController().signal),
  ).rejects.toThrow();
});

it("routes only the selected provider and omits or blocks unsupported Brave reads before egress", async () => {
  const h = harness();
  h.set({ provider: "tavily" });
  await h.provider.search({ query: "board" }, new AbortController().signal);
  expect(h.create).toHaveBeenLastCalledWith("tavily", undefined, {});
  expect(h.getKey).not.toHaveBeenCalled();
  h.set({ provider: "brave", authentication: "api-key" });
  await h.provider.search({ query: "board" }, new AbortController().signal);
  expect(h.getKey).toHaveBeenLastCalledWith("brave", expect.any(AbortSignal));
  expect(h.create).toHaveBeenLastCalledWith("brave", "private-fixture-key", {});
  expect(api.unavailableWebTools({ enabled: true, provider: "brave", authentication: "api-key" })).toEqual([
    "web_read",
  ]);
  const calls = h.create.mock.calls.length;
  await expect(h.provider.read({ url: "https://example.com" }, new AbortController().signal)).rejects.toThrow(
    /not support/,
  );
  expect(h.create).toHaveBeenCalledTimes(calls);
});

it("reuses a read page for its next windows until web access settings change (V4)", async () => {
  const page = "https://example.com/rm.pdf";
  const fetch = vi.fn(async () =>
    Response.json({ results: [{ url: page, raw_content: `${"p".repeat(2000)}END` }] }),
  );
  vi.stubGlobal("fetch", fetch);
  try {
    const provider = new api.ConfiguredWebProvider({
      config: () => ({ enabled: true, provider: "tavily", authentication: "anonymous" }),
      getKey: async () => undefined,
    });
    const read = (offset: number) =>
      provider.read({ url: page, maxCharacters: 1000, offset }, new AbortController().signal);
    await read(0);
    await read(1000);
    expect((await read(2000)).sources[0]?.content).toBe("END");
    expect(fetch).toHaveBeenCalledTimes(1);
    provider.revoke();
    await read(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
