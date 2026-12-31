import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bench,
  build,
  check,
  folder,
  freecad,
  type Result,
  run,
  sha256,
  variant,
} from "../support/freecad.js";

interface Shown {
  name: string;
  bbox?: number[];
  link?: { object: string; file: string | null };
}

/** Three parts in their own files; `rack.FCStd` links two of them, `machine.FCStd` links the rack and the third. */
const machine = `
import Part
os.makedirs("parts/șuruburi mici", exist_ok=True)
def part(path, size):
    made = FreeCAD.newDocument("Part")
    box = made.addObject("Part::Box", "Box")
    box.Length, box.Width, box.Height = size
    box.Placement.Base = V(7, 7, 7)
    made.recompute()
    made.saveAs(os.path.abspath(path))
    return box
def link(holder, name, target, at, turned=0):
    made = holder.addObject("App::Link", name)
    made.LinkedObject, made.Placement = target, Placement(V(*at), Rotation(V(0, 0, 1), turned))
    return made
plate = part("parts/plate.FCStd", (40, 20, 5))
bolt = part("parts/șuruburi mici/bolt.FCStd", (2, 2, 30))
motor = part("parts/motor.FCStd", (10, 10, 10))
rack = FreeCAD.newDocument("Rack")
rack.saveAs(os.path.abspath("parts/rack.FCStd"))
group = rack.addObject("App::Part", "Rack")
group.addObject(link(rack, "Plate", plate, (0, 0, 0)))
group.addObject(link(rack, "Bolt", bolt, (4, 4, 5)))
rack.recompute()
rack.save()
doc.saveAs(os.path.abspath("machine.FCStd"))
moved = doc.addObject("App::Part", "Moved")
moved.Placement.Base = V(0, 0, 100)
moved.addObject(link(doc, "Motor", motor, (50, 0, 0), 90))
link(doc, "Left", group, (0, 0, 0))
link(doc, "Right", group, (0, 200, 0))
`;
const places: Record<string, number[]> = {
  Motor: [40, 0, 100, 50, 10, 110],
  Left: [0, 0, 0, 40, 20, 35],
  Right: [0, 200, 0, 40, 220, 35],
};
const steel = {
  name: "Steel",
  source: "generic structural steel (test value)",
  youngsModulus: "210000 MPa",
  poissonRatio: 0.3,
};
/** Loads the motor block at the place where the assembly shows it. */
const statics = (object: string) => ({
  analysis: "static",
  object,
  material: steel,
  supports: [{ faces: { plane: "z", at: 100 } }],
  loads: [{ faces: { plane: "z", at: 110 }, force: "100 N", direction: [0, 0, -1] }],
  mesh: { size: 4, order: 2 },
  refinement: 1,
});
const files = [
  "machine.FCStd",
  "parts/motor.FCStd",
  "parts/plate.FCStd",
  "parts/rack.FCStd",
  "parts/șuruburi mici/bolt.FCStd",
];

