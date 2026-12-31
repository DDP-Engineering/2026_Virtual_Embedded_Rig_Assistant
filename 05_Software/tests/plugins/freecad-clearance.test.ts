import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bench,
  build,
  type Check,
  check,
  folder,
  freecad,
  python,
  type Result,
  run,
  source,
} from "../support/freecad.js";

interface Pair {
  first: string;
  second: string;
  status: string;
  detail: string;
  distance?: number;
  overlap?: number;
  nearest?: number[][];
  where?: number[][];
}
interface Clearance {
  parts: number;
  pairs: Pair[];
  farApart: number;
  leftOut: number;
}

describe("clearance refusals before FreeCAD runs (REQ-DATA-10208140)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await bench();
    await cp(join(dir, "beam.FCStd"), join(dir, "other.FCStd"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("refuses malformed requests and names each problem", () => {
    const side = { part: "beam", position: [0, 0, 0] };
    const cases: [unknown, string][] = [
      [{ distnce: 1 }, "distnce"],
      [{ distance: -1 }, "distance"],
      [{ tolerance: "0.1 mm" }, "tolerance"],
      [{ only: "beam" }, "only"],
      [{ touching: ["beam"] }, "touching"],
      [{ leaveOut: [["a", "b", "c"]] }, "leaveOut"],
      [{ place: { third: { position: [0, 0, 0] } } }, "place.third"],
      [{ place: { beam: { axis: "z" } } }, "place.beam"],
      [{ place: { beam: { axis: [0, 0, 0], angle: 3 } } }, "place.beam"],
      [{ holes: [{ first: side }] }, "holes[0]"],
      [{ holes: [{ first: side, second: { part: "other", face: "Edge1" } }] }, "holes[0]"],
      [{ holes: [1, 2].map(() => ({ id: "same", first: side, second: side })) }, "holes[1]"],
    ];
    const models = ["--model", "beam.FCStd", "--model", "other.FCStd"];
    for (const [body, path] of cases) {
      const r = run(dir, ["clearance", ...models, "--json", JSON.stringify(body)]);
      expect(r.code, JSON.stringify(body)).toBe(2);
      expect(r.doc.errors?.map((e) => e.path)).toEqual([path]);
    }
    const many = Array.from({ length: 17 }, () => ["--model", "beam.FCStd"]).flat();
    expect(run(dir, ["clearance", ...many]).doc.errors?.[0]?.message).toContain("1 to 16");
    expect(existsSync(join(dir, "mechanical-results"))).toBe(false);
  });
});

describe.runIf(freecad)("clearance with FreeCAD", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await bench();
    await build(
      dir,
      "blocks",
      `
def box(name, size, at):
    part = doc.addObject("Part::Box", name)
    part.Length, part.Width, part.Height = size
    part.Placement.Base = V(*at)
box("Base", (40, 40, 10), (0, 0, 0))
box("Apart", (10, 10, 10), (0, 0, 10.5))
box("Touching", (10, 10, 10), (20, 0, 10))
box("Deep", (10, 10, 10), (0, 20, 8))
box("Inside", (4, 4, 4), (30, 30, 3))
box("Far", (10, 10, 10), (0, 0, 200))
`,
    );
    const shaft = (name: string, radius: number) =>
      build(
        dir,
        name,
        `
sleeve, bore = doc.addObject("Part::Cylinder", "Outer"), doc.addObject("Part::Cylinder", "Bore")
sleeve.Radius, sleeve.Height, bore.Radius, bore.Height = 10, 20, 5, 20
cut = doc.addObject("Part::Cut", "Sleeve")
cut.Base, cut.Tool = sleeve, bore
shaft = doc.addObject("Part::Cylinder", "Shaft")
shaft.Radius, shaft.Height, shaft.Placement.Base = ${radius}, 40, V(0, 0, -10)
`,
      );
    await shaft("loose", 4.9);
    await shaft("thick", 5.1);
    for (const [name, x] of [
      ["plate", 10],
      ["shifted", 10.3],
    ] as const)
      await build(
        dir,
        name,
        `
import Import, Part
shape = Part.makeBox(40, 20, 5).cut(Part.makeCylinder(3, 5, V(${x}, 10, 0)))
doc.addObject("Part::Feature", "Plate").Shape = shape
Import.export([doc.Plate], "${name}.step")
`,
      );
    await build(
      dir,
      "disc",
      'disc = doc.addObject("Part::Cylinder", "Disc")\ndisc.Radius, disc.Height = 50, 4\n',
    );
    await build(
      dir,
      "hard",
      `
import Part
from FreeCAD import Vector
box = Part.makeBox(6, 8, 10)
doc.addObject("Part::Feature", "Rounded").Shape = box.makeFillet(1.5, box.Edges)
hollow = Part.makeBox(16, 16, 16, V(-8, -8, -8)).cut(Part.makeSphere(6))
doc.addObject("Part::Feature", "Hollow").Shape = hollow
`,
    );
    await build(
      dir,
      "ring",
      `
import Part
ring = Part.makeTorus(5, 2)
ring.Placement = Placement(V(0, 0, 0), Rotation(288.327, -9.968, 336.811))
top = ring.optimalBoundingBox(False, False).ZMax
doc.addObject("Part::Feature", "Ring").Shape = ring
doc.addObject("Part::Feature", "Lid").Shape = Part.makeBox(30, 30, 2, V(-15, -15, top - 0.04))
`,
    );
    await build(
      dir,
      "ball",
      `
import Part
ball, block = Part.makeSphere(5), Part.makeBox(20, 20, 10, V(-10, -10, -10))
doc.addObject("Part::Feature", "Socket").Shape = block.cut(ball)
doc.addObject("Part::Feature", "Ball").Shape = ball
ring, bar = Part.makeTorus(5, 2, V(50, 0, 0)), Part.makeBox(20, 20, 5, V(40, -10, -5))
doc.addObject("Part::Feature", "Groove").Shape = bar.cut(ring)
doc.addObject("Part::Feature", "Seal").Shape = ring
`,
    );
    await build(
      dir,
      "bed",
      `
import Part
places = [V(3 * (i % 10) + 2, 3 * (i // 10) + 2, 0) for i in range(100)]
holes = Part.makeCompound([Part.makeCylinder(1, 5, at) for at in places])
doc.addObject("Part::Feature", "Holes").Shape = Part.makeBox(31, 31, 5).cut(holes)
pins = [Part.makeCylinder(1, 5.01, at) for at in places]
doc.addObject("Part::Feature", "Pins").Shape = Part.makeBox(31, 31, 5, V(0, 0, 5)).fuse(pins).removeSplitter()
`,
    );
    await build(
      dir,
      "reversed",
      `
import Part
outer = Part.makeBox(30, 30, 30)
outer.reverse()
doc.addObject("Part::Feature", "Turned").Shape = outer
doc.addObject("Part::Box", "Within").Placement.Base = V(10, 10, 10)
`,
    );
    await build(
      dir,
      "corner",
      `
import Part
plate = Part.makeBox(40, 40, 5)
corner = [edge for edge in plate.Edges if edge.Length == 5 and edge.Vertexes[0].X + edge.Vertexes[0].Y == 0]
doc.addObject("Part::Feature", "Plain").Shape = plate.makeFillet(5, corner)
drilled = Part.makeBox(40, 40, 5, V(0, 0, 5)).cut(Part.makeCylinder(1.5, 5, V(5, 5, 5)))
drilled = drilled.cut(Part.makeCylinder(1, 10, V(5, 40, 7.5), V(0, -1, 0)))
doc.addObject("Part::Feature", "Drilled").Shape = drilled
`,
    );
    await build(
      dir,
      "mixed",
      `
import Mesh, Part
doc.addObject("Part::Box", "Solid")
loose = [Part.makeBox(5, 5, 5, V(50, 0, 0)), Part.makePlane(5, 5, V(70, 0, 0))]
doc.addObject("Part::Feature", "Half").Shape = Part.makeCompound(loose)
doc.addObject("Mesh::Feature", "Scan").Mesh = Mesh.createBox(5, 5, 5)
`,
    );
    await build(
      dir,
      "pins",
      `
import Part
def pin(i):
    return Part.makeCylinder(1, 8, V(3 * (i % 40), 3 * (i // 40), 3.99 if i < 1500 else 2))
doc.addObject("Part::Feature", "Pins").Shape = Part.makeCompound([pin(i) for i in range(1600)])
slab = doc.addObject("Part::Box", "Slab")
slab.Length, slab.Width, slab.Height, slab.Placement.Base = 130, 130, 4, V(-5, -5, 0)
`,
    );
    await build(
      dir,
      "Shaft",
      `
for name, x in (("Shaft", 0), ("Sleeve", 9), ("Cap", 15)):
    doc.addObject("Part::Box", name).Placement.Base = V(x, 0, 0)
`,
    );
    await build(
      dir,
      "odd",
      `
import Part
doc.addObject("Part::Box", "Good")
faces = Part.makeBox(10, 10, 10, V(5, 0, 0)).Faces
doc.addObject("Part::Feature", "Open").Shape = Part.makeSolid(Part.makeShell(faces[:5]))
doc.addObject("App::Link", "Linked")
doc.addObject("App::LinkPython", "Scripted")
doc.addObject("Part::Feature", "Shell").Shape = Part.makeShell(Part.makeBox(10, 10, 10, V(0, 5, 0)).Faces[:5])
doc.addObject("Part::Feature", "Away").Shape = Part.makeShell(Part.makeBox(10, 10, 10, V(0, 500, 0)).Faces[:5])
`,
    );
    await build(
      dir,
      "bought",
      `
import Part
halves = [Part.makeBox(10, 10, 5), Part.makeBox(10, 10, 5, V(0, 0, 5))]
doc.addObject("Part::Feature", "Motor").Shape = Part.makeCompound(halves)
doc.addObject("Part::Box", "Frame").Placement.Base = V(12, 0, 0)
doc.addObject("Part::Box", "Clamp").Placement.Base = V(0, 9, 0)
`,
    );
  }, 240_000);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  async function clearance(id: string, models: string[], request: unknown) {
    const named = models.flatMap((name) => ["--model", name]);
    const r = run(dir, ["clearance", ...named, "--json", JSON.stringify(request), "--run-id", id]);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const result: Result = await folder(dir, r.doc);
    const found = result.clearance as Clearance;
    const pair = (first: string, second: string) =>
      found.pairs.find((p) => p.first === first && p.second === second) as Pair;
    return {
      doc: r.doc,
      result,
      found,
      pair,
      unknown: (result.checks ?? []).filter((c) => c.status === "unknown"),
    };
  }

  it("judges the gap of a shaft in a bore, and the overlap of one that is too thick (REQ-FUNC-09b29ea3)", async () => {
    const loose = await clearance("loose", ["loose.FCStd"], { distance: 0.1 });
    expect(loose.result.verdict).toBe("pass");
    expect(loose.pair("Sleeve", "Shaft").distance).toBeCloseTo(0.1, 6);
    const tight = await clearance("tight", ["loose.FCStd"], { distance: 0.15 });
    expect(tight.result.verdict).toBe("fail");
    const thick = await clearance("thick", ["thick.FCStd"], {});
    expect(thick.result.verdict).toBe("fail");
    const pair = thick.pair("Sleeve", "Shaft");
    expect(pair.overlap).toBeCloseTo(Math.PI * (5.1 ** 2 - 25) * 20, 3);
    expect(pair.where?.flat().map((v) => Math.round(v * 1000) / 1000)).toEqual([-5.1, -5.1, 0, 5.1, 5.1, 20]);
    const press = await clearance("press", ["thick.FCStd"], { overlapping: [["Sleeve", "Shaft"]] });
    expect(press.result.verdict).toBe("pass");
  }, 120_000);

  it("orders the pairs from the worst to the best, and leaves the tolerance range unknown (REQ-FUNC-09b29ea3)", async () => {
    const { result, found, pair } = await clearance("blocks", ["blocks.FCStd"], {
      distance: 0.5,
      tolerance: 0.1,
    });
    expect(result.verdict).toBe("fail");
    expect(found.pairs.map((p) => [p.first, p.second, p.status])).toEqual([
      ["Base", "Deep", "fail"],
      ["Base", "Inside", "fail"],
      ["Base", "Touching", "fail"],
      ["Base", "Apart", "unknown"],
    ]);
    expect(pair("Base", "Deep").overlap).toBeCloseTo(200, 6);
    expect(pair("Base", "Inside").overlap).toBeCloseTo(64, 6);
    expect(pair("Base", "Touching").distance).toBe(0);
    expect(pair("Base", "Apart").distance).toBeCloseTo(0.5, 6);
    expect(pair("Base", "Apart").nearest?.map((p) => p[2])).toEqual([10, 10.5]);
    expect([found.parts, found.farApart, found.leftOut]).toEqual([6, 11, 0]);
    expect((result.pictures as unknown[]).length).toBeGreaterThan(0);
    const assembly = unzipSync(
      new Uint8Array(await readFile(join(dir, "mechanical-results/blocks/assembly/assembly.FCStd"))),
    );
    expect(strFromU8(assembly["GuiDocument.xml"] as Uint8Array)).toContain('name="Touching"');
  }, 120_000);

  it("takes what the request declares as touching, overlapping or left out (REQ-FUNC-09b29ea3)", async () => {
    const meant = await clearance("meant", ["blocks.FCStd"], {
      touching: [["Base", "Touching"]],
      overlapping: [
        ["Base", "Deep"],
        ["Inside", "Base"],
      ],
    });
    expect(meant.result.verdict).toBe("pass");
    const wrong = await clearance("wrong", ["blocks.FCStd"], {
      only: ["Base"],
      leaveOut: [["Base", "Deep"], "Inside"],
      touching: [["Base", "Apart"]],
      overlapping: [["Base", "Touching"]],
    });
    expect(wrong.found.pairs.map((p) => [p.second, p.status])).toEqual([
      ["Touching", "fail"],
      ["Apart", "fail"],
    ]);
    expect([wrong.found.farApart, wrong.found.leftOut]).toEqual([1, 12]);
    expect(wrong.result.notChecked).toEqual([
      expect.stringMatching(/^12 pair\(s\) that the request left out: .*Base~Deep.*Deep~Inside/),
    ]);
    for (const request of [{ only: ["Bse"] }, { touching: [["Base", "Base"]] }]) {
      const r = run(dir, ["clearance", "--model", "blocks.FCStd", "--json", JSON.stringify(request)]);
      expect(r.code).toBe(2);
      expect(r.doc.errors?.[0]).toMatchObject({ code: "part" });
    }
  }, 120_000);

  it("gives the offset of a shifted hole between an FCStd and a STEP model (REQ-FUNC-4aa4859a)", async () => {
    const end = (part: string, x: number, z: number) => ({ part, position: [x, 10, z] });
    const holes = [
      { id: "bolt", first: end("plate", 10, 2), second: end("shifted", 10, 7) },
      { id: "wide", first: end("plate", 10, 2), second: end("shifted", 10, 7), tolerance: 0.5 },
      { id: "none", first: end("plate", 10, 2), second: end("shifted", 30, 7) },
      {
        id: "disc",
        first: { part: "disc", position: [30, 500, 0] },
        second: { part: "disc", position: [30, 500, 0] },
      },
      {
        id: "axis",
        first: { part: "disc", position: [5, 500, 0] },
        second: { part: "disc", position: [0, 509, 0] },
      },
    ];
    const place = { shifted: { position: [0, 0, 5] } };
    const { result, doc, pair } = await clearance("plates", ["plate.FCStd", "shifted.step", "disc.FCStd"], {
      place: { ...place, disc: { position: [0, 500, 0] } },
      holes,
      touching: [["plate", "shifted"]],
    });
    expect(pair("plate.Plate", "shifted.Plate")?.status).toBe("pass");
    expect(check(result, "hole-bolt")).toMatchObject({
      status: "fail",
      measured: { angle: 0, diameters: [6, 6] },
    });
    const { offset, shift } = check(result, "hole-bolt").measured as { offset: number; shift: number[] };
    expect(offset).toBeCloseTo(0.3, 5);
    expect(shift[0]).toBeCloseTo(0.3, 5);
    expect(check(result, "hole-wide")?.status).toBe("pass");
    expect(check(result, "hole-none")?.status).toBe("unknown");
    expect(check(result, "hole-disc")?.status).toBe("unknown");
    expect(check(result, "hole-axis")).toMatchObject({ status: "pass", measured: { diameters: [100, 100] } });
    expect((doc.clearance as { holes: Check[] }).holes.map((h) => h.id)).toContain("hole-bolt");
    expect(result.notChecked).toEqual([expect.stringContaining("plate stand")]);
    const tilted = await clearance("tilted", ["plate.FCStd", "shifted.step"], {
      place: { shifted: { position: [0, 0, 5], axis: "y", angle: 90 } },
      holes: [{ first: end("plate", 10, 2), second: { part: "shifted", position: [2, 10, -5.3] } }],
    });
    expect(check(tilted.result, "hole-1")).toMatchObject({ status: "fail", measured: { angle: 90 } });
  }, 120_000);

  it("judges one model at two places, turned, and tells when a source changed (REQ-FUNC-09b29ea3, REQ-FUNC-72257a27)", async () => {
    const models = ["shifted.step", "shifted.step"];
    // Turned about y, the plate stands on its short side and is 40 mm high.
    const standing = (z: number) => ({ "shifted-2": { position: [0, 0, z], axis: "y", angle: 90 } });
    const on = await clearance("on", models, { distance: 2, place: standing(45) });
    expect(on.pair("shifted.Plate", "shifted-2.Plate")).toMatchObject({ status: "fail", distance: 0 });
    const above = await clearance("above", models, { distance: 3, place: standing(48) });
    expect(above.result.verdict).toBe("pass");
    expect(above.pair("shifted.Plate", "shifted-2.Plate").distance).toBeCloseTo(3, 6);
    const fresh = () => run(dir, ["freshness", "--run", "mechanical-results/above"]).doc;
    expect(fresh().status).toBe("current");
    await writeFile(join(dir, "shifted.step"), `${await readFile(join(dir, "shifted.step"), "utf8")}\n`);
    expect(fresh()).toMatchObject({
      status: "stale",
      changed: [{ path: "shifted.step", reason: "changed" }],
    });
  }, 120_000);

  it("judges a part made of solids that touch each other (REQ-FUNC-09b29ea3)", async () => {
    const { found, pair, unknown } = await clearance("bought", ["bought.FCStd"], { distance: 2 });
    expect(unknown).toEqual([]);
    expect(pair("Motor", "Clamp").overlap).toBeCloseTo(100, 6);
    expect(pair("Motor", "Frame")).toMatchObject({ status: "pass", distance: 2 });
    expect(found.pairs).toHaveLength(3);
  }, 120_000);

  it("never passes an overlap that FreeCAD's boolean operation missed (REQ-FUNC-09b29ea3)", async () => {
    const { result, pair } = await clearance("hard", ["hard.FCStd"], {});
    expect(["fail", "unknown"]).toContain(pair("Rounded", "Hollow").status);
    expect(result.verdict).not.toBe("pass");
    const ring = await clearance("ring", ["ring.FCStd"], {});
    expect(ring.pair("Ring", "Lid")).toMatchObject({ status: "fail", overlap: expect.any(Number) });
    const turned = await clearance("reversed", ["reversed.FCStd"], {});
    expect(turned.pair("Turned", "Within").status).toBe("unknown");
    expect(check(turned.result, "pair-Turned~Within").detail).toContain("inside out");
    const valid = run(dir, ["validate", "--model", "reversed.FCStd"]);
    expect([valid.doc.verdict, valid.doc.failed]).toEqual(["fail", ["valid-Turned"]]);
  }, 120_000);

  it("passes a ball in its socket and a ring in its groove (REQ-FUNC-09b29ea3)", async () => {
    const { pair } = await clearance("ball", ["ball.FCStd"], {
      touching: [
        ["Ball", "Socket"],
        ["Seal", "Groove"],
      ],
    });
    expect(pair("Socket", "Ball")).toMatchObject({ status: "pass", distance: 0 });
    expect(pair("Groove", "Seal")).toMatchObject({ status: "pass", distance: 0 });
  }, 120_000);

  it("names what has no solid, unless the request leaves it out (REQ-FUNC-09b29ea3)", async () => {
    const { unknown } = await clearance("mixed", ["mixed.FCStd"], {});
    expect(unknown.map((c) => c.id).sort()).toEqual(["faces-Half", "mesh-Scan"]);
    const less = await clearance("less", ["mixed.FCStd"], { leaveOut: ["Scan"] });
    expect(less.unknown.map((c) => c.id)).toEqual(["faces-Half"]);
    expect(less.result.notChecked).toContainEqual("Scan, which the request left out");
  }, 120_000);

  it("finds no hole where there is only a rounded corner or a hole elsewhere on the axis (REQ-FUNC-4aa4859a)", async () => {
    const at = (part: string, position: number[]) => ({ part, position });
    const { result } = await clearance("corner", ["corner.FCStd"], {
      holes: [
        { id: "corner", first: at("Drilled", [5, 5, 7]), second: at("Plain", [5, 5, 2]) },
        { id: "above", first: at("Drilled", [5, 5, 7]), second: at("Drilled", [5, 5, 900]) },
        { id: "cross", first: at("Drilled", [5, 5, 7.5]), second: at("Drilled", [5, 35, 7.5]) },
      ],
    });
    expect(check(result, "hole-corner")).toMatchObject({ status: "unknown" });
    expect(check(result, "hole-corner").detail).toContain("Plain has no round face");
    expect(check(result, "hole-above")).toMatchObject({ status: "unknown" });
    expect(check(result, "hole-above").detail).toContain("the nearest one has the diameter 3");
    expect(check(result, "hole-cross")).toMatchObject({
      status: "fail",
      measured: { angle: 90, diameters: [3, 2] },
    });
  }, 120_000);

  it("reports what the time limit left open instead of failing the run (REQ-FUNC-09b29ea3)", async () => {
    const request = JSON.stringify({ touching: [["Pins", "Slab"]], tolerance: 0.02 });
    // Without a limit this takes about 20 s; one step in it cannot be stopped and needs 4 s.
    const limited = ["--time-limit", "20", "--run-id", "pins", "--json", request];
    const r = run(dir, ["clearance", "--model", "pins.FCStd", ...limited]);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    const pairs = ((await folder(dir, r.doc)).clearance as Clearance).pairs;
    expect(pairs.map((p) => p.status)).toEqual([expect.stringMatching(/fail|unknown/)]);
    const bed = run(dir, ["clearance", "--model", "bed.FCStd", "--time-limit", "12", "--run-id", "bed"]);
    expect(bed.code, bed.stdout + bed.stderr).toBe(0);
  }, 120_000);

  it("keeps the printed result within its limit and the failed checks in it (REQ-DATA-10208140)", () => {
    const code = `
import sys
sys.path.insert(0, sys.argv[1])
from freecad_support import report
pair = {"first": "a" * 60, "second": "b" * 60, "detail": "c" * 400}
report.emit({"failed": ["hole-%d" % i for i in range(30)], "clearance": {"holes": [dict(pair)] * 20, "pairs": [dict(pair)] * 10}})
`;
    const printed = spawnSync(python, ["-I", "-c", code, join(source, "scripts")], { encoding: "utf8" });
    expect(printed.stdout.length, printed.stderr).toBeLessThanOrEqual(11_000);
    const shown = JSON.parse(printed.stdout) as { failed: string[]; omitted: { holes: number } };
    expect(shown.failed).toHaveLength(30);
    expect(shown.omitted.holes).toBeGreaterThan(0);
  });

  it("knows a body by its own name, too, and prints pairs, not parts (REQ-FUNC-09b29ea3)", async () => {
    await build(
      dir,
      "bodies",
      `
for name, x in (("Shaft", 0), ("Wheel", 9)):
    body = doc.addObject("PartDesign::Body", name)
    body.newObject("PartDesign::AdditiveBox", "Stock" + name).Placement.Base.x = x`,
    );
    const touching = JSON.stringify({ overlapping: [["Shaft", "StockWheel"]] });
    const bodies = run(dir, ["clearance", "--model", "bodies.FCStd", "--json", touching]);
    expect(bodies.doc.verdict, bodies.stdout).toBe("pass");
    expect(bodies.doc.results).toBeUndefined();
    const two = JSON.stringify({ leaveOut: ["disc", "bodies.Wheel"] });
    const several = run(dir, [
      "clearance",
      "--model",
      "bodies.FCStd",
      "--model",
      "disc.FCStd",
      "--json",
      two,
    ]);
    expect(several.code, several.stdout).toBe(0);
  }, 120_000);

  it("takes a name for the part before the model of the same name (REQ-FUNC-09b29ea3)", async () => {
    const one = await clearance("one", ["Shaft.FCStd"], { overlapping: [["Shaft", "Sleeve"]] });
    expect(one.pair("Shaft", "Sleeve").status).toBe("pass");
    expect(one.pair("Sleeve", "Cap").status).toBe("fail");
    const request = JSON.stringify({ leaveOut: ["Shaft"] });
    const both = run(dir, [
      "clearance",
      "--model",
      "Shaft.FCStd",
      "--model",
      "disc.FCStd",
      "--json",
      request,
    ]);
    expect(both.doc.errors?.[0]?.message).toContain("is a model and also an object");
    const cap = await clearance("cap", ["Shaft.FCStd", "disc.FCStd"], { leaveOut: ["disc", "Shaft.Shaft"] });
    expect(cap.found.pairs.map((p) => [p.first, p.second])).toEqual([["Shaft.Sleeve", "Shaft.Cap"]]);
  }, 120_000);

  it("reports a pair with an open shape and a link as unknown, by name (REQ-FUNC-09b29ea3)", async () => {
    const { result, unknown } = await clearance("odd", ["odd.FCStd"], {});
    expect(result.verdict).toBe("unknown");
    expect(unknown.map((c) => c.id).sort()).toEqual([
      "link-Linked",
      "link-Scripted",
      "pair-Good~Open",
      "pair-Good~Shell",
      "pair-Open~Shell",
    ]);
    expect(check(result, "pair-Good~Open").detail).toContain("Open");
    expect(check(result, "pair-Good~Shell").detail).toContain("open surface");
  }, 120_000);
});
