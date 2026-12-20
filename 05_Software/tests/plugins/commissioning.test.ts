// The commissioning plugin without a plant. commissioning-tool never contacts a device: every call here runs under a
// sitecustomize guard that makes opening a socket or starting a process fail. Its automatic steps are run with the real
// modbus-tool against tests/support/modbus-test-sim.py, exactly as the commands commissioning-tool prints, and their
// result.json files are recorded as evidence. The plan and the io-list, application and hmi contracts are the plugin's
// examples (placeholder names only); they stand in for the outputs of CAD-03, PLC-05 and PLC-06. Offline evidence only.
// REQ-DATA-dbe88ed7 REQ-FUNC-54c0d151 REQ-SEC-3a045171 REQ-FUNC-ec62b68c REQ-SEC-6e1681f1 REQ-SEC-65ee5b7e
// REQ-REL-f828ff0e REQ-SEC-c658699b REQ-FUNC-cda7a140 REQ-FUNC-e9559aa4 REQ-FUNC-6fb9271f REQ-REL-7e2d3347
// REQ-REL-8446497e REQ-FUNC-1e598d44 REQ-FUNC-f79988da REQ-SEC-5aff7776 REQ-TEST-60e581e8
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const software = fileURLToPath(new URL("../../", import.meta.url));
const plugins = join(software, "plugins");
const pluginFolder = join(plugins, "commissioning");
const examples = join(pluginFolder, "examples");
const script = join(pluginFolder, "scripts", "commissioning_tool.py");
const modbusScript = join(plugins, "modbus", "scripts", "modbus_tool.py");
const simulator = join(software, "tests", "support", "modbus-test-sim.py");
const windows = process.platform === "win32";
const manifest = (id = "commissioning"): PluginManifest =>
  parse(readFileSync(join(plugins, id, "plugin.yaml"), "utf8"));
// biome-ignore lint/suspicious/noExplicitAny: printed JSON documents and fixture data, checked field by field.
type Json = Record<string, any>;

/** The test Python runs commissioning-tool (standard library) and modbus-tool (pymodbus 3.16.2, pyserial 3.5). */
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

const GUARD = [
  "import os, socket, subprocess",
  "def _refuse(*args, **kwargs):",
  "    raise RuntimeError('guard: commissioning-tool opened a socket or a process')",
  "class _Socket:",
  "    def __init__(self, *args, **kwargs):",
  "        _refuse()",
  "socket.socket = _Socket",
  "socket.create_connection = _refuse",
  "subprocess.Popen = _Socket",
  "os.system = _refuse",
  "os.popen = _refuse",
  "",
].join("\n");

let simProcess: ChildProcess | undefined;
let simFolder = "";
let guardFolder = "";
let port = 0;
let generation = 0;
let root = "";

