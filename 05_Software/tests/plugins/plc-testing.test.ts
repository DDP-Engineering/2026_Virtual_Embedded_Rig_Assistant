// The plc-testing plugin without a PLC or a vendor tool. plc-tool designs plc-engineering's two-pump example (placeholder
// data) into an application run folder; plc-test-tool prepares the plugin's example plan against it, simulates it on
// its scan interpreter of the generated Structured Text and evaluates observations. Every helper call runs under a
// sitecustomize guard that makes opening a socket or starting a process fail. Passing these tests proves neither a
// vendor runtime nor CPU timing: the simulator is a simplified scan model.
// REQ-DATA-1c345177 REQ-FUNC-7076c09d REQ-SEC-8b1b06a1 REQ-FUNC-2677eee0 REQ-REL-e5841024 REQ-FUNC-9f3dd79c
// REQ-REL-8cd28bdd REQ-FUNC-8e1fe64d REQ-REL-a054e482 REQ-FUNC-ec001af1 REQ-FUNC-634190e1 REQ-FUNC-3e8e5324
// REQ-TEST-23cb3bec
import { spawnSync } from "node:child_process";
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
const pluginFolder = join(plugins, "plc-testing");
const script = join(pluginFolder, "scripts", "plc_test_tool.py");
const engineering = join(plugins, "plc-engineering");
const plcTool = join(engineering, "scripts", "plc_tool.py");
const windows = process.platform === "win32";
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));
// biome-ignore lint/suspicious/noExplicitAny: printed JSON documents and fixture data, checked field by field.
type Json = Record<string, any>;

/** plc-test-tool uses the standard library only: any Python 3.11+ runs it. */
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(
    name,
    ["-c", "import sys; assert sys.version_info >= (3, 11); print(sys.executable)"],
    {
      encoding: "utf8",
    },
  );
  if (found.status !== 0) throw new Error(`These tests need Python 3.11+ as ${name}: ${found.stderr}`);
  return found.stdout.trim();
})();

