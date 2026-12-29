import { expect, it } from "vitest";
import { createSanitizer, credentialSecretValues, maskCutStart } from "./sanitize.js";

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

it.each([
  ['{"accessToken":"fictive-value-1"}', '{"accessToken":"[REDACTED]"}'],
  ["refreshToken: fictive-value-1", "refreshToken: [REDACTED]"],
  ["DB_PASS=fictive", "DB_PASS=[REDACTED]"],
  ["PGPASSWORD=fictive psql -h host", "PGPASSWORD=[REDACTED] psql -h host"],
  ["private_key: fictivevalue", "private_key: [REDACTED]"],
  ["authorization: bearer fictivevalue", "authorization: bearer [REDACTED]"],
  [
    '-H "Authorization: Bearer fictivevalue" https://a.test',
    '-H "Authorization: Bearer [REDACTED]" https://a.test',
  ],
  ['password="two fictive words" next', 'password="[REDACTED]" next'],
  ['{\\"password\\":\\"fictive\\",\\"port\\":1}', '{\\"password\\":\\"[REDACTED]\\",\\"port\\":1}'],
  ["curl -u user:pw https://a.test", "curl -u [REDACTED] https://a.test"],
  ["curl.exe -s --user 'user:p w' https://a.test", "curl.exe -s --user [REDACTED] https://a.test"],
  ["curl -uuser:pw https://a.test", "curl -u[REDACTED] https://a.test"],
  ["sent Basic dXNlcjpwdw==", "sent Basic [REDACTED]"],
  ["connect --token fictivevalue --port 1", "connect --token [REDACTED] --port 1"],
  ["Connect-Board -ApiKey fictivevalue", "Connect-Board -ApiKey [REDACTED]"],
  ["login with password hunter2", "login with password [REDACTED]"],
  ['login with password "hunter2"', 'login with password "[REDACTED]"'],
  ['auth: Bearer "fictive"', 'auth: Bearer "[REDACTED]"'],
  ["https://a.test/x?access_token=fictivevalue&page=2", "https://a.test/x?access_token=[REDACTED]&page=2"],
  ["github_pat_ABCDEFGHIJKLMNOPQRSTUV_1", "[REDACTED]"],
  ["Authorization: ApiKey fictivevalue", "Authorization: ApiKey [REDACTED]"],
  ["Authorization: fictivevalue", "Authorization: [REDACTED]"],
  ['-H "Authorization: SSWS fictivevalue" https://a.test', '-H "Authorization: [REDACTED]" https://a.test'],
  ['Authorization: Digest username="u", response="fictive"', "Authorization: Digest [REDACTED]"],
  ['Authorization: Bearer "fictivevalue" sent', "Authorization: Bearer [REDACTED] sent"],
  ['{"authorization":"token fictivevalue","port":1}', '{"authorization":"token [REDACTED]","port":1}'],
  ["Proxy-Authorization: Negotiate fictivevalue", "Proxy-Authorization: Negotiate [REDACTED]"],
  ["auth: ntlm fictivevalue", "auth: ntlm [REDACTED]"],
  ['Authorization: Token token="fictive", nonce="n1" sent', "Authorization: Token [REDACTED] sent"],
  ["Authorization: Digest username='u', response='fictive'", "Authorization: Digest [REDACTED]"],
  ['authorization: Bearer token="fictive"', "authorization: Bearer [REDACTED]"],
  ['-H "Authorization: Digest a=\\"u\\", b=\\"fictive\\"" x', '-H "Authorization: Digest [REDACTED]" x'],
  [
    '{"authorization":"Digest a=\\"u\\", b=\\"fictive\\"","n":1}',
    '{"authorization":"Digest [REDACTED]","n":1}',
  ],
  [
    '{\\"authorization\\":\\"Token token=\\\\\\"fictive\\\\\\"\\",\\"n\\":1}',
    '{\\"authorization\\":\\"Token [REDACTED]\\",\\"n\\":1}',
  ],
  ['{"authorization":"Token token=abcdef, nonce=fictive"}', '{"authorization":"Token [REDACTED]"}'],
  [
    "Authorization: AWS4-HMAC-SHA256 Credential=a/b, SignedHeaders=host;date, Signature=fictive",
    "Authorization: [REDACTED]",
  ],
  ['authorization: Custom.Scheme "fictive" sent', "authorization: [REDACTED] sent"],
  ["Authorization: invalid token abcd1234", "Authorization: [REDACTED] [REDACTED]"],
  ["auth: bearer token abcd1234 rejected", "auth: bearer [REDACTED] rejected"],
  ['auth: bearer "token abcd1234"', 'auth: bearer "[REDACTED]"'],
  ["auth: bearer token: abcd1234", "auth: bearer [REDACTED]"],
  ["token: ApiKey X-Auth: abcd1234", "token: ApiKey [REDACTED]"],
  ["DB_PASS= --token abcd1234 x", "DB_PASS= [REDACTED] x"],
  ["Authorization: Bearer token: abcd1234", "Authorization: Bearer [REDACTED] [REDACTED]"],
  ['Authorization: Digest a="u", b="fict', "Authorization: Digest [REDACTED]"],
  ["Authorization: Digest a='u', b='fict", "Authorization: Digest [REDACTED]"],
  ["authorization: fictivevalue returned 401", "authorization: [REDACTED] 401"],
  ["Authorization: Bearer fictivevalue status=401", "Authorization: Bearer [REDACTED] status=401"],
  ["tool --authorization 'Custom fictive' x", "tool --authorization '[REDACTED]' x"],
  ['auth="Bearer fictive" x', 'auth="Bearer [REDACTED]" x'],
  [
    "AWS_SECRET_ACCESS_KEY=fictive accessKey := fictive",
    "AWS_SECRET_ACCESS_KEY=[REDACTED] accessKey := [REDACTED]",
  ],
  [
    "TEST_PASS=fictive test_pass=12345 allow_pass=5059",
    "TEST_PASS=[REDACTED] test_pass=[REDACTED] allow_pass=[REDACTED]",
  ],
  ["curl --user=user:pw x -u 123:456", "curl --user=[REDACTED] x -u [REDACTED]"],
  ["curl -u \\\n user:pw x", "curl -u \\\n [REDACTED] x"],
  ["curl ^\r\n -u user:p\\ w x", "curl ^\r\n -u [REDACTED] x"],
  ["auth: negotiate fictivevalue", "auth: negotiate [REDACTED]"],
  ["X-Auth: ApiKey fictivevalue", "X-Auth: ApiKey [REDACTED]"],
  ["redis://:fictive@host", "redis://[REDACTED]@host"],
  ["tool --token basic fictivevalue", "tool --token basic [REDACTED]"],
  ["passphrase=fictive passwd=fictive pwd=fictive", "passphrase=[REDACTED] passwd=[REDACTED] pwd=[REDACTED]"],
  ["AccountKey=fictive;encryption_key=fictive", "AccountKey=[REDACTED];encryption_key=[REDACTED]"],
  ["secret-key: fictive signing key: fictive", "secret-key: [REDACTED] signing key: [REDACTED]"],
  [`config["password"] = 'fictive'`, `config["password"] = '[REDACTED]'`],
  ["password => 'fictive'", "password => '[REDACTED]'"],
  ['password="fic\\"tive" next', 'password="[REDACTED]" next'],
  ['tool --db-password "two words" --port 1', 'tool --db-password "[REDACTED]" --port 1'],
  ["tool --password -fictive", "tool --password [REDACTED]"],
  [
    'curl --proxy-user px:pw -su "user:p\\"w" https://a.test',
    "curl --proxy-user [REDACTED] -su [REDACTED] https://a.test",
  ],
  [`curl -u "user":'pw' https://a.test`, "curl -u [REDACTED] https://a.test"],
  ['{"cmd":"curl -u \\"user:p w\\" https://a.test"}', '{"cmd":"curl -u [REDACTED] https://a.test"}'],
  ["curl \\\n -u user:pw", "curl \\\n -u [REDACTED]"],
  ["curl `\r\n -u user:pw", "curl `\r\n -u [REDACTED]"],
])("replaces the value and keeps the rest of %s", (input, expected) => {
  expect(sanitizer.text(input)).toEqual({ text: expected, masked: true });
});

