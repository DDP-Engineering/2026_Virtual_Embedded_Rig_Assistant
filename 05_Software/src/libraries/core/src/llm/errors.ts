import {
  networkFailure,
  networkFailureText,
  providerOffline,
  providerRetryAfterSchema,
  type QwenCloudPlan,
  type VeraError,
  veraError,
  veraErrorSchema,
} from "@vera/shared";
import { z } from "zod";

export interface ProviderFailure {
  status?: number;
  retryAfter?: string | undefined;
  offline?: boolean;
  context?: boolean;
  requestTooLarge?: boolean;
  openCode?: { operation: "catalog" | "inference"; body?: unknown };
  qwenCloud?: { plan: QwenCloudPlan; operation: "catalog" | "inference"; body?: unknown };
  scoped?: { operation: "catalog" | "inference"; body?: unknown };
  /** Seconds the request waited for response headers before its own timer gave up. */
  timeout?: number;
}
/** A model request that ran out of time; the message names the limit so the user knows what to raise. */
export function timeoutError(milliseconds: number): VeraError {
  return {
    code: "PROVIDER",
    messageKey: "provider.timeout",
    params: { reason: "timeout", seconds: Math.max(1, Math.round(milliseconds / 1000)) },
  };
}

export function providerDiscoveryTimeoutError(milliseconds: number): VeraError {
  return {
    code: "PROVIDER",
    messageKey: "provider.discoveryTimeout",
    params: { seconds: milliseconds / 1000 },
  };
}
function openCodeError(failure: ProviderFailure, raw: string): VeraError | undefined {
  const source = failure.openCode;
  if (!source || failure.status === 401) return undefined;
  const body = source.body;
  const error = body && typeof body === "object" && "error" in body ? body.error : undefined;
  const type = error && typeof error === "object" && "type" in error ? error.type : undefined;
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  const message = error && typeof error === "object" && "message" in error ? error.message : undefined;
  const detail = [type, code, message, typeof error === "string" ? error : raw]
    .filter((item) => typeof item === "string")
    .join(" ");
  if (/AuthError|invalid[_ ]api[_ ]key|invalid (?:or expired )?(?:key|token)|unauthenticated/i.test(detail))
    return { ...veraError("PROVIDER"), messageKey: "provider.auth" };
  if (
    failure.status === 402 ||
    /BalanceError|(?:User|Workspace)?BudgetError|SubscriptionUsageLimitError|insufficient[_ ](?:balance|credit)|(?:monthly limit|spending limit|usage limit|budget(?: limit)?) (?:reached|exceeded|exhausted)/i.test(
      detail,
    )
  )
    return { ...veraError("PROVIDER"), messageKey: "provider.openCodeBudget" };
  if (source.operation === "catalog" && failure.status === 403)
    return { ...veraError("PROVIDER"), messageKey: "provider.openCodeCatalog" };
  if (
    source.operation === "inference" &&
    (failure.status === 403 ||
      failure.status === 404 ||
      /ModelError|SubscriptionError|model_not_found|no active (?:Go )?subscription|model .*not (?:available|supported|allowed)/i.test(
        detail,
      ))
  )
    return { ...veraError("PROVIDER"), messageKey: "provider.openCodePlan" };
  return undefined;
}

const providerErrorFields = z.object({
  code: z.string().nullish(),
  type: z.string().nullish(),
  message: z.string().nullish(),
});
const providerErrorSchema = providerErrorFields.extend({ error: providerErrorFields.nullish() });

export function isProviderSizeRefusal(text: string): boolean {
  return /\b(?:request_too_large|payload_too_large|image_too_large|image_file_too_large|too_many_images)\b|\b(?:(?:request(?: body)?|payload|image(?: file)?) (?:is )?too large|too many images|maximum number of images)\b/i.test(
    text,
  );
}
const qwenCloudModelAccessCodes = new Set([
  "access_denied",
  "accessdenied",
  "accessdenied.unpurchased",
  "model.accessdenied",
  "app.accessdenied",
  "workspace.accessdenied",
  "endpoint.accessdenied",
]);

function qwenCloudError(failure: ProviderFailure): VeraError | undefined {
  const source = failure.qwenCloud;
  if (!source) return;
  if (failure.status === 401) return { ...veraError("PROVIDER"), messageKey: "provider.qwenCloudAuth" };
  const parsed = providerErrorSchema.safeParse(source.body).data;
  const code = (parsed?.error?.code ?? parsed?.code ?? parsed?.error?.type ?? parsed?.type)?.toLowerCase();
  const message = parsed?.error?.message ?? parsed?.message ?? "";
  if (
    source.plan === "token-plan" &&
    failure.status === 429 &&
    (code === "insufficient_quota" || /^your token-plan quota has been exhausted[.!]?$/i.test(message))
  )
    return { ...veraError("PROVIDER"), messageKey: "provider.qwenCloudQuota" };
  if (
    source.operation === "inference" &&
    (failure.status === 404 ||
      (failure.status === 403 && code !== undefined && qwenCloudModelAccessCodes.has(code)) ||
      (failure.status === 400 &&
        (code === "invalid_parameter_error" || code === "invalidparameter") &&
        /^(?:the product is not activated\b|model not exist[.!]?\s*$)/i.test(message)))
  )
    return { ...veraError("PROVIDER"), messageKey: "provider.qwenCloudModel" };
  if (failure.status === 403) return { ...veraError("PROVIDER"), messageKey: "provider.qwenCloudAuth" };
}

