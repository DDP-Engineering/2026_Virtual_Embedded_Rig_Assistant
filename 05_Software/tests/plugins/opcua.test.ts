// The opcua plugin without a real OPC UA server. Default tests check the package, the risk rules and opcua-tool against
// tests/support/opcua-test-server.py: an asyncua server on 127.0.0.1 reached through a TCP proxy that cuts the stream
// into OPC UA chunks by their headers without the OPC UA library, logs every request type (readable on channels
// without security) and injects faults. Certificates are throwaway files generated per run. Wire values are checked
// here with Buffer, independently of asyncua's codec. The runner block uses the real ProgramRunner, lease folder and
// cleanup run. This is offline evidence only, never proof of a real server. The test Python needs asyncua 2.1.0
// (environment.md).
// REQ-DATA-cc17ab09 REQ-DATA-4c7eda34 REQ-FUNC-e7d29b0e REQ-SEC-daaa82ea REQ-SEC-ca52c489 REQ-FUNC-0495ebfe
// REQ-REL-0304fda8 REQ-SEC-4177e3c6 REQ-SEC-a3527e4d REQ-SEC-9ca26e9e REQ-REL-cc9c587e REQ-REL-8d7be02e
// REQ-FUNC-aaefb45c REQ-FUNC-dc968ec9 REQ-REL-21ddff71 REQ-SEC-f07302f8 REQ-SEC-0ec833b6 REQ-FUNC-be7a6717
// REQ-SEC-899627bb REQ-REL-ce3f5cd6 REQ-REL-dcadfd72 REQ-REL-9964b9ef REQ-SEC-639492da REQ-REL-8288b3d2
// REQ-FUNC-8ef3c909 REQ-FUNC-a5b25613 REQ-SEC-795bceb9 REQ-FUNC-f677c63b REQ-TEST-d17fe5eb
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const software = fileURLToPath(new URL("../../", import.meta.url));
const pluginFolder = join(software, "plugins", "opcua");
const scripts = join(pluginFolder, "scripts");
const script = join(scripts, "opcua_tool.py");
const serverScript = join(software, "tests", "support", "opcua-test-server.py");
const windows = process.platform === "win32";
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
// biome-ignore lint/suspicious/noExplicitAny: printed JSON documents and fixture data, checked field by field.
type Json = Record<string, any>;

/** The test Python, which runs opcua-tool and the test server; it needs asyncua 2.1.0. */
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(
    name,
    [
      "-c",
      "import sys, importlib.metadata as m; assert m.version('asyncua') == '2.1.0'; print(sys.executable)",
    ],
    { encoding: "utf8" },
  );
  if (found.status !== 0)
    throw new Error(`These tests need Python 3.11+ with asyncua 2.1.0 as ${name}: ${found.stderr}`);
  return found.stdout.trim();
})();

const NS = "urn:vera:test:pump";
const N = (id: string) => `nsu=${NS};s=${id}`;
const SECURE = {
  policy: "Basic256Sha256",
  mode: "SignAndEncrypt",
  serverCertificate: "pki/server.der",
  clientCertificate: "pki/client.der",
  clientKey: "pki/client-key.pem",
};
const PLAIN = { policy: "None", mode: "None" };
const SKID = (fields: Json = {}): Json => ({
  format: 1,
  name: "Pump skid",
  server: { applicationUri: "urn:vera:test:server" },
  security: SECURE,
  browse: { roots: [{ name: "pump", node: N("Pump1") }], maxDepth: 2, maxReferences: 200 },
  points: [
    {
      name: "speed",
      node: N("Pump1.Speed"),
      type: "Double",
      unit: "Hz",
      tolerance: 0.001,
      writable: true,
      min: 0,
      max: 50,
      effect: "changes the speed of pump P1",
      tag: "M1",
    },
    { name: "mode", node: N("Pump1.Mode"), type: "Int16", writable: true, min: -100, max: 100 },
    { name: "count", node: N("Pump1.Count"), type: "Int32" },
    { name: "running", node: N("Pump1.Running"), type: "Boolean" },
    { name: "label", node: N("Pump1.Label"), type: "String", writable: true, maxLength: 16 },
    { name: "total", node: N("Pump1.Total"), type: "UInt64" },
    { name: "ratio", node: N("Pump1.Ratio"), type: "Float", writable: true, min: 0, max: 1 },
    { name: "counter", node: N("Pump1.Counter"), type: "UInt32" },
    { name: "sensor", node: N("Pump1.Sensor"), type: "Double" },
    { name: "level", node: N("Pump1.Level"), type: "Double" },
    { name: "locked", node: N("Pump1.Locked"), type: "Double", writable: true, min: 0, max: 10 },
    { name: "clamped", node: N("Pump1.Clamped"), type: "Double", writable: true, min: 0, max: 50 },
    { name: "guarded", node: N("Pump1.Guarded"), type: "Double", writable: true, min: 0, max: 10 },
    { name: "speed_int", node: N("Pump1.Speed"), type: "Int16", writable: true, min: 0, max: 50 },
  ],
  methods: [
    {
      name: "start",
      object: N("Pump1"),
      method: N("Pump1.Start"),
      inputs: [{ name: "speed", type: "Double", min: 0, max: 50 }],
      effect: "starts pump P1",
    },
  ],
  ...fields,
});
const PLAIN_SKID = (fields: Json = {}) => SKID({ security: PLAIN, ...fields });

let certs = "";
let root = "";
let server: ChildProcess | undefined;
let serverFolder = "";
let port = 0;

