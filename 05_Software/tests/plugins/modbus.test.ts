// The modbus plugin without a Modbus device. Default tests check the package, the risk rules and modbus-tool against
// tests/support/modbus-test-sim.py, a Modbus TCP and RTU server written from the protocol specification without
// pymodbus, on 127.0.0.1 only. RTU cases reach the simulator's RTU port through a serial stand-in
// (tests/fixtures/modbus/fake-serial) that takes pyserial's place, so the helper's real pymodbus RTU client and framer
// run unchanged. This is offline evidence only, never proof of a real device. Expected values are computed here with
// Buffer, independently of the helper's codec. The runner block uses the real ProgramRunner, lease folder, Stop and
// cleanup run. The test Python needs pymodbus 3.16.2 and pyserial 3.5 (environment.md).
// REQ-DATA-50e0a9b5 REQ-DATA-1b28277d REQ-FUNC-2a73cba7 REQ-SEC-a7f6a654 REQ-SEC-a42fc641 REQ-FUNC-790aedb4
// REQ-REL-121dadfd REQ-FUNC-4b09ea07 REQ-FUNC-63a54b9e REQ-SEC-951e177c REQ-SEC-8f1607a3 REQ-FUNC-624e5832
// REQ-REL-1e178e18 REQ-REL-b1d51edb REQ-REL-663160ca REQ-SEC-b6c37755 REQ-FUNC-5dd07ae1 REQ-SEC-73a0137e
// REQ-FUNC-f22a5acc REQ-TEST-85cbd9f5
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const software = fileURLToPath(new URL("../../", import.meta.url));
const pluginFolder = join(software, "plugins", "modbus");
const scripts = join(pluginFolder, "scripts");
const script = join(scripts, "modbus_tool.py");
const fakeSerial = fileURLToPath(new URL("../fixtures/modbus/fake-serial/", import.meta.url));
const simulator = join(software, "tests", "support", "modbus-test-sim.py");
const windows = process.platform === "win32";
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
// biome-ignore lint/suspicious/noExplicitAny: printed JSON documents and fixture data, checked field by field.
type Json = Record<string, any>;

/** The test Python, which runs modbus-tool and the simulator; it needs pymodbus 3.16.2 and pyserial 3.5. */
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(
    name,
    ["-c", "import sys, pymodbus, serial; assert pymodbus.__version__ == '3.16.2'; print(sys.executable)"],
    { encoding: "utf8" },
  );
  if (found.status !== 0)
    throw new Error(
      `These tests need Python 3.11+ with pymodbus 3.16.2 and pyserial 3.5 as ${name}: ${found.stderr}`,
    );
  return found.stdout.trim();
})();

// Independent encodings of the fixture values: big-endian bytes, split into 16-bit registers.
const words = (buffer: Buffer): number[] =>
  Array.from({ length: buffer.length / 2 }, (_, index) => buffer.readUInt16BE(index * 2));
const int32 = (value: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(value);
  return words(b);
};
const float32 = (value: number) => {
  const b = Buffer.alloc(4);
  b.writeFloatBE(value);
  return words(b);
};
const swapBytes = (word: number) => ((word & 0xff) << 8) | (word >> 8);
const U64 = 0x0001020304050607n;
const u64Words = () => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(U64);
  return words(b);
};

const DATA = (): Json => {
  const holding: Record<number, number> = { 3: 250, 4: 0xfff6 };
  int32(-123456).forEach((word, index) => {
    holding[10 + index] = word;
  });
  int32(-123456)
    .reverse()
    .forEach((word, index) => {
      holding[12 + index] = word;
    });
  const input: Record<number, number> = { 8: 650, 10: 5 };
  float32(12.5).forEach((word, index) => {
    input[index] = word;
  });
  float32(12.5).forEach((word, index) => {
    input[2 + index] = swapBytes(word);
  });
  u64Words().forEach((word, index) => {
    input[4 + index] = word;
  });
  return { "holding-register": holding, "input-register": input, coil: { 0: 0 }, "discrete-input": { 0: 1 } };
};
const IDENTITY = { vendor: "VERA Test", product: "SIM-1", revision: "1.0" };

const VFD = (fields: Json = {}): Json => ({
  format: 1,
  name: "Pump VFD",
  addressBase: 0,
  points: [
    {
      name: "speed_ref",
      table: "holding-register",
      address: 3,
      type: "uint16",
      scale: 0.1,
      unit: "Hz",
      writable: true,
      min: 0,
      max: 50,
      effect: "changes the speed of pump P1",
      tolerance: 0.5,
      tag: "M1",
    },
    {
      name: "setpoint",
      table: "holding-register",
      address: 4,
      type: "int16",
      writable: true,
      min: -100,
      max: 100,
    },
    { name: "word_hf", table: "holding-register", address: 10, type: "int32" },
    { name: "word_lf", table: "holding-register", address: 12, type: "int32", wordOrder: "low-first" },
    { name: "power", table: "input-register", address: 0, type: "float32", unit: "kW", tolerance: 0.2 },
    { name: "power_lb", table: "input-register", address: 2, type: "float32", byteOrder: "little" },
    { name: "counter", table: "input-register", address: 4, type: "uint64" },
    {
      name: "temp",
      table: "input-register",
      address: 8,
      type: "int16",
      scale: 0.1,
      offset: -40,
      unit: "degC",
    },
    { name: "fault_latch", table: "input-register", address: 10, type: "uint16", readClears: true },
    { name: "run", table: "coil", address: 0, type: "bool", writable: true, effect: "starts pump P1" },
    { name: "ready", table: "discrete-input", address: 0, type: "bool" },
    {
      name: "cmd",
      table: "holding-register",
      address: 20,
      type: "uint16",
      writable: true,
      min: 0,
      max: 10,
      readback: false,
    },
    {
      name: "limit",
      table: "holding-register",
      address: 22,
      type: "uint32",
      writable: true,
      min: 0,
      max: 100000,
    },
    {
      name: "level",
      table: "holding-register",
      address: 30,
      type: "uint16",
      writable: true,
      min: 0,
      max: 1000,
    },
  ],
  ...fields,
});

