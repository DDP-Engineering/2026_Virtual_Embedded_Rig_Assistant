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
export function networkFailureText(text: string): boolean {
  return NETWORK.test(text) || text.trim().toLowerCase() === "terminated";
}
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
export const providerOffline: VeraError = { code: "OFFLINE", messageKey: "errors.providerOffline" };
