import type { Credential } from "../ports.js";

export interface SanitizerOptions {
  secrets: Iterable<string>;
  folders: readonly { path: string; name: string }[];
  windows?: boolean;
}

// low_pass, high_pass, band_pass and tests_pass with a number are a filter or a count.
const PASS = String.raw`(?<=[_-])(?!(?<=\b(?:low|high|band|tests)[_-])pass\W{1,4}\d+\s?[a-z]{0,3}\b)pass`;
const NAMES = `(?:password|passwd|passphrase|pwd|${PASS}|secret|token|(?:api|access|account|encryption|private|secret|signing)[ _-]?key|(?<![A-Za-z0-9])auth)`;
const ASSIGN = String.raw`\\*["']?\]?\s*(?:=>|:=|[:=])\s*`;
const OPTION = String.raw`(?<![\w-])--?[\w-]{0,32}?(?:${NAMES}|authorization)[ \t]+(?!--)`;
const NAMED = `(?:${NAMES}${ASSIGN}|${OPTION})`;
const SCHEME = String.raw`(?:bearer|basic|digest|token|api-?key|negotiate|ntlm)\s+`;
const QUOTE = String.raw`(?:\\*["'])?`;
const VALUE = String.raw`[^\s"',;&]{4,}`;
const NAME_AS_VALUE = String.raw`[\w-]{0,32}?${NAMES}(?:${ASSIGN}|[ \t]+)${QUOTE}`;
const QUOTED = String.raw`\\*(?:"[^"\r\n]*"?|'[^'\r\n]*'?)`;
const PARAMETER = String.raw`[\w-]+=(?:${QUOTED}|[^\s"',]+)`;
/** What follows the scheme of an unquoted authorization header: name=value pairs, a string or one token. */
const CREDENTIAL = String.raw`(?:${PARAMETER}(?:\s*,\s*${PARAMETER})*|${QUOTED}|[^\s"',]{4,})`;

/** Applied in this order. Each must take linear time: the input is up to 64 KiB of any program's output. */
const RULES: readonly (readonly [RegExp, string])[] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[REDACTED]"],
  [/(?<=:\/\/)[^/\s:@]*:[^/\s@]+(?=@)/g, "[REDACTED]"],
  [/(\b(?:Set-)?Cookie:\s*)\S[^\r\n]*/gi, "$1[REDACTED]"],
  // A quoted value ends at the same quote. JSON inside JSON writes it as \", and a quote in that value as \\\".
  [
    new RegExp(
      String.raw`((?:${NAMED}|authorization${ASSIGN})(\\*["'])(?:${SCHEME})?)(?:(?!\2)(?:\\{3}["']|\\.|[^\r\n])){4,}`,
      "gi",
    ),
    "$1[REDACTED]",
  ],
  [/\b(Bearer|Basic(?=\s+[a-z+/]*[A-Z0-9]))\s+[A-Za-z0-9._~+/=-]{8,}/g, "$1 [REDACTED]"],
  [/\b(?:sk|pk|rk)-(?:[A-Za-z0-9]+-)?[A-Za-z0-9_-]{16,}\b/g, "[REDACTED]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[REDACTED]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "[REDACTED]"],
  [/\bglpat-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED]"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED]"],
  [/(?<![\w-])eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED]"],
  // A value that reads as a name goes with the word after it, as in "auth: bearer token abc123".
  [new RegExp(`(${NAMED}(?:${SCHEME}${QUOTE})?)(?:${NAME_AS_VALUE}){0,3}${VALUE}`, "gi"), "$1[REDACTED]"],
  // In prose only a value with a digit is taken for a secret: "token limit was exceeded" keeps its words.
  [
    new RegExp(String.raw`((?<![A-Za-z0-9])${NAMES}[ \t]+${QUOTE})(?=[^\s"',;&]*\d)${VALUE}`, "gi"),
    "$1[REDACTED]",
  ],
  // Last: they replace words that the rules above need as names, as in "authorization: invalid token abc123".
  [new RegExp(`(authorization${ASSIGN}${SCHEME})${CREDENTIAL}`, "gi"), "$1[REDACTED]"],
  // The first word can be another scheme or the secret itself, so it is replaced with the word after it.
  [
    new RegExp(
      String.raw`(authorization(?!${ASSIGN}(?:\\*["']|${SCHEME}))${ASSIGN})(?:[^\s"',=]+[ \t]+)?${CREDENTIAL}`,
      "gi",
    ),
    "$1[REDACTED]",
  ],
];

/** A curl command with its continued lines (\ in sh, ` in PowerShell, ^ in Cmd). */
const CURL = /\bcurl\b(?:[\\`^]\r?\n|[^\r\n])*/gi;
/** The user option and the shell word after it, which can join quoted and plain parts. */
const CURL_USER =
  /(\s(?:-[A-Za-z]{0,8}?u|--(?:proxy-)?user)(?:(?:[\\`^]\r?\n|\s)+|=)?)((?:\\{1,4}"[^"\r\n]*"|"(?:\\.|[^"\\])*"?|'[^']*'?|\\.|[^\s"'\\])+)/gi;
const maskCurl = (command: string) =>
  command.replace(CURL_USER, (all, option: string, user: string) =>
    user.includes(":") ? `${option}[REDACTED]` : all,
  );

/** Replaces what can be the rest of a secret at the start of a text whose beginning was not read. */
export const maskCutStart = (text: string) =>
  text.replace(/^(?:(?!-----BEGIN )[\s\S])*?-----END [A-Z ]*PRIVATE KEY-----|^[^\s"',;&]+/, "[REDACTED]");

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const publicScopes = new Set([
  "openid",
  "profile",
  "email",
  "offline_access",
  "resource.invoke",
  "chatgpt.tokens.use.direct",
]);
const identifierFields = new Set(["type", "username", "user", "id"]);
const STORED_SECRET_MIN_LENGTH = 16;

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

export function createSanitizer(options: SanitizerOptions) {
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
      for (const variant of [...variants]) variants.add(variant.replaceAll("\\", "\\\\"));
      const [, drive, rest] = /^([a-z]):[\\/](.*)$/i.exec(folder.path) ?? [];
      if (drive && rest)
        for (const mount of ["", "/mnt", "/cygdrive"])
          variants.add(`${mount}/${drive}/${rest.replaceAll("\\", "/")}`);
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
      text = text.replace(CURL, maskCurl);
      for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
      const masked = text !== input;
      for (const folder of folders) text = text.replace(folder.pattern, folder.name);
      return { text, masked };
    },
  };
}
export type Sanitizer = ReturnType<typeof createSanitizer>;
