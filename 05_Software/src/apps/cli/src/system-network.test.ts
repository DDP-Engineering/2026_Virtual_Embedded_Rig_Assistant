import http from "node:http";
import tls from "node:tls";
import { afterEach, expect, it, vi } from "vitest";
import { useSystemNetwork } from "./system-network.js";

afterEach(() => vi.restoreAllMocks());

function scripted(system: string[], proxy: () => () => void = () => () => {}) {
  vi.spyOn(tls, "getCACertificates").mockImplementation((type) => (type === "system" ? system : ["bundled"]));
  return {
    trusted: vi.spyOn(tls, "setDefaultCACertificates").mockImplementation(() => {}),
    proxied: vi.spyOn(http, "setGlobalProxyFromEnv").mockImplementation(proxy),
  };
}

it("trusts the system's certificate authorities beside the bundled ones and follows the proxy variables", () => {
  const { trusted, proxied } = scripted(["company", "other"]);
  expect(useSystemNetwork()).toBeUndefined();
  expect(trusted).toHaveBeenCalledWith(["bundled", "company", "other"]);
  expect(proxied).toHaveBeenCalledWith();
});

it("keeps the bundled authorities when the system store is empty", () => {
  const { trusted } = scripted([]);
  useSystemNetwork();
  expect(trusted).toHaveBeenCalledWith(["bundled"]);
});

it("names the proxy variables when one holds no proxy address", () => {
  scripted([], () => {
    throw new Error("Invalid proxy URL: not a url");
  });
  expect(useSystemNetwork()).toBe(
    "A proxy variable (HTTP_PROXY, HTTPS_PROXY) holds no valid proxy address: Invalid proxy URL: not a url",
  );
});