const logFile = () => join(serverFolder, "log.jsonl");
const serverLog = (): Json[] =>
  existsSync(logFile())
    ? readFileSync(logFile(), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
/** Client requests the proxy saw, by type: on a secured channel every service request is `encrypted`. */
const requests = (type?: string) =>
  serverLog().filter((entry) => entry.dir === "c2s" && entry.request && (!type || entry.request === type));
const connections = () => serverLog().filter((entry) => entry.event === "connect");
const secureChannels = () => requests("opensecurechannel").filter((entry) => entry.policy !== "None");

async function stopServer() {
  if (!server) return;
  const child = server;
  server = undefined;
  const exited = new Promise((done) => child.once("exit", done));
  child.kill();
  await exited;
}
async function startServer(config: Json = {}) {
  await stopServer();
  serverFolder = await mkdtemp(join(tmpdir(), "vera-opcua-srv-"));
  await writeFile(join(serverFolder, "config.json"), JSON.stringify({ certs, ...config }));
  const child = spawn(
    python,
    [serverScript, "--config", join(serverFolder, "config.json"), "--log", logFile()],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  server = child;
  let stderr = "";
  child.stderr?.on("data", (chunk) => {
    stderr += chunk;
  });
  const ready: Json = await new Promise((resolve, reject) => {
    let text = "";
    child.stdout?.on("data", (chunk) => {
      text += chunk;
      const line = text.split("\n").find((value) => value.startsWith("READY "));
      if (line) resolve(JSON.parse(line.slice(6)));
    });
    child.once("exit", (code) => reject(Error(`test server exited ${code}: ${stderr}`)));
  });
  port = ready.port;
  await setRegistry();
}

const REGISTRY = (): Json => ({
  format: 1,
  resources: [
    { alias: "skid", kind: "opcua-server", endpoint: `opc.tcp://127.0.0.1:${port}/vera` },
    { alias: "psu", kind: "visa", resource: "TCPIP::10.0.0.9::INSTR", profile: "generic-psu" },
  ],
});
const registryPath = () => join(root, "lab", "resources.json");
async function setRegistry(document: Json = REGISTRY()) {
  if (root) await writeFile(registryPath(), JSON.stringify(document));
}
async function profile(name: string, document: Json = SKID()) {
  await writeFile(join(root, "opcua", name), JSON.stringify(document));
  return `opcua/${name}`;
}

function environment(extra: Record<string, string> = {}): Record<string, string> {
  return {
    PYTHONUTF8: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    OPCUA_REGISTRY: registryPath(),
    ...extra,
  };
}
interface Run {
  code: number | null;
  json: Json;
  stdout: string;
  stderr: string;
}
function cleanEnv() {
  const { VERA_RUN_CONTROL: _a, VERA_RESOURCE_STATE: _b, VERA_REGISTRY_SHA256: _c, ...rest } = process.env;
  return rest;
}
function parseRun(code: number | null, stdout: string, stderr: string): Run {
  let json: Json = {};
  try {
    json = JSON.parse(stdout || "{}");
  } catch {
    json = { unparsed: stdout, stderr };
  }
  return { code, json, stdout, stderr };
}
function ot(args: string[], extra: Record<string, string> = {}): Run {
  const result = spawnSync(python, [script, ...args], {
    cwd: root,
    env: { ...cleanEnv(), ...environment(extra) },
    encoding: "utf8",
    timeout: 90_000,
  });
  return parseRun(result.status, result.stdout ?? "", result.stderr ?? "");
}
function otAsync(args: string[], extra: Record<string, string> = {}): Promise<Run> {
  return new Promise((resolve) => {
    const child = spawn(python, [script, ...args], {
      cwd: root,
      env: { ...cleanEnv(), ...environment(extra) },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (code) => resolve(parseRun(code, stdout, stderr)));
  });
}
const resultOf = (run: Run): Json => JSON.parse(readFileSync(join(root, run.json.resultPath), "utf8"));
const point = (run: Run, name: string): Json => run.json.points.find((entry: Json) => entry.name === name);
const runFolderText = (run: Run): string => {
  const folder = join(root, run.json.resultPath, "..");
  return readdirSync(folder)
    .map((file) => readFileSync(join(folder, file)).toString("latin1"))
    .join("\n");
};
const doubleLE = (value: number) => {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(value);
  return b.toString("hex");
};
const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

beforeAll(async () => {
  certs = await mkdtemp(join(tmpdir(), "vera-opcua-certs-"));
  const made = spawnSync(python, [serverScript, "--make-certs", certs], { encoding: "utf8" });
  if (made.status !== 0) throw Error(`certificates: ${made.stderr}`);
}, 60_000);
afterAll(async () => {
  await stopServer();
  await rm(certs, { recursive: true, force: true, maxRetries: 5 });
});
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "vera-opcua-")));
  for (const folder of ["lab", "opcua", "pki", ".vera"]) await mkdir(join(root, folder));
  for (const file of ["server.der", "client.der", "client-key.pem"])
    await copyFile(join(certs, file), join(root, "pki", file));
  await startServer();
}, 60_000);
/** The request types spec REQ-DATA-cc17ab09 section 1 allows, as the proxy names them (REQ-SEC-daaa82ea). */
const SERVICES = new Set([
  "getendpoints",
  "opensecurechannel",
  "createsession",
  "activatesession",
  "closesession",
  "read",
  "write",
  "browse",
  "browsenext",
  "call",
  "createsubscription",
  "createmonitoreditems",
  "publish",
  "deletesubscriptions",
  "encrypted",
]);
afterEach(async () => {
  const unlisted = requests().filter((entry) => !SERVICES.has(entry.request));
  expect(unlisted.map((entry) => entry.request)).toEqual([]);
  await stopServer();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
  await rm(serverFolder, { recursive: true, force: true, maxRetries: 5 });
});

