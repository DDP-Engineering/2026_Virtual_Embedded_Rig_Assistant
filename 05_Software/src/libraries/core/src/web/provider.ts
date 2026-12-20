import { z } from "zod";

/** Agent-facing contracts are independent of MCP and the selected search vendor. */
export interface WebSource {
  title: string;
  url: string;
  content: string;
}
export interface WebResult {
  provider: string;
  retrievedAt: string;
  sources: WebSource[];
  truncated: boolean;
  /** A page read that stopped before the page's end: where the next read continues. */
  nextOffset?: number;
  /** The page's whole length, given with nextOffset when the provider returned all of it. */
  totalCharacters?: number;
}
export interface WebSearchRequest {
  query: string;
  objective?: string | undefined;
  limit?: number;
}
export interface WebReadRequest {
  url: string;
  maxCharacters?: number;
  offset?: number;
}
export interface WebProvider {
  search(request: WebSearchRequest, signal: AbortSignal): Promise<WebResult>;
  read(request: WebReadRequest, signal: AbortSignal): Promise<WebResult>;
  /** Leases a provider connection for calls belonging to one agent turn. */
  forTurn?(): WebProvider & { close(): void };
}

/** web_read and web_search: the web provider fetches the URL, so it carries no user name or password. */
export const WEB_URL_REQUIRED =
  "Use an HTTP or HTTPS URL of at most 4096 characters without a user name or password.";
/** web_download connects from this computer and sends a URL's user name and password as Basic authentication. */
export const DOWNLOAD_URL_REQUIRED = "Use an HTTP or HTTPS URL of at most 4096 characters.";

/**
 * The URL syntax rule of the web tools: an http(s) URL of at most 4096 characters, with a user name and password
 * only where `credentials` allows them. Any host passes, public or on the local network; a web provider cannot
 * reach a local one and reports the failure.
 */
export function webUrl(value: string, credentials = false): string {
  const required = credentials ? DOWNLOAD_URL_REQUIRED : WEB_URL_REQUIRED;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error(required);
  }
  if (
    value.length > 4096 ||
    !["https:", "http:"].includes(url.protocol) ||
    (!credentials && (url.username || url.password))
  )
    throw Error(required);
  return url.href;
}

/**
 * The most text of one page a provider is asked for; web_read returns windows of it. About 1 700 datasheet
 * pages, and below the 6 000 000 that Exa accepts (it refuses the whole request above its own maximum).
 */
export const WEB_PAGE_CHARACTERS = 4_000_000;
/** The reply size that carries a page of that length. */
export const WEB_PAGE_BYTES = 16 * 1024 * 1024;

export const webSearchSchema = z.strictObject({
  query: z.string().trim().min(1).max(2000),
  objective: z.string().trim().min(1).max(4096).optional(),
  limit: z.number().int().min(1).max(8).default(5),
});
export const webReadSchema = z.strictObject({
  url: z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => {
      try {
        webUrl(value);
        return true;
      } catch {
        return false;
      }
    }, WEB_URL_REQUIRED),
  maxCharacters: z.number().int().min(1).max(16000).default(12000),
  offset: z.number().int().min(0).max(WEB_PAGE_CHARACTERS).default(0),
});

/**
 * One window of a page's text. A provider asks for the page up to WEB_PAGE_CHARACTERS and cuts the window
 * here, so a long document can be continued or entered anywhere; `complete` is false when the text itself
 * stopped at that size.
 */
export function pageWindow(text: string, offset: number, maxCharacters: number, complete = true) {
  if (offset > 0 && offset >= text.length)
    throw Error(`The page has ${text.length} characters. Use a smaller offset.`);
  let end = Math.min(text.length, offset + maxCharacters);
  // Never leave half of a surrogate pair at the cut.
  const last = text.charCodeAt(end - 1);
  if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
  const more = end < text.length;
  return {
    content: text.slice(offset, end),
    truncated: more || !complete,
    ...(more ? { nextOffset: end } : {}),
    ...(more && complete ? { totalCharacters: text.length } : {}),
  };
}

/**
 * The last pages web_read fetched, so the later windows of a page reuse its text instead of fetching up to
 * WEB_PAGE_CHARACTERS again (V4). A few entries for a short time, keyed by provider and URL; a failed fetch
 * is not kept.
 */
export class WebPageCache {
  private readonly pages = new Map<string, { at: number; page: unknown }>();
  constructor(
    private readonly limit = 4,
    private readonly ttlMs = 10 * 60_000,
    private readonly clock: () => number = Date.now,
  ) {}
  async get<T>(key: string, fetchPage: () => Promise<T>): Promise<T> {
    const hit = this.pages.get(key);
    this.pages.delete(key);
    if (hit && this.clock() - hit.at < this.ttlMs) {
      this.pages.set(key, hit);
      return hit.page as T;
    }
    const page = await fetchPage();
    this.pages.set(key, { at: this.clock(), page });
    for (const oldest of this.pages.keys()) {
      if (this.pages.size <= this.limit) break;
      this.pages.delete(oldest);
    }
    return page;
  }
  clear(): void {
    this.pages.clear();
  }
}