let simProcess: ChildProcess | undefined;
let simFolder = "";
let ports = { tcp: 0, rtu: 0 };
let generation = 0;
let root = "";

const simLog = (): Json[] =>
  existsSync(join(simFolder, "log.jsonl"))
    ? readFileSync(join(simFolder, "log.jsonl"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
const requests = (fn?: number) =>
  simLog().filter((entry) => entry.function !== undefined && (fn === undefined || entry.function === fn));
async function sim(fields: Json = {}) {
  generation++;
  await rm(join(simFolder, "log.jsonl"), { force: true });
  await writeFile(
    join(simFolder, "control.json"),
    JSON.stringify({ generation, units: [1, 3], data: DATA(), identity: IDENTITY, ...fields }),
  );
}
const register = (table: string, address: number) =>
  // The simulator's store is not exposed; read it through one FC 3 request of its own: the helper never runs here.
  readThroughSim(table, address);
function readThroughSim(table: string, address: number): number {
  const fn = { coil: 1, "discrete-input": 2, "holding-register": 3, "input-register": 4 }[table];
  const out = spawnSync(
    python,
    [
      "-c",
      [
        "import socket, struct, sys",
        `s = socket.create_connection(('127.0.0.1', ${ports.tcp}))`,
        `s.sendall(struct.pack('>HHHBBHH', 7, 0, 6, 1, ${fn}, ${address}, 1))`,
        "r = s.recv(64)",
        `print(r[9] if ${fn} in (1, 2) else struct.unpack('>H', r[9:11])[0])`,
      ].join("\n"),
    ],
    { encoding: "utf8" },
  );
  return Number(out.stdout.trim());
}

const REGISTRY = (): Json => ({
  format: 1,
  resources: [
    { alias: "vfd", kind: "modbus-device", transport: "tcp", host: "127.0.0.1", port: ports.tcp, unit: 1 },
    {
      alias: "vfd-id",
      kind: "modbus-device",
      transport: "tcp",
      host: "127.0.0.1",
      port: ports.tcp,
      unit: 1,
      identity: { vendor: IDENTITY.vendor, product: IDENTITY.product },
    },
    {
      alias: "vfd-other",
      kind: "modbus-device",
      transport: "tcp",
      host: "127.0.0.1",
      port: ports.tcp,
      unit: 1,
      identity: { product: "OTHER-9" },
    },
    {
      alias: "meter",
      kind: "modbus-device",
      transport: "rtu",
      resource: "COM91",
      baud: 19200,
      parity: "even",
      unit: 3,
    },
    { alias: "psu", kind: "visa", resource: "TCPIP::10.0.0.9::INSTR", profile: "generic-psu" },
  ],
});
const paths = () => ({ registry: join(root, "lab", "resources.json") });
async function setRegistry(document: Json = REGISTRY()) {
  await writeFile(paths().registry, JSON.stringify(document));
}
async function profile(name: string, document: Json = VFD()) {
  await writeFile(join(root, "modbus", name), JSON.stringify(document));
  return `modbus/${name}`;
}

function environment(extra: Record<string, string> = {}): Record<string, string> {
  return {
    PYTHONPATH: fakeSerial,
    PYTHONUTF8: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    MODBUS_REGISTRY: paths().registry,
    VERA_FAKE_SERIAL: JSON.stringify({ COM91: ports.rtu }),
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
function mt(args: string[], extra: Record<string, string> = {}): Run {
  const result = spawnSync(python, [script, ...args], {
    cwd: root,
    env: { ...cleanEnv(), ...environment(extra) },
    encoding: "utf8",
    timeout: 90_000,
  });
  return parseRun(result.status, result.stdout ?? "", result.stderr ?? "");
}
function mtAsync(args: string[], extra: Record<string, string> = {}): Promise<Run> {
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

beforeAll(async () => {
  simFolder = await mkdtemp(join(tmpdir(), "vera-modbus-sim-"));
  await sim();
  simProcess = spawn(
    python,
    [simulator, "--control", join(simFolder, "control.json"), "--log", join(simFolder, "log.jsonl")],
    {
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  ports = await new Promise((resolve, reject) => {
    let text = "";
    simProcess?.stdout?.on("data", (chunk) => {
      text += chunk;
      const line = text.split("\n").find((value) => value.startsWith("READY "));
      if (line) resolve(JSON.parse(line.slice(6)));
    });
    simProcess?.once("exit", (code) => reject(Error(`simulator exited ${code}`)));
  });
}, 30_000);
afterAll(async () => {
  simProcess?.kill();
  await rm(simFolder, { recursive: true, force: true, maxRetries: 5 });
});
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "vera-modbus-")));
  await mkdir(join(root, "lab"));
  await mkdir(join(root, "modbus"));
  await mkdir(join(root, ".vera"));
  await setRegistry();
  await sim();
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("package", () => {
  it("publishes the official modbus package with one pinned helper, a supervised resource, skills, help, catalog and pack", async () => {
    const m = manifest();
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(m).toMatchObject({ id: "modbus", platforms: ["windows-x64", "linux-x64"] });
    expect(Object.keys(m.programs)).toEqual(["modbus-tool"]);
    const program = m.programs["modbus-tool"];
    expect(program?.install).toEqual({ script: "scripts/modbus_tool.py" });
    expect(program?.resources).toEqual({
      option: "--device",
      kinds: ["modbus-device"],
      grace: 5,
      cleanup: ["release"],
      cleanupTimeout: 30,
    });
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the manifest placeholder, compared literally.
    expect(program?.env).toEqual({ MODBUS_REGISTRY: "${workbench}/lab/resources.json" });
    expect(readFileSync(script, "utf8")).toContain('dependencies = ["pymodbus==3.16.2", "pyserial==3.5"]');
    const catalog = parse(readFileSync(join(software, "plugins", "catalog.yaml"), "utf8"));
    expect(catalog.official).toContain("modbus");
    const packs = parse(readFileSync(join(software, "plugins", "packs.yaml"), "utf8"));
    const industrial = packs.find((pack: { id: string }) => pack.id === "industrial");
    expect(industrial.groups).toContainEqual({
      name: "Modbus RTU and TCP",
      plugins: ["modbus"],
      default: true,
    });
    expect(await core.checkCatalogSource(join(software, "plugins"))).toEqual([]);
    for (const locale of ["en", "ro", "de", "fr"])
      expect(existsSync(join(pluginFolder, "help", `${locale}.md`)), locale).toBe(true);
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await store.install(pluginFolder);
    const installed = await store.load("modbus");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const names = (await skills.list())
      .filter((skill) => skill.plugin === "modbus")
      .map((skill) => skill.name);
    expect(names.sort()).toEqual(["modbus-devices", "modbus-profiles"]);
    const devices = (await skills.read("plugin", "modbus-devices")).content;
    for (const text of [
      "identify",
      "--clears",
      "--acknowledge-effect",
      "response-lost",
      "capture",
      "compare",
      "BUSY",
    ])
      expect(devices).toContain(text);
    const profiles = (await skills.read("plugin", "modbus-profiles")).content;
    for (const text of ["addressBase", "wordOrder", "readClears", "writable", "effect", "40001"])
      expect(profiles).toContain(text);
    for (const file of readdirSync(join(pluginFolder, "profiles"))) {
      await writeFile(join(root, "modbus", file), readFileSync(join(pluginFolder, "profiles", file)));
      expect(mt(["capabilities", "--profile", `modbus/${file}`]).code, file).toBe(0);
    }
  });

  it("classifies every operation at its highest effect, reads that clear a register as device-write", () => {
    const m = manifest();
    const risk = (line: string) => {
      const [program, ...args] = line.split(" ");
      return classifyCommand(m.rules ?? [], program as string, args).risk;
    };
    const expected: [string, string][] = [
      ["modbus-tool --version", "safe"],
      ["modbus-tool --help", "safe"],
      ["modbus-tool capabilities", "safe"],
      ["modbus-tool capabilities --profile modbus/vfd.json", "safe"],
      ["modbus-tool compare --baseline a --candidate b", "safe"],
      ["modbus-tool release --device vfd", "safe"],
      ["modbus-tool identify --device vfd", "device-read"],
      ["modbus-tool read --device vfd --profile p.json --point power", "device-read"],
      ["modbus-tool capture --device vfd --profile p.json --duration 5 --interval 500", "device-read"],
      ["modbus-tool read --clears --device vfd --profile p.json", "device-write"],
      ["modbus-tool read --device vfd --profile p.json --clears", "device-write"],
      [
        "modbus-tool capture --device vfd --profile p.json --duration 5 --interval 500 --clears",
        "device-write",
      ],
      ["modbus-tool write --device vfd --profile p.json --point speed_ref --value 25", "device-write"],
    ];
    for (const [line, level] of expected) expect(risk(line), line).toBe(level);
  });

  it("offers no raw function, frame or scan operation and carries workspace.py as a byte-identical copy", async () => {
    for (const args of [
      ["scan"],
      ["raw"],
      ["read", "--device", "vfd", "--profile", "p.json", "--function", "8"],
    ]) {
      const run = mt(args);
      expect(run.code, args.join(" ")).toBe(2);
      expect(run.json.errors[0].code).toBe("arguments");
    }
    expect(requests()).toEqual([]);
    expect(mt(["--version"]).stdout.trim()).toMatch(/^modbus-tool \d+\.\d+\.\d+$/);
    const ours = await readFile(join(scripts, "modbus_support", "workspace.py"));
    const shared = await readFile(
      join(software, "plugins", "bus-tools", "scripts", "bus_support", "workspace.py"),
    );
    expect(ours.equals(shared)).toBe(true);
  });
});

describe("profiles, arguments and refusals before any device contact", { timeout: 90_000 }, () => {
  it("describes the backend and a profile without contacting a device, and warns about 4xxxx notation", async () => {
    const run = mt(["capabilities", "--profile", await profile("vfd.json")]);
    expect(run.code).toBe(0);
    expect(run.json.backend).toMatchObject({ pymodbus: "3.16.2", functions: [1, 2, 3, 4, 5, 6, 16, 43] });
    expect(run.json.profile).toMatchObject({ name: "Pump VFD", addressBase: 0 });
    expect(run.json.profile.points).toHaveLength(14);
    const notation = mt([
      "capabilities",
      "--profile",
      await profile("legacy.json", {
        format: 1,
        name: "legacy",
        addressBase: 1,
        points: [{ name: "speed", table: "holding-register", address: 40004, type: "uint16" }],
      }),
    ]);
    expect(notation.code).toBe(0);
    expect(notation.json.warnings.map((w: Json) => w.code)).toContain("register-notation");
    const large = mt([
      "capabilities",
      "--profile",
      await profile("large.json", {
        format: 1,
        name: "large",
        addressBase: 0,
        note: "a meter with many registers",
        points: Array.from({ length: 200 }, (_, index) => ({
          name: `p${index}`,
          table: "holding-register",
          address: index,
          type: "uint16",
          writable: true,
          min: 0,
          max: 100,
          effect: "changes a setting of the fictional meter",
        })),
      }),
    ]);
    expect(large.code).toBe(0);
    expect(large.stdout.length).toBeLessThan(12_000);
    expect(large.json).toMatchObject({
      status: "pass",
      omittedFromOutput: { "profile.points": expect.any(Number) },
    });
    expect(requests()).toEqual([]);
  });

  it("refuses invalid profiles, points and arguments with exit 2 before any request", async () => {
    const base = VFD();
    const variant = (change: (doc: Json) => void) => {
      const doc = structuredClone(base);
      change(doc);
      return doc;
    };
    const profiles: [string, Json][] = [
      ["unknown key", variant((d) => (d.points[0].colour = "red"))],
      ["bool register", variant((d) => (d.points[1].type = "bool"))],
      ["address past 65535", variant((d) => (d.points[6].address = 65533))],
      ["no addressBase", variant((d) => delete d.addressBase)],
      ["writable input register", variant((d) => (d.points[4].writable = true))],
      ["writable without limits", variant((d) => delete d.points[1].max)],
      ["duplicate name", variant((d) => (d.points[1].name = "speed_ref"))],
      ["format 2", variant((d) => (d.format = 2))],
      ["note not text", variant((d) => (d.note = { a: [1, 2] }))],
    ];
    for (const [label, doc] of profiles) {
      const run = mt(["read", "--device", "vfd", "--profile", await profile("bad.json", doc)]);
      expect(run.code, label).toBe(2);
      expect(run.json.status, label).toBe("blocked");
      expect(run.json.errors[0].code, label).toBe("profile");
    }
    const vfd = await profile("vfd.json");
    const calls: [string, string[], string][] = [
      ["unknown point", ["read", "--device", "vfd", "--profile", vfd, "--point", "nope"], "point-unknown"],
      [
        "write read-only",
        ["write", "--device", "vfd", "--profile", vfd, "--point", "word_hf", "--value", "1"],
        "not-writable",
      ],
      [
        "duration",
        ["capture", "--device", "vfd", "--profile", vfd, "--duration", "3501", "--interval", "1000"],
        "arguments",
      ],
      [
        "cycles",
        ["capture", "--device", "vfd", "--profile", vfd, "--duration", "3500", "--interval", "100"],
        "arguments",
      ],
      ["timeout", ["read", "--device", "vfd", "--profile", vfd, "--timeout", "50"], "arguments"],
      ["retries", ["read", "--device", "vfd", "--profile", vfd, "--retries", "3"], "arguments"],
      ["unknown alias", ["read", "--device", "ghost", "--profile", vfd], "device-unknown"],
      ["other kind", ["identify", "--device", "psu"], "device-unknown"],
      ["profile outside", ["read", "--device", "vfd", "--profile", "../vfd.json"], "path"],
      [
        "read time budget",
        ["read", "--device", "vfd", "--profile", vfd, "--timeout", "10000", "--retries", "2"],
        "time-budget",
      ],
      [
        "capture time budget",
        [
          "capture",
          "--device",
          "vfd",
          "--profile",
          vfd,
          "--duration",
          "3500",
          "--interval",
          "1000",
          "--timeout",
          "10000",
        ],
        "time-budget",
      ],
    ];
    for (const [label, args, code] of calls) {
      const run = mt(args);
      expect(run.code, label).toBe(2);
      expect(run.json.errors[0].code, label).toBe(code);
    }
    expect(requests()).toEqual([]);
  });

  it("refuses a registry that changed after approval, an invalid entry and an existing run folder", async () => {
    const vfd = await profile("vfd.json");
    const changed = mt(["read", "--device", "vfd", "--profile", vfd], {
      VERA_REGISTRY_SHA256: "0".repeat(64),
    });
    expect(changed.code).toBe(2);
    expect(changed.json.errors[0].code).toBe("registry-changed");
    const registry = REGISTRY();
    registry.resources[0].unit = 0;
    await setRegistry(registry);
    const broadcast = mt(["identify", "--device", "vfd"]);
    expect(broadcast.code).toBe(2);
    expect(broadcast.json.errors[0].code).toBe("registry");
    await setRegistry();
    const hash = createHash("sha256").update(readFileSync(paths().registry)).digest("hex");
    expect(
      mt(["read", "--device", "vfd", "--profile", vfd, "--point", "power", "--run-id", "r1"], {
        VERA_REGISTRY_SHA256: hash,
      }).code,
    ).toBe(0);
    await sim();
    const again = mt(["read", "--device", "vfd", "--profile", vfd, "--point", "power", "--run-id", "r1"]);
    expect(again.code).toBe(2);
    expect(again.json.errors[0].code).toBe("run-exists");
    expect(requests()).toEqual([]);
  });
});

describe("reads against the simulator", { timeout: 90_000 }, () => {
  it("reads every declared point over TCP as typed engineering values with words, frames and a run folder", async () => {
    const run = mt(["read", "--device", "vfd", "--profile", await profile("vfd.json")]);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.json).toMatchObject({
      format: 1,
      kind: "modbus-tool-result",
      operation: "read",
      status: "pass",
    });
    expect(run.json.device).toMatchObject({ alias: "vfd", transport: "tcp", unit: 1 });
    expect(point(run, "speed_ref")).toMatchObject({
      value: 25,
      unit: "Hz",
      tag: "M1",
      words: ["00fa"],
      function: 3,
      pdu: 3,
    });
    expect(point(run, "setpoint").value).toBe(-10);
    expect(point(run, "word_hf").value).toBe(-123456);
    expect(point(run, "word_lf").value).toBe(-123456);
    expect(point(run, "power")).toMatchObject({ value: 12.5, unit: "kW", function: 4 });
    expect(point(run, "power_lb").value).toBe(12.5);
    expect(point(run, "counter").value).toBe(Number(U64));
    const hex = (list: number[]) => list.map((word) => word.toString(16).padStart(4, "0"));
    expect(point(run, "setpoint").words).toEqual(["fff6"]);
    expect(point(run, "word_hf").words).toEqual(hex(int32(-123456)));
    expect(point(run, "word_lf").words).toEqual(hex(int32(-123456).reverse()));
    expect(point(run, "power").words).toEqual(hex(float32(12.5)));
    expect(point(run, "power_lb").words).toEqual(hex(float32(12.5).map(swapBytes)));
    expect(point(run, "counter").words).toEqual(hex(u64Words()));
    expect(point(run, "temp").words).toEqual(["028a"]);
    expect(point(run, "temp").value).toBeCloseTo(25, 9);
    expect(point(run, "run")).toMatchObject({ value: false, function: 1 });
    expect(point(run, "ready")).toMatchObject({ value: true, function: 2 });
    expect(point(run, "fault_latch")).toBeUndefined();
    expect(run.json.identity).toMatchObject({ checked: false });
    expect(run.json.warnings.map((w: Json) => w.code)).toContain("identity-not-declared");
    expect(run.json.lifecycle).toMatchObject({ physical: "unchanged" });
    expect(run.json.frames.length).toBeGreaterThanOrEqual(2);
    expect(run.json.frames[0]).toMatchObject({ dir: "tx" });
    const saved = resultOf(run);
    expect(saved.points).toHaveLength(13);
    expect(
      readFileSync(join(root, run.json.resultPath.replace("result.json", "report.md")), "utf8"),
    ).toContain("speed_ref");
    const sent = requests();
    expect(sent.length).toBe(13);
    expect(new Set(sent.map((entry) => entry.function))).toEqual(new Set([1, 2, 3, 4]));
    expect(sent.every((entry) => entry.unit === 1 && entry.transport === "tcp")).toBe(true);
  });

  it("reads over RTU through the serial line the same points as over TCP, and with base-1 addressing", async () => {
    const vfd = await profile("vfd.json");
    const tcp = mt(["read", "--device", "vfd", "--profile", vfd]);
    expect(tcp.code).toBe(0);
    await sim();
    const run = mt(["read", "--device", "meter", "--profile", vfd]);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.json.device).toMatchObject({ alias: "meter", transport: "rtu", unit: 3 });
    expect(run.json.points).toEqual(tcp.json.points);
    expect(point(run, "power")).toMatchObject({ value: 12.5, words: ["4148", "0000"] });
    expect(requests()).toHaveLength(13);
    expect(requests().every((entry) => entry.transport === "rtu" && entry.unit === 3)).toBe(true);
    await sim();
    const one = mt([
      "read",
      "--device",
      "vfd",
      "--profile",
      await profile("one.json", {
        format: 1,
        name: "base 1",
        addressBase: 1,
        points: [{ name: "speed", table: "holding-register", address: 4, type: "uint16" }],
      }),
    ]);
    expect(one.code).toBe(0);
    expect(point(one, "speed")).toMatchObject({ value: 250, pdu: 3 });
    expect(requests(3)[0]).toMatchObject({ address: 3 });
  });

  it("reads a register that clears only when named with --clears, and sends that read once", async () => {
    const vfd = await profile("vfd.json");
    const named = mt(["read", "--device", "vfd", "--profile", vfd, "--point", "fault_latch"]);
    expect(named.code).toBe(2);
    expect(named.json.errors[0].code).toBe("read-clears");
    const run = mt(["read", "--device", "vfd", "--profile", vfd, "--point", "fault_latch", "--clears"]);
    expect(run.code).toBe(0);
    expect(point(run, "fault_latch").value).toBe(5);
    await sim({ faults: [{ function: 4, action: "drop", times: -1 }] });
    const lost = mt([
      "read",
      "--device",
      "vfd",
      "--profile",
      vfd,
      "--point",
      "fault_latch",
      "--clears",
      "--retries",
      "2",
      "--timeout",
      "300",
    ]);
    expect(lost.code).toBe(3);
    expect(lost.json.errors[0].code).toBe("timeout");
    expect(requests(4)).toHaveLength(1);
  });

  it("retries a plain read that timed out at most --retries times", async () => {
    const vfd = await profile("vfd.json");
    await sim({ faults: [{ function: 3, action: "drop", times: 1 }] });
    const once = mt([
      "read",
      "--device",
      "vfd",
      "--profile",
      vfd,
      "--point",
      "speed_ref",
      "--timeout",
      "300",
    ]);
    expect(once.code).toBe(0);
    expect(requests(3)).toHaveLength(2);
    await sim({ faults: [{ function: 3, action: "drop", times: -1 }] });
    const never = mt([
      "read",
      "--device",
      "vfd",
      "--profile",
      vfd,
      "--point",
      "speed_ref",
      "--timeout",
      "300",
      "--retries",
      "2",
    ]);
    expect(never.code).toBe(3);
    expect(never.json).toMatchObject({ status: "incomplete" });
    expect(never.json.errors[0].code).toBe("timeout");
    expect(requests(3)).toHaveLength(3);
  });

  it("takes an answer with another function code for no answer, as a late reply to an earlier request would be", async () => {
    const vfd = await profile("vfd.json");
    await sim({ faults: [{ function: 3, action: "mismatch", times: 1 }] });
    const retried = mt([
      "read",
      "--device",
      "meter",
      "--profile",
      vfd,
      "--point",
      "speed_ref",
      "--timeout",
      "300",
    ]);
    expect(retried.code, retried.stdout).toBe(0);
    expect(point(retried, "speed_ref").value).toBe(25);
    expect(requests(3)).toHaveLength(2);
    await sim({ faults: [{ function: 3, action: "mismatch", times: -1 }] });
    const never = mt(["read", "--device", "vfd", "--profile", vfd, "--point", "speed_ref", "--retries", "0"]);
    expect(never.code).toBe(3);
    expect(never.json.errors[0].code).toBe("timeout");
    expect(requests(3)).toHaveLength(1);
  });

  it("reports an exception response as a failure without sending it again", async () => {
    const run = mt([
      "read",
      "--device",
      "vfd",
      "--profile",
      await profile("far.json", {
        format: 1,
        name: "far",
        addressBase: 0,
        points: [{ name: "far", table: "holding-register", address: 5000, type: "uint16" }],
      }),
      "--retries",
      "2",
    ]);
    expect(run.code).toBe(1);
    expect(run.json.status).toBe("fail");
    expect(run.json.errors[0]).toMatchObject({
      code: "exception",
      function: 3,
      exceptionCode: 2,
      exceptionName: "illegal-data-address",
    });
    expect(requests(3)).toHaveLength(1);
  });

  it("checks a declared identity before any point request", async () => {
    const vfd = await profile("vfd.json");
    const undeclared = mt(["identify", "--device", "vfd"]);
    expect(undeclared.code).toBe(0);
    expect(undeclared.json.identity).toMatchObject({ checked: false, reported: IDENTITY });
    expect(undeclared.json.warnings.map((w: Json) => w.code)).toContain("identity-not-declared");
    await sim();
    const ok = mt(["identify", "--device", "vfd-id"]);
    expect(ok.code).toBe(0);
    expect(ok.json.identity).toMatchObject({ checked: true, matches: true, reported: IDENTITY });
    expect(requests().map((entry) => entry.function)).toEqual([43]);
    await sim();
    expect(mt(["read", "--device", "vfd-id", "--profile", vfd, "--point", "power"]).code).toBe(0);
    expect(requests().map((entry) => entry.function)).toEqual([43, 4]);
    await sim();
    const other = mt(["identify", "--device", "vfd-other"]);
    expect(other.code).toBe(1);
    expect(other.json.errors[0].code).toBe("identity-mismatch");
    for (const args of [
      ["read", "--device", "vfd-other", "--profile", vfd, "--point", "power"],
      ["write", "--device", "vfd-other", "--profile", vfd, "--point", "setpoint", "--value", "7"],
    ]) {
      const run = mt(args);
      expect(run.code, args[0]).toBe(2);
      expect(run.json.errors[0].code).toBe("identity-mismatch");
    }
    expect(requests().every((entry) => entry.function === 43)).toBe(true);
    await sim({ identity: null });
    const unknown = mt(["read", "--device", "vfd-id", "--profile", vfd, "--point", "power"]);
    expect(unknown.code).toBe(2);
    expect(unknown.json.errors[0].code).toBe("identity-unknown");
    expect(requests().map((entry) => entry.function)).toEqual([43]);
  });

  it("warns when VERA recorded the device state unknown before this run", async () => {
    const run = mt(["read", "--device", "vfd", "--profile", await profile("vfd.json"), "--point", "power"], {
      VERA_RESOURCE_STATE: JSON.stringify({
        vfd: { state: "unknown", since: "2026-12-01T10:00:00Z", runId: "x", reason: "holder-lost" },
      }),
    });
    expect(run.code).toBe(0);
    expect(run.json.warnings.map((w: Json) => w.code)).toContain("previous-state-unknown");
  });
});

describe("writes against the simulator", { timeout: 90_000 }, () => {
  it("refuses writes outside a point's declaration before any request", async () => {
    const vfd = await profile("vfd.json");
    const cases: [string, string, string][] = [
      ["power", "1", "not-writable"],
      ["word_hf", "1", "not-writable"],
      ["setpoint", "101", "out-of-range"],
      ["setpoint", "1.5", "not-representable"],
      ["speed_ref", "51", "out-of-range"],
      ["speed_ref", "1.23", "not-representable"],
      ["run", "maybe", "invalid-value"],
    ];
    for (const [name, value, code] of cases) {
      const run = mt([
        "write",
        "--device",
        "vfd",
        "--profile",
        vfd,
        "--point",
        name,
        "--value",
        value,
        "--acknowledge-effect",
      ]);
      expect(run.code, `${name}=${value}`).toBe(2);
      expect(run.json.errors[0].code, `${name}=${value}`).toBe(code);
    }
    expect(requests()).toEqual([]);
    expect(register("holding-register", 4)).toBe(0xfff6);
  });

  it("writes a point with a declared effect only when the call acknowledges it", async () => {
    const vfd = await profile("vfd.json");
    const refused = mt(["write", "--device", "vfd", "--profile", vfd, "--point", "run", "--value", "on"]);
    expect(refused.code).toBe(2);
    expect(refused.json.errors[0]).toMatchObject({ code: "effect-not-acknowledged" });
    expect(refused.json.errors[0].message).toContain("starts pump P1");
    expect(requests()).toEqual([]);
    const run = mt([
      "write",
      "--device",
      "vfd",
      "--profile",
      vfd,
      "--point",
      "run",
      "--value",
      "on",
      "--acknowledge-effect",
    ]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.write).toMatchObject({
      point: "run",
      value: true,
      function: 5,
      readback: "confirmed",
      effect: "starts pump P1",
    });
    expect(register("coil", 0)).toBe(1);
  });

  it("confirms writes by reading the point back, and reports a mismatch or a point without readback", async () => {
    const vfd = await profile("vfd.json");
    const speed = mt([
      "write",
      "--device",
      "vfd",
      "--profile",
      vfd,
      "--point",
      "speed_ref",
      "--value",
      "42.5",
      "--acknowledge-effect",
    ]);
    expect(speed.code, speed.stdout).toBe(0);
    expect(speed.json.write).toMatchObject({ function: 6, words: ["01a9"], readback: "confirmed" });
    expect(speed.json.lifecycle.physical).toBe("confirmed");
    expect(requests().map((entry) => entry.function)).toEqual([6, 3]);
    await sim();
    const limit = mt(["write", "--device", "vfd", "--profile", vfd, "--point", "limit", "--value", "70000"]);
    expect(limit.code).toBe(0);
    expect(limit.json.write).toMatchObject({ function: 16, readback: "confirmed" });
    expect(requests(16)[0]?.values).toEqual([1, 70000 - 65536]);
    await sim({ clamp: { address: 30, max: 100 } });
    const clamped = mt(["write", "--device", "vfd", "--profile", vfd, "--point", "level", "--value", "500"]);
    expect(clamped.code).toBe(1);
    expect(clamped.json.errors[0].code).toBe("readback-mismatch");
    expect(clamped.json.lifecycle.physical).toBe("unknown");
    await sim();
    const cmd = mt(["write", "--device", "vfd", "--profile", vfd, "--point", "cmd", "--value", "3"]);
    expect(cmd.code).toBe(0);
    expect(cmd.json.write.readback).toBe("not-evaluated");
    expect(cmd.json.lifecycle.physical).toBe("unknown");
    expect(requests().map((entry) => entry.function)).toEqual([6]);
  });

  it("never sends a write again after its response was lost", async () => {
    await sim({ faults: [{ function: 6, action: "drop", times: -1 }] });
    const run = mt([
      "write",
      "--device",
      "vfd",
      "--profile",
      await profile("vfd.json"),
      "--point",
      "setpoint",
      "--value",
      "7",
      "--retries",
      "2",
      "--timeout",
      "300",
    ]);
    expect(run.code).toBe(3);
    expect(run.json.status).toBe("incomplete");
    expect(run.json.errors[0].code).toBe("response-lost");
    expect(run.json.errors[0].message).toMatch(/may have been applied/);
    expect(run.json.lifecycle.physical).toBe("unknown");
    expect(requests()).toHaveLength(1);
    expect(register("holding-register", 4)).toBe(7);
  });

  it("reads a written point back exactly once, also a point that clears when read", async () => {
    const latch = await profile("latch.json", {
      format: 1,
      name: "latch",
      addressBase: 0,
      points: [
        {
          name: "latch",
          table: "holding-register",
          address: 40,
          type: "uint16",
          writable: true,
          min: 0,
          max: 10,
          readClears: true,
        },
      ],
    });
    await sim({ faults: [{ function: 3, action: "drop", times: -1 }] });
    const run = mt([
      "write",
      "--device",
      "vfd",
      "--profile",
      latch,
      "--point",
      "latch",
      "--value",
      "5",
      "--retries",
      "2",
      "--timeout",
      "300",
    ]);
    expect(run.code).toBe(3);
    expect(run.json.errors[0].code).toBe("timeout");
    expect(run.json.lifecycle.physical).toBe("unknown");
    expect(requests().map((entry) => entry.function)).toEqual([6, 3]);
  });

  it("reports an exception response to a write once", async () => {
    await sim({ faults: [{ function: 6, action: "exception", code: 6, times: -1 }] });
    const run = mt([
      "write",
      "--device",
      "meter",
      "--profile",
      await profile("vfd.json"),
      "--point",
      "setpoint",
      "--value",
      "7",
    ]);
    expect(run.code).toBe(1);
    expect(run.json.errors[0]).toMatchObject({
      code: "exception",
      exceptionCode: 6,
      exceptionName: "server-device-busy",
    });
    expect(requests()).toHaveLength(1);
  });
});

describe("capture, stop and compare", { timeout: 90_000 }, () => {
  it("captures points at a bounded interval into a CSV with statistics", async () => {
    const run = mt([
      "capture",
      "--device",
      "vfd",
      "--profile",
      await profile("vfd.json"),
      "--point",
      "power",
      "--point",
      "speed_ref",
      "--duration",
      "2",
      "--interval",
      "200",
    ]);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    const csv = readFileSync(join(root, run.json.capture.file), "utf8").trim().split("\n");
    expect(csv[0]).toBe("time_s,power,speed_ref");
    expect(csv.length - 1).toBeGreaterThanOrEqual(8);
    expect(csv.length - 1).toBeLessThanOrEqual(11);
    expect(run.json.capture.stats.power).toMatchObject({
      samples: csv.length - 1,
      missing: 0,
      min: 12.5,
      max: 12.5,
      mean: 12.5,
      last: 12.5,
    });
    expect(run.json.capture.stats.speed_ref.mean).toBe(25);
    await sim();
    const bits = mt([
      "capture",
      "--device",
      "vfd",
      "--profile",
      await profile("vfd.json"),
      "--point",
      "ready",
      "--duration",
      "1",
      "--interval",
      "250",
    ]);
    expect(bits.code, bits.stdout).toBe(0);
    expect(bits.json.capture.stats.ready).toMatchObject({ missing: 0, min: 1, max: 1, mean: 1, last: true });
    await sim({ faults: [{ function: 3, action: "drop", times: -1 }] });
    const started = Date.now();
    const slow = mt([
      "capture",
      "--device",
      "vfd",
      "--profile",
      await profile("vfd.json"),
      "--point",
      "power",
      "--point",
      "speed_ref",
      "--duration",
      "2",
      "--interval",
      "100",
      "--timeout",
      "300",
      "--retries",
      "2",
    ]);
    // One silent point costs 900 ms a cycle: the capture still ends at its duration, one cycle late at most, and
    // skips the slots it missed instead of sending them in a burst.
    expect(Date.now() - started).toBeLessThan(5000);
    expect(slow.code).toBe(3);
    expect(slow.json.errors[0].code).toBe("missing-samples");
    expect(slow.json.capture.rows).toBeLessThanOrEqual(4);
    expect(slow.json.capture.stats.power.samples).toBe(slow.json.capture.rows);
    await sim({ faults: [{ function: 4, action: "drop", times: -1 }] });
    const silent = mt([
      "capture",
      "--device",
      "vfd",
      "--profile",
      await profile("vfd.json"),
      "--point",
      "power",
      "--duration",
      "20",
      "--interval",
      "100",
      "--timeout",
      "200",
      "--retries",
      "0",
    ]);
    expect(silent.code).toBe(3);
    expect(silent.json.errors[0].code).toBe("device-silent");
  });

  it("keeps the printed document of a wide capture within the output VERA keeps, the run folder holding everything", async () => {
    const wide = await profile("wide.json", {
      format: 1,
      name: "wide",
      addressBase: 0,
      points: Array.from({ length: 64 }, (_, index) => ({
        name: `channel_${index}`,
        table: "input-register",
        address: 100 + index * 2,
        type: "float32",
        unit: "kW",
      })),
    });
    const run = mt([
      "capture",
      "--device",
      "vfd",
      "--profile",
      wide,
      "--duration",
      "1",
      "--interval",
      "1000",
    ]);
    expect(run.code, run.stderr).toBe(0);
    expect(run.stdout.length).toBeLessThan(12_000);
    expect(run.json).toMatchObject({
      status: "pass",
      omittedFromOutput: { "capture.stats": expect.any(Number) },
    });
    expect(Object.keys(resultOf(run).capture.stats)).toHaveLength(64);
  });

  async function waitForSamples(id: string) {
    const csv = join(root, "electrical-automation-results", id, "capture.csv");
    // Exclude Python startup from the sampling interval. Always send Stop, even if sampling stalls.
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      if (existsSync(csv) && readFileSync(csv, "utf8").trim().split("\n").length >= 3) return;
      await sleep(50);
    }
  }

  it("stops a capture at the next safe point when VERA asks", async () => {
    const control = join(root, "control");
    await mkdir(control);
    const vfd = await profile("vfd.json");
    const pending = mtAsync(
      [
        "capture",
        "--device",
        "vfd",
        "--profile",
        vfd,
        "--point",
        "power",
        "--duration",
        "30",
        "--interval",
        "500",
        "--run-id",
        "stop",
      ],
      { VERA_RUN_CONTROL: control },
    );
    await waitForSamples("stop");
    await writeFile(join(control, "stop"), "");
    const stopped = Date.now();
    const run = await pending;
    expect(Date.now() - stopped).toBeLessThan(2000);
    expect(run.code).toBe(3);
    expect(run.json.errors[0].code).toBe("stopped");
    expect(run.json.lifecycle.stopRequested).toBe(true);
    const rows = readFileSync(join(root, run.json.capture.file), "utf8").trim().split("\n").slice(1);
    expect(rows.length).toBe(run.json.capture.rows);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((row) => row.endsWith(",12.5"))).toBe(true);
    const state = JSON.parse(readFileSync(join(control, "state.json"), "utf8"));
    expect(state).toMatchObject({ format: 1, phase: "released", physical: "unchanged" });
  });

  it.skipIf(windows)("keeps the run folder's result when SIGTERM ends a capture on Linux", async () => {
    const child = spawn(
      python,
      [
        script,
        "capture",
        "--device",
        "vfd",
        "--profile",
        await profile("vfd.json"),
        "--point",
        "power",
        "--duration",
        "30",
        "--interval",
        "200",
        "--run-id",
        "term",
      ],
      { cwd: root, env: { ...cleanEnv(), ...environment() } },
    );
    await waitForSamples("term");
    child.kill("SIGTERM");
    const code = await new Promise<number | null>((done) => child.on("close", done));
    expect(code).toBe(3);
    const saved = JSON.parse(
      readFileSync(join(root, "electrical-automation-results", "term", "result.json"), "utf8"),
    );
    expect(saved).toMatchObject({ status: "incomplete", operation: "capture" });
    expect(saved.errors[0].code).toBe("stopped");
    expect(saved.capture.rows).toBeGreaterThanOrEqual(2);
  });

  it("compares two runs point by point within the candidate's tolerances without device contact", async () => {
    const vfd = await profile("vfd.json");
    const pointArgs = ["--point", "power", "--point", "speed_ref"];
    expect(mt(["read", "--device", "vfd", "--profile", vfd, ...pointArgs, "--run-id", "base"]).code).toBe(0);
    expect(mt(["read", "--device", "vfd", "--profile", vfd, ...pointArgs, "--run-id", "same"]).code).toBe(0);
    const data = DATA();
    data["holding-register"][3] = 254;
    await sim({ data });
    expect(mt(["read", "--device", "vfd", "--profile", vfd, ...pointArgs, "--run-id", "near"]).code).toBe(0);
    data["holding-register"][3] = 300;
    await sim({ data });
    expect(
      mt(["read", "--device", "vfd", "--profile", vfd, "--point", "speed_ref", "--run-id", "far"]).code,
    ).toBe(0);
    await sim();
    const folder = (id: string) => `electrical-automation-results/${id}`;
    const same = mt(["compare", "--baseline", folder("base"), "--candidate", folder("same")]);
    expect(same.code).toBe(0);
    const near = mt(["compare", "--baseline", folder("base"), "--candidate", folder("near")]);
    expect(near.code).toBe(0);
    expect(near.json.points.find((p: Json) => p.name === "speed_ref")).toMatchObject({
      check: "pass",
      difference: 0.4,
    });
    const far = mt(["compare", "--baseline", folder("base"), "--candidate", folder("far")]);
    expect(far.code).toBe(1);
    expect(far.json.status).toBe("fail");
    expect(far.json.points.find((p: Json) => p.name === "speed_ref")).toMatchObject({ check: "fail" });
    expect(far.json.points.find((p: Json) => p.name === "power")).toMatchObject({ check: "not-evaluated" });
    expect(requests()).toEqual([]);
  });
});

