import {
  type OpenAiRateLimitGroup,
  type OpenAiRateLimitsSnapshot,
  openAiRateLimitsSchema,
} from "@vera/shared";

function count(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : undefined;
}

function reset(value: string | null, observedAt: number): number | undefined {
  if (!value) return undefined;
  const units = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)(?:\.(\d{1,3}))?s)?(?:(\d+)ms)?$/.exec(value);
  if (!units) return undefined;
  const [, days, hours, minutes, seconds, fraction, millis] = units;
  if (fraction !== undefined && millis !== undefined) return undefined;
  const elapsed =
    Number(days ?? 0) * 86_400_000 +
    Number(hours ?? 0) * 3_600_000 +
    Number(minutes ?? 0) * 60_000 +
    Number(seconds ?? 0) * 1000 +
    Number(fraction?.padEnd(3, "0") ?? millis ?? 0);
  const at = observedAt + elapsed;
  return Number.isSafeInteger(elapsed) && Number.isSafeInteger(at) && at <= 8_640_000_000_000_000
    ? at
    : undefined;
}

function group(headers: Headers, kind: string, observedAt: number): OpenAiRateLimitGroup | undefined {
  const limit = count(headers.get(`x-ratelimit-limit-${kind}`));
  const remaining = count(headers.get(`x-ratelimit-remaining-${kind}`));
  const resetsAt = reset(headers.get(`x-ratelimit-reset-${kind}`), observedAt);
  if (limit === undefined && remaining === undefined && resetsAt === undefined) return undefined;
  return {
    ...(limit === undefined ? {} : { limit }),
    ...(remaining === undefined ? {} : { remaining }),
    ...(resetsAt === undefined ? {} : { resetsAt }),
  };
}

/** Retains only normalized native inference observations for the active credential. */
export class OpenAiRateLimits {
  private readonly models = new Map<string, { snapshot: OpenAiRateLimitsSnapshot | null }>();
  private suspended = false;

  constructor(private readonly changed: (modelRef?: string) => void) {}

  read(modelRef: string): OpenAiRateLimitsSnapshot | null {
    return this.models.get(modelRef)?.snapshot ?? null;
  }

  begin(modelRef: string): ((headers: Headers, observedAt: number) => void) | undefined {
    if (this.suspended) return undefined;
    const entry = { snapshot: this.read(modelRef) };
    this.models.set(modelRef, entry);
    return (headers, observedAt) => {
      if (this.models.get(modelRef) !== entry) return;
      const requests = group(headers, "requests", observedAt);
      const tokens = group(headers, "tokens", observedAt);
      const projectTokens = group(headers, "project-tokens", observedAt);
      const result = openAiRateLimitsSchema.safeParse({
        observedAt,
        ...(requests && { requests }),
        ...(tokens && { tokens }),
        ...(projectTokens && { projectTokens }),
      });
      const snapshot = result.success ? result.data : null;
      const notify = snapshot !== null || entry.snapshot !== null;
      entry.snapshot = snapshot;
      if (notify) this.changed(modelRef);
    };
  }

  /** Called inside the serialized provider settings transaction. */
  suspendForCredentialChange(): () => void {
    this.suspended = true;
    this.models.clear();
    this.changed();
    return () => {
      this.suspended = false;
    };
  }
}
