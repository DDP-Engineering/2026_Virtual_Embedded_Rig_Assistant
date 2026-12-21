import { createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const publicRepository = "DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant";
export function releaseFeed(repository = publicRepository) {
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repository)) throw new Error("Invalid GitHub repository");
  return `https://github.com/${repository}/releases/latest/download/`;
}

export const updateFilePattern = /^(?:(?:latest|beta|alpha)(?:-linux)?\.yml|.+\.blockmap)$/;

export function updateFeed(value = "", testBuild = false) {
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid update feed build setting");
  }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(testBuild && loopback && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search
  )
    throw new Error("Invalid update feed build setting");
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url.href;
}
export function pluginCatalogFeed(value = "", testBuild = false) {
  try {
    return updateFeed(value, testBuild);
  } catch {
    throw new Error("Invalid plugin catalog build setting");
  }
}
export const catalogSigningKeyFile = fileURLToPath(new URL("catalog-signing-key.pub.pem", import.meta.url));
export function pluginCatalogKey(path = "") {
  try {
    const text = readFileSync(path || catalogSigningKeyFile, "utf8");
    const key = createPublicKey(text);
    if (
      !/^-----BEGIN PUBLIC KEY-----/m.test(text) ||
      /PRIVATE KEY/.test(text) ||
      key.asymmetricKeyType !== "ed25519"
    )
      throw new Error();
    return key.export({ type: "spki", format: "pem" }).toString();
  } catch {
    throw new Error("Invalid plugin catalog key build setting");
  }
}
export function updatePublish(value, testBuild = false) {
  const url = updateFeed(value, testBuild);
  return url ? [{ provider: "generic", url, channel: "latest" }] : null;
}
