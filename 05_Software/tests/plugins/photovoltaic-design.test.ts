// photovoltaic-design (REN-01, spec REQ-DATA-0bd14a9e): the helper runs as a real process on VERA_PV_PYTHON (a Python
// with the pinned pvlib, pandas and numpy). tests/support/make-pv-weather.py writes the weather years and the overcast
// closed form with numpy only - independent of pvlib. Without VERA_PV_PYTHON the helper tests report a skip.
// REQ-DATA-0bd14a9e REQ-FUNC-0e104ac0 REQ-FUNC-2a26a4e6 REQ-FUNC-ebf53f3a REQ-FUNC-ad7139bc REQ-FUNC-bbc6f47c
// REQ-FUNC-19c2d658 REQ-FUNC-9cd54312 REQ-FUNC-57c879b7 REQ-FUNC-0dec1c4d REQ-SEC-97c5b22b REQ-PLAT-f8ace924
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
import { checkModel, parseModel } from "../../plugins/electrical-model/src/model.js";
import { checkResult } from "../../plugins/electrical-model/src/results.js";
import { listResults } from "../../plugins/electrical-model/src/tools.js";
import { reportSkip } from "../support/skip-marker.js";

const software = fileURLToPath(new URL("../../", import.meta.url));
const plugins = join(software, "plugins");
const pluginFolder = join(plugins, "photovoltaic-design");
const support = join(pluginFolder, "scripts", "photovoltaic_design");
const script = join(pluginFolder, "scripts", "pv_design.py");
const generator = fileURLToPath(new URL("../support/make-pv-weather.py", import.meta.url));
const python = process.env.VERA_PV_PYTHON;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));
const RESULTS = "electrical-automation-results";

// biome-ignore lint/suspicious/noExplicitAny: result documents are checked field by field.
type Json = Record<string, any>;

