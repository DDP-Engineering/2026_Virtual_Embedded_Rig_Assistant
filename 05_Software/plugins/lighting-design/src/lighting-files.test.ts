// Lighting project, report record and requirement table format 1 read tolerantly (spec REQ-DATA-affb2e6b "Files"):
// the fictional fixtures read unchanged; loose documents take stated defaults, aliases, slugs and resolved references;
// only a document of another kind or a project without a room is refused; reads stay in the workbench.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readReportText } from "../../electrical-model/src/lighting-report-text.js";
import {
  hashEvidenceFile,
  listLightingDocuments,
  parseLightingProject,
  parseLightingReport,
  parseRequirementTable,
  readLightingProject,
  readLightingReport,
  readPhotometryFile,
  readProjectDocument,
} from "./lighting-files.js";

const fixtures = new URL("../../../tests/fixtures/lighting-design/", import.meta.url);
const text = async (name: string) => (await readFile(new URL(name, fixtures))).toString("utf8");
const project = async () => JSON.parse(await text("lgt-office-a.json"));
const report = async () => JSON.parse(await text("rep-office-a.json"));
const parse = (value: unknown) => parseLightingProject(JSON.stringify(value), "lgt-office-a");

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-lighting-files-"));
  await mkdir(join(root, "electrical-automation-lighting"));
  await mkdir(join(root, "electrical-automation-photometry"));
});
afterEach(async () => rm(root, { recursive: true, force: true }));

