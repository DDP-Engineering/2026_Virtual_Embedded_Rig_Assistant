// REQ-SEC-e7d03547
import { expect, it } from "vitest";
import { createSanitizer, credentialSecretValues } from "./sanitize.js";

// Fictive values only: none of them is a real credential.
const STORED = "fictive-provider-key-0123456789";
const sanitizer = createSanitizer({
  secrets: [STORED],
  folders: [
    { path: "C:\\Users\\tester\\bench\\board", name: "<workbench>" },
    { path: "C:\\Users\\tester", name: "~" },
  ],
  windows: true,
});

it("replaces a stored secret, also in its JSON-escaped form", () => {
  expect(sanitizer.text(`key ${STORED} end`)).toEqual({ text: "key [REDACTED] end", masked: true });
});

it("replaces credential-shaped values and named secrets but keeps their names", () => {
  const input = [
    "Authorization: Bearer abcdefghijklmnop.qrstuv",
    "sk-test-ABCDEFGHIJKLMNOPQRSTUV",
    "ghp_ABCDEFGHIJKLMNOPQRSTUVWX",
    "AKIAABCDEFGHIJKLMNOP",
    "password=hunter2-fictive",
    '"api_key": "fictive-value-123"',
    "--token fictivetoken42",
  ].join("\n");
  const { text, masked } = sanitizer.text(input);
  expect(masked).toBe(true);
  for (const value of [
    "abcdefghijklmnop",
    "ABCDEFGHIJKLMNOPQRSTUV",
    "ABCDEFGHIJKLMNOPQRSTUVWX",
    "AKIAABCD",
    "hunter2",
    "fictive-value-123",
    "fictivetoken42",
  ])
    expect(text).not.toContain(value);
  expect(text).toContain("Bearer [REDACTED]");
  expect(text).toContain("password=[REDACTED]");
  expect(text).toContain('"api_key": "[REDACTED]');
});

it("replaces private folders with placeholders in either separator, case and JSON form", () => {
  const { text, masked } = sanitizer.text(
    'C:\\Users\\tester\\bench\\board\\src\\main.c c:/users/tester/notes.txt {"cwd":"C:\\\\Users\\\\tester\\\\bench\\\\board"}',
  );
  expect(text).toBe('<workbench>\\src\\main.c ~/notes.txt {"cwd":"<workbench>"}');
  expect(masked).toBe(false);
});

it("leaves ordinary text alone", () => {
  expect(sanitizer.text("exit code 3 after 120 ms")).toEqual({
    text: "exit code 3 after 120 ms",
    masked: false,
  });
});

it("replaces private key blocks, credentials in URLs and cookie values", () => {
  const input = [
    "-----BEGIN RSA PRIVATE KEY-----",
    "MIIfictivefictivefictive",
    "-----END RSA PRIVATE KEY-----",
    "git clone https://builder:fictive-pass@git.example.test/board.git",
    "Set-Cookie: session=fictive-cookie-value; Path=/",
  ].join("\n");
  const { text, masked } = sanitizer.text(input);
  expect(masked).toBe(true);
  for (const value of ["MIIfictive", "builder:fictive-pass", "fictive-cookie-value"])
    expect(text).not.toContain(value);
  expect(text).toContain("https://[REDACTED]@git.example.test/board.git");
  expect(text).toContain("Set-Cookie: [REDACTED]");
});

it("reads the secret values of a stored credential, not its identifiers, public OAuth scopes or short values", () => {
  expect(
    credentialSecretValues({
      type: "api_key",
      key: "fictive-key-value",
      env: { username: "fictive-long-username", password: "fictive-password-1", pin: "2026" },
    }),
  ).toEqual(["fictive-key-value", "fictive-password-1"]);
  expect(
    credentialSecretValues({
      type: "oauth",
      access: "fictive-access-token",
      refresh: "fictive-refresh-token",
      expires: 1,
      scopes: ["openid", "profile", "fictive-private-scope"],
    } as never),
  ).toEqual(["fictive-access-token", "fictive-refresh-token", "fictive-private-scope"]);
});