describe("the runner reserves and supervises the device", { timeout: 90_000 }, () => {
  const program = () => manifest().programs["modbus-tool"] as NonNullable<PluginManifest["programs"][string]>;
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
        cleanup: { args: [script, "release", "--device", alias], timeoutMs: 30_000 },
      },
    };
  }

  it("keys a TCP device by its endpoint and an RTU device by its serial port, which other runs find BUSY", async () => {
    const tcp = await core.claimedResources(root, program(), ["identify", "--device", "vfd"]);
    expect(tcp?.resources[0]).toMatchObject({
      kind: "modbus-device",
      keys: [`modbus-tcp:127.0.0.1:${ports.tcp}`],
    });
    const rtu = await core.claimedResources(root, program(), ["identify", "--device", "meter"]);
    expect(rtu?.resources[0]?.keys).toEqual(["serial:COM91"]);
    const vfd = await profile("vfd.json");
    const first = runner();
    const run = await first.start(
      await request(
        [
          "capture",
          "--device",
          "meter",
          "--profile",
          vfd,
          "--point",
          "power",
          "--duration",
          "3",
          "--interval",
          "500",
        ],
        "meter",
      ),
    );
    const portRun: core.RunRequest = {
      sessionId: "s2",
      workbench: root,
      executable: python,
      args: ["-c", "pass", "--port", "COM91"],
    };
    await expect(first.start(portRun)).rejects.toMatchObject({ code: "BUSY" });
    await expect(runner().start(portRun)).rejects.toMatchObject({ code: "BUSY" });
    const result = await run.done;
    expect(result).toMatchObject({ exitCode: 0, cleanup: "none" });
  });

  it("runs the release cleanup after a timeout kills a write whose response never came, and sends nothing more", async () => {
    await sim({ faults: [{ function: 6, action: "delay", ms: 10_000, times: -1 }] });
    const vfd = await profile("vfd.json");
    const run = await runner().start(
      await request(
        [
          "write",
          "--device",
          "vfd",
          "--profile",
          vfd,
          "--point",
          "setpoint",
          "--value",
          "9",
          "--timeout",
          "10000",
        ],
        "vfd",
        1500,
      ),
    );
    const result = await run.done;
    expect(result.timedOut).toBe(true);
    // The runner calls a cleanup that cannot confirm a state "failed": release truthfully reports unknown, since a
    // Modbus device has no safe state to return to, and the endpoint stays marked unknown for the next run.
    expect(result).toMatchObject({ physical: "unknown", cleanup: "failed" });
    // The cleanup's own document follows the killed run's output: one release, which opened nothing.
    expect(result.output.match(/"operation": "release"/g)).toHaveLength(1);
    expect(result.output).toMatch(/"physical": "unknown"/);
    expect(requests()).toHaveLength(1);
  });
});
