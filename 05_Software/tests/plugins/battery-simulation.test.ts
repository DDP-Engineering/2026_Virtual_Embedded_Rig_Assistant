// battery-simulation (REN-03, spec REQ-DATA-d91d48ca): the helper runs as a real process on VERA_SIM_PYTHON (a Python
// with the plugin's pinned PyBaMM). tests/support/pybamm-reference.py drives the same PyBaMM directly as the reference.
// Without VERA_SIM_PYTHON the helper tests report a skip.
// REQ-DATA-d91d48ca REQ-FUNC-17051991 REQ-FUNC-be56a64e REQ-FUNC-0adcf77d REQ-FUNC-2c147c46 REQ-FUNC-3ab3862f
// REQ-FUNC-14342ae0 REQ-FUNC-c62c09af REQ-FUNC-00269751 REQ-FUNC-a6c9e193 REQ-FUNC-ced5bdef REQ-FUNC-4bf2fe6b
// REQ-FUNC-cc6fc83b REQ-SEC-f0375ffe REQ-PLAT-ae7fb067
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { checkResult } from "../../plugins/electrical-model/src/results.js";
import { listResults } from "../../plugins/electrical-model/src/tools.js";
import { reportSkip } from "../support/skip-marker.js";

const software = fileURLToPath(new URL("../../", import.meta.url));
const plugins = join(software, "plugins");
const pluginFolder = join(plugins, "battery-simulation");
const support = join(pluginFolder, "scripts", "cell_sim_support");
const script = join(pluginFolder, "scripts", "cell_sim.py");
const upsScript = join(plugins, "battery-ups-sizing", "scripts", "ups_sizing.py");
const referenceScript = fileURLToPath(new URL("../support/pybamm-reference.py", import.meta.url));
const python = process.env.VERA_SIM_PYTHON;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));
const RESULTS = "electrical-automation-results";

// biome-ignore lint/suspicious/noExplicitAny: result documents are checked field by field.
type Json = Record<string, any>;

