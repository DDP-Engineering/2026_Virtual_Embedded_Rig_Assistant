// lighting_design on a temporary workbench (spec REQ-DATA-affb2e6b "Request", "Result"): one new result file through
// the write flow, input files unchanged, snapshots of the model project and the lighting load, sha256 of every file
// read in the sources and the result's files, freshness on model and files, verification with a hashed evidence file
// or report text, a layout CSV, catalog candidates, and missing or odd inputs read as defaults and warnings.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validatePluginManifest } from "@vera/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import * as api from "../index.js";

const fixtures = new URL("../../../../../tests/fixtures/lighting-design/", import.meta.url);
const MODEL = "electrical-automation-model.json";
const LIGHTING = "electrical-automation-lighting";
const PHOTOMETRY = "electrical-automation-photometry";
const RESULTS = "electrical-automation-results";
let root: string;
let storage: api.WorkbenchDatabase;
let queue: api.WriteQueue;
const signal = () => new AbortController().signal;
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const fixture = (name: string) => readFile(new URL(name, fixtures));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-lighting-"));
  for (const folder of [".vera", LIGHTING, PHOTOMETRY, "electrical-automation-catalogs"])
    await mkdir(join(root, folder));
  storage = await api.openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  new api.SessionsRepository(storage.db).create({
    id: "ses_test",
    title: "",
    created_at: "now",
    updated_at: "now",
    model_ref: null,
    permission_mode: "auto-edit",
    status: "idle",
    archived: 0,
  });
  queue = new api.WriteQueue();
  await writeFile(join(root, MODEL), await fixture("model-office-a.json"));
  for (const name of ["lgt-office-a.json", "rep-office-a.json"])
    await writeFile(join(root, LIGHTING, name), await fixture(name));
  for (const name of ["fict-panel.ldt", "fict-downlight.ies"])
    await writeFile(join(root, PHOTOMETRY, name), await fixture(name));
  await writeFile(
    join(root, "electrical-automation-catalogs/cat-lighting.json"),
    await fixture("cat-lighting.json"),
  );
});
afterEach(async () => {
  storage?.close();
  await rm(root, { recursive: true, force: true });
});

function context() {
  return {
    ...api.createToolContext(root),
    change: {
      db: storage.db,
      queue,
      sessionId: "ses_test",
      turnId: "turn",
      callId: crypto.randomUUID(),
      now: () => "now",
      recorded: () => undefined,
    },
  };
}
const pathOf = (prepared: api.PreparedChange) => (prepared.request as { path: string }).path;
const runOf = (prepared: api.PreparedChange) => pathOf(prepared).split("/")[1] as string;
const view = (args: unknown) => api.electricalModelTool.execute(context(), args, signal());
const prepare = (args: unknown) => api.prepareLightingDesign(context(), args, signal());
const results = async () => readdir(join(root, RESULTS)).catch(() => [] as string[]);
const written = async (prepared: api.PreparedChange) =>
  JSON.parse(await readFile(join(root, pathOf(prepared)), "utf8"));
async function edit(folder: string, name: string, change: (value: Record<string, unknown>) => void) {
  const path = join(root, folder, name);
  const value = JSON.parse(await readFile(path, "utf8"));
  change(value);
  await writeFile(path, JSON.stringify(value));
}
async function applyLighting(
  args: Record<string, unknown> = { project: "lgt-office-a", level: "preliminary" },
) {
  const prepared = await prepare(args);
  await prepared.apply(signal());
  return prepared;
}
const freshnessOf = async (run: string) =>
  ((await view({ view: "results" })) as { results: api.ResultEntry[] }).results.find(
    (entry) => entry.runId === run,
  );

