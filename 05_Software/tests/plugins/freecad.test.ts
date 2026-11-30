// The freecad plugin. Default tests check the package, catalog, rules and every refusal of freecad-tool that comes
// before FreeCAD runs (requests, template rules, hostile documents). Where FreeCAD 1.1 is available - VERA_TEST_FREECAD
// names freecadcmd, else the helper's own search - the real tests generate, inspect, validate, modify, export and
// compare the fixtures of tests/fixtures/freecad and check the geometry against the hand values of its README.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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

const plugins = new URL("../../plugins/", import.meta.url);
const source = fileURLToPath(new URL("freecad/", plugins));
const script = join(source, "scripts", "freecad_tool.py");
const fixtures = fileURLToPath(new URL("../fixtures/freecad/", import.meta.url));
const windows = process.platform === "win32";
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`These tests need Python 3.11 or newer as ${name}.`);
  return found.stdout.trim();
})();
/** FreeCAD for the real tests: VERA_TEST_FREECAD, else what the helper finds itself. */
const freecad = (() => {
  if (process.env.VERA_TEST_FREECAD) return process.env.VERA_TEST_FREECAD;
  const found = spawnSync(python, ["-I", script, "--version"], { encoding: "utf8" });
  const located = spawnSync(
    python,
    [
      "-I",
      "-c",
      "import sys; sys.path.insert(0, sys.argv[1]); from freecad_support import engine; print(engine.locate().executable)",
      join(source, "scripts"),
    ],
    { encoding: "utf8" },
  );
  return found.status === 0 && located.status === 0 ? located.stdout.trim() : undefined;
})();
/** A FreeCAD install folder without a program: the document rules run, the engine is then not found. */
let fakeInstall = "";
const env = (extra: Record<string, string> = {}) => ({
  ...process.env,
  PYTHONDONTWRITEBYTECODE: "1",
  PYTHONIOENCODING: "utf-8",
  ...(freecad ? { VERA_PROGRAM_FREECADCMD: freecad } : {}),
  ...extra,
});
interface Check {
  id: string;
  status: string;
  expected?: unknown;
  measured?: unknown;
}
interface Diagnostic {
  code: string;
  severity: string;
  object?: string;
  message: string;
}
interface Result {
  kind: string;
  format: number;
  status: string;
  verdict: string;
  runId: string;
  folder: string;
  errors?: { code: string; path: string; message: string }[];
  checks?: Check[];
  diagnostics?: Diagnostic[];
  [key: string]: unknown;
}
function run(cwd: string, args: string[], extra: Record<string, string> = {}) {
  const result = spawnSync(python, ["-I", script, ...args], {
    cwd,
    encoding: "utf8",
    env: env(extra),
    timeout: 600_000,
  });
  const doc = result.stdout.trim() ? (JSON.parse(result.stdout) as Result) : undefined;
  return { code: result.status, stderr: result.stderr, stdout: result.stdout, doc: doc as Result };
}
async function bench() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vera-freecad-")));
  await cp(fixtures, dir, { recursive: true });
  return dir;
}
async function folder(dir: string, doc: Result): Promise<Result> {
  return JSON.parse(await readFile(join(dir, doc.folder, "result.json"), "utf8")) as Result;
}
const check = (result: Result, id: string) => (result.checks ?? []).find((c) => c.id === id) as Check;
const area = (l: number, w: number, r: number) => l * w - (r > 0 ? (4 - Math.PI) * r * r : 0);
/** A variant of an FCStd: Document.xml passed through `edit`, every other entry unchanged. */
async function variant(dir: string, from: string, to: string, edit: (xml: string) => string) {
  const entries = unzipSync(new Uint8Array(await readFile(join(dir, from))));
  entries["Document.xml"] = strToU8(edit(strFromU8(entries["Document.xml"] as Uint8Array)));
  await writeFile(join(dir, to), zipSync(entries));
}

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
  for (const op of ["inspect", "validate", "generate", "modify", "export", "compare"])
    expect(risk("freecad-tool", [op, "--model", "a.FCStd"])).toBe("safe");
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
    await store.install(source);
    const installed = await store.load("freecad");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const skill = (await skills.read("plugin", "mechanical-cad")).content;
    for (const text of ["freecad-tool generate", "modify", "apply_candidate", "units", "never"])
      expect(skill).toContain(text);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