describe("package", () => {
  it("publishes the official opcua package with one pinned helper, a supervised resource, skills, help, catalog and pack", async () => {
    const m = manifest();
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(m).toMatchObject({ id: "opcua", platforms: ["windows-x64", "linux-x64"] });
    expect(Object.keys(m.programs)).toEqual(["opcua-tool"]);
    const program = m.programs["opcua-tool"];
    expect(program?.install).toEqual({ script: "scripts/opcua_tool.py" });
    expect(program?.resources).toEqual({
      option: "--server",
      kinds: ["opcua-server"],
      grace: 5,
      cleanup: ["release"],
      cleanupTimeout: 30,
    });
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the manifest placeholder, compared literally.
    expect(program?.env).toEqual({ OPCUA_REGISTRY: "${workbench}/lab/resources.json" });
    expect(readFileSync(script, "utf8")).toContain('dependencies = ["asyncua==2.1.0"]');
    const catalog = parse(readFileSync(join(software, "plugins", "catalog.yaml"), "utf8"));
    expect(catalog.official).toContain("opcua");
    const packs = parse(readFileSync(join(software, "plugins", "packs.yaml"), "utf8"));
    const industrial = packs.find((pack: { id: string }) => pack.id === "industrial");
    expect(industrial.groups).toContainEqual({ name: "OPC UA client", plugins: ["opcua"], default: true });
    expect(await core.checkCatalogSource(join(software, "plugins"))).toEqual([]);
    for (const locale of ["en", "ro", "de", "fr"])
      expect(existsSync(join(pluginFolder, "help", `${locale}.md`)), locale).toBe(true);
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await store.install(pluginFolder);
    const installed = await store.load("opcua");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const names = (await skills.list())
      .filter((skill) => skill.plugin === "opcua")
      .map((skill) => skill.name);
    expect(names.sort()).toEqual(["opcua-profiles", "opcua-servers"]);
    const servers = (await skills.read("plugin", "opcua-servers")).content;
    for (const text of ["endpoints", "browse", "subscribe", "--acknowledge-effect", "response-lost", "BUSY"])
      expect(servers).toContain(text);
    const profiles = (await skills.read("plugin", "opcua-profiles")).content;
    for (const text of [
      "nsu=",
      "serverCertificate",
      "applicationUri",
      "writable",
      "effect",
      "SignAndEncrypt",
    ])
      expect(profiles).toContain(text);
    for (const file of readdirSync(join(pluginFolder, "profiles"))) {
      await writeFile(join(root, "opcua", file), readFileSync(join(pluginFolder, "profiles", file)));
      const run = ot(["capabilities", "--profile", `opcua/${file}`]);
      expect(run.code, `${file}: ${run.stdout}`).toBe(0);
    }
  });

  it("classifies every operation at its highest effect", () => {
    const m = manifest();
    const risk = (line: string) => {
      const [program, ...args] = line.split(" ");
      return classifyCommand(m.rules ?? [], program as string, args).risk;
    };
    const expected: [string, string][] = [
      ["opcua-tool --version", "safe"],
      ["opcua-tool --help", "safe"],
      ["opcua-tool capabilities", "safe"],
      ["opcua-tool capabilities --profile opcua/skid.json", "safe"],
      ["opcua-tool release --server skid", "safe"],
      ["opcua-tool endpoints --server skid", "device-read"],
      ["opcua-tool browse --server skid --profile p.json", "device-read"],
      ["opcua-tool read --server skid --profile p.json --point speed", "device-read"],
      ["opcua-tool subscribe --server skid --profile p.json --duration 5 --interval 500", "device-read"],
      ["opcua-tool write --server skid --profile p.json --point speed --value 25", "device-write"],
      ["opcua-tool call --server skid --profile p.json --method start --arg speed=20", "device-write"],
    ];
    for (const [line, level] of expected) expect(risk(line), line).toBe(level);
  });

  it("offers no raw service, node or scan operation and carries workspace.py as a byte-identical copy", async () => {
    for (const args of [
      ["scan"],
      ["raw"],
      ["read", "--server", "skid", "--profile", "p.json", "--node", "ns=2;s=Pump1.Speed"],
      ["read", "--serv", "skid", "--profile", "p.json"],
    ]) {
      const run = ot(args);
      expect(run.code, args.join(" ")).toBe(2);
      expect(run.json.errors[0].code).toBe("arguments");
    }
    expect(connections()).toEqual([]);
    expect(ot(["--version"]).stdout.trim()).toMatch(/^opcua-tool \d+\.\d+\.\d+$/);
    const ours = await readFile(join(scripts, "opcua_support", "workspace.py"));
    const shared = await readFile(
      join(software, "plugins", "bus-tools", "scripts", "bus_support", "workspace.py"),
    );
    expect(ours.equals(shared)).toBe(true);
  });
});

