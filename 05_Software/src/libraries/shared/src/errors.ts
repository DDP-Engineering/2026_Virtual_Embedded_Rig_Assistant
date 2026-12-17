import { z } from "zod";
export const providerRetryAfterSchema = z
  .string()
  .max(64)
  .regex(/^(?:\d+|[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT)$/);
export const veraErrorSchema = z.strictObject({
  code: z.enum([
    "INVALID",
    "NOT_FOUND",
    "CONFLICT",
    "BUSY",
    /** The Concurrent turns limit is reached; params.limit names it (REQ-FUNC-52e97b95). */
    "TURN_LIMIT",
    "DENIED",
    "CONTEXT_LIMIT",
    "IMAGE_FORMAT",
    "IMAGE_TOO_LARGE",
    "PROVIDER",
    "OFFLINE",
    "INTERNAL",
  ]),
  messageKey: z.string().min(1),
  params: z.record(z.string(), z.union([z.string(), z.number().finite()])).optional(),
});
export type VeraError = z.infer<typeof veraErrorSchema>;
export const veraError = (code: VeraError["code"]): VeraError => ({ code, messageKey: `errors.${code}` });
const NETWORK =
  /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_SOCKET|other side closed|socket hang up|fetch failed|network error/i;
/**
 * Whether an error message names a failed network connection. A connection that closes while a response
 * body is read reaches a model library as fetch's bare "terminated"; only the whole message counts, since
 * the word alone is common. Libraries often keep just this text, so it is all a caller may have.
 */
export function networkFailureText(text: string): boolean {
  return NETWORK.test(text) || text.trim().toLowerCase() === "terminated";
}
/**
 * Whether an error, or one of its causes, is a failed network connection: a library may wrap "fetch failed"
 * (an OAuth token refresh, a model list) in its own error, which would otherwise read as an internal failure.
 */
export function networkFailure(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current; depth++) {
    const { message, code, cause } = current as { message?: unknown; code?: unknown; cause?: unknown };
    if (
      (typeof message === "string" && networkFailureText(message)) ||
      (typeof code === "string" && NETWORK.test(code))
    )
      return true;
    current = cause;
  }
  return false;
}
/** The model provider is unreachable; Retry once the connection is back. */
export const providerOffline: VeraError = { code: "OFFLINE", messageKey: "errors.providerOffline" };
