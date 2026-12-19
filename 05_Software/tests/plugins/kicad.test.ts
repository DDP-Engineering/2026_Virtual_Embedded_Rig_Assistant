// The kicad plugin. Default tests check the package, its catalog registration, the rules, the shared path module
// and the kicad-tool script on the toolchain's Python: refusals and the in-process seams of
// tests/fixtures/kicad/internals.py need no KiCad. The cases against the hand-derived fixtures
// (tests/fixtures/kicad/README.md) run the real KiCad 10 the helper finds and are skipped, with that reason, on a
// host without it. VERA_KICAD_UV names a real uv: the opt-in test provisions the plugin and runs it through the
// ProgramRunner.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { buildOfficialPluginCatalog } from "../support/official-plugin-catalog.js";
import { reportSkip } from "../support/skip-marker.js";

const plugins = new URL("../../plugins/", import.meta.url);
const source = fileURLToPath(new URL("kicad/", plugins));
const scripts = join(source, "scripts");
const tool = join(scripts, "kicad_tool.py");
const fixtures = fileURLToPath(new URL("../fixtures/kicad/", import.meta.url));
// Unusual characters by code point: the formatter would turn their escapes into invisible raw characters.
const NBSP = String.fromCodePoint(0xa0);
const internals = join(fixtures, "internals.py");
const windows = process.platform === "win32";
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const manifest = async (): Promise<PluginManifest> =>
  parse(await readFile(new URL("kicad/plugin.yaml", plugins), "utf8"));

const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`These tests need Python 3.11 or newer as ${name}.`);
  return found.stdout.trim();
})();

interface Problem {
  code: string;
  path: string;
  message: string;
}
interface Artifact {
  path: string;
  kind: string;
  bytes: number;
  sha256: string;
}
/** The printed brief of a run (spec §5): counts and top items, the sections `query` pages through. */
interface ToolDocument {
  format: number;
  tool: string;
  version: string;
  operation: string;
  status: string;
  runId: string;
  kicad: { executable: string; version: string };
  project: { folder: string; name: string };
  // biome-ignore lint/suspicious/noExplicitAny: each operation has its own summary shape (spec §6).
  summary: any;
  warnings: string[];
  assumptions: string[];
  limits: string[];
  artifacts: string[];
  artifactCount: number;
  sections: Record<string, number>;
  result: string;
  report: string;
  truncated: boolean;
  /** How to page the run's lists (`kicad-tool query --run ...`). */
  query?: string;
  errors?: Problem[];
}
/** result.json: the complete document. */
interface FullDocument {
  format: number;
  tool: string;
  version: string;
  operation: string;
  runId: string;
  started: string;
  finished: string;
  kicad: { executable: string; version: string };
  project: {
    folder: string;
    name: string;
    files: Array<{ path: string; role: string; bytes: number; sha256: string | null; format?: number }>;
  };
  // biome-ignore lint/suspicious/noExplicitAny: each operation has its own summary shape (spec §6).
  summary: any;
  warnings: string[];
  assumptions: string[];
  limits: string[];
  artifacts: Artifact[];
  result: string;
  libraries?: Array<{ name: string; status: string }>;
}

const STDOUT_LIMIT = 8_000;
const sourceEnv = () => ({ ...process.env, PYTHONDONTWRITEBYTECODE: "1" });
const settle = (result: ReturnType<typeof spawnSync>, label: string) => {
  const stdout = String(result.stdout);
  expect([0, 2, 3], `exit ${result.status}: ${String(result.stderr).slice(-800)}`).toContain(result.status);
  expect(stdout.length, label).toBeLessThanOrEqual(STDOUT_LIMIT);
  let doc: ToolDocument | undefined;
  try {
    doc = JSON.parse(stdout) as ToolDocument;
  } catch {
    doc = undefined;
  }
  return { code: result.status, stdout, stderr: String(result.stderr), doc };
};
/** Runs kicad-tool in `cwd`. */
const kt = (args: string[], cwd: string, env: NodeJS.ProcessEnv = sourceEnv()) =>
  settle(
    spawnSync(python, [tool, ...args], {
      cwd,
      encoding: "utf8",
      env,
      maxBuffer: 64 * 1024 * 1024,
      timeout: 600_000,
    }),
    args.join(" "),
  );
/** Runs an internals.py seam in `cwd`. */
const seam = (command: string, args: string[], cwd: string) =>
  spawnSync(python, [internals, scripts, command, ...args], {
    cwd,
    encoding: "utf8",
    env: sourceEnv(),
    maxBuffer: 64 * 1024 * 1024,
    timeout: 600_000,
  });
const refusal = (run: ReturnType<typeof kt>, code: string, message: string | RegExp) => {
  expect(run.code, run.stdout).toBe(2);
  expect(run.doc?.status).toBe("refused");
  expect(run.doc?.errors?.map((error) => error.code)).toContain(code);
  const text = (run.doc?.errors ?? []).map((error) => error.message).join("\n");
  if (typeof message === "string") expect(text).toContain(message);
  else expect(text).toMatch(message);
};
/** The references KiCad itself gives the placed symbols: one per component of its netlist. */
async function kicadReferences(dir: string, project: string): Promise<string[]> {
  const run = kt(["netlist", "--project", project], dir);
  expect(run.code, run.stdout).toBe(0);
  const nets = run.doc?.artifacts.find((artifact) => artifact.endsWith("nets.json")) as string;
  const data = JSON.parse(await readFile(join(dir, nets), "utf8")) as {
    components: Array<{ reference: string }>;
  };
  return data.components.map((component) => component.reference);
}

/** Every file below `dir` with its SHA-256, by relative path with `/`. */
async function hashes(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (folder: string) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) await walk(path);
      else out[relative(dir, path).split(sep).join("/")] = sha256(await readFile(path));
    }
  };
  await walk(dir);
  return out;
}
const PROJECTS = ["hier", "erc", "board", "kicad9", "excl", "features", "tolerant"];
/** A fresh workbench holding copies of the fixture projects. */
async function workbench(name: string): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), `vera-kicad-${name}-`)));
  for (const project of PROJECTS) await cp(join(fixtures, project), join(dir, project), { recursive: true });
  return dir;
}
/** The result.json of a completed run. */
const stored = async (dir: string, doc: ToolDocument | undefined): Promise<FullDocument> =>
  JSON.parse(await readFile(join(dir, doc?.result as string), "utf8"));
/** A command line that kicad-tool accepts: reading the project gives no refusal; only the missing KiCad (a seam)
 * stops the run, so no KiCad is needed. */
const accepted = (args: string[], cwd: string) => {
  const run = settle(seam("version", ["none", ...args], cwd), args.join(" "));
  expect(run.code, run.stdout).toBe(2);
  expect(
    run.doc?.errors?.map((error) => error.code),
    run.stdout,
  ).toEqual(["kicad"]);
  return run;
};
const results = async (dir: string) => {
  try {
    return await readdir(join(dir, "electronics-results"));
  } catch {
    return [];
  }
};