describe("profiles, arguments and refusals before any connection", { timeout: 90_000 }, () => {
  it("describes the backend and a profile without contacting the server", async () => {
    const run = ot(["capabilities", "--profile", await profile("skid.json")]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.backend).toMatchObject({ asyncua: "2.1.0" });
    expect(run.json.backend.services).toContain("Write");
    expect(run.json.profile).toMatchObject({ name: "Pump skid", security: { policy: "Basic256Sha256" } });
    expect(run.json.profile.points).toHaveLength(14);
    expect(run.json.profile.methods[0]).toMatchObject({ name: "start", effect: "starts pump P1" });
    expect(connections()).toEqual([]);
  });

  it("refuses invalid profiles and arguments with exit 2 before any connection", async () => {
    const base = SKID();
    const cases: [string, Json, string[], string][] = [
      ["unknown field", { ...base, extra: 1 }, [], "profile"],
      [
        "namespace index",
        SKID({ points: [{ name: "x", node: "ns=2;s=Pump1.Speed", type: "Double" }] }),
        [],
        "profile",
      ],
      [
        "writable without limits",
        SKID({ points: [{ name: "x", node: N("Pump1.Speed"), type: "Double", writable: true }] }),
        [],
        "profile",
      ],
      [
        "unknown type",
        SKID({ points: [{ name: "x", node: N("Pump1.Speed"), type: "Real" }] }),
        [],
        "profile",
      ],
      ["policy None with a mode", SKID({ security: { policy: "None", mode: "Sign" } }), [], "profile"],
      [
        "secure without certificates",
        SKID({ security: { policy: "Basic256Sha256", mode: "Sign" } }),
        [],
        "profile",
      ],
      ["no server uri", { ...base, server: {} }, [], "profile"],
      ["unknown point", base, ["--point", "nope"], "point-unknown"],
      ["timeout", base, ["--timeout", "50"], "arguments"],
      ["time budget", base, ["--timeout", "10000", "--retries", "2"], "time-budget"],
    ];
    for (const [label, document, extra, code] of cases) {
      const file = await profile("case.json", document);
      const run = ot(["read", "--server", "skid", "--profile", file, ...extra]);
      expect(run.code, `${label}: ${run.stdout}`).toBe(2);
      expect(run.json.status, label).toBe("blocked");
      expect(run.json.errors[0].code, label).toBe(code);
    }
    expect(connections()).toEqual([]);
  });

  it("refuses writes and calls outside the profile's declarations before any connection", async () => {
    const file = await profile("skid.json");
    const cases: [string[], string][] = [
      [["write", "--point", "count", "--value", "1"], "not-writable"],
      [["write", "--point", "mode", "--value", "101"], "out-of-range"],
      [["write", "--point", "mode", "--value", "1.5"], "invalid-value"],
      [["write", "--point", "mode", "--value", "abc"], "invalid-value"],
      [["write", "--point", "label", "--value", "x".repeat(17)], "invalid-value"],
      [["write", "--point", "ratio", "--value", "nan"], "invalid-value"],
      [["write", "--point", "speed", "--value", "25"], "effect-not-acknowledged"],
      [["call", "--method", "stop", "--acknowledge-effect"], "method-unknown"],
      [["call", "--method", "start", "--acknowledge-effect"], "arguments"],
      [
        ["call", "--method", "start", "--arg", "speed=1", "--arg", "force=1", "--acknowledge-effect"],
        "arguments",
      ],
      [["call", "--method", "start", "--arg", "speed=51", "--acknowledge-effect"], "out-of-range"],
      [["call", "--method", "start", "--arg", "speed=20"], "effect-not-acknowledged"],
    ];
    for (const [args, code] of cases) {
      const [operation, ...rest] = args;
      const run = ot([operation as string, "--server", "skid", "--profile", file, ...rest]);
      expect(run.code, `${args.join(" ")}: ${run.stdout}`).toBe(2);
      expect(run.json.errors[0].code, args.join(" ")).toBe(code);
    }
    const effect = ot(["write", "--server", "skid", "--profile", file, "--point", "speed", "--value", "25"]);
    expect(effect.json.errors[0].message).toContain("changes the speed of pump P1");
    expect(connections()).toEqual([]);
  });

  it("refuses a changed registry, an invalid entry, a mismatched client key and an existing run folder", async () => {
    const file = await profile("skid.json");
    const changed = ot(["read", "--server", "skid", "--profile", file], {
      VERA_REGISTRY_SHA256: "0".repeat(64),
    });
    expect(changed.code).toBe(2);
    expect(changed.json.errors[0].code).toBe("registry-changed");
    const other = ot(["read", "--server", "psu", "--profile", file]);
    expect(other.json.errors[0].code).toBe("server-unknown");
    await setRegistry({
      format: 1,
      resources: [{ alias: "skid", kind: "opcua-server", endpoint: "http://127.0.0.1:4840" }],
    });
    expect(ot(["read", "--server", "skid", "--profile", file]).json.errors[0].code).toBe("registry");
    await setRegistry();
    await copyFile(join(certs, "server-key.pem"), join(root, "pki", "client-key.pem"));
    const key = ot(["read", "--server", "skid", "--profile", file]);
    expect(key.code).toBe(2);
    expect(key.json.errors[0].code).toBe("client-certificate");
    await copyFile(join(certs, "client-key.pem"), join(root, "pki", "client-key.pem"));
    await mkdir(join(root, "electrical-automation-results", "fixed"), { recursive: true });
    const exists = ot(["read", "--server", "skid", "--profile", file, "--run-id", "fixed"]);
    expect(exists.json.errors[0].code).toBe("run-exists");
    expect(connections()).toEqual([]);
  });
});

describe("endpoints, certificates and server identity", { timeout: 90_000 }, () => {
  it("lists the endpoints with certificate thumbprints without a session and saves each certificate", async () => {
    const run = ot(["endpoints", "--server", "skid", "--profile", await profile("skid.json")]);
    expect(run.code, run.stdout).toBe(0);
    const pairs = run.json.endpoints.map((entry: Json) => `${entry.securityPolicy}/${entry.securityMode}`);
    expect(pairs.sort()).toEqual(["Basic256Sha256/SignAndEncrypt", "None/None"]);
    const thumbprint = sha256(join(certs, "server.der"));
    for (const entry of run.json.endpoints) {
      expect(entry).toMatchObject({ applicationUri: "urn:vera:test:server", certificateSha256: thumbprint });
      expect(sha256(join(root, run.json.resultPath, "..", entry.certificateFile))).toBe(thumbprint);
    }
    expect(run.json.endpoints.find((entry: Json) => entry.securityPolicy === "Basic256Sha256").pinned).toBe(
      true,
    );
    expect(requests("getendpoints")).toHaveLength(1);
    expect(requests("createsession")).toEqual([]);
  });

  it("refuses a server whose certificate differs from the pinned one before a session", async () => {
    await startServer({ cert: "server2" });
    const run = ot(["read", "--server", "skid", "--profile", await profile("skid.json"), "--point", "speed"]);
    expect(run.code, run.stdout).toBe(2);
    expect(run.json.errors[0]).toMatchObject({
      code: "server-certificate-changed",
      pinnedSha256: sha256(join(certs, "server.der")),
      presentedSha256: sha256(join(certs, "server2.der")),
    });
    expect(existsSync(join(root, run.json.resultPath, "..", "server-certificate-presented.der"))).toBe(true);
    expect(secureChannels()).toEqual([]);
    expect(requests("createsession")).toEqual([]);
  });

  it("never falls back to another security policy than the declared one", async () => {
    await startServer({ policies: ["None"] });
    const run = ot(["read", "--server", "skid", "--profile", await profile("skid.json"), "--point", "speed"]);
    expect(run.code, run.stdout).toBe(2);
    expect(run.json.errors[0].code).toBe("endpoint-not-offered");
    expect(run.json.errors[0].message).toContain("None/None");
    expect(requests("createsession")).toEqual([]);
  });

  it("checks the server's application URI before a session", async () => {
    await startServer({ applicationUri: "urn:other:server" });
    const run = ot(["read", "--server", "skid", "--profile", await profile("skid.json"), "--point", "speed"]);
    expect(run.code, run.stdout).toBe(2);
    expect(run.json.errors[0].code).toBe("identity-mismatch");
    expect(run.json.errors[0].message).toContain("urn:other:server");
    expect(secureChannels()).toEqual([]);
  });

  it("resolves nodes by namespace URI when indexes move, and refuses a missing namespace before any node request", async () => {
    await startServer({ padNamespaces: 2 });
    const moved = ot([
      "read",
      "--server",
      "skid",
      "--profile",
      await profile("plain.json", PLAIN_SKID()),
      "--point",
      "speed",
    ]);
    expect(moved.code, moved.stdout).toBe(0);
    expect(moved.json.session.namespaces[NS]).toBe(4);
    expect(point(moved, "speed")).toMatchObject({ value: 12.5, nodeId: "ns=4;s=Pump1.Speed" });
    await startServer({ namespace: "" });
    const missing = ot([
      "read",
      "--server",
      "skid",
      "--profile",
      await profile("plain.json", PLAIN_SKID()),
      "--point",
      "speed",
    ]);
    expect(missing.code, missing.stdout).toBe(2);
    expect(missing.json.errors[0].code).toBe("namespace-missing");
    // The only Read is the server's NamespaceArray.
    expect(requests("read")).toHaveLength(1);
  });

  it("reports a server that rejects the client certificate as authentication rejected, once", async () => {
    await startServer({ rejectClient: true });
    const run = ot([
      "read",
      "--server",
      "skid",
      "--profile",
      await profile("skid.json"),
      "--point",
      "speed",
      "--retries",
      "2",
    ]);
    expect(run.code, run.stdout).toBe(1);
    expect(run.json.errors[0].code).toBe("authentication-rejected");
    expect(secureChannels()).toHaveLength(1);
  });
});

