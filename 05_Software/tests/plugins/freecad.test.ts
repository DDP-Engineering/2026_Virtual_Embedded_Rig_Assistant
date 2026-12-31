import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  bench,
  build,
  cap,
  check,
  dark,
  folder,
  freecad,
  holder,
  orange,
  picture,
  python,
  type Result,
  run,
  script,
  sha256,
  source,
  twoParts,
  variant,
  windows,
} from "../support/freecad.js";
import { installOfficialPluginFixture } from "../support/official-plugin-catalog.js";

const plugins = new URL("../../plugins/", import.meta.url);
let fakeInstall = "";

beforeAll(async () => {
  fakeInstall = await realpath(await mkdtemp(join(tmpdir(), "vera-freecad-install-")));
  await mkdir(join(fakeInstall, "bin"));
  for (const [mod, file] of [
    ["Draft", "draftobjects/__init__.py"],
    ["Draft", "draftobjects/wire.py"],
    ["Spreadsheet", "Spreadsheet.py"],
  ] as const) {
    await mkdir(join(fakeInstall, "Mod", mod, file, ".."), { recursive: true });
    await writeFile(join(fakeInstall, "Mod", mod, file), "");
  }
});
afterAll(async () => {
  await rm(fakeInstall, { recursive: true, force: true });
});