describe("lighting_design (REQ-FUNC-98dceeb1)", () => {
  it("prepares one new result with snapshots and file hashes and leaves every input file as it is", async () => {
    const before = await Promise.all(
      [MODEL, `${LIGHTING}/lgt-office-a.json`, `${PHOTOMETRY}/fict-panel.ldt`].map((name) =>
        readFile(join(root, name)),
      ),
    );
    const prepared = await prepare({
      project: "lgt-office-a",
      level: "preliminary",
      catalog: "cat-lighting",
    });
    expect(prepared.request).toMatchObject({ tool: "lighting_design", existed: false, beforeSha256: null });
    expect(api.lightingDesignTool.class).toBe("write");
    expect(await results()).toEqual([]);
    const applied = await prepared.apply(signal());
    expect(applied).toMatchObject({ path: pathOf(prepared) });
    const report = String(applied.report);
    expect(report).toContain("Lighting - preliminary estimate");
    // Summary first: the scenario table comes before the criteria and values.
    expect(report.indexOf("## Summary")).toBeGreaterThan(0);
    expect(report.indexOf("## Summary")).toBeLessThan(report.indexOf("## Criteria"));
    const result = await written(prepared);
    expect("result" in api.checkResult(result, runOf(prepared))).toBe(true);
    expect(result).toMatchObject({
      producer: { plugin: "lighting-design", operation: "lighting" },
      preliminary: true,
      catalog: { id: "cat-lighting", version: "2026-11-15.1" },
    });
    expect(result.inputs.map((entry: { id: string }) => entry.id)).toEqual(["prj-office-a", "lod-l1"]);
    expect(result.sources).toEqual(
      expect.arrayContaining([
        `lighting project ${LIGHTING}/lgt-office-a.json sha256 ${hash(before[1] as Buffer)}`,
        `photometry typ-panel: ${PHOTOMETRY}/fict-panel.ldt sha256 ${hash(before[2] as Buffer)}`,
      ]),
    );
    expect(result.files).toEqual(
      expect.arrayContaining([
        { path: `${LIGHTING}/lgt-office-a.json`, sha256: hash(before[1] as Buffer) },
        { path: `${PHOTOMETRY}/fict-panel.ldt`, sha256: hash(before[2] as Buffer) },
      ]),
    );
    const after = await Promise.all(
      [MODEL, `${LIGHTING}/lgt-office-a.json`, `${PHOTOMETRY}/fict-panel.ldt`].map((name) =>
        readFile(join(root, name)),
      ),
    );
    expect(after.map(hash)).toEqual(before.map(hash));
    expect(await results()).toEqual([runOf(prepared)]);
  });
});

describe("freshness (R10)", () => {
  it("goes stale when the lighting load's power changes, not when its name does", async () => {
    const run = runOf(await applyLighting());
    const change = async (operation: Record<string, unknown>) =>
      (await api.prepareElectricalModelChange(context(), { operations: [operation] }, signal())).apply(
        signal(),
      );
    await change({ op: "update-object", id: "lod-l1", name: "Office A luminaires (renamed)" });
    expect((await freshnessOf(run))?.freshness).toBe("current");
    await change({
      op: "update-object",
      id: "lod-l1",
      properties: { activePower: { value: 0.5, unit: "kW", basis: "input" } },
    });
    expect(await freshnessOf(run)).toMatchObject({ freshness: "stale", changed: ["lod-l1"] });
  });

  it("goes stale when a lighting file it read changes or is removed", async () => {
    const run = runOf(await applyLighting());
    expect((await freshnessOf(run))?.freshness).toBe("current");
    await writeFile(
      join(root, PHOTOMETRY, "fict-panel.ldt"),
      `${(await fixture("fict-panel.ldt")).toString("latin1")}\n`,
    );
    expect(await freshnessOf(run)).toMatchObject({
      freshness: "stale",
      changed: [`${PHOTOMETRY}/fict-panel.ldt`],
    });
    await rm(join(root, LIGHTING, "lgt-office-a.json"));
    expect((await freshnessOf(run))?.removed).toEqual([`${LIGHTING}/lgt-office-a.json`]);
    const reported = (await view({ view: "report", runId: run })) as { report: string };
    expect(reported.report).toMatch(/Freshness: \*\*Stale\*\*/);
  });
});