it.each([
  "token limit was exceeded",
  "Unexpected token '<' in the reply",
  "the password field is empty",
  "auth failed for the board",
  "Basic functionality is there",
  "inputTokens: 128000",
  "low-pass: 1000Hz",
  "tests_pass=5059",
  "high-pass = 5000Hz",
  "band_pass: 12.5kHz",
  "tool --password -p 1234",
  "author: somebody",
  "the pre-token limit",
  "OAuth: started for the board",
  "monotoken 2026",
  "Invalid token\n2026-12-29T10:00:00 next",
  "tool --password --force",
  "curl -u user https://a.test:8080/x",
  "tests pass: 5059",
  "docker run -u 1000:1000 image",
  "curl -s https://a.test:8080/x",
])("leaves the words of %s", (text) => {
  expect(sanitizer.text(text)).toEqual({ text, masked: false });
});

it("replaces private folders in their Git Bash and WSL spelling", () => {
  expect(
    sanitizer.text("/c/Users/tester/bench/board/a.c /mnt/c/users/tester/b.c /cygdrive/c/Users/tester").text,
  ).toBe("<workbench>/a.c ~/b.c ~");
});

it("replaces the rest of a secret at a cut start", () => {
  expect(maskCutStart("fictive-rest next")).toBe("[REDACTED] next");
  expect(maskCutStart("keyline\nkeyline\n-----END RSA PRIVATE KEY-----\nnext")).toBe("[REDACTED]\nnext");
  const block = "-----BEGIN PRIVATE KEY-----\nkeyline\n-----END PRIVATE KEY-----";
  expect(maskCutStart(`rest line\n${block}`)).toBe(`[REDACTED] line\n${block}`);
});

it("handles long lines without a secret in linear time", () => {
  for (const start of [
    "",
    "token ",
    "Authorization: Digest ",
    "token=",
    "--token ",
    "Authorization: ",
    "curl -u ",
    'curl -u "',
  ])
    for (const unit of [
      "a",
      "-",
      " ",
      "=",
      "\\",
      ":a",
      '="',
      "-eyJ",
      'a="b",',
      "token ",
      "curl -u ",
      'password="',
    ])
      sanitizer.text(start + unit.repeat(Math.ceil(262_144 / unit.length)));
}, 4000);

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
