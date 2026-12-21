import { z } from "zod";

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
  nextOffset?: number;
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
  forTurn?(): WebProvider & { close(): void };
}

export const WEB_URL_REQUIRED =
  "Use an HTTP or HTTPS URL of at most 4096 characters without a user name or password.";
export const DOWNLOAD_URL_REQUIRED = "Use an HTTP or HTTPS URL of at most 4096 characters.";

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

export const WEB_PAGE_CHARACTERS = 4_000_000;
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

export function pageWindow(text: string, offset: number, maxCharacters: number, complete = true) {
  if (offset > 0 && offset >= text.length)
    throw Error(`The page has ${text.length} characters. Use a smaller offset.`);
  let end = Math.min(text.length, offset + maxCharacters);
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