describe("through the registry (R5, R6)", () => {
  const registry = () => new api.ToolRegistry([api.lightingDesignTool]);
  const call = async (raw: unknown) => {
    const outcome = await registry().execute(context(), "lighting_design", raw, signal());
    return { outcome, answer: JSON.parse(outcome.text) as Record<string, unknown> };
  };

  it("runs a minimal project with one room and one luminaire on defaults, through the argument check and the result cap (R6)", async () => {
    await rm(join(root, LIGHTING, "lgt-office-a.json"));
    await rm(join(root, LIGHTING, "rep-office-a.json"));
    await writeFile(
      join(root, LIGHTING, "lgt-min.json"),
      JSON.stringify({
        room: { length: 6, width: 4, height: 3 },
        luminaires: [{ x: 3, y: 2, photometry: "fict-panel.ldt" }],
      }),
    );
    // No argument at all, plus one the tool does not know.
    const { outcome, answer } = await call({ colour: "red" });
    expect(outcome.isError).toBe(false);
    expect(outcome.text.length).toBeLessThanOrEqual(32000);
    expect(answer.status).toBe("incomplete");
    const result = JSON.parse(await readFile(join(root, String(answer.path)), "utf8"));
    expect(result.summary.rows[0].subject).toBe("scn-all");
    const assumed = result.assumptions.join("\n");
    for (const expected of [
      /only one of the workbench/,
      /Reflectances ceiling 0.7/,
      /Working plane at 0.75 m/,
      /Maintenance factor 0.8/,
      /EN 12464-1/,
    ])
      expect(assumed).toMatch(expected);
    expect(result.messages.join(" ")).toMatch(/ignored: colour/);
  });

  it("runs a 60 x 40 m hall on a coarsened grid with a proposed layout (R5, N3)", async () => {
    await writeFile(
      join(root, LIGHTING, "lgt-hall.json"),
      JSON.stringify({
        room: { length: 60, width: 40, height: 4 },
        plane: { spacing: 0.25 },
        types: ["fict-panel.ldt"],
        requirements: [{ title: "Warehouse aisles (fictional)", em: 300 }],
      }),
    );
    const { outcome, answer } = await call({ project: "lgt-hall" });
    expect(outcome.isError).toBe(false);
    const result = JSON.parse(await readFile(join(root, String(answer.path)), "utf8"));
    const value = (name: string) =>
      result.intermediate.find((entry: { name: string }) => entry.name === name)?.value;
    expect(value("gridPoints")).toBeLessThanOrEqual(10000);
    expect(value("proposedLuminaires")).toBeGreaterThan(10);
    expect(value("estimatedAverageIlluminance")).toBeGreaterThanOrEqual(300);
    expect(result.assumptions.join("\n")).toMatch(/instead of 0.25 m: the grid holds at most 10000 points/);
  });
});