it("publishes the official freecad package with a pinned FreeCAD, its rules, skill and pack (REQ-PLAT-3bdd7944, REQ-SEC-b0a5fc73)", async () => {
  const m: PluginManifest = parse(await readFile(join(source, "plugin.yaml"), "utf8"));
  expect(validatePluginManifest(m).issues).toEqual([]);
  expect(m.ecosystem).toBe("mechanical");
  expect(Object.keys(m.programs)).toEqual(["freecadcmd", "freecad-tool"]);
  expect(m.programs["freecad-tool"]?.uses).toEqual(["freecadcmd"]);
  const install = m.programs.freecadcmd?.install as {
    download: Record<string, { url: string; sha256: string; bytes?: number; path: string }>;
    find: Record<string, string[]>;
  };
  expect(install.download["windows-x64"]).toEqual({
    url: "https://github.com/FreeCAD/FreeCAD/releases/download/1.1.4/FreeCAD_1.1.4-Windows-x86_64-py311.7z",
    sha256: "4828741fc91ee37fafcdb97a1abacb18b04ba451ac4372d9ff7a7349b36f4d6d",
    bytes: 418088341,
    path: "FreeCAD_1.1.4-Windows-x86_64-py311/bin/freecadcmd.exe",
  });
  expect(install.find.linux).toContain("/usr/bin/freecadcmd");
  const risk = (program: string, args: string[]) => classifyCommand(m.rules ?? [], program, args).risk;
  expect(risk("freecadcmd", ["--version"])).toBe("blocked");
  expect(risk("freecadcmd", ["x.py"])).toBe("blocked");
  expect(risk("freecadcmd", ["--safe-mode", "-c", "print(1)"])).toBe("blocked");
  for (const op of ["inspect", "validate", "modify", "export", "compare", "freshness", "fea"])
    expect(risk("freecad-tool", [op, "--model", "a.FCStd"])).toBe("safe");
  for (const op of ["generate", "fit"])
    expect(risk("freecad-tool", [op, "--model", "a.FCStd"])).not.toBe("safe");
  for (const args of [
    ["script", "--script", "a.py", "--new", "part"],
    ["script", "--new", "inspect", "--script=a.py", "--json", "{}"],
  ])
    expect(risk("freecad-tool", args)).toBe("device-write");
  const [ruled] = (m.rules ?? []).filter((rule) => rule.match === "freecad-tool script *");
  expect(ruled?.note).toMatch(/with your rights.*not confined.*files.*programs/);
  expect(risk("freecad-tool", ["--version"])).toBe("safe");
  const readme = await readFile(join(source, "README.md"), "utf8");
  for (const text of [
    "FreeCAD 1.1.4",
    "4828741fc91ee37fafcdb97a1abacb18b04ba451ac4372d9ff7a7349b36f4d6d",
    "LGPL",
    "--safe-mode",
  ])
    expect(readme).toContain(text);
  for (const language of ["en", "ro", "de", "fr"])
    expect(existsSync(join(source, "help", `${language}.md`))).toBe(true);
  const catalog = parse(await readFile(new URL("catalog.yaml", plugins), "utf8"));
  expect(catalog.official).toContain("freecad");
  const packs = parse(await readFile(new URL("packs.yaml", plugins), "utf8"));
  expect(packs.find((pack: { id: string }) => pack.id === "mechanical")?.groups).toContainEqual({
    name: "Parametric CAD (FreeCAD)",
    plugins: ["freecad"],
    default: true,
  });
  expect(await core.checkCatalogSource(fileURLToPath(plugins))).toEqual([]);
  const version = spawnSync(python, ["-I", script, "--version"], { encoding: "utf8" });
  expect(version.stdout.trim()).toBe(`freecad-tool ${m.version}`);
  const root = await realpath(await mkdtemp(join(tmpdir(), "vera-freecad-skill-")));
  try {
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await installOfficialPluginFixture(store, source);
    const installed = await store.load("freecad");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const skill = (await skills.read("plugin", "mechanical-cad")).content;
    for (const text of ["freecad-tool script", "modify", "apply_candidate", "unit", "never"])
      expect(skill).toContain(text);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

describe("the FreeCAD version (REQ-PLAT-3bdd7944)", () => {
  const search = (installs: Record<string, string>, where = "folders") => {
    const code = `
import atexit, json, os, shutil, sys, tempfile
sys.path.insert(0, sys.argv[1])
from freecad_support import engine
from freecad_support.request import Refused
installs = json.loads(sys.argv[2])
base = os.path.realpath(tempfile.mkdtemp())
atexit.register(shutil.rmtree, base)
name = "freecadcmd.exe" if sys.platform == "win32" else "freecadcmd"
paths = {}
for folder, text in installs.items():
    os.makedirs(os.path.join(base, folder, "bin"))
    path = os.path.normpath(os.path.join(base, folder, "bin", name))
    open(path, "w").close()
    paths[path] = text
class Done:
    stderr = ""
    def __init__(self, stdout): self.stdout = stdout
engine.subprocess.run = lambda command, **_: Done(paths[command[0]])
os.makedirs(os.path.join(base, "Programs"), exist_ok=True)
os.environ.update(PATH="", ProgramFiles=base, LOCALAPPDATA=base)
os.environ.pop("VERA_PROGRAM_FREECADCMD", None)
if sys.argv[3] == "path-first":
    os.environ["PATH"] = os.path.dirname(next(iter(paths)))
elif sys.platform != "win32" or sys.argv[3] == "path":
    os.environ["PATH"] = os.pathsep.join(os.path.dirname(p) for p in [*paths, *paths])
try:
    print(engine.locate().version)
except Refused as error:
    print(error.problems[0].message)
`;
    const done = spawnSync(
      python,
      ["-I", "-c", code, join(source, "scripts"), JSON.stringify(installs), where],
      { encoding: "utf8" },
    );
    expect(done.stderr).toBe("");
    return done.stdout.trim();
  };

  it("declares in plugin.yaml the span of the series that the tool accepts", async () => {
    const m: PluginManifest = parse(await readFile(join(source, "plugin.yaml"), "utf8"));
    const code =
      "import sys; sys.path.insert(0, sys.argv[1]); from freecad_support import engine; print(engine.SUPPORTED)";
    const listed = spawnSync(python, ["-I", "-c", code, join(source, "scripts")], { encoding: "utf8" });
    const series = [...listed.stdout.matchAll(/\((\d+), (\d+)\)/g)].map((one) => [
      Number(one[1]),
      Number(one[2]),
    ]);
    expect(series).toEqual([
      [1, 1],
      [26, 3],
    ]);
    const { range, match } = m.programs.freecadcmd?.version ?? {};
    expect(range).toBe(">=1.1,<26.4");
    for (const text of ["26.3", "26.3.0", "1.1.4"])
      expect(new RegExp(match as string).exec(`FreeCAD ${text} Revision: 1`)?.[1]).toBe(text);
  });

  it("passes over an unsupported version and reads versions of two and three numbers", () => {
    expect(search({ "FreeCAD 27.0": "FreeCAD 27.0.1", "FreeCAD 1.1": "FreeCAD 1.1.4 Revision: 2" })).toBe(
      "1.1.4",
    );
    expect(search({ "FreeCAD 26.3": "FreeCAD 26.3 Revision: 2" })).toBe("26.3");
  });

  it("prefers a supported program on the PATH over a newer folder", () => {
    expect(search({ "FreeCAD 1.1": "FreeCAD 1.1.4", "FreeCAD 26.3": "FreeCAD 26.3.0" }, "path-first")).toBe(
      "1.1.4",
    );
  });

  it("names an installation that several places list only once", () => {
    expect(search({ "FreeCAD 1.0": "FreeCAD 1.0.2" }, "path").match(/1\.0\.2/g)).toHaveLength(1);
  });

  it.runIf(windows)("takes the highest supported folder by number, across both program folders", () => {
    expect(search({ "FreeCAD 1.1": "FreeCAD 1.1.4", "Programs/FreeCAD 26.3": "FreeCAD 26.3.0" })).toBe(
      "26.3.0",
    );
    expect(search({ "FreeCAD 1.1.9": "FreeCAD 1.1.9", "FreeCAD 1.1.10": "FreeCAD 1.1.10" })).toBe("1.1.10");
  });

  it("names the found and the supported versions when none is supported", () => {
    const message = search({ "FreeCAD 27.0": "FreeCAD 27.0.1", "FreeCAD 1.0": "FreeCAD 1.0.2" });
    for (const text of ["27.0.1", "1.0.2", "1.1", "26.3", "Install"]) expect(message).toContain(text);
  });
});

describe("refusals before FreeCAD runs (REQ-DATA-10208140)", () => {
  const offline = () => ({
    VERA_PROGRAM_FREECADCMD: join(fakeInstall, "bin", windows ? "freecadcmd.exe" : "freecadcmd"),
  });
  it("refuses unknown operations and malformed changes with exit 2 and names each problem", async () => {
    const dir = await bench();
    try {
      for (const operation of ["generate", "fit"]) {
        const r = run(dir, [operation, "--json", "{}"], offline());
        expect(r.code, operation).toBe(2);
        expect(r.stderr).toContain(`invalid choice: '${operation}'`);
      }
      const wider = { target: "Parameters.length", value: "70 mm" };
      const cases: [unknown, string][] = [
        [{ changes: [wider], extra: 1 }, "extra"],
        [{}, "changes"],
        [{ changes: [] }, "changes"],
        [{ changes: [{ target: "Parameters.length" }] }, "changes[0]"],
        [{ changes: [{ ...wider, target: "length" }] }, "changes[0].target"],
        [{ changes: [wider, { ...wider, value: null }] }, "changes[1].value"],
        [{ changes: [wider, wider] }, "changes[1].target"],
      ];
      for (const [body, path] of cases) {
        const r = run(dir, ["modify", "--model", "beam.FCStd", "--json", JSON.stringify(body)], offline());
        expect(r.code, JSON.stringify(body)).toBe(2);
        expect(r.doc.status).toBe("refused");
        expect(r.doc.errors?.map((e) => e.path).join(" ")).toContain(path);
      }
      const moved = JSON.stringify({ changes: [{ target: "Hole.Placement.Base.x", value: "70 mm" }] });
      expect(
        run(dir, ["modify", "--model", "beam.FCStd", "--json", moved], offline()).doc.errors?.[0]?.message,
      ).toMatch(/to move an object,.*use script/);
      const change = ["--json", JSON.stringify({ changes: [wider] })];
      expect(
        run(dir, ["modify", "--model", "beam.FCStd", "--run-id", "../x", ...change], offline()).code,
      ).toBe(2);
      expect(run(dir, ["modify", "--model", "two-parts.json", ...change], offline()).code).toBe(2);
      expect(existsSync(join(dir, "mechanical-results"))).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("refuses documents that would run code from outside FreeCAD before FreeCAD opens them (REQ-SEC-4d378493)", async () => {
    const dir = await bench();
    try {
      await variant(dir, "draft-wire.FCStd", "evil-module.FCStd", (x) =>
        x.replace('module="draftobjects.wire"', 'module="evil"'),
      );
      const header = Buffer.from("(ipdb\nset_trace\n").toString("base64");
      await variant(dir, "draft-wire.FCStd", "pickle.FCStd", (x) =>
        x.replace(
          'value="IldpcmUi" encoded="yes" module="draftobjects.wire" class="Wire"',
          `value="${header}" encoded="yes" json="yes"`,
        ),
      );
      await variant(dir, "draft-wire.FCStd", "pickle-plain.FCStd", (x) =>
        x.replace(
          'value="IldpcmUi" encoded="yes" module="draftobjects.wire" class="Wire"',
          'value="(ipdb&#10;set_trace&#10;"',
        ),
      );
      await variant(dir, "draft-wire.FCStd", "module-only.FCStd", (x) =>
        x.replace(
          'value="IldpcmUi" encoded="yes" module="draftobjects.wire" class="Wire"',
          'value="IldpcmUi" encoded="yes" module="draftobjects.wire"',
        ),
      );
      await variant(dir, "draft-wire.FCStd", "doctype.FCStd", (x) =>
        x.replace("<Document ", '<!DOCTYPE d [<!ENTITY e "x">]>\n<Document '),
      );
      await variant(dir, "draft-wire.FCStd", "xlink.FCStd", (x) =>
        x.replace(
          '<Property name="Label" type="App::PropertyString"',
          '<Property name="Other" type="App::PropertyXLink">\n<XLink file="other.FCStd" stamp="" name="Box"/>\n</Property>\n<Property name="Label" type="App::PropertyString"',
        ),
      );
      const offline = {
        VERA_PROGRAM_FREECADCMD: join(fakeInstall, "bin", windows ? "freecadcmd.exe" : "freecadcmd"),
      };
      for (const [file, code] of [
        ["evil-module.FCStd", "python-module"],
        ["pickle.FCStd", "pickle"],
        ["pickle-plain.FCStd", "pickle"],
        ["module-only.FCStd", "python-module"],
        ["doctype.FCStd", "xml"],
        ["xlink.FCStd", "external-link"],
      ] as const) {
        const reads = code === "python-module" || code === "pickle";
        const r = run(dir, [reads ? "validate" : "inspect", "--model", file], offline);
        expect(r.code, file).toBe(2);
        expect(r.doc.errors?.[0]?.code, file).toBe(code);
        if (reads) {
          expect(r.doc.errors?.[0]?.message, file).toContain("validate would recompute it without that code");
          expect(run(dir, ["inspect", "--model", file], offline).doc.errors?.[0]?.code, file).toBe("engine");
        }
        if (code !== "xml") {
          const owner = code === "external-link" ? "Document" : "Wire";
          expect(r.doc.errors?.[0]?.path, file).toBe(owner);
          const named = code === "external-link" ? "Document in xlink.FCStd links" : `Object ${owner}`;
          expect(r.doc.errors?.[0]?.message, file).toContain(named);
        }
      }
      const ok = run(dir, ["inspect", "--model", "draft-wire.FCStd"], offline);
      expect(ok.code).toBe(2);
      expect(ok.doc.errors?.[0]?.code).toBe("engine");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe.runIf(freecad)("with FreeCAD", () => {
  let dir = "";
  let made: Result;
  beforeAll(async () => {
    dir = await bench();
    const r = twoParts(dir, "made");
    expect(r.code, r.stdout + r.stderr).toBe(0);
    made = await folder(dir, r.doc);
  }, 600_000);
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });
  const model = (runId: string, name: string, ext = "FCStd") =>
    `mechanical-results/${runId}/candidate/${name}.${ext}`;

  it("makes a model of two parts whose volumes and places match the hand values (REQ-FUNC-801c0cc9)", async () => {
    expect(made.kind).toBe("freecad-result");
    expect(made.verdict).toBe("pass");
    for (const c of made.checks ?? []) expect(c.status, JSON.stringify(c)).toBe("pass");
    for (const id of ["reopen-fcstd", "reopen-step", "valid-Holder", "valid-Cap", "declared-size"])
      expect(check(made, id), id).toBeDefined();
    expect(made.results).toEqual(["Holder", "Cap"]);
    const objects = made.objects as { name: string; volume: number; bbox: number[] }[];
    for (const [name, volume, box] of [
      ["Holder", holder, [0, 0, 0, 60, 40, 20]],
      ["Cap", cap, [0, 0, 20, 60, 40, 23]],
    ] as const) {
      const part = objects.find((o) => o.name === name);
      expect(part?.volume, name).toBeCloseTo(volume, 3);
      expect(
        part?.bbox.map((v) => Number(v.toFixed(6))),
        name,
      ).toEqual(box);
    }
    const state = JSON.parse(await readFile(join(dir, "mechanical-results/made/state.json"), "utf8"));
    expect(state).toMatchObject({
      kind: "freecad-state",
      format: 1,
      operation: "script",
      source: null,
      verdict: "pass",
    });
    expect(state.candidate.sha256).toBe(sha256(await readFile(join(dir, model("made", "two-parts")))));
    expect(existsSync(join(dir, model("made", "two-parts", "step")))).toBe(true);
  });

  it("draws an A3 sheet with four views, scale, unit and title block (REQ-FUNC-6b5ff17a)", async () => {
    const svg = await readFile(join(dir, "mechanical-results/made/drawing.svg"), "utf8");
    expect(svg).toContain('width="420mm"');
    for (const id of ["view-front", "view-top", "view-right", "view-iso"])
      expect(svg).toContain(`id="${id}"`);
    expect(svg).toMatch(/Scale 1:\d+|Scale \d+:1/);
    expect(svg).toContain("Units mm");
    expect(svg).toContain("First angle projection");
    expect(svg).toContain("two-parts");
    expect(svg).toMatch(/FreeCAD (1\.1|26\.3)\./);
    expect(svg).toContain(">60<");
  });

  it("draws pictures of the model from two corners, from above and of each object (REQ-FUNC-fbbad301)", async () => {
    const pictures = made.pictures as { path: string; shows: string }[];
    expect(pictures.map((p) => p.path)).toEqual([
      "views/iso.png",
      "views/iso-back.png",
      "views/top.png",
      "views/object-Holder.png",
      "views/object-Cap.png",
    ]);
    for (const { path, shows } of pictures) {
      const seen = await picture(join(dir, "mechanical-results/made", path));
      expect(seen.size, path).toEqual([1024, 768]);
      expect(seen.filled, path).toBeGreaterThan(0.15);
      expect(seen.filled, path).toBeLessThan(0.95);
      expect(seen.where(dark).count, path).toBeGreaterThan(1000);
      expect(shows).toMatch(/^(the model|only Holder|only Cap), seen from /);
    }
    const summary = run(dir, ["inspect", "--model", model("made", "two-parts"), "--views"]).doc;
    expect((summary.pictures as { path: string }[]).map((p) => p.path)).toContain("views/iso.png");
    expect((summary.files as string[]).filter((path) => path.endsWith(".png"))).toEqual([]);
    expect(summary.files).toContain("views/iso.svg");
  });

  it("draws every part where the document shows it, and nothing that a surface hides (REQ-FUNC-fbbad301)", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "vera-pictures-")));
    const code = `
import json, os, sys
sys.dont_write_bytecode = True
sys.path.insert(0, ${JSON.stringify(join(source, "scripts/freecad_support/worker"))})
import FreeCAD, Part, vera_facts, vera_pictures
from FreeCAD import Vector as V
def draw(name, results, seconds=60):
    pictures = []
    try:
        vera_pictures.write(results, name, pictures, seconds)
        return [p["path"] for p in pictures]
    except vera_pictures.PictureError as error:
        return [str(error), len(pictures)]
said = {}
said["boss"] = draw("boss", [("Plate", Part.makeBox(60, 40, 5)), ("Boss", Part.makeCylinder(3, 2, V(50, 30, 5)))])
said["sheet"] = draw("sheet", [("Sheet", Part.makeBox(1200, 800, 1.5).cut(Part.makeBox(300, 200, 0.7, V(450, 300, 0))))])
knob = Part.makeCylinder(8, 10).cut(Part.makeCylinder(1.6, 10))
said["knob"] = draw("knob", [("Knob", knob)])
said["panel"] = draw("panel", [("Knob", knob), ("Panel", Part.makeBox(600, 400, 3, V(50, 0, 0)))])
doc = FreeCAD.newDocument("Placed")
for index in (0, 1):
    part, box = doc.addObject("App::Part", "Part"), doc.addObject("Part::Box", "Box")
    box.Length = box.Width = box.Height = 30
    part.addObject(box)
    part.Placement.Base = V(60 * index, 0, 0)
doc.recompute()
said["placed"] = draw("placed", [(o.Name, vera_facts.global_shape(o)) for o in vera_facts.results(doc)])
said["late"] = draw("late", [("Plate", Part.makeBox(60, 40, 5))], 0.5)
holes = Part.makeCompound([Part.makeCylinder(1, 5, V(5 + 4 * x, 5 + 4 * y, 0)) for x in range(12) for y in range(8)])
said["many"] = draw("many", [(f"Plate{i}", Part.makeBox(60, 40, 5).cut(holes)) for i in range(30)], 10)
with open("said.json", "w") as handle:
    json.dump(said, handle)
sys.stdout.flush()
os._exit(0)
`;
    try {
      await writeFile(join(home, "probe.py"), code);
      const done = spawnSync(freecad as string, ["--safe-mode", "probe.py"], {
        cwd: home,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 120_000,
      });
      const said = JSON.parse(
        await readFile(join(home, "said.json"), "utf8").catch(() => `"${done.stdout + done.stderr}"`),
      );
      const view = (folder: string, name: string) => picture(join(home, folder, "views", `${name}.png`));
      const top = (await view("boss", "top")).where(orange);
      expect(top.x).toBeGreaterThan(0.7);
      expect(top.y).toBeLessThan(0.4);
      const iso = (await view("boss", "iso")).where(orange);
      expect(iso.count).toBeGreaterThan(500);
      expect(iso.x).toBeGreaterThan(0.7);
      expect((await view("boss", "iso-back")).where(orange).count).toBe(0);
      expect((await view("sheet", "top")).where(dark, 0.2).count).toBe(0);
      expect((await view("sheet", "iso-back")).where(dark, 0.3).count).toBeGreaterThan(300);
      expect(await readFile(join(home, "panel/views/object-Knob.png"))).toEqual(
        await readFile(join(home, "knob/views/iso.png")),
      );
      const placed = await view("placed", "top");
      expect(placed.width / placed.height).toBeCloseTo(3, 1);
      expect(said.late).toEqual(["there was not enough time to draw them", 0]);
      expect(said.many).toEqual(["there was not enough time to draw them", 0]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  }, 180_000);

  it("keeps a passing run with a warning when the pictures cannot be drawn (REQ-FUNC-fbbad301)", () => {
    const change = '{"changes":[{"target":"Parameters.length","value":"70 mm"}]}';
    const args = ["modify", "--model", model("made", "two-parts"), "--json", change];
    const done = run(dir, args, { VERA_TEST: "1", VERA_FREECAD_TEST_PICTURES: "1" });
    expect(done.code, done.stdout).toBe(0);
    expect(done.doc.verdict).toBe("pass");
    expect(done.doc.pictures).toEqual([]);
    expect(done.doc.diagnostics).toEqual([
      expect.objectContaining({
        code: "pictures",
        severity: "warning",
        message: expect.stringContaining("forced"),
      }),
    ]);
  });

  it("inspects FCStd and STEP models without changing them (REQ-FUNC-fd678c98, REQ-SEC-b0a5fc73)", async () => {
    const fcstd = model("made", "two-parts");
    const before = sha256(await readFile(join(dir, fcstd)));
    const mtime = (await stat(join(dir, fcstd))).mtimeMs;
    const r = run(dir, ["inspect", "--model", fcstd]);
    expect(r.code, r.stdout).toBe(0);
    const result = await folder(dir, r.doc);
    const parameters = result.parameters as { target: string; value: number; unit: string }[];
    expect(parameters).toContainEqual(
      expect.objectContaining({ target: "Parameters.bossHeight", value: 15, unit: "mm" }),
    );
    expect(parameters).toContainEqual(
      expect.objectContaining({ target: "Parameters.seat", value: 20, expression: "thickness + bossHeight" }),
    );
    const objects = result.objects as { name: string; bbox?: number[] }[];
    expect(objects.map((o) => o.name)).toEqual(expect.arrayContaining(["Holder", "Cap", "Parameters"]));
    const box = (name: string) =>
      objects.find((o) => o.name === name)?.bbox?.map((v) => Number(v.toFixed(6)));
    expect(box("Holder")).toEqual([0, 0, 0, 60, 40, 20]);
    expect(box("Cap")).toEqual([0, 0, 20, 60, 40, 23]);
    expect(r.doc).toMatchObject({
      size: [60, 40, 23],
      results: [
        { name: "Holder", bbox: [0, 0, 0, 60, 40, 20], solids: 1 },
        { name: "Cap", bbox: [0, 0, 20, 60, 40, 23], solids: 1 },
      ],
    });
    expect(await readFile(join(dir, r.doc.folder, "report.md"), "utf8")).toContain(
      "Overall size: [60.0, 40.0, 23.0] mm.",
    );
    expect(sha256(await readFile(join(dir, fcstd)))).toBe(before);
    expect((await stat(join(dir, fcstd))).mtimeMs).toBe(mtime);
    const log = await readFile(join(dir, r.doc.folder, "freecad.log"), "utf8");
    expect(log).toContain("--safe-mode");
    const step = run(dir, ["inspect", "--model", model("made", "two-parts", "step")]);
    expect(step.code, step.stdout).toBe(0);
    const solids = ((await folder(dir, step.doc)).objects as { solids: number; result: boolean }[])
      .filter((o) => o.result)
      .reduce((n, o) => n + o.solids, 0);
    expect(solids).toBe(2);
  });

  it("validates a model and reports conflicting sketch constraints (REQ-FUNC-810a736e)", async () => {
    const fcstd = model("made", "two-parts");
    const before = sha256(await readFile(join(dir, fcstd)));
    const good = run(dir, ["validate", "--model", fcstd]);
    expect(good.code).toBe(0);
    expect(sha256(await readFile(join(dir, fcstd)))).toBe(before);
    expect(good.doc.verdict).toBe("pass");
    const bad = run(dir, ["validate", "--model", "conflict-sketch.FCStd"]);
    expect(bad.code).toBe(0);
    expect(bad.doc.verdict).toBe("fail");
    const diagnostics = (await folder(dir, bad.doc)).diagnostics ?? [];
    expect(diagnostics).toContainEqual(
      expect.objectContaining({ code: "sketch-conflicting", object: "Profile" }),
    );
    expect(JSON.stringify(diagnostics)).toContain("[1, 2]");
  });

  it("modifies a parameter on a copy with a parameter, geometry and identity diff (REQ-FUNC-d89c5ca7)", async () => {
    const fcstd = model("made", "two-parts");
    const before = sha256(await readFile(join(dir, fcstd)));
    const r = run(dir, [
      "modify",
      "--model",
      fcstd,
      "--run-id",
      "taller",
      "--json",
      '{"changes":[{"target":"Parameters.bossHeight","value":"20 mm"}]}',
    ]);
    expect(r.code, r.stdout).toBe(0);
    const result = await folder(dir, r.doc);
    expect(result.verdict).toBe("pass");
    for (const id of ["unchanged-properties", "object-identity", "valid-Holder", "valid-Cap", "reopen-step"])
      expect(check(result, id)?.status, id).toBe("pass");
    expect(result.changes).toContainEqual(
      expect.objectContaining({ target: "Parameters.bossHeight", before: "15 mm", after: "20 mm" }),
    );
    expect(result.parameterChanges).toEqual([
      { target: "Parameters.bossHeight", before: "15 mm", after: "20 mm" },
      { target: "Parameters.seat", before: "20 mm", after: "25 mm" },
      { target: "Boss.Height", before: "20 mm", after: "25 mm" },
      { target: "Bore.Height", before: "20 mm", after: "25 mm" },
    ]);
    const objects = result.objects as { name: string; volume: number; bbox: number[] }[];
    const part = (name: string) => objects.find((o) => o.name === name);
    expect(part("Holder")?.volume).toBeCloseTo(holder + 135 * Math.PI, 3);
    expect(part("Cap")?.volume).toBeCloseTo(cap, 3);
    expect(part("Cap")?.bbox[5]).toBeCloseTo(28, 6);
    const views = join(dir, "mechanical-results/taller/views");
    const [after, earlier] = [
      await picture(join(views, "iso.png")),
      await picture(join(views, "before-iso.png")),
    ];
    expect(earlier.width).toBe(after.width);
    expect(earlier.height).toBeLessThan(after.height);
    expect((result.pictures as { path: string }[]).map((p) => p.path)).toEqual(
      expect.arrayContaining(["views/before-iso-back.png", "views/before-top.png", "views/object-Cap.png"]),
    );
    const state = JSON.parse(await readFile(join(dir, "mechanical-results/taller/state.json"), "utf8"));
    expect(state.source).toEqual({ path: fcstd, sha256: before });
    expect(sha256(await readFile(join(dir, fcstd)))).toBe(before);
  });

  it("changes and exports parts that stand inside moved containers (REQ-FUNC-d89c5ca7, REQ-FUNC-681d8093)", async () => {
    await build(
      dir,
      "placed",
      `
body = doc.addObject("PartDesign::Body", "Body")
body.Placement.Base = V(40, 0, 0)
body.newObject("PartDesign::AdditiveBox", "Pad")
part = doc.addObject("App::Part", "Group")
part.Placement = Placement(V(0, 0, 100), Rotation(V(0, 0, 1), 90))
box = doc.addObject("Part::Box", "Block")
box.Placement.Base = V(7, 0, 0)
part.addObject(box)`,
    );
    const change = '{"changes":[{"target":"Block.Length","value":"20 mm"}]}';
    const changed = run(dir, ["modify", "--model", "placed.FCStd", "--json", change, "--run-id", "placed"]);
    expect(changed.code, changed.stdout).toBe(0);
    expect(changed.doc.verdict, changed.stdout).toBe("pass");
    const block = ((await folder(dir, changed.doc)).objects as { name: string; bbox?: number[] }[]).find(
      (o) => o.name === "Block",
    );
    expect(block?.bbox?.map((value) => Math.round(value * 1e6) / 1e6 + 0)).toEqual([-10, 7, 100, 0, 27, 110]);
    const step = await folder(
      dir,
      run(dir, ["inspect", "--model", model("placed", "placed", "step"), "--run-id", "placed-step"]).doc,
    );
    const boxes = Object.fromEntries(
      (step.objects as { label: string; bbox?: number[] }[]).map((o) => [
        o.label,
        o.bbox?.map((value) => Math.round(value * 1e6) / 1e6 + 0),
      ]),
    );
    expect(boxes.Pad).toEqual([40, 0, 0, 50, 10, 10]);
    expect(boxes.Block).toEqual([-10, 7, 100, 0, 27, 110]);
    const whole = run(dir, [
      ...["export", "--model", "placed.FCStd", "--format", "step", "--run-id", "placed-whole"],
    ]);
    expect(whole.code, whole.stdout).toBe(0);
    const same = await folder(
      dir,
      run(dir, [
        ...["compare", "--model", "placed.FCStd", "--run-id", "placed-same"],
        ...["--model", "mechanical-results/placed-whole/export/placed.step"],
      ]).doc,
    );
    expect((same.comparison as { boolean: unknown }).boolean).toEqual({
      onlyFirst: 0,
      onlySecond: 0,
      common: 2000,
    });
    const single = run(dir, [
      ...["export", "--model", "placed.FCStd", "--object", "Block", "--format", "step"],
      ...["--run-id", "placed-block"],
    ]);
    expect(single.code, single.stdout).toBe(0);
    const again = await folder(
      dir,
      run(dir, [
        ...["inspect", "--model", "mechanical-results/placed-block/export/placed-Block.step"],
        ...["--run-id", "placed-block-step"],
      ]).doc,
    );
    expect((again.objects as { bbox?: number[] }[])[0]?.bbox?.map((v) => Math.round(v) + 0)).toEqual([
      -10, 7, 100, 0, 17, 110,
    ]);
  });

  it("reports unmapped, expression-bound, unit-less and part-destroying changes without a candidate (REQ-FUNC-dc95c47e, REQ-FUNC-d89c5ca7)", async () => {
    const fcstd = model("made", "two-parts");
    const cases: [string, string][] = [
      ['{"changes":[{"target":"Parameters.noSuchAlias","value":"1 mm"}]}', "unmapped-parameter"],
      ['{"changes":[{"target":"Plate.Length","value":"70 mm"}]}', "expression-bound"],
      ['{"changes":[{"target":"Parameters.seat","value":"30 mm"}]}', "expression-bound"],
      ['{"changes":[{"target":"Parameters.thickness","value":3}]}', "unit-required"],
      ['{"changes":[{"target":"Parameters.thickness","value":"3"}]}', "unit-required"],
      ['{"changes":[{"target":"Parameters.hole","value":"80 mm"}]}', "no-solid"],
    ];
    for (const [body, code] of cases) {
      const r = run(dir, ["modify", "--model", fcstd, "--json", body]);
      expect(r.code, r.stdout).toBe(0);
      expect(r.doc.verdict).toBe("fail");
      const result = await folder(dir, r.doc);
      expect(result.diagnostics?.map((d) => d.code)).toContain(code);
      if (code === "expression-bound")
        expect(JSON.stringify(result.diagnostics)).toMatch(/Parameters\.length|thickness \+ bossHeight/);
      expect(existsSync(join(dir, r.doc.folder, "state.json"))).toBe(false);
      expect(existsSync(join(dir, r.doc.folder, "candidate"))).toBe(false);
    }
  });

  it("changes a model that holds a defect of its own, and says so (REQ-FUNC-d89c5ca7, REQ-FUNC-38d73ee1)", async () => {
    await build(
      dir,
      "defect",
      `
import Part
parts = [Part.makeBox(10, 10, 10), Part.makeBox(10, 10, 10, V(5, 0, 0))]
doc.addObject("Part::Feature", "Overlapping").Shape = Part.makeCompound(parts)
doc.addObject("Part::Box", "Free").Placement.Base = V(0, 50, 0)
near, far = doc.addObject("Part::Box", "Near"), doc.addObject("Part::Box", "Distant")
near.Placement.Base, far.Placement.Base = V(0, 100, 0), V(20, 100, 0)
doc.addObject("Part::Compound", "Apart").Links = [near, far]`,
    );
    await writeFile(join(dir, "longer.py"), "doc.Free.Length = 12\n");
    const change = '{"changes":[{"target":"Free.Length","value":"12 mm"}]}';
    for (const args of [
      ["modify", "--json", change],
      ["script", "--script", "longer.py"],
    ]) {
      const r = run(dir, [...args, "--model", "defect.FCStd"]);
      expect(r.doc.verdict, r.stdout).toBe("pass");
      expect(r.doc.diagnostics).toEqual([
        expect.objectContaining({ code: "defect-before", severity: "warning", object: "Overlapping" }),
      ]);
    }
    const caused = change.replace("Free", "Near").replace("12 mm", "25 mm");
    const r = run(dir, ["modify", "--model", "defect.FCStd", "--json", caused]);
    expect([r.doc.verdict, r.doc.failed], r.stdout).toEqual(["fail", ["valid-Apart"]]);
  }, 120_000);

  it("exports STEP, BREP, STL and SVG and refuses an unknown object (REQ-FUNC-681d8093)", async () => {
    const fcstd = model("made", "two-parts");
    const before = sha256(await readFile(join(dir, fcstd)));
    const volumes: number[] = [];
    for (const format of ["step", "brep"]) {
      const r = run(dir, ["export", "--model", fcstd, "--format", format]);
      expect(r.code, r.stdout).toBe(0);
      const result = await folder(dir, r.doc);
      volumes.push((result.export as { rereadVolume: number }).rereadVolume);
    }
    for (const v of volumes) expect(v).toBeCloseTo(holder + cap, 3);
    const stl = run(dir, ["export", "--model", fcstd, "--format", "stl", "--object", "Cap"]);
    expect(stl.code, stl.stdout).toBe(0);
    const printed = await folder(dir, stl.doc);
    expect((printed.export as { triangles: number }).triangles).toBeGreaterThan(10);
    expect(stl.doc.verdict).toBe("pass");
    expect(String((stl.doc.files as string[])[0])).toMatch(/-Cap\.stl$/);
    for (const id of ["stl-closed", "stl-manifold", "stl-oriented", "stl-volume"])
      expect(check(printed as Result, id)?.status, id).toBe("pass");
    expect(run(dir, ["export", "--model", fcstd, "--format", "svg"]).code).toBe(0);
    const unknown = run(dir, ["export", "--model", fcstd, "--format", "step", "--object", "Nope"]);
    expect(unknown.code).toBe(2);
    expect(unknown.doc.errors?.[0]?.code).toBe("object");
    expect(sha256(await readFile(join(dir, fcstd)))).toBe(before);
  });

  it("compares two models by object and boolean volume (REQ-FUNC-b2efac82)", async () => {
    const a = model("made", "two-parts");
    const b = model("taller", "two-parts");
    expect(existsSync(join(dir, b))).toBe(true);
    const r = run(dir, ["compare", "--model", a, "--model", b]);
    expect(r.code, r.stdout).toBe(0);
    const comparison = (await folder(dir, r.doc)).comparison as {
      parameters: { target: string; first: string; second: string }[];
      objects: { name: string; volumeDelta: number }[];
      boolean: { onlyFirst: number; onlySecond: number; common: number };
    };
    expect(comparison.parameters).toContainEqual(
      expect.objectContaining({ target: "Parameters.bossHeight", first: "15 mm", second: "20 mm" }),
    );
    const delta = 135 * Math.PI;
    expect(comparison.objects.find((o) => o.name === "Holder")?.volumeDelta).toBeCloseTo(delta, 3);
    expect(comparison.objects.find((o) => o.name === "Cap")?.volumeDelta).toBeCloseTo(0, 6);
    expect(r.doc).toMatchObject({
      identical: false,
      comparison: { objects: [{ name: "Cap" }, { name: "Holder" }], boolean: comparison.boolean },
    });
    const same = run(dir, ["compare", "--model", a, "--model", a]);
    const self = (await folder(dir, same.doc)).comparison as { identical: boolean };
    expect(self.identical).toBe(true);
  });

  it("stops FreeCAD at the time limit and publishes no run folder (REQ-REL-15dd76f9)", async () => {
    const fcstd = model("made", "two-parts");
    const before = sha256(await readFile(join(dir, fcstd)));
    const r = run(dir, ["inspect", "--model", fcstd, "--run-id", "slow", "--time-limit", "5"], {
      VERA_TEST: "1",
      VERA_FREECAD_TEST_SLEEP: "60",
    });
    expect(r.code, r.stdout).toBe(3);
    expect(r.doc.errors?.[0]?.code).toBe("timeout");
    expect(existsSync(join(dir, "mechanical-results/slow"))).toBe(false);
    expect(sha256(await readFile(join(dir, fcstd)))).toBe(before);
    const leftovers = (await readdir(join(dir, "mechanical-results"))).filter((name) => name.startsWith("."));
    expect(leftovers).toEqual([]);
  }, 120_000);

  it("fails a run whose candidate does not reopen (REQ-FUNC-801c0cc9)", () => {
    const r = twoParts(dir, "broken", { VERA_TEST: "1", VERA_FREECAD_TEST_TRUNCATE: "1" });
    expect(r.code, r.stdout).toBe(3);
    expect(existsSync(join(dir, "mechanical-results/broken"))).toBe(false);
  }, 300_000);

  it("reports which source of an earlier run changed or is gone (REQ-FUNC-72257a27)", async () => {
    const freshness = (runId: string) =>
      run(dir, ["freshness", "--run", `mechanical-results/${runId}`]).doc as unknown;
    expect(freshness("made")).toMatchObject({ status: "current", sources: 2, changed: [] });
    const first = "two-parts.FCStd";
    await cp(join(dir, model("made", "two-parts")), join(dir, first));
    const change = ["--json", '{"changes":[{"target":"Parameters.width","value":"44 mm"}]}'];
    expect(run(dir, ["modify", "--model", first, ...change, "--run-id", "wider"]).code).toBe(0);
    expect(run(dir, ["inspect", "--model", first, "--run-id", "seen"]).code).toBe(0);
    await cp(join(dir, model("wider", "two-parts")), join(dir, first));
    for (const runId of ["wider", "seen"])
      expect(freshness(runId)).toMatchObject({
        status: "stale",
        changed: [{ path: first, role: "model", reason: "changed" }],
      });
    const request = await readFile(join(dir, "two-parts.json"), "utf8");
    await writeFile(join(dir, "two-parts.json"), request.replace('"60 mm"', '"61 mm"'));
    await rm(join(dir, "two-parts.py"));
    expect(freshness("made")).toMatchObject({
      status: "stale",
      changed: [
        { path: "two-parts.py", role: "script", reason: "missing" },
        { path: "two-parts.json", role: "request", reason: "changed" },
      ],
    });
    const notRun = run(dir, ["freshness", "--run", "mechanical-results"]);
    expect(notRun.code).toBe(2);
    expect(notRun.doc.errors?.[0]?.code).toBe("run");
  }, 300_000);
});

describe("script refusals before FreeCAD runs (REQ-FUNC-38d73ee1)", () => {
  it("refuses a request that is malformed or leaves out a unit, and a script that is not a .py file", async () => {
    const dir = await bench();
    try {
      await writeFile(join(dir, "part.py"), "");
      await writeFile(join(dir, "part.txt"), "");
      const refused = (request: unknown, args = ["--script", "part.py", "--new", "part"]) =>
        run(dir, ["script", ...args, "--json", JSON.stringify(request)]);
      for (const [request, path, message] of [
        [{ parameters: { width: "40" } }, "parameters.width", /without a unit: write "40 mm"/],
        [{ parameters: { "a b": 1 } }, "parameters.a b", /parameter name/],
        [{ parameters: { a: [1] } }, "parameters.a", /number, a length/],
        [{ expect: { weight: 1 } }, "expect.weight", /Unknown key/],
        [{ expect: { size: [1, 2] } }, "expect.size", /three positive numbers/],
        [{ expect: { solids: true } }, "expect.solids", /whole number/],
        [
          { expect: { holes: [{ diameter: 3, axis: "w", position: [0, 0, 0] }] } },
          "expect.holes[0]",
          /axis is/,
        ],
        [{ code: "x" }, "code", /Unknown key/],
      ] as const) {
        const r = refused(request);
        expect(r.code, r.stdout).toBe(2);
        expect(r.doc.errors?.[0]?.path).toBe(path);
        expect(r.doc.errors?.[0]?.message).toMatch(message);
      }
      expect(refused({}, ["--script", "part.txt", "--new", "part"]).doc.errors?.[0]?.message).toMatch(/\.py/);
      expect(refused({}, ["--script", "part.py"]).stderr).toMatch(/--new --model/);
      expect(existsSync(join(dir, "mechanical-results"))).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe.runIf(freecad)("scripts with FreeCAD", () => {
  let dir = "";
  // biome-ignore lint/suspicious/noExplicitAny: a request's values are read field by field
  let examples: { title: string; code: string; request: Record<string, any> }[] = [];
  beforeAll(async () => {
    dir = await bench();
    const text = await readFile(join(source, "skills/mechanical-cad/references/scripts.md"), "utf8");
    examples = [
      ...text.matchAll(/^## (.+)\n[\s\S]*?```python\n([\s\S]*?)```\n\n```json\n([\s\S]*?)```/gm),
    ].map((m) => ({
      title: m[1] as string,
      code: m[2] as string,
      request: JSON.parse(m[3] as string),
    }));
  });
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });
  async function make(name: string, code: string, request: unknown, args = ["--new", name]) {
    await writeFile(join(dir, `${name}.py`), code);
    const input = ["--json", JSON.stringify(request), "--run-id", name];
    const r = run(dir, ["script", "--script", `${name}.py`, ...args, ...input]);
    return { ...r, result: r.code === 0 ? await folder(dir, r.doc) : r.doc };
  }
  const candidate = (name: string, stem = name) => `mechanical-results/${name}/candidate/${stem}.FCStd`;
  const shown = async (path: string) => {
    const xml = strFromU8(unzipSync(new Uint8Array(await readFile(path)))["GuiDocument.xml"] as Uint8Array);
    const views = xml.matchAll(
      /<ViewProvider name="(\w+)"(?:(?!<\/ViewProvider>)[\s\S])*?name="Visibility"[^>]*>\s*<Bool value="(\w+)"/g,
    );
    expect(xml).toContain(`<ViewProviderData Count="${xml.split("<ViewProvider name=").length - 1}">`);
    return { xml, parts: [...views].filter((m) => m[2] === "true").map((m) => m[1]) };
  };
  const example = (title: string) => examples.find((e) => e.title.startsWith(title)) as (typeof examples)[0];

  it("runs every example of the skill against dimensions calculated by hand (REQ-FUNC-38d73ee1, REQ-FUNC-f35aa280)", async () => {
    expect(examples.map((e) => e.title.split(":")[0])).toEqual([
      "Plate with a slot and countersunk holes",
      "Milled block",
      "Turned part",
      "Repeated feature",
      "Bent tube",
      "Tray with thin walls",
      "Several parts",
      "Change an existing model",
    ]);
    for (const [index, { title, code, request }] of examples.slice(0, -1).entries()) {
      const { code: exit, stdout, result } = await make(`example-${index}`, code, request);
      expect(exit, `${title}: ${stdout}`).toBe(0);
      expect(result.verdict, `${title}: ${stdout}`).toBe("pass");
      const declared = (result.checks ?? []).filter((c) => c.id.startsWith("declared-"));
      expect(declared).toHaveLength(3 + (request.expect.holes?.length ?? 0));
      expect(declared.every((c) => c.status === "pass" && c.detail?.includes("declared by the agent"))).toBe(
        true,
      );
      expect(result.diagnostics?.filter((d) => d.severity !== "info")).toEqual([]);
    }
    const folderPath = join(dir, "mechanical-results/example-0");
    expect(await readFile(join(folderPath, "script.py"), "utf8")).toBe(examples[0]?.code);
    const state = JSON.parse(await readFile(join(folderPath, "state.json"), "utf8"));
    expect(state).toMatchObject({ operation: "script", source: null, verdict: "pass" });
    expect(state.changes).toEqual(["script example-0.py", "new model example-0"]);
    const report = await readFile(join(folderPath, "report.md"), "utf8");
    expect(report).toContain("ran in FreeCAD with the user's rights");
    expect(report).toMatch(/## Not checked\n\n- round holes or inner roundings with diameters 4\.5, 8 mm/);
  }, 300_000);

  it("makes a variant with other parameters and drills a finished model without touching the rest (REQ-FUNC-38d73ee1)", async () => {
    const plate = example("Plate");
    const parameters = {
      ...plate.request.parameters,
      length: "10 cm",
      width: "60 mm",
      hole: "5.5 mm",
      head: "11 mm",
    };
    const volume =
      6 * (100 * 60 - 22 * 8 - Math.PI * 16) -
      4 * Math.PI * (2.75 ** 2 * (6 - 2.75) + (2.75 / 3) * (2.75 ** 2 + 2.75 * 5.5 + 5.5 ** 2));
    const expected = { size: [100, 60, 6], volume, solids: 1 };
    const wide = await make("wide", plate.code, { parameters, expect: expected });
    expect(wide.result.verdict, wide.stdout).toBe("pass");
    expect(wide.result.inputs).toEqual({ parameters, expect: { ...expected, holes: [] } });
    const wrong = await make("wrong", plate.code, {
      parameters,
      expect: { ...expected, size: [100, 61, 6] },
    });
    expect(wrong.result.verdict).toBe("fail");
    expect(check(wrong.result, "declared-size")).toMatchObject({ status: "fail", measured: [100, 60, 6] });
    expect(existsSync(join(dir, "mechanical-results/wrong/state.json"))).toBe(false);
    expect(existsSync(join(dir, "mechanical-results/wrong/candidate"))).toBe(false);

    const base = await make("base", plate.code, plate.request);
    expect(base.code, base.stdout).toBe(0);
    await cp(join(dir, candidate("base")), join(dir, "plate.FCStd"));
    const before = sha256(await readFile(join(dir, "plate.FCStd")));
    const holes = example("Change an existing model");
    const drilled = await make("drilled", holes.code, holes.request, ["--model", "plate.FCStd"]);
    expect(drilled.result.verdict, drilled.stdout).toBe("pass");
    const difference = drilled.result.difference as Record<string, { name: string }[]>;
    expect(difference.added?.map((o) => o.name).sort()).toEqual(["Drill1", "Drill2", "Drilled", "Drills"]);
    expect(difference.removed).toEqual([]);
    expect(difference.changed).toEqual([]);
    const state = JSON.parse(await readFile(join(dir, "mechanical-results/drilled/state.json"), "utf8"));
    expect(state.source).toEqual({ path: "plate.FCStd", sha256: before });
    expect(state.changes).toContain("added Drilled (Part::Cut)");
    expect(state.changes).toContain("MountingPlate is now part of Drilled");
    expect(sha256(await readFile(join(dir, "plate.FCStd")))).toBe(before);
    expect(existsSync(join(dir, "mechanical-results/drilled/views/before-iso.png"))).toBe(true);
    const taller = run(dir, [
      ...["modify", "--model", candidate("drilled", "plate"), "--run-id", "thicker"],
      ...["--json", '{"changes":[{"target":"Parameters.thickness","value":"8 mm"}]}'],
    ]);
    expect(taller.doc.verdict, taller.stdout).toBe("pass");
  }, 300_000);

  it("accepts round parts that cross each other and gives the exact size of curved ones (REQ-FUNC-801c0cc9, REQ-FUNC-fd678c98)", async () => {
    // Where two round faces meet, the STEP file has an approximated curve, and FreeCAD's quick box is wrong.
    const drilled = (radius: number, hole: number) => {
      const steps = 20_000;
      const strip = (i: number) => hole * (-1 + (2 * i + 1) / steps);
      const cut = Array.from({ length: steps }, (_, i) =>
        Math.sqrt((hole ** 2 - strip(i) ** 2) * (radius ** 2 - strip(i) ** 2)),
      );
      return (4 * cut.reduce((sum, v) => sum + v, 0) * 2 * hole) / steps;
    };
    const shaft = `
shaft = doc.addObject("Part::Cylinder", "Round")
shaft.Radius, shaft.Height = parameters.length("diameter") / 2, 60
drill = doc.addObject("Part::Cylinder", "Drill")
drill.Radius, drill.Height = parameters.length("hole") / 2, 200
drill.Placement = App.Placement(Vector(0, 100, 20), App.Rotation(Vector(1, 0, 0), 90))
result = doc.addObject("Part::Cut", "Shaft")
result.Base, result.Tool = shaft, drill
`;
    for (const [diameter, hole] of [
      [12, 4],
      [20, 19],
    ] as const) {
      const volume = Math.PI * (diameter / 2) ** 2 * 60 - drilled(diameter / 2, hole / 2);
      const made = await make(`cross-${hole}`, shaft, {
        parameters: { diameter: `${diameter} mm`, hole: `${hole} mm` },
        expect: { size: [diameter, diameter, 60], volume, solids: 1 },
      });
      expect(made.code, made.stdout).toBe(0);
      expect(made.result.verdict, made.stdout).toBe("pass");
      expect(made.doc).toMatchObject({ size: [diameter, diameter, 60].map((v) => expect.closeTo(v, 5)) });
    }
    const ring = await make(
      "ring",
      'ring = doc.addObject("Part::Torus", "Ring")\nring.Radius1, ring.Radius2 = 30, 8\n',
      { expect: { size: [76, 76, 16], volume: 2 * Math.PI ** 2 * 30 * 64 } },
    );
    expect(ring.result.verdict, ring.stdout).toBe("pass");
    expect(ring.doc).toMatchObject({ size: [76, 76, 16].map((v) => expect.closeTo(v, 5)) });
  });

  it("refuses a STEP file without a small pocket, and measures many fillets at once (REQ-FUNC-801c0cc9)", async () => {
    await build(
      dir,
      "reopened",
      `
import json, time
sys.path.insert(0, ${JSON.stringify(join(source, "scripts/freecad_support/worker"))})
sys.dont_write_bytecode = True
import Part, vera_facts, vera_ops
plate = Part.makeBox(100, 80, 5)
holes = [Part.makeCylinder(1.5, 7, V(3 + 6 * i, 3 + 6 * j, -1)) for i in range(16) for j in range(13)]
drilled = plate.cut(Part.makeCompound(holes))
drilled = drilled.makeFillet(0.4, [e for e in drilled.Edges if isinstance(e.Curve, Part.Circle)])
started = time.monotonic()
said = {"box": vera_facts.bbox(drilled), "seconds": time.monotonic() - started}
ring = Part.makeTorus(30, 8)
ring.Placement = Placement(V(1, 2, 3), Rotation(V(1, 1, 0), 50))
many = Part.makeCompound([ring] + [Part.makeTorus(3, 1, V(i, 0, 0)) for i in range(30)])
exact = many.optimalBoundingBox(False, False)
said["same"] = max(abs(a - b) for a, b in zip(vera_facts.bbox(many), [getattr(exact, n) for n in ("XMin", "YMin", "ZMin", "XMax", "YMax", "ZMax")]))
for name, shape in (("pocket", plate.cut(Part.makeBox(4, 4, 1, V(40, 40, 4)))), ("plain", plate)):
    made = FreeCAD.newDocument(name)
    part = made.addObject("Part::Feature", "Plate")
    part.Shape = shape
    made.recompute()
    made.saveAs(os.path.abspath(name + ".FCStd"))
    vera_ops.write_step([part], os.path.abspath(name + ".step"))
    if name == "pocket":
        expected = vera_ops.summary([part])
for name in ("pocket", "plain"):
    found = vera_ops.reopen({"fcstd": os.path.abspath("pocket.FCStd"), "step": os.path.abspath(name + ".step"), "expected": expected})
    said[name] = [check["status"] for check in found["checks"]]
with open("said.json", "w") as handle:
    json.dump(said, handle)
`,
    );
    const said = JSON.parse(await readFile(join(dir, "said.json"), "utf8"));
    expect(said).toMatchObject({
      box: [0, 0, 0, 100, 80, 5],
      pocket: ["pass", "pass"],
      plain: ["pass", "fail"],
    });
    expect(said.same).toBeLessThan(1e-5);
    // One by one, the 416 fillets take several seconds.
    expect(said.seconds).toBeLessThan(1);
  });

  it("warns when nothing follows a changed parameter (REQ-FUNC-d89c5ca7)", { timeout: 120_000 }, async () => {
    const block = `
sheet = doc.addObject("Spreadsheet::Sheet", "Parameters")
for row, (name, value) in enumerate((("length", 40), ("chamfer", 1), ("place", 20), ("drill", 10), ("sheet", 9), ("radius", 1)), 1):
    sheet.set(f"A{row}", name)
    sheet.set(f"B{row}", f"={value} mm")
    sheet.setAlias(f"B{row}", name)
other = doc.addObject("Spreadsheet::Sheet", "Other")
other.set("A1", "=7 mm")
other.setAlias("A1", "chamfer")
doc.recompute()
flap = doc.addObject("Part::Plane", "Flap")
flap.setExpression("Width", "Other.chamfer")
flap.setExpression("Length", "Parameters.sheet")
flap.Placement.Base.y = 50
body = doc.addObject("PartDesign::Body", "Knob")
stock = body.newObject("PartDesign::AdditiveBox", "Stock")
stock.Placement.Base.y = 100
doc.recompute()
round_ = body.newObject("PartDesign::Fillet", "Rounded")
round_.Base = (stock, ["Edge1"])
round_.setExpression("Radius", "Parameters.radius")
box = doc.addObject("Part::Box", "Block")
box.setExpression("Length", "Parameters.length")
hole = doc.addObject("Part::Cylinder", "Hole")
hole.setExpression("Placement.Base.x", "Parameters.place")
hole.setExpression("Height", "Parameters.drill")
hole.Placement.Base.y = 5
cut = doc.addObject("Part::Cut", "Drilled")
cut.Base, cut.Tool = box, hole
doc.recompute()
edge = next(i for i, e in enumerate(cut.Shape.Edges, 1) if e.BoundBox.XMax < 0.001 and e.BoundBox.ZMin > 9.99)
chamfered = doc.addObject("Part::Chamfer", "Chamfered")
chamfered.Base = cut
chamfered.Edges = [(edge, 1, 1)]
`;
    const made = await make("block", block, {});
    expect(made.result.verdict, made.stdout).toBe("pass");
    expect(made.doc.results).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "Rounded", body: "Knob" })]),
    );
    const change = (values: Record<string, string>) => {
      const changes = Object.entries(values).map(([name, value]) => ({
        target: `Parameters.${name}`,
        value,
      }));
      const r = run(dir, ["modify", "--model", candidate("block"), "--json", JSON.stringify({ changes })]);
      expect(r.code, r.stdout).toBe(0);
      const warned = (r.doc.diagnostics ?? []).filter((d) => d.code === "no-effect").map((d) => d.message);
      return { doc: r.doc, warned };
    };
    const unused = [
      expect.stringMatching(
        /^Parameters\.chamfer changed, but no expression or formula in the document uses it/,
      ),
    ];
    expect(change({ chamfer: "2 mm" }).warned).toEqual(unused);
    expect(change({ chamfer: "2 mm", length: "50 mm" }).warned).toEqual(unused);
    expect(change({ chamfer: "1 mm" }).warned).toEqual([]);
    // The moved hole leaves box and volume as they were, a longer drill only itself.
    const moved = change({ place: "25 mm" });
    expect(moved.warned).toEqual([]);
    expect(moved.doc.changes).toEqual([
      expect.objectContaining({ target: "Parameters.place", before: "20 mm", after: "25 mm" }),
    ]);
    expect(change({ drill: "12 mm" }).warned).toEqual([
      expect.stringMatching(
        /^Parameters\.drill changed, but no face of a finished part did\. Only Hole changed/,
      ),
    ]);
    // A surface is a part, too; after an error FreeCAD keeps the old shape, which says nothing about the parameter.
    expect(change({ sheet: "12 mm" }).warned).toEqual([]);
    const broken = change({ radius: "30 mm" });
    expect(broken.doc.verdict).toBe("fail");
    expect(broken.warned).toEqual([]);
  });

  it("names the line of an error and publishes nothing (REQ-FUNC-38d73ee1)", async () => {
    const box = 'doc.addObject("Part::Box", "Block")\n';
    for (const [name, code, message] of [
      ["syntax", "x = 1\nif x\n    pass\n", /^syntax\.py, line 2: SyntaxError/],
      ["raises", `print("so far")\n${box}1 / 0\n`, /^raises\.py, line 3: ZeroDivisionError/],
      ["missing", 'parameters["depth"]\n', /line 1: the script reads the parameter 'depth'/],
      ["unitless", 'parameters.length("width")\n', /line 1: the parameter 'width' is 40, but .* "40 mm"/],
      [
        "leaves",
        `${box}import sys\nsys.exit(0)\n`,
        /^leaves\.py, line 3: the script ended itself with sys\.exit/,
      ],
      ["exits", `${box}import os\nos._exit(4)\n`, /exit 4\) while the script ran/],
      ["closes", "App.closeDocument(doc.Name)\n", /closed the document/],
    ] as const) {
      const r = await make(name, code, { parameters: name === "unitless" ? { width: 40 } : {} });
      expect(r.code, r.stdout).toBe(3);
      expect(r.doc.errors?.[0]).toMatchObject({ code: "script" });
      expect(r.doc.errors?.[0]?.message).toMatch(message);
      if (name === "raises") expect(r.doc.printed).toBe("so far\n");
    }
    await writeFile(join(dir, "endless.py"), "while True:\n    pass\n");
    const args = ["--script", "endless.py", "--new", "endless", "--time-limit", "15"];
    const endless = run(dir, ["script", ...args]);
    expect(endless.code).toBe(3);
    expect(endless.doc.errors?.[0]?.code).toBe("timeout");
    const left = await readdir(join(dir, "mechanical-results"));
    expect(
      left.filter((n) => /syntax|raises|missing|unitless|leaves|exits|closes|endless|staging/.test(n)),
    ).toEqual([]);
  }, 300_000);

  it("refuses a result that cannot be opened again and tells what the script left open (REQ-FUNC-38d73ee1)", async () => {
    const own = await make(
      "own",
      `class Block:
    def __init__(self, obj):
        obj.Proxy = self
    def execute(self, obj):
        obj.Shape = Part.makeBox(10, 10, 10)
Block(doc.addObject("Part::FeaturePython", "Block"))
`,
      {},
    );
    expect(own.result.verdict, own.stdout).toBe("fail");
    expect(own.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "script-class", object: "Block" }),
    );
    const empty = await make("empty", "pass\n", {});
    expect(empty.result.diagnostics?.map((d) => d.code)).toContain("no-solid");
    const loose = await make(
      "loose",
      'doc.addObject("Part::Box", "Block").Placement.Base = Vector(5, 0, 0)\nprint("made", parameters["name"])\n',
      { parameters: { name: "M3", spare: 1 } },
    );
    expect(loose.result.verdict, loose.stdout).toBe("pass");
    expect(loose.doc.printed).toBe("made M3\n");
    expect(loose.doc.notChecked).toEqual(["overall size", "volume", "number of solids"]);
    expect(loose.result.diagnostics).toContainEqual(expect.objectContaining({ code: "parameter-unused" }));
  }, 300_000);

  it("keeps a part that another one only refers to and counts a used body once (REQ-FUNC-38d73ee1)", async () => {
    const parts = await make(
      "parts",
      `base = doc.addObject("Part::Box", "Base")
lid = doc.addObject("Part::Box", "Lid")
lid.setExpression("Length", "Base.Length")
lid.Placement.Base = Vector(0, 0, 20)
sketch = doc.addObject("Sketcher::SketchObject", "Outline")
sketch.AttachmentSupport = [(base, "Face6")]
sketch.MapMode = "FlatFace"
sketch.addGeometry(Part.Circle(Vector(0, 0, 0), Vector(0, 0, 1), 2), False)
pin = doc.addObject("Part::Extrusion", "Pin")
pin.Base, pin.DirMode, pin.LengthFwd, pin.Solid = sketch, "Normal", 5, True
body = doc.addObject("PartDesign::Body", "Body")
block = body.newObject("PartDesign::AdditiveBox", "Block")
block.Length, block.Width, block.Height = 20, 20, 10
body.newObject("Sketcher::SketchObject", "Spare")
body.Placement.Base = Vector(50, 0, 0)
bore = doc.addObject("Part::Cylinder", "Bore")
bore.Radius, bore.Height, bore.Placement.Base = 2, 10, Vector(60, 10, 0)
drilled = doc.addObject("Part::Cut", "Drilled")
drilled.Base, drilled.Tool = body, bore
other = doc.addObject("PartDesign::Body", "Other")
tip = other.newObject("PartDesign::AdditiveBox", "Tip")
other.Placement.Base = Vector(100, 0, 0)
half = doc.addObject("Part::Box", "Half")
half.Length = 5
halved = doc.addObject("Part::Cut", "Halved")
halved.Base, halved.Tool = tip, half
doc.addObject("App::Link", "Copy").LinkedObject = base
group = doc.addObject("App::Part", "Group")
inner = doc.addObject("Part::Box", "Inner")
group.addObject(inner)
corner = doc.addObject("Part::Box", "Corner")
corner.Length = 5
link = doc.addObject("App::Link", "Second")
link.LinkedObject = corner
trimmed = doc.addObject("Part::Cut", "Trimmed")
trimmed.Base, trimmed.Tool = group, link
image = doc.addObject("Part::Mirroring", "Image")
image.Source, image.Base, image.Normal = base, Vector(0, -20, 0), Vector(0, 1, 0)
binder = doc.addObject("PartDesign::SubShapeBinder", "Binder")
binder.Support = [(base, ("",))]
`,
      { expect: { solids: 9, volume: 3000 + 20 * Math.PI + 4000 - 40 * Math.PI + 500 + 500 + 500 + 1000 } },
    );
    expect(parts.result.verdict, parts.stdout).toBe("pass");
    expect(parts.result.results).toEqual([
      "Base",
      "Lid",
      "Pin",
      "Drilled",
      "Halved",
      "Copy",
      "Corner",
      "Trimmed",
      "Image",
    ]);
  }, 120_000);

  it("fails when nothing of a part is left (REQ-FUNC-38d73ee1, REQ-FUNC-d89c5ca7)", async () => {
    const plate = `block = doc.addObject("Part::Box", "Block")
drill = doc.addObject("Part::Cylinder", "Drill")
cut = doc.addObject("Part::Cut", "Result")
cut.Base, cut.Tool = block, drill
`;
    expect((await make("left", plate, {})).result.verdict).toBe("pass");
    await cp(join(dir, candidate("left")), join(dir, "left.FCStd"));
    const common = plate
      .replace("Part::Cut", "Part::Common")
      .replace("cut.Base", "drill.Placement.Base.x = 50\ncut.Base");
    const change = '{"changes":[{"target":"Drill.Radius","value":"60 mm"}]}';
    const modified = run(dir, [
      "modify",
      "--model",
      "left.FCStd",
      "--json",
      change,
      "--run-id",
      "left-modified",
    ]);
    for (const result of [
      (await make("gone", "doc.Drill.Radius = 60\n", {}, ["--model", "left.FCStd"])).result,
      (await make("apart", common, {})).result,
      await folder(dir, modified.doc),
    ]) {
      expect(result.verdict).toBe("fail");
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({ code: "no-solid", object: "Result" }),
      );
      expect(existsSync(join(dir, "mechanical-results", result.runId, "state.json"))).toBe(false);
    }
  }, 120_000);

  it("fails when a feature takes the whole body away, and leaves what was empty before (REQ-FUNC-38d73ee1)", async () => {
    const body = `body = doc.addObject("PartDesign::Body", "Body")
plate = body.newObject("PartDesign::AdditiveBox", "Plate")
doc.recompute()
`;
    const pocket = `pocket = doc.Body.newObject("PartDesign::SubtractiveBox", "Pocket")
pocket.Length = pocket.Width = pocket.Height = 50
`;
    const idle = `free = doc.addObject("Part::Box", "Free")
others = [doc.addObject("Part::Box", f"Other{n}") for n in range(4)]
for n, other in enumerate(others):
    other.Placement.Base.x = 100 * n + 100
commons = [doc.addObject("Part::Common", f"Common{n}") for n in range(2)]
commons[0].Base, commons[0].Tool = others[:2]
commons[1].Base, commons[1].Tool = others[2:]
`;
    const nested = `${idle}fused = doc.addObject("Part::Fuse", "Fused")
fused.Base, fused.Tool = commons
`;
    expect((await make("whole", body, {})).result.verdict).toBe("pass");
    await cp(join(dir, candidate("whole")), join(dir, "whole.FCStd"));
    for (const [result, object] of [
      [(await make("taken", pocket, {}, ["--model", "whole.FCStd"])).result, "Pocket"],
      [(await make("taken-new", body + pocket, {})).result, "Pocket"],
      [(await make("nested", nested, {})).result, "Fused"],
    ] as const) {
      expect(result.verdict).toBe("fail");
      expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "no-solid", object }));
    }
    await build(dir, "idle", idle);
    const change = '{"changes":[{"target":"Free.Length","value":"12 mm"}]}';
    const modified = run(dir, ["modify", "--model", "idle.FCStd", "--json", change]);
    expect(modified.doc.verdict).toBe("pass");
  }, 240_000);

  it("fails a declared hole at another place, of another size, tilted or only a rounding (REQ-FUNC-f35aa280)", async () => {
    const code = `solid = Part.makeBox(60, 40, 60)
solid = solid.cut(Part.makeCylinder(3, 60, Vector(20, 20, 0)))
solid = solid.cut(Part.makeCylinder(5, 80, Vector(45, 20, -10), Vector(0, 0.014, 1)))
doc.addObject("Part::Feature", "Block").Shape = solid
notch = Part.makeBox(12, 12, 60).cut(Part.makeCylinder(4, 60, Vector(4, 4, 0), Vector(0, 0, 1), 90))
doc.addObject("Part::Feature", "Notch").Shape = notch.translated(Vector(100, 0, 0))
`;
    const hole = (id: string, diameter: number, position: number[]) => ({
      id,
      diameter,
      axis: "z",
      position,
    });
    const holes = [
      hole("right", 6, [20, 20, 0]),
      hole("moved", 6, [21, 20, 0]),
      hole("size", 6.5, [20, 20, 0]),
      hole("tilted", 10, [45, 20.14, 0]),
      hole("rounding", 8, [104, 4, 0]),
    ];
    const r = await make("holes", code, { expect: { holes } });
    expect(r.result.verdict, r.stdout).toBe("fail");
    const states = Object.fromEntries((r.result.checks ?? []).map((c) => [c.id, c.status]));
    expect(states).toMatchObject({
      "declared-hole-right": "pass",
      "declared-hole-moved": "fail",
      "declared-hole-size": "fail",
      "declared-hole-tilted": "fail",
      "declared-hole-rounding": "fail",
    });
  }, 120_000);

  it("lists a moved hole, a removed expression, new values and a replaced object (REQ-FUNC-38d73ee1)", async () => {
    const made = await make(
      "listed",
      `sheet = doc.addObject("Spreadsheet::Sheet", "Sizes")
sheet.set("A1", "=10 mm")
sheet.setAlias("A1", "height")
doc.recompute()
plate = doc.addObject("Part::Feature", "Plate")
plate.Shape = Part.makeBox(60, 20, 5).cut(Part.makeCylinder(2, 5, Vector(10, 10, 0)))
block = doc.addObject("Part::Box", "Block")
block.setExpression("Height", "Sizes.height")
block.Placement.Base = Vector(0, 40, 0)
drill = doc.addObject("Part::Cylinder", "Drill")
drill.Placement.Base = Vector(5, 45, 0)
cut = doc.addObject("Part::Cut", "Cut")
cut.Base, cut.Tool = block, drill
group = doc.addObject("App::Part", "Group")
print("\\ud800")
`,
      { parameters: {} },
    );
    expect(made.result.verdict, made.stdout).toBe("pass");
    await cp(join(dir, candidate("listed")), join(dir, "listed.FCStd"));
    const next = await make(
      "next",
      `doc.Plate.Shape = Part.makeBox(60, 20, 5).cut(Part.makeCylinder(2, 5, Vector(40, 10, 0)))
doc.Block.setExpression("Height", None)
doc.Block.Label2 = "note"
doc.removeObject("Cut")
doc.removeObject("Drill")
drill = doc.addObject("Part::Box", "Drill")
drill.Placement.Base = Vector(0, 80, 0)
doc.Sizes.set("A1", "=12 mm")
doc.Group.Placement.Base = Vector(1, 0, 0)
print(sorted(parameters.items()))
`,
      { parameters: { spare: 1 } },
      ["--model", "listed.FCStd"],
    );
    expect(next.result.verdict, next.stdout).toBe("pass");
    expect(next.result.diagnostics?.map((d) => d.code)).not.toContain("parameter-unused");
    const difference = next.result.difference as Record<string, Record<string, unknown>[]>;
    expect(difference.changed).toMatchObject([
      { name: "Group", what: ["placement"] },
      { name: "Plate", what: ["faces"] },
    ]);
    expect(difference.added?.map((o) => o.name)).toEqual(["Drill"]);
    expect(difference.removed?.map((o) => o.name).sort()).toEqual(["Cut", "Drill"]);
    expect(difference.parameters).toEqual([{ target: "Sizes.height", before: "10 mm", after: "12 mm" }]);
    expect(difference.properties).toContainEqual({
      target: "Block.Height",
      before: "=Sizes.height",
      after: "10.0 mm",
    });
    const state = JSON.parse(await readFile(join(dir, "mechanical-results/next/state.json"), "utf8"));
    expect(state.changes).toContain("changed Group: placement");
    expect(state.changes.join("\n")).toContain("Block.Height: =Sizes.height -> 10.0 mm");
    const window = await shown(join(dir, candidate("next", "listed")));
    expect(
      window.parts.filter((name) => !/^(Sizes|Group|Origin.*|.*_(Axis|Plane))$/.test(name ?? "")).sort(),
    ).toEqual(["Block", "Drill", "Plate"]);
  }, 120_000);

  it("shows the result and hides what it was made from in FreeCAD's window (REQ-FUNC-38d73ee1)", async () => {
    const plate = example("Plate");
    expect((await make("shown", plate.code, plate.request)).code).toBe(0);
    const file = join(dir, "shown.FCStd");
    await cp(join(dir, candidate("shown")), file);
    expect((await shown(file)).parts).toEqual(["Parameters", "MountingPlate"]);
    const entries = unzipSync(new Uint8Array(await readFile(file)));
    const mine = (await shown(file)).xml.replace("</Document>", "<!-- the user's view -->\n</Document>");
    await writeFile(file, zipSync({ ...entries, "GuiDocument.xml": strToU8(mine) }));
    const holes = example("Change an existing model");
    const args = ["--model", "shown.FCStd"];
    const changed = await make("changed", holes.code, holes.request, args);
    expect(changed.result.verdict, changed.stdout).toBe("pass");
    const after = await shown(join(dir, candidate("changed", "shown")));
    expect(after.parts).toEqual(["Parameters", "Drilled"]);
    expect(after.xml).toContain("the user's view");
  }, 120_000);
});

