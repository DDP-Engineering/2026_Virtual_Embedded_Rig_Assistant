// The lighting engine (spec REQ-DATA-affb2e6b "Method", "Result") against hand calculations fixed before the
// comparison: room index k = L W / (hm (L + W)); lumen method E = N Phi UF MF d / A; UF linear between two tabulated
// room indices; inverse-square cosine law E = I(g) cos(theta) / r^2. Tolerance 0.5 % unless stated otherwise (the
// integrated flux carries up to 0.5 %, so comparisons with the nominal 4320 lm use 1 %).
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import type { ElectricalModel } from "../../electrical-model/src/electrical-model-schema.js";
import { checkResult } from "../../electrical-model/src/results.js";
import type { IndustrialCatalog } from "../../industrial-catalog/src/industrial-catalog-schema.js";
import {
  analyzeLightingRun,
  directIlluminance,
  type LightingCandidate,
  type LightingInput,
  layoutCsv,
  repairLightingCall,
  roomIndex,
  utilisationFactorAt,
} from "./lighting.js";
import { readProjectDocument } from "./lighting-files.js";
import type { LightingProject, LightingReport } from "./lighting-project-schema.js";
import { type Photometry, parsePhotometry } from "./photometry.js";

const fixtures = new URL("../../../tests/fixtures/lighting-design/", import.meta.url);
const read = async (name: string) => (await readFile(new URL(name, fixtures))).toString("latin1");
const json = async <T>(name: string) => JSON.parse(await read(name)) as T;
const near = (actual: number | null | undefined, expected: number, share: number) => {
  expect(actual).not.toBeNull();
  expect(actual).not.toBeUndefined();
  expect(Math.abs((actual ?? Number.NaN) - expected)).toBeLessThanOrEqual(Math.abs(expected) * share + 1e-9);
};
const cosd = (deg: number) => Math.cos((deg * Math.PI) / 180);
const SHA = "a".repeat(64);

const model = await json<ElectricalModel>("model-office-a.json");
const baseProject = await json<LightingProject>("lgt-office-a.json");
const baseReport = await json<LightingReport>("rep-office-a.json");
const catalog = await json<IndustrialCatalog>("cat-lighting.json");
const panel = parsePhotometry("fict-panel.ldt", await read("fict-panel.ldt"));
const downlight = parsePhotometry("fict-downlight.ies", await read("fict-downlight.ies"));
const stamp = (name: string) => ({ name, path: `electrical-automation-photometry/${name}`, sha256: SHA });

function runFull(
  options: {
    project?: LightingProject;
    photometry?: Record<string, Photometry | null>;
    report?: LightingReport | null;
    evidenceSha256?: string | null;
    catalog?: IndustrialCatalog | null;
    scenarios?: string[];
    model?: ElectricalModel | null;
    extra?: Partial<LightingInput>;
    layout?: boolean;
  } = {},
) {
  const project = options.project ?? baseProject;
  const photometry = new Map(
    project.types.flatMap((type) => {
      const given = options.photometry?.[type.id];
      if (given === null) return [];
      const p = given ?? (type.photometry?.endsWith(".ies") ? downlight : panel);
      return [[type.id, { photometry: p, stamp: stamp(type.photometry ?? "none.ldt") }] as const];
    }),
  );
  const report = options.report ?? null;
  const currentModel = options.model === undefined ? model : options.model;
  return analyzeLightingRun({
    model: currentModel,
    modelPath: "electrical-automation-model.json",
    modelSha256: currentModel ? SHA : null,
    project,
    projectStamp: { id: project.id, path: `electrical-automation-lighting/${project.id}.json`, sha256: SHA },
    photometry,
    catalog: options.catalog ?? null,
    catalogStamp: options.catalog
      ? { id: options.catalog.id, version: options.catalog.version, sha256: SHA, path: "c.json" }
      : null,
    report: report
      ? {
          report,
          stamp: { id: report.id, path: `electrical-automation-lighting/${report.id}.json`, sha256: SHA },
          evidenceSha256: options.evidenceSha256 ?? null,
        }
      : null,
    request: {
      ...(options.scenarios ? { scenarios: options.scenarios } : {}),
      ...(options.layout ? { layout: true } : {}),
    },
    runId: "20261115-200000-abcd",
    now: "2026-11-15T20:00:00Z",
    ...options.extra,
  });
}
const run = (options: Parameters<typeof runFull>[0] = {}) => runFull(options).result;
type Result = ReturnType<typeof run>;
const value = (result: Result, name: string, subject?: string) =>
  result.intermediate.find(
    (entry) => entry.name === name && (subject === undefined || entry.subject === subject),
  )?.value;
const criterion = (result: Result, id: string, subject?: string) =>
  result.criteria.find((entry) => entry.id === id && (subject === undefined || entry.subject === subject));
const variant = (change: (project: LightingProject) => void) => {
  const copy = structuredClone(baseProject);
  change(copy);
  return copy;
};