const GUARD = [
  "import os, socket, subprocess",
  "def _refuse(*args, **kwargs):",
  "    raise RuntimeError('guard: the helper opened a socket or a process')",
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

let guardFolder = "";
let root = "";

interface Run {
  code: number | null;
  json: Json;
  stdout: string;
  stderr: string;
}
function cleanEnv() {
  const { VERA_RUN_CONTROL: _a, VERA_RESOURCE_STATE: _b, VERA_PATH_SCOPE: _c, ...rest } = process.env;
  return rest;
}
function helper(file: string, args: string[], env: Record<string, string> = {}): Run {
  const result = spawnSync(python, [file, ...args], {
    cwd: root,
    env: { ...cleanEnv(), PYTHONPATH: guardFolder, PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", ...env },
    encoding: "utf8",
    timeout: 120_000,
  });
  let json: Json = {};
  try {
    json = JSON.parse(result.stdout || "{}");
  } catch {
    json = { unparsed: result.stdout, stderr: result.stderr };
  }
  return { code: result.status, json, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}
/** plc-test-tool, always under the socket and process guard. */
const ptt = (args: string[], env: Record<string, string> = {}) => helper(script, args, env);
const codes = (run: Run): string[] => (run.json.errors ?? []).map((error: Json) => error.code);
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const results = () => join(root, "electrical-automation-results");
const runFolders = () => (existsSync(results()) ? readdirSync(results()).sort() : []);
const APP = "electrical-automation-results/app";
const PLAN = "plc-tests/two-pump.json";
const app = (relative: string) => join(root, APP, relative);

async function readJson(path: string): Promise<Json> {
  return JSON.parse(await readFile(path, "utf8"));
}
async function changeJson(path: string, change: (document: Json) => void) {
  const document = await readJson(path);
  change(document);
  await writeFile(path, `${JSON.stringify(document, null, 2)}\n`);
}
async function changeText(file: string, from: string, to: string) {
  const before = await readFile(file, "utf8");
  expect(before, `${file} holds ${from}`).toContain(from);
  await writeFile(file, before.replace(from, to));
}
/** prepare the (possibly changed) plan; returns the prepared run folder, workbench-relative. */
function prepare(runId = "prepared", plan = PLAN): string {
  const run = ptt(["prepare", "--plan", plan, "--application", APP, "--run-id", runId]);
  expect(run.code, run.stdout + run.stderr).toBe(0);
  return run.json.run.path;
}
const scenario = (document: Json, id: string): Json =>
  document.scenarios.find((item: Json) => item.id === id);

beforeAll(async () => {
  guardFolder = await mkdtemp(join(tmpdir(), "vera-plc-test-guard-"));
  await writeFile(join(guardFolder, "sitecustomize.py"), GUARD);
});
afterAll(async () => {
  await rm(guardFolder, { recursive: true, force: true });
});
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-plc-test-"));
  await mkdir(join(root, "plc"));
  await mkdir(join(root, "plc-tests"));
  await mkdir(join(root, "electrical-automation-catalogs"));
  const examples = join(engineering, "examples");
  await copyFile(join(examples, "two-pump-request.json"), join(root, "plc", "two-pump-request.json"));
  await copyFile(join(examples, "two-pump-model.json"), join(root, "electrical-automation-model.json"));
  await copyFile(
    join(examples, "plc-catalog.json"),
    join(root, "electrical-automation-catalogs", "cat-plc-example.json"),
  );
  await copyFile(join(pluginFolder, "examples", "two-pump-tests.json"), join(root, PLAN));
  const designed = helper(plcTool, ["design", "--request", "plc/two-pump-request.json", "--run-id", "app"]);
  expect(designed.code, designed.stdout + designed.stderr).toBe(0);
});

describe("package", () => {
  it("publishes the official plc-testing package: one standard-library helper, every form safe, skills, help, catalog and pack", async () => {
    const m = manifest();
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(m).toMatchObject({
      id: "plc-testing",
      ecosystem: "automation",
      platforms: ["windows-x64", "linux-x64"],
    });
    expect(Object.keys(m.programs ?? {})).toEqual(["plc-test-tool"]);
    const program = m.programs?.["plc-test-tool"];
    expect(program?.install).toEqual({ script: "scripts/plc_test_tool.py" });
    expect(program?.resources).toBeUndefined();
    expect(readFileSync(script, "utf8")).toContain("dependencies = []");
    for (const line of [
      "plc-test-tool --version",
      "plc-test-tool capabilities",
      `plc-test-tool prepare --plan ${PLAN} --application ${APP}`,
      "plc-test-tool simulate --prepared out/p --timeout 60",
      "plc-test-tool evaluate --prepared out/p --observations out/o/observations.json",
    ]) {
      const [name, ...args] = line.split(" ");
      expect(classifyCommand(m.rules ?? [], name as string, args).risk, line).toBe("safe");
    }
    const catalog = parse(readFileSync(join(plugins, "catalog.yaml"), "utf8"));
    expect(catalog.official).toContain("plc-testing");
    expect(catalog.metadata["plc-testing"].keywords).toContain("JUnit");
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    const automation = packs.find((pack: { id: string }) => pack.id === "automation");
    expect(automation.groups).toContainEqual({
      name: "PLC application tests",
      plugins: ["plc-testing"],
      default: true,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    for (const locale of ["en", "ro", "de", "fr"])
      expect(existsSync(join(pluginFolder, "help", `${locale}.md`)), locale).toBe(true);
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await store.install(pluginFolder);
    const installed = await store.load("plc-testing");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const names = (await skills.list())
      .filter((skill) => skill.plugin === "plc-testing")
      .map((skill) => skill.name);
    expect(names).toEqual(["plc-test-plans"]);
    const text = (await skills.read("plugin", "plc-test-plans")).content;
    for (const word of [
      "vera-plc-test-plan",
      "prepare",
      "simulate",
      "codesys-tool test",
      "evaluate",
      "not a timing test",
    ])
      expect(text).toContain(word);
  });

  it("carries plc-engineering's ST parser and workspace.py as byte-identical copies and refuses unknown operations", async () => {
    for (const name of ["stparse.py", "workspace.py"]) {
      const ours = await readFile(join(pluginFolder, "scripts", "plc_test_support", name));
      const theirs = await readFile(join(engineering, "scripts", "plc_support", name));
      expect(ours.equals(theirs), name).toBe(true);
    }
    for (const args of [["force"], ["run"], ["simulate", "--prepared", "x", "--force"]]) {
      const run = ptt(args);
      expect(run.code, args.join(" ")).toBe(2);
      expect(codes(run)).toEqual(["arguments"]);
    }
    expect(ptt(["--version"]).stdout.trim()).toMatch(/^plc-test-tool \d+\.\d+\.\d+$/);
    const capabilities = ptt(["capabilities"]);
    expect(capabilities.json).toMatchObject({ status: "ok", kind: "plc-test-tool-result" });
    expect(capabilities.json.stepKinds).toEqual(["set", "wait", "expect", "restart"]);
    expect(capabilities.json.backends.map((backend: Json) => backend.name)).toEqual(["simulator", "codesys"]);
  });
});

describe("prepare", () => {
  it("binds the plan to the application's program, tags and io list by hash and resolves every named tag", async () => {
    const run = ptt(["prepare", "--plan", PLAN, "--application", APP, "--run-id", "prepared"]);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.json).toMatchObject({ status: "prepared", run: { id: "prepared" } });
    expect(run.json.warnings).toEqual([]);
    const folder = join(root, run.json.run.path);
    const prepared = await readJson(join(folder, "prepared-plan.json"));
    expect(run.json.preparedSha256).toBe(sha(join(folder, "prepared-plan.json")));
    expect(prepared).toMatchObject({ format: 1, kind: "plc-test-prepared", cycle: 10 });
    expect(prepared.plan).toEqual({ path: PLAN, sha256: sha(join(root, PLAN)) });
    expect(readFileSync(join(folder, "inputs", "test-plan.json"))).toEqual(readFileSync(join(root, PLAN)));
    const files = prepared.application.files as Json[];
    const program = readdirSync(app("program")).map((name) => `program/${name}`);
    expect(files.map((file) => file.path).sort()).toEqual(
      [...program, "plcopen.xml", "plc-io-list.json", "plc-tags.json"].sort(),
    );
    for (const file of files) expect(file.sha256, file.path).toBe(sha(app(file.path)));
    const lines = (part: string) =>
      files
        .filter((file) => file.part === part)
        .sort((a, b) => (a.path < b.path ? -1 : 1))
        .map((file) => `${file.path}\t${file.sha256}\n`)
        .join("");
    expect(prepared.application.sha256).toBe(createHash("sha256").update(lines("program")).digest("hex"));
    expect(prepared.application.ioSha256).toBe(createHash("sha256").update(lines("io")).digest("hex"));
    expect(prepared.application.path).toBe(APP);
    expect(prepared.tags.P1_Cmd).toEqual({ type: "BOOL", class: "DO", address: "%QX0.0", stimulus: false });
    expect(prepared.tags.Tank_Level_Raw).toEqual({
      type: "INT",
      class: "AI",
      address: "%IW64",
      stimulus: true,
    });
    expect(prepared.tags.Auto_Mode).toMatchObject({ type: "BOOL", class: "SW", stimulus: true });
    expect(prepared.tags["Pump1_Status.Running"]).toEqual({
      type: "BOOL",
      class: null,
      address: null,
      stimulus: false,
    });
    expect(prepared.requirements.map((requirement: Json) => requirement.id)).toEqual([
      "R-01",
      "R-02",
      "R-03",
      "R-04",
      "R-05",
      "R-06",
      "R-07",
    ]);
    const steps = scenario(prepared, "high-level-alarm").steps;
    expect(steps[1]).toEqual({
      index: 1,
      kind: "expect",
      values: { High_Level_Alarm: { equals: true }, Tank_Level: { min: 94.9, max: 95.1 } },
      within: 20,
    });
    expect(scenario(prepared, "restart").steps[3]).toEqual({ index: 3, kind: "restart", mode: "cold" });
  });

  it("refuses malformed plans, unknown tags and requirements and wrong value types before any folder", async () => {
    const cases: [string, (plan: Json) => void, string, string][] = [
      ["unknown key", (plan) => (plan.extra = 1), "plan-field", "plan"],
      [
        "two step kinds",
        (plan) => (plan.scenarios[0].steps[0].wait = 5),
        "plan-field",
        "scenarios[0].steps[0]",
      ],
      [
        "wait 0",
        (plan) => (plan.scenarios[1].steps[3] = { wait: 0 }),
        "plan-limit",
        "scenarios[1].steps[3].wait",
      ],
      [
        "within and hold",
        (plan) => (plan.scenarios[0].steps[1].hold = 10),
        "plan-field",
        "scenarios[0].steps[1]",
      ],
      [
        "misspelled tag",
        (plan) => (plan.scenarios[0].steps[0].set = { Auto_Mod: true }),
        "unknown-tag",
        "Auto_Mod",
      ],
      [
        "INT out of range",
        (plan) => (plan.scenarios[0].steps[0].set = { Tank_Level_Raw: 40000 }),
        "value-type",
        "Tank_Level_Raw",
      ],
      [
        "text for BOOL",
        (plan) => (plan.scenarios[0].steps[0].set = { Auto_Mode: "on" }),
        "value-type",
        "Auto_Mode",
      ],
      [
        "unknown requirement",
        (plan) => (plan.scenarios[0].requirements = ["R-99"]),
        "unknown-requirement",
        "R-99",
      ],
      [
        "duplicate id",
        (plan) => (plan.scenarios[1].id = plan.scenarios[0].id),
        "plan-field",
        "scenarios[1].id",
      ],
      ["cycle 0", (plan) => (plan.cycle = 0), "plan-limit", "cycle"],
      ["wrong kind", (plan) => (plan.kind = "vera-plc-design"), "plan-format", "kind"],
      [
        "range on BOOL",
        (plan) => (plan.scenarios[0].steps[1].expect = { P1_Cmd: { min: 0, max: 1 } }),
        "value-type",
        "P1_Cmd",
      ],
    ];
    for (const [name, change, code, where] of cases) {
      await copyFile(join(pluginFolder, "examples", "two-pump-tests.json"), join(root, PLAN));
      await changeJson(join(root, PLAN), change);
      const run = ptt(["prepare", "--plan", PLAN, "--application", APP]);
      expect(run.code, name).toBe(2);
      expect(codes(run), name).toEqual([code]);
      expect(run.json.errors[0].message, name).toContain(where);
      expect(runFolders(), name).toEqual(["app"]);
    }
    await writeFile(join(root, PLAN), '{"format": 1, "kind": "vera-plc-test-plan", "cycle": NaN}');
    expect(codes(ptt(["prepare", "--plan", PLAN, "--application", APP]))).toEqual(["plan-format"]);
    await rm(app("plc-tags.json"));
    await copyFile(join(pluginFolder, "examples", "two-pump-tests.json"), join(root, PLAN));
    expect(codes(ptt(["prepare", "--plan", PLAN, "--application", APP]))).toEqual(["application-format"]);
    expect(runFolders()).toEqual(["app"]);
  });

  it("refuses a plan that writes an output or a computed tag, before any folder", async () => {
    await changeJson(join(root, PLAN), (plan) => {
      plan.scenarios[0].steps[0].set = { P1_Cmd: true };
    });
    const output = ptt(["prepare", "--plan", PLAN, "--application", APP]);
    expect(output.code).toBe(2);
    expect(codes(output)).toEqual(["output-write"]);
    expect(output.json.errors[0].message).toContain("P1_Cmd");
    await changeJson(join(root, PLAN), (plan) => {
      plan.scenarios[0].steps[0].set = { Tank_Level: 50.0 };
    });
    const computed = ptt(["prepare", "--plan", PLAN, "--application", APP]);
    expect(codes(computed)).toEqual(["not-stimulus"]);
    await changeJson(join(root, PLAN), (plan) => {
      plan.scenarios[0].steps[0].set = { "Pump1_Status.Failed": false };
    });
    expect(codes(ptt(["prepare", "--plan", PLAN, "--application", APP]))).toEqual(["not-stimulus"]);
    expect(runFolders()).toEqual(["app"]);
  });

  it("prepares a planted defect with the warning candidate-changed", async () => {
    await changeText(app("program/fb_duty_standby.st"), "Duty := 2; (* alternate", "Duty := 1; (* alternate");
    const run = ptt(["prepare", "--plan", PLAN, "--application", APP]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.warnings.map((warning: Json) => warning.code)).toEqual(["candidate-changed"]);
  });
});

describe("simulate", { timeout: 120_000 }, () => {
  it("passes every example scenario on the fixture with simulated times the generated ST implies, JUnit and traceability", async () => {
    const prepared = prepare();
    const run = ptt(["simulate", "--prepared", prepared, "--run-id", "sim"]);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.json).toMatchObject({
      status: "pass",
      counts: { passed: 11, failed: 0, skipped: 0, incomplete: 0 },
    });
    const folder = join(root, run.json.run.path);
    for (const name of ["observations.json", "test-results.json", "junit.xml", "report.md", "result.json"])
      expect(existsSync(join(folder, name)), name).toBe(true);
    const observations = await readJson(join(folder, "observations.json"));
    expect(observations).toMatchObject({
      format: 1,
      kind: "plc-test-observations",
      status: "completed",
      backend: { name: "simulator", timeModel: "simulated-scan" },
      prepared: { sha256: sha(join(root, prepared, "prepared-plan.json")) },
    });
    expect(observations.backend.statement).toContain("not a timing test");
    // Times: samples carry simulated time (scans x 10 ms), no runtime time; the feedback timer of T#5S runs out at
    // 5030 ms (the run command comes in the second scan, the timer starts in the third).
    const timeout = scenario(observations, "feedback-timeout").steps as Json[];
    const [, , hold = {}, within = {}] = timeout;
    const failed = within.samples.find((sample: Json) => sample.values["Pump1_Status.Failed"] === true);
    expect(failed).toMatchObject({ simulatedMs: 5030, scans: 503 });
    for (const step of timeout) expect(step.runtimeMs).toBeNull();
    for (const sample of hold.samples) expect(sample.simulatedMs).toBe(sample.scans * 10);
    expect(hold.samples.at(-1).simulatedMs - hold.samples[0].simulatedMs).toBeGreaterThanOrEqual(4900);
    const first = scenario(observations, "auto-start-stop").steps[1].samples as Json[];
    expect(first.map((sample) => sample.values.P1_Cmd)).toEqual([false, false, true]);
    // Every scenario starts from a cold start: the second one starts the first pump again.
    expect(scenario(observations, "alternation").steps[1].samples.at(-1).values).toEqual({
      P1_Cmd: true,
      P2_Cmd: false,
    });
    const tested = await readJson(join(folder, "test-results.json"));
    expect(tested).toMatchObject({
      format: 1,
      kind: "plc-test-results",
      status: "pass",
      timeModel: "simulated-scan",
    });
    expect(tested.statement).toContain("not a timing test");
    expect(tested.traceability.map((entry: Json) => [entry.requirement, entry.verdict])).toEqual([
      ["R-01", "passed"],
      ["R-02", "passed"],
      ["R-03", "passed"],
      ["R-04", "passed"],
      ["R-05", "passed"],
      ["R-06", "passed"],
      ["R-07", "passed"],
    ]);
    const junit = readFileSync(join(folder, "junit.xml"), "utf8");
    expect(junit).toMatch(/<testsuite [^>]*tests="11"[^>]*failures="0"[^>]*errors="0"[^>]*skipped="0"/);
    expect(junit.match(/<testcase /g)).toHaveLength(11);
    expect(junit).toContain('classname="plc-testing.simulator"');
    expect(junit).toContain('<property name="requirements" value="R-06, R-03" />');
    expect(junit).toContain('<property name="timeModel" value="simulated-scan" />');
    const markdown = readFileSync(join(folder, "report.md"), "utf8");
    expect(markdown).toContain("not a timing test");
    expect(markdown).toContain("| R-05 |");
  });

  it("fails the scenario that covers each planted defect, naming the tag, expected and observed values", async () => {
    const defects: [string, string, string, string, string[]][] = [
      [
        "program/fb_duty_standby.st",
        "Duty := 2; (* alternate",
        "Duty := 1; (* alternate",
        "P2_Cmd",
        ["alternation"],
      ],
      [
        "program/prg_main.st",
        "FeedbackTime := T#5S, Reset := Fault_Reset);\nPump1",
        "FeedbackTime := T#50S, Reset := Fault_Reset);\nPump1",
        "Pump1_Status.Failed",
        ["feedback-timeout", "restart"],
      ],
      [
        "program/fb_analog_in.st",
        "IF Raw < UnderRange OR Raw > OverRange THEN",
        "IF Raw > OverRange THEN",
        "P1_Cmd",
        ["invalid-level-sensor", "alarm-reset"],
      ],
    ];
    for (const [file, from, to, tag, failing] of defects) {
      const [firstFailing = ""] = failing;
      const original = await readFile(app(file), "utf8");
      await changeText(app(file), from, to);
      const prepared = prepare(`prepared-${firstFailing}`);
      const run = ptt(["simulate", "--prepared", prepared, "--run-id", `sim-${firstFailing}`]);
      expect(run.code, file).toBe(1);
      expect(run.json.status).toBe("fail");
      const tested = await readJson(join(root, run.json.run.path, "test-results.json"));
      const failedIds = tested.scenarios
        .filter((item: Json) => item.verdict === "failed")
        .map((item: Json) => item.id);
      expect(failedIds, file).toEqual(failing);
      const failure = scenario(tested, firstFailing).failure;
      expect(failure.tag, file).toBe(tag);
      expect(failure).toHaveProperty("expected");
      expect(failure).toHaveProperty("observed");
      expect(typeof failure.simulatedMs).toBe("number");
      // A failed expect ends the scenario: the steps after it did not run and are not counted as passed.
      expect(scenario(tested, firstFailing).steps.at(-1).verdict).not.toBe("passed");
      expect(readFileSync(join(root, run.json.run.path, "junit.xml"), "utf8")).toContain("<failure");
      await writeFile(app(file), original);
    }
    // The protection trip is ignored and the interlocks removed: both interlock scenarios fail.
    await changeText(app("program/fb_motor.st"), "IF tFeedback.Q OR Fault THEN", "IF tFeedback.Q THEN");
    await changeText(
      app("program/prg_main.st"),
      "P1_Cmd := fbPump1.Run AND NOT P1_Fault;",
      "P1_Cmd := fbPump1.Run;",
    );
    await changeText(
      app("program/prg_main.st"),
      "(fbStation.Run1 OR (NOT Auto_Mode AND P1_Manual)) AND NOT P1_Fault",
      "(fbStation.Run1 OR (NOT Auto_Mode AND P1_Manual))",
    );
    const run = ptt(["simulate", "--prepared", prepare("prepared-interlock"), "--run-id", "sim-interlock"]);
    expect(run.code).toBe(1);
    const tested = await readJson(join(root, run.json.run.path, "test-results.json"));
    const failed = tested.scenarios
      .filter((item: Json) => item.verdict === "failed")
      .map((item: Json) => item.id);
    expect(failed).toEqual(expect.arrayContaining(["fault-interlock", "manual-interlock"]));
    expect(tested.traceability.find((entry: Json) => entry.requirement === "R-06").verdict).toBe("failed");
  });

  it("refuses a prepared plan whose program, tags, io list or prepared plan changed, before any folder", async () => {
    const changes: [string, () => Promise<void>][] = [
      [
        "program (program/prg_main.st)",
        () => changeText(app("program/prg_main.st"), "Limit := 90.0", "Limit := 95.0"),
      ],
      ["program (program/extra.st)", () => writeFile(app("program/extra.st"), "// added\n")],
      [
        "io (plc-tags.json)",
        () => changeJson(app("plc-tags.json"), (tags) => (tags.tags[0].address = "%IX0.7")),
      ],
      [
        "requirements (inputs/design-request.json)",
        () =>
          changeJson(
            app("inputs/design-request.json"),
            (request) => (request.requirements[0].text = "Changed."),
          ),
      ],
      [
        "prepared-plan.json was edited",
        () =>
          changeJson(
            join(root, "electrical-automation-results/prepared/prepared-plan.json"),
            (p) => (p.scenarios[0].steps[1].within = 500),
          ),
      ],
      [
        "prepared-plan.json was edited",
        // JSON 1 is not true, although Python's == calls them equal: the comparison is byte for byte.
        () =>
          changeJson(
            join(root, "electrical-automation-results/prepared/prepared-plan.json"),
            (p) => (p.scenarios[0].steps[1].values.P1_Cmd.equals = 1),
          ),
      ],
    ];
    for (const [part, change] of changes) {
      await rm(join(root, "electrical-automation-results", "prepared"), { recursive: true, force: true });
      await rm(join(root, "electrical-automation-results", "app"), { recursive: true, force: true });
      const designed = helper(plcTool, [
        "design",
        "--request",
        "plc/two-pump-request.json",
        "--run-id",
        "app",
      ]);
      expect(designed.code).toBe(0);
      const prepared = prepare();
      await change();
      const run = ptt(["simulate", "--prepared", prepared]);
      expect(run.code, part).toBe(2);
      expect(codes(run), part).toEqual(["plan-stale"]);
      expect(run.json.errors[0].message, part).toContain(part);
      const evaluated = ptt(["evaluate", "--prepared", prepared, "--observations", PLAN]);
      expect(codes(evaluated), part).toEqual(["plan-stale"]);
      expect(runFolders(), part).toEqual(["app", "prepared"]);
    }
  });

  it("refuses a program outside the simulator subset and never guesses its behaviour", async () => {
    const cases: [string, string, string][] = [
      [
        "program/prg_main.st",
        "// Outputs, each with its interlocks",
        "WHILE FALSE DO\n    P1_Cmd := FALSE;\nEND_WHILE;\n// Outputs",
      ],
      ["program/extra.st", "", "PROGRAM PRG_Other\nP1_Cmd := FALSE;\nEND_PROGRAM\n"],
      ["program/prg_main.st", "High_Level_Alarm := fbHighLevel.Alarm;", "High_Level_Alarm := ODD(3);"],
      ["program/fb_alarm_high.st", "VAR_OUTPUT", "VAR_IN_OUT\n    Spare : BOOL;\nEND_VAR\nVAR_OUTPUT"],
      ["program/fb_alarm_high.st", "VAR_OUTPUT", "VAR_TEMP\n    Scratch : INT;\nEND_VAR\nVAR_OUTPUT"],
    ];
    for (const [file, from, to] of cases) {
      const original = existsSync(app(file)) ? await readFile(app(file), "utf8") : null;
      if (original === null) await writeFile(app(file), to);
      else await changeText(app(file), from, to);
      const prepared = prepare(`prepared-${cases.findIndex((item) => item[2] === to)}`);
      const before = runFolders();
      const run = ptt(["simulate", "--prepared", prepared]);
      expect(run.code, to).toBe(2);
      expect(codes(run), to).toEqual(["program-unsupported"]);
      expect(runFolders()).toEqual(before);
      if (original === null) await rm(app(file));
      else await writeFile(app(file), original);
    }
  });

  it("ends a stopped or timed-out simulation incomplete, with its reports and no scenario passed that did not run", async () => {
    const prepared = prepare();
    const control = await mkdtemp(join(tmpdir(), "vera-plc-test-control-"));
    await writeFile(join(control, "stop"), "");
    const stopped = ptt(["simulate", "--prepared", prepared, "--run-id", "stopped"], {
      VERA_RUN_CONTROL: control,
    });
    expect(stopped.code, stopped.stdout).toBe(3);
    expect(stopped.json.status).toBe("incomplete");
    const folder = join(root, stopped.json.run.path);
    expect((await readJson(join(folder, "observations.json"))).status).toBe("stopped");
    const tested = await readJson(join(folder, "test-results.json"));
    expect(tested.counts).toEqual({ passed: 0, failed: 0, skipped: 0, incomplete: 11 });
    const junit = readFileSync(join(folder, "junit.xml"), "utf8");
    expect(junit.match(/<error type="incomplete"/g)).toHaveLength(11);
    await rm(control, { recursive: true, force: true });

    await changeJson(join(root, PLAN), (plan) => {
      plan.scenarios[1].steps.splice(4, 0, { wait: 3_000_000 });
    });
    const long = prepare("prepared-long");
    const timed = ptt(["simulate", "--prepared", long, "--run-id", "timed", "--timeout", "1"]);
    expect(timed.code, timed.stdout).toBe(3);
    const timedResults = await readJson(join(root, timed.json.run.path, "test-results.json"));
    expect((await readJson(join(root, timed.json.run.path, "observations.json"))).status).toBe("timeout");
    expect(scenario(timedResults, "auto-start-stop").verdict).toBe("passed");
    expect(scenario(timedResults, "alternation").verdict).toBe("incomplete");
    expect(scenario(timedResults, "restart").verdict).toBe("incomplete");
    expect(timedResults.status).toBe("incomplete");
    const timedJunit = readFileSync(join(root, timed.json.run.path, "junit.xml"), "utf8");
    expect(timedJunit.match(/<error type="incomplete"/g)).toHaveLength(10);
  });
});

describe("interpreter", () => {
  it("divides, wraps and rounds like the PLC types and ends a division by zero as an error", () => {
    const source = [
      "VAR_GLOBAL",
      ...["A", "B", "C", "D", "W", "Z", "E"].map((name) => `    ${name} : INT;`),
      "    R : REAL;",
      "    X : DINT;",
      "END_VAR",
      "PROGRAM P",
      "A := -7 / 2;",
      "B := -7 MOD 2;",
      "C := REAL_TO_INT(2.5);",
      "D := REAL_TO_INT(-2.5);",
      "W := 32767 + 1;",
      "R := INT_TO_REAL(7) / 2.0;",
      "X := LIMIT(0, 5000000, 4000000);",
      "IF E <> 0 THEN",
      "    Z := 1 / (E - E);",
      "END_IF;",
      "END_PROGRAM",
    ].join("\n");
    const code = [
      "import json, sys",
      `sys.path.insert(0, ${JSON.stringify(join(pluginFolder, "scripts"))})`,
      "from plc_test_support.interpreter import Program, RunError",
      "program = Program({'program/p.st': sys.stdin.read()}, 10)",
      "program.scan()",
      "values = {tag: program.read(tag) for tag in ['A', 'B', 'C', 'D', 'W', 'R', 'X']}",
      "program.write('E', 1)",
      "try:",
      "    program.scan()",
      "    error = None",
      "except RunError as failure:",
      "    error = failure.code",
      "print(json.dumps({'values': values, 'error': error}))",
    ].join("\n");
    const result = spawnSync(python, ["-c", code], {
      input: source,
      encoding: "utf8",
      env: { ...cleanEnv(), PYTHONPATH: guardFolder, PYTHONDONTWRITEBYTECODE: "1" },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      values: { A: -3, B: -1, C: 3, D: -3, W: -32768, R: 3.5, X: 4000000 },
      error: "division-by-zero",
    });
  });
});

describe("evaluate", { timeout: 120_000 }, () => {
  it("judges any backend's observations from the samples alone and refuses another plan's", async () => {
    const prepared = prepare();
    const simulated = ptt(["simulate", "--prepared", prepared, "--run-id", "sim"]);
    expect(simulated.code).toBe(0);
    const observed = `${simulated.json.run.path}/observations.json`;
    const again = ptt(["evaluate", "--prepared", prepared, "--observations", observed, "--run-id", "eval"]);
    expect(again.code, again.stdout).toBe(0);
    expect(again.json).toMatchObject({ status: "pass", counts: { passed: 11 } });

    const crafted = join(root, "crafted.json");
    const original = await readJson(join(root, observed));
    const craft = async (change: (document: Json) => void) => {
      const document = structuredClone(original);
      change(document);
      await writeFile(crafted, JSON.stringify(document));
    };
    // A backend that claims success but whose samples contradict the expectation fails the scenario.
    await craft((document) => {
      const step = scenario(document, "manual-interlock").steps[1];
      step.samples[3].values.P1_Cmd = true;
    });
    let run = ptt(["evaluate", "--prepared", prepared, "--observations", "crafted.json"]);
    expect(run.code).toBe(1);
    let tested = await readJson(join(root, run.json.run.path, "test-results.json"));
    expect(scenario(tested, "manual-interlock").verdict).toBe("failed");
    expect(scenario(tested, "manual-interlock").failure).toMatchObject({
      tag: "P1_Cmd",
      expected: { equals: false },
      observed: true,
    });
    // Aborted, not started, skipped and missing steps are never passed.
    await craft((document) => {
      scenario(document, "auto-start-stop").status = "aborted";
      scenario(document, "auto-start-stop").error = { code: "stopped", message: "stop request" };
      scenario(document, "alternation").status = "not-started";
      scenario(document, "alternation").steps = [];
      scenario(document, "manual-mode").status = "skipped";
      scenario(document, "manual-mode").reason = "the backend offers no restart";
      scenario(document, "manual-mode").steps = [];
      scenario(document, "restart").steps.pop();
      document.status = "stopped";
    });
    run = ptt(["evaluate", "--prepared", prepared, "--observations", "crafted.json"]);
    expect(run.code).toBe(3);
    tested = await readJson(join(root, run.json.run.path, "test-results.json"));
    expect(tested.status).toBe("incomplete");
    expect(tested.counts).toEqual({ passed: 7, failed: 0, skipped: 1, incomplete: 3 });
    expect(scenario(tested, "restart").verdict).toBe("incomplete");
    expect(scenario(tested, "manual-mode").verdict).toBe("skipped");
    expect(tested.traceability.find((entry: Json) => entry.requirement === "R-07").verdict).toBe(
      "incomplete",
    );
    const junit = readFileSync(join(root, run.json.run.path, "junit.xml"), "utf8");
    expect(junit).toMatch(/<testsuite [^>]*tests="11"[^>]*failures="0"[^>]*errors="3"[^>]*skipped="1"/);
    expect(junit).toContain("<skipped message=");

    await craft((document) => {
      const step = scenario(document, "manual-interlock").steps[1];
      step.samples = step.samples.slice(0, 3);
    });
    run = ptt(["evaluate", "--prepared", prepared, "--observations", "crafted.json"]);
    expect(run.code).toBe(3);
    tested = await readJson(join(root, run.json.run.path, "test-results.json"));
    expect(scenario(tested, "manual-interlock")).toMatchObject({ verdict: "incomplete" });
    expect(scenario(tested, "manual-interlock").reason).toContain("less than the hold of 200 ms");
    const foldersBefore = runFolders().length;
    await craft((document) => {
      document.prepared.sha256 = "0".repeat(64);
    });
    run = ptt(["evaluate", "--prepared", prepared, "--observations", "crafted.json"]);
    expect(codes(run)).toEqual(["observations-mismatch"]);
    await craft((document) => {
      document.scenarios[0].id = "unknown";
    });
    expect(codes(ptt(["evaluate", "--prepared", prepared, "--observations", "crafted.json"]))).toEqual([
      "observations-format",
    ]);
    await craft((document) => {
      document.scenarios[0].steps[1].kind = "wait";
    });
    expect(codes(ptt(["evaluate", "--prepared", prepared, "--observations", "crafted.json"]))).toEqual([
      "observations-format",
    ]);
    expect(runFolders()).toHaveLength(foldersBefore);
  });

  it("traces a requirement no scenario names as not-tested", async () => {
    await changeJson(join(root, PLAN), (plan) => {
      plan.scenarios = plan.scenarios.filter((item: Json) => !item.requirements.includes("R-07"));
    });
    const run = ptt(["simulate", "--prepared", prepare(), "--run-id", "sim"]);
    expect(run.code).toBe(0);
    const tested = await readJson(join(root, run.json.run.path, "test-results.json"));
    expect(tested.traceability.find((entry: Json) => entry.requirement === "R-07")).toMatchObject({
      verdict: "not-tested",
      scenarios: [],
    });
    expect(tested.untested).toEqual(["R-07"]);
    expect(readFileSync(join(root, run.json.run.path, "report.md"), "utf8")).toContain("not-tested");
  });
});

describe("hand-written Structured Text (review 2026-12-02)", { timeout: 120_000 }, () => {
  // A two-conveyor line as a model writes it by hand: an enumeration, several names per declaration, R_TRIG, TON,
  // TOF and TP, no plc-tags.json and no design request.
  const TYPES = "TYPE E_Line : (IDLE, START_CV2, RUN); END_TYPE\n";
  const GVL = [
    "VAR_GLOBAL",
    "    StartPB, StopOK, CV2Running, JamBlocked : BOOL;",
    "    CV1Cmd AT %QX0.0 : BOOL;",
    "    CV2Cmd, JamFault, Horn, Lamp : BOOL;",
    "    State : E_Line := IDLE;",
    "END_VAR",
    "",
  ].join("\n");
  const PRG = [
    "PROGRAM PRG_Line",
    "VAR",
    "    StartEdge : R_TRIG;",
    "    JamTimer : TON;",
    "    Overrun : TOF;",
    "    Pulse : TP;",
    "END_VAR",
    "StartEdge(CLK := StartPB);",
    "JamTimer(IN := JamBlocked, PT := T#2S);",
    "IF JamTimer.Q THEN JamFault := TRUE; END_IF;",
    "IF NOT StopOK OR JamFault THEN",
    "    State := IDLE;",
    "ELSE",
    "    CASE State OF",
    "        IDLE: IF StartEdge.Q THEN State := START_CV2; END_IF;",
    "        START_CV2: IF CV2Running THEN State := E_Line#RUN; END_IF;",
    "        RUN: IF NOT CV2Running THEN State := IDLE; END_IF;",
    "    ELSE",
    "        State := IDLE;",
    "    END_CASE;",
    "END_IF;",
    "CV2Cmd := State <> IDLE;",
    "CV1Cmd := State = RUN AND CV2Running;",
    "Overrun(IN := CV2Cmd, PT := T#500MS);",
    "Lamp := Overrun.Q;",
    "Pulse(IN := StartEdge.Q, PT := T#100MS);",
    "Horn := Pulse.Q;",
    "END_PROGRAM",
    "",
  ].join("\n");
  const HAND = "conveyor";
  async function writeHand(prg = PRG) {
    await mkdir(join(root, HAND, "program"), { recursive: true });
    await writeFile(join(root, HAND, "program", "types.st"), TYPES);
    await writeFile(join(root, HAND, "program", "gvl.st"), GVL);
    await writeFile(join(root, HAND, "program", "prg_line.st"), prg);
  }
  const plan = (scenarios: Json[]) => ({
    format: 1,
    kind: "vera-plc-test-plan",
    name: "Conveyor",
    cycle: 10,
    scenarios,
  });
  const START = [
    { set: { StopOK: true } },
    { wait: 20 },
    { set: { StartPB: true } },
    { expect: { Horn: true, CV2Cmd: true, CV1Cmd: false, State: 1 }, within: 30 },
    { set: { StartPB: false, CV2Running: true } },
    { expect: { CV1Cmd: true, State: 2 }, within: 30 },
    { expect: { Horn: false }, within: 200 },
  ];

  it("prepares and simulates a folder of hand-written ST with enumerations and standard FBs", async () => {
    await writeHand();
    await writeFile(
      join(root, "plc-tests", "hand.json"),
      JSON.stringify(
        plan([
          { id: "start", title: "CV2 first, CV1 after its feedback", requirements: ["SEQ-1"], steps: START },
          {
            id: "jam",
            title: "A jam over 2 s stops both; the lamp lingers 500 ms",
            requirements: ["JAM-1"],
            steps: [
              ...START.slice(0, 6),
              { set: { JamBlocked: true } },
              { expect: { JamFault: false }, hold: 1900 },
              { expect: { JamFault: true, CV2Cmd: false, CV1Cmd: false }, within: 200 },
              { expect: { Lamp: true }, hold: 400 },
              { expect: { Lamp: false }, within: 200 },
            ],
          },
        ]),
      ),
    );
    const prepared = ptt([
      "prepare",
      "--plan",
      "plc-tests/hand.json",
      "--application",
      HAND,
      "--run-id",
      "hand",
    ]);
    expect(prepared.code, prepared.stdout).toBe(0);
    expect(prepared.json.warnings.map((w: Json) => w.code)).toContain("hand-written");
    const document = await readJson(join(root, prepared.json.run.path, "prepared-plan.json"));
    expect(document.requirements).toEqual([
      { id: "SEQ-1", text: "" },
      { id: "JAM-1", text: "" },
    ]);
    expect(document.tags.StopOK).toMatchObject({ class: "SW", stimulus: true });
    const run = ptt(["simulate", "--prepared", prepared.json.run.path, "--run-id", "hand-sim"]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.counts).toEqual({ passed: 2, failed: 0, skipped: 0, incomplete: 0 });
    expect(run.json.traceability.map((entry: Json) => entry.verdict)).toEqual(["passed", "passed"]);
  });

  it("refuses to set an output or a global the program writes, and fails a wrong expectation", async () => {
    await writeHand();
    const write = async (steps: Json[]) =>
      writeFile(
        join(root, "plc-tests", "bad.json"),
        JSON.stringify(plan([{ id: "x", title: "x", requirements: ["R"], steps }])),
      );
    const prepareBad = () => ptt(["prepare", "--plan", "plc-tests/bad.json", "--application", HAND]);
    await write([{ set: { CV1Cmd: true } }]);
    expect(codes(prepareBad())).toEqual(["output-write"]);
    await write([{ set: { JamFault: false } }]);
    expect(codes(prepareBad())).toEqual(["not-stimulus"]);
    await write([...START.slice(0, 3), { expect: { CV1Cmd: true }, within: 50 }]);
    const prepared = prepareBad();
    expect(prepared.code).toBe(0);
    const run = ptt(["simulate", "--prepared", prepared.json.run.path]);
    expect(run.code).toBe(1);
    expect(run.json.failing[0]).toMatchObject({ id: "x", failure: { tag: "CV1Cmd", observed: false } });
  });

  it("refuses hand-written ST outside the subset as program-unsupported", async () => {
    await writeHand(PRG.replace("CV2Cmd := State <> IDLE;", "FOR i := 1 TO 3 DO CV2Cmd := TRUE; END_FOR;"));
    await writeFile(
      join(root, "plc-tests", "hand.json"),
      JSON.stringify(plan([{ id: "start", title: "start", requirements: ["SEQ-1"], steps: START }])),
    );
    const prepared = ptt(["prepare", "--plan", "plc-tests/hand.json", "--application", HAND]);
    expect(prepared.code).toBe(0);
    expect(codes(ptt(["simulate", "--prepared", prepared.json.run.path]))).toEqual(["program-unsupported"]);
  });
});