describe("refusals before FreeCAD runs (REQ-DATA-10208140, REQ-FUNC-b76fb22a)", () => {
  const offline = () => ({
    VERA_PROGRAM_FREECADCMD: join(fakeInstall, "bin", windows ? "freecadcmd.exe" : "freecadcmd"),
  });
  it("refuses malformed requests with exit 2 and names each problem", async () => {
    const dir = await bench();
    try {
      const request = JSON.parse(await readFile(join(dir, "enclosure.json"), "utf8"));
      const cases: [Record<string, unknown>, string][] = [
        [{ ...request, extra: 1 }, "extra"],
        [{ ...request, units: undefined }, "units"],
        [{ ...request, units: "cm" }, "units"],
        [{ ...request, template: "gearbox" }, "template"],
        [{ ...request, wall: "2 mm" }, "wall"],
        [{ ...request, holes: [{ x: 3.5 }] }, "holes[0].y"],
      ];
      for (const [body, path] of cases) {
        const r = run(dir, ["generate", "--json", JSON.stringify(body)], offline());
        expect(r.code, JSON.stringify(body)).toBe(2);
        expect(r.doc.status).toBe("refused");
        expect(r.doc.errors?.map((e) => e.path).join(" ")).toContain(path);
      }
      expect(run(dir, ["generate", "--input", "enclosure.json", "--run-id", "../x"], offline()).code).toBe(2);
      expect(
        run(dir, ["modify", "--model", "enclosure.json", "--json", '{"changes":[]}'], offline()).code,
      ).toBe(2);
      expect(existsSync(join(dir, "mechanical-results"))).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("refuses template requests that break a template rule, naming the parameters", async () => {
    const dir = await bench();
    try {
      const enclosure = JSON.parse(await readFile(join(dir, "enclosure.json"), "utf8"));
      const bracket = JSON.parse(await readFile(join(dir, "bracket.json"), "utf8"));
      const cases: [Record<string, unknown>, string[]][] = [
        [{ ...enclosure, cornerRadius: 1.5 }, ["cornerRadius", "wall"]],
        [{ ...enclosure, holes: [{ x: 70, y: 3.5 }] }, ["holes[0]"]],
        [{ ...enclosure, screwHole: 6 }, ["screwHole", "standoffDiameter"]],
        [{ ...enclosure, cutouts: [{ ...enclosure.cutouts[0], position: -1 }] }, ["cutouts[0]"]],
        [{ ...enclosure, wall: 0 }, ["wall"]],
        [
          { ...bracket, holes: [{ id: "a1", leg: "A", position: 4, offset: 0, diameter: 4.3 }] },
          ["holes[0]"],
        ],
      ];
      for (const [body, names] of cases) {
        const r = run(dir, ["generate", "--json", JSON.stringify(body)], offline());
        expect(r.code, JSON.stringify(body)).toBe(2);
        const text = JSON.stringify(r.doc.errors);
        expect(r.doc.errors?.[0]?.code).toBe("template");
        for (const name of names) expect(text).toContain(name);
      }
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
      // FreeCAD's loader imports and calls `(i<module>\n<name>\n` values before any JSON handling, whatever the
      // attributes say; a module without a class falls through to that path too.
      const header = Buffer.from("(ipdb\nset_trace\n").toString("base64");
      await variant(dir, "draft-wire.FCStd", "pickle.FCStd", (x) =>
        x.replace('value="IldpcmUi" encoded="yes" module="draftobjects.wire" class="Wire"', `value="${header}" encoded="yes" json="yes"`),
      );
      await variant(dir, "draft-wire.FCStd", "pickle-plain.FCStd", (x) =>
        x.replace('value="IldpcmUi" encoded="yes" module="draftobjects.wire" class="Wire"', 'value="(ipdb&#10;set_trace&#10;"'),
      );
      await variant(dir, "draft-wire.FCStd", "module-only.FCStd", (x) =>
        x.replace('value="IldpcmUi" encoded="yes" module="draftobjects.wire" class="Wire"', 'value="IldpcmUi" encoded="yes" module="draftobjects.wire"'),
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
        const r = run(dir, ["inspect", "--model", file], offline);
        expect(r.code, file).toBe(2);
        expect(r.doc.errors?.[0]?.code, file).toBe(code);
        // Each refusal names where it sits: the Python value of the Wire object, the document's own XLink.
        if (code !== "xml") {
          const owner = code === "external-link" ? "Document" : "Wire";
          expect(r.doc.errors?.[0]?.path, file).toBe(owner);
          expect(r.doc.errors?.[0]?.message, file).toContain(`Object ${owner}`);
        }
      }
      // The accepted document passes the rules; only the missing engine stops it.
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
  let enclosure: Result;
  let bracket: Result;
  beforeAll(async () => {
    dir = await bench();
    const a = run(dir, ["generate", "--input", "enclosure.json", "--run-id", "enclosure"]);
    expect(a.code, a.stdout + a.stderr).toBe(0);
    enclosure = await folder(dir, a.doc);
    const b = run(dir, ["generate", "--input", "bracket.json", "--run-id", "bracket"]);
    expect(b.code, b.stdout + b.stderr).toBe(0);
    bracket = await folder(dir, b.doc);
  }, 600_000);
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });
  const model = (runId: string, name: string, ext = "FCStd") =>
    `mechanical-results/${runId}/candidate/${name}.${ext}`;

  it("generates the enclosure with independent checks against the hand values (REQ-FUNC-6bcfe1ea, REQ-FUNC-801c0cc9)", async () => {
    expect(enclosure.kind).toBe("freecad-result");
    expect(enclosure.verdict).toBe("pass");
    for (const c of enclosure.checks ?? []) expect(c.status, JSON.stringify(c)).toBe("pass");
    for (const id of [
      "reopen-fcstd",
      "reopen-step",
      "outer-size",
      "wall-thickness",
      "board-clearance",
      "volume-Base",
      "volume-Lid",
      "standoff-1",
      "cutout-usb",
      "cutout-led",
    ])
      expect(check(enclosure, id), id).toBeDefined();
    const objects = enclosure.objects as { name: string; volume: number; bbox: number[] }[];
    const base = objects.find((o) => o.name === "Base");
    const lid = objects.find((o) => o.name === "Lid");
    const baseVolume =
      area(66, 46, 3) * 20.6 -
      area(62, 42, 1) * 18.6 +
      4 * Math.PI * 9 * 5 -
      4 * Math.PI * 1.25 ** 2 * 5 -
      9.5 * 3.5 * 2;
    expect(base?.volume).toBeCloseTo(baseVolume, 3);
    expect(lid?.volume).toBeCloseTo(area(66, 46, 3) * 2 - Math.PI * 1.5 ** 2 * 2, 3);
    expect(base?.bbox.map((v) => Number(v.toFixed(6)))).toEqual([0, 0, 0, 66, 46, 20.6]);
    expect(lid?.bbox.map((v) => Number(v.toFixed(6)))).toEqual([0, 0, 20.6, 66, 46, 22.6]);
    expect(enclosure.boardPlacement).toEqual({
      origin: [3, 3, 7],
      axes: "x along board length, y along width, z up",
    });
    const state = JSON.parse(await readFile(join(dir, "mechanical-results/enclosure/state.json"), "utf8"));
    expect(state).toMatchObject({
      kind: "freecad-state",
      format: 1,
      operation: "generate",
      source: null,
      verdict: "pass",
    });
    expect(state.candidate.sha256).toBe(sha256(await readFile(join(dir, model("enclosure", "sensor-box")))));
    expect(existsSync(join(dir, model("enclosure", "sensor-box", "step")))).toBe(true);
  });

  it("generates the bracket with independent checks against the hand values (REQ-FUNC-1a5dd00f)", () => {
    expect(bracket.verdict).toBe("pass");
    for (const c of bracket.checks ?? []) expect(c.status, JSON.stringify(c)).toBe("pass");
    const body = (bracket.objects as { name: string; volume: number; bbox: number[] }[]).find(
      (o) => o.name === "Bracket",
    );
    const volume =
      3 * 20 * 67 -
      (25 - (25 * Math.PI) / 4) * 20 +
      (4 - Math.PI) * 20 -
      2 * Math.PI * 2.15 ** 2 * 3 -
      2 * Math.PI * 1.6 ** 2 * 3;
    expect(body?.volume).toBeCloseTo(volume, 3);
    expect(body?.bbox.map((v) => Number(v.toFixed(6)))).toEqual([0, 0, 0, 40, 20, 30]);
    for (const id of ["hole-a1", "hole-a2", "hole-b1", "hole-b2", "bend-inner", "bend-outer"])
      expect(check(bracket, id), id).toBeDefined();
  });

  it("draws an A3 sheet with four views, scale, unit and title block (REQ-FUNC-6b5ff17a)", async () => {
    const svg = await readFile(join(dir, "mechanical-results/enclosure/drawing.svg"), "utf8");
    expect(svg).toContain('width="420mm"');
    for (const id of ["view-front", "view-top", "view-right", "view-iso"])
      expect(svg).toContain(`id="${id}"`);
    expect(svg).toMatch(/Scale 1:\d+|Scale \d+:1/);
    expect(svg).toContain("Units mm");
    expect(svg).toContain("First angle projection");
    expect(svg).toContain("sensor-box");
    expect(svg).toContain("FreeCAD 1.1");
    expect(svg).toContain(">66<");
  });

  it("inspects FCStd and STEP models without changing them (REQ-FUNC-fd678c98, REQ-SEC-b0a5fc73)", async () => {
    const fcstd = model("enclosure", "sensor-box");
    const before = sha256(await readFile(join(dir, fcstd)));
    const mtime = (await stat(join(dir, fcstd))).mtimeMs;
    const r = run(dir, ["inspect", "--model", fcstd]);
    expect(r.code, r.stdout).toBe(0);
    const result = await folder(dir, r.doc);
    const parameters = result.parameters as { target: string; value: number; unit: string }[];
    expect(parameters).toContainEqual(
      expect.objectContaining({ target: "Parameters.componentHeight", value: 12, unit: "mm" }),
    );
    expect(parameters).toContainEqual(expect.objectContaining({ target: "Parameters.wall", value: 2 }));
    const objects = result.objects as { name: string; bbox?: number[] }[];
    expect(objects.map((o) => o.name)).toEqual(expect.arrayContaining(["Base", "Lid", "Parameters"]));
    const box = (name: string) => objects.find((o) => o.name === name)?.bbox?.map((v) => Number(v.toFixed(6)));
    expect(box("Base")).toEqual([0, 0, 0, 66, 46, 20.6]);
    expect(box("Lid")).toEqual([0, 0, 20.6, 66, 46, 22.6]);
    expect(sha256(await readFile(join(dir, fcstd)))).toBe(before);
    expect((await stat(join(dir, fcstd))).mtimeMs).toBe(mtime);
    const log = await readFile(join(dir, r.doc.folder, "freecad.log"), "utf8");
    expect(log).toContain("--safe-mode");
    const step = run(dir, ["inspect", "--model", model("enclosure", "sensor-box", "step")]);
    expect(step.code, step.stdout).toBe(0);
    const solids = ((await folder(dir, step.doc)).objects as { solids: number; result: boolean }[])
      .filter((o) => o.result)
      .reduce((n, o) => n + o.solids, 0);
    expect(solids).toBe(2);
  });

  it("validates a model and reports conflicting sketch constraints (REQ-FUNC-810a736e)", async () => {
    const fcstd = model("enclosure", "sensor-box");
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
    const fcstd = model("enclosure", "sensor-box");
    const before = sha256(await readFile(join(dir, fcstd)));
    const r = run(dir, [
      "modify",
      "--model",
      fcstd,
      "--run-id",
      "taller",
      "--json",
      '{"changes":[{"target":"Parameters.componentHeight","value":"14 mm"}]}',
    ]);
    expect(r.code, r.stdout).toBe(0);
    const result = await folder(dir, r.doc);
    expect(result.verdict).toBe("pass");
    for (const id of ["unchanged-properties", "object-identity", "reopen-fcstd", "reopen-step"])
      expect(check(result, id)?.status, id).toBe("pass");
    expect(result.changes).toContainEqual(
      expect.objectContaining({ target: "Parameters.componentHeight", before: "12 mm", after: "14 mm" }),
    );
    const base = (result.objects as { name: string; bbox: number[] }[]).find((o) => o.name === "Base");
    expect(base?.bbox[5]).toBeCloseTo(22.6, 6);
    const state = JSON.parse(await readFile(join(dir, "mechanical-results/taller/state.json"), "utf8"));
    expect(state.source).toEqual({ path: fcstd, sha256: before });
    expect(sha256(await readFile(join(dir, fcstd)))).toBe(before);
  });

  it("reports unmapped, expression-bound, unit-less and rule-breaking changes without a candidate (REQ-FUNC-dc95c47e, REQ-FUNC-b76fb22a)", async () => {
    const fcstd = model("enclosure", "sensor-box");
    const cases: [string, string][] = [
      ['{"changes":[{"target":"Parameters.noSuchAlias","value":"1 mm"}]}', "unmapped-parameter"],
      ['{"changes":[{"target":"BaseOuterX.Length","value":"70 mm"}]}', "expression-bound"],
      ['{"changes":[{"target":"Parameters.wall","value":3}]}', "unit-required"],
      ['{"changes":[{"target":"Parameters.wall","value":"3"}]}', "unit-required"],
      ['{"changes":[{"target":"Parameters.hole1X","value":"70 mm"}]}', "template"],
    ];
    for (const [body, code] of cases) {
      const r = run(dir, ["modify", "--model", fcstd, "--json", body]);
      expect(r.code, r.stdout).toBe(0);
      expect(r.doc.verdict).toBe("fail");
      const result = await folder(dir, r.doc);
      expect(result.diagnostics?.map((d) => d.code)).toContain(code);
      if (code === "expression-bound") expect(JSON.stringify(result.diagnostics)).toContain("Parameters.outerLength");
      expect(existsSync(join(dir, r.doc.folder, "state.json"))).toBe(false);
      expect(existsSync(join(dir, r.doc.folder, "candidate"))).toBe(false);
    }
  });

  it("exports STEP, BREP, STL and SVG and refuses an unknown object (REQ-FUNC-681d8093)", async () => {
    const fcstd = model("enclosure", "sensor-box");
    const before = sha256(await readFile(join(dir, fcstd)));
    const volumes: number[] = [];
    for (const format of ["step", "brep"]) {
      const r = run(dir, ["export", "--model", fcstd, "--format", format]);
      expect(r.code, r.stdout).toBe(0);
      const result = await folder(dir, r.doc);
      volumes.push((result.export as { rereadVolume: number }).rereadVolume);
    }
    const total = (enclosure.objects as { name: string; volume: number }[])
      .filter((o) => o.name === "Base" || o.name === "Lid")
      .reduce((n, o) => n + o.volume, 0);
    for (const v of volumes) expect(v).toBeCloseTo(total, 3);
    const stl = run(dir, ["export", "--model", fcstd, "--format", "stl", "--object", "Lid"]);
    expect(stl.code, stl.stdout).toBe(0);
    expect(((await folder(dir, stl.doc)).export as { triangles: number }).triangles).toBeGreaterThan(10);
    expect(run(dir, ["export", "--model", fcstd, "--format", "svg"]).code).toBe(0);
    const unknown = run(dir, ["export", "--model", fcstd, "--format", "step", "--object", "Nope"]);
    expect(unknown.code).toBe(2);
    expect(unknown.doc.errors?.[0]?.code).toBe("object");
    expect(sha256(await readFile(join(dir, fcstd)))).toBe(before);
  });

  it("compares two models by object and boolean volume (REQ-FUNC-b2efac82)", async () => {
    const a = model("enclosure", "sensor-box");
    const b = model("taller", "sensor-box");
    expect(existsSync(join(dir, b))).toBe(true);
    const r = run(dir, ["compare", "--model", a, "--model", b]);
    expect(r.code, r.stdout).toBe(0);
    const comparison = (await folder(dir, r.doc)).comparison as {
      parameters: { target: string; first: string; second: string }[];
      objects: { name: string; volumeDelta: number }[];
      boolean: { onlyFirst: number; onlySecond: number; common: number };
    };
    expect(comparison.parameters).toContainEqual(
      expect.objectContaining({ target: "Parameters.componentHeight", first: "12 mm", second: "14 mm" }),
    );
    // 2 mm more wall: outer ring area A(66,46,3) - A(62,42,1) over 2 mm.
    const ring = (area(66, 46, 3) - area(62, 42, 1)) * 2;
    expect(comparison.objects.find((o) => o.name === "Base")?.volumeDelta).toBeCloseTo(ring, 3);
    expect(comparison.objects.find((o) => o.name === "Lid")?.volumeDelta).toBeCloseTo(0, 6);
    const same = run(dir, ["compare", "--model", a, "--model", a]);
    const self = (await folder(dir, same.doc)).comparison as { identical: boolean };
    expect(self.identical).toBe(true);
  });

  it("stops FreeCAD at the time limit and publishes no run folder (REQ-REL-15dd76f9)", async () => {
    const fcstd = model("enclosure", "sensor-box");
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
    const r = run(dir, ["generate", "--input", "bracket.json", "--run-id", "broken"], {
      VERA_TEST: "1",
      VERA_FREECAD_TEST_TRUNCATE: "1",
    });
    expect(r.code, r.stdout).toBe(3);
    expect(existsSync(join(dir, "mechanical-results/broken"))).toBe(false);
  }, 300_000);
});