describe.runIf(freecad)("fea with FreeCAD", () => {
  let dir = "";
  const steel = { name: "Steel", source: "generic structural steel, E 210 GPa, nu 0.3 (test value)" };
  const statics = {
    analysis: "static",
    material: { ...steel, youngsModulus: "210000 MPa", poissonRatio: 0.3 },
    supports: [{ faces: { plane: "x", at: 0 } }],
    loads: [{ faces: { plane: "x", at: 100 }, force: "100 N", direction: [0, 0, -1] }],
    mesh: { size: 4, order: 2 },
    probes: [{ name: "tip", point: [100, 5, 5] }],
  };
  const thermal = {
    analysis: "thermal",
    material: { ...steel, thermalConductivity: "50 W/m/K" },
    temperatures: [
      { faces: { plane: "x", at: 0 }, temperature: "100 degC" },
      { faces: { plane: "x", at: 100 }, temperature: "0 degC" },
    ],
    mesh: { size: 4, order: 2 },
    probes: [{ name: "middle", point: [50, 5, 5] }],
  };
  interface Level {
    level: number;
    size: number;
    nodes: number;
    status: string;
    maxDisplacement?: { value: number; at: number[] };
    maxVonMises?: { value: number; at: number[] };
    reaction?: { value: number[] };
    heatFlow?: { value: number }[];
    probes?: { name: string; temperature?: number; displacement?: number; node: number[] }[];
    files?: string[];
  }
  const fea = (body: unknown, runId: string) =>
    run(dir, ["fea", "--model", "beam.FCStd", "--json", JSON.stringify(body), "--run-id", runId]);
  let solidRun: Result;
  let printed: Result;
  let report = "";
  let heatRun: Result;
  beforeAll(async () => {
    dir = await bench();
    const s = fea(statics, "beam-static");
    expect(s.code, s.stdout).toBe(0);
    printed = s.doc;
    report = await readFile(join(dir, s.doc.folder, "report.md"), "utf8");
    solidRun = await folder(dir, s.doc);
    const t = fea(thermal, "bar-thermal");
    expect(t.code, t.stdout).toBe(0);
    heatRun = await folder(dir, t.doc);
  }, 900_000);
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });
  const levels = (result: Result) => (result.fea as { levels: Level[] }).levels;

  it("analyses a beam inside a moved container where the document shows it (REQ-FUNC-425e7067)", async () => {
    await build(
      dir,
      "moved-beam",
      `
body = doc.addObject("PartDesign::Body", "Body")
body.Placement = Placement(V(40, 0, 0), Rotation(V(0, 0, 1), 90))
pad = body.newObject("PartDesign::AdditiveBox", "Pad")
pad.Length, pad.Width, pad.Height = 100, 10, 10`,
    );
    const request = {
      ...statics,
      supports: [{ faces: { plane: "y", at: 0 } }],
      loads: [{ faces: { plane: "y", at: 100 }, force: "100 N", direction: [0, 0, -1] }],
      probes: [{ name: "tip", point: [35, 100, 5] }],
      refinement: 1,
    };
    const args = ["--model", "moved-beam.FCStd", "--json", JSON.stringify(request), "--run-id", "moved-beam"];
    const r = run(dir, ["fea", ...args]);
    expect(r.code, r.stdout).toBe(0);
    const [level] = levels(await folder(dir, r.doc));
    const [still] = levels(solidRun);
    expect(level?.probes?.[0]?.node[1]).toBeCloseTo(100, 3);
    const tip = level?.probes?.[0]?.displacement ?? 0;
    expect(tip / (still?.probes?.[0]?.displacement ?? 0)).toBeCloseTo(1, 2);
    expect(level?.reaction?.value[2]).toBeCloseTo(100, 3);
  }, 300_000);

  it("solves the cantilever within 1 % of the analytic deflection with balanced reactions (REQ-FUNC-425e7067, REQ-FUNC-71bc1f46)", () => {
    const analytic = (100 * 100 ** 3) / ((3 * 210000 * 10 ** 4) / 12);
    expect(levels(solidRun)).toHaveLength(3);
    for (const level of levels(solidRun)) {
      expect(level.status).toBe("ok");
      expect(Math.abs((level.maxDisplacement?.value ?? 0) - analytic) / analytic).toBeLessThan(0.01);
      expect(level.reaction?.value).toEqual([
        expect.closeTo(0, 3),
        expect.closeTo(0, 3),
        expect.closeTo(100, 3),
      ]);
      expect(level.nodes).toBeGreaterThan(1000);
      expect(level.probes?.[0]?.displacement).toBeGreaterThan(0.18);
    }
    expect(check(solidRun, "force-balance")?.status).toBe("pass");
    expect(check(solidRun, "convergence")?.status).toBe("pass");
    expect((printed.levels as Level[]).map((level) => level.maxVonMises)).toEqual(
      levels(solidRun).map((level) => level.maxVonMises),
    );
    expect(printed.levels).not.toContainEqual(expect.objectContaining({ files: expect.anything() }));
    expect(report).toMatch(/\| maxDisplacement \|.*"value": 0\.19/);
  });

  it("reports the clamped-corner stress as a singularity and the run as unknown (REQ-FUNC-e494fe88)", () => {
    const stress = check(solidRun, "stress-convergence");
    expect(stress?.status).toBe("unknown");
    expect(stress?.detail).toContain("singularity");
    expect(levels(solidRun).at(-1)?.maxVonMises?.at[0]).toBeCloseTo(0, 6);
    expect(solidRun.verdict).toBe("unknown");
  });

  it("solves the bar's steady conduction: 5 W through it, 50 degC in the middle, balanced (REQ-FUNC-40861e96, REQ-FUNC-71bc1f46)", () => {
    for (const level of levels(heatRun)) {
      expect(Math.abs((level.heatFlow?.[0]?.value ?? 0) - 5)).toBeLessThan(0.05);
      expect(level.heatFlow?.[1]?.value).toBeCloseTo(-(level.heatFlow?.[0]?.value ?? 0), 6);
      const probe = level.probes?.[0];
      expect(Math.abs((probe?.node[0] ?? 0) - 50)).toBeLessThan(2);
      expect(Math.abs((probe?.temperature ?? 0) - (100 - (probe?.node[0] ?? 0)))).toBeLessThan(0.05);
    }
    expect(check(heatRun, "energy-balance")?.status).toBe("pass");
    expect(heatRun.verdict).toBe("pass");
  });

  it("binds the result to model, material, mesh and solver versions and keeps the solver files (REQ-FUNC-dddb0e60)", async () => {
    const result = solidRun.fea as {
      material: { source: string };
      versions: { freecad: string; calculix: string; gmsh: string };
      faces: { for: string; faces: { face: string; center: number[]; area: number }[] }[];
    };
    expect(result.material.source).toContain("test value");
    expect(result.versions.freecad).toMatch(/^(1\.1|26\.3)\./);
    expect(result.versions.calculix).toMatch(/^2\.\d+/);
    expect(result.versions.gmsh).toMatch(/^4\./);
    expect(levels(solidRun).map((l) => l.size)).toEqual([4, 2.6667, 1.7778]);
    const counts = levels(solidRun).map((l) => l.nodes);
    expect(counts[0] ?? 0).toBeLessThan(counts[1] ?? 0);
    expect(counts[1] ?? 0).toBeLessThan(counts[2] ?? 0);
    expect(result.faces).toContainEqual({
      for: "supports[0]",
      faces: [{ face: "Face1", center: [0, 5, 5], area: 100 }],
    });
    expect(result.faces).toContainEqual({
      for: "loads[0]",
      faces: [{ face: "Face2", center: [100, 5, 5], area: 100 }],
    });
    expect((solidRun.sources as { role: string; sha256: string }[])[0]).toMatchObject({
      role: "model",
      sha256: sha256(await readFile(join(dir, "beam.FCStd"))),
    });
    for (const file of levels(solidRun)[0]?.files ?? [])
      expect(existsSync(join(dir, "mechanical-results/beam-static", file)), file).toBe(true);
    expect(
      levels(solidRun)[0]
        ?.files?.map((f) => f.split(".").at(-1))
        .sort(),
    ).toEqual(["dat", "frd", "inp"]);
  });

  it("refuses missing material values, a free body and a face that moved, before CalculiX (REQ-FUNC-793a40cb, REQ-DATA-623a6410)", () => {
    const cases: [unknown, string][] = [
      [{ ...statics, material: { ...steel, poissonRatio: 0.3 } }, "material"],
      [
        { ...statics, material: { name: "Steel", youngsModulus: "210000 MPa", poissonRatio: 0.3 } },
        "material",
      ],
      [{ ...statics, supports: [] }, "under-constrained"],
      [{ ...thermal, temperatures: [] }, "under-constrained"],
      [
        {
          ...statics,
          loads: [
            { faces: { face: "Face2", center: [0, 5, 5], area: 100 }, force: "100 N", direction: [0, 0, -1] },
          ],
        },
        "remap",
      ],
      [
        { ...statics, loads: [{ faces: { face: "Face2" }, force: "100 N", direction: [0, 0, -1] }] },
        "request",
      ],
      [{ ...statics, mesh: { size: 0.01 } }, "request"],
      [{ ...statics, extra: true }, "request"],
      [{ ...statics, refinement: 5 }, "request"],
      [{ ...statics, material: { ...statics.material, name: "Steel\n*INCLUDE, INPUT=x" } }, "request"],
      [{ ...thermal, temperatures: [{ faces: { plane: "x", at: 0 }, temperature: "100 C" }] }, "unit"],
    ];
    for (const [body, code] of cases) {
      const r = fea(body, `refuse-${code}-${Math.random().toString(16).slice(2, 6)}`);
      expect(r.code, JSON.stringify(body)).toBe(2);
      expect(r.doc.errors?.[0]?.code, JSON.stringify(body)).toBe(code);
    }
    const named = fea(
      {
        ...statics,
        loads: [
          { faces: { face: "Face2", center: [100, 5, 5], area: 100 }, force: "100 N", direction: [0, 0, -1] },
        ],
        refinement: 1,
      },
      "named-face",
    );
    expect(named.code, named.stdout).toBe(0);
  }, 300_000);

  it("balances a pressure load with the right sign; a load touching a support or a curved pressure face is unknown (REQ-FUNC-71bc1f46)", async () => {
    const end = await folder(
      dir,
      fea(
        { ...statics, loads: [{ faces: { plane: "x", at: 100 }, pressure: "0.1 MPa" }], refinement: 1 },
        "pressure-end",
      ).doc,
    );
    expect(check(end, "force-balance")?.status).toBe("pass");
    expect(levels(end)[0]?.reaction?.value[0]).toBeCloseTo(10, 3);
    const onTop = fea(
      { ...statics, loads: [{ faces: { plane: "z", at: 10 }, pressure: "0.1 MPa" }], refinement: 1 },
      "pressure-top",
    );
    const top = await folder(dir, onTop.doc);
    expect(onTop.doc.reasons).toContainEqual({
      id: "force-balance",
      detail: check(top, "force-balance")?.detail,
    });
    expect(check(top, "force-balance")).toMatchObject({
      status: "unknown",
      detail: expect.stringContaining("touches a support"),
    });
    await build(
      dir,
      "angle",
      `
import Part
legs = Part.makeBox(40, 20, 3).fuse(Part.makeBox(3, 20, 30)).removeSplitter()
inner = [e for e in legs.Edges if abs(e.CenterOfMass.x - 3) < 0.01 and abs(e.CenterOfMass.z - 3) < 0.01]
doc.addObject("Part::Feature", "Angle").Shape = legs.makeFillet(2, inner)`,
    );
    const bend = {
      ...statics,
      loads: [{ faces: { box: [2, -1, 2, 6, 21, 6] }, pressure: "0.1 MPa" }],
      refinement: 1,
      mesh: { size: 3 },
    };
    const args = ["fea", "--model", "angle.FCStd", "--run-id", "angle-bend", "--json", JSON.stringify(bend)];
    const bent = run(dir, args);
    expect(bent.code, bent.stdout).toBe(0);
    expect(check(await folder(dir, bent.doc), "force-balance")?.status).toBe("unknown");
  }, 300_000);

  it("takes two equal meshes for no refinement (REQ-FUNC-e494fe88)", async () => {
    const { doc } = fea({ ...statics, mesh: { size: 1000 }, refinement: 2 }, "coarse");
    expect(doc.verdict).toBe("unknown");
    expect(check(await folder(dir, doc), "convergence")).toMatchObject({
      status: "unknown",
      detail: expect.stringContaining("meshes are the same"),
    });
  }, 120_000);

  it("loads round faces: a groove found by its exact box, and the end of a roller (REQ-DATA-623a6410, REQ-FUNC-71bc1f46, REQ-FUNC-425e7067)", async () => {
    await build(
      dir,
      "groove",
      `
import Part
doc.addObject("Part::Feature", "Roller").Shape = Part.makeCylinder(30, 40).cut(Part.makeTorus(30, 4, V(0, 0, 20)))`,
    );
    const solve = async (name: string, loads: unknown[], mesh: unknown, refinement = 1) => {
      const supports = [{ faces: { plane: "z", at: 0 } }];
      const request = { ...statics, supports, loads, probes: [], refinement, mesh };
      const r = run(dir, ["fea", "--model", `${name}.FCStd`, "--json", JSON.stringify(request)]);
      expect(r.code, r.stdout).toBe(0);
      const result = await folder(dir, r.doc);
      expect(check(result, "force-balance"), r.stdout).toMatchObject({ status: "pass" });
      return { result, reaction: levels(result).at(-1)?.reaction?.value ?? [] };
    };
    const down = (faces: unknown, force: string) => ({ faces, force, direction: [0, 0, -1] });
    await solve("groove", [down({ box: [-30, -30, 16, 30, 30, 24] }, "50 N")], { size: 8 });
    // The mesh has less area than the round end; at 4 mm its curved elements need care.
    for (const size of [8, 4]) {
      const { reaction } = await solve("groove", [down({ plane: "z", at: 40 }, "50 N")], { size });
      expect(reaction[2]).toBeCloseTo(50, 2);
    }
    await build(
      dir,
      "pin",
      `
import Part
block = Part.makeBox(40, 40, 20).cut(Part.makeCylinder(5, 20, V(10, 10, 0)))
doc.addObject("Part::Feature", "Pin").Shape = block.fuse(Part.makeCylinder(1, 10, V(28, 28, 20))).removeSplitter()`,
    );
    // A small force on a round face beside a large one around a hole: each acts in full.
    const loads = [
      down({ plane: "z", at: 20 }, "1000 N"),
      { faces: { plane: "z", at: 30 }, force: "150 N", direction: [1, 0, 0] },
      { faces: { plane: "z", at: 30 }, force: "-20 N", direction: [0, 1, 0] },
    ];
    const both = await solve("pin", loads, { size: 20, order: 1 }, 2);
    expect(both.reaction[0]).toBeCloseTo(-150, 1);
    expect(both.reaction[1]).toBeCloseTo(20, 1);
    expect(both.reaction[2]).toBeCloseTo(1000, 1);
  }, 300_000);

  it("analyses an angle with a rounded corner under a tip load: balanced, displacement converged (REQ-FUNC-425e7067, REQ-FUNC-71bc1f46)", async () => {
    const loaded = run(dir, [
      "fea",
      "--model",
      "angle.FCStd",
      "--run-id",
      "angle-load",
      "--json",
      JSON.stringify({
        ...statics,
        supports: [{ faces: { plane: "x", at: 0 } }],
        loads: [{ faces: { plane: "x", at: 40 }, force: "50 N", direction: [0, 0, -1] }],
        mesh: { size: 3 },
      }),
    ]);
    expect(loaded.code, loaded.stdout).toBe(0);
    const result = await folder(dir, loaded.doc);
    expect(check(result, "force-balance")?.status).toBe("pass");
    expect(check(result, "convergence")?.status).toBe("pass");
    expect(levels(result).at(-1)?.reaction?.value[2]).toBeCloseTo(50, 3);
  }, 600_000);

  it("judges thermal convergence on the temperature range when heat flux and convection drive it (REQ-FUNC-e494fe88)", async () => {
    const driven = await folder(
      dir,
      fea(
        {
          ...thermal,
          temperatures: [{ faces: { plane: "x", at: 0 }, temperature: "20 degC" }],
          heatFlux: [{ faces: { plane: "x", at: 100 }, flux: "10000 W/m^2" }],
          convection: [{ faces: { plane: "z", at: 10 }, coefficient: "10 W/m^2/K", ambient: "20 degC" }],
          refinement: 2,
        },
        "flux-convection",
      ).doc,
    );
    const convergence = check(driven, "convergence");
    expect(convergence?.detail).toContain("temperature range");
    expect(["pass", "unknown"]).toContain(convergence?.status);
    expect(Number(convergence?.measured)).toBeGreaterThanOrEqual(0);
    expect((levels(driven).at(-1) as unknown as { maxTemperature?: unknown }).maxTemperature).toBeDefined();
  }, 300_000);

  it("stops FreeCAD and CalculiX at the time limit without a run folder", () => {
    const stopped = run(
      dir,
      [
        "fea",
        "--model",
        "beam.FCStd",
        "--json",
        JSON.stringify(statics),
        "--run-id",
        "fea-stopped",
        "--time-limit",
        "5",
      ],
      {
        VERA_TEST: "1",
        VERA_FREECAD_TEST_SLEEP: "60",
      },
    );
    expect(stopped.code).toBe(3);
    expect(stopped.doc.errors?.[0]?.code).toBe("timeout");
    expect(existsSync(join(dir, "mechanical-results/fea-stopped"))).toBe(false);
  }, 120_000);

  it("never passes a limit without convergence and fails one that is exceeded (REQ-FUNC-e494fe88)", async () => {
    const single = await folder(
      dir,
      fea({ ...statics, refinement: 1, limits: { maxDisplacement: 1 } }, "one-mesh").doc,
    );
    expect(check(single, "convergence")?.status).toBe("unknown");
    expect(check(single, "limit-maxDisplacement")?.status).toBe("unknown");
    const tight = await folder(
      dir,
      fea({ ...statics, refinement: 2, limits: { maxDisplacement: 0.1 } }, "too-soft").doc,
    );
    expect(check(tight, "limit-maxDisplacement")?.status).toBe("fail");
    expect(tight.verdict).toBe("fail");
  }, 300_000);
});