describe("lighting project (R6)", () => {
  it("reads the fictional fixture unchanged, with no default taken (REQ-DATA-affb2e6b)", async () => {
    const read = parse(await project());
    expect(read.value.origin).toBe("fictional");
    expect(read.value.luminaires).toHaveLength(12);
    expect(read.value.scenarios.map((scenario) => scenario.id)).toEqual(["scn-work", "scn-cleaning"]);
    expect(read.value.plane).toEqual({ height: 0.75, border: 0.5, spacing: 0.25 });
    expect(read.assumptions).toEqual([]);
    expect(read.warnings).toEqual([]);
  });

  it("reads a minimal project with one room and one luminaire and states every default", () => {
    const read = parse({
      room: { length: 6, width: 4, height: 3 },
      luminaires: [{ x: 3, y: 2, photometry: "LED Panel (4000K).LDT" }],
    });
    const { value, assumptions } = read;
    expect(value).toMatchObject({
      kind: "vera-lighting-project",
      id: "lgt-office-a",
      profile: "interior",
      lengthUnit: "m",
      reflectances: { ceiling: 0.7, walls: 0.5, floor: 0.2 },
      plane: { height: 0.75, border: 0.5 },
      maintenanceFactor: { value: 0.8 },
      scenarios: [{ id: "scn-all" }],
    });
    expect(value.plane.spacing).toBeUndefined(); // the engine takes the EN 12464-1 grid
    expect(value.types).toEqual([{ id: "typ-led-panel-4000k", photometry: "LED Panel (4000K).LDT" }]);
    expect(value.luminaires).toEqual([
      { id: "lum-1", type: "typ-led-panel-4000k", x: 3, y: 2, z: 3, rotation: 0, tilt: 0 },
    ]);
    const all = assumptions.join("\n");
    for (const expected of [
      /metres/,
      /Reflectances ceiling 0.7, walls 0.5, floor 0.2/,
      /Working plane at 0.75 m/,
      /0.5 m band/,
      /Maintenance factor 0.8/,
      /at the ceiling/,
      /One scenario/,
    ])
      expect(all).toMatch(expected);
  });

  it("reads reflectances inside the room, a type's mounting height and a route polyline of {x, y} points", () => {
    const { value, assumptions, warnings } = parse({
      room: { length: 24, width: 15, height: 7, reflectances: { ceiling: 0.5, walls: 0.3, floor: 0.2 } },
      types: [{ id: "hb", photometry: "HB-20k.ldt", mountingHeight: 6.5 }],
      luminaires: [
        { x: 2, y: 1.5 },
        { x: 8, y: 1.5, z: 6 },
      ],
      emergency: {
        routes: [
          {
            id: "long-wall",
            polyline: [
              { x: 0, y: 1 },
              { x: 24, y: 1 },
            ],
          },
        ],
      },
    });
    expect(value.reflectances).toEqual({ ceiling: 0.5, walls: 0.3, floor: 0.2 });
    expect(value.types[0]?.mountingHeight).toBe(6.5);
    expect(value.luminaires.map((luminaire) => luminaire.z)).toEqual([6.5, 6]);
    expect(assumptions.join("\n")).toMatch(/mounting height of their type/);
    expect(assumptions.join("\n")).not.toMatch(/Reflectances/);
    expect(value.emergency?.routes?.[0]?.points).toEqual([
      [0, 1],
      [24, 1],
    ]);
    expect(warnings.join("\n")).not.toMatch(/unknown key/);
    // A route that cannot be read is named, and no open-area check stands in for it.
    const broken = parse({ room: [8, 6, 3], emergency: { routes: [{ id: "r", points: [[1, 1]] }] } });
    expect(broken.warnings.join("\n")).toMatch(/needs at least two points/);
    expect(broken.value.emergency?.openArea).toBe(false);
  });

  it("reads aliases, percentages, loose IDs and references, and ignores unknown keys with a warning", () => {
    const read = parse({
      kind: "vera-lighting-project",
      format: 2,
      notes: "designer comment",
      colour: "red",
      room: [8000, 6000, 3000],
      reflectances: { c: 80, wall: 50, floor: 20 },
      mf: { llmf: 0.9, lsf: 1, lmf: 0.9, rsmf: 0.95 },
      types: [
        { name: "Panel", file: "electrical-automation-photometry/fict-panel.ldt", lumens: "4320", cri: 80 },
      ],
      luminaires: [
        { name: "L1", type: "Panel", x: 1000, y: 1000, z: 2800 },
        { name: "L1", type: "panel", x: 3000, y: 1000, z: 2800, tilt: -10 },
        { type: "Panel", y: 5 },
      ],
      requirements: [
        {
          title: "Office work",
          em: 500,
          u0: 60,
          ugr: 19,
          ra: 80,
          source: "EN 12464-1:2021 row 6.26.2 (user)",
        },
      ],
      scenarios: [{ name: "Work", requirement: "Office work", luminaires: ["L1", "L1", "L9"], dimming: 80 }],
    });
    const { value, warnings, assumptions } = read;
    expect(value.lengthUnit).toBe("mm"); // no unit, room longer than 100: millimetres
    expect(value.reflectances).toEqual({ ceiling: 0.8, walls: 0.5, floor: 0.2 });
    // CIE 97 product 0.9 x 1 x 0.9 x 0.95 = 0.7695.
    expect(value.maintenanceFactor.value).toBeCloseTo(0.7695, 10);
    expect(value.maintenanceFactor.components).toEqual({ llmf: 0.9, lsf: 1, lmf: 0.9, rsmf: 0.95 });
    expect(value.types[0]).toMatchObject({
      id: "typ-panel",
      photometry: "fict-panel.ldt",
      flux: 4320,
      ra: 80,
    });
    expect(value.luminaires.map((luminaire) => luminaire.id)).toEqual(["lum-l1", "lum-l1-2"]);
    expect(value.luminaires[1]?.tilt).toBe(10);
    expect(value.requirements[0]).toMatchObject({
      id: "req-office-work",
      maintainedIlluminance: 500,
      uniformityMin: 0.6,
      ugrMax: 19,
      raMin: 80,
    });
    expect(value.scenarios[0]).toMatchObject({
      id: "scn-work",
      requirement: "req-office-work",
      luminaires: ["lum-l1"],
      dimming: 0.8,
    });
    const all = warnings.join("\n");
    for (const expected of [
      /format 2 read as 1/,
      /colour: unknown key ignored/,
      /no x or y/,
      /L9 is not a luminaire/,
      /tilt -10 read as 10/,
      /80 read as 80 %/,
      /id L1 is used twice/,
    ])
      expect(all).toMatch(expected);
    expect(all).not.toMatch(/notes/);
    expect(assumptions.join("\n")).toMatch(
      /Maintenance factor 0.7695 = LLMF 0.9 x LSF 1 x LMF 0.9 x RSMF 0.95/,
    );
  });

  it("reads an 8000 x 6000 x 3000 m room as millimetres and infers a room from the luminaires", () => {
    const mm = parse({
      lengthUnit: "m",
      room: { length: 8000, width: 6000, height: 3000 },
      luminaires: [{ x: 4000, y: 3000 }],
    });
    expect(mm.value.lengthUnit).toBe("mm");
    expect(mm.warnings.join(" ")).toMatch(/read as millimetres/);
    const inferred = parse({
      luminaires: [
        { x: 1, y: 1 },
        { x: 3, y: 2 },
      ],
    });
    // Same margin on both sides: L = 3 + 1 = 4, W = 2 + 1 = 3.
    expect(inferred.value.room).toMatchObject({ length: 4, width: 3, height: 3 });
    expect(inferred.assumptions.join(" ")).toMatch(/from the luminaire positions/);
  });

  it("refuses only another kind of document or a project without a room or luminaires", async () => {
    const base = await project();
    expect(() => parse({ ...base, kind: "vera-lighting-report" })).toThrow(/kind: is vera-lighting-report/);
    expect(() => parse({ title: "empty" })).toThrow(/room length and width/);
    expect(() => parseLightingProject("{", "lgt-office-a")).toThrow(/not JSON/);
    expect("problems" in readProjectDocument([1, 2])).toBe(true);
  });
});