describe("battery-simulation package", () => {
  it("validates the manifest, pins PyBaMM, joins the electrical pack and lists its skill and help (REQ-PLAT-ae7fb067)", async () => {
    const checked = validatePluginManifest(manifest());
    expect(checked.issues).toEqual([]);
    expect(checked.manifest?.platforms).toEqual(["windows-x64", "linux-x64"]);
    expect(checked.manifest?.ecosystem).toBe("electrical");
    expect(checked.manifest?.programs["cell-sim"]?.install).toEqual({ script: "scripts/cell_sim.py" });
    const pins = readFileSync(script, "utf8");
    for (const pin of [
      "pybamm==26.11.0.1",
      "numpy==2.5.5",
      "scipy==1.18.1",
      "casadi==3.8.1",
      "pybammsolvers==0.13.0",
    ])
      expect(pins).toContain(`"${pin}"`);
    expect(parse(readFileSync(join(plugins, "catalog.yaml"), "utf8")).official).toContain(
      "battery-simulation",
    );
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    expect(packs.find((pack: { id: string }) => pack.id === "electrical").groups).toContainEqual({
      name: "Battery cell simulation",
      plugins: ["battery-simulation"],
      default: false,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    for (const language of ["en", "ro", "de", "fr"])
      expect(readFileSync(join(pluginFolder, "help", `${language}.md`), "utf8")).toContain(`${RESULTS}/`);
    expect(readFileSync(join(pluginFolder, "skills", "cell-simulation", "SKILL.md"), "utf8")).toContain(
      "name: cell-simulation",
    );
    const matrix = JSON.parse(readFileSync(join(pluginFolder, "matrix.json"), "utf8"));
    expect(matrix.models).toEqual(["SPM", "SPMe", "DFN"]);
    expect(matrix.thermal).toEqual(["isothermal", "lumped"]);
    for (const set of matrix.sets) {
      expect(set.citation.doi, set.id).toMatch(/^10\./);
      expect(set.domain.temperatureMin, set.id).toBeLessThanOrEqual(set.domain.temperatureMax);
      expect(set.domain.cRateMax, set.id).toBeGreaterThan(0);
    }
  });

  it("disables telemetry before PyBaMM loads and uses no network or data loader (REQ-SEC-f0375ffe)", async () => {
    const entry = readFileSync(script, "utf8");
    const telemetry = entry.indexOf('os.environ["PYBAMM_DISABLE_TELEMETRY"] = "true"');
    expect(telemetry).toBeGreaterThan(0);
    expect(telemetry).toBeLessThan(entry.indexOf("from cell_sim_support"));
    const rules = manifest().rules;
    for (const args of [
      ["--version"],
      ["inspect-model"],
      ["validate-parameters", "--project", "p.json"],
      ["simulate-profile", "--project", "p.json"],
      ["sweep-bounded", "--project", "p.json"],
      ["compare-measured", "--project", "p.json"],
      ["report", "--run", "electrical-automation-results/x"],
    ])
      expect(classifyCommand(rules, "cell-sim", args).risk, args.join(" ")).toBe("safe");
    for (const name of await readdir(support)) {
      if (!name.endsWith(".py")) continue;
      const text = await readFile(join(support, name), "utf8");
      expect(text, name).not.toMatch(
        /^\s*(?:import|from)\s+(?:socket|urllib|http|requests|ssl|subprocess|pooch)\b/m,
      );
      expect(text, name).not.toMatch(/DataLoader|pybamm_data|telemetry\.capture/);
    }
    expect(sha256(await readFile(join(support, "workspace.py")))).toBe(
      sha256(await readFile(join(plugins, "edge-inference", "scripts", "edge_inference", "workspace.py"))),
    );
  });
});

reportSkip(
  !python,
  "battery-simulation helper",
  "set VERA_SIM_PYTHON to a Python with the plugin's pinned PyBaMM",
);

const q = (value: number, unit: string): Json => ({ value, unit });
// The plugin spans SOC 0..100 % over the cell's rated 2.5..4.2 V window; the reference run does the same.
const WINDOW = {
  "Open-circuit voltage at 0% SOC [V]": 2.5,
  "Lower voltage cut-off [V]": 2.5,
  "Open-circuit voltage at 100% SOC [V]": 4.2,
  "Upper voltage cut-off [V]": 4.2,
};
const reference = (): Json =>
  structuredClone({
    kind: "vera-cell-simulation",
    format: 1,
    id: "sim-m50-check",
    title: "LG M50 check at C/2",
    sources: [{ id: "src-test", kind: "user", title: "Test values" }],
    model: { type: "DFN", thermal: "lumped" },
    parameters: {
      set: "ORegan2022",
      overrides: [
        { name: "Total heat transfer coefficient [W.m-2.K-1]", value: 15, source: { id: "src-test" } },
      ],
    },
    initialSoc: q(100, "%"),
    conditions: { ambientTemperature: q(25, "°C") },
    profile: { steps: [{ mode: "current", value: q(2.5, "A"), duration: q(30, "min") }] },
  });

describe.skipIf(!python)("battery-simulation helper", () => {
  let root = "";
  let counter = 0;

  beforeAll(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "vera-sim-")));
    await mkdir(join(root, "data"));
  });
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" };
  const run = (program: string, args: string[]): { code: number | null; json: Json; stdout: string } => {
    const done = spawnSync(python as string, [program, ...args], {
      cwd: root,
      encoding: "utf8",
      env,
      timeout: 600_000,
    });
    let json: Json = {};
    try {
      json = JSON.parse(done.stdout.trim().split("\n").at(-1) || "{}");
    } catch {
      json = {};
    }
    return { code: done.status, json, stdout: done.stdout + done.stderr };
  };
  const sim = (args: string[]) => run(script, args);
  const write = async (project: Json): Promise<string> => {
    counter += 1;
    const name = `project-${counter}.json`;
    await writeFile(join(root, name), JSON.stringify(project, null, 1));
    return name;
  };
  const runId = () => `run-${++counter}`;
  const simulate = async (project: Json, operation = "simulate-profile") => {
    const id = runId();
    const done = sim([operation, "--project", await write(project), "--run-id", id]);
    return { ...done, id };
  };
  const result = (id: string): Json =>
    JSON.parse(readFileSync(join(root, RESULTS, id, "result.json"), "utf8"));
  const series = (id: string, name = "series.csv"): Json[] => {
    const [head, ...rows] = readFileSync(join(root, RESULTS, id, name), "utf8")
      .trim()
      .split("\n");
    const columns = (head as string).split(",");
    return rows.map((row) =>
      Object.fromEntries(row.split(",").map((cell, at) => [columns[at], cell === "" ? null : Number(cell)])),
    );
  };
  const valid = (id: string) => {
    const checked = checkResult(result(id), id);
    expect("result" in checked ? null : checked.problem).toBeNull();
    expect(existsSync(join(root, RESULTS, id, "report.md"))).toBe(true);
  };
  const value = (doc: Json, name: string, subject = "sim-m50-check"): number =>
    doc.intermediate.find((entry: Json) => entry.name === name && entry.subject === subject)?.value;
  const criterion = (doc: Json, id: string, subject = "sim-m50-check"): Json =>
    doc.criteria.find((entry: Json) => entry.id === id && entry.subject === subject);
  const pybamm = async (request: Json): Promise<Json> => {
    counter += 1;
    const file = join(root, `reference-${counter}.json`);
    await writeFile(file, JSON.stringify(request));
    const done = run(referenceScript, [file]);
    expect(done.code, done.stdout).toBe(0);
    return done.json;
  };
  const near = (actual: number, expected: number, relative = 0.005) =>
    expect(Math.abs(actual - expected) / Math.abs(expected), `${actual} vs ${expected}`).toBeLessThan(
      relative,
    );

  it("lists the proven matrix and the hashes of a project without writing (REQ-FUNC-17051991)", async () => {
    const listed = sim(["inspect-model"]);
    expect(listed.code, listed.stdout).toBe(0);
    expect(listed.json.models).toEqual(["SPM", "SPMe", "DFN"]);
    expect(listed.json.thermal).toEqual(["isothermal", "lumped"]);
    const set = listed.json.sets.find((entry: Json) => entry.id === "ORegan2022");
    expect(set.citation.doi).toBe("10.1016/j.electacta.2022.140700");
    expect(set.domain).toMatchObject({ temperatureMin: 25, temperatureMax: 27.5 });
    expect(set.domain.cRateByModel).toMatchObject({
      "DFN/lumped": 0.5,
      "SPMe/lumped": 0.5,
      "DFN/isothermal": 0.1,
    });
    const project = await write(reference());
    const first = sim(["inspect-model", "--project", project]);
    const second = sim(["inspect-model", "--project", project]);
    expect(first.code).toBe(0);
    for (const key of ["model", "parameters", "profile"]) {
      expect(first.json.hashes[key]).toMatch(/^[0-9a-f]{64}$/);
      expect(second.json.hashes[key]).toBe(first.json.hashes[key]);
    }
    expect(existsSync(join(root, RESULTS))).toBe(false);
  });

  it("validates parameters with their origins, the initial state and the domain (REQ-FUNC-be56a64e)", async () => {
    const checked = sim(["validate-parameters", "--project", await write(reference())]);
    expect(checked.code, checked.stdout).toBe(0);
    const override = checked.json.parameters.find(
      (entry: Json) => entry.name === "Total heat transfer coefficient [W.m-2.K-1]",
    );
    expect(override).toMatchObject({ value: 15, origin: "override", source: "src-test" });
    expect(checked.json.parameters.find((entry: Json) => entry.origin === "set").citation).toMatch(/10\./);
    expect(
      checked.json.parameters.find((entry: Json) => entry.name === "Open-circuit voltage at 100% SOC [V]"),
    ).toMatchObject({ value: 4.2, origin: "matrix" });
    const initial = checked.json.initial;
    expect(initial.voltage).toBeGreaterThan(initial.voltageMin);
    expect(initial.voltage).toBeLessThanOrEqual(initial.voltageMax + 1e-6);
    const hot = reference();
    hot.conditions.ambientTemperature = q(60, "°C");
    const failed = sim(["validate-parameters", "--project", await write(hot)]);
    expect(failed.code).toBe(1);
    expect(failed.json.checks.find((check: Json) => check.id === "parameter-domain").verdict).toBe("fail");
    expect(existsSync(join(root, RESULTS))).toBe(false);
  });

  it("refuses malformed projects, unknown parameters and combinations outside the matrix (REQ-FUNC-0adcf77d)", async () => {
    const cases: [string, (project: Json) => void][] = [
      ["$.foo", (p) => (p.foo = 1)],
      ["initialSoc.value", (p) => (p.initialSoc = q(120, "%"))],
      ["parameters.overrides[0].name", (p) => (p.parameters.overrides[0].name = "Electrode width [mm]")],
      ["parameters.overrides[0].value", (p) => (p.parameters.overrides[0].value = -15)],
      ["limits.voltageMin.value", (p) => (p.limits = { voltageMin: q(2.0, "V") })],
      [
        "limits.temperatureMax",
        (p) => {
          p.model.thermal = "isothermal";
          p.limits = { temperatureMax: q(60, "°C") };
        },
      ],
      ["model.type", (p) => (p.model.type = "P2D")],
      ["parameters.set", (p) => (p.parameters.set = "Marquis2019")],
      [
        "parameters.overrides[0].name",
        (p) => (p.parameters.overrides[0].name = "Nominal cell capacity [A.h]"),
      ],
      ["parameters.overrides[0].name", (p) => (p.parameters.overrides[0].name = "Ambient temperature [K]")],
      [
        "initialSoc",
        (p) => {
          p.initialSoc = q(10, "%");
          p.limits = { socMin: q(20, "%") };
        },
      ],
      [
        "profile.steps[0].value.unit",
        (p) => (p.profile.steps[0] = { mode: "power", value: q(5, "A"), duration: q(1, "min") }),
      ],
    ];
    for (const [path, change] of cases) {
      const project = reference();
      change(project);
      const refused = await simulate(project);
      expect(refused.code, path).toBe(2);
      expect(
        refused.json.problems.map((problem: Json) => problem.path),
        path,
      ).toContain(path);
    }
    expect(existsSync(join(root, RESULTS))).toBe(false);
  });

  it("refuses a run outside the declared domain unless extrapolation is asked for (REQ-FUNC-2c147c46)", async () => {
    const hot = reference();
    hot.conditions.ambientTemperature = q(60, "°C");
    const refused = await simulate(hot);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0].message).toMatch(/60 °C above the set's declared 27\.5 °C/);
    hot.extrapolate = true;
    const allowed = await simulate(hot);
    expect(allowed.code, allowed.stdout).toBe(0);
    valid(allowed.id);
    const doc = result(allowed.id);
    expect(doc.preliminary).toBe(true);
    expect(criterion(doc, "parameter-domain")).toMatchObject({
      verdict: "fail",
      measured: { value: 60, unit: "°C" },
      limit: { value: 27.5, unit: "°C" },
    });

    const fast = reference();
    fast.model = { type: "SPM", thermal: "lumped" };
    const rate = await simulate(fast);
    expect(rate.code).toBe(2);
    expect(rate.json.problems[0].message).toMatch(/0\.5C above the 0\.1C declared for SPM\/lumped/);

    const charge = reference();
    charge.initialSoc = q(80, "%");
    charge.profile.steps = [{ mode: "current", value: q(-2.5, "A"), duration: q(60, "min") }];
    expect((await simulate(charge)).code).toBe(2);
    charge.extrapolate = true;
    const charged = await simulate(charge);
    expect(charged.code, charged.stdout).toBe(0);
    const chargeDoc = result(charged.id);
    expect(chargeDoc.preliminary).toBe(true);
    expect(chargeDoc.messages.join("\n")).toMatch(/voltage-max/);
    expect(criterion(chargeDoc, "parameter-domain").note).toMatch(/charging/);
  });

  it("simulates a profile with voltage, current, SOC, temperature, events and diagnostics (REQ-FUNC-3ab3862f)", async () => {
    const full = reference();
    full.profile.steps = [{ mode: "current", value: q(2.5, "A"), duration: q(150, "min") }];
    const dfn = await simulate(full);
    expect(dfn.code, dfn.stdout).toBe(0);
    valid(dfn.id);
    const expected = await pybamm({
      model: "DFN",
      thermal: "lumped",
      set: "ORegan2022",
      ambientC: 25,
      soc: 1,
      steps: [["current", 2.5, 9000]],
      overrides: { ...WINDOW, "Total heat transfer coefficient [W.m-2.K-1]": 15 },
    });
    const doc = result(dfn.id);
    near(value(doc, "Discharged capacity"), expected.capacity);
    const rows = series(dfn.id);
    expect(Object.keys(rows[0] as Json)).toEqual([
      "time_s",
      "current_a",
      "voltage_v",
      "power_w",
      "soc_pct",
      "discharged_ah",
      "temperature_c",
    ]);
    near(value(doc, "End time"), expected.end_s / 60);
    expect(Math.abs(value(doc, "Minimum voltage") - expected.min_v)).toBeLessThan(0.01);
    const last = rows.at(-1) as Json;
    expect(last.soc_pct).toBeCloseTo(100 - (100 * last.discharged_ah) / 5, 3);
    expect(doc.conditions.parameterHash.text).toMatch(/^[0-9a-f]{64}$/);
    expect(doc.messages.join("\n")).toMatch(/solver/i);
    expect(doc.sources.join("\n")).toMatch(/10\.1016\/j\.electacta\.2022\.140700/);

    const spme = reference();
    spme.model = { type: "SPMe", thermal: "lumped" };
    spme.profile.steps = [{ mode: "current", value: q(2.5, "A"), duration: q(150, "min") }];
    const thermal = await simulate(spme);
    expect(thermal.code).toBe(0);
    const spmeReference = await pybamm({
      model: "SPMe",
      thermal: "lumped",
      set: "ORegan2022",
      ambientC: 25,
      soc: 1,
      steps: [["current", 2.5, 9000]],
      overrides: { ...WINDOW, "Total heat transfer coefficient [W.m-2.K-1]": 15 },
    });
    near(value(result(thermal.id), "Discharged capacity"), spmeReference.capacity);
    expect(value(result(thermal.id), "Maximum cell temperature")).toBeGreaterThan(25);

    const isothermal = reference();
    isothermal.model = { type: "DFN", thermal: "isothermal" };
    isothermal.profile.steps = [{ mode: "current", value: q(0.5, "A"), duration: q(60, "min") }];
    const cool = await simulate(isothermal);
    expect(cool.code, cool.stdout).toBe(0);
    expect(Object.keys(series(cool.id)[0] as Json)).not.toContain("temperature_c");
    expect(value(result(cool.id), "Maximum cell temperature")).toBeUndefined();

    const power = reference();
    power.profile.steps = [{ mode: "power", value: q(5, "W"), duration: q(20, "min") }];
    const powered = await simulate(power);
    expect(powered.code).toBe(0);
    for (const row of series(powered.id).slice(1)) expect(Math.abs(row.power_w - 5) / 5).toBeLessThan(0.01);
  });

  it("stops at voltage, SOC and temperature limits and reports the event (REQ-FUNC-14342ae0)", async () => {
    const soc = reference();
    soc.profile.steps = [{ mode: "current", value: q(2.5, "A"), duration: q(150, "min") }];
    soc.limits = { socMin: q(50, "%") };
    const socRun = await simulate(soc);
    const socDoc = result(socRun.id);
    expect(value(socDoc, "End SOC")).toBeCloseTo(50, 0);
    expect(socDoc.messages.join("\n")).toMatch(/soc-min/);
    expect(criterion(socDoc, "profile-completed").verdict).toBe("fail");

    const volt = reference();
    volt.profile.steps = [{ mode: "current", value: q(2.5, "A"), duration: q(150, "min") }];
    volt.limits = { voltageMin: q(3.4, "V") };
    const voltDoc = result((await simulate(volt)).id);
    expect(Math.abs(value(voltDoc, "Minimum voltage") - 3.4)).toBeLessThan(0.01);
    expect(voltDoc.messages.join("\n")).toMatch(/voltage-min/);

    const hot = reference();
    hot.model = { type: "SPM", thermal: "lumped" };
    hot.extrapolate = true;
    hot.profile.steps = [{ mode: "current", value: q(10, "A"), duration: q(25, "min") }];
    hot.limits = { temperatureMax: q(30, "°C") };
    const hotDoc = result((await simulate(hot)).id);
    expect(Math.abs(value(hotDoc, "Maximum cell temperature") - 30)).toBeLessThan(0.5);
    expect(hotDoc.messages.join("\n")).toMatch(/temperature-max/);

    const done = result((await simulate(reference())).id);
    expect(done.messages.join("\n")).toMatch(/profile-end/);
    expect(criterion(done, "profile-completed").verdict).toBe("pass");
  });

  it("repeats a duty cycle after a lead-in, ends at a burst that cannot start and reads a byte-order mark (REQ-FUNC-14342ae0)", async () => {
    const cycle = reference();
    cycle.profile = {
      steps: [
        { mode: "current", value: q(0.5, "A"), duration: q(20, "min") },
        {
          repeat: 3,
          steps: [
            { mode: "current", value: q(2, "A"), duration: q(60, "s") },
            { mode: "rest", duration: q(4, "min") },
          ],
        },
      ],
    };
    counter += 1;
    const name = `project-${counter}.json`;
    await writeFile(join(root, name), `\ufeff${JSON.stringify(cycle)}`);
    const id = runId();
    const done = sim(["simulate-profile", "--project", name, "--run-id", id]);
    expect(done.code, done.stdout).toBe(0);
    valid(id);
    const doc = result(id);
    expect(doc.messages.join("\n")).toMatch(/profile-end/);
    expect(doc.messages.join("\n")).toMatch(/7 of 7 steps/);
    expect(value(doc, "End time")).toBeCloseTo(35, 3);
    // Current steps: 0.5 A for 20 min and three 2 A minutes.
    expect(value(doc, "Discharged capacity")).toBeCloseTo((0.5 * 20) / 60 + (3 * 2) / 60, 3);

    // At 15 % SOC a 10 A burst drops below 3.3 V at once: PyBaMM skips it, the run ends there.
    const burst = reference();
    burst.initialSoc = q(15, "%");
    burst.extrapolate = true;
    burst.limits = { voltageMin: q(3.3, "V") };
    burst.profile.steps = [
      { mode: "rest", duration: q(1, "min") },
      { mode: "current", value: q(10, "A"), duration: q(30, "s") },
      { mode: "rest", duration: q(1, "min") },
    ];
    const stopped = result((await simulate(burst)).id);
    expect(stopped.messages.join("\n")).toMatch(/Event: voltage-min/);
    expect(stopped.messages.join("\n")).toMatch(/Step 2 of the profile could not start/);
    expect(value(stopped, "End time")).toBeCloseTo(1, 3);
    expect(criterion(stopped, "profile-completed").verdict).toBe("fail");

    const many = reference();
    many.profile.steps = [{ repeat: 1001, steps: many.profile.steps.concat(many.profile.steps) }];
    const refused = await simulate(many);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0].message).toMatch(/2002 steps/);
  });

  it("reports a solver failure with its diagnostic and no series (REQ-FUNC-c62c09af)", async () => {
    const broken = reference();
    // A 1 nm negative electrode: IDAS fails to converge at the first step.
    broken.parameters.overrides.push({
      name: "Negative electrode thickness [m]",
      value: 1e-9,
      source: { id: "src-test" },
    });
    const failed = await simulate(broken);
    expect(failed.code, failed.stdout).toBe(4);
    valid(failed.id);
    const doc = result(failed.id);
    expect(doc.status).toBe("error");
    expect(criterion(doc, "solver")).toMatchObject({ verdict: "fail" });
    expect(criterion(doc, "solver").note).toMatch(/SolverError.*IDA/);
    expect(existsSync(join(root, RESULTS, failed.id, "series.csv"))).toBe(false);
  });

  it("sweeps within its case and time budgets and keeps only executed cases (REQ-FUNC-00269751)", async () => {
    const sweep = reference();
    sweep.extrapolate = true;
    sweep.profile.steps = [{ mode: "current", value: q(2.5, "A"), duration: q(150, "min") }];
    sweep.sweep = { variable: "ambientTemperature", values: [5, 25, 40], maxCases: 10, maxSeconds: 600 };
    const swept = await simulate(sweep, "sweep-bounded");
    expect(swept.code, swept.stdout).toBe(0);
    valid(swept.id);
    const doc = result(swept.id);
    const capacities = ["case-1", "case-2", "case-3"].map((id) => value(doc, "Discharged capacity", id));
    expect(capacities[0]).toBeLessThan(capacities[1] as number);
    expect(capacities[1]).toBeLessThan(capacities[2] as number);
    for (const n of [1, 2, 3]) expect(existsSync(join(root, RESULTS, swept.id, `case-${n}.csv`))).toBe(true);

    sweep.sweep.maxCases = 2;
    const cut = await simulate(sweep, "sweep-bounded");
    expect(cut.code).toBe(3);
    valid(cut.id);
    expect(result(cut.id).status).toBe("incomplete");
    expect(existsSync(join(root, RESULTS, cut.id, "case-3.csv"))).toBe(false);
    expect(result(cut.id).messages.join("\n")).toMatch(/case-3.*not run/);

    const parameter = reference();
    parameter.sweep = {
      variable: "parameter:Total heat transfer coefficient [W.m-2.K-1]",
      values: [5, 50],
      maxCases: 5,
      maxSeconds: 600,
    };
    const byParameter = await simulate(parameter, "sweep-bounded");
    expect(byParameter.code).toBe(0);
    const pDoc = result(byParameter.id);
    expect(value(pDoc, "Maximum cell temperature", "case-1")).toBeGreaterThan(
      value(pDoc, "Maximum cell temperature", "case-2"),
    );

    const socs = reference();
    socs.profile.steps = [{ mode: "current", value: q(2.5, "A"), duration: q(150, "min") }];
    socs.limits = { socMin: q(40, "%") };
    socs.sweep = { variable: "initialSoc", values: [100, 60], maxCases: 5, maxSeconds: 600 };
    const bySoc = result((await simulate(socs, "sweep-bounded")).id);
    expect(value(bySoc, "End SOC", "case-1")).toBeCloseTo(40, 0);
    expect(value(bySoc, "End SOC", "case-2")).toBeCloseTo(40, 0);

    const failing = reference();
    failing.sweep = {
      variable: "parameter:Negative electrode thickness [m]",
      values: [8.52e-5, 1e-9],
      maxCases: 5,
      maxSeconds: 600,
    };
    const partial = await simulate(failing, "sweep-bounded");
    expect(partial.code).toBe(3);
    valid(partial.id);
    expect(result(partial.id).status).toBe("incomplete");
    expect(criterion(result(partial.id), "solver", "case-2").verdict).toBe("fail");

    const slow = reference();
    slow.sweep = { variable: "ambientTemperature", values: [25, 26, 27], maxCases: 5, maxSeconds: 1 };
    const timed = await simulate(slow, "sweep-bounded");
    expect(timed.code).toBe(3);
    valid(timed.id);
    expect(result(timed.id).messages.join("\n")).toMatch(/maxSeconds/);

    const outside = reference();
    outside.sweep = { variable: "ambientTemperature", values: [25, 60], maxCases: 5, maxSeconds: 600 };
    const refused = await simulate(outside, "sweep-bounded");
    expect(refused.code).toBe(2);
    expect(existsSync(join(root, RESULTS, refused.id))).toBe(false);
  });

  it("compares a measured discharge against declared tolerances (REQ-FUNC-a6c9e193)", async () => {
    const measured = await pybamm({
      model: "SPMe",
      thermal: "lumped",
      set: "ORegan2022",
      ambientC: 25,
      soc: 1,
      steps: [["current", 2.5, 9000]],
      series: true,
      overrides: WINDOW,
      period: 30,
    });
    const rows = (offset: number) =>
      [
        "time,current,voltage",
        ...measured.t.map(
          (t: number, at: number) => `${t},${measured.current[at]},${measured.voltage[at] + offset}`,
        ),
      ].join("\n");
    await writeFile(join(root, "data", "spme.csv"), `${rows(0)}\n`);
    await writeFile(join(root, "data", "offset.csv"), `${rows(0.2)}\n`);
    const project = reference();
    project.sources.push({ id: "src-data", kind: "measurement", title: "SPMe generated data" });
    project.measured = {
      path: "data/spme.csv",
      timeUnit: "s",
      source: { id: "src-data" },
      conditions: "25 °C, C/2 from full",
      tolerance: { voltageRmse: q(30, "mV"), capacity: q(3, "%") },
    };
    const compared = await simulate(project, "compare-measured");
    expect(compared.code, compared.stdout).toBe(0);
    valid(compared.id);
    expect(criterion(result(compared.id), "voltage-rmse").verdict).toBe("pass");
    expect(criterion(result(compared.id), "capacity-difference").verdict).toBe("pass");
    expect(Object.keys(series(compared.id)[0] as Json)).toContain("measured_voltage_v");
    project.measured.path = "data/offset.csv";
    const off = await simulate(project, "compare-measured");
    expect(criterion(result(off.id), "voltage-rmse")).toMatchObject({ verdict: "fail" });
    expect(criterion(result(off.id), "voltage-rmse").measured.value).toBeGreaterThan(150);
    await writeFile(join(root, "data", "sparse.csv"), "time,current,voltage\n0,2.5,4.1\n7000,2.5,2.5\n");
    project.measured.path = "data/sparse.csv";
    const sparse = await simulate(project, "compare-measured");
    expect(sparse.code, sparse.stdout).toBe(0);
    valid(sparse.id);
    expect(criterion(result(sparse.id), "capacity-difference").verdict).not.toBe("not-evaluated");
    expect(criterion(result(sparse.id), "profile-completed").verdict).toBe("not-evaluated");
  });

  it("simulates a battery-ups-sizing export and refuses a lead-acid one (REQ-FUNC-ced5bdef)", async () => {
    const src = { id: "src-ds" };
    const sized = (chemistry: string): Json => ({
      kind: "vera-ups-project",
      format: 1,
      id: "ups-li",
      sources: [{ id: "src-ds", kind: "datasheet", title: "Test module" }],
      profile: {
        steps: [
          { label: '"Servers, core', duration: q(5, "min"), power: q(2000, "W") },
          { label: "Rest of the outage", duration: q(10, "min"), power: q(2000, "W") },
        ],
      },
      requiredAutonomy: q(15, "min"),
      conditions: { ambientTemperature: q(25, "°C"), stateOfHealth: q(100, "%"), designMargin: q(1, "1") },
      batteries: [
        {
          id: "bat-li",
          chemistry,
          cellsPerBlock: 14,
          nominalVoltage: { value: 51.8, unit: "V", source: src },
          ratedEnergy: { value: 2600, unit: "Wh", source: src },
        },
      ],
      ups: [
        {
          id: "ups-li",
          ratedPower: { value: 10000, unit: "W", source: src },
          dcNominalVoltage: { value: 414.4, unit: "V", source: src },
          efficiency: {
            source: src,
            points: [
              [0, 95],
              [120, 95],
            ],
          },
        },
      ],
      systems: [{ id: "sys-li", ups: "ups-li", battery: "bat-li", blocksPerString: 8, strings: 4 }],
    });
    const exportRun = async (chemistry: string) => {
      counter += 1;
      const file = `sizing-${counter}.json`;
      await writeFile(join(root, file), JSON.stringify(sized(chemistry)));
      const id = runId();
      const done = run(upsScript, [
        "export-cell-profile",
        "--project",
        file,
        "--system",
        "sys-li",
        "--run-id",
        id,
      ]);
      expect(done.code, done.stdout).toBe(0);
      return id;
    };
    const lithium = await exportRun("lithium-ion");
    const project = reference();
    delete project.conditions;
    project.profile = { sizingExport: { run: `${RESULTS}/${lithium}` } };
    const simulated = await simulate(project);
    expect(simulated.code, simulated.stdout).toBe(0);
    valid(simulated.id);
    const doc = result(simulated.id);
    expect(doc.conditions.ambientTemperature).toEqual({ value: 25, unit: "°C" });
    expect(doc.files.map((file: Json) => file.path)).toContain(`${RESULTS}/${lithium}/profile.csv`);
    expect(doc.messages.join("\n")).toMatch(/2 of 2 steps/);
    expect(doc.assumptions.join("\n")).toMatch(/Each cell of the sized battery bat-li/);
    // 2000 W / 0.95 over 8 blocks x 14 cells x 4 strings = 4.70 W per cell for 15 min.
    for (const row of series(simulated.id).slice(1))
      expect(Math.abs(row.power_w - 2000 / 0.95 / 448)).toBeLessThan(0.05);
    // Modules with 2 cells in parallel at each series position: half the power per simulated cell.
    project.profile = { sizingExport: { run: `${RESULTS}/${lithium}`, parallelCells: 2 } };
    const halved = await simulate(project);
    expect(halved.code, halved.stdout).toBe(0);
    for (const row of series(halved.id).slice(1))
      expect(Math.abs(row.power_w - 2000 / 0.95 / 448 / 2)).toBeLessThan(0.03);
    expect(result(halved.id).conditions.sizingParallelCells).toEqual({ value: 2, unit: "1" });
    const lead = await exportRun("lead-acid");
    project.profile = { sizingExport: { run: `${RESULTS}/${lead}` } };
    const refused = await simulate(project);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0].message).toMatch(/lithium-ion/);
  });

  it("records hashes so that VERA lists the run stale after its inputs change (REQ-FUNC-4bf2fe6b)", async () => {
    const csv = ["time,value", "0,2.5", "600,2.5", "1200,1.25"].join("\n");
    await writeFile(join(root, "data", "drive.csv"), `${csv}\n`);
    const project = reference();
    project.profile = { csv: { path: "data/drive.csv", quantity: "current", timeUnit: "s" } };
    const file = await write(project);
    const before = readFileSync(join(root, file));
    const id = runId();
    expect(sim(["simulate-profile", "--project", file, "--run-id", id]).code).toBe(0);
    const listed = async () => (await listResults(root, null)).find((entry) => entry.runId === id);
    expect(await listed()).toMatchObject({ freshness: "current" });
    await writeFile(join(root, "data", "drive.csv"), `${csv}\n1800,1\n`);
    expect(await listed()).toMatchObject({ freshness: "stale", changed: ["data/drive.csv"] });
    const changed = reference();
    changed.parameters.overrides[0].value = 20;
    const first = sim(["inspect-model", "--project", await write(reference())]).json.hashes.parameters;
    expect(sim(["inspect-model", "--project", await write(changed)]).json.hashes.parameters).not.toBe(first);
    expect(readFileSync(join(root, file)).equals(before)).toBe(true);
  });

  it("renders a stored run and refuses a folder without a simulation result (REQ-FUNC-cc6fc83b)", async () => {
    const stored = await simulate(reference());
    const shown = sim(["report", "--run", `${RESULTS}/${stored.id}`]);
    expect(shown.code).toBe(0);
    expect(shown.stdout).toMatch(/^# Battery cell simulation/);
    expect(shown.stdout).toMatch(/O'Regan/);
    expect(shown.stdout).toMatch(/not a model of any other cell/);
    await mkdir(join(root, "empty-run"));
    expect(sim(["report", "--run", "empty-run"]).code).toBe(2);
    await mkdir(join(root, "other-run"));
    await writeFile(
      join(root, "other-run", "result.json"),
      JSON.stringify({ ...result(stored.id), producer: { plugin: "photovoltaic-design" } }),
    );
    expect(sim(["report", "--run", "other-run"]).code).toBe(2);
  });

  it("stays inside the working directory and never touches an existing run (REQ-SEC-f0375ffe)", async () => {
    const outside = reference();
    outside.profile = { csv: { path: "../drive.csv", quantity: "current", timeUnit: "s" } };
    expect((await simulate(outside)).code).toBe(2);
    const project = await write(reference());
    expect(sim(["simulate-profile", "--project", project, "--results-dir", "../elsewhere"]).code).toBe(2);
    const id = runId();
    await mkdir(join(root, RESULTS, id), { recursive: true });
    await writeFile(join(root, RESULTS, id, "marker.txt"), "keep");
    expect(sim(["simulate-profile", "--project", project, "--run-id", id]).code).toBe(2);
    expect(await readdir(join(root, RESULTS, id))).toEqual(["marker.txt"]);
  });
});