describe("photovoltaic-design package", () => {
  it("validates the manifest, joins the electrical pack and lists its skill and help (REQ-PLAT-f8ace924)", async () => {
    const checked = validatePluginManifest(manifest());
    expect(checked.issues).toEqual([]);
    expect(checked.manifest?.platforms).toEqual(["windows-x64", "linux-x64"]);
    expect(checked.manifest?.ecosystem).toBe("electrical");
    expect(Object.keys(checked.manifest?.programs ?? {})).toEqual(["pv-design"]);
    expect(parse(readFileSync(join(plugins, "catalog.yaml"), "utf8")).official).toContain(
      "photovoltaic-design",
    );
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    expect(packs.find((pack: { id: string }) => pack.id === "electrical").groups).toContainEqual({
      name: "Photovoltaic yield",
      plugins: ["photovoltaic-design"],
      default: false,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    for (const language of ["en", "ro", "de", "fr"])
      expect(readFileSync(join(pluginFolder, "help", `${language}.md`), "utf8")).toContain(`${RESULTS}/`);
    expect(readFileSync(join(pluginFolder, "skills", "pv-yield", "SKILL.md"), "utf8")).toContain(
      "name: pv-yield",
    );
    const pins = readFileSync(script, "utf8");
    for (const pin of ["pvlib==0.16.1", "pandas==3.1.2", "numpy==2.5.5"]) expect(pins).toContain(`"${pin}"`);
  });

  it("rates every operation safe and imports no network or process API (REQ-SEC-97c5b22b)", async () => {
    const rules = manifest().rules;
    for (const args of [
      ["--version"],
      ["validate-site-data", "--project", "p.json"],
      ["simulate-yield", "--project", "p.json"],
      ["compare-configurations", "--project", "a.json", "--project", "b.json"],
      ["match-load-profile", "--project", "p.json"],
      ["report", "--run", "electrical-automation-results/x"],
    ])
      expect(classifyCommand(rules, "pv-design", args).risk, args.join(" ")).toBe("safe");
    for (const name of await readdir(support)) {
      if (!name.endsWith(".py")) continue;
      const text = await readFile(join(support, name), "utf8");
      expect(text, name).not.toMatch(
        /^\s*(?:import|from)\s+(?:socket|urllib|http|requests|ssl|subprocess)\b/m,
      );
      expect(text, name).not.toMatch(/\bget_pvgis|\bget_psm3|\bget_cams|iotools\.get_/);
    }
  });

  it("keeps workspace.py byte-identical with the shared path rules (REQ-SEC-97c5b22b)", async () => {
    expect(sha256(await readFile(join(support, "workspace.py")))).toBe(
      sha256(await readFile(join(plugins, "edge-inference", "scripts", "edge_inference", "workspace.py"))),
    );
  });
});

reportSkip(
  !python,
  "photovoltaic-design helper",
  "set VERA_PV_PYTHON to a Python with the plugin's pinned packages",
);

const MODULE = {
  id: "mod-a450",
  name: "Mono 450 W",
  source: "Test datasheet, rev 1, page 2",
  pmax: 450,
  voc: 49.5,
  isc: 11.6,
  vmp: 41.5,
  imp: 10.85,
  gammaPmax: -0.34,
  betaVoc: -0.27,
  alphaIsc: 0.048,
};
const INVERTER = {
  id: "inv-main",
  name: "String inverter 5 kW",
  source: "Test inverter datasheet, rev 2",
  acPower: 5000,
  efficiency: 96.5,
  maxDcVoltage: 600,
  mpptMin: 120,
  mpptMax: 550,
  maxDcCurrent: 13,
  inputs: 2,
};

const reference = (weather: string): Json =>
  structuredClone({
    kind: "vera-pv-project",
    format: 1,
    id: "pvp-roof-a",
    name: "Roof A",
    site: { latitude: 44.43, longitude: 26.1, altitude: 80, timeZone: "Europe/Bucharest" },
    weather: {
      path: `weather/${weather}`,
      format: weather.endsWith(".epw") ? "epw" : weather.endsWith(".json") ? "pvgis-tmy" : "csv",
      label: "start",
    },
    design: { minimumTemperature: -15, albedo: 0.2 },
    method: { transposition: "isotropic", iam: "none" },
    losses: { soiling: 2, wiring: 2 },
    modules: [MODULE],
    inverters: [INVERTER],
    arrays: [
      {
        id: "pva-south",
        name: "South roof",
        module: "mod-a450",
        inverter: "inv-main",
        input: 1,
        modulesPerString: 11,
        strings: 1,
        tilt: 30,
        azimuth: 180,
        mounting: "open_rack_glass_polymer",
      },
      {
        id: "pva-flat",
        name: "Flat roof",
        module: "mod-a450",
        inverter: "inv-main",
        input: 2,
        modulesPerString: 4,
        strings: 1,
        tilt: 10,
        azimuth: 180,
        mounting: "close_mount_glass_glass",
      },
    ],
  });

const MODEL = {
  kind: "vera-electrical-model",
  format: 1,
  project: {
    id: "prj-pv-demo",
    name: "PV demo",
    profile: { jurisdiction: null, domain: null, standards: [], limits: [] },
  },
  sources: [],
  objects: [
    {
      id: "lod-office",
      type: "load",
      name: "Office",
      properties: { activePower: { value: 2, unit: "kW", basis: "input" } },
    },
    {
      id: "mot-p1",
      type: "motor",
      ref: "M1",
      name: "Pump",
      properties: {
        ratedPower: { value: 1.5, unit: "kW", basis: "input" },
        demandFactor: { value: 80, unit: "%", basis: "assumption" },
      },
    },
  ],
  relations: [],
};

describe.skipIf(!python)("photovoltaic-design helper", () => {
  let root = "";
  let expected: Json = {};
  let counter = 0;

  beforeAll(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "vera-pv-")));
    const done = spawnSync(python as string, [generator, "--out", join(root, "weather")], {
      encoding: "utf8",
      timeout: 300_000,
    });
    if (done.status !== 0) throw Error(done.stderr);
    expected = JSON.parse(readFileSync(join(root, "weather", "expected.json"), "utf8"));
    await writeFile(join(root, "electrical-automation-model.json"), `${JSON.stringify(MODEL, null, 2)}\n`);
  }, 600_000);
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  const pv = (args: string[]): { code: number | null; json: Json; stdout: string; stderr: string } => {
    const done = spawnSync(python as string, [script, ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
      timeout: 300_000,
    });
    let json: Json = {};
    try {
      json = JSON.parse(done.stdout.trim().split("\n").at(-1) || "{}");
    } catch {
      json = {};
    }
    return { code: done.status, json, stdout: done.stdout, stderr: done.stderr };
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
  const value = (doc: Json, name: string, subject: string): number =>
    doc.intermediate.find((entry: Json) => entry.name === name && entry.subject === subject)?.value;
  const valid = (id: string) => {
    const checked = checkResult(result(id), id);
    expect("result" in checked ? null : checked.problem).toBeNull();
  };
  const criterion = (doc: Json, id: string, subject: string): Json =>
    doc.criteria.find((entry: Json) => entry.id === id && entry.subject === subject);
  const near = (actual: number, wanted: number, tolerance = 0.005) =>
    expect(Math.abs(actual - wanted) / Math.abs(wanted), `${actual} vs ${wanted}`).toBeLessThan(tolerance);
  const series = (id: string): Json[] => {
    const [head, ...rows] = readFileSync(join(root, RESULTS, id, "series.csv"), "utf8")
      .trim()
      .split("\n");
    const names = (head as string).split(",");
    return rows.map((row) =>
      Object.fromEntries(
        row.split(",").map((cell, at) => [names[at], at === 0 ? cell : cell === "" ? null : +cell]),
      ),
    );
  };

  it("refuses an invalid project with the JSON path of each problem and writes nothing (REQ-DATA-0bd14a9e)", async () => {
    const valid = await write(reference("overcast.csv"));
    expect(pv(["validate-site-data", "--project", valid]).code).toBe(0);
    const broken: [string, (project: Json) => void][] = [
      ["arrays[0].colour", (project) => (project.arrays[0].colour = "blue")],
      ["modules[0].source", (project) => delete project.modules[0].source],
      ["arrays[0].tilt", (project) => (project.arrays[0].tilt = 95)],
      ["arrays[0].inverter", (project) => (project.arrays[0].inverter = "inv-missing")],
    ];
    for (const [path, change] of broken) {
      const project = reference("overcast.csv");
      change(project);
      const refused = pv(["simulate-yield", "--project", await write(project), "--run-id", runId()]);
      expect(refused.code, path).toBe(2);
      expect(refused.json.kind).toBe("pv-refusal");
      expect(refused.json.problems.map((problem: Json) => problem.path)).toContain(path);
    }
    expect(existsSync(join(root, RESULTS))).toBe(false);
  });

  it("validates site and weather data and fails weather that disagrees with the sun (REQ-FUNC-0e104ac0)", async () => {
    const checked = pv(["validate-site-data", "--project", await write(reference("overcast.csv"))]);
    expect(checked.code).toBe(0);
    expect(checked.json).toMatchObject({
      kind: "pv-site-check",
      verdict: "pass",
      weather: { format: "csv", label: "start", stepMinutes: 60, intervals: 8760, gaps: 0 },
    });
    expect(checked.json.weather.sha256).toBe(sha256(readFileSync(join(root, "weather", "overcast.csv"))));
    expect(checked.json.site.timeZone).toBe("Europe/Bucharest");
    expect(checked.json.checks.map((check: Json) => [check.id, check.verdict])).toEqual([
      ["value-ranges", "pass"],
      ["sun-timing", "pass"],
      ["night-irradiance", "pass"],
    ]);
    const shifted = pv(["validate-site-data", "--project", await write(reference("shifted.csv"))]);
    expect(shifted.code).toBe(1);
    expect(shifted.json.verdict).toBe("fail");
    const timing = shifted.json.checks.find((check: Json) => check.id === "sun-timing");
    expect(timing.verdict).toBe("fail");
    expect(Math.abs(timing.value)).toBeGreaterThan(1.5);
    expect(existsSync(join(root, RESULTS))).toBe(false);
  });

  it("refuses weather whose time stamps cannot be placed in time (REQ-FUNC-2a26a4e6)", async () => {
    const cases: [string, RegExp][] = [
      ["naive.csv", /row 2 .*UTC offset/],
      ["repeated.csv", /row 32 .*repeat/],
      ["irregular.csv", /step/],
      ["far.epw", /latitude/],
    ];
    for (const [file, message] of cases) {
      const refused = pv(["simulate-yield", "--project", await write(reference(file)), "--run-id", runId()]);
      expect(refused.code, file).toBe(2);
      expect(refused.json.problems[0].message, file).toMatch(message);
    }
    const outside = reference("overcast.csv");
    outside.weather.path = "../outside.csv";
    const confined = pv(["simulate-yield", "--project", await write(outside), "--run-id", runId()]);
    expect(confined.code).toBe(2);
    expect(confined.json.problems[0].message).toMatch(/inside the working directory/);
    const project = await write(reference("overcast.csv"));
    expect(pv(["simulate-yield", "--project", project, "--results-dir", "../elsewhere"]).code).toBe(2);
    expect(existsSync(join(root, RESULTS))).toBe(false);

    // The fall-back hour written twice in local time, once with each offset, is two distinct instants: accepted.
    const year = readFileSync(join(root, "weather", "overcast.csv"), "utf8")
      .trim()
      .split("\n");
    const first = year.findIndex((line) => line.startsWith("2025-10-25T00:00:00+00:00"));
    const local = year.slice(first, first + 48).map((line) => {
      const [stamp, ...rest] = line.split(",");
      const utc = new Date(stamp as string);
      const offset = utc < new Date("2025-10-26T01:00:00Z") ? 3 : 2;
      const shown = new Date(utc.getTime() + offset * 3_600_000).toISOString().slice(0, 19);
      return [`${shown}+0${offset}:00`, ...rest].join(",");
    });
    expect(local.filter((line) => line.startsWith("2025-10-26T03:00:00"))).toHaveLength(2);
    await writeFile(join(root, "weather", "dst.csv"), `${[year[0], ...local].join("\n")}\n`);
    const dst = pv(["validate-site-data", "--project", await write(reference("dst.csv"))]);
    expect(dst.code, dst.stdout).toBe(0);
    expect(dst.json.weather).toMatchObject({ intervals: 48, gaps: 0, stepMinutes: 60 });

    const epw = runId();
    const fromEpw = pv(["simulate-yield", "--project", await write(reference("site.epw")), "--run-id", epw]);
    expect(fromEpw.code, fromEpw.stdout + fromEpw.stderr).toBe(0);
    valid(epw);
  });

  it("simulates DC and AC per interval like the closed form and writes a valid PWR-00 result (REQ-FUNC-ebf53f3a)", async () => {
    const id = runId();
    const run = pv(["simulate-yield", "--project", await write(reference("overcast.csv")), "--run-id", id]);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.json).toMatchObject({
      kind: "pv-run",
      operation: "simulate-yield",
      status: "completed",
      runId: id,
    });
    const doc = result(id);
    const checked = checkResult(doc, id);
    expect("result" in checked ? null : checked.problem).toBeNull();
    expect(doc).toMatchObject({
      producer: { plugin: "photovoltaic-design", operation: "simulate-yield", engine: { name: "pvlib" } },
      status: "completed",
      preliminary: true,
      model: null,
      inputs: [],
    });
    const want = expected.overcast;
    for (const array of ["pva-south", "pva-flat"]) {
      near(value(doc, "POA insolation", array), want.arrays[array].poaKwhM2);
      near(value(doc, "DC energy", array), want.arrays[array].dcKwh);
      near(value(doc, "Max cell temperature", array), want.arrays[array].tcellMax, 0.01);
    }
    near(value(doc, "DC energy", "inv-main"), want.inverterDcKwh);
    near(value(doc, "AC energy", "inv-main"), want.inverterAcKwh);
    expect(value(doc, "Clipped energy", "inv-main")).toBe(0);
    expect(existsSync(join(root, RESULTS, id, "report.md"))).toBe(true);

    // Clear sky on a 2 kW inverter: AC never exceeds the limit and the clipping equals the PVWatts curve above it.
    const small = reference("clear.csv");
    small.inverters[0].acPower = 2000;
    small.method = { transposition: "perez", iam: "ashrae" };
    const clipped = runId();
    expect(pv(["simulate-yield", "--project", await write(small), "--run-id", clipped]).code).toBe(0);
    const rows = series(clipped);
    expect(rows).toHaveLength(8760);
    const pdc0 = 2000 / 0.965;
    let clip = 0;
    for (const row of rows) {
      expect(row["inv-main_ac_kw"]).toBeLessThanOrEqual(2.0 + 1e-9);
      const dc = row["inv-main_dc_kw"] * 1000;
      const zeta = dc / pdc0;
      const unclipped = dc > 0 ? (0.965 / 0.9637) * (-0.0162 * zeta - 0.0059 / zeta + 0.9858) * dc : 0;
      expect(Math.abs(row["inv-main_clipped_kw"] * 1000 - Math.max(unclipped - 2000, 0))).toBeLessThan(0.01);
      clip += row["inv-main_clipped_kw"];
    }
    expect(clip).toBeGreaterThan(10);
    near(value(result(clipped), "Clipped energy", "inv-main"), clip, 0.001);
    // Monthly AC and DC energy in the site's local time, from the hourly series (night hours carry the month boundary).
    const month = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", month: "long" });
    const byMonth = new Map<string, [number, number]>();
    for (const row of rows) {
      const name = month.format(new Date(row.time_utc));
      const [ac, dc] = byMonth.get(name) ?? [0, 0];
      byMonth.set(name, [ac + row.ac_kw, dc + row["inv-main_dc_kw"]]);
    }
    expect(byMonth.size).toBe(12);
    for (const [name, [ac, dc]] of byMonth) {
      near(value(result(clipped), `AC energy in ${name}`, "pvp-roof-a"), ac, 0.002);
      near(value(result(clipped), `DC energy in ${name}`, "pvp-roof-a"), dc, 0.002);
    }
  });

  it("reads a PVGIS TMY JSON like the same year as CSV (REQ-DATA-0bd14a9e, REQ-FUNC-ebf53f3a)", async () => {
    const project = await write(reference("pvgis.json"));
    const checked = pv(["validate-site-data", "--project", project]);
    expect(checked.code, checked.stdout).toBe(0);
    expect(checked.json.weather).toMatchObject({ format: "pvgis-tmy", intervals: 8760, gaps: 0 });
    const id = runId();
    expect(pv(["simulate-yield", "--project", project, "--run-id", id]).code).toBe(0);
    near(value(result(id), "AC energy", "inv-main"), expected.overcast.inverterAcKwh);
  });

  it("leaves gap intervals out of the totals and marks the run incomplete (REQ-FUNC-ad7139bc)", async () => {
    const lines = readFileSync(join(root, "weather", "overcast.csv"), "utf8")
      .trim()
      .split("\n");
    const [gapA, gapB] = expected.gapRows as [number, number];
    const blank = expected.blankTempRow as number;
    const cells = (lines[blank + 1] as string).split(",");
    cells[4] = "";
    lines[blank + 1] = cells.join(",");
    const kept = lines.filter((_, at) => at !== gapA + 1 && at !== gapB + 1);
    await writeFile(join(root, "weather", "gaps.csv"), `${kept.join("\n")}\n`);
    const id = runId();
    const run = pv(["simulate-yield", "--project", await write(reference("gaps.csv")), "--run-id", id]);
    expect(run.code).toBe(3);
    const doc = result(id);
    expect(doc.status).toBe("incomplete");
    expect(doc.messages.join("\n")).toMatch(/2025-06-01T10:00:00Z to 2025-06-01T12:00:00Z: 2 intervals/);
    expect(doc.messages.join("\n")).toMatch(/2025-06-03T10:00:00Z to 2025-06-03T11:00:00Z: 1 interval /);
    near(value(doc, "AC energy", "inv-main"), expected.overcastGaps.inverterAcKwh);
    const rows = series(id);
    expect(rows[gapA]?.["inv-main_ac_kw"]).toBeNull();
    const complete = runId();
    expect(
      pv(["simulate-yield", "--project", await write(reference("overcast.csv")), "--run-id", complete]).code,
    ).toBe(0);
    const full = series(complete);
    const removed = [gapA, gapB, blank].reduce((sum, at) => sum + (full[at]?.["inv-main_ac_kw"] ?? 0), 0);
    expect(removed).toBeGreaterThan(1);
    const total = value(result(complete), "AC energy", "inv-main");
    expect(Math.abs(value(doc, "AC energy", "inv-main") - (total - removed))).toBeLessThan(0.002);
  });

  it("checks string and inverter limits from datasheet values, not-evaluated when one is missing (REQ-FUNC-bbc6f47c)", async () => {
    const long = reference("overcast.csv");
    long.arrays[0].modulesPerString = 11;
    long.inverters[0].maxDcCurrent = null;
    const id = runId();
    expect(pv(["simulate-yield", "--project", await write(long), "--run-id", id]).code).toBe(0);
    const doc = result(id);
    const voc = criterion(doc, "string-voc-max", "pva-south");
    expect(voc.verdict).toBe("fail");
    expect(voc.measured.value).toBeCloseTo(603.3, 1);
    expect(voc.limit).toEqual({ value: 600, unit: "V" });
    expect(criterion(doc, "input-isc-max", "pva-south")).toMatchObject({ verdict: "not-evaluated" });
    expect(criterion(doc, "input-isc-max", "pva-south").note).toMatch(/maxDcCurrent/);
    expect(doc.status).toBe("completed");
    const fits = reference("overcast.csv");
    fits.arrays[0].modulesPerString = 10;
    const ok = runId();
    expect(pv(["simulate-yield", "--project", await write(fits), "--run-id", ok]).code).toBe(0);
    const passed = criterion(result(ok), "string-voc-max", "pva-south");
    expect(passed.verdict).toBe("pass");
    expect(passed.measured.value).toBeCloseTo(548.5, 1);
    expect(criterion(result(ok), "input-isc-max", "pva-south").verdict).toBe("pass");

    const window = reference("overcast.csv");
    window.arrays[0].modulesPerString = 10;
    window.inverters[0].mpptMin = 420;
    window.inverters[0].mpptMax = 455;
    window.modules.push({ ...MODULE, id: "mod-b300", name: "Module B", isc: 9, imp: 8.5 });
    window.arrays[1].module = "mod-b300";
    window.arrays[1].input = 1;
    const narrow = runId();
    expect(pv(["simulate-yield", "--project", await write(window), "--run-id", narrow]).code).toBe(0);
    const doc2 = result(narrow);
    expect(criterion(doc2, "string-vmp-min", "pva-south")).toMatchObject({
      verdict: "fail",
      limit: { value: 420 },
    });
    // Vmp follows gammaPmax - alphaIsc = -0.388 %/K (not betaVoc): 415 V at the 39.06 °C hottest cell.
    expect(criterion(doc2, "string-vmp-min", "pva-south").measured.value).toBeCloseTo(392.37, 1);
    expect(criterion(doc2, "string-vmp-max", "pva-south")).toMatchObject({
      verdict: "fail",
      limit: { value: 455 },
    });
    expect(criterion(doc2, "string-vmp-max", "pva-south").measured.value).toBeCloseTo(479.41, 1);
    // 11.6 A of the south string and 9 A of the flat one, each at its own hottest cell temperature.
    for (const subject of ["pva-south", "pva-flat"])
      expect(criterion(doc2, "input-isc-max", subject)).toMatchObject({
        verdict: "fail",
        measured: { unit: "A" },
      });
    expect(criterion(doc2, "input-isc-max", "pva-south").measured.value).toBeCloseTo(20.77, 1);
    valid(narrow);
  });

  it("compares configurations on the same weather and refuses mixed weather (REQ-FUNC-19c2d658)", async () => {
    const a = reference("overcast.csv");
    const b = reference("overcast.csv");
    b.id = "pvp-roof-b";
    b.arrays[0].modulesPerString = 10;
    const [fileA, fileB] = [await write(a), await write(b)];
    const single = runId();
    expect(pv(["simulate-yield", "--project", fileB, "--run-id", single]).code).toBe(0);
    const id = runId();
    const run = pv(["compare-configurations", "--project", fileA, "--project", fileB, "--run-id", id]);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    const doc = result(id);
    expect(doc.summary.rows.map((row: Json) => row.subject)).toEqual(["pvp-roof-a", "pvp-roof-b"]);
    near(value(doc, "AC energy", "pvp-roof-b"), value(result(single), "AC energy", "pvp-roof-b"), 1e-9);
    expect(doc.files).toHaveLength(3);
    valid(id);
    const moved = reference("overcast.csv");
    moved.id = "pvp-roof-d";
    moved.site.altitude = 300;
    const elsewhere = pv(["compare-configurations", "--project", fileA, "--project", await write(moved)]);
    expect(elsewhere.code).toBe(2);
    expect(elsewhere.json.problems[0].message).toMatch(/same site/);
    const other = reference("clear.csv");
    other.id = "pvp-roof-c";
    const refused = pv(["compare-configurations", "--project", fileA, "--project", await write(other)]);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0].message).toMatch(/weather/);
  });

  it("matches PV with the model's loads, balances energy and stays incomplete for an unknown load (REQ-FUNC-9cd54312, REQ-FUNC-57c879b7)", async () => {
    const modelPath = join(root, "electrical-automation-model.json");
    const modelBefore = readFileSync(modelPath);
    expect("model" in checkModel(JSON.parse(modelBefore.toString()))).toBe(true);
    const project = reference("overcast.csv");
    project.loads = [
      { object: "lod-office", profile: Array(24).fill(0.5) },
      { object: "mot-p1", profile: { weekday: Array(24).fill(1), weekend: Array(24).fill(0) } },
    ];
    const id = runId();
    const run = pv(["match-load-profile", "--project", await write(project), "--run-id", id]);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    const doc = result(id);
    const stored = readFileSync(join(root, RESULTS, id, "result.json"));
    valid(id);
    expect(doc.model).toEqual({ path: "electrical-automation-model.json", sha256: sha256(modelBefore) });
    expect(doc.inputs.map((input: Json) => input.id)).toEqual(["lod-office", "mot-p1"]);
    for (const row of series(id)) {
      expect(Math.abs(row.load_kw - row.self_kw - row.import_kw)).toBeLessThan(1e-5);
      expect(Math.abs(row.ac_kw - row.self_kw - row.export_kw)).toBeLessThan(1e-5);
    }
    // 1 kW all year plus 1.2 kW on weekdays (2025 has 261 weekdays).
    near(value(doc, "Load energy", "pvp-roof-a"), 8760 + 1.2 * 24 * 261, 1e-6);
    expect(readFileSync(modelPath).equals(modelBefore)).toBe(true);

    // Freshness as VERA lists it: current, then stale after a load or the weather file changes.
    const listed = async () =>
      (await listResults(root, parseModel(readFileSync(modelPath, "utf8")))).find(
        (entry) => entry.runId === id,
      );
    expect(await listed()).toMatchObject({ freshness: "current" });
    const edited = structuredClone(MODEL);
    (edited.objects[0] as Json).properties = { activePower: { value: 3, unit: "kW", basis: "input" } };
    await writeFile(modelPath, `${JSON.stringify(edited, null, 2)}\n`);
    expect(await listed()).toMatchObject({ freshness: "stale", changed: ["lod-office"] });
    await writeFile(modelPath, modelBefore);
    const weather = join(root, "weather", "overcast.csv");
    const original = readFileSync(weather);
    await writeFile(weather, Buffer.concat([original, Buffer.from("\n")]));
    expect(await listed()).toMatchObject({ freshness: "stale", changed: ["weather/overcast.csv"] });
    await writeFile(weather, original);
    expect(readFileSync(join(root, RESULTS, id, "result.json")).equals(stored)).toBe(true);

    const unknown = structuredClone(MODEL);
    (unknown.objects[1] as Json).properties.ratedPower = { value: null, unit: "kW", basis: "input" };
    await writeFile(modelPath, `${JSON.stringify(unknown, null, 2)}\n`);
    const partial = runId();
    const incomplete = pv(["match-load-profile", "--project", await write(project), "--run-id", partial]);
    expect(incomplete.code).toBe(3);
    expect(result(partial).messages.join("\n")).toMatch(/mot-p1/);
    await writeFile(modelPath, modelBefore);
  });

  it("applies a load profile in the site's local time across daylight saving (REQ-FUNC-9cd54312)", async () => {
    const project = reference("overcast.csv");
    const noon = Array(24).fill(0);
    noon[12] = 1;
    project.loads = [{ object: "lod-office", profile: noon }];
    const id = runId();
    expect(pv(["match-load-profile", "--project", await write(project), "--run-id", id]).code).toBe(0);
    const rows = series(id);
    const at = (time: string) => rows.find((row) => row.time_utc === time)?.load_kw;
    // Local noon in Bucharest is 10:00 UTC in winter (UTC+2) and 09:00 UTC in summer (UTC+3).
    expect([at("2025-01-15T09:00:00Z"), at("2025-01-15T10:00:00Z")]).toEqual([0, 2]);
    expect([at("2025-07-15T09:00:00Z"), at("2025-07-15T10:00:00Z")]).toEqual([2, 0]);
  });

  it("renders a stored run and refuses a folder without a PV result (REQ-FUNC-0dec1c4d)", async () => {
    const id = runId();
    expect(
      pv(["simulate-yield", "--project", await write(reference("overcast.csv")), "--run-id", id]).code,
    ).toBe(0);
    const shown = pv(["report", "--run", `${RESULTS}/${id}`]);
    expect(shown.code).toBe(0);
    expect(shown.stdout).toContain("# Photovoltaic yield");
    expect(shown.stdout).toMatch(/preliminary/i);
    expect(shown.stdout).toContain("string-voc-max");
    await mkdir(join(root, RESULTS, "empty-run"), { recursive: true });
    expect(pv(["report", "--run", `${RESULTS}/empty-run`]).code).toBe(2);
  });

  it("refuses a run ID whose folder exists and leaves the first run unchanged (REQ-SEC-97c5b22b)", async () => {
    const id = runId();
    const project = await write(reference("overcast.csv"));
    expect(pv(["simulate-yield", "--project", project, "--run-id", id]).code).toBe(0);
    const before = readFileSync(join(root, RESULTS, id, "result.json"));
    const again = pv(["simulate-yield", "--project", project, "--run-id", id]);
    expect(again.code).toBe(2);
    expect(again.json.problems[0].message).toMatch(/exists/);
    expect(readFileSync(join(root, RESULTS, id, "result.json")).equals(before)).toBe(true);
  });
});
