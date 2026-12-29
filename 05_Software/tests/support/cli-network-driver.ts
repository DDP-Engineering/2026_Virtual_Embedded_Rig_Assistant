// Runs in a plain Node process: vera-cli's network start-up, then one request to the address given.
// Prints one JSON line that tests/integration/cli-network.test.ts asserts on.
import { X509Certificate } from "node:crypto";
import tls from "node:tls";
import { useSystemNetwork } from "../../src/apps/cli/src/system-network.js";

const refused = useSystemNetwork();
// Node hands the same certificate back in another text form, so compare fingerprints.
const fingerprints = (type: "default" | "system" | "bundled") =>
  tls.getCACertificates(type).map((authority) => new X509Certificate(authority).fingerprint256);
const trusted = new Set(fingerprints("default"));
const reply = await fetch(process.argv[2] ?? "").then(
  (response) => response.text(),
  (error: Error) => `failed: ${error.message}`,
);
console.log(
  JSON.stringify({
    refused,
    reply,
    systemTrusted: fingerprints("system").every((authority) => trusted.has(authority)),
    bundledTrusted: fingerprints("bundled").every((authority) => trusted.has(authority)),
  }),
);