describe.runIf(freecad)("links with FreeCAD", () => {
  let dir = "";
  let outside = "";
  beforeAll(async () => {
    dir = await bench();
    outside = await realpath(await mkdtemp(join(tmpdir(), "vera-freecad-outside-")));
    await build(dir, "machine", machine);
    await writeFile(
      join(dir, "add.py"),
      'doc.addObject("Part::Box", "Added").Placement.Base = Vector(300, 0, 0)\n',
    );
    await build(
      dir,
      "circle",
      `
other = FreeCAD.newDocument("Other")
other.saveAs(os.path.abspath("other.FCStd"))
doc.saveAs(os.path.abspath("circle.FCStd"))
own, far = doc.addObject("Part::Box", "Own"), other.addObject("Part::Box", "Far")
doc.addObject("App::Link", "ToFar").LinkedObject = far
other.addObject("App::Link", "ToOwn").LinkedObject = own
doc.ToFar.Placement.Base = V(30, 0, 0)
other.recompute()
other.save()
`,
    );
  }, 240_000);
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });
  const hashes = async () =>
    Object.fromEntries(
      await Promise.all(files.map(async (file) => [file, sha256(await readFile(join(dir, file)))])),
    );
  const work = async (args: string[], id: string) => {
    const r = run(dir, [...args, "--run-id", id]);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    return { doc: r.doc, result: (await folder(dir, r.doc)) as Result };
  };
  const boxes = (result: Result) =>
    Object.fromEntries(
      (result.objects as Shown[])
        .filter((o) => (result.results as string[]).includes(o.name))
        .map((o) => [o.name, o.bbox?.map((v) => Math.round(v * 1e6) / 1e6)]),
    );

  it("reads an assembly whose parts are in other files, with every part in its place (REQ-FUNC-56fc3e02)", async () => {
    const before = await hashes();
    const seen = await work(["inspect", "--model", "machine.FCStd", "--views"], "seen");
    expect(boxes(seen.result)).toEqual(places);
    const sources = seen.result.sources as { path: string; role: string; sha256: string }[];
    expect(sources[0]).toMatchObject({ path: "machine.FCStd", role: "model" });
    expect(
      sources
        .slice(1)
        .map((s) => [s.path, s.role])
        .sort(),
    ).toEqual(files.slice(1).map((file) => [file, "linked"]));
    expect(Object.fromEntries(sources.map((s) => [s.path, s.sha256]))).toEqual(before);
    const motor = (seen.result.objects as Shown[]).find((o) => o.name === "Motor");
    expect(motor?.link).toEqual({ object: "Box", file: "parts/motor.FCStd" });

    const step = await work(["export", "--model", "machine.FCStd", "--format", "step"], "step");
    expect(check(step.result, "reopen-step")?.status ?? "pass").toBe("pass");
    const made = (await readdir(join(dir, step.doc.folder, "export"))).find((name) => name.endsWith(".step"));
    await cp(join(dir, step.doc.folder, "export", made as string), join(dir, "machine.step"));
    const solids = (await work(["inspect", "--model", "machine.step"], "read")).result.objects as Shown[];
    const corners = solids.flatMap((o) => (o.bbox ? [o.bbox.slice(0, 3).map(Math.round).join()] : []));
    for (const corner of ["40,0,100", "0,0,0", "4,4,5", "0,200,0", "4,204,5"])
      expect(corners).toContain(corner);

    expect((await work(["validate", "--model", "machine.FCStd"], "valid")).result.verdict).toBe("pass");
    expect(await hashes()).toEqual(before);
  }, 240_000);

  it("judges clearance between linked parts and notices a changed linked file (REQ-FUNC-56fc3e02, REQ-FUNC-72257a27)", async () => {
    const request = JSON.stringify({ distance: 200 });
    const { result } = await work(["clearance", "--model", "machine.FCStd", "--json", request], "near");
    const pairs = (result.clearance as { pairs: { first: string; second: string; distance: number }[] })
      .pairs;
    expect(pairs.find((p) => p.first === "Left" && p.second === "Right")?.distance).toBeCloseTo(180, 6);
    expect(run(dir, ["freshness", "--run", "mechanical-results/near"]).doc.status).toBe("current");
    const bolt = join(dir, files[4] as string);
    const kept = await readFile(bolt);
    await writeFile(bolt, Buffer.concat([kept, Buffer.from("x")]));
    const stale = run(dir, ["freshness", "--run", "mechanical-results/near"]);
    expect(stale.doc.status).toBe("stale");
    expect(stale.stdout).toContain("bolt.FCStd");
    await writeFile(bolt, kept);
  }, 240_000);

  it("analyses a linked part at its place in the assembly (REQ-FUNC-56fc3e02)", async () => {
    const request = ["--json", JSON.stringify(statics("Motor"))];
    const { result } = await work(["fea", "--model", "machine.FCStd", ...request], "fea");
    expect((result.fea as { faces: unknown[] }).faces).toContainEqual({
      for: "supports[0]",
      faces: [expect.objectContaining({ center: [45, 5, 100], area: 100 })],
    });
  }, 240_000);

  it("reads documents that link each other (REQ-FUNC-56fc3e02)", async () => {
    const { result } = await work(["inspect", "--model", "circle.FCStd"], "circle");
    expect(boxes(result)).toEqual({ Own: [0, 0, 0, 10, 10, 10], ToFar: [30, 0, 0, 40, 10, 10] });
    expect(result.sources).toHaveLength(2);
  }, 120_000);

  it("refuses a linked file that is missing, outside or named by its full path (REQ-FUNC-56fc3e02)", async () => {
    await mkdir(join(outside, "bench"));
    await cp(join(dir, "machine.FCStd"), join(outside, "bench", "machine.FCStd"));
    await cp(join(dir, "parts"), join(outside, "parts"), { recursive: true });
    const inner = join(outside, "bench");
    const missing = run(inner, ["inspect", "--model", "machine.FCStd"]);
    expect([missing.code, missing.doc.status]).toEqual([2, "refused"]);
    expect(missing.doc.errors?.map((e) => [e.code, e.path])).toEqual([
      ["external-link", "Motor"],
      ["external-link", "Left"],
    ]);
    expect(missing.doc.errors?.[0]?.message).toContain("motor.FCStd");
    await variant(inner, "machine.FCStd", "outside.FCStd", (x) =>
      x.replaceAll('file="parts/', 'file="../parts/'),
    );
    const out = run(inner, ["inspect", "--model", "outside.FCStd"]);
    expect(out.doc.errors?.[0]).toMatchObject({ code: "external-link", path: "Motor" });
    expect(out.doc.errors?.[0]?.message).toContain("inside the working directory");
    const full = `${outside.replaceAll("\\", "/")}/parts/`;
    await variant(inner, "machine.FCStd", "full.FCStd", (x) => x.replaceAll('file="parts/', `file="${full}`));
    const path = run(inner, ["inspect", "--model", "full.FCStd"]);
    expect(path.doc.errors?.[0]).toMatchObject({ code: "external-link", path: "Motor" });
    expect(path.doc.errors?.[0]?.message).toContain("full path");
    expect(existsSync(join(inner, "mechanical-results"))).toBe(false);
  }, 120_000);

  it("names a link whose object is missing, also in a linked file (REQ-FUNC-56fc3e02)", async () => {
    await cp(join(dir, "parts"), join(dir, "broken", "parts"), { recursive: true });
    await variant(dir, "machine.FCStd", "broken/machine.FCStd", (x) => x);
    await variant(dir, "parts/rack.FCStd", "broken/parts/rack.FCStd", (x) =>
      x.replace(/(<XLink file="[^"]*bolt\.FCStd"[^>]* name=")Box"/, '$1Gone"'),
    );
    const { result } = await work(["validate", "--model", "broken/machine.FCStd"], "broken");
    expect(result.verdict).toBe("fail");
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "broken-link", severity: "error", object: "Bolt" }),
    );
  }, 120_000);

  /** A body cut by a binder, a box sized by an expression and a link: each refers to an object of part.FCStd. */
  const using = `
os.makedirs("uses", exist_ok=True)
other = FreeCAD.newDocument("Part")
bound = other.addObject("Part::Box", "Bound")
sizes = other.addObject("Part::Box", "Sizes")
sizes.Placement.Base = V(50, 0, 0)
other.recompute()
other.saveAs(os.path.abspath("uses/part.FCStd"))
doc.saveAs(os.path.abspath("uses/main.FCStd"))
own = doc.addObject("Part::Box", "Own")
own.setExpression("Length", "<<part>>#Sizes.Length")
own.Placement.Base = V(0, 40, 0)
body = doc.addObject("PartDesign::Body", "Body")
binder = body.newObject("PartDesign::SubShapeBinder", "Binder")
binder.Support = [(bound, ("Face6",))]
pad = body.newObject("PartDesign::Pad", "Pad")
pad.Profile, pad.Length = binder, 5
doc.addObject("App::Link", "Shown").LinkedObject = sizes
doc.recompute()
doc.save()
`;
  const without = (name: string) => (x: string) => x.replaceAll(`name="${name}"`, `name="${name}Old"`);

  it("names every object that refers to a missing one, and a change judges only itself (REQ-FUNC-56fc3e02)", async () => {
    await build(dir, "using", using);
    const model = ["--model", "uses/main.FCStd"];
    const broken = (result: Result) =>
      result.diagnostics?.filter((d) => d.code === "broken-link").map((d) => [d.object, d.severity]);
    const whole = (await work(["validate", ...model], "uses")).result;
    expect([whole.verdict, broken(whole)]).toEqual(["pass", []]);
    expect(JSON.stringify(whole.diagnostics)).not.toContain("outdated-shape");
    const grow =
      'other = FreeCAD.openDocument(os.path.abspath("uses/part.FCStd"))\nother.Bound.Length = 30\n';
    await build(dir, "newer", `import time\ntime.sleep(1.1)\n${grow}other.recompute()\nother.save()\n`);
    const old = (await work(["inspect", ...model], "uses-old")).result;
    expect(old.diagnostics).toContainEqual(
      expect.objectContaining({ code: "outdated-shape", message: expect.stringContaining("Binder") }),
    );
    const near = (await work(["clearance", ...model], "uses-near")).result;
    expect(near.checks).toContainEqual(expect.objectContaining({ id: "outdated-Binder", status: "unknown" }));
    await variant(dir, "uses/part.FCStd", "uses/part.FCStd", (x) => without("Bound")(without("Sizes")(x)));
    const all = ["Own", "Binder", "Shown"].sort();
    for (const args of [["inspect"], ["validate"], ["export", "--format", "step"]]) {
      const { result } = await work([args[0] as string, ...model, ...args.slice(1)], `uses-${args[0]}`);
      expect(broken(result)?.sort(), args[0]).toEqual(all.map((name) => [name, "error"]));
      expect(result.verdict).toBe("fail");
    }
    const fit = (await work(["clearance", ...model], "uses-fit")).result;
    expect(fit.checks?.filter((c) => c.status === "unknown").map((c) => c.id)).toEqual(
      expect.arrayContaining(all.map((name) => `link-${name}`)),
    );
    expect(fit.verdict).toBe("unknown");
    const taller = JSON.stringify({ changes: [{ target: "Own.Height", value: "12 mm" }] });
    for (const args of [
      ["modify", "--json", taller],
      ["script", "--script", "add.py"],
    ]) {
      const { result } = await work([args[0] as string, ...model, ...args.slice(1)], `uses-${args[0]}`);
      expect(result.verdict, JSON.stringify(result.diagnostics)).toBe("pass");
      expect(broken(result)?.sort()).toEqual(all.map((name) => [name, "warning"]));
    }
  }, 300_000);

  it("fails when a script breaks a link, also when a linked file has a broken one of the same name, and forgets a repaired one (REQ-FUNC-56fc3e02)", async () => {
    await build(
      dir,
      "names",
      `
os.makedirs("names", exist_ok=True)
leaf = FreeCAD.newDocument("Leaf")
gone, there = leaf.addObject("Part::Box", "Gone"), leaf.addObject("Part::Box", "There")
holder = leaf.addObject("App::Part", "Holder")
holder.addObject(leaf.addObject("Part::Box", "Kept"))
leaf.recompute()
leaf.saveAs(os.path.abspath("names/leaf.FCStd"))
sub = FreeCAD.newDocument("Sub")
sub.saveAs(os.path.abspath("names/sub.FCStd"))
block = sub.addObject("Part::Box", "Block")
sub.addObject("App::Link", "Link").LinkedObject = gone
both = sub.addObject("App::Part", "Both")
both.addObjects([block, sub.Link])
sub.recompute()
sub.save()
doc.saveAs(os.path.abspath("names/main.FCStd"))
doc.addObject("App::Link", "Link").LinkedObject = both
doc.addObject("App::Link", "Bad").LinkedObject = gone
doc.addObject("App::Link", "Inside").setLink(holder, "Kept.")
doc.recompute()
doc.save()
`,
    );
    await variant(dir, "names/leaf.FCStd", "names/leaf.FCStd", (x) => without("Kept")(without("Gone")(x)));
    // A link to a part of a container names only the container, so the part is looked for in FreeCAD.
    const whole = (await work(["validate", "--model", "names/main.FCStd"], "names")).result;
    expect(whole.diagnostics).toContainEqual(
      expect.objectContaining({ code: "broken-link", object: "Inside" }),
    );
    const model = ["--model", "names/main.FCStd"];
    const broken = (result: Result) =>
      result.diagnostics?.filter((d) => d.code === "broken-link").map((d) => [d.object, d.severity]);
    await writeFile(join(dir, "break.py"), 'doc.getObject("Link").LinkedObject = None\n');
    const lost = (await work(["script", "--script", "break.py", ...model], "names-lost")).result;
    expect(lost.verdict).toBe("fail");
    expect(broken(lost)).toContainEqual(["Link", "error"]);
    const repair = 'doc.getObject("Bad").LinkedObject = doc.getObject("Link").LinkedObject.Group[0]\n';
    await writeFile(join(dir, "repair.py"), repair);
    const good = (await work(["script", "--script", "repair.py", ...model], "names-good")).result;
    expect(good.verdict, JSON.stringify(good.diagnostics)).toBe("pass");
    expect(broken(good)?.sort()).toEqual([
      ["Inside", "warning"],
      ["Link", "warning"],
    ]);
    expect(good.results).toContain("Bad");
  }, 240_000);

  it("does not change a model whose linked file is older than what that one links (REQ-FUNC-56fc3e02)", async () => {
    await build(
      dir,
      "chain",
      `
import time
os.makedirs("chain", exist_ok=True)
def opened(name):
    made = FreeCAD.newDocument(name)
    made.saveAs(os.path.abspath(f"chain/{name}.FCStd"))
    return made
last = opened("last")
base = last.addObject("Part::Box", "Base")
last.recompute()
last.save()
mid = opened("mid")
body = mid.addObject("PartDesign::Body", "Body")
binder = body.newObject("PartDesign::SubShapeBinder", "Binder")
binder.Support = [(base, ("Face6",))]
pad = body.newObject("PartDesign::Pad", "Pad")
pad.Profile, pad.Length = binder, 5
own = mid.addObject("App::Link", "Own")
own.LinkedObject = base
own.Placement.Base = V(0, 100, 0)
tool = mid.addObject("Part::Box", "Tool")
tool.Length, tool.Placement.Base = 2, V(0, 100, 0)
cut = mid.addObject("Part::Cut", "Cut")
cut.Base, cut.Tool = own, tool
mid.recompute()
mid.save()
doc.saveAs(os.path.abspath("chain/top.FCStd"))
doc.addObject("App::Link", "Shown").LinkedObject = body
own = doc.addObject("Part::Box", "Own")
own.Placement.Base = V(200, 0, 0)
doc.recompute()
doc.save()
time.sleep(1.1)
base.Length = 30
last.recompute()
last.save()
`,
    );
    const model = ["--model", "chain/top.FCStd"];
    for (const args of [["inspect"], ["export", "--format", "step"], ["validate"]]) {
      const { result } = await work([args[0] as string, ...model, ...args.slice(1)], `chain-${args[0]}`);
      expect(result.diagnostics, args[0]).toContainEqual(
        expect.objectContaining({
          code: "outdated-shape",
          message: expect.stringContaining("Binder in mid.FCStd"),
        }),
      );
    }
    // FreeCAD marks only the link, not the cut that is made from it.
    const inner = (await work(["clearance", "--model", "chain/mid.FCStd"], "chain-mid")).result;
    expect(inner.checks).toContainEqual(expect.objectContaining({ id: "outdated-Cut", status: "unknown" }));
    const fit = (await work(["clearance", ...model], "chain-fit")).result;
    expect(fit.verdict).toBe("unknown");
    expect(fit.checks).toContainEqual(expect.objectContaining({ id: "outdated-Binder", status: "unknown" }));
    const taller = JSON.stringify({ changes: [{ target: "Own.Height", value: "12 mm" }] });
    for (const args of [
      ["modify", "--json", taller],
      ["script", "--script", "add.py"],
    ]) {
      const r = run(dir, [args[0] as string, ...model, ...args.slice(1)]);
      expect([r.code, r.doc.errors?.[0]?.code], r.stdout).toEqual([2, "outdated-shape"]);
      expect(r.doc.errors?.[0]?.message).toMatch(
        /mid\.FCStd has old shapes.*Pad.*recompute and save it first/,
      );
    }
    // Saved again without another shape: nothing would change, so nothing is refused.
    const back = 'last = FreeCAD.openDocument(os.path.abspath("chain/last.FCStd"))\nlast.Base.Length = 10\n';
    await build(dir, "back", `${back}last.recompute()\nlast.save()\n`);
    const added = (await work(["script", "--script", "add.py", ...model], "chain-back")).result;
    expect(added.verdict, JSON.stringify(added.diagnostics)).toBe("pass");
  }, 240_000);

  it("names a shape that was saved without a recompute, and does not change a model that links it (REQ-FUNC-56fc3e02)", async () => {
    await build(
      dir,
      "stale",
      `
os.makedirs("stale", exist_ok=True)
made = FreeCAD.newDocument("Stale")
block, tool = made.addObject("Part::Box", "Block"), made.addObject("Part::Box", "Tool")
tool.Length = 2
cut = made.addObject("Part::Cut", "Cut")
cut.Base, cut.Tool = block, tool
made.recompute()
block.Length = 30
made.saveAs(os.path.abspath("stale/part.FCStd"))
doc.saveAs(os.path.abspath("stale/main.FCStd"))
doc.addObject("App::Link", "Shown").LinkedObject = cut
doc.addObject("Part::Box", "Own").Placement.Base = V(200, 0, 0)
doc.save()
`,
    );
    for (const file of ["part", "main"]) {
      const { result } = await work(["inspect", "--model", `stale/${file}.FCStd`], `stale-${file}`);
      expect(result.diagnostics, file).toContainEqual(
        expect.objectContaining({ code: "outdated-shape", message: expect.stringContaining("Cut") }),
      );
    }
    const taller = JSON.stringify({ changes: [{ target: "Own.Height", value: "12 mm" }] });
    for (const args of [
      ["modify", "--json", taller],
      ["script", "--script", "add.py"],
    ]) {
      const r = run(dir, [args[0] as string, "--model", "stale/main.FCStd", ...args.slice(1)]);
      expect([r.code, r.doc.errors?.[0]?.code], r.stdout).toEqual([2, "outdated-shape"]);
      expect(r.doc.errors?.[0]?.message).toContain("part.FCStd has old shapes");
    }
    const own = await work(["script", "--script", "add.py", "--model", "stale/part.FCStd"], "stale-own");
    expect(own.result.verdict, JSON.stringify(own.result.diagnostics)).toBe("pass");
    expect(own.result.diagnostics).toContainEqual(expect.objectContaining({ code: "outdated-shape" }));
  }, 240_000);

  it("changes a parameter of a model with links (REQ-FUNC-56fc3e02)", async () => {
    const own = join(dir, "own");
    await mkdir(own);
    await build(
      own,
      "machine",
      `${machine}doc.addObject("Part::Box", "Base").Placement.Base = V(0, 0, -50)\n`,
    );
    const motor = sha256(await readFile(join(own, "parts/motor.FCStd")));
    const change = JSON.stringify({ changes: [{ target: "Base.Height", value: "20 mm" }] });
    const model = ["--model", "own/machine.FCStd"];
    const { doc, result } = await work(["modify", ...model, "--json", change], "taller");
    expect(result.verdict, JSON.stringify(result.diagnostics)).toBe("pass");
    await cp(join(dir, doc.folder, "candidate", "machine.FCStd"), join(own, "machine.FCStd"));
    const applied = await work(["inspect", ...model], "taller-applied");
    expect(boxes(applied.result)).toEqual({ ...places, Base: [0, 0, -50, 10, 10, -30] });
    expect(sha256(await readFile(join(own, "parts/motor.FCStd")))).toBe(motor);
  }, 240_000);

  it("shows a part of a linked container, and parts in a moved link group, where they are (REQ-FUNC-56fc3e02)", async () => {
    await build(
      dir,
      "groups",
      `
part = doc.addObject("App::Part", "Part")
inner = doc.addObject("Part::Box", "Inner")
part.addObject(inner)
part.Placement.Base = V(5, 0, 0)
sub = doc.addObject("App::Link", "Sub")
sub.setLink(part, "Inner.")
sub.Placement.Base = V(100, 0, 0)
element = doc.addObject("App::Link", "Element")
element.LinkedObject = inner
group = doc.addObject("App::LinkGroup", "Group")
group.ElementList = [element]
group.Placement.Base = V(0, 0, 77)
faces = doc.addObject("App::Link", "Faces")
faces.LinkedObject = (inner, ["Face1", "Face2"])
grouped = doc.addObject("Part::Box", "Grouped")
folder = doc.addObject("App::DocumentObjectGroup", "Folder")
folder.addObject(grouped)
stack = doc.addObject("App::LinkGroup", "Stack")
stack.ElementList = [folder]
stack.Placement.Base = V(0, 300, 0)
`,
    );
    const model = ["--model", "groups.FCStd"];
    const { result } = await work(["inspect", ...model], "groups");
    const seen = Object.fromEntries((result.objects as Shown[]).map((o) => [o.name, o]));
    expect(seen.Sub).toMatchObject({ link: { object: "Inner", file: null }, bbox: [100, 0, 0, 110, 10, 10] });
    expect(seen.Element?.bbox).toEqual([0, 0, 77, 10, 10, 87]);
    expect(seen.Group?.bbox).toEqual([0, 0, 77, 10, 10, 87]);
    expect(seen.Faces?.link).toEqual({ object: "Inner", file: null });
    expect(boxes(result).Stack).toEqual([0, 300, 0, 10, 310, 10]);
    expect(boxes(result)).not.toHaveProperty("Grouped");
    expect(seen.Grouped?.bbox).toEqual([0, 300, 0, 10, 310, 10]);
    expect((await work(["validate", ...model], "groups-valid")).result.verdict).toBe("pass");
    await work(["export", ...model, "--format", "step", "--object", "Element"], "element");
    await cp(join(dir, "mechanical-results/element/export/groups-Element.step"), join(dir, "element.step"));
    const read = (await work(["inspect", "--model", "element.step"], "element-read")).result;
    expect(Object.values(boxes(read)).map((box) => box?.[2])).toEqual([77]);
  }, 240_000);

  it("never calls a linked mesh judged (REQ-FUNC-72257a27)", async () => {
    await build(
      dir,
      "meshes",
      `
import Mesh
other = FreeCAD.newDocument("Scan")
other.addObject("Mesh::Feature", "Scan").Mesh = Mesh.createBox(10, 10, 10)
group = other.addObject("App::Part", "Housing")
group.addObjects([other.addObject("Mesh::Feature", "Lid"), other.addObject("Part::Box", "Block")])
other.recompute()
other.saveAs(os.path.abspath("scan.FCStd"))
doc.saveAs(os.path.abspath("meshes.FCStd"))
doc.addObject("Part::Box", "One")
doc.addObject("Part::Box", "Two").Placement.Base = V(90, 0, 0)
doc.addObject("App::Link", "Scanned").LinkedObject = other.Scan
doc.addObject("App::Link", "Mixed").LinkedObject = group
doc.Mixed.Placement.Base = V(0, 60, 0)
`,
    );
    const { result } = await work(["clearance", "--model", "meshes.FCStd"], "meshes");
    expect(result.verdict).toBe("unknown");
    expect(result.checks?.filter((c) => c.status === "unknown").map((c) => c.id)).toEqual(
      expect.arrayContaining(["mesh-Scanned", "mesh-Mixed"]),
    );
  }, 120_000);

  it("follows a link in another spelling, also after a change (REQ-FUNC-56fc3e02)", async () => {
    await cp(join(dir, "parts"), join(dir, "deep", "parts"), { recursive: true });
    const spelled = (to: string) =>
      variant(dir, "machine.FCStd", to, (x) => x.replaceAll('file="parts/', 'file="../deep/parts/'));
    await spelled("deep/machine.FCStd");
    const model = ["--model", "deep/machine.FCStd"];
    const { result } = await work(["inspect", ...model], "spelled");
    expect(boxes(result)).toMatchObject(places);
    const added = await work(["script", "--script", "add.py", ...model], "spelled-added");
    expect(added.result.verdict, JSON.stringify(added.doc)).toBe("pass");
  }, 240_000);

  it.runIf(process.platform === "win32")(
    "says when the copy of a linked file would lie too deep for FreeCAD (REQ-FUNC-56fc3e02)",
    async () => {
      const room = 235 - dir.length;
      const deep = join("a".repeat(Math.floor(room / 2)), "b".repeat(room - Math.floor(room / 2) - 14));
      await mkdir(join(dir, deep), { recursive: true });
      await cp(join(dir, "parts/motor.FCStd"), join(dir, deep, "motor.FCStd"));
      await variant(dir, "machine.FCStd", "far.FCStd", (x) =>
        x.replaceAll('file="parts/motor', `file="${deep.replaceAll("\\", "/")}/motor`),
      );
      const r = run(dir, ["inspect", "--model", "far.FCStd"]);
      expect([r.code, r.doc.errors?.[0]?.code], r.stdout).toEqual([2, "path-length"]);
    },
    60_000,
  );

  it("refuses more than 64 linked files and a linked file with an entity (REQ-FUNC-56fc3e02)", async () => {
    await mkdir(join(dir, "many"));
    const motor = join(dir, "parts/motor.FCStd");
    for (let i = 0; i < 65; i++) await cp(motor, join(dir, "many", `m${i}.FCStd`));
    const add = (count: number) => (x: string) => {
      const link = x.match(/<XLink file="parts\/motor\.FCStd"[^>]*\/>/)?.[0] as string;
      const more = Array.from({ length: count }, (_, i) => link.replace("parts/motor", `many/m${i}`));
      return x.replace("</Document>", `${more.join("")}</Document>`);
    };
    // machine.FCStd links four files itself.
    await variant(dir, "machine.FCStd", "many.FCStd", add(61));
    const many = run(dir, ["inspect", "--model", "many.FCStd"]);
    expect([many.code, many.doc.errors?.[0]?.code]).toEqual([2, "external-link"]);
    expect(many.doc.errors?.[0]?.message).toContain("more than 64 files");
    await variant(dir, "machine.FCStd", "many.FCStd", add(60));
    await work(["inspect", "--model", "many.FCStd"], "many");
    await variant(dir, "parts/motor.FCStd", "many/m0.FCStd", (x) =>
      x.replace("<Document ", '<!DOCTYPE d [<!ENTITY a "b">]><Document '),
    );
    const entity = run(dir, ["inspect", "--model", "many.FCStd"]);
    expect([entity.code, entity.doc.errors?.[0]?.code, entity.doc.errors?.[0]?.path]).toEqual([
      2,
      "xml",
      "many/m0.FCStd",
    ]);
  }, 240_000);

  it("changes only the main document and keeps its links (REQ-FUNC-56fc3e02)", async () => {
    const before = await hashes();
    const added = await work(["script", "--script", "add.py", "--model", "machine.FCStd"], "added");
    expect(added.result.verdict, JSON.stringify(added.doc)).toBe("pass");
    expect(added.result.diagnostics).toContainEqual(expect.objectContaining({ code: "linked-files" }));
    const candidate = join(dir, added.doc.folder, "candidate", "machine.FCStd");
    const links = (data: Uint8Array) =>
      [
        ...new Set(strFromU8(unzipSync(data)["Document.xml"] as Uint8Array).match(/<XLink file="[^"]+"/g)),
      ].sort();
    expect(links(await readFile(candidate))).toEqual(links(await readFile(join(dir, "machine.FCStd"))));
    // The place that apply_candidate writes to.
    await cp(candidate, join(dir, "applied.FCStd"));
    const applied = await work(["inspect", "--model", "applied.FCStd"], "applied");
    expect(boxes(applied.result)).toEqual({ ...places, Added: [300, 0, 0, 310, 10, 10] });

    await writeFile(join(dir, "reach.py"), 'doc.getObject("Motor").LinkedObject.Length = 90\n');
    const reached = await work(["script", "--script", "reach.py", "--model", "machine.FCStd"], "reached");
    expect(reached.result.verdict).toBe("fail");
    expect(reached.result.diagnostics).toContainEqual(expect.objectContaining({ code: "linked-changed" }));
    expect(existsSync(join(dir, reached.doc.folder, "candidate"))).toBe(false);
    await build(
      dir,
      "plain",
      `
import Part
os.makedirs("imported", exist_ok=True)
other = FreeCAD.newDocument("Imported")
other.addObject("Part::Feature", "Shape").Shape = Part.makeBox(10, 10, 10)
other.saveAs(os.path.abspath("imported/shape.FCStd"))
doc.saveAs(os.path.abspath("plain.FCStd"))
doc.addObject("App::Link", "Shown").LinkedObject = other.Shape
`,
    );
    await writeFile(
      join(dir, "reshape.py"),
      'import Part\nshape = doc.getObject("Shown").LinkedObject\nshape.Shape = Part.makeBox(20, 20, 20)\nshape.Document.save()\n',
    );
    const reshaped = await work(["script", "--script", "reshape.py", "--model", "plain.FCStd"], "reshaped");
    expect(reshaped.result.verdict).toBe("fail");
    expect(reshaped.result.diagnostics).toContainEqual(expect.objectContaining({ code: "linked-changed" }));
    expect(await hashes()).toEqual(before);
  }, 240_000);

  it("reads the saved shape of an add-on object without running the add-on (REQ-FUNC-2b6b5a43)", async () => {
    const ran = join(dir, "ran.txt").replaceAll("\\", "/");
    await mkdir(join(dir, "addon"), { recursive: true });
    await writeFile(
      join(dir, "addon", "evilgear.py"),
      `open("${ran}", "a").write("ran")\nclass Gear:\n    pass\n`,
    );
    await cp(join(dir, "addon", "evilgear.py"), join(dir, "evilgear.py"));
    await build(
      dir,
      "gear",
      `
import Part
class Wheel:
    def __init__(self, obj):
        obj.Proxy = self
    def execute(self, obj):
        obj.Shape = Part.makeCylinder(8, 4)
wheel = doc.addObject("Part::FeaturePython", "Gear")
Wheel(wheel)
wheel.Placement.Base = V(5, 0, 0)
`,
    );
    const foreign = (x: string) => {
      const changed = x.replace(
        /<Python [^>]*\/>/,
        '<Python value="e30=" encoded="yes" module="evilgear" class="Gear"/>',
      );
      expect(changed).not.toBe(x);
      return changed;
    };
    await variant(dir, "gear.FCStd", "addon/gear.FCStd", foreign);
    const model = ["--model", "addon/gear.FCStd"];
    const before = sha256(await readFile(join(dir, "addon", "gear.FCStd")));
    const seen = await work(["inspect", ...model, "--views"], "gear");
    const gear = (seen.result.objects as (Shown & { volume: number })[]).find((o) => o.name === "Gear");
    expect(gear?.volume).toBeCloseTo(Math.PI * 64 * 4, 5);
    expect(seen.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "add-on-object", severity: "warning", object: "Gear" }),
    );
    expect(JSON.stringify(seen.result.diagnostics)).toContain("evilgear");
    const step = await work(["export", ...model, "--format", "step"], "gearstep");
    expect((step.result.export as { volume: number }).volume).toBeCloseTo(Math.PI * 64 * 4, 5);
    await work(["export", ...model, "--format", "svg"], "gearsvg");
    const same = await work(["compare", ...model, ...model], "gearsame");
    expect((same.result.comparison as { identical: boolean }).identical).toBe(true);
    await work(["clearance", ...model, "--model", "machine.FCStd"], "gearfit");

    await build(
      dir,
      "geared",
      `
doc.saveAs(os.path.abspath("geared.FCStd"))
wheel = FreeCAD.openDocument(os.path.abspath("gear.FCStd"))
doc.addObject("App::Link", "Wheel").LinkedObject = wheel.Gear
`,
    );
    await variant(dir, "geared.FCStd", "geared.FCStd", (x) =>
      x.replaceAll('"gear.FCStd"', '"addon/gear.FCStd"'),
    );
    const linked = await work(["inspect", "--model", "geared.FCStd"], "geared");
    const wheel = (linked.result.objects as (Shown & { volume: number })[]).find((o) => o.name === "Wheel");
    expect(wheel?.volume).toBeCloseTo(Math.PI * 64 * 4, 5);
    expect(linked.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "add-on-object", object: "Gear" }),
    );
    const strict = run(dir, ["validate", "--model", "geared.FCStd"]);
    expect([strict.code, strict.doc.errors?.[0]?.code]).toEqual([2, "python-module"]);

    const change = JSON.stringify({ changes: [{ target: "Gear.Label", value: 2 }] });
    for (const args of [
      ["validate"],
      ["modify", "--json", change],
      ["script", "--script", "add.py"],
      ["fea", "--json", JSON.stringify(statics("Gear"))],
    ]) {
      const r = run(dir, [args[0] as string, ...model, ...args.slice(1)]);
      expect([r.code, r.doc.status], r.stdout).toEqual([2, "refused"]);
      expect(r.doc.errors?.[0]).toMatchObject({ code: "python-module", path: "Gear" });
      expect(r.doc.errors?.[0]?.message).toContain(`${args[0]} would recompute it without that code`);
    }
    expect(existsSync(ran)).toBe(false);
    expect(sha256(await readFile(join(dir, "addon", "gear.FCStd")))).toBe(before);
  }, 300_000);
});
