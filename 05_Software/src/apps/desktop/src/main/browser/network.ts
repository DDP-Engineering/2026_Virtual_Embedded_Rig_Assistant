import { request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { webUrl } from "@vera/core";
import { BrowserError } from "./failure.js";

export const browserNavigationErrorHeader = "x-vera-browser-navigation-error";

export function readableBrowserType(value: string | undefined): boolean {
  const type = value?.split(";", 1)[0]?.trim().toLowerCase();
  return type === "text/html" || type === "text/plain" || type === "application/xhtml+xml";
}

/**
 * A browser destination: an http(s) URL without a user name or password and without a trailing dot, so that each
 * origin has one spelling. Any host is allowed, public or on the local network; the exact-origin grant decides.
 */
export function browserUrl(value: string): URL {
  try {
    const url = new URL(webUrl(value));
    if (url.hostname.endsWith(".")) throw Error("Unsupported host");
    return url;
  } catch (cause) {
    throw new BrowserError("destination-denied", { cause });
  }
}

export interface BrowserUpstream {
  status: number;
  headers: IncomingMessage["headers"];
  body: AsyncIterable<Uint8Array>;
  close(): void;
}

export interface BrowserNetworkPorts {
  request(
    url: URL,
    method: "GET" | "HEAD",
    headers: OutgoingHttpHeaders,
    signal: AbortSignal,
  ): Promise<BrowserUpstream>;
}

/** Node resolves the URL's host with the operating system and verifies TLS for that host. */
export const browserNetwork: BrowserNetworkPorts = {
  request: (url, method, headers, signal) =>
    new Promise((resolve, reject) => {
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
        url,
        {
          agent: false,
          headers: { ...headers, host: url.host },
          method,
          rejectUnauthorized: true,
          signal,
        },
        (response) => {
          response.on("error", () => {}); // A cancellation can precede the consumer's first read.
          resolve({
            status: response.statusCode ?? 502,
            headers: response.headers,
            body: response,
            close: () => response.destroy(),
          });
        },
      );
      request.on("error", reject);
      request.end();
    }),
};
