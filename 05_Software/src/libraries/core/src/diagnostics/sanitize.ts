// REQ-SEC-e7d03547
import { scrub } from "../llm/scrub.js";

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

/**
 * Text cleaning for a diagnostic export: known secrets, credential-shaped values and private folder paths
 * are replaced. `masked` tells whether anything was replaced, so the manifest can count it.
 */
export function createSanitizer(options: SanitizerOptions) {
  const secrets = [...options.secrets].filter((secret) => secret.length >= 4);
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
      let text = secrets.length ? scrub(input, secrets) : input;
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