it("publishes the official kicad package, its pack and two installed skills", async () => {
  // REQ-FUNC-1ae67789, REQ-DATA-ece2d69c, REQ-UX-f366d2db
  const m = await manifest();
  expect(validatePluginManifest(m).issues).toEqual([]);
  expect(m).toMatchObject({
    id: "kicad",
    version: "0.4.1",
    ecosystem: "electronics",
    platforms: ["windows-x64", "linux-x64"],
  });
  expect(Object.keys(m.programs)).toEqual(["kicad-cli", "kicad-tool"]);
  expect(m.programs["kicad-cli"]?.install).toMatchObject({
    find: {
      windows: ["%PATH%", "%ProgramFiles%/KiCad/*/bin/kicad-cli.exe"],
      linux: ["$PATH", "/usr/bin/kicad-cli"],
    },
  });
  expect(m.programs["kicad-cli"]?.version).toEqual({
    args: ["version"],
    match: "^(\\d+\\.\\d+\\.\\d+)",
    range: ">=10.0,<11",
  });
  expect(m.programs["kicad-tool"]?.install).toEqual({ script: "scripts/kicad_tool.py" });
  // No `uses`: VERA runs kicad-tool also when it found no kicad-cli, so inspect and query need no KiCad (R9).
  expect(m.programs["kicad-tool"]?.uses).toBeUndefined();
  for (const text of [
    m.description,
    ...Object.values(m.translations ?? {}).map((entry) => entry.description),
  ])
    expect((text ?? "").length).toBeLessThanOrEqual(1024);
  expect(m.programs["kicad-tool"]?.version).toEqual({
    args: ["--version"],
    match: "^kicad-tool (\\d+\\.\\d+\\.\\d+)",
  });
  const catalog = parse(await readFile(new URL("catalog.yaml", plugins), "utf8"));
  expect(catalog.official).toContain("kicad");
  expect(catalog.metadata.kicad.activities).toEqual(["design"]);
  expect(catalog.metadata.kicad.keywords).toEqual(
    expect.arrayContaining(["KiCad", "ERC", "DRC", "BOM", "Gerber"]),
  );
  const packs = parse(await readFile(new URL("packs.yaml", plugins), "utf8"));
  expect(packs.find((pack: { id: string }) => pack.id === "electronics")?.groups).toContainEqual({
    name: "Schematic and PCB (KiCad)",
    plugins: ["kicad"],
    default: true,
  });
  expect(await core.checkCatalogSource(fileURLToPath(plugins))).toEqual([]);
  const root = await realpath(await mkdtemp(join(tmpdir(), "vera-kicad-skills-")));
  try {
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await store.install(source);
    const installed = await store.load("kicad");
    expect((await readdir(installed.folder)).sort()).toEqual([
      "README.md",
      "help",
      "install.json",
      "plugin.yaml",
      "scripts",
      "skills",
    ]);
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const listed = (await skills.list()).filter((skill) => skill.plugin === "kicad");
    expect(listed.map((skill) => skill.name)).toEqual(["pcb-review", "schematic-review"]);
    const help = kt(["--help"], root).stdout;
    for (const name of ["schematic-review", "pcb-review"]) {
      const text = (await skills.read("plugin", name)).content;
      for (const phrase of ["kicad-tool", "--project", "fact", "hypothesis", "ERC", "kicad-tool query"])
        expect(text, `${name}: ${phrase}`).toContain(phrase);
      for (const operation of text.match(/kicad-tool ([a-z-]+)/g) ?? [])
        expect(help).toContain(operation.split(" ")[1]);
    }
    const schematic = (await skills.read("plugin", "schematic-review")).content;
    expect(schematic).toMatch(/electrical requirements/);
    // One ERC run (review-report holds it), the pin table for a datasheet check, defaults instead of questions.
    expect(schematic.match(/kicad-tool erc /g) ?? []).toHaveLength(0);
    for (const phrase of ["review-report", "pinmap", "datasheet", "diff"])
      expect(schematic).toContain(phrase);
    const board = (await skills.read("plugin", "pcb-review")).content;
    for (const phrase of ["--kind fab", "--preset", "default"]) expect(board).toContain(phrase);
    expect(board).not.toMatch(/with the user/);
    const pcb = (await skills.read("plugin", "pcb-review")).content;
    expect(pcb).toMatch(/zero (DRC )?violations/i);
    expect(pcb).toMatch(/decoupling/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("lets kicad-tool run as a safe host program and blocks direct kicad-cli use (REQ-SEC-17f1e8d5)", async () => {
  const m = await manifest();
  const risk = (program: string, args: string[]) => classifyCommand(m.rules, program, args);
  for (const args of [
    ["--version"],
    ["--help"],
    ["inspect", "--project", "hier/hier.kicad_pro"],
    ["erc", "--project", "hier/hier.kicad_sch", "--run-id", "r1"],
    ["drc", "--project", "board/defects.kicad_pcb", "--refill-zones"],
    ["bom", "--project", "hier/hier.kicad_pro", "--results-dir", "out"],
    ["netlist", "--project", "hier/hier.kicad_pro"],
    ["export", "--project", "board/defects.kicad_pcb", "--kind", "gerbers", "--layers", "F.Cu,B.Cu"],
    ["review-report", "--project", "hier/hier.kicad_pro"],
    ["pinmap", "--project", "features", "--ref", "U1"],
    ["diff", "--project", "features", "--against-rev", "HEAD~1"],
    ["jobset", "--project", "board/defects.kicad_pro"],
    ["query", "--run", "r1", "--section", "nets"],
  ])
    expect(risk("kicad-tool", args).risk, args.join(" ")).toBe("safe");
  expect(risk("kicad-tool", ["erc", "--project", "x.kicad_sch"]).notes.join(" ")).toMatch(/run folder/);
  for (const args of [["version"], ["--version"], ["--help"], ["version", "--format", "about"]])
    expect(risk("kicad-cli", args).risk, args.join(" ")).toBe("safe");
  for (const args of [
    ["pcb", "drc", "x.kicad_pcb", "--refill-zones", "--save-board"],
    ["jobset", "run", "x.kicad_jobset"],
    ["sch", "upgrade", "x.kicad_sch"],
    ["sch", "erc", "x.kicad_sch"],
  ]) {
    const verdict = risk("kicad-cli", args);
    expect(verdict.risk, args.join(" ")).toBe("blocked");
    expect(verdict.notes.join(" ")).toContain("kicad-tool");
  }
});

it("keeps the shared path module byte-identical in both electronics plugins (REQ-SEC-85467169)", async () => {
  const kicadCopy = await readFile(join(scripts, "kicad_support", "workspace.py"));
  const elecCopy = await readFile(
    fileURLToPath(new URL("electronics-calc/scripts/elec_support/workspace.py", plugins)),
  );
  expect(sha256(kicadCopy)).toBe(sha256(elecCopy));
});

it("quotes bom.csv cells a spreadsheet would run as a formula", () => {
  const rows = [
    { quantity: 1, references: ["R1"], value: "=1+1", footprint: "@lib:R", mpn: "-2+SUM(A1)", dnp: false },
    { quantity: 2, references: ["U1", "U2"], value: "-5V", footprint: "\tlib:U", mpn: null, dnp: true },
    { quantity: 1, references: ["C1"], value: "10uF", footprint: "lib:C-0805", mpn: "A=B", dnp: false },
    { quantity: 1, references: ["U3"], value: "+3V3", footprint: "-40..85C", mpn: "+12V", dnp: false },
    {
      quantity: 1,
      references: ["D1"],
      value: "+cmd|' /C calc'!A0",
      footprint: "lib:D",
      mpn: null,
      dnp: false,
    },
  ];
  const code =
    "import json, sys; sys.path.insert(0, sys.argv[1]); from kicad_support import bom; " +
    "sys.stdout.write(bom.csv_text(json.loads(sys.argv[2])))";
  const run = spawnSync(python, ["-c", code, scripts, JSON.stringify(rows)], {
    encoding: "utf8",
    env: sourceEnv(),
  });
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout.trim().split(/\r?\n/)).toEqual([
    "Quantity,References,Value,Footprint,Manufacturer,MPN,Description,Datasheet,DNP",
    "1,R1,'=1+1,'@lib:R,,'-2+SUM(A1),,,",
    '2,"U1,U2",-5V,\'\tlib:U,,,,,yes',
    "1,C1,10uF,lib:C-0805,,A=B,,,",
    "1,U3,+3V3,-40..85C,,+12V,,,",
    "1,D1,'+cmd|' /C calc'!A0,lib:D,,,,,",
  ]);
});

it("reads MPN and manufacturer fields as parts-search does, which imports kicad-tool's bom.csv unchanged (R26, N4)", () => {
  const partsSearch = fileURLToPath(new URL("parts-search/scripts", plugins));
  const code = [
    "import json, sys",
    "sys.path.insert(0, sys.argv[1]); sys.path.insert(0, sys.argv[2])",
    "from kicad_support import bom, netlist",
    "from parts_support import kicad",
    "same = list(netlist.MPN_FIELDS) == list(kicad._COLUMNS['mpn'])",
    "same = same and list(netlist.MANUFACTURER_FIELDS) == list(kicad._COLUMNS['manufacturer'])",
    "rows = [{'quantity': 2, 'references': ['R1', 'R2'], 'value': '10k', 'footprint': 'lib:R_0603', 'manufacturer': 'Fixture Semi',",
    "         'mpn': 'FX-R-10K', 'description': 'Resistor', 'datasheet': 'https://example.org/r.pdf', 'dnp': False},",
    "        {'quantity': 1, 'references': ['C3'], 'value': '1uF', 'footprint': 'lib:C_0805', 'manufacturer': None, 'mpn': None,",
    "         'description': None, 'datasheet': None, 'dnp': True}]",
    "notes = []",
    "lines = kicad.import_bom(bom.csv_text(rows).encode('utf-8'), 1, 0.0, notes)",
    "fields = {'MPN': 'A', 'Manufacturer Part Number': 'B', 'Mfr.': 'M'}",
    "picked = [netlist.pick(fields, netlist.MPN_FIELDS), netlist.pick(fields, netlist.MANUFACTURER_FIELDS)]",
    "print(json.dumps({'same': same, 'notes': notes, 'lines': lines, 'pick': picked}))",
  ].join("\n");
  const run = spawnSync(python, ["-c", code, scripts, partsSearch], { encoding: "utf8", env: sourceEnv() });
  expect(run.status, run.stderr).toBe(0);
  const found = JSON.parse(run.stdout);
  expect(found.same).toBe(true);
  expect(found.notes).toEqual([]);
  expect(found.pick).toEqual(["A", "M"]);
  expect(found.lines).toHaveLength(2);
  expect(found.lines[0]).toMatchObject({
    references: "R1, R2",
    mpn: "FX-R-10K",
    manufacturer: "Fixture Semi",
    dnp: false,
  });
  expect(found.lines[1]).toMatchObject({ references: "C3", dnp: true });
});

it("keeps every kicad-cli call within one run's time budget (R30)", () => {
  const code =
    "import sys; sys.path.insert(0, sys.argv[1]); from kicad_support import kicad; " +
    "kicad._STARTED -= 1690; print(kicad.remaining(), kicad.BUDGET, kicad.TIMEOUT)";
  const run = spawnSync(python, ["-c", code, scripts], { encoding: "utf8", env: sourceEnv() });
  expect(run.status, run.stderr).toBe(0);
  const [left, budget, timeout] = run.stdout.trim().split(" ").map(Number);
  expect(budget).toBeLessThan(1800);
  expect(timeout).toBeLessThanOrEqual(budget as number);
  expect(left).toBeLessThanOrEqual(30.5);
});

describe("kicad-tool without KiCad", { timeout: 300_000 }, () => {
  let dir: string;
  beforeAll(async () => {
    dir = await workbench("plain");
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("prints its version and refuses only command lines it cannot run (REQ-DATA-c32834e3)", () => {
    const version = kt(["--version"], dir);
    expect(version.code).toBe(0);
    expect(version.stdout.trim()).toBe("kicad-tool 0.4.1");
    for (const help of [["--help"], ["erc", "--help"], ["export", "--help"], ["query", "--help"]]) {
      const shown = kt(help, dir);
      expect(shown.code, help.join(" ")).toBe(0);
      expect(shown.stdout).toMatch(/--project|--run/);
    }
    expect(kt(["export", "--help"], dir).stdout).toMatch(
      /gerbers[\s\S]*drill[\s\S]*pos[\s\S]*fab[\s\S]*step/,
    );
    refusal(kt(["simulate", "--project", "hier/hier.kicad_pro"], dir), "usage", "simulate");
    refusal(kt(["erc"], dir), "usage", "--project");
    refusal(kt(["erc", "--project", "hier/hier.kicad_sch", "--run-id", "../x"], dir), "usage", "--run-id");
    refusal(kt(["erc", "--project", "hier/notes.txt"], dir), "project", ".kicad_pro");
    refusal(kt(["diff", "--project", "features"], dir), "usage", "--against");
    // Abbreviations and repeated options are read as argparse reads them: the last value wins.
    accepted(["erc", "--proj", "hier/hier.kicad_sch"], dir);
    accepted(["erc", "--project", "erc/erc.kicad_sch", "--project", "hier/hier.kicad_sch"], dir);
    accepted(["drc", "--project", "board/defects.kicad_pro", "--refill-zones", "--refill-zones"], dir);
  });

  it("confines --project and --results-dir to the working directory (REQ-SEC-85467169)", async () => {
    const outside = join(tmpdir(), "elsewhere.kicad_pro");
    for (const raw of [
      "../hier.kicad_pro",
      outside,
      "\\\\host\\share\\x.kicad_pro",
      "//host/share/x.kicad_pro",
      "hier/\u0001.kicad_pro",
    ])
      refusal(kt(["inspect", "--project", raw], dir), "path", /--project/);
    if (windows) {
      refusal(kt(["inspect", "--project", "NUL"], dir), "path", /--project/);
      const other = dir.toUpperCase().startsWith("C:") ? "D:\\x.kicad_pro" : "C:\\x.kicad_pro";
      refusal(kt(["inspect", "--project", other], dir), "path", /--project/);
    }
    for (const raw of ["../out", ".vera/results", ".VERA/x", "hier/hier.kicad_pro/x"])
      refusal(
        kt(["inspect", "--project", "hier/hier.kicad_pro", "--results-dir", raw], dir),
        "path",
        /--results-dir/,
      );
    refusal(kt(["inspect", "--project", "hier/missing.kicad_pro"], dir), "project", "missing.kicad_pro");
    expect(await results(dir)).toEqual([]);
  });

  it("reads a missing, shared or oddly named sheet as a finding and refuses only unreadable files (REQ-REL-c4b14f26)", async () => {
    const work = await workbench("broken");
    try {
      const before = await hashes(work);
      // A missing sheet file, a project file that is no JSON, a sheet shared from a folder of the workbench: read.
      await rm(join(work, "hier", "channel.kicad_sch"));
      accepted(["erc", "--project", "hier/hier.kicad_pro"], work);
      await writeFile(join(work, "board", "defects.kicad_pro"), "{ not json");
      accepted(["drc", "--project", "board/defects.kicad_pro"], work);
      const root = await readFile(join(fixtures, "erc", "erc.kicad_sch"), "utf8");
      await writeFile(
        join(work, "erc", "erc.kicad_sch"),
        root.replace('"block.kicad_sch"', '"../outside.kicad_sch"'),
      );
      await writeFile(join(work, "outside.kicad_sch"), '(kicad_sch (version 20260306) (uuid "o"))\n');
      accepted(["erc", "--project", "erc/erc.kicad_pro"], work);
      // A file KiCad could not read either: a parenthesis that never closes, trailing text.
      await writeFile(
        join(work, "erc", "block.kicad_sch"),
        '(kicad_sch\n\t(version 20260306)\n\t(uuid "x"\n',
      );
      await writeFile(join(work, "erc", "erc.kicad_sch"), root);
      refusal(
        kt(["erc", "--project", "erc/erc.kicad_pro"], work),
        "project",
        /block\.kicad_sch.*line 3, column 2/,
      );
      await writeFile(join(work, "erc", "block.kicad_sch"), '(kicad_sch (version 20260306) (uuid "x"))\n)\n');
      refusal(
        kt(["erc", "--project", "erc/erc.kicad_pro"], work),
        "project",
        /block\.kicad_sch.*line 2, column 1/,
      );
      await writeFile(
        join(work, "erc", "block.kicad_sch"),
        root.replace('"block.kicad_sch"', '"block\n.kicad_sch"'),
      );
      refusal(kt(["erc", "--project", "erc/erc.kicad_pro"], work), "project", /never ends on its line/);
      await writeFile(join(work, "erc", "erc.kicad_sch"), `(kicad_sch${"X".repeat(12_000)})\n`);
      refusal(kt(["erc", "--project", "erc/erc.kicad_pro"], work), "project", /not a KiCad schematic/);
      // Nothing to analyse: no board for DRC, no schematic for ERC.
      refusal(kt(["drc", "--project", "hier/hier.kicad_pro"], work), "project", /board/);
      refusal(kt(["erc", "--project", "board/clean.kicad_pcb"], work), "project", /schematic/);
      refusal(
        kt(["export", "--project", "hier/hier.kicad_pro", "--kind", "pcb-pdf", "--layers", "F.Cu"], work),
        "project",
        /board/,
      );
      expect(await results(work)).toEqual([]);
      for (const name of ["hier/hier.kicad_sch", "hier/sub/monitor.kicad_sch", "board/defects.kicad_pcb"])
        expect((await hashes(work))[name], name).toBe(before[name]);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("refuses KiCad 5 and newer-format files without converting them (REQ-REL-426ec335)", async () => {
    const work = await workbench("formats");
    try {
      await writeFile(
        join(work, "hier", "channel.kicad_sch"),
        "EESchema Schematic File Version 4\nEELAYER 30 0\n",
      );
      refusal(
        kt(["erc", "--project", "hier/hier.kicad_pro"], work),
        "project",
        /channel\.kicad_sch.*KiCad 5/,
      );
      const board = await readFile(join(fixtures, "board", "defects.kicad_pcb"), "utf8");
      await writeFile(
        join(work, "board", "defects.kicad_pcb"),
        board.replace("(version 20260206)", "(version 29991231)"),
      );
      const newer = await readFile(join(work, "board", "defects.kicad_pcb"));
      refusal(kt(["drc", "--project", "board/defects.kicad_pcb"], work), "project", /29991231.*newer KiCad/);
      expect(sha256(await readFile(join(work, "board", "defects.kicad_pcb")))).toBe(sha256(newer));
      // kicad-tool reads files from KiCad 8 on: KiCad 7's formats are refused.
      await writeFile(
        join(work, "board", "defects.kicad_pcb"),
        board.replace("(version 20260206)", "(version 20221018)"),
      );
      refusal(
        kt(["drc", "--project", "board/defects.kicad_pcb"], work),
        "project",
        /20221018.*older than KiCad 8.*save it/,
      );
      await cp(join(fixtures, "hier"), join(work, "hier"), { recursive: true });
      const sheet = await readFile(join(fixtures, "hier", "channel.kicad_sch"), "utf8");
      await writeFile(
        join(work, "hier", "channel.kicad_sch"),
        sheet.replace("(version 20260306)", "(version 20230121)"),
      );
      refusal(
        kt(["erc", "--project", "hier/hier.kicad_pro"], work),
        "project",
        /channel\.kicad_sch.*20230121.*older than KiCad 8/,
      );
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("takes KiCad's layer names and default layer sets, never refusing a layer list (REQ-REL-3fe4718a, R22, R23)", async () => {
    for (const args of [
      ["--kind", "gerbers", "--layers", "F.Cu,Nope.Layer"],
      ["--kind", "gerbers"],
      ["--kind", "gerbers", "--layers", "f.cu,F.Silkscreen,B.Courtyard,User.Drawings"],
      ["--kind", "drill", "--layers", "F.Cu"],
      ["--kind", "pos", "--per-sheet", "--preset", "jlcpcb"],
      ["--kind", "pcb-pdf"],
      ["--kind", "step"],
      ["--kind", "fab", "--preset", "pcbway"],
    ])
      accepted(["export", "--project", "board/defects.kicad_pcb", ...args], dir);
    accepted(["netlist", "--project", "hier"], dir);
    refusal(kt(["export", "--project", "board/defects.kicad_pcb", "--kind", "nope"], dir), "usage", "--kind");
    refusal(kt(["inspect", "--project", "."], dir), "project", /holds no \.kicad_pro/);
    expect(await results(dir)).toEqual([]);
  });

  it("refuses when kicad-cli is missing or not KiCad 10 (REQ-REL-24dba971)", async () => {
    const missing = settle(
      seam("version", ["none", "erc", "--project", "hier/hier.kicad_pro"], dir),
      "missing",
    );
    refusal(
      missing as ReturnType<typeof kt>,
      "kicad",
      /not found[\s\S]*PATH[\s\S]*https:\/\/www\.kicad\.org\/download/,
    );
    const old = settle(seam("version", ["9.0.2", "erc", "--project", "hier/hier.kicad_pro"], dir), "old");
    refusal(old as ReturnType<typeof kt>, "kicad", /9\.0\.2[\s\S]*KiCad 10/);
    expect(await results(dir)).toEqual([]);
  });

  it("runs inspect from the files and query with no kicad-cli found; other operations answer `kicad` (R9)", async () => {
    const work = await workbench("nokicad");
    try {
      const run = (args: string[]) => settle(seam("version", ["none", ...args], work), args.join(" "));
      const schematic = run(["inspect", "--project", "features", "--run-id", "nk-1"]);
      expect(schematic.code, schematic.stdout).toBe(0);
      expect(schematic.doc?.kicad).toBeNull();
      expect(schematic.doc?.warnings.join(" ")).toMatch(/not found[\s\S]*inspect ran without KiCad/);
      expect(schematic.doc?.summary.counts).toEqual({
        sheets: 1,
        instances: 13,
        parts: 12,
        nets: 0,
        footprints: 12,
      });
      expect(schematic.doc?.summary.variants).toEqual(["LITE"]);
      const stored_ = await stored(work, schematic.doc);
      const byRef = (ref: string) =>
        stored_.summary.instances.filter((item: { reference: string }) => item.reference === ref);
      expect(byRef("U2").map((item: { unit: number }) => item.unit)).toEqual([1, 2]);
      expect(byRef("U3")[0]).toMatchObject({
        value: "LDO_3V3",
        footprint: "fixture:SOT-23",
        mpn: "FX-LDO33",
        manufacturer: "Fixture Semi",
      });
      expect(byRef("R4")[0]).toMatchObject({ dnp: true });
      const board = run(["inspect", "--project", "board/defects.kicad_pro"]);
      expect(board.code, board.stdout).toBe(0);
      const facts = (await stored(work, board.doc)).summary.board;
      expect(facts.tracks.map((track: { net: string }) => track.net).sort()).toEqual([
        "GND",
        "OUT",
        "SIG",
        "VIN",
      ]);
      expect(facts.dimensions.width).toBeNull();
      const page = kt(["query", "--run", "nk-1", "--section", "instances", "--ref", "U3"], work);
      expect(page.code, page.stdout).toBe(0);
      expect(JSON.parse(page.stdout)).toMatchObject({ total: 1, returned: 1 });
      for (const args of [
        ["erc", "--project", "features"],
        ["pinmap", "--project", "features"],
        ["diff", "--project", "features", "--against", "hier"],
      ])
        refusal(run(args) as ReturnType<typeof kt>, "kicad", /not found/);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("takes the kicad-cli VERA passes, else the highest KiCad 10 it finds (REQ-FUNC-9383047c, R9)", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "vera-kicad-discover-")));
    try {
      const run = seam("discover", [root], root);
      expect(run.status, run.stderr).toBe(0);
      const found = JSON.parse(run.stdout) as {
        order: string[];
        best: string;
        bestVersion: string;
        passed: string;
        oldPassed: string;
      };
      const exe = "kicad-cli.exe";
      // The search order: absolute PATH entries (a relative one is skipped), then each install root newest first.
      expect(found.order).toEqual([
        join(root, "path-entry", exe),
        join(root, "Program Files", "KiCad", "10.0", "bin", exe),
        join(root, "Program Files", "KiCad", "9.0", "bin", exe),
        join(root, "Local", "Programs", "KiCad", "10.1", "bin", exe),
      ]);
      // The highest KiCad 10, not the first file found (a KiCad 9 on PATH).
      expect(found.best).toBe(join(root, "Local", "Programs", "KiCad", "10.1", "bin", exe));
      expect(found.bestVersion).toBe("10.1.0");
      expect(found.passed).toBe(join(root, "Program Files", "KiCad", "10.0", "bin", exe));
      expect(found.oldPassed).toBe(found.best);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("reports a kicad-cli failure apart from violations and keeps nothing (REQ-REL-05743834)", async () => {
    const start = settle(
      seam("fail", ["missingexe", "drc", "--project", "board/defects.kicad_pcb"], dir),
      "missingexe",
    );
    expect(start.code, start.stdout).toBe(3);
    expect(start.doc?.errors?.[0]).toMatchObject({
      code: "run",
      message: expect.stringContaining("could not start"),
    });
    for (const mode of ["exit", "nooutput"]) {
      const run = settle(seam("fail", [mode, "drc", "--project", "board/defects.kicad_pcb"], dir), mode);
      expect(run.code, run.stdout).toBe(3);
      expect(run.doc?.status).toBe("failed");
      expect(run.doc?.errors?.[0]?.code).toBe("run");
      if (mode === "exit") expect(run.doc?.errors?.[0]?.message).toContain("Failed to load board");
    }
    expect(await results(dir)).toEqual([]);
  });

  it("prints a brief within 8 000 UTF-16 units: counts and top items first, no file hashes (REQ-REL-1ab91569, R11-R13)", () => {
    const run = seam("fit", [], dir);
    expect(run.status, run.stderr).toBe(0);
    const fit = JSON.parse(run.stdout);
    for (const name of ["big", "review"]) {
      expect(fit[name].units).toBeLessThanOrEqual(STDOUT_LIMIT);
      expect(fit[name].keys.slice(0, 7)).toEqual([
        "format",
        "tool",
        "version",
        "operation",
        "status",
        "runId",
        "summary",
      ]);
      expect(JSON.stringify(fit[name])).not.toMatch(/sha256|0{64}/);
    }
    expect(fit.big.summary.counts).toEqual({ error: 5000, warning: 0, exclusion: 0 });
    expect(fit.big.summary.top).toHaveLength(12);
    expect(fit.big.sections).toEqual({ "summary.violations": 5000, "project.files": 3000 });
    expect(fit.review.summary.erc.counts).toEqual({ error: 3, warning: 1, exclusion: 0 });
    expect(fit.review.summary.erc.duplicateCount).toBe(300);
    expect(fit.review.summary.counts).toEqual({
      sheets: 1,
      instances: 400,
      parts: 400,
      nets: 400,
      footprints: 0,
    });
    expect(fit.review.summary.facts.counts.withoutMpn).toBe(400);
    expect(fit.review.sections["summary.instances"]).toBe(400);
  });

  it("refuses a project file that resolves outside the workbench (REQ-SEC-85467169)", async () => {
    const work = await workbench("linkout");
    const outside = await realpath(await mkdtemp(join(tmpdir(), "vera-kicad-outside-")));
    try {
      await cp(join(work, "board", "defects.kicad_pcb"), join(outside, "defects.kicad_pcb"));
      const before = await hashes(outside);
      const seamed = seam(
        "linkout",
        [
          "board/defects.kicad_pcb",
          join(outside, "defects.kicad_pcb"),
          "drc",
          "--project",
          "board/defects.kicad_pro",
        ],
        work,
      );
      refusal(settle(seamed, "linkout") as ReturnType<typeof kt>, "project", "outside the workbench");
      let linked = false;
      try {
        await rm(join(work, "board", "defects.kicad_pcb"));
        await symlink(join(outside, "defects.kicad_pcb"), join(work, "board", "defects.kicad_pcb"), "file");
        linked = true;
      } catch {
        console.warn("kicad.test.ts: this account cannot create file links; the real-link case is skipped.");
      }
      if (linked)
        refusal(
          kt(["drc", "--project", "board/defects.kicad_pro"], work),
          "project",
          "outside the workbench",
        );
      expect(await hashes(outside)).toEqual(before);
      expect(await results(work)).toEqual([]);
    } finally {
      await rm(work, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("reads oddly spelled projects tolerantly instead of refusing them (R15-R21, R29)", async () => {
    const work = await workbench("tolerant");
    try {
      refusal(
        kt(
          [
            "inspect",
            "--project",
            "hier/hier.kicad_pro",
            ...Array.from({ length: 4 }, () => "y".repeat(4000)),
          ],
          work,
        ),
        "usage",
        /unrecognized/,
      );
      const root = await readFile(join(fixtures, "erc", "erc.kicad_sch"), "utf8");
      const project = JSON.parse(await readFile(join(fixtures, "erc", "erc.kicad_pro"), "utf8"));
      const table = await readFile(join(fixtures, "erc", "sym-lib-table"), "utf8");
      const ercArgs = ["erc", "--project", "erc/erc.kicad_pro"];
      // Sheet files: absolute, climbing within the workbench, from the home folder, through variables, with a
      // backslash, a long name, a sheet that is missing: all read (missing ones become findings).
      for (const sheet of [
        join(work, "erc", "block.kicad_sch"),
        "../erc/block.kicad_sch",
        "~/block.kicad_sch",
        "${X}/block.kicad_sch",
        "$(X)/block.kicad_sch",
        "%X%/block.kicad_sch",
        "a$b/block.kicad_sch",
        "//host/share/x.kicad_sch",
        "gone.kicad_sch",
      ]) {
        await writeFile(
          join(work, "erc", "erc.kicad_sch"),
          root.replaceAll('"block.kicad_sch"', JSON.stringify(sheet)),
        );
        accepted(ercArgs, work);
      }
      await writeFile(
        join(work, "erc", "erc.kicad_sch"),
        root
          .replace('(property "Sheetname" "blk1"', `(property "Sheetname" "${"S".repeat(12_000)}"`)
          .replace(
            "\n\t(sheet\n",
            `\n\t(text x${NBSP}" (at 0 0 0))\n\t(text y\u000b" (at 0 0 0))\n\t(sheet\n`,
          )
          .replace('"block.kicad_sch"', '"b\\xC3\\xA9.kicad_sch"'),
      );
      accepted(ercArgs, work);
      await writeFile(join(work, "erc", "erc.kicad_sch"), root);
      // Library tables: network paths, user variables, other library types, KiCad's own variables.
      for (const uri of [
        "//host/share/x.kicad_sym",
        "${MYLIB}/x.kicad_sym",
        "%mylib%/x.kicad_sym",
        "${KIPRJMOD}/$E/x.kicad_sym",
        "${KICAD10_SYMBOL_DIR}/Device.kicad_sym",
      ]) {
        await writeFile(
          join(work, "erc", "sym-lib-table"),
          table.replace("${KIPRJMOD}/fixture.kicad_sym", uri),
        );
        accepted(ercArgs, work);
      }
      for (const kind of ["HTTP", "Table", "Legacy"]) {
        await writeFile(
          join(work, "erc", "sym-lib-table"),
          table.replace('(type "KiCad")', `(type "${kind}")`),
        );
        accepted(ercArgs, work);
      }
      await writeFile(join(work, "erc", "sym-lib-table"), table);
      // Project files: text variables of any value, NaN, repeated keys, ERC's simulation model check, drawing sheets.
      for (const changed of [
        {
          ...project,
          text_variables: { TITLE: "${PROJECTNAME} rev ${REV}", REV: "B", SHARE: "//host/share" },
        },
        { ...project, text_variables: { KIPRJMOD: "elsewhere", KICAD10_SYMBOL_DIR: "lib" } },
        { ...project, erc: { rule_severities: { simulation_model_issue: "error" } } },
        { ...project, schematic: { page_layout_descr_file: "${WKS}/frame.kicad_wks" } },
        { ...project, pcbnew: { page_layout_descr_file: "\\??\\pipe\\x.kicad_wks" } },
      ]) {
        await writeFile(join(work, "erc", "erc.kicad_pro"), JSON.stringify(changed));
        accepted(ercArgs, work);
        accepted(["review-report", "--project", "erc/erc.kicad_pro"], work);
      }
      await writeFile(
        join(work, "erc", "erc.kicad_pro"),
        '{"erc": {"rule_severities": {"simulation_model_issue": "error", "simulation_model_issue": "ignore"}}, "x": NaN}',
      );
      accepted(ercArgs, work);
      // 13 levels of two sheets each: 8191 sheet instances, read in full.
      await mkdir(join(work, "deep"));
      for (let level = 0; level <= 12; level += 1) {
        const sheets =
          level === 12
            ? ""
            : ["a", "b"]
                .map(
                  (name) =>
                    `(sheet (uuid "${name}${level}") (property "Sheetname" "${name}") (property "Sheetfile" "l${level + 1}.kicad_sch"))`,
                )
                .join(" ");
        await writeFile(
          join(work, "deep", `l${level}.kicad_sch`),
          `(kicad_sch (version 20260306) (uuid "u${level}") ${sheets})\n`,
        );
      }
      accepted(["erc", "--project", "deep/l0.kicad_sch"], work);
      // A board of any size is streamed: the old 64 MiB parse limit is gone.
      await writeFile(
        join(work, "board", "padded.kicad_pcb"),
        `(kicad_pcb (version 20260206)${" ".repeat(2 * 1024 * 1024)}(layers (0 "F.Cu" signal)))\n`,
      );
      accepted(["export", "--project", "board/padded.kicad_pcb", "--kind", "gerbers"], work);
      expect(await results(work)).toEqual([]);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });
});

const located = (() => {
  const run = spawnSync(python, [internals, scripts, "locate"], { encoding: "utf8", env: sourceEnv() });
  try {
    return JSON.parse(run.stdout) as { executable: string; version: string } | null;
  } catch {
    return null;
  }
})();
const kicad10 = located?.version.startsWith("10.") === true;
if (!kicad10) console.warn("kicad.test.ts: no KiCad 10 kicad-cli found; the real-KiCad cases are skipped.");

reportSkip(!kicad10, "the real KiCad tests", "no KiCad 10 kicad-cli found (install KiCad 10)");
describe.skipIf(!kicad10)("kicad-tool with the real KiCad 10", { timeout: 600_000 }, () => {
  let dir: string;
  let pristine: Record<string, string>;
  beforeAll(async () => {
    dir = await workbench("real");
    pristine = await hashes(dir);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const sources = async () => {
    const now = await hashes(dir);
    for (const key of Object.keys(now)) if (key.startsWith("electronics-results/")) delete now[key];
    return now;
  };
  const ok = (args: string[], cwd: string = dir, env?: NodeJS.ProcessEnv) => {
    const run = kt(args, cwd, env);
    expect(run.code, `${run.stdout.slice(0, 2000)}\n${run.stderr.slice(-1000)}`).toBe(0);
    expect(run.doc?.status).toBe("completed");
    return run.doc as ToolDocument;
  };
  const full = async (doc: ToolDocument, cwd: string = dir): Promise<FullDocument> => stored(cwd, doc);

  it("prints a brief and stores one format-1 document per operation with the project files and KiCad (REQ-DATA-c32834e3)", async () => {
    const doc = ok(["erc", "--project", "hier/hier.kicad_pro", "--run-id", "doc-1"]);
    expect(Object.keys(doc)).toEqual([
      "format",
      "tool",
      "version",
      "operation",
      "status",
      "runId",
      "summary",
      "warnings",
      "assumptions",
      "limits",
      "project",
      "kicad",
      "result",
      "report",
      "sections",
      "artifacts",
      "artifactCount",
      "truncated",
      "query",
    ]);
    expect(doc).toMatchObject({
      format: 1,
      tool: "kicad-tool",
      version: "0.4.1",
      operation: "erc",
      runId: "doc-1",
      truncated: false,
    });
    expect(doc.kicad.version).toBe(located?.version);
    expect(doc.kicad.executable).toBe(located?.executable);
    expect(doc.result).toBe("electronics-results/doc-1/result.json");
    expect(doc.report).toBe("electronics-results/doc-1/report.md");
    expect(doc.project).toEqual({ folder: "hier", name: "hier" });
    const stored_ = await full(doc);
    expect(Object.keys(stored_).sort()).toEqual(
      [
        "format",
        "tool",
        "version",
        "operation",
        "status",
        "runId",
        "started",
        "finished",
        "kicad",
        "project",
        "summary",
        "warnings",
        "assumptions",
        "limits",
        "artifacts",
        "result",
        "report",
        "libraries",
      ].sort(),
    );
    const roles = Object.fromEntries(stored_.project.files.map((file) => [file.path, file.role]));
    expect(roles).toEqual({
      "hier/hier.kicad_pro": "project",
      "hier/hier.kicad_sch": "schematic",
      "hier/channel.kicad_sch": "sheet",
      "hier/sub/monitor.kicad_sch": "sheet",
      "hier/sub/probe.kicad_sch": "sheet",
      "hier/sym-lib-table": "library-table",
      "hier/fp-lib-table": "library-table",
      "hier/fixture.kicad_sym": "library",
      ...Object.fromEntries(
        [
          "C_0805",
          "Conn_2_THT",
          "LED_0603",
          "MountingHole_3.2mm",
          "R_0603",
          "R_0805",
          "SOT-23",
          "TestPoint",
        ].map((fp) => [`hier/fixture.pretty/${fp}.kicad_mod`, "library"]),
      ),
    });
    for (const file of stored_.project.files) expect(file.sha256, file.path).toBe(pristine[file.path]);
    expect(stored_.project.files.find((file) => file.path === "hier/hier.kicad_sch")?.format).toBe(20260306);
    expect(stored_.summary.counts).toEqual(doc.summary.counts);
    // File hashes live only in result.json (R11).
    expect(JSON.stringify(doc)).not.toMatch(/sha256/);
    expect((await readdir(join(dir, "electronics-results", "doc-1"))).sort()).toEqual([
      "erc.json",
      "report.md",
      "result.json",
    ]);
  });

  it("reads the hierarchy, symbol instances and nets of a project (REQ-FUNC-57feb0b5, REQ-DATA-5ff34212)", async () => {
    const doc = await full(ok(["inspect", "--project", "hier/hier.kicad_pro"]));
    expect(
      doc.summary.hierarchy.map((sheet: { path: string; file: string; page: string }) => [
        sheet.path,
        sheet.file,
        sheet.page,
      ]),
    ).toEqual([
      ["/", "hier/hier.kicad_sch", "1"],
      ["/ch1/", "hier/channel.kicad_sch", "2"],
      ["/ch2/", "hier/channel.kicad_sch", "3"],
      ["/monitor/", "hier/sub/monitor.kicad_sch", "4"],
      ["/monitor/probe/", "hier/sub/probe.kicad_sch", "5"],
    ]);
    const instances = doc.summary.instances as Array<
      Record<string, unknown> & { reference: string; uuidPath: string }
    >;
    expect(instances).toHaveLength(17);
    expect(instances.map((instance) => instance.reference).sort()).toEqual(
      [
        "C1",
        "C10",
        "C2",
        "C3",
        "D101",
        "D201",
        "H1",
        "J1",
        "J2",
        "R101",
        "R102",
        "R201",
        "R202",
        "R401",
        "R402",
        "TP501",
        "U1",
      ].sort(),
    );
    const byRef = Object.fromEntries(instances.map((instance) => [instance.reference, instance]));
    const [r101, r201] = [byRef.R101, byRef.R201] as unknown as Array<{
      uuidPath: string;
      sheetPath: string;
    }>;
    expect(r101?.uuidPath.split("/").at(-1)).toBe(r201?.uuidPath.split("/").at(-1));
    expect(r101?.uuidPath).not.toBe(r201?.uuidPath);
    expect([r101?.sheetPath, r201?.sheetPath]).toEqual(["/ch1/", "/ch2/"]);
    expect(byRef.R101).toMatchObject({
      value: "1k",
      footprint: "fixture:R_0603",
      libId: "fixture:R",
      mpn: "FX-R0603-1K",
      dnp: false,
      unit: 1,
    });
    expect(byRef.J1).toMatchObject({ mpn: null, manufacturer: null });
    expect(byRef.C3).toMatchObject({ dnp: true, excludeFromBom: false });
    expect(byRef.H1).toMatchObject({ excludeFromBom: true, dnp: false });
    expect(byRef.TP501).toMatchObject({ sheetPath: "/monitor/probe/" });
    const nets = Object.fromEntries(
      (doc.summary.nets as Array<{ name: string; nodes: Array<{ reference: string; pin: string }> }>).map(
        (net) => [net.name, net.nodes.map((node) => `${node.reference}.${node.pin}`).sort()],
      ),
    );
    expect(nets).toEqual({
      "+3V3": ["C10.1", "C2.1", "C3.1", "R401.1", "U1.2"],
      "+5V": ["C1.1", "J1.1", "U1.3"],
      GND: [
        "C1.2",
        "C10.2",
        "C2.2",
        "C3.2",
        "D101.1",
        "D201.1",
        "J1.2",
        "R102.2",
        "R202.2",
        "R402.2",
        "U1.1",
      ],
      "/EN_A": ["J2.1", "R101.1", "R102.1"],
      "/EN_B": ["J2.2", "R201.1", "R202.1"],
      "/ch1/LED": ["D101.2", "R101.2"],
      "/ch2/LED": ["D201.2", "R201.2"],
      "/monitor/MID": ["R401.2", "R402.1", "TP501.1"],
    });
    expect(doc.summary.board).toBeNull();
  });

  it("pages through a run's lists with query (N1, R12)", async () => {
    const doc = ok(["inspect", "--project", "hier/hier.kicad_pro", "--run-id", "q-1"]);
    expect(doc.sections).toMatchObject({
      "summary.instances": 17,
      "summary.nets": 8,
      "summary.hierarchy": 5,
    });
    expect(doc.query).toContain("kicad-tool query --run q-1");
    const listed = kt(["query", "--run", "q-1"], dir);
    expect(listed.code, listed.stdout).toBe(0);
    expect(JSON.parse(listed.stdout).sections).toMatchObject({ "summary.nets": 8, "project.files": 5 });
    const first = JSON.parse(
      kt(["query", "--run", "q-1", "--section", "instances", "--limit", "5"], dir).stdout,
    );
    expect(first).toMatchObject({ section: "summary.instances", total: 17, offset: 0, returned: 5, next: 5 });
    const last = JSON.parse(
      kt(["query", "--run", "q-1", "--section", "instances", "--offset", "15"], dir).stdout,
    );
    expect(last).toMatchObject({ total: 17, returned: 2, next: null });
    const net = JSON.parse(kt(["query", "--run", "q-1", "--section", "nets", "--net", "GND"], dir).stdout);
    expect(net.items.map((item: { name: string }) => item.name)).toEqual(["GND"]);
    const ref = JSON.parse(
      kt(["query", "--run", "electronics-results/q-1", "--section", "nets", "--ref", "R401"], dir).stdout,
    );
    expect(ref.items.map((item: { name: string }) => item.name).sort()).toEqual(["+3V3", "/monitor/MID"]);
    const text = JSON.parse(
      kt(["query", "--run", "q-1", "--section", "instances", "--filter", "fx-r0603"], dir).stdout,
    );
    expect(text.total).toBe(6);
    expect(JSON.parse(kt(["query", "--run", "q-1", "--section", "nope"], dir).stdout).note).toMatch(
      /No list named/,
    );
    refusal(kt(["query", "--run", "missing-run"], dir), "path", /no run folder/);
  });

  it("writes the KiCad netlist and normalized nets (REQ-FUNC-c2f97c86)", async () => {
    const doc = ok(["netlist", "--project", "hier/hier.kicad_pro", "--run-id", "net-1"]);
    expect([...doc.artifacts].sort()).toEqual([
      "electronics-results/net-1/netlist.net",
      "electronics-results/net-1/nets.json",
      "electronics-results/net-1/report.md",
      "electronics-results/net-1/result.json",
    ]);
    const netlist = await readFile(join(dir, "electronics-results/net-1/netlist.net"), "utf8");
    expect(netlist.trimStart().startsWith("(export")).toBe(true);
    const nets = JSON.parse(await readFile(join(dir, "electronics-results/net-1/nets.json"), "utf8"));
    expect(nets.nets.map((net: { name: string }) => net.name).sort()).toEqual(
      ["+3V3", "+5V", "/EN_A", "/EN_B", "/ch1/LED", "/ch2/LED", "/monitor/MID", "GND"].sort(),
    );
    const en = nets.nets.find((net: { name: string }) => net.name === "/EN_A");
    expect(en.nodes).toContainEqual({
      reference: "R101",
      pin: "1",
      pinFunction: "~_1",
      pinName: "",
      pinType: "passive",
    });
    expect(
      nets.components.find((component: { reference: string }) => component.reference === "R201").instances,
    ).toHaveLength(1);
  });

  it("writes a BOM grouped by value, footprint, manufacturer, MPN and DNP (REQ-DATA-1adc8a2b, N4)", async () => {
    const doc = ok(["bom", "--project", "hier/hier.kicad_pro", "--run-id", "bom-1"]);
    const csv = (await readFile(join(dir, "electronics-results/bom-1/bom.csv"), "utf8"))
      .trim()
      .split(/\r?\n/);
    expect(csv).toEqual([
      "Quantity,References,Value,Footprint,Manufacturer,MPN,Description,Datasheet,DNP",
      '3,"C1,C2,C10",10uF,fixture:C_0805,,FX-C0805-10U,,,',
      "1,C3,10uF,fixture:C_0805,,FX-C0805-10U,,,yes",
      '2,"D101,D201",LED_G,fixture:LED_0603,,FX-LED-G,,,',
      "1,J1,PWR_IN,fixture:Conn_2_THT,,,,,",
      "1,J2,EN_IN,fixture:Conn_2_THT,,,,,",
      '2,"R101,R201",1k,fixture:R_0603,,FX-R0603-1K,,,',
      '2,"R102,R202",100k,fixture:R_0603,,FX-R0603-100K,,,',
      '2,"R401,R402",10k,fixture:R_0603,,FX-R0603-10K,,,',
      "1,TP501,TP,fixture:TestPoint,,,,,",
      "1,U1,LDO_3V3,fixture:SOT-23,,FX-LDO33,,,",
    ]);
    const bom = JSON.parse(await readFile(join(dir, "electronics-results/bom-1/bom.json"), "utf8"));
    expect(bom.excluded.map((instance: { reference: string }) => instance.reference)).toEqual(["H1"]);
    expect(bom.instances).toHaveLength(17);
    expect(doc.summary.counts).toEqual({ rows: 10, parts: 16, excluded: 1, dnp: 1 });
    // Manufacturer and extra fields as columns and grouping keys.
    ok(["bom", "--project", "features", "--fields", "LCSC", "--run-id", "bom-2"]);
    const extra = (await readFile(join(dir, "electronics-results/bom-2/bom.csv"), "utf8"))
      .trim()
      .split(/\r?\n/);
    expect(extra[0]).toBe(
      "Quantity,References,Value,Footprint,Manufacturer,MPN,Description,Datasheet,DNP,LCSC",
    );
    expect(extra).toContain("1,U3,LDO_3V3,fixture:SOT-23,Fixture Semi,FX-LDO33,,,,C0000001");
  });

  it("applies a KiCad 10 design variant and keeps multi-unit symbols as one part (R5, R6, N12)", async () => {
    const inspected = await full(ok(["inspect", "--project", "features/features.kicad_pro"]));
    expect(inspected.summary.variants).toEqual(["LITE"]);
    expect(inspected.summary.counts).toMatchObject({ instances: 13, parts: 12 });
    const units = inspected.summary.instances
      .filter((instance: { reference: string }) => instance.reference === "U2")
      .map((instance: { unit: number }) => instance.unit)
      .sort();
    expect(units).toEqual([1, 2]);
    const plain = await full(ok(["bom", "--project", "features", "--run-id", "var-0"]));
    const lite = await full(ok(["bom", "--project", "features", "--variant", "LITE", "--run-id", "var-1"]));
    const row = (doc: FullDocument, ref: string) =>
      doc.summary.rows.find((item: { references: string[] }) => item.references.includes(ref));
    expect(row(plain, "R1")).toMatchObject({ dnp: false, value: "4k7" });
    expect(row(lite, "R1")).toMatchObject({ dnp: true });
    expect(row(plain, "R3")).toMatchObject({ value: "1k" });
    expect(row(lite, "R3")).toMatchObject({ value: "2k2" });
    expect(row(plain, "U2")).toMatchObject({ quantity: 1 });
    expect(lite.summary.variant).toBe("LITE");
    const unknown = ok(["bom", "--project", "features", "--variant", "FULL"]);
    expect(unknown.warnings.join(" ")).toMatch(/no variant 'FULL'.*default variant/);
  });

  it("reports ERC violations with sheets, objects and exclusions (REQ-FUNC-25b51df0, REQ-FUNC-0bf83952, R1)", async () => {
    const clean = ok(["erc", "--project", "hier/hier.kicad_pro"]);
    expect(clean.summary.counts).toEqual({ error: 0, warning: 0, exclusion: 0 });
    const doc = ok(["erc", "--project", "erc/erc.kicad_pro", "--run-id", "erc-1"]);
    expect(doc.summary.counts).toEqual({ error: 6, warning: 2, exclusion: 0 });
    expect(doc.summary.types).toEqual({
      power_pin_not_driven: 1,
      wire_dangling: 1,
      unconnected_wire_endpoint: 2,
      pin_not_connected: 1,
      pin_not_driven: 2,
      pin_to_pin: 1,
    });
    // The brief shows every type before a second item of one type.
    expect(new Set(doc.summary.top.map((item: { type: string }) => item.type)).size).toBe(6);
    const stored_ = await full(doc);
    const found = (
      stored_.summary.violations as Array<{
        type: string;
        severity: string;
        sheet: { path: string };
        items: Array<{ reference?: string }>;
      }>
    ).map((violation) =>
      [
        violation.sheet.path,
        violation.type,
        violation.severity,
        violation.items.map((item) => item.reference ?? "-").join("+"),
      ].join(" "),
    );
    expect(found.sort()).toEqual(
      [
        "/ power_pin_not_driven error #PWR105",
        "/ wire_dangling error -",
        "/ unconnected_wire_endpoint warning -",
        "/ unconnected_wire_endpoint warning -",
        "/blk1/ pin_not_connected error U101",
        "/blk1/ pin_not_driven error U101",
        "/blk2/ pin_not_driven error U201",
        "/blk1/ pin_to_pin error U101+U201",
      ].sort(),
    );
    const wire = stored_.summary.violations.find(
      (violation: { type: string }) => violation.type === "wire_dangling",
    );
    expect(wire.items[0]).toMatchObject({ x: 127, y: 76.2 });
    expect(doc.summary.ignoredChecks).toContain("simulation_model_issue");
    expect(stored_.summary.duplicateReferences).toMatchObject([
      { reference: "R1", unit: 1, count: 2, sheets: ["/", "/"] },
    ]);
    expect(doc.summary.duplicates).toEqual(["R1 x2"]);
    expect(doc.summary.duplicateCount).toBe(1);
    const [duplicate] = stored_.summary.duplicateReferences as Array<{ uuidPaths: string[] }>;
    expect(new Set(duplicate?.uuidPaths).size).toBe(2);
    for (const path of duplicate?.uuidPaths ?? []) expect(path).toMatch(/^\/[0-9a-f-]{36}$/);
    const report = await readFile(join(dir, "electronics-results/erc-1/report.md"), "utf8");
    expect(report).toContain("Duplicate references (kicad-tool's check, not KiCad's): R1 (unit 1) x2");
    expect(report.indexOf("## Summary")).toBeLessThan(report.indexOf("## Project files"));
    // An excluded violation is an exclusion, never an error: KiCad 10 keeps its severity and marks it excluded.
    const excluded = ok(["erc", "--project", "excl/erc.kicad_pro", "--run-id", "erc-x"]);
    expect(excluded.summary.counts).toEqual({ error: 5, warning: 2, exclusion: 1 });
    const excludedFull = await full(excluded);
    expect(
      excludedFull.summary.violations.filter((v: { type: string }) => v.type === "wire_dangling"),
    ).toEqual([expect.objectContaining({ severity: "exclusion", kicadSeverity: "error" })]);
    // A symbol without an instance entry for its path (an edited file): left out of the check, with a warning.
    const layouts = await workbench("layouts");
    try {
      const modern = await readFile(join(layouts, "erc", "erc.kicad_sch"), "utf8");
      const rootPath = /\(path "(\/[0-9a-f-]+)"\s*\(reference "R1"\)/.exec(modern)?.[1] as string;
      const second = modern.lastIndexOf(`(path "${rootPath}"`, modern.lastIndexOf('(reference "R1")'));
      await writeFile(
        join(layouts, "erc", "erc.kicad_sch"),
        `${modern.slice(0, second)}(path "/11111111-1111-1111-1111-111111111111"${modern.slice(second + rootPath.length + 8)}`,
      );
      const fallback = ok(["erc", "--project", "erc/erc.kicad_pro"], layouts);
      expect(fallback.summary.duplicateCount).toBe(0);
      expect(fallback.warnings.join(" ")).toMatch(/1 placed symbol instance\(s\) have no reference entry/);
    } finally {
      await rm(layouts, { recursive: true, force: true });
    }
    const edges = await workbench("edges");
    try {
      // An empty instance reference is unannotated: KiCad's netlist shows R?, so R1 is no duplicate.
      const modern = await readFile(join(edges, "erc", "erc.kicad_sch"), "utf8");
      const at = modern.lastIndexOf('(reference "R1")');
      await writeFile(
        join(edges, "erc", "erc.kicad_sch"),
        `${modern.slice(0, at)}(reference "")${modern.slice(at + 16)}`,
      );
      expect(ok(["erc", "--project", "erc/erc.kicad_pro"], edges).summary.duplicateCount).toBe(0);
      const shown = await kicadReferences(edges, "erc/erc.kicad_pro");
      expect(shown.filter((reference) => reference === "R1")).toHaveLength(1);
      expect(shown).toContain("R?");
      // Repeated items: KiCad takes the last `reference` of an entry and the last entry for a path, as kicad-tool does.
      await writeFile(
        join(edges, "erc", "erc.kicad_sch"),
        `${modern.slice(0, at)}(reference "R2") (reference "R1")${modern.slice(at + 16)}`,
      );
      expect(ok(["erc", "--project", "erc/erc.kicad_pro"], edges).summary.duplicates).toEqual(["R1 x2"]);
      expect(await kicadReferences(edges, "erc/erc.kicad_pro")).not.toContain("R2");
      const entry = modern.lastIndexOf("(path ", at);
      const end = modern.indexOf(")", modern.indexOf("(unit ", at) + 6) + 1;
      expect(modern.slice(end).trimStart().startsWith(")")).toBe(true);
      const close = modern.indexOf(")", end) + 1;
      const path = /\(path "([^"]+)"/.exec(modern.slice(entry))?.[1] as string;
      await writeFile(
        join(edges, "erc", "erc.kicad_sch"),
        `${modern.slice(0, close)}\n\t\t\t\t(path "${path}" (reference "R2") (unit 1))${modern.slice(close)}`,
      );
      expect(ok(["erc", "--project", "erc/erc.kicad_pro"], edges).summary.duplicateCount).toBe(0);
      expect(await kicadReferences(edges, "erc/erc.kicad_pro")).toContain("R2");
      // Unannotated symbols (R?) are KiCad's own ERC check, not duplicates.
      await writeFile(join(edges, "erc", "erc.kicad_sch"), modern.replaceAll('"R1"', '"R?"'));
      expect(ok(["erc", "--project", "erc/erc.kicad_pro"], edges).summary.duplicateCount).toBe(0);
    } finally {
      await rm(edges, { recursive: true, force: true });
    }
    expect(doc.summary.libraryIssues).toEqual([]);
    expect(
      JSON.parse(await readFile(join(dir, "electronics-results/erc-1/erc.json"), "utf8")).$schema,
    ).toContain("erc");
  });

  it("runs a tolerantly read project: shared and missing sheets, user variables, the model check (R17-R21)", async () => {
    const doc = ok(["erc", "--project", "tolerant/main", "--run-id", "tol-1"]);
    const full_ = await full(doc);
    expect(doc.summary.missingSheets).toEqual([
      expect.objectContaining({
        sheet: "gone",
        file: "gone.kicad_sch",
        reason: expect.stringContaining("does not exist"),
      }),
    ]);
    expect(full_.project.files.map((file) => file.path)).toContain("tolerant/shared/block.kicad_sch");
    expect(doc.warnings.join(" ")).toMatch(/company \(unresolved\)/);
    expect(doc.warnings.join(" ")).toMatch(/Sheet 'gone'.*goes on/);
    expect(doc.assumptions.join(" ")).toMatch(
      /simulation model check \(error\) was set to ignore on the work copy/,
    );
    expect(doc.assumptions.join(" ")).toMatch(/--project named a folder/);
    expect(full_.libraries).toContainEqual(
      expect.objectContaining({ name: "company", status: "unresolved" }),
    );
    const inspected = await full(ok(["inspect", "--project", "tolerant/main/tolerant.kicad_pro"]));
    expect(
      inspected.summary.hierarchy.map((sheet: { path: string; file: string }) => [sheet.path, sheet.file]),
    ).toEqual([
      ["/", "tolerant/main/tolerant.kicad_sch"],
      ["/shared/", "tolerant/shared/block.kicad_sch"],
    ]);
    expect(
      inspected.summary.instances.map((instance: { reference: string }) => instance.reference).sort(),
    ).toEqual(["J1", "R101"]);
    // A sheet outside the workbench is read only in Bypass mode, where file tools reach the whole file system.
    const outer = await realpath(await mkdtemp(join(tmpdir(), "vera-kicad-outer-")));
    try {
      const bench = join(outer, "bench");
      await mkdir(bench);
      await cp(join(fixtures, "tolerant", "main"), join(bench, "main"), { recursive: true });
      await cp(join(fixtures, "tolerant", "shared"), join(outer, "shared"), { recursive: true });
      await writeFile(
        join(bench, "main", "tolerant.kicad_sch"),
        (await readFile(join(fixtures, "tolerant", "main", "tolerant.kicad_sch"), "utf8")).replace(
          '"../shared/block.kicad_sch"',
          '"../../shared/block.kicad_sch"',
        ),
      );
      const confined = ok(["netlist", "--project", "main"], bench);
      expect(confined.summary.missingSheets.map((item: { reason: string }) => item.reason).join(" ")).toMatch(
        /outside the workbench/,
      );
      const bypass = ok(["netlist", "--project", "main"], bench, {
        ...sourceEnv(),
        VERA_PATH_SCOPE: "filesystem",
      });
      expect(bypass.summary.missingSheets.map((item: { sheet: string }) => item.sheet)).toEqual(["gone"]);
      expect(bypass.summary.counts.components).toBe(2);
    } finally {
      await rm(outer, { recursive: true, force: true });
    }
  });

  it("reads a project as KiCad 10 does: a quote inside a word, a symbol folder, a backslash (REQ-REL-c4b14f26, R29)", async () => {
    const work = await workbench("agree");
    try {
      const root = await readFile(join(work, "erc", "erc.kicad_sch"), "utf8");
      await writeFile(
        join(work, "erc", "erc.kicad_sch"),
        root.replace(
          "\n\t(sheet\n",
          '\n\t(text x" (at 0 0 0))\n\t(sheet (at 76.2 136.84) (size 20.32 7.62) (uuid "00000000-0000-0000-0000-0000000000bb") (property "Sheetname" "blk3" (at 76.2 136.14 0)) (property "Sheetfile" "block.kicad_sch" (at 76.2 145.06 0)))\n\t(text y" (at 0 0 0))\n\t(sheet\n',
        ),
      );
      const inspected = await full(ok(["inspect", "--project", "erc/erc.kicad_pro"], work), work);
      expect(inspected.summary.hierarchy.map((sheet: { path: string }) => sheet.path)).toContain("/blk3/");
      const netlist = ok(["netlist", "--project", "erc/erc.kicad_pro"], work);
      const net = netlist.artifacts.find((artifact) => artifact.endsWith("netlist.net")) as string;
      expect(await readFile(join(work, net), "utf8")).toContain('(name "/blk3/")');
      // KiCad 10 reads a symbol library given as a folder of .kicad_sym files; kicad-tool copies them.
      await writeFile(join(work, "erc", "erc.kicad_sch"), root);
      await mkdir(join(work, "erc", "symbols"));
      await cp(join(work, "erc", "fixture.kicad_sym"), join(work, "erc", "symbols", "fixture.kicad_sym"));
      await rm(join(work, "erc", "fixture.kicad_sym"));
      const table = await readFile(join(work, "erc", "sym-lib-table"), "utf8");
      await writeFile(
        join(work, "erc", "sym-lib-table"),
        table.replace("${KIPRJMOD}/fixture.kicad_sym", "${KIPRJMOD}/symbols"),
      );
      const run = await full(ok(["erc", "--project", "erc/erc.kicad_pro"], work), work);
      expect(run.project.files.map((file) => file.path)).toContain("erc/symbols/fixture.kicad_sym");
      expect(run.summary.libraryIssues).toEqual([]);
      // A sheet file written with a backslash (an older Windows file) reads as a folder separator.
      const hier = await readFile(join(work, "hier", "hier.kicad_sch"), "utf8");
      await writeFile(
        join(work, "hier", "hier.kicad_sch"),
        hier.replace('"sub/monitor.kicad_sch"', '"sub\\\\monitor.kicad_sch"'),
      );
      const read = await full(ok(["inspect", "--project", "hier/hier.kicad_pro"], work), work);
      expect(read.summary.hierarchy.map((sheet: { file: string }) => sheet.file)).toContain(
        "hier/sub/monitor.kicad_sch",
      );
      expect(read.summary.missingSheets).toEqual([]);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("groups missing libraries as ERC library issues (REQ-REL-421726b7, R13)", async () => {
    const work = await workbench("libs");
    try {
      await rm(join(work, "hier", "sym-lib-table"));
      const run = ok(["erc", "--project", "hier/hier.kicad_pro"], work);
      expect(run.summary.libraryIssues).toEqual([
        { kind: "symbol", library: "fixture", count: expect.any(Number) },
      ]);
      expect(run.summary.libraryIssues[0].count).toBeGreaterThan(0);
      const table = await readFile(join(work, "erc", "sym-lib-table"), "utf8");
      await writeFile(
        join(work, "erc", "sym-lib-table"),
        table.replace("${KIPRJMOD}/fixture.kicad_sym", "$(KIPRJMOD)/fixture.kicad_sym"),
      );
      const fpTable = await readFile(join(work, "erc", "fp-lib-table"), "utf8");
      await writeFile(
        join(work, "erc", "fp-lib-table"),
        fpTable.replace("${KIPRJMOD}/fixture.pretty", "%KIPRJMOD%//fixture.pretty"),
      );
      const other = ok(["erc", "--project", "erc/erc.kicad_pro"], work);
      const files = (await full(other, work)).project.files.map((file) => file.path);
      expect(files).toContain("erc/fixture.kicad_sym");
      expect(files).toContain("erc/fixture.pretty/R_0603.kicad_mod");
      expect(other.summary.libraryIssues).toEqual([]);
      // A vendored library past the hashed-file limit is copied without hashes, never refused (R16).
      const hashed = settle(seam("hashed", ["4", "erc", "--project", "erc/erc.kicad_pro"], work), "hashed");
      expect(hashed.code, hashed.stdout).toBe(0);
      expect(hashed.doc?.warnings.join(" ")).toMatch(
        /library file\(s\) past the first 4 project files were copied without a hash/,
      );
      const unhashed = (await full(hashed.doc as ToolDocument, work)).project.files.filter(
        (file) => file.sha256 === null,
      );
      expect(unhashed.length).toBeGreaterThan(0);
      for (const file of unhashed) expect(file.role).toBe("library");
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("reads board layers, stackup, dimensions, tracks, vias, net classes and statistics (REQ-FUNC-fa7fc405, N7)", async () => {
    const doc = await full(ok(["inspect", "--project", "board/defects.kicad_pro"]));
    const board = doc.summary.board;
    expect(doc.summary.hierarchy).toEqual([]);
    expect(
      board.layers.slice(0, 2).map((layer: { name: string; type: string }) => [layer.name, layer.type]),
    ).toEqual([
      ["F.Cu", "signal"],
      ["B.Cu", "signal"],
    ]);
    expect(board.layers).toHaveLength(20);
    expect(
      board.stackup.layers.find((layer: { name: string }) => layer.name === "dielectric 1"),
    ).toMatchObject({
      type: "core",
      thickness: 1.51,
      material: "FR4",
      epsilonR: 4.5,
      lossTangent: 0.02,
    });
    expect(board.dimensions).toMatchObject({ width: 50, height: 30, thickness: 1.6 });
    expect(board.footprints.map((footprint: { reference: string }) => footprint.reference)).toEqual([
      "J1",
      "R1",
      "R2",
      "R3",
      "R4",
      "H1",
    ]);
    expect(
      board.footprints.find((footprint: { reference: string }) => footprint.reference === "H1"),
    ).toMatchObject({ x: 145, y: 125, excludeFromPos: true });
    const tracks = Object.fromEntries(
      board.tracks.map((track: { net: string; segments: number; length: number }) => [
        track.net,
        [track.segments, track.length],
      ]),
    );
    expect(tracks).toEqual({ VIN: [1, 9.05], OUT: [1, 8.1], GND: [2, 24.45], SIG: [2, 19.1] });
    expect(board.vias).toEqual([{ net: "GND", size: 0.8, drill: 0.4, count: 1 }]);
    expect(board.zones).toEqual([{ net: "GND", layers: ["B.Cu"] }]);
    expect(
      board.netClasses.map((netClass: { name: string; clearance: number }) => [
        netClass.name,
        netClass.clearance,
      ]),
    ).toEqual([
      ["Default", 0.2],
      ["Power", 1],
    ]);
    expect(board.netClassPatterns).toEqual([{ netclass: "Power", pattern: "VIN" }]);
    expect(board.unconnected).toBe("not-evaluated");
    expect(board.statistics).toMatchObject({
      copperLayers: 2,
      copperLayerNames: ["F.Cu", "B.Cu"],
      minTrackWidth: 0.25,
      viaKinds: { through: 1 },
      viaSizes: { "0.8/0.4": 1 },
    });
    expect(board.statistics.impedanceInputs).toContainEqual({
      layer: "F.Cu",
      copperThickness: 0.035,
      dielectric: "dielectric 1",
      dielectricThickness: 1.51,
      epsilonR: 4.5,
    });
    const plain = await full(ok(["inspect", "--project", "board/clean.kicad_pcb"]));
    expect(plain.summary.board.netClasses).toEqual([]);
    // A KiCad 9 board names nets by number; they read as names (R2).
    const nine = await full(ok(["inspect", "--project", "kicad9/defects9.kicad_pcb"]));
    const named = Object.fromEntries(
      nine.summary.board.tracks.map((track: { net: string; length: number }) => [track.net, track.length]),
    );
    expect(named).toEqual({ VIN: 9.05, OUT: 8.1, GND: 24.45, SIG: 19.1 });
    expect(nine.summary.board.vias).toEqual([{ net: "GND", size: 0.8, drill: 0.4, count: 1 }]);
    expect(nine.summary.board.zones).toEqual([{ net: "GND", layers: ["B.Cu"] }]);
    expect(nine.warnings.join(" ")).toMatch(/1 file\(s\) are in an earlier KiCad's format.*20241229/);
    const work = await workbench("nostackup");
    try {
      const text = await readFile(join(fixtures, "board", "clean.kicad_pcb"), "utf8");
      const start = text.indexOf("\t\t(stackup");
      const end = text.indexOf("\n\t\t)", start) + 4;
      await writeFile(join(work, "board", "clean.kicad_pcb"), text.slice(0, start) + text.slice(end));
      const run = await full(ok(["inspect", "--project", "board/clean.kicad_pcb"], work), work);
      expect(run.summary.board.stackup).toEqual({ available: false, layers: [] });
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("reports the short, the clearance, the unrouted pad, exclusions and the DRC limit (REQ-FUNC-3c1c35b7, R1)", async () => {
    const doc = ok(["drc", "--project", "board/defects.kicad_pro", "--run-id", "drc-1"]);
    expect(doc.summary.counts).toEqual({
      violations: { error: 2, warning: 0, exclusion: 0 },
      unconnected: 1,
      parity: 0,
    });
    expect(doc.summary.types).toEqual({ tracks_crossing: 1, clearance: 1, unconnected_items: 1 });
    const stored_ = await full(doc);
    const clearance = stored_.summary.violations.find(
      (violation: { type: string }) => violation.type === "clearance",
    );
    expect(clearance.description).toContain("1.0000 mm");
    expect(clearance.items.map((item: { x: number; y: number }) => [item.x, item.y])).toEqual([
      [114.05, 110],
      [115.95, 110],
    ]);
    expect(clearance.items.map((item: { reference?: string }) => item.reference)).toEqual(["R1", "R1"]);
    const crossing = stored_.summary.violations.find(
      (violation: { type: string }) => violation.type === "tracks_crossing",
    );
    expect(
      crossing.items.map((item: { x: number; y: number; description: string }) => [
        item.x,
        item.y,
        item.description.includes("[SIG]") ? "SIG" : "OUT",
      ]),
    ).toEqual([
      [120.05, 120, "SIG"],
      [115.95, 110, "OUT"],
    ]);
    expect(
      stored_.summary.unconnected[0].items.map((item: { x: number; y: number }) => [item.x, item.y]),
    ).toEqual([
      [105, 113.5],
      [114.05, 120],
    ]);
    expect(
      stored_.summary.unconnected[0].items.map((item: { description: string }) => item.description).join(" "),
    ).toContain("R3");
    expect(doc.summary.zonesRefilled).toBe(true);
    expect(doc.summary.parityChecked).toBe(false);
    expect(doc.limits.join(" ")).toMatch(
      /zero violations does not validate function, current capacity, impedance or return paths/,
    );
    const clean = ok(["drc", "--project", "board/clean.kicad_pcb"]);
    expect(clean.summary.counts).toEqual({
      violations: { error: 0, warning: 0, exclusion: 0 },
      unconnected: 0,
      parity: 0,
    });
    const excluded = ok(["drc", "--project", "excl/pcb/defects.kicad_pro"]);
    expect(excluded.summary.counts.violations).toEqual({ error: 0, warning: 0, exclusion: 1 });
    expect((await full(excluded)).summary.violations[0]).toMatchObject({
      type: "tracks_crossing",
      severity: "exclusion",
      kicadSeverity: "error",
    });
    const work = await workbench("parity");
    try {
      await cp(join(work, "board", "defects.kicad_pcb"), join(work, "hier", "hier.kicad_pcb"));
      const run = ok(["drc", "--project", "hier/hier.kicad_pro"], work);
      expect(run.summary.parityChecked).toBe(true);
      expect(run.summary.counts.parity).toBeGreaterThan(0);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("refills zones on the work copy by default and says which was done (REQ-FUNC-fdd959d4, R10)", async () => {
    const before = (await hashes(dir))["board/defects.kicad_pcb"];
    for (const [flag, refilled] of [
      [[], true],
      [["--no-refill-zones"], false],
    ] as const) {
      const record = join(dir, "calls-refill.json");
      const run = settle(
        seam("calls", [record, "drc", "--project", "board/defects.kicad_pro", ...flag], dir),
        "refill",
      );
      expect(run.code, run.stdout).toBe(0);
      expect(run.doc?.summary.zonesRefilled).toBe(refilled);
      expect(run.doc?.summary.counts.unconnected).toBe(1);
      expect(run.doc?.assumptions.join(" ")).toMatch(
        refilled ? /refilled the zones of the work copy/ : /without refilling zones/,
      );
      const calls = JSON.parse(await readFile(record, "utf8")) as Array<{ args: string[] }>;
      const drc = calls.find((call) => call.args[0] === "pcb" && call.args[1] === "drc");
      expect(drc?.args.includes("--refill-zones")).toBe(refilled);
      expect(calls.flatMap((call) => call.args)).not.toContain("--save-board");
      await rm(record);
    }
    expect((await hashes(dir))["board/defects.kicad_pcb"]).toBe(before);
  });

  it("exports schematic and board PDF and SVG files with page and file checks (REQ-FUNC-bad2229c, R8, N9)", async () => {
    const sch = ok([
      "export",
      "--project",
      "hier/hier.kicad_pro",
      "--kind",
      "sch-pdf",
      "--per-sheet",
      "--run-id",
      "x-sch-pdf",
    ]);
    expect(sch.summary.checks).toEqual([
      { id: "pages", status: "pass", detail: "5 PDF pages for 5 sheet instances" },
    ]);
    expect(sch.summary.files.map((file: { path: string }) => file.path)).toEqual([
      "electronics-results/x-sch-pdf/exports/hier.pdf",
      "electronics-results/x-sch-pdf/exports/sheets/hier-p1-root.pdf",
      "electronics-results/x-sch-pdf/exports/sheets/hier-p2-ch1.pdf",
      "electronics-results/x-sch-pdf/exports/sheets/hier-p3-ch2.pdf",
      "electronics-results/x-sch-pdf/exports/sheets/hier-p4-monitor.pdf",
      "electronics-results/x-sch-pdf/exports/sheets/hier-p5-monitor_probe.pdf",
    ]);
    const single = await full(sch);
    for (const file of single.summary.files.slice(1)) expect(file.pages ?? 1).toBe(1);
    const svg = ok([
      "export",
      "--project",
      "hier/hier.kicad_pro",
      "--kind",
      "sch-svg",
      "--run-id",
      "x-sch-svg",
    ]);
    expect(svg.summary.fileCount).toBe(5);
    expect(svg.summary.checks).toEqual([
      { id: "files", status: "pass", detail: "5 SVG files for 5 sheet instances" },
    ]);
    const pcb = ok([
      "export",
      "--project",
      "board/defects.kicad_pro",
      "--kind",
      "pcb-pdf",
      "--layers",
      "F.Cu,B.Cu,Edge.Cuts",
      "--run-id",
      "x-pcb-pdf",
    ]);
    expect(pcb.summary.files).toEqual([
      { path: "electronics-results/x-pcb-pdf/exports/defects-pcb.pdf", check: "pass" },
    ]);
    expect(pcb.summary.checks).toEqual([{ id: "pages", status: "pass", detail: "3 PDF pages for 3 layers" }]);
    const pcbSvg = ok([
      "export",
      "--project",
      "board/defects.kicad_pro",
      "--kind",
      "pcb-svg",
      "--layers",
      "F.Cu,Edge.Cuts",
      "--run-id",
      "x-pcb-svg",
    ]);
    expect(pcbSvg.summary.checks).toEqual([
      { id: "files", status: "pass", detail: "2 SVG files for 2 layers" },
    ]);
    // Without --layers: copper, silkscreens and fab layers, each over the outline.
    const view = ok([
      "export",
      "--project",
      "board/defects.kicad_pro",
      "--kind",
      "pcb-pdf",
      "--run-id",
      "x-pcb-view",
    ]);
    expect(view.summary.layers).toEqual(["F.Cu", "B.Cu", "F.SilkS", "B.SilkS", "F.Fab", "B.Fab"]);
    expect(view.summary.commonLayers).toEqual(["Edge.Cuts"]);
    expect(view.assumptions.join(" ")).toMatch(/default set for pcb-pdf/);
    for (const doc of [sch, svg, pcb, pcbSvg, view]) {
      for (const file of doc.summary.files) expect(file.check, file.path).toBe("pass");
      expect(doc.summary.options).toBeDefined();
    }
    const pdf = await readFile(join(dir, "electronics-results/x-sch-pdf/exports/hier.pdf"), "latin1");
    expect(pdf.startsWith("%PDF-")).toBe(true);
  });

  it("exports Gerber, drill and position files with complete default layers and verifications (REQ-FUNC-9cb44e40, R3, R4, R22, R23)", async () => {
    const layers = "F.Cu,B.Cu,F.Mask,B.Mask,Edge.Cuts";
    const gerbers = ok([
      "export",
      "--project",
      "board/defects.kicad_pro",
      "--kind",
      "gerbers",
      "--layers",
      layers,
      "--run-id",
      "x-gerbers",
    ]);
    expect(gerbers.summary.layers).toEqual(layers.split(","));
    const files = (await full(gerbers)).summary.files as Array<{
      path: string;
      check: string;
      layer?: string;
      fileFunction?: string;
    }>;
    expect(files).toHaveLength(6);
    expect(
      Object.fromEntries(files.filter((file) => file.layer).map((file) => [file.layer, file.fileFunction])),
    ).toEqual({
      "F.Cu": "Copper,L1,Top",
      "B.Cu": "Copper,L2,Bot",
      "F.Mask": "Soldermask,Top",
      "B.Mask": "Soldermask,Bot",
      "Edge.Cuts": "Profile,NP",
    });
    for (const file of files) expect(file.check, file.path).toBe("pass");
    expect(gerbers.summary.checks).toEqual([
      { id: "copper", status: "pass", detail: "every copper layer of the board (2) exported" },
      { id: "outline", status: "pass", detail: "Edge.Cuts exported" },
    ]);
    expect(gerbers.summary.options).toMatchObject({ x2: true, netlistAttributes: true, precision: 6 });
    // The default set: every copper layer, masks, silkscreens, pastes and the outline.
    const defaults = ok([
      "export",
      "--project",
      "board/defects.kicad_pro",
      "--kind",
      "gerbers",
      "--run-id",
      "x-gerbers-default",
    ]);
    expect(defaults.summary.layers).toEqual([
      "F.Cu",
      "B.Cu",
      "F.Mask",
      "B.Mask",
      "F.SilkS",
      "B.SilkS",
      "F.Paste",
      "B.Paste",
      "Edge.Cuts",
    ]);
    // KiCad's standard and user names; an unknown name is left out with a warning; a missing copper layer fails.
    const named = ok([
      "export",
      "--project",
      "board/defects.kicad_pro",
      "--kind",
      "gerbers",
      "--layers",
      "f.cu,F.Silkscreen,Nope.Layer,Edge.Cuts",
    ]);
    expect(named.summary.layers).toEqual(["F.Cu", "F.SilkS", "Edge.Cuts"]);
    expect(named.warnings.join(" ")).toMatch(/no layer 'Nope.Layer'; it was left out/);
    expect(named.summary.checks).toContainEqual({
      id: "copper",
      status: "fail",
      detail: "copper layers not exported: B.Cu",
    });
    const stray = ok([
      "export",
      "--project",
      "board/defects.kicad_pro",
      "--kind",
      "drill",
      "--layers",
      "F.Cu",
      "--run-id",
      "x-drill",
    ]);
    expect(stray.warnings.join(" ")).toMatch(/--layers F.Cu does not apply to --kind drill; it was ignored/);
    expect(stray.summary.counts).toEqual({ plated: 3, nonPlated: 1, boardPlated: 3, boardNonPlated: 1 });
    expect(stray.summary.checks.find((check: { id: string }) => check.id === "holes").status).toBe("pass");
    const pos = ok(["export", "--project", "board/defects.kicad_pro", "--kind", "pos", "--run-id", "x-pos"]);
    expect(pos.summary.counts).toEqual({ rows: 5, footprints: 5, dnp: 0 });
    // DNP parts stay out of the position file unless --include-dnp keeps them.
    const fitted = ok(["export", "--project", "features", "--kind", "pos"]);
    expect(fitted.summary.counts).toEqual({ rows: 11, footprints: 11, dnp: 1 });
    expect(fitted.summary.checks[0].status).toBe("pass");
    expect(fitted.assumptions.join(" ")).toMatch(/leaves out parts marked DNP/);
    const all = ok(["export", "--project", "features", "--kind", "pos", "--include-dnp"]);
    expect(all.summary.counts).toEqual({ rows: 12, footprints: 12, dnp: 1 });
    const cut = settle(
      seam(
        "fail",
        [
          "truncate",
          "export",
          "--project",
          "board/defects.kicad_pro",
          "--kind",
          "gerbers",
          "--layers",
          layers,
          "--run-id",
          "x-cut",
        ],
        dir,
      ),
      "truncate",
    );
    expect(cut.code, cut.stdout).toBe(0);
    expect(
      ((cut.doc?.summary.files ?? []) as Array<{ check: string }>).filter((file) => file.check === "fail"),
    ).toHaveLength(1);
    const nojob = settle(
      seam(
        "fail",
        [
          "nojob",
          "export",
          "--project",
          "board/defects.kicad_pro",
          "--kind",
          "gerbers",
          "--layers",
          "F.Cu",
          "--run-id",
          "x-nojob",
        ],
        dir,
      ),
      "nojob",
    );
    expect(nojob.code, nojob.stdout).toBe(0);
    expect(nojob.doc?.summary.files).toContainEqual({
      path: "exports/gerbers/<job>",
      check: "fail",
      reason: "kicad-cli wrote no Gerber job file",
    });
    const work = await workbench("function");
    try {
      const board = await readFile(join(fixtures, "board", "defects.kicad_pcb"), "utf8");
      await writeFile(
        join(work, "board", "defects.kicad_pcb"),
        board.replace('(17 "Dwgs.User" user "User.Drawings")', '(17 "Dwgs.User" user "B.Cu")'),
      );
      const run = ok(
        ["export", "--project", "board/defects.kicad_pro", "--kind", "gerbers", "--layers", "F.Cu,B.Cu"],
        work,
      );
      const back = (
        (await full(run, work)).summary.files as Array<{ layer?: string; check: string; reason?: string }>
      ).find((file) => file.layer === "B.Cu");
      expect(back?.check).toBe("fail");
      expect(back?.reason).toMatch(/Copper.*Bot/);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("writes fabrication packages with the board houses' columns (N5)", async () => {
    const jlc = ok([
      "export",
      "--project",
      "features",
      "--kind",
      "fab",
      "--preset",
      "jlcpcb",
      "--run-id",
      "fab-jlc",
    ]);
    expect(jlc.summary.preset).toBe("jlcpcb");
    for (const check of jlc.summary.checks) expect(check.status, check.id).toBe("pass");
    const folder = join(dir, "electronics-results/fab-jlc/exports/fab");
    const bom = (await readFile(join(folder, "features-jlcpcb-bom.csv"), "utf8")).trim().split(/\r?\n/);
    expect(bom[0]).toBe("Comment,Designator,Footprint,LCSC Part #");
    expect(bom).toContain("LDO_3V3,U3,SOT-23,C0000001");
    expect(bom.join("\n")).not.toContain("R4");
    const cpl = (await readFile(join(folder, "features-jlcpcb-cpl.csv"), "utf8")).trim().split(/\r?\n/);
    expect(cpl[0]).toBe("Designator,Mid X,Mid Y,Layer,Rotation");
    expect(cpl).toHaveLength(12);
    expect(cpl.find((line) => line.startsWith("U1,"))).toMatch(/^U1,125\.0+,-112\.0+,Top,0\.0+$/);
    expect(jlc.limits.join(" ")).toMatch(/no rotation offsets/);
    expect(jlc.summary.files.map((file: { path: string }) => file.path)).toContain(
      "electronics-results/fab-jlc/exports/fab/features-jlcpcb-gerbers.zip",
    );
    const pcbway = ok([
      "export",
      "--project",
      "features",
      "--kind",
      "fab",
      "--preset",
      "pcbway",
      "--run-id",
      "fab-pcbway",
    ]);
    expect(pcbway.summary.checks.every((check: { status: string }) => check.status === "pass")).toBe(true);
    const pcbwayBom = await readFile(
      join(dir, "electronics-results/fab-pcbway/exports/fab/features-pcbway-bom.csv"),
      "utf8",
    );
    expect(pcbwayBom.split(/\r?\n/)[0]).toBe(
      "Item #,Designator,Qty,Manufacturer,Mfg Part #,Description / Value,Package/Footprint,Type",
    );
    expect(pcbwayBom).toContain("Fixture Semi,FX-MCU-9");
  });

  it("exports 3D, IPC-2581, ODB++ and DXF files, copying 3D models only for 3D kinds (N8, R24)", async () => {
    for (const kind of ["step", "glb", "ipc2581", "odb", "dxf"]) {
      const doc = ok([
        "export",
        "--project",
        "board/defects.kicad_pro",
        "--kind",
        kind,
        "--run-id",
        `x-${kind}`,
      ]);
      expect(doc.summary.fileCount, kind).toBeGreaterThan(0);
      for (const file of doc.summary.files) expect(file.check, `${kind} ${file.path}`).toBe("pass");
    }
    const roles = (
      await full(ok(["export", "--project", "board/defects.kicad_pro", "--kind", "ipc2581"]))
    ).project.files.map((file) => file.role);
    expect(roles).not.toContain("library");
  });

  it("copies only what an operation needs (R24)", async () => {
    const roles = async (args: string[]) =>
      new Set((await full(ok(args))).project.files.map((file) => file.role));
    const bom = await roles(["bom", "--project", "features"]);
    expect(bom.has("board")).toBe(false);
    expect(bom.has("library")).toBe(false);
    const erc = await roles(["erc", "--project", "features"]);
    expect(erc.has("library")).toBe(true);
    expect(erc.has("board")).toBe(false);
    const drc = await roles(["drc", "--project", "features"]);
    expect(drc.has("board")).toBe(true);
    expect(drc.has("library")).toBe(true);
  });

  it("writes a review report with KiCad checks apart from facts, summary first (REQ-FUNC-bb443178, N3, N13, R7, R14)", async () => {
    const doc = ok(["review-report", "--project", "hier/hier.kicad_pro", "--run-id", "review-1"]);
    const report = await readFile(join(dir, "electronics-results/review-1/report.md"), "utf8");
    const headings = report.match(/^## .+$/gm) ?? [];
    expect(headings).toEqual([
      "## Summary",
      "## KiCad checks",
      "## Facts for review",
      "## Limits",
      "## Project files",
    ]);
    expect(doc.summary.erc.counts).toEqual({ error: 0, warning: 0, exclusion: 0 });
    expect(doc.summary.drc).toBeNull();
    expect(doc.summary.facts.powerNets).toEqual(["+3V3", "+5V", "GND"]);
    expect(doc.summary.facts.powerTree).toEqual(["U1: +5V -> +3V3"]);
    expect(report).toMatch(/not sized without its electrical requirements/);
    expect(report).toContain("ERC: 0 errors, 0 warnings, 0 exclusions.");
    expect(report).toContain("- Nets with a single node: none");
    const erc = ok(["review-report", "--project", "erc/erc.kicad_pro", "--run-id", "review-3"]);
    expect(erc.summary.erc.counts).toEqual({ error: 6, warning: 2, exclusion: 0 });
    expect(erc.summary.erc.duplicateCount).toBe(1);
    const ercReport = await readFile(join(dir, "electronics-results/review-3/report.md"), "utf8");
    expect(ercReport).toContain("Duplicate references (kicad-tool's check, not KiCad's): R1 (unit 1) x2");
    expect(ercReport).toMatch(/ERC findings by type:/);
    expect((await full(erc)).summary.erc.violations).toHaveLength(8);
    const board = ok(["review-report", "--project", "board/defects.kicad_pro", "--run-id", "review-2"]);
    expect(board.summary.erc).toBeNull();
    expect(board.summary.drc.counts.unconnected).toBe(1);
    expect(await readFile(join(dir, "electronics-results/review-2/report.md"), "utf8")).toMatch(
      /zero violations does not validate/,
    );
    // The MCU board: power tree, decoupling, I2C pull-ups, debug nets, unconnected pins, missing MPNs.
    const facts = (await full(ok(["review-report", "--project", "features", "--run-id", "review-4"]))).summary
      .facts;
    expect(facts.powerTree).toEqual([
      { reference: "U3", value: "LDO_3V3", inputs: ["+5V"], outputs: [{ net: "+3V3", loads: ["U1", "U2"] }] },
    ]);
    expect(facts.decoupling).toContainEqual({ reference: "U1", net: "+3V3", capacitors: ["C1"] });
    expect(facts.decoupling).toContainEqual({ reference: "U3", net: "+5V", capacitors: ["C2"] });
    expect(facts.i2c).toEqual([
      { net: "/I2C_SCL", pullUps: ["R2"] },
      { net: "/I2C_SDA", pullUps: ["R1"] },
    ]);
    expect(facts.debugNets).toContainEqual({ net: "/SWDIO", connectors: ["J1"], nodes: 2 });
    expect(facts.debugNets).toContainEqual({ net: "/NRST", connectors: [], nodes: 2 });
    expect(facts.unconnectedPins).toEqual(["U1.9"]);
    expect(facts.singleNodeNets).toEqual([]);
    expect(facts.withoutMpn).toEqual(["J1", "J2"]);
    expect(facts.withoutDatasheet).toEqual(["U2", "U3"]);
    expect(facts.dnp).toEqual(["R4"]);
  });

  it("writes a part's pin table and a C header for firmware (N2, N11)", async () => {
    const doc = ok(["pinmap", "--project", "features", "--run-id", "pin-1"]);
    expect(doc.assumptions.join(" ")).toMatch(/No --ref: kicad-tool took U1/);
    expect(doc.summary.counts).toEqual({ parts: 1, pins: 9, unconnected: 1 });
    const table = (await full(doc)).summary.pins;
    expect(table[2]).toEqual({
      reference: "U1",
      pin: "3",
      name: "PA0",
      type: "bidirectional",
      net: "/I2C_SDA",
      unconnected: false,
    });
    expect(table[8]).toMatchObject({ pin: "9", name: "PA6", net: "", unconnected: true });
    const header = await readFile(join(dir, "electronics-results/pin-1/pinmap_u1.h"), "utf8");
    // Numbers a firmware can use; a pin that is not a GPIO (NRST) is named in a comment.
    expect(header).toContain("#define I2C_SDA_PORT 0\n#define I2C_SDA_PIN 0  /* PA0, pin 3, net /I2C_SDA */");
    expect(header).toContain("   NRST: pin 8, net /NRST");
    expect(header).not.toContain("#define NRST");
    expect(header).not.toMatch(/VDD|VSS|PA6/);
    const csv = await readFile(join(dir, "electronics-results/pin-1/pinmap.csv"), "utf8");
    expect(csv.split(/\r?\n/)[0]).toBe("Reference,Pin,Name,Type,Net");
    const two = ok(["pinmap", "--project", "features", "--ref", "u2,U9", "--no-header"]);
    expect(two.summary.counts).toEqual({ parts: 1, pins: 8, unconnected: 0 });
    expect(two.summary.header).toEqual([]);
    expect(two.warnings.join(" ")).toMatch(/no part U9/);
  });

  it("diffs two revisions by path and by git revision (N6)", async () => {
    const work = await workbench("diff");
    try {
      await cp(join(work, "features"), join(work, "features-old"), { recursive: true });
      const sch = await readFile(join(work, "features", "features.kicad_sch"), "utf8");
      await writeFile(
        join(work, "features", "features.kicad_sch"),
        sch.replace('(property "Value" "4k7"', '(property "Value" "2k2"'),
      );
      const pcb = await readFile(join(work, "features", "features.kicad_pcb"), "utf8");
      await writeFile(
        join(work, "features", "features.kicad_pcb"),
        pcb.replace("(at 136 114)", "(at 138 114)"),
      );
      const doc = await full(ok(["diff", "--project", "features", "--against", "features-old"], work), work);
      expect(doc.summary.changes).toContainEqual({
        change: "changed",
        item: "part R1",
        detail: "value '4k7' -> '2k2'",
      });
      expect(doc.summary.changes).toContainEqual({
        change: "moved",
        item: "footprint D1",
        detail: "moved (136.0, 114.0) -> (138.0, 114.0)",
      });
      expect(doc.summary.against).toBe("features-old/features.kicad_pro");
      // Both files changed here; the board moved too, so no "board unchanged" warning.
      expect(doc.summary.fileChanges).toEqual([
        { file: "features.kicad_pcb", role: "board", change: "changed" },
        { file: "features.kicad_sch", role: "schematic", change: "changed" },
      ]);
      expect(JSON.stringify(doc.warnings)).not.toContain("board file is the same");
      // A schematic change whose board file is unchanged is not on the PCB yet.
      await writeFile(join(work, "features", "features.kicad_pcb"), pcb);
      const unsynced = await full(
        ok(["diff", "--project", "features", "--against", "features-old"], work),
        work,
      );
      expect(unsynced.summary.fileChanges).toEqual([
        { file: "features.kicad_sch", role: "schematic", change: "changed" },
      ]);
      expect(JSON.stringify(unsynced.warnings)).toContain("the PCB does not have these changes yet");
      const git = spawnSync("git", ["--version"], { encoding: "utf8" });
      if (git.status !== 0) {
        console.warn("kicad.test.ts: git is not installed; the --against-rev case is skipped.");
        return;
      }
      const run = (args: string[]) =>
        spawnSync("git", ["-C", join(work, "features-old"), ...args], { encoding: "utf8" });
      run(["init", "-q"]);
      run(["-c", "user.name=t", "-c", "user.email=t@example.org", "add", "."]);
      run(["-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-q", "-m", "base"]);
      await writeFile(
        join(work, "features-old", "features.kicad_sch"),
        sch.replace('(property "Value" "4k7"', '(property "Value" "10k"'),
      );
      const rev = await full(ok(["diff", "--project", "features-old", "--against-rev", "HEAD"], work), work);
      expect(rev.summary.against).toBe("git revision HEAD");
      expect(rev.summary.changes).toContainEqual({
        change: "changed",
        item: "part R1",
        detail: "value '4k7' -> '10k'",
      });
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("runs the project's jobset on the copy with every output in the run folder (N10)", async () => {
    const doc = ok(["jobset", "--project", "board/defects.kicad_pro", "--run-id", "job-1"]);
    expect(doc.summary.counts).toEqual({ files: 2, failedJobs: 0, jobs: 1 });
    expect(doc.summary.files).toEqual([
      "electronics-results/job-1/exports/jobset/0/fab/defects.drl",
      "electronics-results/job-1/exports/jobset/1/fab.zip",
    ]);
    expect(doc.summary.rewritten.join(" ")).toContain(
      "'C:/kicad-tool-must-not-write-here/fab.zip' -> 'kicad-tool-out/1/fab.zip'",
    );
    await expect(stat("C:/kicad-tool-must-not-write-here")).rejects.toThrow();
    expect(await sources()).toEqual(pristine);
  });

  it("builds every kicad-cli call itself, inside the work copy and the run (REQ-SEC-40a76c91)", async () => {
    const record = join(dir, "calls.json");
    const all: Array<{ args: string[]; cwd: string }> = [];
    const runs: string[][] = [
      ["inspect", "--project", "hier/hier.kicad_pro"],
      ["inspect", "--project", "board/defects.kicad_pro"],
      ["erc", "--project", "hier/hier.kicad_pro"],
      ["drc", "--project", "board/defects.kicad_pro"],
      ["bom", "--project", "hier/hier.kicad_pro"],
      ["netlist", "--project", "hier/hier.kicad_pro"],
      ...["sch-pdf", "sch-svg"].map((kind) => ["export", "--project", "hier/hier.kicad_pro", "--kind", kind]),
      ...["pcb-pdf", "pcb-svg", "gerbers"].map((kind) => [
        "export",
        "--project",
        "board/defects.kicad_pro",
        "--kind",
        kind,
        "--layers",
        "F.Cu",
      ]),
      ...["drill", "pos"].map((kind) => ["export", "--project", "board/defects.kicad_pro", "--kind", kind]),
      ["review-report", "--project", "hier/hier.kicad_pro"],
    ];
    for (const args of runs) {
      const run = settle(seam("calls", [record, ...args], dir), args.join(" "));
      expect(run.code, args.join(" ")).toBe(0);
      all.push(...(JSON.parse(await readFile(record, "utf8")) as Array<{ args: string[]; cwd: string }>));
    }
    await rm(record);
    const known = [
      "sch erc",
      "pcb drc",
      "sch export netlist",
      "pcb export stats",
      "sch export pdf",
      "sch export svg",
      "pcb export pdf",
      "pcb export svg",
      "pcb export gerbers",
      "pcb export drill",
      "pcb export pos",
    ];
    for (const call of all) {
      const head = call.args.slice(0, call.args[1] === "export" ? 3 : 2).join(" ");
      expect(known, call.args.join(" ")).toContain(head);
      for (const forbidden of [
        "--save-board",
        "upgrade",
        "jobset",
        "--define-var",
        "-D",
        "--drawing-sheet",
        "--exit-code-violations",
      ])
        expect(call.args, call.args.join(" ")).not.toContain(forbidden);
      for (const value of call.args.filter((arg) => arg.includes(sep) || arg.includes("/")))
        expect(value.startsWith(dir), `${value} lies in the workbench`).toBe(false);
      expect(call.cwd.startsWith(dir)).toBe(false);
    }
    refusal(kt(["erc", "--project", "--help"], dir), "usage", "--project");
  });

  it("leaves every project file unchanged and adds no .kicad_prl (REQ-REL-09628127)", async () => {
    const work = await workbench("unchanged");
    try {
      const before = await hashes(work);
      for (const args of [
        ["inspect", "--project", "hier/hier.kicad_pro"],
        ["erc", "--project", "erc/erc.kicad_pro"],
        ["drc", "--project", "board/defects.kicad_pro"],
        ["bom", "--project", "hier/hier.kicad_pro"],
        ["export", "--project", "board/defects.kicad_pro", "--kind", "gerbers", "--layers", "F.Cu,B.Cu"],
        ["export", "--project", "board/defects.kicad_pro", "--kind", "gerbers", "--layers", "Nope.Layer"],
        ["erc", "--project", "tolerant/main"],
        ["jobset", "--project", "board"],
      ])
        expect([0, 2], args.join(" ")).toContain(kt(args, work).code);
      expect(
        settle(seam("fail", ["exit", "drc", "--project", "board/defects.kicad_pro"], work), "fail").code,
      ).toBe(3);
      const after = await hashes(work);
      for (const key of Object.keys(after)) if (key.startsWith("electronics-results/")) delete after[key];
      expect(after).toEqual(before);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    // The runs of the other cases in this workbench left it unchanged as well.
    expect(await sources()).toEqual(pristine);
  });

  it("leaves the sources unchanged when the run is stopped mid-way (REQ-REL-09628127, R28)", async () => {
    const child = spawn(
      python,
      [internals, scripts, "slow", "drc", "--project", "board/defects.kicad_pro", "--run-id", "stopped"],
      {
        cwd: dir,
        env: sourceEnv(),
        detached: !windows,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    // The seam names its own work copy, so other kicad-tool runs at the same time (other tests, the user) do not count.
    const copy = await new Promise<string>((done) => {
      let text = "";
      child.stderr.on("data", (chunk: Buffer) => {
        text += chunk.toString();
        const found = /kicad-cli started in (.+)\r?\n/.exec(text);
        if (found) done((found[1] as string).trim());
      });
    });
    if (windows)
      spawnSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), [
        "/T",
        "/F",
        "/PID",
        String(child.pid),
      ]);
    else process.kill(-(child.pid as number), "SIGKILL");
    await new Promise((done) => child.on("exit", done));
    expect(await sources()).toEqual(pristine);
    expect(await results(dir)).not.toContain("stopped");
    // A killed process cannot remove its work copy: the one it left holds the copy KiCad wrote into.
    expect(await readdir(copy)).toContain("defects.kicad_prl");
    const parts = copy.split(/[\\/]/);
    const top = parts.findIndex((part) => part.startsWith("kicad-tool-"));
    expect(top).toBeGreaterThan(0);
    await rm(parts.slice(0, top + 1).join(sep), { recursive: true, force: true });
  });

  it("discards a run whose source changes while KiCad runs (REQ-REL-da746e30)", async () => {
    const work = await workbench("change");
    try {
      const run = settle(
        seam("change", ["drc", "--project", "board/defects.kicad_pcb", "--run-id", "changed"], work),
        "change",
      );
      expect(run.code, run.stdout).toBe(3);
      expect(run.doc?.errors).toEqual([
        { code: "source", path: "", message: expect.stringContaining("board/defects.kicad_pcb") },
      ]);
      expect(await results(work)).toEqual([]);
      expect(kt(["drc", "--project", "board/defects.kicad_pcb", "--run-id", "changed"], work).code).toBe(0);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("copies a project at the paths it names, also through links and ../ inside the workbench (REQ-REL-09628127, R20)", async () => {
    const work = await workbench("innerlinks");
    const outside = await realpath(await mkdtemp(join(tmpdir(), "vera-kicad-shared-")));
    try {
      // A sheet reached through a folder link inside the project folder.
      await mkdir(join(work, "erc", "real"));
      await cp(join(work, "erc", "block.kicad_sch"), join(work, "erc", "real", "block.kicad_sch"));
      await rm(join(work, "erc", "block.kicad_sch"));
      await symlink(join(work, "erc", "real"), join(work, "erc", "blk"), "junction");
      const root = await readFile(join(fixtures, "erc", "erc.kicad_sch"), "utf8");
      await writeFile(
        join(work, "erc", "erc.kicad_sch"),
        root.replaceAll('"block.kicad_sch"', '"blk/block.kicad_sch"'),
      );
      const erc = ok(["erc", "--project", "erc/erc.kicad_pro"], work);
      expect(erc.summary.counts).toEqual({ error: 6, warning: 2, exclusion: 0 });
      expect((await full(erc, work)).project.files.map((file) => file.path)).toContain(
        "erc/blk/block.kicad_sch",
      );
      // A whole sheet folder that is a link inside the project folder.
      await cp(join(work, "hier", "sub"), join(work, "hier", "real_sub"), { recursive: true });
      await rm(join(work, "hier", "sub"), { recursive: true });
      await symlink(join(work, "hier", "real_sub"), join(work, "hier", "sub"), "junction");
      expect(ok(["inspect", "--project", "hier/hier.kicad_pro"], work).summary.counts).toMatchObject({
        sheets: 5,
        instances: 17,
        nets: 8,
      });
      // A library named with ../ inside the workbench is copied; one linked from outside the workbench is not.
      await cp(join(work, "board", "fixture.pretty"), join(outside, "fixture.pretty"), { recursive: true });
      await rm(join(work, "board", "fixture.pretty"), { recursive: true });
      await symlink(join(outside, "fixture.pretty"), join(work, "board", "fixture.pretty"), "junction");
      const table = await readFile(join(work, "erc", "sym-lib-table"), "utf8");
      await writeFile(
        join(work, "erc", "sym-lib-table"),
        table.replace("${KIPRJMOD}/fixture.kicad_sym", "${KIPRJMOD}/../erc/fixture.kicad_sym"),
      );
      const climbing = ok(["erc", "--project", "erc/erc.kicad_pro"], work);
      expect(climbing.warnings.join(" ")).not.toMatch(/sym-lib-table/);
      expect(climbing.summary.libraryIssues).toEqual([]);
      const drc = ok(["drc", "--project", "board/defects.kicad_pro"], work);
      expect(drc.warnings.join(" ")).toMatch(/fp-lib-table.*fixture \(outside\)/);
    } finally {
      await rm(work, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("accepts project paths with spaces and characters beyond ASCII (REQ-REL-f1bcbb19)", async () => {
    const work = await workbench("unicode");
    try {
      const folder = "Proiect ü 电";
      await cp(join(work, "erc"), join(work, folder), { recursive: true });
      const run = ok(["erc", "--project", `${folder}/erc.kicad_pro`], work);
      expect(run.summary.counts).toEqual({ error: 6, warning: 2, exclusion: 0 });
      expect(run.project.folder).toBe(folder);
      expect((await full(run, work)).project.files.map((file) => file.path)).toContain(
        `${folder}/block.kicad_sch`,
      );
      await cp(join(work, "board"), join(work, `${folder} board`), { recursive: true });
      const drc = ok(["drc", "--project", `${folder} board/defects.kicad_pro`], work);
      expect(drc.summary.counts).toEqual({
        violations: { error: 2, warning: 0, exclusion: 0 },
        unconnected: 1,
        parity: 0,
      });
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("runs an older KiCad format with one warning and keeps the file (REQ-REL-426ec335, R13)", async () => {
    const work = await workbench("older");
    try {
      for (const name of ["sub/probe.kicad_sch", "sub/monitor.kicad_sch"]) {
        const file = join(work, "hier", name);
        await writeFile(
          file,
          (await readFile(file, "utf8")).replace("(version 20260306)", "(version 20250114)"),
        );
      }
      const before = sha256(await readFile(join(work, "hier", "sub", "probe.kicad_sch")));
      const run = ok(["erc", "--project", "hier/hier.kicad_pro"], work);
      const older = run.warnings.filter((text) => text.includes("earlier KiCad"));
      expect(older).toHaveLength(1);
      expect(older[0]).toMatch(/2 file\(s\).*probe\.kicad_sch \(20250114\).*in memory/);
      expect(sha256(await readFile(join(work, "hier", "sub", "probe.kicad_sch")))).toBe(before);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("resolves kicad-cli through VERA's provisioner (REQ-FUNC-1ae67789)", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "vera-kicad-find-")));
    const provisioner = new core.Provisioner({
      store: new core.PluginStore({ root: join(root, "plugins") }),
      root: join(root, "runtime"),
      uv: { executable: python, prefix: ["-c", "import sys; sys.exit(1)"] },
      host: new core.NodeProcessHost(spawn),
      clock: { sleep },
      platform: core.pluginPlatform(process.platform, process.arch),
      fetch: async () => new Response("offline", { status: 404 }),
      settings: () => undefined,
    });
    try {
      const store = new core.PluginStore({ root: join(root, "plugins") });
      await store.install(source);
      // The uv stand-in fails, so only the find program becomes ready.
      const statuses = await provisioner.install("kicad");
      expect(statuses.find((status) => status.name === "kicad-cli")).toMatchObject({
        kind: "find",
        state: "ready",
        version: located?.version,
      });
      const plugin = await store.load("kicad");
      const resolved = await provisioner.resolve(plugin, "kicad-cli");
      expect(resolved?.version).toBe(located?.version);
      expect((await stat(resolved?.executable as string)).isFile()).toBe(true);
    } finally {
      provisioner.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});

it("leaves the installed package unchanged by a run (REQ-REL-20ece322)", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vera-kicad-installed-")));
  try {
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await store.install(source);
    const installed = await store.load("kicad");
    const bench = await workbench("installed");
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.PYTHONDONTWRITEBYTECODE;
    delete env.PYTHONPYCACHEPREFIX;
    const file = join(installed.folder, "scripts", "kicad_tool.py");
    const run = settle(
      spawnSync(python, [file, "erc", "--project", "hier/missing.kicad_pro"], {
        cwd: bench,
        encoding: "utf8",
        env,
      }),
      "installed",
    );
    expect(run.code).toBe(2);
    if (kicad10)
      expect(
        settle(
          spawnSync(python, [file, "erc", "--project", "erc/erc.kicad_pro"], {
            cwd: bench,
            encoding: "utf8",
            env,
          }),
          "erc",
        ).code,
      ).toBe(0);
    await expect(store.load("kicad")).resolves.toMatchObject({ manifest: { id: "kicad" } });
    const listing = await readdir(join(installed.folder, "scripts"), { recursive: true });
    expect(
      listing.some((name) => String(name).includes("__pycache__") || String(name).endsWith(".pyc")),
    ).toBe(false);
    await rm(bench, { recursive: true, force: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 120_000);

const uv = process.env.VERA_KICAD_UV;
reportSkip(
  !uv || !kicad10,
  "the provisioned real-KiCad test",
  "needs KiCad 10 and VERA_KICAD_UV set to a uv executable",
);
// Explicit real acceptance: VERA_KICAD_UV names a uv executable; provisioning may download uv's managed CPython.
it.skipIf(!uv || !kicad10)(
  "runs through VERA's provisioner and ProgramRunner with the real KiCad (REQ-PLAT-c30fa145)",
  async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "vera-kicad-real-")));
    const host = new core.NodeProcessHost(spawn);
    const runner = new core.ProgramRunner({ host, clock: { sleep } });
    let provisioner: core.Provisioner | undefined;
    try {
      const release = await buildOfficialPluginCatalog(fileURLToPath(plugins), join(root, "release"));
      expect(release.issues).toEqual([]);
      const store = new core.PluginStore({ root: join(root, "plugins") });
      await store.install(join(root, `release/kicad-${(await manifest()).version}.zip`));
      provisioner = new core.Provisioner({
        store,
        root: join(root, "runtime"),
        uv: { executable: uv as string },
        host,
        platform: core.pluginPlatform(process.platform, process.arch),
        clock: { sleep },
        settings: () => undefined,
        fetch: async () => {
          throw Error("No download program in this package");
        },
      });
      const statuses = await provisioner.install("kicad");
      expect(statuses).toMatchObject([
        { name: "kicad-cli", kind: "find", state: "ready", version: located?.version },
        { name: "kicad-tool", kind: "script", state: "ready", version: "0.4.1" },
      ]);
      const plugin = await store.load("kicad");
      const resolved = await provisioner.resolve(plugin, "kicad-tool");
      if (!resolved) throw Error("kicad-tool did not resolve");
      const bench = await workbench("vera");
      const pristine = await hashes(bench);
      await mkdir(join(bench, ".vera"));
      const documents: Record<string, ToolDocument> = {};
      for (const args of [
        ["inspect", "--project", "hier/hier.kicad_pro", "--run-id", "v-inspect"],
        ["erc", "--project", "erc/erc.kicad_pro", "--run-id", "v-erc"],
        ["drc", "--project", "board/defects.kicad_pro", "--run-id", "v-drc"],
        [
          "export",
          "--project",
          "board/defects.kicad_pro",
          "--kind",
          "gerbers",
          "--layers",
          "F.Cu,B.Cu,Edge.Cuts",
          "--run-id",
          "v-gerbers",
        ],
      ]) {
        const done = await runner.run({
          sessionId: "kicad-real",
          workbench: bench,
          executable: resolved.executable,
          args: [...(resolved.prefix ?? []), ...args],
          env: resolved.env ?? {},
          timeoutMs: 600_000,
        });
        expect(done.exitCode, done.output.slice(-2000)).toBe(0);
        documents[args[0] as string] = JSON.parse(done.output) as ToolDocument;
      }
      expect(documents.erc?.summary.counts).toEqual({ error: 6, warning: 2, exclusion: 0 });
      expect(documents.drc?.summary.counts.unconnected).toBe(1);
      expect(documents.inspect?.summary.counts.instances).toBe(17);
      const after = await hashes(bench);
      for (const key of Object.keys(after))
        if (key.startsWith("electronics-results/") || key.startsWith(".vera/")) delete after[key];
      expect(after).toEqual(pristine);
      const evidence = process.env.VERA_TEST_EVIDENCE_DIR;
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        await writeFile(
          join(evidence, `kicad-${process.platform}.json`),
          JSON.stringify({ platform: process.platform, kicad: located, documents }),
        );
      }
      await rm(bench, { recursive: true, force: true });
    } finally {
      await runner.stopAll();
      provisioner?.close();
      await rm(root, { recursive: true, force: true });
    }
  },
  900_000,
);