describe("reads", { timeout: 90_000 }, () => {
  it("reads typed values with status and timestamps over a signed and encrypted channel", async () => {
    const names = ["speed", "mode", "count", "running", "label", "total", "ratio", "counter"];
    const run = ot([
      "read",
      "--server",
      "skid",
      "--profile",
      await profile("skid.json"),
      ...names.flatMap((name) => ["--point", name]),
    ]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.security).toMatchObject({
      policy: "Basic256Sha256",
      mode: "SignAndEncrypt",
      serverCertificateSha256: sha256(join(certs, "server.der")),
      clientCertificate: { sha256: sha256(join(certs, "client.der")) },
    });
    const expected: [string, unknown, string][] = [
      ["speed", 12.5, "Double"],
      ["mode", 7, "Int16"],
      ["count", -42, "Int32"],
      ["running", true, "Boolean"],
      ["label", "pump one", "String"],
      ["total", 2 ** 40 + 5, "UInt64"],
      ["ratio", 0.25, "Float"],
    ];
    for (const [name, value, type] of expected)
      expect(point(run, name), name).toMatchObject({
        value,
        variantType: type,
        status: { severity: "good" },
      });
    expect(point(run, "counter").variantType).toBe("UInt32");
    const speed = point(run, "speed");
    expect(speed).toMatchObject({ unit: "Hz", tag: "M1", status: { code: 0, name: "Good" } });
    expect(Date.parse(speed.sourceTimestamp)).toBeGreaterThan(0);
    expect(Date.parse(speed.serverTimestamp)).toBeGreaterThan(0);
    expect(resultOf(run).points).toHaveLength(names.length);
    expect(readFileSync(join(root, run.json.resultPath, "..", "report.md"), "utf8")).toContain("| speed |");
    expect(requests("encrypted").length).toBeGreaterThan(0);
  });

  it("reads PEM certificate and key files whatever their file names", async () => {
    await copyFile(join(certs, "server.crt"), join(root, "pki", "server.crt"));
    await copyFile(join(certs, "client.crt"), join(root, "pki", "client.crt"));
    await copyFile(join(certs, "client-key.pem"), join(root, "pki", "client.key"));
    const file = await profile(
      "pem.json",
      SKID({
        security: {
          ...SECURE,
          serverCertificate: "pki/server.crt",
          clientCertificate: "pki/client.crt",
          clientKey: "pki/client.key",
        },
      }),
    );
    const run = ot(["read", "--server", "skid", "--profile", file, "--point", "speed"]);
    expect(run.code, run.stdout).toBe(0);
    expect(point(run, "speed").value).toBe(12.5);
    expect(run.json.security.clientCertificate.sha256).toBe(sha256(join(certs, "client.der")));
  });

  it("fails a bad status and a type mismatch, and warns about an uncertain value", async () => {
    const file = await profile("skid.json");
    const run = ot([
      "read",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "sensor",
      "--point",
      "speed_int",
      "--point",
      "level",
    ]);
    expect(run.code, run.stdout).toBe(1);
    expect(run.json.status).toBe("fail");
    expect(point(run, "sensor")).toMatchObject({
      check: "fail",
      status: { name: "BadSensorFailure", severity: "bad" },
    });
    expect(point(run, "speed_int")).toMatchObject({ check: "fail", variantType: "Double" });
    expect(point(run, "level").status).toMatchObject({
      name: "UncertainLastUsableValue",
      severity: "uncertain",
    });
    const codes = run.json.errors.map((entry: Json) => entry.code);
    expect(codes).toEqual(expect.arrayContaining(["bad-status", "type-mismatch"]));
    expect(run.json.warnings.map((entry: Json) => entry.code)).toContain("uncertain");
  });

  it("puts the value on the wire as OPC UA encodes it, checked without the OPC UA library", async () => {
    const run = ot([
      "read",
      "--server",
      "skid",
      "--profile",
      await profile("plain.json", PLAIN_SKID()),
      "--point",
      "speed",
    ]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.warnings.map((entry: Json) => entry.code)).toContain("security-none");
    // ReadResponse (634): the Variant of 12.5 is the type byte 11 then the IEEE 754 double, little-endian.
    const responses = serverLog().filter((entry) => entry.dir === "s2c" && entry.type === 634);
    expect(responses.some((entry) => entry.hex.includes(`0b${doubleLE(12.5)}`))).toBe(true);
  });

  it("sends a read without an answer again at most --retries times, after a new session when the connection dropped", async () => {
    const file = await profile("plain.json", PLAIN_SKID());
    // The first Read of a session is its NamespaceArray; the fault starts with the second.
    await startServer({ faults: [{ request: "read", action: "delay", ms: 4000, skip: 1, times: -1 }] });
    const lost = ot([
      "read",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "speed",
      "--timeout",
      "1000",
      "--retries",
      "1",
    ]);
    expect(lost.code, lost.stdout).toBe(3);
    expect(lost.json.errors[0].code).toBe("timeout");
    expect(requests("read")).toHaveLength(3);
    await startServer({ faults: [{ request: "read", action: "drop", skip: 1, times: 1 }] });
    const again = ot([
      "read",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "speed",
      "--timeout",
      "1000",
      "--retries",
      "1",
    ]);
    expect(again.code, again.stdout).toBe(0);
    expect(point(again, "speed").value).toBe(12.5);
    // Two sessions: the first lost its connection with the Read, the second answered it.
    expect(requests("createsession")).toHaveLength(2);
    expect(requests("read")).toHaveLength(4);
  });
});

