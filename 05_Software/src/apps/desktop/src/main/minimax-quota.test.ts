import { channels } from "@vera/shared";
import { afterEach, expect, test, vi } from "vitest";
import { providerSettingsHarness } from "./provider-settings.test-support.js";

const plan = {
  name: "MiniMax plan fixture",
  baseUrl: "https://api.minimax.io/anthropic",
  model: "MiniMax-M3.1-Flash",
  preset: { id: "minimax-m-plan", binding: "international" },
};
const observationId = "e6a4c852-e75c-431c-b6ad-4812fed19cfa";
const fixture = "quota-test-only";
const key = `sk-cp-${fixture}-credential`;
const nextKey = `sk-cp-${fixture}-replacement`;
const fiveHourReset = 1_800_000_000_000;
const weeklyReset = 1_800_400_000_000;
const general = {
  model_name: "general",
  current_interval_used_percent: "8%",
  current_interval_status: 1,
  end_time: fiveHourReset,
  current_weekly_used_percent: "100%",
  current_weekly_status: 2,
  weekly_end_time: weeklyReset,
};
const success = {
  status: "loaded",
  fiveHour: { status: "active", usedPercent: 8, resetsAt: fiveHourReset },
  weekly: { status: "exhausted", usedPercent: 100, resetsAt: weeklyReset },
};
const failed = { status: "failed" };
const reply = (fields: Record<string, unknown> = {}) =>
  Response.json({
    base_resp: { status_code: 0, status_msg: key },
    model_remains: [
      { ...general, model_name: "not-general", current_interval_used_percent: "90%" },
      { ...general, ...fields },
    ],
  });

async function setup() {
  const h = providerSettingsHarness();
  await h.settings.load();
  await h.service.save({ provider: "custom", config: plan, apiKey: key });
  const id = (await h.service.list()).custom[0]!.id;
  return { ...h, id };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("uses only the saved international plan on the fixed route and returns only the general quota windows", async () => {
  const { service, id } = await setup();
  await service.save({
    provider: "custom",
    config: { ...plan, name: "Pay as you go", preset: { ...plan.preset, id: "minimax-api" } },
    apiKey: `sk-api-${fixture}-credential`,
  });
  const apiId = (await service.list()).custom.find(({ name }) => name === "Pay as you go")!.id;
  const fetcher = vi.fn(async () => reply());
  vi.stubGlobal("fetch", fetcher);
  expect(await service.miniMaxQuota(apiId, observationId)).toEqual(failed);
  expect(await service.miniMaxQuota("custom:does-not-exist", observationId)).toEqual(failed);
  expect(fetcher).not.toHaveBeenCalled();
  const result = await service.miniMaxQuota(id, observationId);
  expect(result).toEqual(success);
  const { request, response } = channels["providers.minimaxQuota"];
  expect(request.safeParse({ id, observationId, apiKey: key }).success).toBe(false);
  expect(request.safeParse({ id: "openai", observationId }).success).toBe(false);
  expect(request.safeParse({ id }).success).toBe(false);
  expect(request.safeParse({ id, observationId }).success).toBe(true);
  expect(response.safeParse(result).success).toBe(true);
  expect(response.safeParse({ ...result, raw: key }).success).toBe(false);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    "https://api.minimax.io/backend/account/token_plan/remains_percent",
    expect.objectContaining({
      method: "GET",
      redirect: "error",
      headers: { Authorization: `Bearer ${key}` },
    }),
  );
});

test("keeps no limit, unknown status, missing and malformed fields distinct from numeric zero", async () => {
  const { service, id } = await setup();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      reply({
        current_interval_status: 3,
        current_weekly_used_percent: undefined,
        weekly_end_time: "1800000000000",
      }),
    )
    .mockResolvedValueOnce(
      reply({ current_interval_status: 99, current_weekly_used_percent: "0%", weekly_end_time: -1 }),
    )
    .mockResolvedValueOnce(
      reply({ current_interval_used_percent: "101%", current_weekly_used_percent: "8.5%" }),
    );
  vi.stubGlobal("fetch", fetcher);
  expect(await service.miniMaxQuota(id, observationId)).toEqual({
    status: "loaded",
    fiveHour: { status: "unlimited" },
    weekly: { status: "exhausted", usedPercent: null, resetsAt: null },
  });
  expect(await service.miniMaxQuota(id, observationId)).toEqual({
    status: "loaded",
    fiveHour: { status: "unavailable" },
    weekly: { status: "exhausted", usedPercent: 0, resetsAt: null },
  });
  expect(await service.miniMaxQuota(id, observationId)).toEqual({
    status: "loaded",
    fiveHour: { status: "active", usedPercent: null, resetsAt: fiveHourReset },
    weekly: { status: "exhausted", usedPercent: 8.5, resetsAt: weeklyReset },
  });
});

test("returns a generic failure on transport, redirects, provider status or malformed envelopes", async () => {
  const { service, id } = await setup();
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error(key))
    .mockResolvedValueOnce(new Response(key, { status: 401 }))
    .mockResolvedValueOnce(Response.redirect("https://example.test/"))
    .mockResolvedValueOnce(new Response("{"))
    .mockResolvedValueOnce(
      Response.json({ base_resp: { status_code: 7, status_msg: key }, model_remains: [general] }),
    )
    .mockResolvedValueOnce(Response.json({ base_resp: { status_code: "0" }, model_remains: [general] }))
    .mockResolvedValueOnce(Response.json({ base_resp: { status_code: 0 }, model_remains: [] }))
    .mockResolvedValueOnce(
      Response.json({ base_resp: { status_code: 0 }, model_remains: [general, general] }),
    );
  vi.stubGlobal("fetch", fetcher);
  for (let i = 0; i < 8; i++) expect(await service.miniMaxQuota(id, observationId)).toEqual(failed);
});

