import { readProviderJson } from "@vera/core";
import { type MiniMaxQuotaResult, miniMaxResetTimeSchema, miniMaxUsedPercentSchema } from "@vera/shared";
import { z } from "zod";

const quotaUrl = "https://api.minimax.io/backend/account/token_plan/remains_percent";
const quotaTimeoutMs = 10_000;
const quotaMaxBytes = 256 * 1024;
const providerResponse = z.object({
  base_resp: z.object({ status_code: z.literal(0) }),
  model_remains: z.array(z.unknown()),
});
const generalPool = z.object({
  model_name: z.literal("general"),
  current_interval_used_percent: z.unknown().optional(),
  current_interval_status: z.unknown().optional(),
  end_time: z.unknown().optional(),
  current_weekly_used_percent: z.unknown().optional(),
  current_weekly_status: z.unknown().optional(),
  weekly_end_time: z.unknown().optional(),
});

type QuotaWindow = Extract<MiniMaxQuotaResult, { status: "loaded" }>["fiveHour"];

function windowQuota(status: unknown, used: unknown, reset: unknown): QuotaWindow {
  if (status === 3) return { status: "unlimited" };
  if (status !== 1 && status !== 2) return { status: "unavailable" };
  const percent =
    typeof used === "string" && /^\d{1,3}(?:\.\d+)?%$/.test(used) ? Number(used.slice(0, -1)) : undefined;
  return {
    status: status === 1 ? "active" : "exhausted",
    usedPercent: miniMaxUsedPercentSchema.safeParse(percent).data ?? null,
    resetsAt: miniMaxResetTimeSchema.safeParse(reset).data ?? null,
  };
}

/** Read only the normalized general-pool windows; never surface authenticated response text. */
export async function fetchMiniMaxQuota(key: string): Promise<MiniMaxQuotaResult> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), quotaTimeoutMs);
  try {
    const response = await fetch(quotaUrl, {
      method: "GET",
      redirect: "error",
      headers: { Authorization: `Bearer ${key}` },
      signal: deadline.signal,
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return { status: "failed" };
    }
    const { model_remains } = providerResponse.parse(
      await readProviderJson(response, deadline.signal, quotaMaxBytes),
    );
    const pools = model_remains.flatMap((row) => {
      const parsed = generalPool.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
    const pool = pools[0];
    if (!pool || pools.length !== 1) return { status: "failed" };
    return {
      status: "loaded",
      fiveHour: windowQuota(pool.current_interval_status, pool.current_interval_used_percent, pool.end_time),
      weekly: windowQuota(pool.current_weekly_status, pool.current_weekly_used_percent, pool.weekly_end_time),
    };
  } catch {
    return { status: "failed" };
  } finally {
    clearTimeout(timer);
  }
}