describe("preliminary estimate", () => {
  it("gives k, the interpolated UF, the estimate and the luminaires needed for the fixture room (REQ-FUNC-ca72aaff)", () => {
    const result = run();
    const k = 48 / (2.05 * 14);
    near(roomIndex(8, 6, 2.05), k, 0.005);
    near(value(result, "roomIndex", "scn-work"), k, 0.005);
    const uf = 0.7 + ((k - 1.5) / 0.5) * 0.06;
    near(value(result, "utilisationFactor", "scn-work"), uf, 0.005);
    // 12 x 4317.3 lm x 0.7207 x 0.8 / 48 m^2 = 622.3 lx (hand calculation; 622.7 lx with the nominal 4320 lm).
    const expected = (12 * panel.luminaireFlux * uf * 0.8) / 48;
    near(value(result, "estimatedAverageIlluminance", "scn-work"), expected, 0.005);
    near(value(result, "estimatedAverageIlluminance", "scn-work"), (12 * 4320 * uf * 0.8) / 48, 0.01);
    near(value(result, "estimatedAverageIlluminance", "scn-cleaning"), expected * 0.5, 0.005);
    // 500 x 48 / (4317.3 x 0.7207 x 0.8) = 9.64: 10 luminaires.
    expect(value(result, "luminairesNeeded", "scn-work")).toBe(10);
    expect(result.preliminary).toBe(true);
    expect(result.method.title).toMatch(/preliminary/);
    expect(criterion(result, "estimated-average-illuminance", "scn-work")).toMatchObject({
      verdict: "pass",
      limit: { value: 500, unit: "lx" },
      note: expect.stringMatching(/lumen method with the cited UF.*not a photometric verification/),
    });
    near(value(result, "installedPower", "scn-work"), 12 * 36, 0.0001);
    near(value(result, "powerDensity", "scn-work"), (12 * 36) / 48, 0.0001);
    near(value(result, "roomArea", "lgt-office-a"), 48, 0.0001);
  });

  it("uses the nearest reflectance row and the end of the table, and computes the UF without a table (R4, N2)", () => {
    const entries = baseProject.utilisationFactors ?? [];
    const reflect = baseProject.reflectances;
    expect(utilisationFactorAt(entries, "typ-panel", reflect, 1.5)).toMatchObject({ value: 0.7 });
    expect(utilisationFactorAt(entries, "typ-panel", reflect, 1.75)).toMatchObject({ value: 0.73 });
    // k = 2.5 beyond the table: the UF at k = 2 (0.76), stated.
    expect(utilisationFactorAt(entries, "typ-panel", reflect, 2.5)).toMatchObject({
      value: 0.76,
      notes: [expect.stringMatching(/outside the tabulated room indices.*k = 2 is used/)],
    });
    expect(utilisationFactorAt(entries, "typ-panel", { ...reflect, floor: 0.3 }, 1.5)).toMatchObject({
      value: 0.7,
      notes: [expect.stringMatching(/nearest to the room's 0.7\/0.5\/0.3/)],
    });
    const other = run({ project: variant((p) => (p.reflectances.floor = 0.3)) });
    expect(criterion(other, "estimated-average-illuminance", "scn-work")?.verdict).toBe("pass");
    expect(other.assumptions.join("\n")).toMatch(/nearest to the room's/);
    // No UF table: direct component + inter-reflected component by flux transfer, labelled so.
    const none = run({ project: variant((p) => delete p.utilisationFactors) });
    const estimate = value(none, "estimatedAverageIlluminance", "scn-work") ?? 0;
    near(
      estimate,
      (value(none, "directIlluminanceAverage", "scn-work") ?? 0) +
        (value(none, "indirectIlluminance", "scn-work") ?? 0),
      1e-6,
    );
    expect(criterion(none, "estimated-average-illuminance", "scn-work")?.note).toMatch(/flux transfer/);
    // Heights within 10 % of hm: their mean; further apart: the computed estimate.
    const close = run({ project: variant((p) => ((p.luminaires[0] as { z: number }).z = 2.75)) });
    expect(close.assumptions.join("\n")).toMatch(/mounting heights within 0.05 m/);
    const far = run({ project: variant((p) => ((p.luminaires[0] as { z: number }).z = 2.2)) });
    expect(criterion(far, "estimated-average-illuminance", "scn-work")?.note).toMatch(
      /cited UF not used: the mounting heights differ/,
    );
  });

  it("gives the same estimate for the room entered in millimetres (REQ-FUNC-ca72aaff, REQ-FUNC-dafae3f1)", () => {
    const mm = variant((p) => {
      p.lengthUnit = "mm";
      p.room = { length: 8000, width: 6000, height: 3000 };
      p.plane = { height: 750, border: 500, spacing: 250 };
      for (const l of p.luminaires) Object.assign(l, { x: l.x * 1000, y: l.y * 1000, z: l.z * 1000 });
    });
    const a = run();
    const b = run({ project: mm });
    for (const name of ["estimatedAverageIlluminance", "directIlluminanceAverage", "indirectIlluminance"])
      near(value(b, name, "scn-work"), value(a, name, "scn-work") ?? 0, 1e-9);
  });

  it("estimates the uniformity, wall and ceiling illuminance, cylindrical illuminance and Ra (N2, N5, R12)", () => {
    const result = run({
      project: variant((p) => {
        Object.assign(p.requirements[0] as object, {
          wallsMin: 50,
          ceilingMin: 30,
          cylindricalMin: 150,
          raMin: 80,
        });
      }),
    });
    const u0 = value(result, "estimatedUniformity", "scn-work") ?? 0;
    // U0 = (Emin direct + E indirect) / (E avg direct + E indirect).
    const indirect = value(result, "indirectIlluminance", "scn-work") ?? 0;
    near(
      u0,
      ((value(result, "directIlluminanceMin", "scn-work") ?? 0) + indirect) /
        ((value(result, "directIlluminanceAverage", "scn-work") ?? 0) + indirect),
      1e-4,
    );
    expect(criterion(result, "estimated-uniformity", "scn-work")?.verdict).toBe(u0 >= 0.6 ? "pass" : "fail");
    for (const id of ["estimated-walls", "estimated-ceiling", "estimated-cylindrical"])
      expect(criterion(result, id, "scn-work")?.verdict).toMatch(/pass|fail/);
    // The fixture panel's EULUMDAT CRI field is 80.
    expect(criterion(result, "colour-rendering", "scn-work")).toMatchObject({
      verdict: "pass",
      measured: { value: 80 },
    });
  });

  it("gives horizontal, vertical and cylindrical values at calculation points (N5)", () => {
    const result = run({
      project: variant((p) => {
        p.points = [
          { id: "pnt-desk", kind: "horizontal", x: 1, y: 1, z: 0.75 },
          { id: "pnt-board", kind: "vertical", x: 0.1, y: 3, z: 1.2, azimuth: 0 },
          { id: "pnt-face", kind: "cylindrical", x: 4, y: 3, z: 1.2 },
        ];
      }),
      scenarios: ["scn-work"],
    });
    for (const [name, id] of [
      ["horizontalIlluminance scn-work", "pnt-desk"],
      ["verticalIlluminance scn-work", "pnt-board"],
      ["cylindricalIlluminance scn-work", "pnt-face"],
    ] as const)
      expect(value(result, name, id)).toBeGreaterThan(0);
    // Under lum-1: the direct value plus the inter-reflected plane average is above the direct value alone.
    expect(value(result, "horizontalIlluminance scn-work", "pnt-desk") ?? 0).toBeGreaterThan(
      directIlluminance(panel, { x: 1, y: 1, z: 2.8, rotation: 0, tilt: 0 }, { x: 1, y: 1, z: 0.75 }) * 0.8,
    );
  });

  it("rates glare by CIE 117 at assumed or given observers (N13)", () => {
    const assumed = run({ scenarios: ["scn-work"] });
    expect(criterion(assumed, "estimated-glare-ugr", "scn-work")?.measured?.value).toBeGreaterThan(10);
    expect(assumed.assumptions.join("\n")).toMatch(/UGR observers at the middle of each wall/);
    const given = run({
      project: variant((p) => (p.observers = [{ id: "obs-desk", x: 4, y: 0.5, z: 1.2, azimuth: 90 }])),
      scenarios: ["scn-work"],
    });
    expect(value(given, "ugr scn-work", "obs-desk")).toBeGreaterThan(0);
    expect(value(given, "ugr scn-work", "obs-west")).toBeUndefined();
  });

  it("gives LENI with the published defaults and checks a limit (N7)", () => {
    // 12 x 36 W = 432 W over 48 m^2: (1080 + 48) / 48 = 23.5 kWh/m^2 a (see lighting-physics.test.ts).
    const result = run({ project: variant((p) => (p.energy = { leniMax: 20 })) });
    near(value(result, "leni", "lgt-office-a"), 23.5, 1e-6);
    expect(criterion(result, "leni", "lgt-office-a")?.verdict).toBe("fail");
    expect(result.assumptions.join("\n")).toMatch(/tD 2250 h, tN 250 h, FO 1/);
  });
});

describe("direct component", () => {
  const above = { x: 4, y: 3, z: 2.75, rotation: 0, tilt: 0 };
  it("follows the inverse-square cosine law below and beside a luminaire (REQ-FUNC-b78b7b15)", () => {
    near(directIlluminance(downlight, above, { x: 4, y: 3, z: 0.75 }), 1000 / 4, 0.005);
    // r^2 = 1 + 4, cos(g) = cos(theta) = 2 / sqrt(5): E = 1000 cos^2 / r^2 = 160 lx.
    near(directIlluminance(downlight, above, { x: 5, y: 3, z: 0.75 }), 160, 0.005);
    expect(directIlluminance(downlight, above, { x: 4, y: 3, z: 2.9 })).toBe(0);
  });

  it("turns C0 from +x toward +y (REQ-FUNC-b78b7b15)", () => {
    // Bilateral IES with I = 1000 cos(g) (1 + 0.5 cos C): the C0 side is three times the C180 side.
    const horizontal = Array.from({ length: 13 }, (_, i) => i * 15);
    const vertical = Array.from({ length: 19 }, (_, i) => i * 5);
    const ies = [
      "IESNA:LM-63-2002",
      "TILT=NONE",
      `1 -1 1 ${vertical.length} ${horizontal.length} 1 2 0.2 0.2 0.05`,
      "1 1 30",
      vertical.join(" "),
      horizontal.join(" "),
      ...horizontal.map((h) =>
        vertical.map((v) => (1000 * cosd(v) * (1 + 0.5 * cosd(h))).toFixed(3)).join(" "),
      ),
    ].join(String.fromCharCode(10));
    const p = parsePhotometry("b.ies", ies);
    const point = { x: 4, y: 4, z: 0.75 }; // +y of the luminaire
    near(
      directIlluminance(p, { ...above, rotation: 90 }, point) /
        directIlluminance(p, { ...above, rotation: -90 }, point),
      3,
      0.005,
    );
  });

  it("turns the distribution with rotation and tips it with tilt (REQ-FUNC-b78b7b15)", () => {
    const point = { x: 5, y: 3, z: 0.75 };
    const g = (Math.atan2(1, 2) * 180) / Math.PI;
    const ratio = (1 + 0.3 * cosd(0)) / (1 + 0.3 * cosd(180));
    const c0 = directIlluminance(panel, above, point);
    near(c0 / directIlluminance(panel, { ...above, rotation: 90 }, point), ratio, 0.005);
    near(c0, ((900 / Math.PI) * cosd(g) * 1.3 * 4.8 * cosd(g)) / 5, 0.005);
    expect(directIlluminance(downlight, { ...above, tilt: 180 }, point)).toBe(0);
    near(directIlluminance(downlight, { ...above, tilt: g }, point), (1000 * (2 / Math.sqrt(5))) / 5, 0.005);
  });

  it("reports the grid values as the direct component and coarsens a grid over 10000 points (REQ-FUNC-b78b7b15, R5)", () => {
    const result = run();
    expect(value(result, "gridPoints", "scn-work")).toBe(28 * 20);
    const min = value(result, "directIlluminanceMin", "scn-work") ?? 0;
    const avg = value(result, "directIlluminanceAverage", "scn-work") ?? 0;
    expect(min).toBeLessThan(avg);
    // Independent oracle: a Python midpoint sum of the analytic panel distribution on a 0.05 m grid of the same inner
    // area gives 725.53 lx before MF, 580.42 lx with MF 0.8 (scratch script, 2026-11-15); tolerance 1 %.
    near(avg, 580.42, 0.01);
    expect(result.limits.join(" ")).toMatch(/direct component/i);
    // 0.05 m spacing over 7 x 5 m is 140 x 100 = 14000 points: coarsened, stated, not refused.
    const fine = run({ project: variant((p) => (p.plane.spacing = 0.05)) });
    expect(value(fine, "gridPoints", "scn-work")).toBeLessThanOrEqual(10000);
    expect(fine.assumptions.join("\n")).toMatch(/instead of 0.05 m: the grid holds at most 10000 points/);
    // No spacing: EN 12464-1, d = 7 m, p = 0.779 m: 9 x 7 points.
    const standard = run({ project: variant((p) => delete p.plane.spacing) });
    expect(value(standard, "gridPoints", "scn-work")).toBe(63);
  });
});

describe("summary and verdicts", () => {
  it("puts one summary row per scenario first and has no engine verdicts at the preliminary level (R9, REQ-FUNC-e087cb4d)", () => {
    const result = run();
    expect(result.summary?.columns[0]).toBe("Em required (lx)");
    expect(result.summary?.rows.map((row) => row.subject)).toEqual(["scn-work", "scn-cleaning"]);
    expect(result.summary?.rows[0]?.cells.slice(0, 2)).toEqual(["500", "622"]);
    for (const id of ["maintained-illuminance", "uniformity", "glare-ugr"])
      expect(criterion(result, id)).toBeUndefined();
    expect(result.assumptions.filter((text) => /interpolated linearly/.test(text))).toHaveLength(1);
    expect("result" in checkResult(result, result.runId)).toBe(true);
  });
});

describe("diagnostics", () => {
  it("fails the geometry of a room of 8000 x 6 m and blocks the run (REQ-FUNC-dafae3f1)", () => {
    const result = run({ project: variant((p) => (p.room.length = 8000)) });
    expect(criterion(result, "geometry", "lgt-office-a")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(/length unit/),
    });
    expect(result.status).toBe("blocked");
    expect(value(result, "estimatedAverageIlluminance")).toBeUndefined();
  });

  it("fails misplaced luminaires and goes on with the positions as given (REQ-FUNC-dafae3f1)", () => {
    const result = run({
      project: variant((p) => {
        Object.assign(p.luminaires[0] as object, { z: 3.2 });
        Object.assign(p.luminaires[1] as object, { z: 0.7 });
        Object.assign(p.luminaires[2] as object, { x: 9 });
      }),
    });
    for (const id of ["lum-1", "lum-2", "lum-3"])
      expect(criterion(result, "placement", id)?.verdict).toBe("fail");
    expect(criterion(result, "placement", "lum-4")).toBeUndefined();
    expect(value(result, "estimatedAverageIlluminance", "scn-work")).toBeGreaterThan(0);
    expect(result.status).not.toBe("blocked");
  });

  it("keeps a run with long sources and 60 misplaced luminaires a valid result (REQ-FUNC-dafae3f1, REQ-DATA-affb2e6b)", () => {
    const long = variant((p) => {
      p.maintenanceFactor.source = "M".repeat(900);
      (p.requirements[0] as { source: string }).source = "R".repeat(900);
      p.luminaires = Array.from({ length: 60 }, (_, i) => ({
        id: `lum-${i + 1}`,
        type: "typ-panel",
        x: 1 + (i % 6),
        y: 1 + Math.floor(i / 12),
        z: 2800,
        rotation: 0,
        tilt: 0,
      }));
    });
    const result = run({ project: long });
    expect("result" in checkResult(result, result.runId)).toBe(true);
    expect(result.criteria.filter((entry) => entry.id === "placement")).toHaveLength(21);
    expect(criterion(result, "placement", "lgt-office-a")?.note).toMatch(/^40 more luminaires fail/);
  });

  it("names a luminaire tilted upwards as giving almost no direct light (REQ-FUNC-dafae3f1)", () => {
    const result = run({ project: variant((p) => ((p.luminaires[4] as { tilt: number }).tilt = 180)) });
    expect(result.messages.join("\n")).toMatch(/lum-5.*almost no direct light.*tilt/);
  });

  it("warns about a light output ratio above 1.05 and calculates on with the candela table (R3)", () => {
    const ies = [
      "IESNA:LM-63-2002",
      "TILT=NONE",
      "1 1000 1 3 1 1 2 30 30 1",
      "1 1 30",
      "0 45 90",
      "0",
      "1000 707.1 0",
    ].join("\n");
    const wrong = parsePhotometry("w.ies", ies);
    const result = run({ photometry: { "typ-panel": wrong } });
    expect(criterion(result, "photometry", "typ-panel")).toMatchObject({
      verdict: "unknown",
      note: expect.stringMatching(/light output ratio.*calculated with the candela table/),
    });
    expect(result.messages.join("\n")).toMatch(/Warning, fict-panel.ldt: the light output ratio/);
    expect(result.messages.join("\n")).toMatch(/w\.ies.*30 m.*units/);
    expect(value(result, "estimatedAverageIlluminance", "scn-work")).toBeGreaterThan(0);
    expect(result.status).not.toBe("blocked");
    expect(criterion(run(), "photometry", "typ-panel")?.verdict).toBe("pass");
    const lorl = run({ photometry: { "typ-panel": { ...panel, declaredLightOutputRatio: 0.5 } } });
    expect(criterion(lorl, "photometry", "typ-panel")?.note).toMatch(
      /differs by more than 5 % from lamp flux x LORL/,
    );
  });

  it("stands in a Lambertian distribution for a type without a photometry file but with a flux (R7)", () => {
    const project = variant((p) => {
      p.types = [{ id: "typ-panel", flux: 4320, watts: 36 }];
      delete p.utilisationFactors;
    });
    const result = run({ project, photometry: { "typ-panel": null } });
    expect(criterion(result, "photometry", "typ-panel")).toMatchObject({
      verdict: "unknown",
      note: expect.stringMatching(/Lambertian stand-in of 4320 lm/),
    });
    expect(value(result, "estimatedAverageIlluminance", "scn-work")).toBeGreaterThan(0);
    const none = run({
      project: variant((p) => (p.types = [{ id: "typ-panel" }])),
      photometry: { "typ-panel": null },
    });
    expect(none.status).toBe("blocked");
    expect(none.messages.join(" ")).toMatch(/no photometry file and no flux/);
  });
});

describe("lighting loads of the model (R11, N6)", () => {
  it("passes a load whose activePower matches N x W and proposes the change when it does not", () => {
    // 12 x 36 W = 432 W; the fixture load says 0.432 kW.
    const ok = runFull();
    expect(criterion(ok.result, "load-power", "lod-l1")).toMatchObject({
      verdict: "pass",
      measured: { value: 432, unit: "W" },
    });
    expect(ok.modelChanges).toEqual([]);
    const more = variant((p) => {
      p.luminaires = [...p.luminaires, ...p.luminaires.map((l) => ({ ...l, id: `${l.id}-b`, y: l.y + 0.5 }))];
    });
    const run24 = runFull({ project: more });
    expect(criterion(run24.result, "load-power", "lod-l1")).toMatchObject({
      verdict: "fail",
      limit: { value: 864, unit: "W" },
    });
    expect(run24.modelChanges).toEqual([
      expect.objectContaining({
        op: "update-object",
        id: "lod-l1",
        properties: { activePower: expect.objectContaining({ value: 0.864, unit: "kW" }) },
      }),
    ]);
    expect(run24.result.messages.join(" ")).toMatch(
      /electrical_model_change with 1 operation.*after the user's approval/,
    );
  });

  it("reports a type naming a socket or missing load as a failed criterion, never a refusal", () => {
    const socket = run({ project: variant((p) => ((p.types[0] as { load?: string }).load = "lod-s1")) });
    expect(criterion(socket, "load-power", "typ-panel")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(/not a lighting load/),
    });
    const missing = run({ project: variant((p) => ((p.types[0] as { load?: string }).load = "lod-zz")) });
    expect(criterion(missing, "load-power", "typ-panel")?.note).toMatch(/not in the electrical model/);
    expect(missing.inputs.map((entry) => entry.id)).toEqual(["prj-office-a"]);
  });

  it("runs without an electrical model (R8)", () => {
    const result = run({ model: null });
    expect(result.model).toBeNull();
    expect(result.inputs).toEqual([]);
    expect("result" in checkResult(result, result.runId)).toBe(true);
    expect(result.messages.join(" ")).toMatch(/No electrical model/);
  });
});

describe("layout (N3)", () => {
  it("proposes a regular layout for a project without luminaires and calculates with it", () => {
    const empty = variant((p) => {
      p.luminaires = [];
      p.scenarios = [{ id: "scn-work", title: "Work", requirement: "req-office" }];
    });
    const proposal = runFull({ project: empty });
    expect(proposal.proposedLayout).toBe(true);
    const count = proposal.layout.length;
    expect(value(proposal.result, "luminaireCount", "scn-work")).toBe(count);
    expect(value(proposal.result, "estimatedAverageIlluminance", "scn-work") ?? 0).toBeGreaterThanOrEqual(
      500,
    );
    expect(proposal.result.assumptions.join("\n")).toMatch(
      /Proposed layout: \d+ x \d+ = \d+ luminaires of typ-panel/,
    );
    const csv = layoutCsv(proposal.layout, empty.types);
    expect(csv.split("\n")[0]).toBe("id,type,photometry,x_m,y_m,z_m,rotation_deg,tilt_deg");
    expect(csv.trimEnd().split("\n")).toHaveLength(count + 1);
    // A type's mounting height places the proposed layout below the ceiling.
    const hung = runFull({
      project: variant((p) => {
        p.luminaires = [];
        for (const type of p.types) type.mountingHeight = 2.5;
      }),
    });
    expect(new Set(hung.layout.map((entry) => entry.z))).toEqual(new Set([2.5]));
    // With luminaires, layout true proposes without replacing them.
    const asked = runFull({ layout: true });
    expect(asked.proposedLayout).toBe(false);
    expect(value(asked.result, "proposedLuminaires", "lgt-office-a")).toBeGreaterThan(0);
  });
});

describe("emergency profile (N4)", () => {
  it("checks an escape route, the open area and a high-risk area on the direct component at floor level", () => {
    const project = variant((p) => {
      p.profile = "emergency";
      p.requirements = [];
      p.scenarios = [{ id: "scn-em", title: "Emergency" }];
      p.luminaires = [
        { id: "lum-e1", type: "typ-dl", x: 2, y: 3, z: 3, rotation: 0, tilt: 0 },
        { id: "lum-e2", type: "typ-dl", x: 6, y: 3, z: 3, rotation: 0, tilt: 0 },
      ];
      p.types = [{ id: "typ-dl", photometry: "fict-downlight.ies", emergencyFactor: 0.1 }];
      p.emergency = {
        routes: [
          {
            id: "rte-1",
            points: [
              [1, 3],
              [7, 3],
            ],
          },
        ],
        areas: [{ id: "har-1", x0: 1.5, y0: 2.5, x1: 2.5, y1: 3.5, maintainedIlluminance: 500 }],
        openArea: true,
      };
    });
    const result = run({ project });
    // Under lum-e1 at the floor: 1000 cd x 0.1 x MF 0.8 / 3^2 = 8.9 lx; the route ends at x = 1, 1 m beside a
    // luminaire 3 m up: I = 1000 cos g with cos g = 3 / sqrt(10), E = 80 x (3/sqrt(10))^2 / 10 = 7.2 lx.
    expect(criterion(result, "emergency-route", "rte-1")).toMatchObject({
      verdict: "pass",
      limit: { value: 1, unit: "lx" },
    });
    // High-risk area: required max(10 % of 500, 15) = 50 lx, far above 8.9 lx.
    expect(criterion(result, "emergency-high-risk", "har-1")).toMatchObject({
      verdict: "fail",
      limit: { value: 50 },
    });
    expect(criterion(result, "emergency-open-area", "lgt-office-a")?.verdict).toMatch(/pass|fail/);
    expect(result.assumptions.join("\n")).toMatch(/routeMin 1, bandMin 0.5, openAreaMin 0.5, ratioMax 40/);
    // Scenario dimming does not reach the emergency check; the message names emergencyFactor.
    const dimmed = run({
      project: { ...project, scenarios: [{ id: "scn-em", title: "Battery", dimming: 0.1 }] },
    });
    expect(dimmed.messages.join(" ")).toMatch(/emergencyFactor/);
    expect(result.summary?.columns[0]).toBe("Check");
    expect(result.method.title).toMatch(/emergency/);
    expect(criterion(run({ project: variant((p) => (p.profile = "exterior")) }), "profile")?.verdict).toBe(
      "not-evaluated",
    );
  });
});

describe("requirement table (N12)", () => {
  it("fills a requirement's missing values from the referenced row", () => {
    const project = variant((p) => {
      p.requirements = [{ id: "req-office", title: "Office", ref: "R-1", source: "row of the user's table" }];
    });
    const result = run({
      project,
      extra: {
        requirementTable: {
          table: {
            kind: "vera-lighting-requirements",
            format: 1,
            id: "rqt-office",
            title: "User table",
            source: "typed by the engineer (fictional values)",
            rows: [{ ref: "R-1", title: "Writing", maintainedIlluminance: 750, uniformityMin: 0.6 }],
          },
          stamp: { id: "rqt-office", path: "electrical-automation-lighting/rqt-office.json", sha256: SHA },
        },
      },
    });
    expect(criterion(result, "estimated-average-illuminance", "scn-work")).toMatchObject({
      verdict: "fail",
      limit: { value: 750 },
    });
    expect(result.assumptions.join("\n")).toMatch(
      /from row R-1 \(Writing\) of rqt-office: maintainedIlluminance 750, uniformityMin 0.6/,
    );
  });
});

describe("catalog (REQ-FUNC-50fa2fc0, N8)", () => {
  const withItem = (change: (item: IndustrialCatalog["items"][number]) => void) => {
    const copy = structuredClone(catalog);
    change(copy.items[0] as IndustrialCatalog["items"][number]);
    return copy;
  };
  it("checks the item's category, photometry attribute, flux and power; a missing item is unknown, never a refusal", () => {
    const ok = run({ catalog });
    expect(criterion(ok, "catalog", "typ-panel")?.verdict).toBe("pass");
    expect(ok.catalog).toEqual({ id: "cat-lighting", version: "2026-11-15.1" });
    expect(criterion(run(), "catalog", "typ-panel")?.verdict).toBe("not-evaluated");
    const flux = run({
      catalog: withItem((item) => ((item.parameters[0] as { value: number }).value = 4320000)),
    });
    expect(criterion(flux, "catalog", "typ-panel")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(/luminousFlux/),
    });
    // R14: the attribute is compared without case.
    expect(
      criterion(
        run({ catalog: withItem((item) => (item.attributes = { photometry: "FICT-PANEL.LDT" })) }),
        "catalog",
        "typ-panel",
      )?.verdict,
    ).toBe("pass");
    expect(
      criterion(
        run({ catalog: withItem((item) => (item.attributes = { photometry: "other.ldt" })) }),
        "catalog",
        "typ-panel",
      )?.verdict,
    ).toBe("fail");
    const extracted = run({
      catalog: withItem((item) => ((item.parameters[1] as { status: string }).status = "extracted")),
    });
    expect(criterion(extracted, "catalog", "typ-panel")?.verdict).toBe("unknown");
    const missing = run({ catalog: withItem((item) => (item.orderCode = "FICT-OTHER")) });
    expect(criterion(missing, "catalog", "typ-panel")).toMatchObject({
      verdict: "unknown",
      note: expect.stringMatching(/not in the catalog/),
    });
    const family = structuredClone(catalog);
    (family.families[0] as { category: string }).category = "socket";
    expect(criterion(run({ catalog: family }), "catalog", "typ-panel")?.note).toMatch(/not luminaire/);
  });

  it("ranks candidate luminaires by installed power for the room", () => {
    const candidates: LightingCandidate[] = [
      {
        id: "itm-big",
        orderCode: "BIG-80",
        manufacturer: "Fictional",
        photometry: null,
        flux: 8000,
        watts: 80,
      },
      {
        id: "itm-panel",
        orderCode: "FICT-P40",
        manufacturer: "Fictional",
        photometry: panel,
        flux: panel.luminaireFlux,
        watts: 36,
      },
      {
        id: "itm-dim",
        orderCode: "DIM-1",
        manufacturer: "Fictional",
        photometry: null,
        flux: null,
        watts: 10,
      },
    ];
    const result = run({ extra: { candidates } });
    expect(result.summary?.columns[0]).toBe("Order code");
    const rows = result.summary?.rows ?? [];
    expect(rows.map((row) => row.subject)).toEqual(["itm-panel", "itm-big", "itm-dim"]);
    expect(rows[2]?.cells[4]).toBe("-");
    // Each candidate's layout reaches 500 lx: installed power = luminaires x W.
    const count = value(result, "candidateLuminaires", "itm-panel") ?? 0;
    expect(value(result, "candidatePower", "itm-panel")).toBe(count * 36);
  });
});