test("bounds a hanging response body, shares overlapping reads and can retry", async () => {
  const { service, id } = await setup();
  const started = deferred<void>();
  const cancel = vi.fn();
  const fetcher = vi.fn(() => {
    started.resolve();
    return Promise.resolve(new Response(new ReadableStream({ cancel })));
  });
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetcher);
  const first = service.miniMaxQuota(id, observationId);
  const second = service.miniMaxQuota(id, observationId);
  await started.promise;
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await Promise.all([first, second])).toEqual([failed, failed]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledOnce();
  fetcher.mockResolvedValueOnce(reply());
  expect(await service.miniMaxQuota(id, observationId)).toEqual(success);
});

test("discards a pending response after credential replacement and starts the fresh read without overlap", async () => {
  const { service, id } = await setup();
  const pending = deferred<Response>();
  const started = deferred<void>();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementationOnce(() => {
      started.resolve();
      return pending.promise;
    })
    .mockResolvedValueOnce(reply());
  vi.stubGlobal("fetch", fetcher);
  const first = service.miniMaxQuota(id, observationId);
  await started.promise;
  await service.save({ provider: "custom", id, config: plan, apiKey: nextKey });
  const next = service.miniMaxQuota(id, observationId);
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(fetcher).toHaveBeenCalledTimes(1);
  pending.resolve(reply({ current_interval_used_percent: "99%" }));
  expect(await first).toEqual(failed);
  expect(await next).toEqual(success);
  expect(fetcher.mock.calls.map(([, options]) => new Headers(options?.headers).get("authorization"))).toEqual(
    [`Bearer ${key}`, `Bearer ${nextKey}`],
  );
});

test("refuses to publish pending quota after a saved key is cleared", async () => {
  const { service, id } = await setup();
  const pending = deferred<Response>();
  const started = deferred<void>();
  const fetcher = vi.fn(() => {
    started.resolve();
    return pending.promise;
  });
  vi.stubGlobal("fetch", fetcher);
  const first = service.miniMaxQuota(id, observationId);
  await started.promise;
  await service.save({ provider: "custom", id, config: plan, apiKey: "" });
  pending.resolve(reply());
  expect(await first).toEqual(failed);
  expect(await service.miniMaxQuota(id, observationId)).toEqual(failed);
  expect(fetcher).toHaveBeenCalledOnce();
});

test("three pending dialog observations of one connection get distinct reads in order without overlap", async () => {
  const { service, id } = await setup();
  const firstReply = deferred<Response>();
  const secondReply = deferred<Response>();
  const firstStarted = deferred<void>();
  const secondStarted = deferred<void>();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementationOnce(() => {
      firstStarted.resolve();
      return firstReply.promise;
    })
    .mockImplementationOnce(() => {
      secondStarted.resolve();
      return secondReply.promise;
    })
    .mockResolvedValueOnce(reply());
  vi.stubGlobal("fetch", fetcher);
  const first = service.miniMaxQuota(id, observationId);
  await firstStarted.promise;
  const nextId = "a8c84140-17ea-4ec3-9836-586cc23656f4";
  const second = service.miniMaxQuota(id, nextId);
  const third = service.miniMaxQuota(id, "9e25ed6c-9667-4ab8-9d6d-691684535ef3");
  const duplicate = service.miniMaxQuota(id, nextId);
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(fetcher).toHaveBeenCalledOnce();
  firstReply.resolve(reply({ current_interval_used_percent: "99%" }));
  expect(await first).toMatchObject({ fiveHour: { usedPercent: 99 } });
  await secondStarted.promise;
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(fetcher).toHaveBeenCalledTimes(2);
  secondReply.resolve(reply({ current_interval_used_percent: "70%" }));
  expect(await second).toMatchObject({ fiveHour: { usedPercent: 70 } });
  expect(await duplicate).toEqual(await second);
  expect(await third).toEqual(success);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test("aborts a fetch still waiting for headers and permits retry", async () => {
  const { service, id } = await setup();
  const started = deferred<AbortSignal>();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) throw new Error("Missing fetch deadline");
          signal.addEventListener("abort", () => reject(new Error(key)), { once: true });
          started.resolve(signal);
        }),
    )
    .mockResolvedValueOnce(reply());
  vi.stubGlobal("fetch", fetcher);
  vi.useFakeTimers();
  const pending = service.miniMaxQuota(id, observationId);
  const signal = await started.promise;
  expect(signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(signal.aborted).toBe(true);
  expect(await pending).toEqual(failed);
  expect(await service.miniMaxQuota(id, observationId)).toEqual(success);
});

test("refuses an oversized body even when it contains valid quota data, then allows retry", async () => {
  const { service, id } = await setup();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply({ extra: "x".repeat(256 * 1024) }))
    .mockResolvedValueOnce(reply());
  vi.stubGlobal("fetch", fetcher);
  expect(await service.miniMaxQuota(id, observationId)).toEqual(failed);
  expect(await service.miniMaxQuota(id, observationId)).toEqual(success);
});