describe("writes and method calls", { timeout: 90_000 }, () => {
  it("writes a point with a declared effect when acknowledged, sends it once and reads it back once", async () => {
    const file = await profile("plain.json", PLAIN_SKID());
    const run = ot([
      "write",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "speed",
      "--value",
      "25",
      "--acknowledge-effect",
    ]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.write).toMatchObject({
      point: "speed",
      value: 25,
      readback: "confirmed",
      readbackValue: 25,
    });
    expect(run.json.lifecycle.physical).toBe("confirmed");
    const service = requests().filter(
      (entry) => !["opensecurechannel", "getendpoints"].includes(entry.request),
    );
    const kinds = service.map((entry) => entry.request);
    expect(kinds.filter((kind) => kind === "write")).toHaveLength(1);
    expect(kinds[kinds.indexOf("write") + 1]).toBe("read");
    // WriteRequest (673) carries the Variant of 25.0: type byte 11 then the double, little-endian.
    expect(requests("write")[0]?.hex).toContain(`0b${doubleLE(25)}`);
  });

  it("writes Int16, String and Float points over a signed and encrypted channel with readback", async () => {
    const file = await profile("skid.json");
    for (const [name, value, expected] of [
      ["mode", "-12", -12],
      ["label", "pump two", "pump two"],
      ["ratio", "0.1", 0.1],
    ] as const) {
      const run = ot(["write", "--server", "skid", "--profile", file, "--point", name, "--value", value]);
      expect(run.code, run.stdout).toBe(0);
      expect(run.json.write.readback, name).toBe("confirmed");
      if (typeof expected === "number") expect(run.json.write.readbackValue).toBeCloseTo(expected, 6);
      else expect(run.json.write.readbackValue).toBe(expected);
    }
  });

  it("reports a readback that differs as a mismatch with the state unknown", async () => {
    const run = ot([
      "write",
      "--server",
      "skid",
      "--profile",
      await profile("skid.json"),
      "--point",
      "clamped",
      "--value",
      "45",
    ]);
    expect(run.code, run.stdout).toBe(1);
    expect(run.json.errors[0].code).toBe("readback-mismatch");
    expect(run.json.write).toMatchObject({ readback: "mismatch", readbackValue: 40 });
    expect(run.json.lifecycle.physical).toBe("unknown");
  });

  it("refuses a write to a node of another data type or one the server keeps read-only, before writing", async () => {
    const file = await profile("plain.json", PLAIN_SKID());
    const typed = ot([
      "write",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "speed_int",
      "--value",
      "5",
    ]);
    expect(typed.code, typed.stdout).toBe(2);
    expect(typed.json.errors[0].code).toBe("type-mismatch");
    const locked = ot(["write", "--server", "skid", "--profile", file, "--point", "locked", "--value", "5"]);
    expect(locked.code, locked.stdout).toBe(2);
    expect(locked.json.errors[0].code).toBe("not-writable");
    expect(requests("write")).toEqual([]);
  });

  it("reports a write and a call the server refuses as failures, sent once", async () => {
    const file = await profile("plain.json", PLAIN_SKID());
    const write = ot([
      "write",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "guarded",
      "--value",
      "5",
      "--retries",
      "2",
    ]);
    expect(write.code, write.stdout).toBe(1);
    expect(write.json.errors[0].code).toBe("write-rejected");
    expect(requests("write")).toHaveLength(1);
    const call = ot([
      "call",
      "--server",
      "skid",
      "--profile",
      file,
      "--method",
      "start",
      "--arg",
      "speed=48",
      "--acknowledge-effect",
    ]);
    expect(call.code, call.stdout).toBe(1);
    expect(call.json.errors[0]).toMatchObject({ code: "call-rejected" });
    expect(call.json.errors[0].message).toContain("BadInvalidArgument");
    expect(requests("call")).toHaveLength(1);
  });

  it("calls a declared method once with typed arguments and reports its outputs", async () => {
    const file = await profile("plain.json", PLAIN_SKID());
    const run = ot([
      "call",
      "--server",
      "skid",
      "--profile",
      file,
      "--method",
      "start",
      "--arg",
      "speed=20",
      "--acknowledge-effect",
    ]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.call).toMatchObject({
      method: "start",
      inputs: { speed: 20 },
      outputs: [{ value: true, variantType: "Boolean" }],
    });
    expect(run.json.lifecycle.physical).toBe("unknown");
    expect(requests("call")).toHaveLength(1);
    expect(requests("call")[0]?.hex).toContain(`0b${doubleLE(20)}`);
  });

  it("never sends a write or a call again after its response was lost", async () => {
    const file = await profile("plain.json", PLAIN_SKID());
    await startServer({ faults: [{ request: "write", action: "drop" }] });
    const write = ot([
      "write",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "mode",
      "--value",
      "9",
      "--retries",
      "2",
    ]);
    expect(write.code, write.stdout).toBe(3);
    expect(write.json.errors[0].code).toBe("response-lost");
    expect(write.json.lifecycle.physical).toBe("unknown");
    expect(write.json.write.readback).toBe("not-evaluated");
    const kinds = requests().map((entry) => entry.request);
    expect(kinds.filter((kind) => kind === "write")).toHaveLength(1);
    expect(kinds.at(-1)).toBe("write");
    await startServer({ faults: [{ request: "call", action: "drop" }] });
    const call = ot([
      "call",
      "--server",
      "skid",
      "--profile",
      file,
      "--method",
      "start",
      "--arg",
      "speed=20",
      "--acknowledge-effect",
      "--retries",
      "2",
    ]);
    expect(call.code, call.stdout).toBe(3);
    expect(call.json.errors[0].code).toBe("response-lost");
    expect(requests("call")).toHaveLength(1);
    expect(requests().at(-1)?.request).toBe("call");
  });
});