describe("lighting report record and requirement table (N11, N12)", () => {
  it("reads the fictional record; a second surface and an inverted minimum are warnings", async () => {
    const base = await report();
    expect(parseLightingReport(JSON.stringify(base), "rep-office-a").value.surfaces[0]?.ugr).toBeNull();
    const twice = structuredClone(base);
    twice.surfaces.push({ ...twice.surfaces[0] });
    twice.surfaces[0].minimum = 900;
    const read = parseLightingReport(JSON.stringify(twice), "rep-office-a");
    expect(read.value.surfaces).toHaveLength(1);
    expect(read.warnings.join(" ")).toMatch(/minimum 900 is above the average[\s\S]*second surface/);
    const sparse = parseLightingReport(
      JSON.stringify({ project: "lgt-office-a", surfaces: [{ scenario: "scn-work", em: 512, emin: 301 }] }),
      "rep-x",
    );
    expect(sparse.value).toMatchObject({
      origin: "engine",
      engine: { name: "DIALux evo" },
      surfaces: [{ average: 512, minimum: 301 }],
    });
    expect(sparse.value.room).toBeUndefined();
    expect(() => parseLightingReport(JSON.stringify({ surfaces: [] }), "rep-x")).toThrow(/no surface/);
  });

  it("reads the engineer's requirement table", () => {
    const table = parseRequirementTable(
      JSON.stringify({
        kind: "vera-lighting-requirements",
        source: "Typed by the engineer from the applicable standard (fictional values)",
        rows: [
          { ref: "R-1", task: "Writing (fictional)", em: 500, emu: 750, u0: 0.6, ugr: 19, ra: 80, ez: 150 },
          { em: 300 },
        ],
      }),
      "rqt-office",
    );
    expect(table.value.rows[0]).toMatchObject({
      ref: "R-1",
      maintainedIlluminance: 500,
      modifiedIlluminance: 750,
      cylindricalMin: 150,
    });
    expect(table.value.rows[1]?.ref).toBe("2");
    expect(table.warnings.join(" ")).toMatch(/no reference/);
  });

  it("drafts a report record from DIALux report text (N11)", () => {
    const text = [
      "DIALux evo 13.1 - Office A",
      "Room 1  8.000 m x 6.000 m x 3.000 m",
      "Maintenance factor: 0.80",
      "Calculation objects",
      "Properties  Ē (Nominal)  Emin  Emax  g1  g2  Index",
      "Working plane (Room 1) Perpendicular illuminance (Adaptive) Height: 0.750 m, Wall zone: 0.500 m  612 lx  402 lx  741 lx  0.66  0.54  WP1",
      "UGR (4H 8H) 18.4",
    ].join("\n");
    const reading = readReportText(text, {
      id: "rep-from-text",
      project: "lgt-office-a",
      scenarios: ["scn-work"],
    });
    expect(reading?.report).toMatchObject({
      engine: { name: "DIALux evo", version: "13.1" },
      room: { length: 8, width: 6, height: 3 },
      maintenanceFactor: 0.8,
      surfaces: [
        {
          scenario: "scn-work",
          average: 612,
          minimum: 402,
          maximum: 741,
          uniformity: 0.66,
          ugr: 18.4,
          height: 0.75,
          border: 0.5,
        },
      ],
    });
    expect(reading?.notes.join(" ")).toMatch(/not compared: photometry files, luminaire count/);
    expect(readReportText("no values here", { id: "r", project: "p", scenarios: ["s"] })).toBeUndefined();
  });
});