describe("inputs read tolerantly (REQ-REL-840d2785, R7, R8)", () => {
  it("refuses only a workbench without any lighting project", async () => {
    await rm(join(root, LIGHTING, "lgt-office-a.json"));
    await expect(prepare({})).rejects.toThrow(/no lighting project/);
    expect(await results()).toEqual([]);
  });

  it("turns missing, foreign or odd inputs into warnings, defaults and criteria", async () => {
    // Verification without a report: the record of the project is found.
    const found = await written(await applyLighting({ project: "lgt-office-a", level: "verification" }));
    expect(found.assumptions.join(" ")).toMatch(/Report record rep-office-a: the record of lgt-office-a/);
    // A catalog that does not exist: noted, not refused.
    const noCatalog = await written(await applyLighting({ project: "lgt-office-a", catalog: "cat-absent" }));
    expect(noCatalog.messages.join(" ")).toMatch(/cat-absent is not read/);
    // A report of another project: report-match fails.
    await edit(LIGHTING, "rep-office-a.json", (record) => (record.project = "lgt-other"));
    const foreign = await written(
      await applyLighting({ project: "lgt-office-a", report: "rep-office-a", scenarios: ["scn-work"] }),
    );
    expect(foreign.criteria.find((entry: { id: string }) => entry.id === "report-match")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(/belongs to lgt-other/),
    });
    // A missing evidence file: noted; the record stays unverified.
    await edit(LIGHTING, "rep-office-a.json", (record) => {
      record.project = "lgt-office-a";
      record.evidence = { path: `${LIGHTING}/absent.pdf`, sha256: "b".repeat(64) };
    });
    const evidence = await written(
      await applyLighting({ project: "lgt-office-a", report: "rep-office-a", scenarios: ["scn-work"] }),
    );
    expect(evidence.messages.join(" ")).toMatch(/absent.pdf is not read/);
    expect(evidence.preliminary).toBe(true);
    // A broken photometry file with a catalog flux: the catalog stands in, with the reason.
    await writeFile(join(root, PHOTOMETRY, "fict-panel.ldt"), "Fictional\n1\n3\n");
    const broken = await written(await applyLighting({ project: "lgt-office-a", catalog: "cat-lighting" }));
    expect(broken.criteria.find((entry: { id: string }) => entry.id === "photometry")?.note).toMatch(
      /Invalid photometry file.*Lambertian stand-in of 4320 lm/,
    );
    // A socket load: a failed criterion.
    await edit(LIGHTING, "lgt-office-a.json", (project) => {
      (project.types as Record<string, unknown>[])[0] = {
        id: "typ-panel",
        photometry: "fict-panel.ldt",
        load: "lod-s1",
      };
    });
    await writeFile(join(root, PHOTOMETRY, "fict-panel.ldt"), await fixture("fict-panel.ldt"));
    const socket = await written(await applyLighting());
    expect(socket.criteria.find((entry: { id: string }) => entry.id === "load-power")?.note).toMatch(
      /not a lighting load/,
    );
  });

  it("runs without an electrical model (R8)", async () => {
    await rm(join(root, MODEL));
    const result = await written(await applyLighting());
    expect(result.model).toBeNull();
    expect(result.inputs).toEqual([]);
    expect((await freshnessOf(result.runId))?.freshness).toBe("current");
  });

  it("offers the load change through electrical_model_change, never applying it (N6)", async () => {
    await edit(".", MODEL, (model) => {
      const load = (model.objects as { id: string; properties?: Record<string, unknown> }[]).find(
        (object) => object.id === "lod-l1",
      );
      if (load) load.properties = { activePower: { value: 0.2, unit: "kW", basis: "input" } };
    });
    const before = await readFile(join(root, MODEL));
    const prepared = await prepare({ project: "lgt-office-a" });
    const applied = await prepared.apply(signal());
    expect(applied.next).toMatchObject({
      tool: "electrical_model_change",
      args: {
        operations: [
          { op: "update-object", id: "lod-l1", properties: { activePower: { value: 0.432, unit: "kW" } } },
        ],
      },
    });
    expect(hash(await readFile(join(root, MODEL)))).toBe(hash(before));
  });
});