describe("browse, subscribe and stop", { timeout: 90_000 }, () => {
  it("browses only from declared roots, within the depth and reference limit", async () => {
    const run = ot(["browse", "--server", "skid", "--profile", await profile("skid.json")]);
    expect(run.code, run.stdout).toBe(0);
    const nodes: Json[] = run.json.browse.nodes;
    expect(nodes.find((node) => node.browseName === "Speed")).toMatchObject({
      root: "pump",
      depth: 1,
      nodeId: N("Pump1.Speed"),
      nodeClass: "Variable",
      declared: "speed",
    });
    expect(nodes.find((node) => node.browseName === "Start")).toMatchObject({
      nodeClass: "Method",
      declared: "start",
    });
    expect(run.json.browse.truncated).toBe(false);
    const limited = ot([
      "browse",
      "--server",
      "skid",
      "--profile",
      await profile(
        "small.json",
        SKID({ browse: { roots: [{ name: "pump", node: N("Pump1") }], maxReferences: 3 } }),
      ),
    ]);
    expect(limited.code, limited.stdout).toBe(0);
    expect(limited.json.browse.nodes).toHaveLength(3);
    expect(limited.json.browse.truncated).toBe(true);
    const unknown = ot([
      "browse",
      "--server",
      "skid",
      "--profile",
      await profile("skid.json"),
      "--root",
      "plant",
    ]);
    expect(unknown.code).toBe(2);
    expect(unknown.json.errors[0].code).toBe("root-unknown");
  });

  it("subscribes for a bounded time into a CSV with statistics, and reports notifications beyond the bound as overflow", async () => {
    const file = await profile("skid.json");
    const run = ot([
      "subscribe",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "counter",
      "--point",
      "speed",
      "--duration",
      "2",
      "--interval",
      "200",
    ]);
    expect(run.code, run.stdout).toBe(0);
    const sub = run.json.subscription;
    expect(sub.rows).toBeGreaterThan(3);
    expect(sub.dropped).toBe(0);
    expect(sub.stats.counter).toMatchObject({ bad: 0 });
    expect(sub.stats.counter.samples).toBeGreaterThan(3);
    expect(sub.stats.speed).toMatchObject({ samples: 1, last: 12.5, lastStatus: "Good" });
    const csv = readFileSync(join(root, sub.file), "utf8").trim().split("\n");
    expect(csv[0]).toBe("time_s,point,value,status,severity,source_timestamp,server_timestamp");
    expect(csv).toHaveLength(sub.rows + 1);
    const over = ot([
      "subscribe",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "counter",
      "--duration",
      "2",
      "--interval",
      "100",
      "--max-notifications",
      "5",
    ]);
    expect(over.code, over.stdout).toBe(3);
    expect(over.json.errors[0].code).toBe("overflow");
    expect(over.json.subscription.rows).toBe(5);
    expect(over.json.subscription.dropped).toBeGreaterThan(0);
  });

  it("fails a subscription whose monitored item the server refuses", async () => {
    const document = SKID();
    document.points.push({ name: "ghost", node: N("Pump1.Ghost"), type: "Double" });
    const file = await profile("ghost.json", document);
    const run = ot([
      "subscribe",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "counter",
      "--point",
      "ghost",
      "--duration",
      "1",
      "--interval",
      "200",
    ]);
    expect(run.code, run.stdout).toBe(1);
    expect(run.json.errors[0]).toMatchObject({ code: "bad-status", points: ["ghost"] });
    expect(run.json.errors[0].message).toContain("BadNodeIdUnknown");
  });

  it("restores a subscription after a lost connection, marks the gap and values stale, and never reports it as pass", async () => {
    const file = await profile("plain.json", PLAIN_SKID());
    const cutAfterSample = async (runId: string, pending: Promise<Run>) => {
      try {
        const samples = join(root, "electrical-automation-results", runId, "notifications.csv");
        await expect
          .poll(() => (existsSync(samples) ? readFileSync(samples, "utf8") : ""), { timeout: 15_000 })
          .toContain(",Good,");
        await writeFile(`${logFile()}.cut`, "");
      } finally {
        await pending;
      }
      expect(serverLog()).toContainEqual(expect.objectContaining({ event: "cut", connections: 1 }));
    };
    const pending = otAsync([
      "subscribe",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "counter",
      "--duration",
      "5",
      "--interval",
      "200",
      "--run-id",
      "with-reconnect",
    ]);
    await cutAfterSample("with-reconnect", pending);
    const run = await pending;
    expect(run.code, run.stdout).toBe(3);
    expect(run.json.errors[0].code).toBe("gap");
    expect(run.json.subscription.gaps).toHaveLength(1);
    expect(run.json.subscription.reconnects).toBe(1);
    expect(requests("createsubscription")).toHaveLength(2);
    const csv = readFileSync(join(root, run.json.subscription.file), "utf8");
    expect(csv).toContain(",stale,");
    const gapEnd = run.json.subscription.gaps[0].to_s;
    const after = csv
      .trim()
      .split("\n")
      .slice(1)
      .filter((line) => Number(line.split(",")[0]) > gapEnd && line.includes(",Good,"));
    expect(after.length).toBeGreaterThan(0);
    // Without reconnects the connection stays lost.
    await startServer();
    const once = otAsync([
      "subscribe",
      "--server",
      "skid",
      "--profile",
      file,
      "--point",
      "counter",
      "--duration",
      "4",
      "--interval",
      "200",
      "--reconnects",
      "0",
      "--run-id",
      "without-reconnect",
    ]);
    await cutAfterSample("without-reconnect", once);
    const lost = await once;
    expect(lost.code, lost.stdout).toBe(3);
    expect(lost.json.errors[0].code).toBe("connection-lost");
    expect(requests("createsession")).toHaveLength(1);
  });

  it("stops a subscription at the next safe point when VERA asks, closing the session", async () => {
    const control = join(root, "control");
    await mkdir(control);
    const file = await profile("plain.json", PLAIN_SKID());
    const started = Date.now();
    const pending = otAsync(
      [
        "subscribe",
        "--server",
        "skid",
        "--profile",
        file,
        "--point",
        "counter",
        "--duration",
        "30",
        "--interval",
        "200",
      ],
      { VERA_RUN_CONTROL: control },
    );
    await sleep(2000);
    await writeFile(join(control, "stop"), "");
    const run = await pending;
    expect(Date.now() - started).toBeLessThan(8000);
    expect(run.code, run.stdout).toBe(3);
    expect(run.json.errors[0].code).toBe("stopped");
    expect(run.json.lifecycle).toMatchObject({ stopRequested: true, physical: "unchanged" });
    expect(run.json.lifecycle.phases).toEqual(["start", "identified", "acting", "released"]);
    expect(requests("closesession")).toHaveLength(1);
  });

  it("keeps the client private key out of the output and every result file", async () => {
    const file = await profile("skid.json");
    const keyLines = readFileSync(join(certs, "client-key.pem"), "utf8")
      .split("\n")
      .filter((line) => line && !line.startsWith("-----"));
    const runs = [
      ot(["read", "--server", "skid", "--profile", file, "--point", "speed"]),
      ot(["write", "--server", "skid", "--profile", file, "--point", "mode", "--value", "3"]),
    ];
    for (const run of runs) {
      expect(run.code, run.stdout).toBe(0);
      const text = `${run.stdout}\n${run.stderr}\n${runFolderText(run)}`;
      for (const line of keyLines) expect(text.includes(line)).toBe(false);
      expect(run.json.security.clientCertificate.subject).toContain("VERA test client");
    }
  });
});