describe("confined reads", () => {
  it("reads project, report and photometry with their sha256, finds loose names and keeps reads in the workbench", async () => {
    for (const name of ["lgt-office-a.json", "rep-office-a.json"])
      await writeFile(
        join(root, "electrical-automation-lighting", name),
        await readFile(new URL(name, fixtures)),
      );
    const ldt = await readFile(new URL("fict-panel.ldt", fixtures));
    await writeFile(join(root, "electrical-automation-photometry/Fict Panel (4000K).LDT"), ldt);
    const read = await readLightingProject(root, "lgt-office-a");
    expect(read.stamp.path).toBe("electrical-automation-lighting/lgt-office-a.json");
    expect((await readLightingProject(root, "Office A")).stamp.id).toBe("lgt-office-a");
    expect((await readLightingReport(root, "rep-office-a")).value.project).toBe("lgt-office-a");
    await expect(readLightingReport(root, "lgt-office-a")).rejects.toThrow(/kind/);
    expect(await listLightingDocuments(root)).toEqual([
      { id: "lgt-office-a", kind: "project" },
      { id: "rep-office-a", kind: "report", project: "lgt-office-a" },
    ]);
    // R14: spaces, brackets and a mixed-case extension are a valid name; another case reads with a warning.
    const photometry = await readPhotometryFile(root, "Fict Panel (4000K).LDT");
    expect(photometry.stamp.sha256).toBe(createHash("sha256").update(ldt).digest("hex"));
    const other = await readPhotometryFile(root, "fict panel (4000k).ldt");
    expect(other.photometry.lampFlux).toBe(4800);
    if (process.platform !== "win32") {
      expect(other.stamp.name).toBe("Fict Panel (4000K).LDT");
      expect(other.warning).toMatch(/differ in case/);
    }
    // A file the user keeps elsewhere in the workbench is read where it is, with a message.
    await mkdir(join(root, "datasheets"), { recursive: true });
    await writeFile(join(root, "datasheets/panel.ldt"), ldt);
    const elsewhere = await readPhotometryFile(root, "datasheets/panel.ldt");
    expect(elsewhere.stamp.path).toBe("datasheets/panel.ldt");
    expect(elsewhere.photometry.lampFlux).toBe(4800);
    expect(elsewhere.warning).toMatch(/outside electrical-automation-photometry/);
    await expect(readPhotometryFile(root, "../x.ies")).rejects.toThrow(/not a valid/);
    await expect(readPhotometryFile(root, "absent.ies")).rejects.toThrow(/does not exist/);
    await expect(readLightingProject(root, "../lgt")).rejects.toThrow(/not a valid id/);
    await writeFile(join(root, "report.pdf"), "pdf bytes");
    expect(await hashEvidenceFile(root, "report.pdf")).toBe(
      createHash("sha256").update("pdf bytes").digest("hex"),
    );
    await expect(hashEvidenceFile(root, "../outside.pdf")).rejects.toThrow();
  });
});
