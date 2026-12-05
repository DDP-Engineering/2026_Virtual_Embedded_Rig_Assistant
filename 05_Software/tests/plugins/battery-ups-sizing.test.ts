// battery-ups-sizing (REN-02, spec REQ-DATA-1f9962ef): the helper runs as a real process on VERA_UPS_PYTHON (any
// Python >= 3.12: the script needs only the standard library). The expected autonomies are computed here with an
// independent log-log reading of the tables and an independent sectional sum. Without VERA_UPS_PYTHON the helper
// tests report a skip.
// REQ-DATA-1f9962ef REQ-FUNC-d533a114 REQ-FUNC-983c5eaf REQ-FUNC-6ced7b63 REQ-FUNC-5aa9e798 REQ-FUNC-4c52cde5
// REQ-FUNC-b7779ab7 REQ-FUNC-506bad75 REQ-FUNC-6cca84d2 REQ-FUNC-62dc72b0 REQ-FUNC-e2469d08 REQ-FUNC-bf8cf7d4
// REQ-FUNC-97d3c0b2 REQ-SEC-22327136 REQ-REL-6d7fb78a REQ-PLAT-1b06cea4
import { spawn, spawnSync } from "node:child_process";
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
import { parseModel } from "../../plugins/electrical-model/src/model.js";
import { checkResult } from "../../plugins/electrical-model/src/results.js";
import { listResults } from "../../plugins/electrical-model/src/tools.js";
import { checkCatalog } from "../../plugins/industrial-catalog/src/catalog.js";
import { reportSkip } from "../support/skip-marker.js";

const software = fileURLToPath(new URL("../../", import.meta.url));
const plugins = join(software, "plugins");
const pluginFolder = join(plugins, "battery-ups-sizing");
const support = join(pluginFolder, "scripts", "ups_sizing_support");
const script = join(pluginFolder, "scripts", "ups_sizing.py");
const python = process.env.VERA_UPS_PYTHON;
const fuzz = fileURLToPath(new URL("../support/fuzz-ups.py", import.meta.url));
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));
const RESULTS = "electrical-automation-results";

// biome-ignore lint/suspicious/noExplicitAny: result documents are checked field by field.
type Json = Record<string, any>;
type Points = [number, number][];

