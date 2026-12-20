// REQ-SEC-e7d03547
import type { Credential } from "../ports.js";

export interface SanitizerOptions {
  /** Secrets VERA stores (provider keys, plugin credentials), replaced wherever they occur. */
  secrets: Iterable<string>;
  /** Folders replaced by a placeholder, the longest first: the workbench, the user's home, application data. */
  folders: readonly { path: string; name: string }[];
  /** Windows paths compare without case. */
  windows?: boolean;
}

/** Values that look like credentials whatever their source: bearer tokens and well-known key formats. */
const SHAPED: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /(?<=:\/\/)[^/\s:@]+:[^/\s@]+(?=@)/g,
  /(?<=\b(?:Set-)?Cookie:\s*)\S[^\r\n]*/gi,
  /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g,
  /\b(?:sk|pk|rk)-(?:[A-Za-z0-9]+-)?[A-Za-z0-9_-]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{16,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];
/** `password=...`, `"api_key": "..."`, `--token ...`: the name stays, the value goes. */
const NAMED =
  /((?:^|[^A-Za-z0-9])(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret|auth)["']?\s*(?:[:=]|\s)\s*["']?)([^\s"',;&]{4,})/gi;

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Published OAuth permission names: not secrets, and replacing "profile" or "email" would garble the text. */
const publicScopes = new Set([
  "openid",
  "profile",
  "email",
  "offline_access",
  "resource.invoke",
  "chatgpt.tokens.use.direct",
]);
const identifierFields = new Set(["type", "username", "user", "id"]);
/** A shorter stored value, such as a numeric PIN or "admin", would replace ordinary words and numbers. */
const STORED_SECRET_MIN_LENGTH = 16;

/**
 * The secret values of a stored credential, for the sanitizer: every string field of at least 16 characters
 * except the credential type, the identifier fields (username, user, id) and the published OAuth scope names.
 */
export function credentialSecretValues(value: Credential): string[] {
  const found: string[] = [];
  const walk = (item: unknown): void => {
    if (typeof item === "string") {
      if (item.length >= STORED_SECRET_MIN_LENGTH) found.push(item);
    } else if (Array.isArray(item)) item.forEach(walk);
    else if (item && typeof item === "object")
      for (const [key, field] of Object.entries(item)) if (!identifierFields.has(key)) walk(field);
  };
  const fields: Record<string, unknown> = { ...value };
  if (value.type === "oauth" && Array.isArray(fields.scopes))
    fields.scopes = fields.scopes.filter((scope) => typeof scope !== "string" || !publicScopes.has(scope));
  walk(fields);
  return found;
}

/**
 * Text cleaning for a diagnostic export: known secrets, credential-shaped values and private folder paths
 * are replaced. `masked` tells whether anything was replaced, so the manifest can count it.
 */
export function createSanitizer(options: SanitizerOptions) {
  // Longest first, each also in its JSON-escaped form, so a secret inside another is not left half replaced.
  const secrets = [
    ...new Set(
      [...options.secrets]
        .filter((secret) => secret.length >= 4)
        .flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)]),
    ),
  ].sort((a, b) => b.length - a.length);
  const folders = options.folders
    .filter((folder) => folder.path.length > 3)
    .flatMap((folder) => {
      const variants = new Set([
        folder.path,
        folder.path.replaceAll("\\", "/"),
        folder.path.replaceAll("/", "\\"),
      ]);
      // JSON text doubles each backslash.
      for (const variant of [...variants]) variants.add(variant.replaceAll("\\", "\\\\"));
      return [...variants].map((variant) => ({ variant, name: folder.name }));
    })
    .sort((a, b) => b.variant.length - a.variant.length)
    .map(({ variant, name }) => ({
      pattern: new RegExp(literal(variant), options.windows ? "gi" : "g"),
      name,
    }));
  return {
    text(input: string): { text: string; masked: boolean } {
      let text = input;
      for (const secret of secrets) text = text.replaceAll(secret, "[REDACTED]");
      for (const pattern of SHAPED)
        text = text.replace(pattern, (_match, scheme?: string) =>
          scheme && /^(Bearer|Basic)$/.test(scheme) ? `${scheme} [REDACTED]` : "[REDACTED]",
        );
      text = text.replace(NAMED, (_match, name: string) => `${name}[REDACTED]`);
      const masked = text !== input;
      for (const folder of folders) text = text.replace(folder.pattern, folder.name);
      return { text, masked };
    },
  };
}
export type Sanitizer = ReturnType<typeof createSanitizer>;