describe("verification (REQ-FUNC-addd6a2f)", () => {
  it("maps the fictional record's values and stays preliminary", () => {
    const result = run({ report: baseReport, scenarios: ["scn-work"] });
    expect(result.method.title).toMatch(/verification/);
    expect(criterion(result, "report-match", "scn-work")?.verdict).toBe("pass");
    expect(criterion(result, "maintained-illuminance", "scn-work")).toMatchObject({
      verdict: "pass",
      measured: { value: 640, unit: "lx" },
      limit: { value: 500, unit: "lx" },
    });
    expect(criterion(result, "uniformity", "scn-work")).toMatchObject({
      verdict: "pass",
      measured: { value: 0.67, unit: "1" },
    });
    expect(criterion(result, "glare-ugr", "scn-work")).toMatchObject({
      verdict: "not-evaluated",
      note: expect.stringMatching(/no UGR/),
    });
    expect(criterion(result, "report-consistency", "scn-work")?.verdict).toBe("pass");
    expect(result.preliminary).toBe(true);
    expect(result.messages.join("\n")).toMatch(/fictional/);
    expect(result.conditions.engine).toEqual({ text: "DIALux evo fictional" });
  });

  it("fails report-match on another room, maintenance factor, luminaire count, file or dimming (R13)", () => {
    for (const change of [
      (r: LightingReport) => ((r.room as { length: number }).length = 8.5),
      (r: LightingReport) => (r.maintenanceFactor = 0.7),
      (r: LightingReport) => ((r.surfaces[0] as { luminaires: number }).luminaires = 11),
      (r: LightingReport) => (((r.photometry ?? [])[0] as { file: string }).file = "other.ldt"),
      (r: LightingReport) => ((r.surfaces[0] as { dimming: number }).dimming = 0.5),
      (r: LightingReport) => (r.project = "lgt-other"),
    ]) {
      const report = structuredClone(baseReport);
      change(report);
      const result = run({ report, scenarios: ["scn-work"] });
      expect(criterion(result, "report-match", "scn-work")?.verdict).toBe("fail");
      expect(criterion(result, "maintained-illuminance", "scn-work")?.verdict).toBe("unknown");
    }
    // The cleaning scenario is dimmed to 0.5: a surface without dimming does not match it.
    const dimmed = structuredClone(baseReport);
    (dimmed.surfaces[0] as { scenario: string }).scenario = "scn-cleaning";
    const result = run({ report: dimmed, scenarios: ["scn-cleaning"] });
    expect(criterion(result, "report-match", "scn-cleaning")?.note).toMatch(
      /dimmed to 0.5, the surface states no dimming/,
    );
    const missing = run({ report: baseReport });
    expect(criterion(missing, "report-match", "scn-cleaning")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(/no surface/),
    });
    // Values a record does not hold are not compared and named.
    const sparse = structuredClone(baseReport);
    delete sparse.room;
    delete sparse.maintenanceFactor;
    const partial = run({ report: sparse, scenarios: ["scn-work"] });
    expect(criterion(partial, "report-match", "scn-work")).toMatchObject({
      verdict: "pass",
      note: expect.stringMatching(/not compared: room size, maintenance factor/),
    });
  });

  it("is not preliminary only for an engine record with a verified evidence file", () => {
    const report: LightingReport = {
      ...structuredClone(baseReport),
      origin: "engine",
      evidence: { path: "electrical-automation-lighting/office-a.pdf", sha256: "b".repeat(64) },
    };
    (report.surfaces[0] as { ugr: number | null }).ugr = 18.2;
    const verified = run({ report, evidenceSha256: "b".repeat(64), scenarios: ["scn-work"] });
    expect(verified.preliminary).toBe(false);
    expect(criterion(verified, "glare-ugr", "scn-work")).toMatchObject({
      verdict: "pass",
      measured: { value: 18.2, unit: "1" },
    });
    const wrong = run({ report, evidenceSha256: "c".repeat(64), scenarios: ["scn-work"] });
    expect(criterion(wrong, "report-match", "scn-work")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(/sha256/),
    });
    expect(wrong.preliminary).toBe(true);
  });

  it("fails report-consistency when the engine average is below VERA's direct component", () => {
    const report = structuredClone(baseReport);
    Object.assign(report.surfaces[0] as object, { average: 100, minimum: 50, maximum: 150, uniformity: 0.5 });
    const result = run({ report, scenarios: ["scn-work"] });
    expect(criterion(result, "report-consistency", "scn-work")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(/below .*direct component/),
    });
    expect(criterion(result, "maintained-illuminance", "scn-work")?.verdict).toBe("fail");
  });
});