const DATA = (level = 950): Json => ({
  "holding-register": { 3: 0 },
  "input-register": { 8: level, 10: 142 },
  coil: { 0: 0 },
  "discrete-input": { 0: 1, 1: 0 },
});
async function sim(fields: Json = {}, level = 950) {
  generation++;
  await writeFile(
    join(simFolder, "control.json"),
    JSON.stringify({ generation, units: [1], data: DATA(level), ...fields }),
  );
}
/** Changes faults without rebuilding the simulator's data store. */
async function faults(list: Json[]) {
  const control = JSON.parse(await readFile(join(simFolder, "control.json"), "utf8"));
  await writeFile(join(simFolder, "control.json"), JSON.stringify({ ...control, faults: list }));
}
const simLog = (): Json[] =>
  existsSync(join(simFolder, "log.jsonl"))
    ? readFileSync(join(simFolder, "log.jsonl"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];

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
const registry = () => join(root, "lab", "resources.json");
/** commissioning-tool, always under the socket and process guard. */
function ct(args: string[], extra: Record<string, string> = {}): Run {
  const result = spawnSync(python, [script, ...args], {
    cwd: root,
    env: {
      ...cleanEnv(),
      PYTHONPATH: guardFolder,
      PYTHONUTF8: "1",
      PYTHONDONTWRITEBYTECODE: "1",
      COMMISSIONING_REGISTRY: registry(),
      ...extra,
    },
    encoding: "utf8",
    timeout: 60_000,
  });
  return parseRun(result.status, result.stdout ?? "", result.stderr ?? "");
}
/** modbus-tool, unguarded: it is the program that reaches the simulator. */
function mt(args: string[]): Run {
  const result = spawnSync(python, [modbusScript, ...args], {
    cwd: root,
    env: { ...cleanEnv(), PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", MODBUS_REGISTRY: registry() },
    encoding: "utf8",
    timeout: 60_000,
  });
  return parseRun(result.status, result.stdout ?? "", result.stderr ?? "");
}
const codes = (run: Run): string[] => (run.json.errors ?? []).map((error: Json) => error.code);
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const results = () => join(root, "electrical-automation-results");
const commissioningRuns = () =>
  existsSync(results())
    ? readdirSync(results()).filter((name) => existsSync(join(results(), name, "run.json")))
    : [];

async function readJson(path: string): Promise<Json> {
  return JSON.parse(await readFile(path, "utf8"));
}
async function plan(change?: (plan: Json) => void, name = "plan.json"): Promise<string> {
  const document = await readJson(join(examples, "ps01-fat.json"));
  change?.(document);
  await writeFile(join(root, "commissioning", name), JSON.stringify(document, null, 2));
  return `commissioning/${name}`;
}
async function changeJson(relative: string, change: (document: Json) => void) {
  const document = await readJson(join(root, relative));
  change(document);
  await writeFile(join(root, relative), JSON.stringify(document, null, 2));
}
const stepOf = (document: Json, id: string): Json =>
  [...document.preconditions, ...document.steps, ...document.cleanup].find((step: Json) => step.id === id);

/** Starts the example plan and returns the run folder (relative). */
async function started(): Promise<string> {
  const start = ct(["start", "--plan", await plan()]);
  expect(start.code, start.stdout).toBe(0);
  return start.json.run.path;
}
/** prepare, run the printed modbus-tool command (with --acknowledge-effect when told), record. */
function execute(run: string, step: string, options: { retest?: boolean; acknowledge?: boolean } = {}) {
  const prepared = ct(["prepare", "--run", run, "--step", step, ...(options.retest ? ["--retest"] : [])]);
  expect(prepared.code, prepared.stdout).toBe(0);
  const command = prepared.json.command;
  const args = [...command.args, ...(options.acknowledge ? ["--acknowledge-effect"] : [])];
  const device = mt(args);
  const recorded = ct(["record", "--run", run, "--step", step, "--evidence", device.json.resultPath]);
  return { prepared, device, recorded };
}
const stepState = (status: Run, id: string): Json => status.json.steps.find((step: Json) => step.id === id);

beforeAll(async () => {
  guardFolder = await mkdtemp(join(tmpdir(), "vera-commissioning-guard-"));
  await writeFile(join(guardFolder, "sitecustomize.py"), GUARD);
  simFolder = await mkdtemp(join(tmpdir(), "vera-commissioning-sim-"));
  await sim();
  simProcess = spawn(
    python,
    [simulator, "--control", join(simFolder, "control.json"), "--log", join(simFolder, "log.jsonl")],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  port = await new Promise((resolve, reject) => {
    let text = "";
    simProcess?.stdout?.on("data", (chunk) => {
      text += chunk;
      const line = text.split("\n").find((entry) => entry.startsWith("READY "));
      if (line) resolve(JSON.parse(line.slice(6)).tcp);
    });
    simProcess?.once("exit", (code) => reject(new Error(`simulator exited ${code}`)));
  });
}, 30_000);

afterAll(async () => {
  simProcess?.kill();
  await rm(simFolder, { recursive: true, force: true });
  await rm(guardFolder, { recursive: true, force: true });
});

beforeEach(async () => {
  await sim();
  root = await mkdtemp(join(tmpdir(), "vera-commissioning-"));
  for (const folder of ["commissioning", "modbus", "lab"]) await mkdir(join(root, folder));
  for (const file of ["io-list.json", "application.json", "hmi.json"])
    await copyFile(join(examples, file), join(root, "commissioning", file));
  await copyFile(join(examples, "pump-vfd.json"), join(root, "modbus", "pump-vfd.json"));
  await writeFile(
    registry(),
    JSON.stringify({
      format: 1,
      resources: [
        { alias: "vfd", kind: "modbus-device", transport: "tcp", host: "127.0.0.1", port, unit: 1 },
        { alias: "skid", kind: "opcua-server", endpoint: "opc.tcp://127.0.0.1:4840" },
      ],
    }),
  );
});

describe("package", () => {
  it("publishes the official commissioning package: one standard-library helper, no reservation, skills, help, catalog and pack", async () => {
    const m = manifest();
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(m).toMatchObject({
      id: "commissioning",
      ecosystem: "industrial",
      platforms: ["windows-x64", "linux-x64"],
    });
    expect(Object.keys(m.programs)).toEqual(["commissioning-tool"]);
    const program = m.programs["commissioning-tool"];
    expect(program?.install).toEqual({ script: "scripts/commissioning_tool.py" });
    expect(program?.resources).toBeUndefined();
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the manifest placeholder, compared literally.
    expect(program?.env).toEqual({ COMMISSIONING_REGISTRY: "${workbench}/lab/resources.json" });
    expect(readFileSync(script, "utf8")).toContain("dependencies = []");
    const catalog = parse(readFileSync(join(plugins, "catalog.yaml"), "utf8"));
    expect(catalog.official).toContain("commissioning");
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    const industrial = packs.find((pack: { id: string }) => pack.id === "industrial");
    expect(industrial.groups).toContainEqual({
      name: "Commissioning (FAT/SAT)",
      plugins: ["commissioning"],
      default: true,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    for (const locale of ["en", "ro", "de", "fr"])
      expect(existsSync(join(pluginFolder, "help", `${locale}.md`)), locale).toBe(true);
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await store.install(pluginFolder);
    const installed = await store.load("commissioning");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const names = (await skills.list())
      .filter((skill) => skill.plugin === "commissioning")
      .map((skill) => skill.name);
    expect(names.sort()).toEqual(["commissioning-plans", "commissioning-runs"]);
    const runs = (await skills.read("plugin", "commissioning-runs")).content;
    for (const text of [
      "prepare",
      "record",
      "--acknowledge-effect",
      "physical-unknown",
      "--retest",
      "signoff",
      "stop",
    ])
      expect(runs).toContain(text);
    const plans = (await skills.read("plugin", "commissioning-plans")).content;
    for (const text of [
      "commissioning-io-list",
      "commissioning-application",
      "commissioning-hmi",
      "SW",
      "pins",
    ])
      expect(plans).toContain(text);
  });

  it("classifies every command form as safe, offers no device operation and carries workspace.py as a byte-identical copy", async () => {
    const m = manifest();
    for (const line of [
      "commissioning-tool --version",
      "commissioning-tool capabilities",
      "commissioning-tool validate --plan p.json",
      "commissioning-tool start --plan p.json",
      "commissioning-tool status --run r",
      "commissioning-tool prepare --run r --step S-01",
      "commissioning-tool record --run r --step S-01 --evidence e.json",
      "commissioning-tool confirm --run r --step S-01 --outcome pass --by inspector",
      "commissioning-tool skip --run r --step S-01 --reason later",
      "commissioning-tool stop --run r --reason halt",
      "commissioning-tool report --run r",
      "commissioning-tool signoff --run r --role lead --name A --decision rejected",
    ]) {
      const [program, ...args] = line.split(" ");
      expect(classifyCommand(m.rules ?? [], program as string, args).risk, line).toBe("safe");
    }
    for (const args of [["write"], ["read"], ["run"], ["start", "--plan", "p.json", "--execute"]]) {
      const run = ct(args);
      expect(run.code, args.join(" ")).toBe(2);
      expect(codes(run)).toEqual(["arguments"]);
    }
    expect(ct(["--version"]).stdout.trim()).toMatch(/^commissioning-tool \d+\.\d+\.\d+$/);
    const capabilities = ct(["capabilities"]);
    expect(capabilities.json).toMatchObject({ status: "ok", kind: "commissioning-tool-result" });
    expect(capabilities.json.contracts).toEqual([
      "commissioning-plan",
      "commissioning-io-list",
      "commissioning-application",
      "commissioning-hmi",
    ]);
    const ours = await readFile(join(pluginFolder, "scripts", "commissioning_support", "workspace.py"));
    const shared = await readFile(join(plugins, "opcua", "scripts", "opcua_support", "workspace.py"));
    expect(ours.equals(shared)).toBe(true);
  });

  it("runs under a guard that really refuses sockets and processes", () => {
    const probe = spawnSync(python, ["-c", "import socket; socket.socket()"], {
      env: { ...cleanEnv(), PYTHONPATH: guardFolder },
      encoding: "utf8",
    });
    expect(probe.status).not.toBe(0);
    expect(probe.stderr).toContain("guard:");
  });
});

describe("validate and start refuse before any folder or device contact", { timeout: 120_000 }, () => {
  it("binds every step to its requirements, objects, IO and the pinned versions", async () => {
    const run = ct(["validate", "--plan", await plan()]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.plan).toMatchObject({ name: "PS-01 pump station FAT (example)", phase: "FAT" });
    expect(run.json.versions).toMatchObject({
      application: { name: "PS01_PLC", version: "1.4.2" },
      documentation: { document: "E-PS01", revision: "C" },
      hmi: { name: "PS01_HMI", version: "0.9.0" },
    });
    const s06 = run.json.traceability.find((step: Json) => step.id === "S-06");
    expect(s06).toMatchObject({
      list: "steps",
      stage: "automatic",
      requirements: ["R-04"],
      objects: ["LT101", "X2:3"],
      io: { tag: "LT101_LEVEL", signal: "AI", terminal: "X2:3", hmiTag: "Tank.Level" },
      point: { tool: "modbus", resource: "vfd", profile: "vfd", point: "level" },
    });
    expect(run.json.traceability.find((step: Json) => step.id === "S-08")).toMatchObject({
      stage: "measurement",
      requirements: ["R-05"],
    });
    expect(run.json.warnings).toEqual([]);
    expect(existsSync(results())).toBe(false);
    expect(simLog()).toEqual([]);
  });

  it("refuses unknown requirements, objects, IO and steps", async () => {
    const cases: [string, (document: Json) => void][] = [
      ["unknown-requirement", (d) => stepOf(d, "S-06").requirements.push("R-99")],
      ["unknown-object", (d) => stepOf(d, "S-01").objects.push("Q99")],
      ["unknown-io", (d) => (stepOf(d, "S-06").io = "XX99")],
      ["unknown-step", (d) => (stepOf(d, "S-05").dependsOn = ["S-77"])],
      ["plan-format", (d) => (d.format = 2)],
      ["plan-field", (d) => (d.extra = true)],
      ["plan-field", (d) => (stepOf(d, "S-06").action.operation = "subscribe")],
      ["expect-missing", (d) => delete stepOf(d, "S-06").expect],
      [
        "plan-field",
        (d) => {
          stepOf(d, "S-06").action = {
            ...stepOf(d, "S-06").action,
            operation: "capture",
            durationS: 5,
            intervalMs: 500,
          };
          stepOf(d, "S-06").expect = { equals: 50, tolerance: 1 };
        },
      ],
    ];
    for (const [code, change] of cases) {
      const run = ct(["start", "--plan", await plan(change)]);
      expect(run.code, `${code}: ${run.stdout}`).toBe(2);
      expect(codes(run), code).toContain(code);
    }
    // An unknown field in a contract, and a plan above its size limit.
    await changeJson("commissioning/io-list.json", (d) => (d.io[0].polarity = "NC"));
    const field = ct(["start", "--plan", await plan()]);
    expect([field.code, codes(field)]).toEqual([2, ["contract-field"]]);
    await copyFile(join(examples, "io-list.json"), join(root, "commissioning", "io-list.json"));
    const large = ct(["start", "--plan", await plan((d) => (d.setup = ["x".repeat(1_100_000)]))]);
    expect([large.code, codes(large)]).toEqual([2, ["plan-format"]]);
    const uncovered = ct([
      "validate",
      "--plan",
      await plan((d) => d.requirements.push({ id: "R-06", text: "Not tested here" })),
    ]);
    expect(uncovered.code).toBe(0);
    expect(uncovered.json.warnings.map((warning: Json) => warning.code)).toEqual(["requirement-uncovered"]);
    expect(commissioningRuns()).toEqual([]);
  });

  it("refuses stimuli and checks that do not match the IO list (IND-03-B)", async () => {
    const cases: [string, (document: Json) => void, ((profile: Json) => void)?][] = [
      ["io-mismatch", () => {}, (p) => (p.points[4].tag = "LT102_LEVEL")],
      ["io-mismatch", () => {}, (p) => delete p.points[4].tag],
      ["unit-mismatch", () => {}, (p) => (p.points[4].unit = "mm")],
      [
        "forcing-refused",
        (d) => {
          const step = stepOf(d, "S-02");
          step.io = "P1_RUN_FB";
          step.action.point = "running";
          step.action.value = true;
        },
      ],
      [
        "not-writable",
        (d) => {
          const step = stepOf(d, "S-02");
          step.io = "APP_VERSION";
          step.action.point = "app_version";
          step.action.value = 141;
        },
      ],
      ["stimulus-out-of-range", (d) => (stepOf(d, "S-02").action.value = 60)],
      ["unknown-point", (d) => (stepOf(d, "S-06").action.point = "pressure")],
      ["unknown-resource", (d) => (stepOf(d, "S-06").action.resource = "skid")],
      ["resource-missing", (d) => (d.resources[0].alias = "vfd2")],
    ];
    for (const [code, change, profileChange] of cases) {
      await copyFile(join(examples, "pump-vfd.json"), join(root, "modbus", "pump-vfd.json"));
      if (profileChange) await changeJson("modbus/pump-vfd.json", profileChange);
      const run = ct(["start", "--plan", await plan(change)]);
      expect(run.code, `${code}: ${run.stdout}`).toBe(2);
      expect(codes(run), code).toContain(code);
    }
    expect(commissioningRuns()).toEqual([]);
    expect(simLog()).toEqual([]);
  });

  it("refuses a changed application, documentation revision or HMI (IND-03-B)", async () => {
    const cases: [string, string, (document: Json) => void][] = [
      ["application-changed", "commissioning/application.json", (d) => (d.application.version = "1.4.3")],
      [
        "application-changed",
        "commissioning/application.json",
        (d) => (d.application.sha256 = "0".repeat(64)),
      ],
      ["documentation-changed", "commissioning/io-list.json", (d) => (d.source.revision = "D")],
      ["hmi-changed", "commissioning/hmi.json", (d) => (d.hmi.version = "1.0.0")],
      ["contract-format", "commissioning/hmi.json", (d) => (d.kind = "commissioning-plan")],
      ["unknown-io", "commissioning/hmi.json", (d) => d.tags.push({ tag: "PT201", hmiTag: "Line.Pressure" })],
    ];
    for (const [code, file, change] of cases) {
      for (const name of ["io-list.json", "application.json", "hmi.json"])
        await copyFile(join(examples, name), join(root, "commissioning", name));
      await changeJson(file, change);
      const run = ct(["start", "--plan", await plan()]);
      expect(run.code, `${code}: ${run.stdout}`).toBe(2);
      expect(codes(run), code).toContain(code);
    }
    await copyFile(join(examples, "application.json"), join(root, "commissioning", "application.json"));
    await changeJson("commissioning/application.json", (d) => (d.tests.status = "fail"));
    for (const name of ["io-list.json", "hmi.json"])
      await copyFile(join(examples, name), join(root, "commissioning", name));
    const untested = ct(["validate", "--plan", await plan()]);
    expect(untested.code).toBe(0);
    expect(untested.json.warnings.map((warning: Json) => warning.code)).toEqual(["application-untested"]);
    expect(commissioningRuns()).toEqual([]);
  });

  it("freezes the plan, contracts and profiles in a new run folder and refuses a second run on the same resource", async () => {
    const start = ct(["start", "--plan", await plan()]);
    expect(start.code, start.stdout).toBe(0);
    const folder = join(root, start.json.run.path);
    const run = await readJson(join(folder, "run.json"));
    expect(run).toMatchObject({ format: 1, kind: "commissioning-run", state: "open", resources: ["vfd"] });
    expect(run.inputs.application).toMatchObject({
      version: "1.4.2",
      sha256: sha(join(examples, "application.json")),
    });
    expect(run.inputs.ioList).toMatchObject({ revision: "C", sha256: sha(join(examples, "io-list.json")) });
    expect(run.inputs.profiles.vfd.sha256).toBe(sha(join(examples, "pump-vfd.json")));
    for (const copy of ["plan.json", "io-list.json", "application.json", "hmi.json", "profiles/vfd.json"])
      expect(existsSync(join(folder, "inputs", copy)), copy).toBe(true);
    expect(sha(join(folder, "inputs", "profiles", "vfd.json"))).toBe(run.inputs.profiles.vfd.sha256);
    const second = ct(["start", "--plan", await plan(undefined, "plan-2.json")]);
    expect(second.code).toBe(2);
    expect(codes(second)).toEqual(["resource-busy"]);
    expect(ct(["stop", "--run", start.json.run.path, "--reason", "bench reassigned"]).code).toBe(0);
    expect(ct(["start", "--plan", await plan(undefined, "plan-2.json")]).code).toBe(0);
    await writeFile(join(folder, "run.lock"), "");
    expect(codes(ct(["status", "--run", start.json.run.path]))).toEqual([]);
    expect(codes(ct(["skip", "--run", start.json.run.path, "--step", "S-01", "--reason", "x"]))).toEqual([
      "run-busy",
    ]);
    expect(simLog()).toEqual([]);
  });

  it("releases the resources of a finished run and keeps every printed document within the output limit", async () => {
    const small = await plan((d) => {
      d.preconditions = [];
      d.cleanup = [];
      d.steps = [stepOf(d, "S-01")];
      d.requirements = d.requirements.filter((r: Json) => r.id === "R-02");
    }, "small.json");
    const first = ct(["start", "--plan", small, "--results-dir", "small-runs"]);
    expect(first.code, first.stdout).toBe(0);
    expect(codes(ct(["start", "--plan", small, "--results-dir", "small-runs"]))).toEqual(["resource-busy"]);
    ct([
      "confirm",
      "--run",
      first.json.run.path,
      "--step",
      "S-01",
      "--outcome",
      "pass",
      "--by",
      "FAT inspector",
    ]);
    expect(ct(["start", "--plan", small, "--results-dir", "small-runs"]).code).toBe(0);

    const wide = await plan((d) => {
      for (let n = 0; n < 256 - 5; n++) d.requirements.push({ id: `RX-${n}`, text: "w".repeat(500) });
    }, "wide.json");
    const validate = ct(["validate", "--plan", wide]);
    expect(validate.code).toBe(0);
    // Windows text-mode stdout writes CRLF; the bound counts the document's own newlines.
    const printed = validate.stdout.replaceAll("\r\n", "\n");
    expect(Buffer.from(printed, "utf16le").length / 2).toBeLessThanOrEqual(11_000);
    expect(validate.json.omittedFromOutput.requirements).toBeGreaterThan(0);
  });
});

describe("a FAT run with real modbus-tool evidence", { timeout: 180_000 }, () => {
  it("gates, records, retests and reports the fixture plan (IND-03-A, IND-03-B)", async () => {
    const run = await started();

    // Nothing runs before the precondition passed; a dependency must pass first.
    expect(codes(ct(["prepare", "--run", run, "--step", "S-02"]))).toEqual(["precondition-open"]);
    expect(
      codes(ct(["confirm", "--run", run, "--step", "S-01", "--outcome", "pass", "--by", "FAT inspector"])),
    ).toEqual(["precondition-open"]);
    const pc = execute(run, "PC-01");
    expect(pc.prepared.json.command).toMatchObject({
      tool: "modbus",
      program: "modbus-tool",
      args: [
        "read",
        "--device",
        "vfd",
        "--profile",
        "modbus/pump-vfd.json",
        "--point",
        "app_version",
        "--timeout",
        "1000",
      ],
    });
    expect(pc.recorded.json.step).toMatchObject({ id: "PC-01", verdict: "pass" });
    expect(codes(ct(["prepare", "--run", run, "--step", "S-04"]))).toEqual(["dependency-open"]);
    expect(codes(ct(["prepare", "--run", run, "--step", "S-01"]))).toEqual(["wrong-stage"]);

    // A human stage is a user-stated record, never a signature.
    const inspection = ct([
      "confirm",
      "--run",
      run,
      "--step",
      "S-01",
      "--outcome",
      "pass",
      "--by",
      "FAT inspector",
    ]);
    expect(inspection.json.step).toMatchObject({ verdict: "pass" });
    expect(inspection.json.step.attempts[0].confirmation).toMatchObject({
      outcome: "pass",
      by: "FAT inspector",
      source: "user-statement",
    });

    // The write is handed out as the modbus-tool command, which the modbus rules classify device-write; its effect
    // must be acknowledged by the user, so the printed command never carries the flag.
    const prepared = ct(["prepare", "--run", run, "--step", "S-02"]);
    expect(prepared.json.command).toMatchObject({
      program: "modbus-tool",
      risk: "device-write",
      effect: "changes the speed of pump P1",
      acknowledge: true,
    });
    expect(prepared.json.command.args).not.toContain("--acknowledge-effect");
    expect(
      classifyCommand(manifest("modbus").rules ?? [], "modbus-tool", prepared.json.command.args).risk,
    ).toBe("device-write");
    expect(
      classifyCommand(manifest("modbus").rules ?? [], "modbus-tool", pc.prepared.json.command.args).risk,
    ).toBe("device-read");
    const unacknowledged = mt(prepared.json.command.args);
    expect(unacknowledged.code).toBe(2);
    expect(codes(unacknowledged)).toContain("effect-not-acknowledged");
    const s02 = mt([...prepared.json.command.args, "--acknowledge-effect"]);
    expect(s02.code, s02.stdout).toBe(0);
    expect(
      ct(["record", "--run", run, "--step", "S-02", "--evidence", s02.json.resultPath]).json.step.verdict,
    ).toBe("pass");

    expect(execute(run, "S-03").recorded.json.step.verdict).toBe("pass");

    // An automatic step that needs a human confirmation waits for it.
    const s04 = execute(run, "S-04", { acknowledge: true });
    expect(s04.recorded.json.step.verdict).toBe("awaiting-confirmation");
    expect(stepState(ct(["status", "--run", run]), "S-04").verdict).toBe("awaiting-confirmation");
    expect(codes(ct(["prepare", "--run", run, "--step", "S-05"]))).toEqual(["dependency-open"]);
    const witnessed = ct([
      "confirm",
      "--run",
      run,
      "--step",
      "S-04",
      "--outcome",
      "pass",
      "--by",
      "FAT witness",
    ]);
    expect(witnessed.json.step.verdict).toBe("pass");
    expect(execute(run, "S-05").recorded.json.step.verdict).toBe("pass");

    // The planted defect: the level reads 95 % against 20-80 %; a nonconformity opens and only a retest closes it.
    const s06 = execute(run, "S-06");
    expect(s06.recorded.json.step).toMatchObject({ verdict: "fail", reason: "expectation-not-met" });
    expect(s06.recorded.json.nonconformities).toEqual([
      expect.objectContaining({ id: "NC-001", status: "open", step: "S-06", requirements: ["R-04"] }),
    ]);
    expect(codes(ct(["prepare", "--run", run, "--step", "S-06"]))).toEqual(["step-concluded"]);
    await sim({}, 500);
    expect(ct(["prepare", "--run", run, "--step", "S-06", "--retest"]).code).toBe(0);
    expect(
      codes(ct(["record", "--run", run, "--step", "S-06", "--evidence", s06.device.json.resultPath])),
    ).toEqual(["evidence-reused"]);
    const retest = execute(run, "S-06", { retest: true });
    expect(retest.recorded.json.step).toMatchObject({ verdict: "pass" });
    expect(retest.recorded.json.step.attempts).toHaveLength(2);
    expect(retest.recorded.json.nonconformities[0]).toMatchObject({
      id: "NC-001",
      status: "closed",
      closedBy: { step: "S-06", attempt: 2 },
    });

    // A measurement is judged against its limits and unit.
    expect(
      codes(
        ct([
          "confirm",
          "--run",
          run,
          "--step",
          "S-08",
          "--measured",
          "231",
          "--unit",
          "mV",
          "--by",
          "FAT inspector",
        ]),
      ),
    ).toEqual(["unit-mismatch"]);
    const high = ct([
      "confirm",
      "--run",
      run,
      "--step",
      "S-08",
      "--measured",
      "260",
      "--unit",
      "V",
      "--by",
      "FAT inspector",
    ]);
    expect(high.json.step.verdict).toBe("fail");
    expect(high.json.nonconformities.map((nc: Json) => [nc.id, nc.status])).toContainEqual([
      "NC-002",
      "open",
    ]);
    const ok = ct([
      "confirm",
      "--run",
      run,
      "--step",
      "S-08",
      "--measured",
      "231",
      "--unit",
      "V",
      "--by",
      "FAT inspector",
      "--retest",
    ]);
    expect(ok.json.step.verdict).toBe("pass");
    expect(
      ct(["skip", "--run", run, "--step", "S-09", "--reason", "labels ship with the SAT delivery"]).json.step
        .verdict,
    ).toBe("skipped");

    // Sign-off needs a current report; "accepted" needs everything passed.
    expect(
      codes(
        ct([
          "signoff",
          "--run",
          run,
          "--role",
          "Supplier test lead",
          "--name",
          "Test Engineer A",
          "--decision",
          "rejected",
        ]),
      ),
    ).toEqual(["report-stale"]);
    const report = ct(["report", "--run", run]);
    expect(report.code, report.stdout).toBe(0);
    const folder = join(root, run);
    const reportJson = await readJson(join(folder, "report.json"));
    expect(reportJson).toMatchObject({ kind: "commissioning-report", execution: "incomplete", phase: "FAT" });
    const verdicts = Object.fromEntries(reportJson.requirements.map((r: Json) => [r.id, r.verdict]));
    expect(verdicts).toEqual({
      "R-01": "pass",
      "R-02": "pass",
      "R-03": "pass",
      "R-04": "not-run",
      "R-05": "not-evaluated",
    });
    const steps = Object.fromEntries(reportJson.steps.map((s: Json) => [s.id, s.verdict]));
    expect(steps).toMatchObject({ "S-06": "pass", "S-07": "not-run", "S-09": "skipped", "C-01": "not-run" });
    for (const step of reportJson.steps)
      for (const attempt of step.attempts)
        if (attempt.evidence) expect(sha(join(root, attempt.evidence.copy))).toBe(attempt.evidence.sha256);
    expect(reportJson.nonconformities.map((nc: Json) => nc.status)).toEqual(["closed", "closed"]);
    expect(reportJson.inputs.application).toMatchObject({ version: "1.4.2" });
    expect(reportJson.statement).toBe(
      "This report records test evidence. It is not a certificate, a declaration of conformity or a signature.",
    );
    const markdown = readFileSync(join(folder, "report.md"), "utf8");
    expect(markdown).toContain("NC-001");
    expect(markdown).toContain("It is not a certificate");
    expect(markdown.toLowerCase()).not.toMatch(/\bcertified\b|\bcompliant\b/);

    expect(
      codes(
        ct([
          "signoff",
          "--run",
          run,
          "--role",
          "Supplier test lead",
          "--name",
          "Test Engineer A",
          "--decision",
          "accepted",
        ]),
      ),
    ).toEqual(["open-items"]);
    const reserved = ct([
      "signoff",
      "--run",
      run,
      "--role",
      "Supplier test lead",
      "--name",
      "Test Engineer A",
      "--decision",
      "accepted-with-reservations",
      "--note",
      "S-07 follows at SAT",
    ]);
    expect(reserved.code, reserved.stdout).toBe(0);
    expect(reserved.json.signoff).toMatchObject({
      decision: "accepted-with-reservations",
      reportSha256: sha(join(folder, "report.json")),
      source: "user-statement",
    });
    expect(
      ct([
        "signoff",
        "--run",
        run,
        "--role",
        "Customer representative",
        "--name",
        "Customer Rep B",
        "--decision",
        "rejected",
      ]).code,
    ).toBe(0);
    ct(["report", "--run", run]);
    expect((await readJson(join(folder, "report.json"))).signoffs.map((s: Json) => s.decision)).toEqual([
      "accepted-with-reservations",
      "rejected",
    ]);
  });

  it("binds evidence only to the prepared step, resource, point, profile and time", async () => {
    const run = await started();
    const early = mt([
      "read",
      "--device",
      "vfd",
      "--profile",
      "modbus/pump-vfd.json",
      "--point",
      "app_version",
    ]);
    expect(
      codes(ct(["record", "--run", run, "--step", "PC-01", "--evidence", early.json.resultPath])),
    ).toEqual(["not-prepared"]);
    ct(["prepare", "--run", run, "--step", "PC-01"]);
    expect(
      codes(ct(["record", "--run", run, "--step", "PC-01", "--evidence", early.json.resultPath])),
    ).toEqual(["evidence-stale"]);
    const other = mt(["read", "--device", "vfd", "--profile", "modbus/pump-vfd.json", "--point", "level"]);
    expect(
      codes(ct(["record", "--run", run, "--step", "PC-01", "--evidence", other.json.resultPath])),
    ).toEqual(["evidence-mismatch"]);
    const right = mt([
      "read",
      "--device",
      "vfd",
      "--profile",
      "modbus/pump-vfd.json",
      "--point",
      "app_version",
    ]);
    const forged = await readJson(join(root, right.json.resultPath));
    forged.device.alias = "vfd2";
    await writeFile(join(root, "forged.json"), JSON.stringify(forged));
    expect(codes(ct(["record", "--run", run, "--step", "PC-01", "--evidence", "forged.json"]))).toEqual([
      "evidence-mismatch",
    ]);
    expect(
      ct(["record", "--run", run, "--step", "PC-01", "--evidence", right.json.resultPath]).json.step.verdict,
    ).toBe("pass");
    // An input edited after start is refused before the next command is handed out.
    await changeJson("modbus/pump-vfd.json", (p) => (p.points[4].note = "edited"));
    const profileChanged = ct(["prepare", "--run", run, "--step", "S-06"]);
    expect([codes(profileChanged), profileChanged.json.command]).toEqual([["profile-changed"], undefined]);
    await copyFile(join(examples, "pump-vfd.json"), join(root, "modbus", "pump-vfd.json"));
    await changeJson("commissioning/io-list.json", (d) => (d.source.revision = "D"));
    const documentation = ct(["prepare", "--run", run, "--step", "S-06"]);
    expect([codes(documentation), documentation.json.command]).toEqual([
      ["documentation-changed"],
      undefined,
    ]);
    await copyFile(join(examples, "io-list.json"), join(root, "commissioning", "io-list.json"));
    await changeJson("commissioning/application.json", (d) => (d.application.version = "1.4.3"));
    expect(codes(ct(["prepare", "--run", run, "--step", "S-06"]))).toEqual(["application-changed"]);
  });

  it("hands out opcua-tool commands and binds opcua-tool result documents the same way", async () => {
    // No OPC UA server here: the result documents carry the fields opcua-tool writes (server.alias, profile.sha256,
    // points[].status.severity); the live opcua-tool itself is proven in opcua.test.ts.
    await mkdir(join(root, "opcua"));
    const opcuaProfile = {
      format: 1,
      name: "PS-01 PLC",
      server: { applicationUri: "urn:ps01:plc" },
      security: { policy: "None", mode: "None" },
      points: [
        { name: "level", node: "nsu=urn:ps01;s=Tank.Level", type: "Double", unit: "%", tag: "LT101_LEVEL" },
      ],
    };
    await writeFile(join(root, "opcua", "plc.json"), JSON.stringify(opcuaProfile));
    const run = ct([
      "start",
      "--plan",
      await plan((d) => {
        d.resources.push({ alias: "skid", kind: "opcua-server" });
        d.profiles.plc = "opcua/plc.json";
        stepOf(d, "S-06").action = {
          tool: "opcua",
          resource: "skid",
          profile: "plc",
          operation: "read",
          point: "level",
        };
        d.steps.push({
          id: "S-10",
          title: "Tank level stays in the band for 5 s",
          stage: "automatic",
          requirements: ["R-04"],
          objects: ["LT101"],
          io: "LT101_LEVEL",
          action: {
            tool: "opcua",
            resource: "skid",
            profile: "plc",
            operation: "subscribe",
            point: "level",
            durationS: 5,
            intervalMs: 500,
          },
          expect: { min: 20, max: 80 },
        });
      }),
    ]).json.run.path;
    execute(run, "PC-01");
    const prepared = ct(["prepare", "--run", run, "--step", "S-06"]);
    expect(prepared.json.command).toMatchObject({
      program: "opcua-tool",
      risk: "device-read",
      args: [
        "read",
        "--server",
        "skid",
        "--profile",
        "opcua/plc.json",
        "--point",
        "level",
        "--timeout",
        "1000",
      ],
    });
    expect(
      classifyCommand(manifest("opcua").rules ?? [], "opcua-tool", prepared.json.command.args).risk,
    ).toBe("device-read");
    const result = (value: number, severity: string): Json => ({
      format: 1,
      kind: "opcua-tool-result",
      tool: "opcua-tool",
      operation: "read",
      startedAt: new Date().toISOString(),
      status: "pass",
      errors: [],
      server: { alias: "skid", endpoint: "opc.tcp://127.0.0.1:4840" },
      profile: { path: "opcua/plc.json", sha256: sha(join(root, "opcua", "plc.json")), name: "PS-01 PLC" },
      points: [{ name: "level", value, variantType: "Double", status: { code: 0, name: "x", severity } }],
      lifecycle: { physical: "unchanged" },
    });
    await writeFile(join(root, "uncertain.json"), JSON.stringify(result(51.5, "uncertain")));
    const uncertain = ct(["record", "--run", run, "--step", "S-06", "--evidence", "uncertain.json"]);
    expect(uncertain.json.step).toMatchObject({ verdict: "blocked", reason: "quality-uncertain" });
    ct(["prepare", "--run", run, "--step", "S-06", "--retest"]);
    const wrongServer = { ...result(51.5, "good"), server: { alias: "plc2" } };
    await writeFile(join(root, "other-server.json"), JSON.stringify(wrongServer));
    expect(codes(ct(["record", "--run", run, "--step", "S-06", "--evidence", "other-server.json"]))).toEqual([
      "evidence-mismatch",
    ]);
    await writeFile(join(root, "good.json"), JSON.stringify(result(51.5, "good")));
    const good = ct(["record", "--run", run, "--step", "S-06", "--evidence", "good.json"]);
    expect(good.json.step).toMatchObject({ verdict: "pass", reason: "expectation-met" });
    expect(good.json.step.attempts[1].value).toBe(51.5);

    // A subscription is judged on its statistics.
    const subscribe = ct(["prepare", "--run", run, "--step", "S-10"]);
    expect(subscribe.json.command.args).toEqual([
      "subscribe",
      "--server",
      "skid",
      "--profile",
      "opcua/plc.json",
      "--point",
      "level",
      "--duration",
      "5",
      "--interval",
      "500",
      "--timeout",
      "1000",
    ]);
    const subscription = {
      ...result(0, "good"),
      operation: "subscribe",
      points: [{ name: "level", variantType: "Double" }],
      subscription: { rows: 10, dropped: 0, gaps: [], stats: { level: { samples: 10, min: 15.5, max: 60 } } },
    };
    await writeFile(join(root, "subscription.json"), JSON.stringify(subscription));
    const low = ct(["record", "--run", run, "--step", "S-10", "--evidence", "subscription.json"]);
    expect(low.json.step).toMatchObject({ verdict: "fail", reason: "expectation-not-met" });
    expect(low.json.step.attempts[0].value).toEqual({ min: 15.5, max: 60 });
    ct(["prepare", "--run", run, "--step", "S-10", "--retest"]);
    const noisy: Json = { ...subscription, startedAt: new Date().toISOString() };
    noisy.subscription = {
      ...subscription.subscription,
      stats: { level: { samples: 10, good: 9, bad: 1, min: 40, max: 60 } },
    };
    await writeFile(join(root, "noisy.json"), JSON.stringify(noisy));
    const bad = ct(["record", "--run", run, "--step", "S-10", "--evidence", "noisy.json"]);
    expect(bad.json.step).toMatchObject({ verdict: "fail", reason: "quality-bad" });
  });
});

describe("interruptions, holds and stop (IND-03-C)", { timeout: 180_000 }, () => {
  it("keeps a lost write unknown, holds the point, never retries, and stops with an explicit final state", async () => {
    const run = await started();
    expect(execute(run, "PC-01").recorded.json.step.verdict).toBe("pass");
    await faults([{ function: 6, action: "drop", times: 1 }]);
    const lost = execute(run, "S-02", { acknowledge: true });
    expect(lost.device.json.errors.map((e: Json) => e.code)).toContain("response-lost");
    expect(lost.recorded.json.step).toMatchObject({ verdict: "blocked", reason: "response-lost" });
    expect(lost.recorded.json.step.attempts[0].evidence.physical).toBe("unknown");
    expect(lost.recorded.json.holds).toEqual([
      expect.objectContaining({ step: "S-02", resource: "vfd", point: "speed_ref", reason: "response-lost" }),
    ]);
    const writes = simLog().filter((entry) => entry.function === 6).length;
    // No write is handed out while the point is held: not the retest, not another write.
    expect(codes(ct(["prepare", "--run", run, "--step", "S-02", "--retest"]))).toEqual(["physical-unknown"]);
    const status = ct(["status", "--run", run]);
    expect(status.json.holds).toHaveLength(1);
    expect(status.json.next.map((entry: Json) => entry.id)).not.toContain("S-02");

    // A read that times out is interrupted too, and leaves the hold in place.
    await faults([{ function: 3, action: "delay", ms: 3000, times: -1 }]);
    const slow = execute(run, "S-03");
    expect(slow.recorded.json.step).toMatchObject({ verdict: "blocked", reason: "timeout" });
    expect(slow.recorded.json.holds).toHaveLength(1);
    await faults([]);

    const stop = ct(["stop", "--run", run, "--reason", "Customer stopped the test"]);
    expect(stop.code, stop.stdout).toBe(0);
    expect(stop.json.run).toMatchObject({ state: "stopped" });
    expect(stop.json.final).toMatchObject({
      holds: [expect.objectContaining({ step: "S-02", point: "speed_ref", physical: "unknown" })],
      cleanupPending: ["C-01", "C-02"],
    });
    const final = Object.fromEntries(stop.json.steps.map((step: Json) => [step.id, step.verdict]));
    expect(final).toMatchObject({
      "PC-01": "pass",
      "S-01": "not-run",
      "S-02": "blocked",
      "S-03": "blocked",
      "S-06": "not-run",
    });
    expect(codes(ct(["prepare", "--run", run, "--step", "S-06"]))).toEqual(["run-closed"]);
    expect(codes(ct(["skip", "--run", run, "--step", "S-07", "--reason", "x"]))).toEqual(["run-closed"]);
    expect(ct(["status", "--run", run]).json.next.map((entry: Json) => entry.id)).toEqual(["C-01", "C-02"]);
    // Nothing was sent by itself after the lost write.
    expect(simLog().filter((entry) => entry.function === 6)).toHaveLength(writes);

    // The declared cleanup writes are handed out while a point is held; the one writing that point clears the hold.
    const stopPump = execute(run, "C-01", { acknowledge: true });
    expect(stopPump.recorded.json.step.verdict).toBe("pass");
    expect(stopPump.recorded.json.holds).toHaveLength(1);
    const cleanup = execute(run, "C-02", { acknowledge: true });
    expect(cleanup.recorded.json.step.verdict).toBe("pass");
    expect(cleanup.recorded.json.holds).toEqual([]);
    const report = ct(["report", "--run", run]);
    expect(report.json.summary).toMatchObject({ execution: "stopped" });
    const reportJson = await readJson(join(root, run, "report.json"));
    expect(reportJson.stop).toMatchObject({ reason: "Customer stopped the test" });
    expect(Object.fromEntries(reportJson.requirements.map((r: Json) => [r.id, r.verdict]))).toMatchObject({
      "R-01": "pass",
      "R-03": "blocked",
    });
  });

  it("clears a hold by a read of the held point, after which the retest may write again", async () => {
    const run = await started();
    execute(run, "PC-01");
    await faults([{ function: 6, action: "drop", times: 1 }]);
    execute(run, "S-02", { acknowledge: true });
    await faults([]);
    // The dropped write was applied by the device: the read shows it, and the state is known again.
    const read = execute(run, "S-03");
    expect(read.recorded.json.step.verdict).toBe("pass");
    expect(read.recorded.json.holds).toEqual([]);
    const retest = execute(run, "S-02", { retest: true, acknowledge: true });
    expect(retest.recorded.json.step).toMatchObject({ verdict: "pass" });
    expect(retest.recorded.json.step.attempts.map((a: Json) => a.verdict)).toEqual(["blocked", "pass"]);
  });

  it("blocks a passing write without a confirmed readback and holds its point while the physical state is pending", async () => {
    const run = await started();
    execute(run, "PC-01");
    const prepared = ct(["prepare", "--run", run, "--step", "S-02"]);
    expect(prepared.code, prepared.stdout).toBe(0);
    const device = mt([...prepared.json.command.args, "--acknowledge-effect"]);
    const real = await readJson(join(root, device.json.resultPath));
    expect(real).toMatchObject({ status: "pass", write: { readback: "confirmed" } });
    const variant = async (name: string, physical: string): Promise<string> => {
      const document: Json = structuredClone(real);
      document.startedAt = new Date().toISOString();
      document.write.readback = "not-evaluated";
      document.lifecycle.physical = physical;
      await writeFile(join(root, name), JSON.stringify(document));
      return name;
    };
    // A known physical state: blocked, but nothing to hold.
    const known = ct([
      "record",
      "--run",
      run,
      "--step",
      "S-02",
      "--evidence",
      await variant("no-readback.json", "confirmed"),
    ]);
    expect(known.json.step).toMatchObject({ verdict: "blocked", reason: "readback-not-evaluated" });
    expect(known.json.holds).toEqual([]);
    // A pending physical state is not known either: the point is held and no write is handed out.
    expect(ct(["prepare", "--run", run, "--step", "S-02", "--retest"]).code).toBe(0);
    const pending = ct([
      "record",
      "--run",
      run,
      "--step",
      "S-02",
      "--evidence",
      await variant("pending.json", "pending"),
    ]);
    expect(pending.json.step).toMatchObject({ verdict: "blocked", reason: "readback-not-evaluated" });
    expect(pending.json.step.attempts[1].evidence.physical).toBe("pending");
    expect(pending.json.holds).toEqual([
      expect.objectContaining({ step: "S-02", point: "speed_ref", reason: "readback-not-evaluated" }),
    ]);
    expect(codes(ct(["prepare", "--run", run, "--step", "S-02", "--retest"]))).toEqual(["physical-unknown"]);
  });

  it("treats a write handed out but never recorded as unknown: no second write, and a hold after Stop", async () => {
    const run = ct([
      "start",
      "--plan",
      await plan((d) =>
        d.steps.push({
          id: "S-11",
          title: "Set the P1 speed reference to 30 Hz",
          stage: "automatic",
          requirements: ["R-03"],
          objects: ["U1"],
          io: "P1_SPEED_REF",
          action: {
            tool: "modbus",
            resource: "vfd",
            profile: "vfd",
            operation: "write",
            point: "speed_ref",
            value: 30,
          },
        }),
      ),
    ]).json.run.path;
    execute(run, "PC-01");
    expect(ct(["prepare", "--run", run, "--step", "S-02"]).code).toBe(0);
    expect(codes(ct(["prepare", "--run", run, "--step", "S-11"]))).toEqual(["physical-unknown"]);
    expect(ct(["prepare", "--run", run, "--step", "S-03"]).code).toBe(0);
    const stop = ct(["stop", "--run", run, "--reason", "Emergency stop pressed"]);
    expect(stop.json.final.holds).toEqual([
      expect.objectContaining({ step: "S-02", point: "speed_ref", reason: "stopped", physical: "unknown" }),
    ]);
    expect(stop.json.steps.find((step: Json) => step.id === "S-02")).toMatchObject({
      verdict: "not-run",
      reason: "stopped",
    });
    expect(stop.json.final.holds).toHaveLength(1);
  });
});