describe("the runner reserves and supervises the server", { timeout: 90_000 }, () => {
  const program = () => manifest().programs["opcua-tool"] as NonNullable<PluginManifest["programs"][string]>;
  const leaseFolder = () => join(root, "leases");
  const runner = () =>
    new core.ProgramRunner({
      host: new core.NodeProcessHost(spawn),
      clock: { sleep },
      leases: new core.ResourceLeases({ root: leaseFolder(), app: "test" }),
    });
  async function request(args: string[], alias: string, timeoutMs?: number): Promise<core.RunRequest> {
    const claimed = await core.claimedResources(root, program(), args);
    if (!claimed) throw Error("no claim");
    return {
      sessionId: "s1",
      workbench: root,
      executable: python,
      args: [script, ...args],
      env: environment(),
      ...(timeoutMs ? { timeoutMs } : {}),
      background: true,
      lease: {
        claims: claimed.resources.map((resource) => ({ ...resource, actuates: args[0] === "write" })),
        graceMs: 5000,
        cleanup: { args: [script, "release", "--server", alias], timeoutMs: 30_000 },
      },
    };
  }

  it("keys a server by its endpoint host and port, which a second run finds BUSY", async () => {
    const claimed = await core.claimedResources(root, program(), ["endpoints", "--server", "skid"]);
    expect(claimed?.resources[0]).toMatchObject({
      kind: "opcua-server",
      resource: `opc.tcp://127.0.0.1:${port}/vera`,
      keys: [`opcua:127.0.0.1:${port}`],
    });
    const file = await profile("plain.json", PLAIN_SKID());
    const first = runner();
    const run = await first.start(
      await request(
        [
          "subscribe",
          "--server",
          "skid",
          "--profile",
          file,
          "--point",
          "counter",
          "--duration",
          "3",
          "--interval",
          "500",
        ],
        "skid",
      ),
    );
    await expect(
      runner().start(await request(["read", "--server", "skid", "--profile", file], "skid")),
    ).rejects.toMatchObject({
      code: "BUSY",
    });
    const result = await run.done;
    expect(result).toMatchObject({ exitCode: 0, cleanup: "none" });
  });

  it("runs the release cleanup after a timeout kills a write whose response never came, and sends nothing more", async () => {
    await startServer({ faults: [{ request: "write", action: "swallow", times: -1 }] });
    const file = await profile("plain.json", PLAIN_SKID());
    const run = await runner().start(
      await request(
        [
          "write",
          "--server",
          "skid",
          "--profile",
          file,
          "--point",
          "mode",
          "--value",
          "9",
          "--timeout",
          "5000",
        ],
        "skid",
        3000,
      ),
    );
    const result = await run.done;
    expect(result.timedOut).toBe(true);
    expect(result).toMatchObject({ physical: "unknown", cleanup: "failed" });
    expect(result.output.match(/"operation": "release"/g)).toHaveLength(1);
    expect(requests("write")).toHaveLength(1);
  });
});
