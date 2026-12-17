import type { Credential } from "../ports.js";

/**
 * The shortest value registered as a secret. A shorter value is an ordinary word ("ollama", "public",
 * "lm-studio"), not a generated key: masking it would hide it in every text and refuse every name that
 * contains it. The desktop credential store and the CLI logger apply the same bound.
 */
export const SECRET_MIN_LENGTH = 16;

/** The sorted tokens of a secret set. The stores only add secrets, so a new size means a new secret. */
const cache = new WeakMap<Set<string>, { size: number; tokens: string[] }>();

function tokensOf(secrets: Iterable<string>): string[] {
  return [
    ...new Set(
      [...secrets].filter(Boolean).flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)]),
    ),
  ].sort((a, b) => b.length - a.length);
}

/** Strip known secrets from provider diagnostics before persistence or transport. */
export function scrub(text: string, secrets: Iterable<string>): string {
  let tokens: string[];
  if (secrets instanceof Set) {
    let cached = cache.get(secrets);
    if (cached?.size !== secrets.size) {
      cached = { size: secrets.size, tokens: tokensOf(secrets) };
      cache.set(secrets, cached);
    }
    tokens = cached.tokens;
  } else tokens = tokensOf(secrets);
  for (const token of tokens) text = text.replaceAll(token, "[REDACTED]");
  return text;
}

/** Register credential fields for redaction, including provider-specific OAuth metadata. */
export function registerCredentialSecrets(value: Credential, register: (value: string) => void) {
  const identifierFields = new Set(["username", "user", "id"]);
  const walk = (item: unknown): void => {
    if (typeof item === "string") register(item);
    else if (Array.isArray(item)) item.forEach(walk);
    else if (item && typeof item === "object")
      for (const [key, field] of Object.entries(item)) if (!identifierFields.has(key)) walk(field);
  };
  const { type: _type, ...rest } = value;
  const fields: Record<string, unknown> = rest;
  // These published OAuth permission names are not credentials. Registering "profile" or
  // "email" would redact ordinary protocol/tool keys. Unknown scopes and all other metadata
  // retain conservative scrubbing, including extension tokens.
  if (value.type === "oauth" && Array.isArray(fields.scopes)) {
    const publicScopes = new Set([
      "openid",
      "profile",
      "email",
      "offline_access",
      "resource.invoke",
      "chatgpt.tokens.use.direct",
    ]);
    fields.scopes = fields.scopes.filter((scope) => typeof scope !== "string" || !publicScopes.has(scope));
  }
  walk(fields);
}