/**
 * Provider wordings for a request larger than the model's context, one list for every check.
 * llama.cpp (LM Studio, Ollama): "exceeds the available context size"; Anthropic: "prompt is too long".
 */
export const contextOverflow =
  /context[_ -]?(length|window)|maximum context|too many tokens|token limit|range of input length|exceeds the available context size|prompt is too long/i;

function scopedProviderError(failure: ProviderFailure): VeraError | undefined {
  const source = failure.scoped;
  if (!source) return;
  const parsed = providerErrorSchema.safeParse(source.body).data;
  const code = (parsed?.error?.code ?? parsed?.code ?? parsed?.error?.type ?? parsed?.type)?.toLowerCase();
  const message = parsed?.error?.message ?? parsed?.message ?? "";
  if (failure.status === 404 && code === "workspacenotfound")
    return { ...veraError("PROVIDER"), messageKey: "provider.workspaceUnavailable" };
  if (
    source.operation === "inference" &&
    (failure.status === 404 ||
      code === "modelnotfound" ||
      code === "model_not_found" ||
      code === "model_not_supported" ||
      code === "accessdenied.unpurchased" ||
      code === "model.accessdenied" ||
      (failure.status === 400 &&
        /^(?:the product is not activated\b|model\b.*(?:not exist|not found|not supported|not available))/i.test(
          message,
        )))
  )
    return { ...veraError("PROVIDER"), messageKey: "provider.scopedModelUnavailable" };
  if (failure.status === 401 || failure.status === 403)
    return { ...veraError("PROVIDER"), messageKey: "provider.serviceBindingAuth" };
  if (contextOverflow.test(message)) return { ...veraError("PROVIDER"), messageKey: "provider.context" };
}

/**
 * Refusals whose raw JSON told the user nothing (U20): a local server (LM Studio, llama.cpp, Ollama)
 * without the model, with none loaded or still loading it, and an account out of quota or credit.
 */
function plainProviderError({ status, qwenCloud }: ProviderFailure, raw: string): string | undefined {
  if (/\bno models? (?:is |are )?loaded\b/i.test(raw)) return "provider.noModelLoaded";
  if (status === 503 && /\bloading model\b/i.test(raw)) return "provider.modelLoading";
  if (status === 404 && /\bmodel_not_found\b|\bmodel\b.*\b(?:not found|does not exist)\b/is.test(raw))
    return "provider.modelNotFound";
  // A QwenCloud plan other than the Token Plan sends this code for a request rate limit.
  if (!qwenCloud && /\binsufficient_quota\b|exceeded your current quota/i.test(raw)) return "provider.quota";
}
export function mapProviderError(
  error: unknown,
  scrub: (text: string) => string,
  endpoint: string,
  failure: ProviderFailure = {},
): VeraError {
  const structured = veraErrorSchema.safeParse(error);
  if (structured.success) {
    const params = structured.data.params;
    return {
      ...structured.data,
      messageKey:
        scrub(structured.data.messageKey) === structured.data.messageKey
          ? structured.data.messageKey
          : `errors.${structured.data.code}`,
      ...(params
        ? {
            params: Object.fromEntries(
              Object.entries(params).map(([k, v]) => [scrub(k), typeof v === "string" ? scrub(v) : v]),
            ),
          }
        : {}),
    };
  }
  if (failure.timeout !== undefined) return timeoutError(failure.timeout * 1000);
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (
    failure.status === 413 ||
    ((failure.status === undefined || failure.status === 400 || failure.status === 422) &&
      (failure.requestTooLarge || isProviderSizeRefusal(raw)))
  )
    return {
      code: "PROVIDER",
      messageKey: "provider.requestTooLarge",
      params: { reason: "request_too_large" },
    };
  const message = scrub(raw);
  const scopedError = scopedProviderError(failure);
  if (scopedError) return scopedError;
  const qwenCloud = qwenCloudError(failure);
  if (qwenCloud) return qwenCloud;
  // A stream error event carries only the library's message, so the text is matched as well as the error.
  if (failure.offline || networkFailureText(raw) || /connection error/i.test(raw))
    return { code: "OFFLINE", messageKey: "errors.OFFLINE", params: { endpoint: scrub(endpoint) } };
  // A network failure wrapped by the model library (an OAuth refresh) names no endpoint of its own.
  if (networkFailure(error))
    return endpoint
      ? { code: "OFFLINE", messageKey: "errors.OFFLINE", params: { endpoint: scrub(endpoint) } }
      : providerOffline;
  const openCode = openCodeError(failure, raw);
  if (openCode) return openCode;
  const plain = plainProviderError(failure, raw);
  if (plain) return { code: "PROVIDER", messageKey: plain, params: { endpoint: scrub(endpoint) } };
  const reason =
    failure.status === 401 || failure.status === 403
      ? "auth"
      : failure.status === 429
        ? "rate_limit"
        : failure.context || contextOverflow.test(raw)
          ? "context"
          : "provider";
  const messageKey =
    reason === "auth"
      ? "provider.auth"
      : reason === "rate_limit"
        ? "provider.rateLimit"
        : reason === "context"
          ? "provider.context"
          : "provider.failure";
  const retryAfter =
    reason === "rate_limit" && failure.retryAfter
      ? providerRetryAfterSchema.safeParse(scrub(failure.retryAfter)).data
      : undefined;
  return {
    code: "PROVIDER",
    messageKey,
    params: {
      reason,
      message,
      endpoint: scrub(endpoint),
      ...(retryAfter ? { retryAfter } : {}),
    },
  };
}