describe("battery-ups-sizing package", () => {
  it("validates the manifest, joins the electrical pack and lists its skill and help (REQ-PLAT-1b06cea4)", async () => {
    const checked = validatePluginManifest(manifest());
    expect(checked.issues).toEqual([]);
    expect(checked.manifest?.platforms).toEqual(["windows-x64", "linux-x64"]);
    expect(checked.manifest?.ecosystem).toBe("electrical");
    expect(Object.keys(checked.manifest?.programs ?? {})).toEqual(["ups-sizing"]);
    expect(parse(readFileSync(join(plugins, "catalog.yaml"), "utf8")).official).toContain(
      "battery-ups-sizing",
    );
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    expect(packs.find((pack: { id: string }) => pack.id === "electrical").groups).toContainEqual({
      name: "UPS and battery sizing",
      plugins: ["battery-ups-sizing"],
      default: false,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    for (const language of ["en", "ro", "de", "fr"])
      expect(readFileSync(join(pluginFolder, "help", `${language}.md`), "utf8")).toContain(`${RESULTS}/`);
    expect(readFileSync(join(pluginFolder, "skills", "ups-sizing", "SKILL.md"), "utf8")).toContain(
      "name: ups-sizing",
    );
    expect(readFileSync(script, "utf8")).toMatch(/^# dependencies = \[\]$/m);
    expect(checked.manifest?.programs["ups-sizing"]?.install).toEqual({ script: "scripts/ups_sizing.py" });
  });

  it("rates every operation safe and imports no network or process API (REQ-SEC-22327136)", async () => {
    const rules = manifest().rules;
    for (const args of [
      ["--version"],
      ["validate-profile", "--project", "p.json"],
      ["estimate-autonomy", "--project", "p.json", "--system", "sys-a"],
      ["check-constraints", "--project", "p.json"],
      ["size-candidates", "--project", "p.json", "--catalog", "cat-batteries"],
      ["compare", "--project", "p.json", "--system", "sys-a", "--system", "sys-b"],
      ["report", "--run", "electrical-automation-results/x"],
    ])
      expect(classifyCommand(rules, "ups-sizing", args).risk, args.join(" ")).toBe("safe");
    for (const name of await readdir(support)) {
      if (!name.endsWith(".py")) continue;
      const text = await readFile(join(support, name), "utf8");
      expect(text, name).not.toMatch(
        /^\s*(?:import|from)\s+(?:socket|urllib|http|requests|ssl|subprocess|serial|ctypes)\b/m,
      );
    }
  });

  it("keeps workspace.py byte-identical with the shared path rules (REQ-SEC-22327136)", async () => {
    expect(sha256(await readFile(join(support, "workspace.py")))).toBe(
      sha256(await readFile(join(plugins, "edge-inference", "scripts", "edge_inference", "workspace.py"))),
    );
  });
});

reportSkip(!python, "battery-ups-sizing helper", "set VERA_UPS_PYTHON to a Python 3.12 or later");

// ---- Independent references -------------------------------------------------------------------------------------

const at = (points: Points, index: number): [number, number] => points[index] as [number, number];
/** What a table delivers per block for `minutes`, log-log between points (the first point below the table). */
const capability = (points: Points, minutes: number): number => {
  if (minutes <= at(points, 0)[0]) return at(points, 0)[1];
  for (let index = 1; index < points.length; index += 1) {
    const [t1, v1] = at(points, index);
    const [t0, v0] = at(points, index - 1);
    if (minutes <= t1) {
      const share = (Math.log(minutes) - Math.log(t0)) / (Math.log(t1) - Math.log(t0));
      return Math.exp(Math.log(v0) + share * (Math.log(v1) - Math.log(v0)));
    }
  }
  return Number.NaN;
};
/** The duration a constant load per block lasts, log-log between points. */
const runtimeAt = (points: Points, load: number): number => {
  for (let index = 1; index < points.length; index += 1) {
    const [t1, v1] = at(points, index);
    const [t0, v0] = at(points, index - 1);
    if (load <= v0 && load >= v1) {
      const share = (Math.log(load) - Math.log(v0)) / (Math.log(v1) - Math.log(v0));
      return Math.exp(Math.log(t0) + share * (Math.log(t1) - Math.log(t0)));
    }
  }
  return Number.NaN;
};
/** Largest section sum of steps [(minutes, load per block)] cut at tau, the last step extended. */
const sectional = (steps: Points, tau: number, points: Points, k: number): number => {
  const cut: Points = [];
  const starts: number[] = [];
  let start = 0;
  steps.forEach(([duration, load], index) => {
    if (start >= tau) return;
    const end = index === steps.length - 1 ? tau : Math.min(start + duration, tau);
    cut.push([end - start, load]);
    starts.push(start);
    start += duration;
  });
  let best = 0;
  for (let s = 0; s < cut.length; s += 1) {
    const end = (starts[s] ?? 0) + at(cut, s)[0];
    let total = 0;
    for (let j = 0; j <= s; j += 1) {
      const delta = at(cut, j)[1] - (j ? at(cut, j - 1)[1] : 0);
      if (delta) total += delta / (k * capability(points, end - (starts[j] ?? 0)));
    }
    best = Math.max(best, total);
  }
  return best;
};
const sectionalAutonomy = (steps: Points, points: Points, k = 1): number => {
  let low = 0;
  let high = 0.05;
  while (sectional(steps, high, points, k) <= 1) {
    low = high;
    high += 0.05;
  }
  while (high - low > 1e-4) {
    const middle = (low + high) / 2;
    if (sectional(steps, middle, points, k) > 1) high = middle;
    else low = middle;
  }
  return (low + high) / 2;
};

// ---- Fixtures ----------------------------------------------------------------------------------------------------

const SRC = { id: "src-ds" };
const q = (value: number, unit: string, sourced = false): Json => ({
  value,
  unit,
  ...(sourced ? { source: SRC } : {}),
});
const T175: Points = [
  [5, 1000],
  [10, 700],
  [15, 520],
  [30, 300],
  [60, 170],
  [120, 95],
  [240, 52],
  [480, 28],
];
const T160: Points = [
  [5, 1150],
  [10, 780],
  [15, 570],
  [30, 320],
  [60, 178],
  [120, 98],
  [240, 53],
  [480, 29],
];
const table = (end: number, points: Points, temperature = 25): Json => ({
  basis: "power",
  per: "block",
  endVoltagePerCell: q(end, "V"),
  temperature: q(temperature, "°C"),
  durationUnit: "min",
  valueUnit: "W",
  source: SRC,
  points,
});
const BAT_A: Json = {
  id: "bat-a",
  name: "Test 12 V 100 Ah",
  chemistry: "lead-acid",
  cellsPerBlock: 6,
  nominalVoltage: q(12, "V", true),
  ratedCapacity: q(100, "Ah", true),
  ratedHours: q(10, "h", true),
  discharge: [table(1.75, T175), table(1.6, T160)],
  temperatureFactors: {
    source: SRC,
    referenceTemperature: q(25, "°C"),
    points: [
      [-10, 0.7],
      [0, 0.8],
      [10, 0.9],
      [25, 1],
      [40, 1.05],
    ],
  },
  endVoltagePerCellMin: q(1.6, "V", true),
  floatVoltagePerCell: q(2.27, "V", true),
  maxDischargeCurrent: q(300, "A", true),
  maxChargeCurrent: q(25, "A", true),
  dischargeTemperatureMin: q(-15, "°C", true),
  dischargeTemperatureMax: q(50, "°C", true),
};
const UPS: Json = {
  id: "ups-main",
  name: "UPS 10 kVA",
  ratedPower: q(10000, "W", true),
  ratedApparentPower: q(10000, "VA", true),
  dcNominalVoltage: q(384, "V", true),
  dcVoltageMin: q(336, "V", true),
  dcVoltageMax: q(450, "V", true),
  efficiency: {
    source: SRC,
    points: [
      [0, 90],
      [120, 90],
    ],
  },
  chargerCurrentMax: q(20, "A", true),
  maxStrings: 4,
  operatingTemperatureMin: q(0, "°C", true),
  operatingTemperatureMax: q(40, "°C", true),
};
const reference = (): Json =>
  structuredClone({
    kind: "vera-ups-project",
    format: 1,
    id: "ups-server-room",
    title: "Server room UPS",
    sources: [{ id: "src-ds", kind: "datasheet", title: "Test datasheet", revision: "1" }],
    profile: { steps: [{ duration: q(10, "min"), power: q(5000, "W"), apparentPower: q(5500, "VA") }] },
    requiredAutonomy: q(30, "min"),
    conditions: { ambientTemperature: q(25, "°C"), stateOfHealth: q(100, "%"), designMargin: q(1, "1") },
    batteries: [BAT_A],
    ups: [UPS],
    systems: [
      { id: "sys-a", ups: "ups-main", battery: "bat-a", blocksPerString: 32, strings: 1 },
      { id: "sys-b", ups: "ups-main", battery: "bat-a", blocksPerString: 32, strings: 2 },
    ],
    candidates: { ups: "ups-main", maxStrings: 4 },
  });
const quantity = (value: number, unit: string, basis = "input"): Json => ({ value, unit, basis });
const MODEL: Json = {
  kind: "vera-electrical-model",
  format: 1,
  project: {
    id: "prj-ups-demo",
    name: "UPS demo",
    profile: { jurisdiction: null, domain: null, standards: [], limits: [] },
  },
  sources: [],
  objects: [
    { id: "sup-ups", type: "source", name: "UPS output" },
    { id: "brd-ups", type: "board", name: "UPS board" },
    {
      id: "lod-srv1",
      type: "load",
      name: "Server rack 1",
      properties: { activePower: quantity(2, "kW"), apparentPower: quantity(2.2, "kVA") },
    },
    {
      id: "lod-srv2",
      type: "load",
      name: "Server rack 2",
      properties: { activePower: quantity(1.5, "kW"), powerFactor: quantity(0.9, "1") },
    },
    {
      id: "mot-fan",
      type: "motor",
      name: "Cooling fan",
      properties: {
        ratedPower: quantity(0.5, "kW"),
        efficiency: quantity(80, "%"),
        powerFactor: quantity(0.8, "1"),
      },
    },
    { id: "sup-grid", type: "source", name: "Grid" },
    { id: "lod-other", type: "load", name: "Office", properties: { activePower: quantity(1, "kW") } },
  ],
  relations: [
    { id: "rel-ups-board", type: "feeds", from: "sup-ups", to: "brd-ups" },
    { id: "rel-board-srv1", type: "feeds", from: "brd-ups", to: "lod-srv1" },
    { id: "rel-board-srv2", type: "feeds", from: "brd-ups", to: "lod-srv2" },
    { id: "rel-board-fan", type: "feeds", from: "brd-ups", to: "mot-fan" },
    { id: "rel-grid-other", type: "feeds", from: "sup-grid", to: "lod-other" },
  ],
};
const modelled = (): Json => {
  const project = reference();
  project.profile = {
    supply: "sup-ups",
    steps: [
      {
        label: "Start",
        duration: q(2, "min"),
        loads: ["lod-srv1", "lod-srv2", "mot-fan"],
        power: q(500, "W"),
        apparentPower: q(600, "VA"),
      },
      { label: "Servers", duration: q(28, "min"), loads: ["lod-srv1", "lod-srv2"] },
    ],
  };
  return project;
};
const catalogParameter = (
  name: string,
  value: number,
  unit: string,
  conditions: Json = {},
  status = "confirmed",
) => ({
  name,
  value,
  unit,
  basis: "input",
  conditions,
  source: { id: "src-cat" },
  status,
});
const catalogTable = (points: Points, scale: number, status = "confirmed") =>
  points.map(([duration, watts]) =>
    catalogParameter(
      "dischargePower",
      Math.round(watts * scale * 100) / 100,
      "W",
      {
        duration: { value: duration, unit: "min" },
        endVoltagePerCell: { value: 1.75, unit: "V" },
        temperature: { value: 25, unit: "°C" },
      },
      status,
    ),
  );
const catalogBattery = (id: string, orderCode: string, scale: number, status = "confirmed"): Json => ({
  id,
  family: "fam-np",
  orderCode,
  attributes: { chemistry: "lead-acid" },
  parameters: [
    catalogParameter("nominalVoltage", 12, "V"),
    catalogParameter("cellsPerBlock", 6, "1"),
    catalogParameter("ratedCapacity", 100 * scale, "Ah", { duration: { value: 10, unit: "h" } }),
    ...catalogTable(T175, scale, status),
  ],
});
const CATALOG: Json = {
  kind: "vera-industrial-catalog",
  format: 1,
  id: "cat-batteries",
  version: "1",
  title: "Test batteries",
  sources: [{ id: "src-cat", kind: "datasheet", title: "Test battery catalog", license: "test data" }],
  families: [
    { id: "fam-np", manufacturer: "Test", name: "NP", category: "battery" },
    { id: "fam-pfc", manufacturer: "Test", name: "PFC bank", category: "capacitor" },
  ],
  items: [
    catalogBattery("itm-np-strong", "NP120-12", 1.2),
    catalogBattery("itm-np-ext", "NP100-12X", 1, "extracted"),
    {
      id: "itm-cap",
      family: "fam-pfc",
      orderCode: "CAP-25",
      attributes: {},
      parameters: [catalogParameter("reactivePower", 25, "kvar"), catalogParameter("ratedVoltage", 400, "V")],
    },
  ],
  coordination: [],
};

describe.skipIf(!python)("battery-ups-sizing helper", () => {
  let root = "";
  let counter = 0;
  const modelPath = () => join(root, "electrical-automation-model.json");

  beforeAll(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "vera-ups-")));
    await writeFile(modelPath(), `${JSON.stringify(MODEL, null, 2)}\n`);
    await mkdir(join(root, "electrical-automation-catalogs"));
    await writeFile(
      join(root, "electrical-automation-catalogs", "cat-batteries.json"),
      `${JSON.stringify(CATALOG, null, 2)}\n`,
    );
  });
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" };
  const ups = (args: string[]): { code: number | null; json: Json; stdout: string } => {
    const done = spawnSync(python as string, [script, ...args], {
      cwd: root,
      encoding: "utf8",
      env,
      timeout: 300_000,
    });
    let json: Json = {};
    try {
      json = JSON.parse(done.stdout.trim().split("\n").at(-1) || "{}");
    } catch {
      json = {};
    }
    return { code: done.status, json, stdout: done.stdout + done.stderr };
  };
  const write = async (project: Json): Promise<string> => {
    counter += 1;
    const name = `project-${counter}.json`;
    await writeFile(join(root, name), JSON.stringify(project, null, 1));
    return name;
  };
  const runId = () => `run-${++counter}`;
  const result = (id: string): Json =>
    JSON.parse(readFileSync(join(root, RESULTS, id, "result.json"), "utf8"));
  const valid = (id: string) => {
    const checked = checkResult(result(id), id);
    expect("result" in checked ? null : checked.problem).toBeNull();
    expect(existsSync(join(root, RESULTS, id, "report.md"))).toBe(true);
  };
  const run = async (operation: string, project: Json, extra: string[] = []) => {
    const id = runId();
    const done = ups([operation, "--project", await write(project), "--run-id", id, ...extra]);
    return { ...done, id };
  };
  const value = (doc: Json, name: string, subject: string): number =>
    doc.intermediate.find((entry: Json) => entry.name === name && entry.subject === subject)?.value;
  const criterion = (doc: Json, id: string, subject: string): Json =>
    doc.criteria.find((entry: Json) => entry.id === id && entry.subject === subject);
  const near = (actual: number, expected: number, relative = 0.005) =>
    expect(Math.abs(actual - expected) / Math.abs(expected), `${actual} vs ${expected}`).toBeLessThan(
      relative,
    );

  it("resolves the load profile from model loads and writes nothing (REQ-FUNC-d533a114)", async () => {
    const checked = ups(["validate-profile", "--project", await write(modelled())]);
    expect(checked.code, checked.stdout).toBe(0);
    const [start, servers] = checked.json.steps;
    // 2 kW + 1.5 kW + 0.5 kW / 0.8 + 500 W; apparent 2.2 kVA + 1.5/0.9 kVA + 625/0.8 VA + 600 VA.
    expect(start.power).toBeCloseTo(4625, 6);
    expect(start.apparentPower).toBeCloseTo(2200 + 1500 / 0.9 + 625 / 0.8 + 600, 2);
    expect(servers.power).toBeCloseTo(3500, 6);
    expect(checked.json.peakPower).toBeCloseTo(4625, 6);
    expect(checked.json.loadEnergy).toBeCloseTo((4625 * 2 + 3500 * 28) / 60, 2);
    expect(checked.json.averagePower).toBeCloseTo((4625 * 2 + 3500 * 28) / 30, 2);
    expect(existsSync(join(root, RESULTS))).toBe(false);

    const unknown = structuredClone(MODEL);
    unknown.objects[3].properties = { powerFactor: quantity(0.9, "1") };
    await writeFile(join(root, "model-unknown.json"), JSON.stringify(unknown));
    const project = modelled();
    project.electricalModel = "model-unknown.json";
    const partial = ups(["validate-profile", "--project", await write(project)]);
    expect(partial.code).toBe(3);
    expect(partial.json.unknownLoads.join("\n")).toMatch(/lod-srv2/);
    expect(partial.json.steps[0].power).toBeNull();

    const long = reference();
    long.profile.steps = Array.from({ length: 100 }, (_, index) => ({
      label: `${"L".repeat(190)} ${index}`,
      duration: q(1, "min"),
      power: q(1000 + index, "W"),
    }));
    const listed = ups(["validate-profile", "--project", await write(long)]);
    expect(listed.code).toBe(0);
    expect(listed.json).toMatchObject({ stepCount: 100, peakPower: 1099 });
    expect(listed.json.loadEnergy).toBeCloseTo((1000 * 30 + (29 * 30) / 2) / 60, 3);
  });

  it("refuses a malformed project or a quantity in a wrong unit (REQ-FUNC-983c5eaf)", async () => {
    const cases: [string, (project: Json) => void][] = [
      ["profile.steps[0].power.unit", (p) => (p.profile.steps[0].power = q(5000, "VA"))],
      ["batteries[0].ratedCapacity.unit", (p) => (p.batteries[0].ratedCapacity = q(1200, "Wh", true))],
      ["batteries[0].ratedCapacity.unit", (p) => (p.batteries[0].ratedCapacity = q(100, "amp-hours", true))],
      ["systems[0].battery", (p) => (p.systems[0].battery = "bat-x")],
      ["batteries[1].id", (p) => p.batteries.push(structuredClone(BAT_A))],
      ["conditions.stateOfHealth.value", (p) => (p.conditions.stateOfHealth = q(120, "%"))],
      [
        "batteries[0].discharge[0].points[1]",
        (p) =>
          (p.batteries[0].discharge[0].points = [
            [5, 100],
            [10, 200],
          ]),
      ],
      ["$.foo", (p) => (p.foo = 1)],
    ];
    for (const [path, change] of cases) {
      const project = reference();
      change(project);
      const refused = ups(["estimate-autonomy", "--project", await write(project), "--run-id", runId()]);
      expect(refused.code, path).toBe(2);
      expect(
        refused.json.problems.map((problem: Json) => problem.path),
        path,
      ).toContain(path);
    }
    expect(existsSync(join(root, RESULTS))).toBe(false);
  });

  it("refuses a Peukert exponent the chemistry or data do not support (REQ-FUNC-4c52cde5)", async () => {
    const lithium = reference();
    Object.assign(lithium.batteries[0], { chemistry: "lithium-ion", peukertExponent: q(1.05, "1", true) });
    const refused = ups(["validate-profile", "--project", await write(lithium)]);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0].path).toBe("batteries[0].peukertExponent");
    const missing = reference();
    missing.batteries[0].peukertExponent = q(1.25, "1", true);
    delete missing.batteries[0].ratedHours;
    const noHours = ups(["validate-profile", "--project", await write(missing)]);
    expect(noHours.code).toBe(2);
    expect(noHours.json.problems.map((problem: Json) => problem.path)).toContain(
      "batteries[0].peukertExponent",
    );
    const lead = reference();
    lead.batteries[0].peukertExponent = q(1.25, "1", true);
    expect(ups(["validate-profile", "--project", await write(lead)]).code).toBe(0);
  });

  it("estimates autonomy and the energy balance from the discharge table (REQ-FUNC-6ced7b63)", async () => {
    const constant = await run("estimate-autonomy", reference());
    expect(constant.code, constant.stdout).toBe(0);
    valid(constant.id);
    const doc = result(constant.id);
    expect(doc.preliminary).toBe(false);
    const single = runtimeAt(T175, 5000 / 0.9 / 32);
    const double = runtimeAt(T175, 5000 / 0.9 / 64);
    near(value(doc, "Autonomy", "sys-a"), single);
    near(value(doc, "Autonomy", "sys-b"), double);
    expect(double).toBeGreaterThan(single);
    near(value(doc, "Load energy", "sys-a"), 2500);
    near(value(doc, "Battery energy", "sys-a"), 2500 / 0.9);
    near(value(doc, "Conversion losses", "sys-a"), 2500 / 0.9 - 2500);
    near(value(doc, "Peak battery power", "sys-a"), 5000 / 0.9);
    near(value(doc, "Peak battery capability", "sys-a"), 1000 * 32);
    near(value(doc, "Installed nominal energy", "sys-b"), 64 * 1200);
    expect(criterion(doc, "autonomy", "sys-a")).toMatchObject({ verdict: "pass", limit: { value: 30 } });

    const longer = reference();
    longer.requiredAutonomy = q(90, "min");
    const strict = await run("estimate-autonomy", longer);
    expect(criterion(result(strict.id), "autonomy", "sys-a").verdict).toBe("fail");
    expect(criterion(result(strict.id), "autonomy", "sys-b").verdict).toBe("pass");

    // A 1 min peak, then a lower load: the sectional sum, computed here independently.
    const stepped = reference();
    stepped.profile.steps = [
      { duration: q(1, "min"), power: q(9000, "W") },
      { duration: q(29, "min"), power: q(3000, "W") },
    ];
    const twoSteps = await run("estimate-autonomy", stepped, ["--system", "sys-a"]);
    expect(twoSteps.code).toBe(0);
    const expected = sectionalAutonomy(
      [
        [1, 9000 / 0.9 / 32],
        [29, 3000 / 0.9 / 32],
      ],
      T175,
    );
    near(value(result(twoSteps.id), "Autonomy", "sys-a"), expected);

    // Temperature factor 0.9 at 10 °C, state of health 80 % and margin 1.25: k = 0.576.
    const derated = reference();
    derated.conditions = {
      ambientTemperature: q(10, "°C"),
      stateOfHealth: q(80, "%"),
      designMargin: q(1.25, "1"),
    };
    const factors = await run("estimate-autonomy", derated, ["--system", "sys-a"]);
    near(value(result(factors.id), "Autonomy", "sys-a"), runtimeAt(T175, 5000 / 0.9 / 32 / 0.576));
    expect(result(factors.id).preliminary).toBe(false);

    // The spec example: 15 min 300 W and 30 min 180 W per block, 1 kW at 90 % on 4 blocks: 16.6 min.
    const small = reference();
    small.batteries = [
      {
        ...structuredClone(BAT_A),
        id: "bat-s",
        discharge: [
          table(1.75, [
            [15, 300],
            [30, 180],
          ]),
        ],
      },
    ];
    small.ups = [
      {
        ...structuredClone(UPS),
        id: "ups-s",
        dcNominalVoltage: q(48, "V", true),
        dcVoltageMin: q(42, "V", true),
      },
    ];
    small.systems = [{ id: "sys-s", ups: "ups-s", battery: "bat-s", blocksPerString: 4, strings: 1 }];
    small.profile.steps = [{ duration: q(10, "min"), power: q(1000, "W") }];
    small.requiredAutonomy = q(15, "min");
    small.candidates = { ups: "ups-s", maxStrings: 4 };
    const example = await run("estimate-autonomy", small);
    expect(value(result(example.id), "Autonomy", "sys-s")).toBeCloseTo(16.6, 1);
  });

  it("gives a conditional estimate when curves, efficiency or temperature data are missing (REQ-FUNC-5aa9e798)", async () => {
    const energyBasis = reference();
    delete energyBasis.batteries[0].discharge;
    energyBasis.requiredAutonomy = q(60, "min");
    const prelim = await run("estimate-autonomy", energyBasis, ["--system", "sys-a"]);
    expect(prelim.code).toBe(0);
    valid(prelim.id);
    const doc = result(prelim.id);
    expect(doc.preliminary).toBe(true);
    near(value(doc, "Autonomy", "sys-a"), ((32 * 1200) / (5000 / 0.9)) * 60);
    expect(criterion(doc, "autonomy", "sys-a").verdict).toBe("unknown");
    energyBasis.requiredAutonomy = q(500, "min");
    const impossible = await run("estimate-autonomy", energyBasis, ["--system", "sys-a"]);
    expect(criterion(result(impossible.id), "autonomy", "sys-a").verdict).toBe("fail");

    const noEfficiency = reference();
    delete noEfficiency.ups[0].efficiency;
    const optimistic = await run("estimate-autonomy", noEfficiency, ["--system", "sys-a"]);
    const doc2 = result(optimistic.id);
    expect(doc2.assumptions.join("\n")).toMatch(/sys-a: no UPS efficiency/);
    near(value(doc2, "Autonomy", "sys-a"), runtimeAt(T175, 5000 / 32));
    expect(criterion(doc2, "autonomy", "sys-a").verdict).toBe("unknown");
    expect(doc2.preliminary).toBe(true);

    const cold = reference();
    delete cold.batteries[0].temperatureFactors;
    cold.conditions.ambientTemperature = q(10, "°C");
    const coldRun = await run("estimate-autonomy", cold, ["--system", "sys-a"]);
    expect(result(coldRun.id).assumptions.join("\n")).toMatch(/below the table temperature/);
    expect(criterion(result(coldRun.id), "autonomy", "sys-a").verdict).toBe("unknown");

    const beyond = reference();
    beyond.profile.steps = [{ duration: q(10, "min"), power: q(500, "W") }];
    beyond.requiredAutonomy = q(600, "min");
    const bound = await run("estimate-autonomy", beyond, ["--system", "sys-a"]);
    const doc3 = result(bound.id);
    expect(value(doc3, "Autonomy", "sys-a")).toBeCloseTo(480, 6);
    expect(criterion(doc3, "autonomy", "sys-a")).toMatchObject({ verdict: "unknown" });
    expect(criterion(doc3, "autonomy", "sys-a").note).toMatch(/beyond the tabulated durations/);

    const variants: [string, RegExp, (project: Json) => void][] = [
      ["no cut-off", /cut-off voltage is unknown/, (p) => delete p.ups[0].dcVoltageMin],
      [
        "cut-off above the tables",
        /above every tabulated end voltage/,
        (p) => (p.ups[0].dcVoltageMin = q(345.6, "V", true)),
      ],
      [
        "efficiency outside its curve",
        /outside its curve/,
        (p) =>
          (p.ups[0].efficiency.points = [
            [60, 90],
            [100, 92],
          ]),
      ],
      [
        "ambient below the factors",
        /nearest factors/,
        (p) => (p.conditions.ambientTemperature = q(-20, "°C")),
      ],
    ];
    for (const [name, cause, change] of variants) {
      const project = reference();
      change(project);
      const doc = result((await run("estimate-autonomy", project, ["--system", "sys-a"])).id);
      expect(doc.assumptions.join("\n"), name).toMatch(cause);
      expect(doc.preliminary, name).toBe(true);
      expect(criterion(doc, "autonomy", "sys-a").verdict, name).toBe("unknown");
    }
    const late = reference();
    late.profile.steps.push({ label: "Night", duration: q(60, "min"), power: q(1000, "W") });
    late.requiredAutonomy = q(5, "min");
    const lateDoc = result((await run("estimate-autonomy", late, ["--system", "sys-a"])).id);
    expect(lateDoc.messages.join("\n")).toMatch(/Night starts at 10 min/);

    const peukert = reference();
    delete peukert.batteries[0].discharge;
    peukert.batteries[0].peukertExponent = q(1.25, "1", true);
    const estimate = await run("estimate-autonomy", peukert, ["--system", "sys-a"]);
    expect(criterion(result(estimate.id), "autonomy", "sys-a").verdict).toBe("unknown");
    expect(estimate.json.subjects[0].basis).toBe("peukert");
  });

  it("checks the series count, voltage window, peaks, charger and temperatures (REQ-FUNC-b7779ab7)", async () => {
    const passing = await run("check-constraints", reference(), ["--system", "sys-a"]);
    expect(passing.code).toBe(0);
    valid(passing.id);
    const doc = result(passing.id);
    expect(doc.criteria.map((entry: Json) => entry.id)).not.toContain("autonomy");
    expect(doc.criteria).toHaveLength(10);
    for (const entry of doc.criteria) expect(entry.verdict, entry.id).toBe("pass");
    near(criterion(doc, "peak-discharge-current", "sys-a").measured.value, 5000 / 0.9 / 192 / 1.75);
    near(criterion(doc, "float-voltage-max", "sys-a").measured.value, 2.27 * 192);

    const failing: [string, number | null, (project: Json) => void][] = [
      ["series-voltage", 372, (p) => (p.systems[0].blocksPerString = 31)],
      [
        "end-voltage-min",
        1.6,
        (p) => {
          p.ups[0].dcVoltageMin = q(307.2, "V", true);
          p.batteries[0].endVoltagePerCellMin = q(1.65, "V", true);
        },
      ],
      ["peak-power", 12000, (p) => (p.profile.steps[0].power = q(12, "kW"))],
      ["charger-current", 20, (p) => (p.batteries[0].maxChargeCurrent = q(15, "A", true))],
      ["battery-temperature", 55, (p) => (p.conditions.ambientTemperature = q(55, "°C"))],
    ];
    for (const [id, measured, change] of failing) {
      const project = reference();
      change(project);
      const checked = await run("check-constraints", project, ["--system", "sys-a"]);
      expect(checked.code, id).toBe(0);
      const entry = criterion(result(checked.id), id, "sys-a");
      expect(entry.verdict, id).toBe("fail");
      expect(entry.measured.value, id).toBeCloseTo(measured as number, 3);
    }
    const unknown = reference();
    delete unknown.batteries[0].maxChargeCurrent;
    const notEvaluated = await run("check-constraints", unknown, ["--system", "sys-a"]);
    expect(criterion(result(notEvaluated.id), "charger-current", "sys-a").verdict).toBe("not-evaluated");
  });

  it("sizes project and catalog batteries, eliminates with reasons and ranks them (REQ-FUNC-506bad75)", async () => {
    const reading = checkCatalog(CATALOG);
    expect("problems" in reading ? reading.problems : []).toEqual([]);
    const project = reference();
    project.requiredAutonomy = q(60, "min");
    const half = structuredClone(BAT_A);
    half.id = "bat-b";
    half.discharge = [table(1.75, T175.map(([t, w]) => [t, w / 2]) as Points)];
    const ten = structuredClone(BAT_A);
    Object.assign(ten, { id: "bat-c", cellsPerBlock: 5, nominalVoltage: q(10, "V", true) });
    project.batteries = [BAT_A, half, ten];
    project.candidates = {
      ups: "ups-main",
      batteries: ["bat-a", "bat-b", "bat-c"],
      catalog: "cat-batteries",
      maxStrings: 2,
    };
    const sized = await run("size-candidates", project);
    expect(sized.code, sized.stdout).toBe(0);
    valid(sized.id);
    const doc = result(sized.id);
    const load = 5000 / 0.9 / 32;
    expect(Math.ceil(load / 170)).toBe(2);
    const order = sized.json.subjects.map((entry: Json) => [entry.id, entry.outcome, entry.strings]);
    expect(order).toEqual([
      ["itm-np-strong", "eligible", Math.ceil(load / (170 * 1.2))],
      ["bat-a", "eligible", Math.ceil(load / 170)],
      ["itm-np-ext", "conditional", Math.ceil(load / 170)],
      ["bat-c", "eliminated", 1],
      ["bat-b", "eliminated", Math.ceil(load / 85)],
    ]);
    expect(sized.json.subjects.find((entry: Json) => entry.id === "bat-a").blocksPerString).toBe(32);
    const reasons = Object.fromEntries(sized.json.subjects.map((entry: Json) => [entry.id, entry.reason]));
    expect(reasons["bat-b"]).toMatch(/^strings-max/);
    expect(reasons["bat-c"]).toMatch(/^series-voltage/);
    expect(reasons["itm-np-ext"]).toMatch(/extracted/);
    expect(doc.summary.rows.map((row: Json) => row.subject)).toEqual(
      order.map((entry: string[]) => entry[0]),
    );
    expect(JSON.stringify(doc)).not.toMatch(/itm-cap/);
    expect(doc.catalog).toEqual({ id: "cat-batteries", version: "1" });
    expect(doc.files).toContainEqual({
      path: "electrical-automation-catalogs/cat-batteries.json",
      sha256: sha256(readFileSync(join(root, "electrical-automation-catalogs", "cat-batteries.json"))),
    });
  });

  it("exports the per-cell power profile of a system for battery-simulation (REQ-FUNC-7bca20bc)", async () => {
    const project = reference();
    project.profile.steps = [
      { label: "Peak", duration: q(1, "min"), power: q(9000, "W") },
      { label: "Hold", duration: q(60, "min"), power: q(3000, "W") },
    ];
    project.requiredAutonomy = q(20, "min");
    const file = await write(project);
    const id = runId();
    const exported = ups(["export-cell-profile", "--project", file, "--system", "sys-b", "--run-id", id]);
    expect(exported.code, exported.stdout).toBe(0);
    valid(id);
    const [head, ...rows] = readFileSync(join(root, RESULTS, id, "profile.csv"), "utf8")
      .trim()
      .split("\n");
    expect(head).toBe("duration_min,power_w,label");
    const steps = rows.map((row) => row.split(","));
    // 32 blocks x 6 cells x 2 strings = 384 cells; efficiency 90 %.
    expect(steps.map((cells) => Number(cells[0]))).toEqual([1, 19]);
    expect(Number(steps[0]?.[1])).toBeCloseTo(9000 / 0.9 / 384, 6);
    expect(Number(steps[1]?.[1])).toBeCloseTo(3000 / 0.9 / 384, 6);
    expect(steps.map((cells) => cells[2])).toEqual(["Peak", "Hold"]);
    const doc = result(id);
    expect(doc.conditions.battery).toEqual({ text: "bat-a" });
    expect(doc.conditions.chemistry).toEqual({ text: "lead-acid" });
    expect(doc.conditions.cellsPerString).toEqual({ value: 192, unit: "1" });
    expect(doc.conditions.strings).toEqual({ value: 2, unit: "1" });
    expect(doc.files).toContainEqual({ path: file, sha256: sha256(readFileSync(join(root, file))) });
    expect(
      ups(["export-cell-profile", "--project", file, "--system", "sys-x", "--run-id", runId()]).code,
    ).toBe(2);
    const unknown = structuredClone(MODEL);
    unknown.objects[3].properties = { powerFactor: quantity(0.9, "1") };
    await writeFile(join(root, "model-export-unknown.json"), JSON.stringify(unknown));
    const partial = modelled();
    partial.electricalModel = "model-export-unknown.json";
    const refused = ups([
      "export-cell-profile",
      "--project",
      await write(partial),
      "--system",
      "sys-a",
      "--run-id",
      runId(),
    ]);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0].message).toMatch(/unknown/);
  });

  it("sizes off-voltage, energy-basis and short-table batteries and keeps the UPS string limit (REQ-FUNC-506bad75)", async () => {
    const project = reference();
    const odd = structuredClone(BAT_A);
    Object.assign(odd, { id: "bat-odd", nominalVoltage: q(12.01, "V", true) });
    const energyOnly = structuredClone(BAT_A);
    energyOnly.id = "bat-energy";
    delete energyOnly.discharge;
    const short = structuredClone(BAT_A);
    short.id = "bat-short";
    short.discharge = [
      table(1.75, [
        [5, 300],
        [10, 200],
        [20, 120],
      ]),
    ];
    project.batteries = [BAT_A, odd, energyOnly, short];
    project.requiredAutonomy = q(30, "min");
    project.candidates = { ups: "ups-main", maxStrings: 4 };
    project.ups[0].maxStrings = 2;
    const sized = await run("size-candidates", project);
    expect(sized.code).toBe(0);
    valid(sized.id);
    const by = Object.fromEntries(sized.json.subjects.map((entry: Json) => [entry.id, entry]));
    expect(by["bat-odd"]).toMatchObject({ outcome: "eliminated" });
    expect(by["bat-odd"].reason).toMatch(/^series-voltage/);
    // Energy basis: 5555.6 W x 30 min / (32 x 1200 Wh) = 0.072 -> 1 string, conditional.
    expect(by["bat-energy"]).toMatchObject({ outcome: "conditional", strings: 1, basis: "energy" });
    // 30 min lies beyond a 20 min table: sized for 20 min, ceil(173.6 / 120) = 2 strings, conditional.
    expect(by["bat-short"]).toMatchObject({ outcome: "conditional", strings: 2 });
    expect(by["bat-short"].reason).toMatch(/beyond the tabulated durations/);
    // A parameter citing a source the catalog does not hold is set aside, as VERA's catalog reader does.
    const loose = structuredClone(CATALOG);
    loose.id = "cat-loose";
    loose.items = [structuredClone(CATALOG.items[0])];
    loose.items[0].parameters.push({
      ...catalogParameter("maxChargeCurrent", 5, "A"),
      source: { id: "src-gone" },
    });
    await writeFile(join(root, "electrical-automation-catalogs", "cat-loose.json"), JSON.stringify(loose));
    const looseRun = await run(
      "size-candidates",
      { ...reference(), candidates: { ups: "ups-main", maxStrings: 4 } },
      ["--catalog", "cat-loose"],
    );
    expect(looseRun.code).toBe(0);
    expect(result(looseRun.id).messages.join("\n")).toMatch(
      /1 parameter\(s\) without a source of the catalog/,
    );

    // The UPS takes 2 strings although candidates allow 4: a battery needing 3 is eliminated.
    const weak = reference();
    const half = structuredClone(BAT_A);
    half.id = "bat-half";
    half.discharge = [table(1.75, T175.map(([d, w]) => [d, w / 2]) as Points)];
    weak.batteries = [half];
    weak.systems = [];
    weak.requiredAutonomy = q(60, "min");
    weak.candidates = { ups: "ups-main", maxStrings: 4 };
    weak.ups[0].maxStrings = 2;
    const limited = await run("size-candidates", weak);
    expect(limited.json.subjects[0]).toMatchObject({ id: "bat-half", outcome: "eliminated", strings: 3 });
    expect(criterion(result(limited.id), "strings-max", "bat-half").limit.value).toBe(2);
  });

  it("compares two to ten systems and refuses other selections (REQ-FUNC-6cca84d2)", async () => {
    const compared = await run("compare", reference(), ["--system", "sys-a", "--system", "sys-b"]);
    expect(compared.code).toBe(0);
    valid(compared.id);
    const doc = result(compared.id);
    expect(doc.summary.rows.map((row: Json) => row.subject)).toEqual(["sys-a", "sys-b"]);
    for (const system of ["sys-a", "sys-b"]) {
      const alone = await run("estimate-autonomy", reference(), ["--system", system]);
      expect(value(doc, "Autonomy", system)).toBe(value(result(alone.id), "Autonomy", system));
    }
    for (const systems of [[], ["sys-a"], ["sys-a", "sys-a"], ["sys-a", "sys-x"]]) {
      const refused = await run(
        "compare",
        reference(),
        systems.flatMap((name) => ["--system", name]),
      );
      expect(refused.code, systems.join(",")).toBe(2);
      expect(existsSync(join(root, RESULTS, refused.id))).toBe(false);
    }
  });

  it("reports the manufacturer runtime and the deviation for a constant load (REQ-FUNC-62dc72b0)", async () => {
    const project = reference();
    const loads = [2000, 4000, 6000, 8000];
    project.ups[0].runtimes = [
      {
        battery: "bat-a",
        blocksPerString: 32,
        strings: 1,
        loadUnit: "W",
        runtimeUnit: "min",
        source: SRC,
        points: loads.map((watts) => [watts, runtimeAt(T175, watts / 0.9 / 32)]),
      },
    ];
    const estimate = await run("estimate-autonomy", project);
    const doc = result(estimate.id);
    expect(value(doc, "Manufacturer runtime", "sys-a")).toBeGreaterThan(0);
    expect(Math.abs(value(doc, "Deviation from manufacturer runtime", "sys-a"))).toBeLessThan(1);
    expect(value(doc, "Manufacturer runtime", "sys-b")).toBeUndefined();
    project.profile.steps = [
      { duration: q(1, "min"), power: q(6000, "W") },
      { duration: q(9, "min"), power: q(5000, "W") },
    ];
    const stepped = await run("estimate-autonomy", project);
    expect(value(result(stepped.id), "Manufacturer runtime", "sys-a")).toBeUndefined();
  });

  it("reconciles the profile with the loads fed from the UPS supply (REQ-FUNC-e2469d08)", async () => {
    const shed = modelled();
    shed.profile.steps = [{ duration: q(30, "min"), loads: ["lod-srv1", "lod-srv2"] }];
    shed.profile.shed = ["mot-fan"];
    const complete = await run("estimate-autonomy", shed, ["--system", "sys-a"]);
    expect(complete.code, complete.stdout).toBe(0);
    valid(complete.id);
    delete shed.profile.shed;
    const missing = await run("estimate-autonomy", shed, ["--system", "sys-a"]);
    expect(missing.code).toBe(3);
    valid(missing.id);
    expect(result(missing.id).messages.join("\n")).toMatch(/mot-fan is fed from sup-ups/);
    const crowded = structuredClone(MODEL);
    for (let index = 0; index < 1000; index += 1) {
      crowded.objects.push({ id: `lod-extra${index}`, type: "load", name: `Extra ${index}` });
      crowded.relations.push({
        id: `rel-extra${index}`,
        type: "feeds",
        from: "brd-ups",
        to: `lod-extra${index}`,
      });
    }
    await writeFile(join(root, "model-crowded.json"), JSON.stringify(crowded));
    const many = modelled();
    many.electricalModel = "model-crowded.json";
    const refused = await run("estimate-autonomy", many, ["--system", "sys-a"]);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0].message).toMatch(/at most 1000/);
    expect(existsSync(join(root, RESULTS, refused.id))).toBe(false);

    const foreign = modelled();
    foreign.profile.steps[1].loads.push("lod-other");
    const extra = await run("estimate-autonomy", foreign, ["--system", "sys-a"]);
    expect(extra.code).toBe(3);
    expect(result(extra.id).status).toBe("incomplete");
    expect(result(extra.id).messages.join("\n")).toMatch(/lod-other is listed in the profile but is not fed/);
  });

  it("records snapshots and hashes so that VERA lists the run stale after a change (REQ-FUNC-bf8cf7d4)", async () => {
    const modelBefore = readFileSync(modelPath());
    const catalogFile = join(root, "electrical-automation-catalogs", "cat-batteries.json");
    const catalogBefore = readFileSync(catalogFile);
    const project = modelled();
    const projectFile = await write(project);
    const projectBefore = readFileSync(join(root, projectFile));
    const id = runId();
    expect(ups(["estimate-autonomy", "--project", projectFile, "--run-id", id]).code).toBe(0);
    const doc = result(id);
    expect(doc.model).toEqual({ path: "electrical-automation-model.json", sha256: sha256(modelBefore) });
    expect(doc.inputs.map((input: Json) => input.id)).toEqual(
      expect.arrayContaining([
        "lod-srv1",
        "lod-srv2",
        "mot-fan",
        "sup-ups",
        "rel-ups-board",
        "rel-board-fan",
      ]),
    );
    const listed = async () =>
      (await listResults(root, parseModel(readFileSync(modelPath(), "utf8")))).find(
        (entry) => entry.runId === id,
      );
    expect(await listed()).toMatchObject({ freshness: "current" });
    const edited = structuredClone(MODEL);
    edited.objects[2].properties.activePower = quantity(2.5, "kW");
    await writeFile(modelPath(), `${JSON.stringify(edited, null, 2)}\n`);
    expect(await listed()).toMatchObject({ freshness: "stale", changed: ["lod-srv1"] });
    await writeFile(modelPath(), modelBefore);
    await writeFile(join(root, projectFile), Buffer.concat([projectBefore, Buffer.from("\n")]));
    expect(await listed()).toMatchObject({ freshness: "stale", changed: [projectFile] });
    await writeFile(join(root, projectFile), projectBefore);
    const sized = reference();
    sized.candidates.catalog = "cat-batteries";
    const sizing = await run("size-candidates", sized);
    expect(sizing.code).toBe(0);
    const sizedListed = async () =>
      (await listResults(root, parseModel(readFileSync(modelPath(), "utf8")))).find(
        (entry) => entry.runId === sizing.id,
      );
    expect(await sizedListed()).toMatchObject({ freshness: "current" });
    await writeFile(catalogFile, Buffer.concat([catalogBefore, Buffer.from("\n")]));
    expect(await sizedListed()).toMatchObject({
      freshness: "stale",
      changed: ["electrical-automation-catalogs/cat-batteries.json"],
    });
    await writeFile(catalogFile, catalogBefore);
    for (const operation of ["validate-profile", "check-constraints", "compare"]) {
      const done = ups([
        operation,
        "--project",
        projectFile,
        ...(operation === "validate-profile" ? [] : ["--run-id", runId()]),
        ...(operation === "compare" ? ["--system", "sys-a", "--system", "sys-b"] : []),
      ]);
      expect(done.code, operation).toBe(0);
    }
    expect(readFileSync(modelPath()).equals(modelBefore)).toBe(true);
    expect(readFileSync(catalogFile).equals(catalogBefore)).toBe(true);
    expect(readFileSync(join(root, projectFile)).equals(projectBefore)).toBe(true);
  });

  it("chooses the table by cut-off and ambient and reads every table form (REQ-FUNC-6ced7b63)", async () => {
    const load = 5000 / 0.9 / 32;
    // Cut-off 307.2 V on 192 cells = 1.60 V/cell: the 1.60 V table applies (spec example 2), ns = 32.
    const deep = reference();
    deep.ups[0].dcVoltageMin = q(307.2, "V", true);
    const deepRun = await run("estimate-autonomy", deep, ["--system", "sys-a"]);
    near(value(result(deepRun.id), "Autonomy", "sys-a"), runtimeAt(T160, load));
    expect(result(deepRun.id).preliminary).toBe(false);

    // A rising profile: 10 min at 2 kW, then 6 kW.
    const rising = reference();
    rising.profile.steps = [
      { duration: q(10, "min"), power: q(2000, "W") },
      { duration: q(20, "min"), power: q(6000, "W") },
    ];
    const risingRun = await run("estimate-autonomy", rising, ["--system", "sys-a"]);
    near(
      value(result(risingRun.id), "Autonomy", "sys-a"),
      sectionalAutonomy(
        [
          [10, 2000 / 0.9 / 32],
          [20, 6000 / 0.9 / 32],
        ],
        T175,
      ),
    );

    // The same table per cell, and the ambient in kelvin: the same autonomy.
    const perCell = reference();
    perCell.batteries[0].discharge = [
      { ...table(1.75, T175.map(([d, w]) => [d, w / 6]) as Points), per: "cell" },
    ];
    perCell.conditions.ambientTemperature = q(298.15, "K");
    const cellRun = await run("estimate-autonomy", perCell, ["--system", "sys-a"]);
    near(value(result(cellRun.id), "Autonomy", "sys-a"), runtimeAt(T175, load));

    // A current table: string current = battery power / (192 cells x 1.9 V average).
    const current: Points = [
      [5, 120],
      [15, 60],
      [30, 36],
      [60, 20],
      [120, 11],
    ];
    const amps = reference();
    amps.batteries[0].discharge = [{ ...table(1.75, current), basis: "current", valueUnit: "A" }];
    amps.batteries[0].averageVoltagePerCell = q(1.9, "V", true);
    const ampRun = await run("estimate-autonomy", amps, ["--system", "sys-a"]);
    near(value(result(ampRun.id), "Autonomy", "sys-a"), runtimeAt(current, 5000 / 0.9 / (192 * 1.9)));

    // Tables at 25 and 10 °C, ambient 15 °C: the 10 °C table with kT = f(15) / f(10) = 0.9333 / 0.9.
    const cold = reference();
    const cooler = T175.map(([d, w]) => [d, w * 0.85]) as Points;
    cold.batteries[0].discharge = [table(1.75, T175), table(1.75, cooler, 10)];
    cold.conditions.ambientTemperature = q(15, "°C");
    const coldRun = await run("estimate-autonomy", cold, ["--system", "sys-a"]);
    near(value(result(coldRun.id), "Autonomy", "sys-a"), runtimeAt(cooler, load / ((0.9 + 0.1 / 3) / 0.9)));

    // Peukert with k = 1.25 on 100 Ah at 10 h: T = 10 h x (100 / (I x 10))^1.25 at I = P / (192 x 1.75 V).
    const peukert = reference();
    delete peukert.batteries[0].discharge;
    peukert.batteries[0].peukertExponent = q(1.25, "1", true);
    peukert.requiredAutonomy = q(60, "min");
    const peukertRun = await run("estimate-autonomy", peukert, ["--system", "sys-a"]);
    const current1 = 5000 / 0.9 / (192 * 1.75);
    near(value(result(peukertRun.id), "Autonomy", "sys-a"), 600 * (100 / (current1 * 10)) ** 1.25);
  });

  it("never ends with an error on malformed project or catalog values (REQ-FUNC-983c5eaf)", async () => {
    const scripts = join(pluginFolder, "scripts");
    const probe = (file: string, args: string[]) => {
      const done = spawnSync(python as string, [fuzz, scripts, root, file, ...args], {
        encoding: "utf8",
        env,
        timeout: 600_000,
      });
      return JSON.parse(done.stdout.trim().split("\n").at(-1) || "{}");
    };
    await writeFile(join(root, "fuzz-project.json"), JSON.stringify(reference()));
    const project = probe(join(root, "fuzz-project.json"), [
      "estimate-autonomy",
      "--project",
      "fuzz-project.json",
      "--results-dir",
      "fuzz-results",
    ]);
    expect(project.runs).toBeGreaterThan(500);
    expect(project.crashes).toEqual([]);
    const sized = reference();
    sized.candidates.catalog = "cat-batteries";
    await writeFile(join(root, "fuzz-sizing.json"), JSON.stringify(sized));
    const catalog = probe(join(root, "electrical-automation-catalogs", "cat-batteries.json"), [
      "size-candidates",
      "--project",
      "fuzz-sizing.json",
      "--results-dir",
      "fuzz-results",
    ]);
    expect(catalog.runs).toBeGreaterThan(500);
    expect(catalog.crashes).toEqual([]);
  }, 600_000);

  it("renders a stored run and refuses a folder without a sizing result (REQ-FUNC-97d3c0b2)", async () => {
    const stored = await run("estimate-autonomy", reference());
    const before = readFileSync(join(root, RESULTS, stored.id, "result.json"));
    const shown = ups(["report", "--run", `${RESULTS}/${stored.id}`]);
    expect(shown.code).toBe(0);
    expect(shown.stdout).toMatch(/^# UPS and battery sizing - autonomy estimate/);
    expect(shown.stdout).toMatch(/## Summary[\s\S]*## Checks/);
    expect(shown.stdout).toMatch(/not a guaranteed autonomy/);
    expect(readFileSync(join(root, RESULTS, stored.id, "result.json")).equals(before)).toBe(true);
    await mkdir(join(root, "empty-run"));
    expect(ups(["report", "--run", "empty-run"]).code).toBe(2);
    await mkdir(join(root, "other-run"));
    await writeFile(
      join(root, "other-run", "result.json"),
      JSON.stringify({ ...result(stored.id), producer: { plugin: "photovoltaic-design" } }),
    );
    expect(ups(["report", "--run", "other-run"]).code).toBe(2);
  });

  it("stays inside the working directory and never touches an existing run (REQ-SEC-22327136)", async () => {
    expect(ups(["validate-profile", "--project", "../outside.json"]).code).toBe(2);
    const outside = modelled();
    outside.electricalModel = "../model.json";
    const confined = ups(["validate-profile", "--project", await write(outside)]);
    expect(confined.code).toBe(2);
    expect(confined.json.problems[0].message).toMatch(/inside the working directory/);
    const project = await write(reference());
    expect(ups(["estimate-autonomy", "--project", project, "--results-dir", "../elsewhere"]).code).toBe(2);
    const id = runId();
    await mkdir(join(root, RESULTS, id), { recursive: true });
    await writeFile(join(root, RESULTS, id, "marker.txt"), "keep");
    expect(ups(["estimate-autonomy", "--project", project, "--run-id", id]).code).toBe(2);
    expect(await readdir(join(root, RESULTS, id))).toEqual(["marker.txt"]);
  });

  it("leaves no run folder when stopped before the run finishes (REQ-REL-6d7fb78a)", async () => {
    const big = structuredClone(CATALOG);
    big.id = "cat-big";
    const points: Points = Array.from({ length: 30 }, (_, index) => [5 * 1.2 ** index, 1000 / 1.15 ** index]);
    big.items = Array.from({ length: 4000 }, (_, index) => ({
      ...catalogBattery(`itm-b${index}`, `B${index}`, 1),
      parameters: [
        catalogParameter("nominalVoltage", 12, "V"),
        catalogParameter("cellsPerBlock", 6, "1"),
        ...catalogTable(points, 1 + index / 4000),
      ],
    }));
    await writeFile(join(root, "electrical-automation-catalogs", "cat-big.json"), JSON.stringify(big));
    const project = await write(reference());
    const id = runId();
    const child = spawn(
      python as string,
      [script, "size-candidates", "--project", project, "--catalog", "cat-big", "--run-id", id],
      { cwd: root, env, stdio: "ignore" },
    );
    const exited = new Promise((resolve) => child.on("exit", resolve));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(child.exitCode, "the run finished before it could be stopped").toBeNull();
    child.kill();
    await exited;
    expect(existsSync(join(root, RESULTS, id))).toBe(false);
    const finished = runId();
    expect(
      ups(["size-candidates", "--project", project, "--catalog", "cat-big", "--run-id", finished]).code,
    ).toBe(0);
    expect(existsSync(join(root, RESULTS, finished, "result.json"))).toBe(true);
    // 4001 candidates: the summary keeps 500 rows and says so, and VERA accepts the result.
    valid(finished);
    expect(result(finished).summary.rows).toHaveLength(500);
    expect(result(finished).messages.join("\n")).toMatch(/first 500 of 4001 rows/);
  }, 600_000);
});