describe("verification (REQ-FUNC-addd6a2f, N11)", () => {
  it("hashes the evidence file and gives a non-preliminary result only for a matched engine record", async () => {
    const evidence = Buffer.from("%PDF-1.7 exported engine report (test bytes)");
    await writeFile(join(root, LIGHTING, "office-a-report.pdf"), evidence);
    await edit(LIGHTING, "rep-office-a.json", (record) => {
      record.origin = "engine";
      record.evidence = { path: `${LIGHTING}/office-a-report.pdf`, sha256: hash(evidence) };
    });
    const args = {
      project: "lgt-office-a",
      level: "verification",
      report: "rep-office-a",
      scenarios: ["scn-work"],
    };
    const result = await written(await applyLighting(args));
    expect(result.preliminary).toBe(false);
    expect(result.criteria.find((entry: { id: string }) => entry.id === "report-match")?.verdict).toBe(
      "pass",
    );
    await writeFile(join(root, LIGHTING, "office-a-report.pdf"), "changed bytes");
    const changed = await written(await applyLighting(args));
    expect(changed.preliminary).toBe(true);
    expect(changed.criteria.find((entry: { id: string }) => entry.id === "report-match")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(/sha256/),
    });
  });

  it("verifies from report text pasted or named as a text file", async () => {
    const text = [
      "DIALux evo 13.1",
      "Room 8.000 m x 6.000 m x 3.000 m",
      "Maintenance factor: 0.80",
      "Working plane (Room 1) Height: 0.750 m, Wall zone: 0.500 m  612 lx  402 lx  741 lx  0.66  0.54  WP1",
      "UGR 18.4",
    ].join("\n");
    const pasted = await written(
      await applyLighting({ project: "lgt-office-a", reportText: text, scenarios: ["scn-work"] }),
    );
    expect(pasted.method.title).toMatch(/verification/);
    expect(
      pasted.criteria.find((entry: { id: string }) => entry.id === "maintained-illuminance"),
    ).toMatchObject({ verdict: "pass", measured: { value: 612 } });
    expect(pasted.criteria.find((entry: { id: string }) => entry.id === "glare-ugr")).toMatchObject({
      verdict: "pass",
      measured: { value: 18.4 },
    });
    expect(pasted.preliminary).toBe(true); // no evidence file
    await writeFile(join(root, LIGHTING, "office-a-report.txt"), text);
    const named = await written(
      await applyLighting({
        project: "lgt-office-a",
        reportFile: `${LIGHTING}/office-a-report.txt`,
        scenarios: ["scn-work"],
      }),
    );
    expect(named.criteria.find((entry: { id: string }) => entry.id === "report-match")?.note).toMatch(
      /evidence sha256 verified/,
    );
    expect(named.preliminary).toBe(false);
  });
});

describe("layout export and candidates (N3, N8, N11)", () => {
  it("writes the luminaire positions as CSV through the write flow", async () => {
    const prepared = await prepare({ project: "lgt-office-a", export: "layout" });
    expect(pathOf(prepared)).toBe(`${LIGHTING}/lgt-office-a-layout.csv`);
    const applied = await prepared.apply(signal());
    expect(applied).toMatchObject({ rows: 12, layout: "the project's luminaires" });
    const csv = await readFile(join(root, LIGHTING, "lgt-office-a-layout.csv"), "utf8");
    expect(csv.split("\n").slice(0, 2)).toEqual([
      "id,type,photometry,x_m,y_m,z_m,rotation_deg,tilt_deg",
      "lum-1,typ-panel,fict-panel.ldt,1,1,2.8,0,0",
    ]);
  });

  it("ranks the catalog's luminaires for the room, taking the only catalog", async () => {
    const result = await written(await applyLighting({ project: "lgt-office-a", select: true }));
    expect(result.assumptions.join(" ")).toMatch(/Catalog cat-lighting: the only catalog with luminaires/);
    expect(result.summary.columns[0]).toBe("Order code");
    expect(result.summary.rows[0]).toMatchObject({
      subject: "itm-fict-p40",
      cells: expect.arrayContaining(["FICT-P40", "file"]),
    });
  });
});

it("ships the lighting-design plugin in the electrical ecosystem, which enables only its own tool (REQ-SEC-4dfa2a5b)", async () => {
  const plugin = new URL("../../../../../plugins/lighting-design/", import.meta.url);
  const { manifest, issues } = validatePluginManifest(
    parse(await readFile(new URL("plugin.yaml", plugin), "utf8")),
  );
  expect(issues).toEqual([]);
  if (!manifest) throw Error("no manifest");
  expect(manifest.version).toBe("0.2.1");
  expect(api.electricalModelPlugin({ manifest })).toBe(true);
  expect(api.electricalPluginTools.lighting_design).toBe(manifest.id);
  expect(api.electricalToolOffered("lighting_design", [manifest.id])).toBe(true);
  expect(api.electricalToolOffered("power_quality", [manifest.id])).toBe(false);
  expect(await readFile(new URL("skills/lighting-design/SKILL.md", plugin), "utf8")).toMatch(
    /^---\r?\nname: lighting-design\r?\n/,
  );
});