describe("request (R6)", () => {
  it("reads a loose call: aliases, level synonyms, one scenario as text, unknown keys listed as ignored", () => {
    expect(
      repairLightingCall({
        projectId: "lgt-office-a.json",
        level: "Verify",
        scenario: "scn-work",
        colour: "red",
      }),
    ).toEqual({
      project: "lgt-office-a",
      level: "verification",
      scenarios: ["scn-work"],
      ignored: ["colour"],
    });
    expect(repairLightingCall(undefined)).toEqual({});
    const result = run({ extra: { request: { ignored: ["colour"] } } });
    expect(result.messages.join(" ")).toMatch(/ignored: colour/);
  });

  it("reads a minimal project end to end (R6)", () => {
    const doc = readProjectDocument(
      {
        room: { length: 6, width: 4, height: 3 },
        luminaires: [{ x: 3, y: 2, photometry: "fict-panel.ldt" }],
      },
      "lgt-min",
    );
    if ("problems" in doc) throw Error("not read");
    const result = run({
      project: doc.value,
      photometry: { "fict-panel": panel },
      model: null,
      extra: { reading: doc },
    });
    expect(result.status).not.toBe("blocked");
    expect(value(result, "estimatedAverageIlluminance", "scn-all")).toBeGreaterThan(0);
    expect(result.assumptions.join("\n")).toMatch(/Maintenance factor 0.8[\s\S]*EN 12464-1/);
  });
});
