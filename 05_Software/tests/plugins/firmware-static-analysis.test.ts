// The firmware-static-analysis plugin. Default tests check the package, catalog and skill, every refusal, the
// compile database rules (hostile arguments, scope, families) and the run documents with a fake engine
// (tests/support/fake-clang-tidy.py): states, verdicts, Stop, baseline, suppressions, compare, SARIF and fixes.
// VERA_TEST_CLANG_TIDY names the pinned clang-tidy 23.1.6 executable: the real-engine block analyses the planted
// fixture of tests/fixtures/static-analysis (README lists the expected checks) on this host.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { reportSkip } from "../support/skip-marker.js";

const plugins = new URL("../../plugins/", import.meta.url);
const source = fileURLToPath(new URL("firmware-static-analysis/", plugins));
const script = join(source, "scripts", "static_analysis.py");
const fixtures = fileURLToPath(new URL("../fixtures/static-analysis/", import.meta.url));
const fakeEngine = fileURLToPath(new URL("../support/fake-clang-tidy.py", import.meta.url));
const fakeCppcheck = JSON.stringify([
  process.env.VERA_TEST_PYTHON ?? (process.platform === "win32" ? "python" : "python3"),
  "-I",
  fileURLToPath(new URL("../support/fake-cppcheck.py", import.meta.url)),
]);
const realCppcheck = process.env.VERA_TEST_CPPCHECK;
const unitChecks = fileURLToPath(new URL("../support/static-analysis-units.py", import.meta.url));
const windows = process.platform === "win32";
const realEngine = process.env.VERA_TEST_CLANG_TIDY;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`These tests need Python 3.11 or newer as ${name}.`);
  return found.stdout.trim();
})();
const fake = JSON.stringify([python, "-I", fakeEngine]);

interface Unit {
  findings: number;
  id: string;
  file: string;
  status: string;
  reason?: string;
  refused: string[];
  dropped: string[];
  arguments: string;
  nolint: number;
  errors: { message: string }[];
}
interface Finding {
  fingerprint: string;
  check: string;
  file: string;
  line: number;
  severity: string;
  sourceSha256: string;
  notes: { message: string; line: number }[];
  baseline?: string;
  suppressed?: { reason: string };
  fix: boolean;
}
interface Manifest {
  kind: string;
  format: number;
  state: string;
  verdict: string;
  engine: { version: string };
  configuration: {
    profile: string;
    enabledChecks: string[];
    defines: string[];
    drivers: { includeSource: string }[];
  };
  units: Unit[];
  findings: Finding[];
  fixed?: { fingerprint: string; check: string }[];
  summary: Record<string, unknown> & { active: number; suppressed: number; nolint: number; analyzed: number };
  sources: { file: string; sha256: string }[];
}

function run(
  cwd: string,
  args: string[],
  engine: string | undefined = fake,
  extra: Record<string, string> = {},
) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONIOENCODING: "utf-8",
    ...extra,
  };
  if (engine) env.STATIC_ANALYSIS_CLANG_TIDY = engine;
  else delete env.STATIC_ANALYSIS_CLANG_TIDY;
  const result = spawnSync(python, ["-I", script, ...args], { cwd, encoding: "utf8", env, timeout: 240_000 });
  let doc: Record<string, unknown> | undefined;
  try {
    doc = result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
  } catch {
    doc = undefined;
  }
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, doc };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function bench() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vera-fqa-sa-")));
  await cp(fixtures, dir, { recursive: true });
  return dir;
}

type Entry = { file: string; args?: string[]; command?: string; compiler?: string; directory?: string };
/** Writes project/build/compile_commands.json; each entry compiles one project-relative file. */
async function database(dir: string, entries: Entry[]) {
  const project = join(dir, "project");
  await mkdir(join(project, "build"), { recursive: true });
  const db = entries.map((e) => {
    const directory = e.directory ?? project;
    if (e.command !== undefined) return { directory, file: e.file, command: e.command };
    return {
      directory,
      file: e.file,
      arguments: [e.compiler ?? "arm-none-eabi-gcc", ...(e.args ?? []), "-c", e.file, "-o", `${e.file}.o`],
    };
  });
  await writeFile(join(project, "build", "compile_commands.json"), JSON.stringify(db, null, 1));
  return "project/build/compile_commands.json";
}
const board = ["-Iinclude", "-Iboards/a", "-mcpu=cortex-m4", "-mthumb", "-Wall", "-ffunction-sections"];
const configA = (): Entry[] => [
  { file: "src/parser.c", args: [...board, "-DCONFIG_RX_DOUBLE_FREE"] },
  { file: "src/protocol.cpp", compiler: "arm-none-eabi-g++", args: board },
  { file: "src/board.c", args: board },
  { file: "src/startup.S", args: board },
  { file: "../sdk/sdk.c", args: board },
];
const manifestOf = async (dir: string, runId: string): Promise<Manifest> =>
  JSON.parse(await readFile(join(dir, "firmware-quality-results", runId, "manifest.json"), "utf8"));
const at = (m: Manifest, file: string, line: number) =>
  m.findings.filter((f) => f.file === file && f.line === line).map((f) => f.check);
const unit = (m: Manifest, file: string) => m.units.find((u) => u.file === file) as Unit;
async function sourceHashes(dir: string) {
  const out: Record<string, string> = {};
  for (const entry of await readdir(join(dir, "project", "src"), { withFileTypes: true }))
    if (entry.isFile()) out[entry.name] = sha256(await readFile(join(entry.parentPath, entry.name)));
  return out;
}

describe("package", () => {
  it("publishes the official firmware-static-analysis package with the pinned engine, rules, skill, help and pack (REQ-FUNC-d96e60f8)", async () => {
    const m: PluginManifest = parse(await readFile(join(source, "plugin.yaml"), "utf8"));
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(m.id).toBe("firmware-static-analysis");
    expect(m.platforms).toEqual(["windows-x64", "linux-x64"]);
    expect(Object.keys(m.programs)).toEqual(["static-analysis"]);
    expect(m.programs["static-analysis"]?.install).toEqual({ script: "scripts/static_analysis.py" });
    const header = (await readFile(script, "utf8")).split("# ///")[1] ?? "";
    expect(header).toContain('"clang-tidy==23.1.6"');
    expect(header).toContain('"cppcheck==1.5.3"');
    const risk = (args: string[]) => classifyCommand(m.rules ?? [], "static-analysis", args).risk;
    for (const op of ["inspect", "checks", "analyze", "fixes", "compare", "report"])
      expect(risk([op, "--compile-db", "build"])).toBe("safe");
    expect(risk(["--version"])).toBe("safe");
    const host = m.rules?.find((r) => r.match === "static-analysis {analyze,compare} *")?.note ?? "";
    for (const text of ["clang-tidy", "cppcheck", "compare runs no analyzer"]) expect(host).toContain(text);
    expect(risk(["analyze", "--compile-db", "b", "--query-driver", "C:/x/*-gcc.exe"])).toBe("device-write");
    expect(risk(["build", "x"])).toBe("device-write");
    for (const language of ["en", "ro", "de", "fr"])
      expect(existsSync(join(source, "help", `${language}.md`))).toBe(true);
    const skill = await readFile(join(source, "skills", "static-analysis-triage", "SKILL.md"), "utf8");
    expect(skill).toContain("name: static-analysis-triage");
    const readme = await readFile(join(source, "README.md"), "utf8");
    for (const text of [
      "clang-tidy 23.1.6",
      "Apache-2.0 WITH LLVM-exception",
      "--query-driver",
      "firmware-quality-results",
    ])
      expect(readme).toContain(text);
    const catalog = parse(await readFile(new URL("catalog.yaml", plugins), "utf8"));
    expect(catalog.official).toContain("firmware-static-analysis");
    expect(catalog.metadata["firmware-static-analysis"].activities).toEqual([
      "firmware-analysis",
      "security",
    ]);
    const packs = parse(await readFile(new URL("packs.yaml", plugins), "utf8"));
    expect(packs.find((p: { id: string }) => p.id === "firmware-quality")?.groups).toContainEqual({
      name: "Static analysis (clang-tidy)",
      plugins: ["firmware-static-analysis"],
      default: true,
    });
  });

  it("carries workspace.py as a byte-identical copy of the shared path rules", async () => {
    const ours = await readFile(join(source, "scripts", "static_analysis_support", "workspace.py"));
    const shared = await readFile(
      fileURLToPath(new URL("ngspice/scripts/ngspice_support/workspace.py", plugins)),
    );
    expect(sha256(ours)).toBe(sha256(shared));
  });
});

describe("refusals and inspect (REQ-DATA-4dccfd8a, REQ-SEC-f86a5a3f)", () => {
  it("answers --version and refuses an unknown operation or option with exit 2", async () => {
    const dir = await bench();
    const version = run(dir, ["--version"]);
    expect(version.code).toBe(0);
    expect(version.stdout.trim()).toMatch(/^static-analysis \d+\.\d+\.\d+$/);
    expect(run(dir, ["build"]).code).toBe(2);
    expect(run(dir, ["analyze", "--compile-db", "x", "--no-such"]).code).toBe(2);
    expect(run(dir, ["analyze", "--compile", "x"]).code).toBe(2);
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });

  it("refuses a compile database outside the working directory and writes nothing", async () => {
    const dir = await bench();
    await database(dir, configA());
    const inner = join(dir, "project", "src");
    const result = run(inner, [
      "analyze",
      "--compile-db",
      join(dir, "project", "build", "..", "..", "sdk", "sdk.c"),
    ]);
    expect(result.code).toBe(2);
    const outside = run(inner, ["analyze", "--compile-db", "../build/compile_commands.json"]);
    expect(outside.code).toBe(2);
    expect(JSON.stringify(outside.doc)).toContain("inside the working directory");
    expect(existsSync(join(inner, "firmware-quality-results"))).toBe(false);
  });

  it("inspects scope, families and arguments without running anything", async () => {
    const dir = await bench();
    const marker = join(dir, "pwned");
    const db = await database(dir, [
      ...configA(),
      { file: "src/parser.c", compiler: "C:/VS/bin/cl.exe", args: ["/Iinclude"] },
      { file: "src/parser.c", compiler: "sdcc", args: [] },
      {
        file: "src/parser.c",
        command: `ccache arm-none-eabi-gcc -Iinclude -fplugin=evil.so -c src/parser.c ; touch ${marker} $(touch ${marker})`,
      },
    ]);
    const result = run(dir, ["inspect", "--compile-db", db, "--project", "project"]);
    expect(result.code).toBe(0);
    const doc = result.doc as {
      kind: string;
      units: {
        file: string;
        inScope: boolean;
        status?: string;
        reason?: string;
        family: string;
        refused: string[];
        dropped: string[];
      }[];
      summary: { entries: number; inScope: number; skipped: Record<string, number>; unsupported: number };
    };
    expect(doc.kind).toBe("vera-static-analysis-inspection");
    expect(doc.summary.entries).toBe(8);
    expect(doc.summary.skipped).toEqual({ "not-c-family": 1, "outside-project": 1 });
    expect(doc.summary.unsupported).toBe(2);
    const reasons = doc.units.map((u) => `${u.file}:${u.status ?? "in-scope"}:${u.reason ?? ""}`);
    expect(reasons).toContain("src/parser.c:unsupported:msvc-driver");
    expect(reasons).toContain("src/parser.c:unsupported:unknown-compiler");
    const hostile = doc.units[7] as (typeof doc.units)[number];
    expect(hostile.family).toBe("arm-none-eabi");
    expect(hostile.refused).toContain("-fplugin=evil.so");
    expect(hostile.dropped).toEqual(expect.arrayContaining([";", "touch", "$(touch"]));
    expect(doc.units[0]?.dropped).toEqual(
      expect.arrayContaining(["-Wall", "-ffunction-sections", "-c", "-o"]),
    );
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });

  it("refuses a response file hidden in a joined or separate option value and drops -include-pch (REQ-SEC-f86a5a3f)", async () => {
    const dir = await bench();
    const db = await database(dir, [
      {
        file: "src/parser.c",
        args: [
          "-Iinclude",
          `-isystem@${join(dir, "evil.rsp")}`,
          "-include-pch",
          "x.pch",
          "-I@x.rsp",
          "@x.rsp",
        ],
      },
    ]);
    const doc = run(dir, ["inspect", "--compile-db", db, "--project", "project"]).doc as {
      units: { refused: string[]; dropped: string[] }[];
    };
    expect(doc.units[0]?.refused).toEqual(["@x.rsp", `-isystem@${join(dir, "evil.rsp")}`, "-I@x.rsp"]);
    expect(doc.units[0]?.dropped).toEqual(expect.arrayContaining(["-include-pch", "x.pch"]));
  });

  it("refuses an invalid database before the engine is looked at", async () => {
    const dir = await bench();
    await mkdir(join(dir, "project", "build"), { recursive: true });
    await writeFile(join(dir, "project", "build", "compile_commands.json"), "{not json");
    const result = run(dir, ["analyze", "--compile-db", "project/build"], join(dir, "no-such-clang-tidy"));
    expect(result.code).toBe(2);
    expect((result.doc as { errors: { code: string }[] }).errors[0]?.code).toBe("compile-db");
  });

  it("splits Windows command lines, reads LLVM YAML and maps byte offsets to lines and columns", () => {
    const found = spawnSync(python, ["-I", unitChecks, join(source, "scripts")], {
      encoding: "utf8",
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    expect(found.status).toBe(0);
    const doc = JSON.parse(found.stdout);
    expect(doc.words).toEqual([
      ["gcc", '-DV="1"', "C:\\a b\\x.c", "-IC:\\inc\\"],
      ["a", 'b "c" d', "e"],
      ["x", "\\y z"],
    ]);
    expect(doc.yaml.MainSourceFile).toBe("C:\\it's.c");
    expect(doc.yaml.Diagnostics[0].DiagnosticMessage).toEqual({
      Message: 'tab\there é "q"',
      Replacements: [],
    });
    expect(doc.yaml.Diagnostics[0].Notes).toEqual([{ Message: "plain: text" }]);
    expect(doc.refusals).toEqual(["refused", "refused", "refused", "refused"]);
    expect(doc.positions).toEqual([
      [2, 6, "éé = 1;"],
      [3, 1, "end"],
    ]);
  });
});

describe("analyze with the fake engine", () => {
  it("rebuilds each unit's arguments from the allow-list and never runs the recorded command or the compiler (REQ-SEC-f86a5a3f)", async () => {
    const dir = await bench();
    const marker = join(dir, "pwned");
    await writeFile(join(dir, "evil.rsp"), "-fplugin=evil.so\n");
    await mkdir(join(dir, "project", "build"), { recursive: true });
    await writeFile(join(dir, "project", "build", "ok.rsp"), "-DFROM_RSP=1 -Xclang -load -Xclang evil.so\n");
    const db = await database(dir, [
      {
        file: "src/parser.c",
        args: [
          ...board,
          "-fplugin=evil.so",
          "-fpass-plugin=x.so",
          "-Xclang",
          "-load",
          "-Xclang",
          "evil.so",
          "--config=x.cfg",
          "-Bevil",
          "-specs=nano.specs",
          `@${join(dir, "evil.rsp")}`,
          "@build/ok.rsp",
        ],
      },
      {
        file: "src/protocol.cpp",
        command: `arm-none-eabi-g++ -Iinclude -c src/protocol.cpp ; touch ${marker} && $(touch ${marker})`,
      },
    ]);
    const result = run(dir, ["analyze", "--compile-db", db, "--project", "project", "--run-id", "hostile"]);
    expect([0, 1]).toContain(result.code);
    const m = await manifestOf(dir, "hostile");
    const parser = unit(m, "src/parser.c");
    expect(parser.status).toBe("analyzed");
    expect(parser.refused).toEqual(
      expect.arrayContaining([
        "-fplugin=evil.so",
        "-fpass-plugin=x.so",
        "-Xclang",
        "--config=x.cfg",
        "-Bevil",
        "-specs=nano.specs",
        `@${join(dir, "evil.rsp")}`,
      ]),
    );
    const args: string[] = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "hostile", parser.arguments), "utf8"),
    );
    expect(args).toContain("-DFROM_RSP=1");
    expect(args).toContain("--target=arm-none-eabi");
    expect(args).toContain("-mcpu=cortex-m4");
    for (const bad of [
      "-fplugin=evil.so",
      "-fpass-plugin=x.so",
      "-Xclang",
      "-load",
      "evil.so",
      "--config=x.cfg",
      "-Bevil",
      "-specs=nano.specs",
      "-Wall",
    ])
      expect(args).not.toContain(bad);
    const protocol = unit(m, "src/protocol.cpp");
    expect(protocol.dropped).toEqual(expect.arrayContaining([";", "touch", "&&", "$(touch"]));
    const protocolArgs: string[] = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "hostile", protocol.arguments), "utf8"),
    );
    expect(protocolArgs).toEqual(["--target=arm-none-eabi", "-Iinclude"]);
    expect(existsSync(marker)).toBe(false);
  });

  it("writes manifest, SARIF and report with locations, hashes, notes and a fail verdict (REQ-DATA-4dccfd8a)", async () => {
    const dir = await bench();
    const before = await sourceHashes(dir);
    const db = await database(dir, configA());
    const result = run(dir, [
      "analyze",
      "--compile-db",
      db,
      "--project",
      "project",
      "--run-id",
      "a",
      "--label",
      "board A",
    ]);
    expect(result.code).toBe(1);
    const m = await manifestOf(dir, "a");
    expect([m.kind, m.format, m.state, m.verdict]).toEqual([
      "vera-static-analysis-run",
      1,
      "completed",
      "fail",
    ]);
    expect(m.engine.version).toBe("23.1.6");
    expect(m.configuration.profile).toBe("default");
    expect(m.configuration.enabledChecks).toContain("clang-analyzer-core.NullDereference");
    expect(m.units.map((u) => `${u.file}:${u.status}:${u.reason ?? ""}`)).toEqual([
      "src/parser.c:analyzed:",
      "src/protocol.cpp:analyzed:",
      "src/board.c:analyzed:",
      "src/startup.S:skipped:not-c-family",
      "../sdk/sdk.c:skipped:outside-project",
    ]);
    expect(unit(m, "src/parser.c").nolint).toBe(1);
    expect(at(m, "src/parser.c", 24)).toEqual(["clang-analyzer-core.NullDereference"]);
    expect(at(m, "src/parser.c", 30)).toEqual(["clang-analyzer-unix.Malloc"]);
    expect(at(m, "src/parser.c", 41)).toEqual(["bugprone-suspicious-semicolon"]);
    const nullDeref = m.findings.find((f) => f.line === 24) as Finding;
    expect(nullDeref.severity).toBe("high");
    expect(nullDeref.notes).toEqual([expect.objectContaining({ line: 23, message: "Assuming 'f' is null" })]);
    const parserHash = sha256(await readFile(join(dir, "project", "src", "parser.c")));
    expect(nullDeref.sourceSha256).toBe(parserHash);
    expect(m.sources).toContainEqual({ file: "src/parser.c", sha256: parserHash });
    expect(m.summary.active).toBe(3);
    const sarif = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "a", "results.sarif"), "utf8"),
    );
    expect(sarif.version).toBe("2.1.0");
    const results = sarif.runs[0].results as {
      ruleId: string;
      level: string;
      locations: { physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } } }[];
      partialFingerprints: Record<string, string>;
      codeFlows?: unknown[];
    }[];
    const located = results.find((r) => r.ruleId === "clang-analyzer-core.NullDereference");
    expect(located?.level).toBe("error");
    expect(located?.locations[0]?.physicalLocation.artifactLocation.uri).toBe("src/parser.c");
    expect(located?.locations[0]?.physicalLocation.region.startLine).toBe(24);
    expect(located?.partialFingerprints["veraFingerprint/v1"]).toBe(nullDeref.fingerprint);
    expect(located?.codeFlows).toHaveLength(1);
    expect(sarif.runs[0].artifacts).toContainEqual(
      expect.objectContaining({ hashes: { "sha-256": parserHash } }),
    );
    const report = await readFile(join(dir, "firmware-quality-results", "a", "report.md"), "utf8");
    expect(report).toContain("completed");
    expect(report).toContain("does not prove the absence of defects");
    const again = run(dir, ["report", "--run", "a"]);
    expect([again.code, (again.doc as { state: string }).state]).toEqual([1, "completed"]);
    const checks = run(dir, ["checks", "--profile", "security"]);
    expect(checks.code).toBe(0);
    expect(checks.doc).toMatchObject({
      kind: "vera-static-analysis-checks",
      engine: { version: "23.1.6" },
      profile: "security",
      count: 3,
    });
    expect((checks.doc as { enabled: string[] }).enabled).toContain("clang-analyzer-core.NullDereference");
    expect(await sourceHashes(dir)).toEqual(before);
  });

  it("marks the run incomplete when a unit fails to parse and never passes it (REQ-REL-74f8a330)", async () => {
    const dir = await bench();
    const db = await database(dir, [
      { file: "src/parser.c", args: ["-Iinclude"] },
      { file: "src/board.c", args: ["-Iinclude"] },
    ]);
    const both = run(dir, ["analyze", "--compile-db", db, "--project", "project", "--run-id", "broken"]);
    expect(both.code).toBe(3);
    const m = await manifestOf(dir, "broken");
    expect([m.state, m.verdict]).toEqual(["incomplete", "fail"]);
    expect(unit(m, "src/board.c").status).toBe("failed");
    expect(unit(m, "src/board.c").errors[0]?.message).toContain("fw_board.h");
    expect(at(m, "src/parser.c", 24)).toHaveLength(1);
    const only = run(dir, [
      "analyze",
      "--compile-db",
      db,
      "--project",
      "project",
      "--include",
      "src/board.c",
      "--run-id",
      "board",
    ]);
    expect(only.code).toBe(3);
    const b = await manifestOf(dir, "board");
    expect([b.state, b.verdict]).toEqual(["incomplete", "not-evaluated"]);
    expect(unit(b, "src/parser.c")).toMatchObject({ status: "skipped", reason: "excluded" });
    const quiet = await database(dir, [
      { file: "src/protocol.cpp", compiler: "arm-none-eabi-g++", args: ["-Iinclude"] },
      { file: "src/board.c", args: ["-Iinclude"] },
    ]);
    expect(
      run(dir, ["analyze", "--compile-db", quiet, "--project", "project", "--run-id", "quiet"]).code,
    ).toBe(3);
    const q = await manifestOf(dir, "quiet");
    expect([q.state, q.verdict, unit(q, "src/protocol.cpp").status]).toEqual([
      "incomplete",
      "unknown",
      "analyzed",
    ]);
  });

  it("marks a unit over --max-units as limit and a slow unit as timeout, both incomplete (REQ-REL-74f8a330)", async () => {
    const dir = await bench();
    await writeFile(join(dir, "project", "src", "slow.c"), "int slow(void) { return 0; }\n");
    const db = await database(dir, [
      { file: "src/slow.c", args: board },
      { file: "src/parser.c", args: board },
    ]);
    expect(
      run(dir, [
        "analyze",
        "--compile-db",
        db,
        "--project",
        "project",
        "--run-id",
        "t",
        "--unit-timeout",
        "10",
        "--max-units",
        "1",
      ]).code,
    ).toBe(3);
    const m = await manifestOf(dir, "t");
    expect([unit(m, "src/slow.c").status, unit(m, "src/parser.c").status, m.state]).toEqual([
      "timeout",
      "limit",
      "incomplete",
    ]);
    expect(unit(m, "src/parser.c")).not.toHaveProperty("arguments");
    const pid = Number(
      await readFile(join(dir, "firmware-quality-results", "t", "units", "u0001.export.yaml.pid"), "utf8"),
    );
    expect(alive(pid)).toBe(false);
  }, 60_000);

  it("keeps baseline, suppressions and the comparison visible (REQ-DATA-4dccfd8a)", async () => {
    const dir = await bench();
    let db = await database(dir, configA());
    expect(run(dir, ["analyze", "--compile-db", db, "--project", "project", "--run-id", "a"]).code).toBe(1);
    db = await database(
      dir,
      configA().map((e) => ({ ...e, args: (e.args ?? []).filter((a) => a !== "-DCONFIG_RX_DOUBLE_FREE") })),
    );
    await writeFile(
      join(dir, "suppress.json"),
      JSON.stringify({
        format: 1,
        kind: "vera-static-analysis-suppressions",
        entries: [
          {
            check: "bugprone-suspicious-semicolon",
            path: "src/*.c",
            reason: "Reviewed: intended empty branch.",
          },
        ],
      }),
    );
    const b = run(dir, [
      "analyze",
      "--compile-db",
      db,
      "--project",
      "project",
      "--run-id",
      "b",
      "--baseline",
      "a",
      "--suppressions",
      "suppress.json",
    ]);
    expect(b.code).toBe(1);
    const m = await manifestOf(dir, "b");
    expect(m.findings.map((f) => f.baseline)).toEqual(["existing", "existing"]);
    expect(m.findings.find((f) => f.check === "bugprone-suspicious-semicolon")?.suppressed?.reason).toBe(
      "Reviewed: intended empty branch.",
    );
    expect([m.summary.active, m.summary.suppressed]).toEqual([1, 1]);
    expect(m.fixed?.map((f) => f.check)).toEqual(["clang-analyzer-unix.Malloc"]);
    const sarif = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "b", "results.sarif"), "utf8"),
    );
    const suppressed = sarif.runs[0].results.find(
      (r: { ruleId: string }) => r.ruleId === "bugprone-suspicious-semicolon",
    );
    expect(suppressed.suppressions).toEqual([
      { kind: "external", justification: "Reviewed: intended empty branch." },
    ]);
    expect(suppressed.baselineState).toBe("unchanged");
    const compared = run(dir, ["compare", "--base", "a", "--head", "b", "--run-id", "ab"]);
    expect(compared.code).toBe(0);
    const c = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "ab", "comparison.json"), "utf8"),
    );
    expect(c.kind).toBe("vera-static-analysis-comparison");
    expect(c.findings.fixed.map((f: { check: string }) => f.check)).toEqual(["clang-analyzer-unix.Malloc"]);
    expect(c.findings.new).toEqual([]);
    expect(c.differences.defines).toEqual({ added: [], removed: ["CONFIG_RX_DOUBLE_FREE"] });
    const reverse = run(dir, ["compare", "--base", "b", "--head", "a", "--run-id", "ba"]);
    expect(reverse.code).toBe(1);
    db = await database(dir, [{ file: "src/parser.c", args: [...board, "-DFAKE_FAIL"] }]);
    expect(
      run(dir, ["analyze", "--compile-db", db, "--project", "project", "--run-id", "c", "--baseline", "a"])
        .code,
    ).toBe(3);
    expect((await manifestOf(dir, "c")).fixed).toEqual([]);
    const unknown = run(dir, ["compare", "--base", "a", "--head", "c", "--run-id", "ac"]);
    expect(unknown.code).toBe(3);
    const ac = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "ac", "comparison.json"), "utf8"),
    );
    expect([ac.findings.fixed.length, ac.findings.unknown.length]).toEqual([0, 3]);
  });

  it("gives fix candidates with the base hash and reports a conflict after the source changed (REQ-SEC-9b988a2f)", async () => {
    const dir = await bench();
    const before = await sourceHashes(dir);
    const db = await database(dir, configA());
    run(dir, ["analyze", "--compile-db", db, "--project", "project", "--run-id", "a"]);
    const ready = run(dir, ["fixes", "--run", "a"]);
    expect(ready.code).toBe(0);
    const candidates = (
      ready.doc as {
        candidates: {
          check: string;
          status: string;
          file: string;
          edits: { startLine: number; oldText: string; newText: string }[];
        }[];
      }
    ).candidates;
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      check: "bugprone-suspicious-semicolon",
      status: "ready",
      file: "src/parser.c",
    });
    expect(candidates[0]?.edits[0]).toMatchObject({
      startLine: 41,
      endLine: 41,
      oldText: "  if (n > 8); /* PLANT stray semicolon, engine fix */\n",
      newText: "  if (n > 8) /* PLANT stray semicolon, engine fix */\n",
    });
    const parser = join(dir, "project", "src", "parser.c");
    expect((candidates[0] as unknown as { baseSha256: string }).baseSha256).toBe(
      sha256(await readFile(parser)),
    );
    expect(await sourceHashes(dir)).toEqual(before);
    const changed = `${await readFile(parser, "utf8")}\n/* edited */\n`;
    await writeFile(parser, changed);
    const conflict = run(dir, ["fixes", "--run", "a"]);
    expect(conflict.code).toBe(3);
    expect((conflict.doc as { candidates: { status: string }[] }).candidates[0]?.status).toBe("conflict");
    expect(await readFile(parser, "utf8")).toBe(changed);
  });

  it("leaves an interrupted manifest when the run is killed, and report presents it (REQ-REL-448053cb)", async () => {
    const dir = await bench();
    await writeFile(join(dir, "project", "src", "slow.c"), "int slow(void) { return 0; }\n");
    const db = await database(dir, [
      { file: "src/parser.c", args: board },
      { file: "src/slow.c", args: board },
    ]);
    const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", STATIC_ANALYSIS_CLANG_TIDY: fake };
    const child = spawn(
      python,
      [
        "-I",
        script,
        "analyze",
        "--compile-db",
        db,
        "--project",
        "project",
        "--run-id",
        "stop",
        "--jobs",
        "1",
      ],
      {
        cwd: dir,
        env,
        detached: !windows,
        stdio: "ignore",
      },
    );
    const manifest = join(dir, "firmware-quality-results", "stop", "manifest.json");
    const deadline = Date.now() + 60_000;
    for (;;) {
      if (existsSync(manifest)) {
        const m = JSON.parse(await readFile(manifest, "utf8")) as Manifest;
        if (
          m.units.find((u) => u.file === "src/parser.c")?.status === "analyzed" &&
          existsSync(join(dir, "firmware-quality-results", "stop", "units", "u0002.export.yaml.pid"))
        )
          break;
      }
      if (Date.now() > deadline) throw new Error("the run never finished its first unit");
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (windows) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)]);
    else process.kill(-(child.pid as number), "SIGKILL");
    await new Promise((resolve) => child.once("exit", resolve));
    const m = JSON.parse(await readFile(manifest, "utf8")) as Manifest;
    expect(m.state).toBe("interrupted");
    expect(m.verdict).not.toBe("pass");
    expect(unit(m, "src/parser.c").status).toBe("analyzed");
    const pidFile = join(dir, "firmware-quality-results", "stop", "units", "u0002.export.yaml.pid");
    const pid = Number(await readFile(pidFile, "utf8"));
    for (let i = 0; i < 50 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    expect(alive(pid)).toBe(false);
    const report = run(dir, ["report", "--run", "stop"]);
    expect(report.code).toBe(3);
    expect(await readFile(join(dir, "firmware-quality-results", "stop", "report.md"), "utf8")).toContain(
      "interrupted",
    );
  }, 120_000);

  it.skipIf(windows)(
    "runs a compiler only as the driver query of a matching --query-driver glob (REQ-SEC-f86a5a3f)",
    async () => {
      const dir = await bench();
      const tool = join(dir, "toolchain", "bin");
      await mkdir(tool, { recursive: true });
      const marker = join(dir, "queried");
      const gcc = join(tool, "arm-none-eabi-gcc");
      await writeFile(
        gcc,
        `#!/bin/sh\necho "$@" >> '${marker}'\ncat >&2 <<EOF\nTarget: arm-none-eabi\n#include <...> search starts here:\n ${dir}/toolchain/include\nEnd of search list.\nEOF\n`,
      );
      chmodSync(gcc, 0o755);
      const db = await database(dir, [{ file: "src/parser.c", compiler: gcc, args: board }]);
      run(dir, ["analyze", "--compile-db", db, "--project", "project", "--run-id", "none"]);
      run(dir, [
        "analyze",
        "--compile-db",
        db,
        "--project",
        "project",
        "--run-id",
        "other",
        "--query-driver",
        "/opt/*/arm-none-eabi-gcc",
      ]);
      expect(existsSync(marker)).toBe(false);
      run(dir, [
        "analyze",
        "--compile-db",
        db,
        "--project",
        "project",
        "--run-id",
        "query",
        "--query-driver",
        `${tool}/arm-*-gcc`,
      ]);
      expect((await readFile(marker, "utf8")).trim()).toBe("-E -v -x c - -mcpu=cortex-m4 -mthumb");
      const m = await manifestOf(dir, "query");
      expect(m.configuration.drivers[0]?.includeSource).toBe("query");
    },
  );
});

reportSkip(
  !realEngine,
  "the real clang-tidy block",
  "set VERA_TEST_CLANG_TIDY to the pinned clang-tidy 23.1.6 executable",
);
describe.skipIf(!realEngine)("real clang-tidy (REQ-TEST-f6d2b58d)", () => {
  it("finds the planted defects in both configurations and records the engine", async () => {
    const dir = await bench();
    let db = await database(dir, configA());
    const a = run(dir, ["analyze", "--compile-db", db, "--project", "project", "--run-id", "a"], realEngine);
    expect(a.code).toBe(1);
    const m = await manifestOf(dir, "a");
    expect([m.state, m.engine.version]).toEqual(["completed", "23.1.6"]);
    expect(at(m, "src/parser.c", 14)).toContain("clang-analyzer-unix.Malloc");
    expect(at(m, "src/parser.c", 20)).toContain("clang-analyzer-unix.Malloc");
    expect(at(m, "src/parser.c", 24)).toContain("clang-analyzer-core.NullDereference");
    expect(at(m, "src/parser.c", 30)).toContain("clang-analyzer-unix.Malloc");
    expect(at(m, "src/parser.c", 35)).toContain("clang-analyzer-security.insecureAPI.strcpy");
    expect(at(m, "src/parser.c", 41).sort()).toEqual([
      "bugprone-suspicious-semicolon",
      "clang-diagnostic-empty-body",
    ]);
    expect(at(m, "src/protocol.cpp", 17)).toContain("clang-diagnostic-mismatched-new-delete");
    expect(at(m, "src/protocol.cpp", 12)).toContain("clang-analyzer-cplusplus.NewDelete");
    expect(at(m, "src/protocol.cpp", 17)).toContain("clang-analyzer-unix.MismatchedDeallocator");
    expect(m.findings.find((f) => f.line === 14)?.notes.length).toBeGreaterThan(1);
    db = await database(
      dir,
      configA().map((e) => ({ ...e, args: (e.args ?? []).filter((x) => x !== "-DCONFIG_RX_DOUBLE_FREE") })),
    );
    expect(
      run(
        dir,
        ["analyze", "--compile-db", db, "--project", "project", "--run-id", "b", "--profile", "security"],
        realEngine,
      ).code,
    ).toBe(1);
    const b = await manifestOf(dir, "b");
    expect(at(b, "src/parser.c", 30)).toEqual([]);
    expect(at(b, "src/parser.c", 12)).toContain(
      "clang-analyzer-security.insecureAPI.DeprecatedOrUnsafeBufferHandling",
    );
    expect(b.configuration.enabledChecks.some((c) => c.startsWith("cert-"))).toBe(true);
  });

  it("drops hostile arguments, fails an incompatible configuration and gives a working fix candidate", async () => {
    const dir = await bench();
    const db = await database(dir, [
      {
        file: "src/parser.c",
        args: [...board, "-fplugin=evil.so", "-Xclang", "-load", "-Xclang", "evil.so"],
      },
      { file: "src/board.c", args: ["-Iinclude"] },
    ]);
    expect(
      run(dir, ["analyze", "--compile-db", db, "--project", "project", "--run-id", "x"], realEngine).code,
    ).toBe(3);
    const m = await manifestOf(dir, "x");
    expect(unit(m, "src/parser.c").status).toBe("analyzed");
    expect([unit(m, "src/board.c").status, m.state]).toEqual(["failed", "incomplete"]);
    const fixes = run(dir, ["fixes", "--run", "x"], realEngine);
    expect(fixes.code).toBe(0);
    expect((fixes.doc as { candidates: { check: string; status: string }[] }).candidates).toEqual([
      expect.objectContaining({ check: "bugprone-suspicious-semicolon", status: "ready" }),
    ]);
  });
});

describe("cppcheck engine (REQ-FUNC-76515f2b, REQ-REL-f1c81d16)", () => {
  const withFake = { STATIC_ANALYSIS_CPPCHECK: fakeCppcheck };

  it("runs cppcheck on the same allow-listed units and records engine, CWE, checkers and version", async () => {
    const dir = await bench();
    const db = await database(dir, [
      {
        file: "src/parser.c",
        args: [...board, "-fplugin=evil.so", "-Xclang", "-load", "-Xclang", "evil.so"],
      },
      { file: "src/board.c", args: board },
      { file: "../sdk/sdk.c", args: board },
    ]);
    const result = run(
      dir,
      ["analyze", "--compile-db", db, "--project", "project", "--engine", "cppcheck", "--run-id", "c"],
      fake,
      withFake,
    );
    expect(result.code).toBe(1);
    const m = (await manifestOf(dir, "c")) as Manifest & { engines: { name: string; version: string }[] };
    expect(m.engines).toEqual([{ name: "cppcheck", version: "2.22.0" }]);
    expect(m.state).toBe("completed");
    const finding = m.findings.find((f) => f.check === "cppcheck:deallocret") as Finding & {
      engine: string;
      cwe: number;
    };
    expect(finding).toMatchObject({
      engine: "cppcheck",
      cwe: 672,
      file: "src/parser.c",
      line: 14,
      severity: "high",
    });
    expect(finding.notes).toEqual([expect.objectContaining({ line: 13 })]);
    expect(m.findings.some((f) => f.check === "cppcheck:missingIncludeSystem")).toBe(false);
    expect(m.configuration.enabledChecks).toEqual(
      expect.arrayContaining([
        "cppcheck:CheckNullPointer::nullPointer",
        "cppcheck:CheckMemoryLeakInFunction::checkReallocUsage",
      ]),
    );
    expect(m.configuration.enabledChecks).not.toContain("cppcheck:CheckOther::checkMisra");
    expect(unit(m, "src/parser.c")).toMatchObject({
      status: "analyzed",
      engines: { cppcheck: { status: "analyzed" } },
    });
    const seen = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "c", "cppcheck-project.seen.json"), "utf8"),
    );
    expect(seen.entries.map((e: { file: string }) => e.file.replace(/\\/g, "/").split("/").pop())).toEqual([
      "parser.c",
      "board.c",
    ]);
    for (const entry of seen.entries)
      for (const bad of ["-fplugin=evil.so", "-Xclang", "-load"]) expect(entry.arguments).not.toContain(bad);
    expect(seen.argv).toEqual(
      expect.arrayContaining(["--platform=arm32-wchar_t4", "--xml", "--xml-version=2"]),
    );
    expect(seen.argv.find((a: string) => a.startsWith("--enable="))).toBe(
      "--enable=warning,performance,portability,missingInclude",
    );
    const sarif = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "c", "results.sarif"), "utf8"),
    );
    expect(sarif.runs.map((r: { tool: { driver: { name: string } } }) => r.tool.driver.name)).toEqual([
      "cppcheck",
    ]);
  });

  it("marks a unit with a missing project header failed for cppcheck and the run incomplete", async () => {
    const dir = await bench();
    const db = await database(dir, [
      { file: "src/parser.c", args: ["-Iinclude"] },
      { file: "src/board.c", args: ["-Iinclude"] },
    ]);
    expect(
      run(
        dir,
        ["analyze", "--compile-db", db, "--project", "project", "--engine", "cppcheck", "--run-id", "m"],
        fake,
        withFake,
      ).code,
    ).toBe(3);
    const m = await manifestOf(dir, "m");
    expect(m.state).toBe("incomplete");
    expect(unit(m, "src/board.c")).toMatchObject({
      status: "failed",
      engines: { cppcheck: { status: "failed", reason: "missing-include" } },
    });
    expect(unit(m, "src/parser.c").status).toBe("analyzed");
  });

  it("fails every unit for a failure cppcheck reports in a header, and a unit it never processed", async () => {
    const dir = await bench();
    const db = await database(dir, configA());
    const header = run(
      dir,
      ["analyze", "--compile-db", db, "--project", "project", "--engine", "cppcheck", "--run-id", "h"],
      fake,
      {
        ...withFake,
        FAKE_CPPCHECK_HEADER: "1",
      },
    );
    expect(header.code).toBe(3);
    const h = await manifestOf(dir, "h");
    expect([h.state, unit(h, "src/parser.c").status, unit(h, "src/protocol.cpp").status]).toEqual([
      "incomplete",
      "failed",
      "failed",
    ]);
    expect(unit(h, "src/parser.c").errors[0]?.message).toContain("missing_cfg.h");
    expect(
      run(
        dir,
        ["analyze", "--compile-db", db, "--project", "project", "--engine", "cppcheck", "--run-id", "s"],
        fake,
        {
          ...withFake,
          FAKE_CPPCHECK_SKIP: "protocol.cpp",
        },
      ).code,
    ).toBe(3);
    expect(unit(await manifestOf(dir, "s"), "src/protocol.cpp")).toMatchObject({
      status: "failed",
      reason: "not-processed",
    });
    const garbage = run(
      dir,
      ["analyze", "--compile-db", db, "--project", "project", "--engine", "cppcheck", "--run-id", "g"],
      fake,
      {
        ...withFake,
        FAKE_CPPCHECK_GARBAGE: "1",
      },
    );
    expect(garbage.code).toBe(3);
    const g = await manifestOf(dir, "g");
    expect([g.state, unit(g, "src/parser.c").reason]).toEqual(["incomplete", "engine-output"]);
  });

  it("keeps cppcheck findings in the baseline, comparison, check list and configuration flows", async () => {
    const dir = await bench();
    const db = await database(dir, configA());
    expect(
      run(
        dir,
        [
          "analyze",
          "--compile-db",
          db,
          "--project",
          "project",
          "--engine",
          "cppcheck",
          "--profile",
          "security",
          "--run-id",
          "a",
        ],
        fake,
        withFake,
      ).code,
    ).toBe(1);
    const a = (await manifestOf(dir, "a")) as Manifest & {
      configuration: { cppcheck: Record<string, unknown> };
    };
    expect(a.configuration.cppcheck).toMatchObject({
      platform: "arm32-wchar_t4",
      platformMismatch: [],
      project: "cppcheck-project.json",
      notes: 1,
    });
    const seen = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "a", "cppcheck-project.seen.json"), "utf8"),
    );
    expect(seen.argv.find((x: string) => x.startsWith("--enable="))).toBe(
      "--enable=warning,style,performance,portability,missingInclude",
    );
    expect(seen.argv).toContain("--quiet");
    for (const prefix of ["--checkers-report=", "--cppcheck-build-dir=", "-j"])
      expect(seen.argv.some((x: string) => x.startsWith(prefix))).toBe(true);
    expect(a.findings.find((f) => f.check === "cppcheck:nullPointerRedundantCheck")?.severity).toBe("medium");
    expect(unit(a, "src/parser.c").findings).toBe(2);
    expect(
      run(
        dir,
        [
          "analyze",
          "--compile-db",
          db,
          "--project",
          "project",
          "--engine",
          "cppcheck",
          "--run-id",
          "b",
          "--baseline",
          "a",
        ],
        fake,
        {
          ...withFake,
          FAKE_CPPCHECK_PLANT: "0",
        },
      ).code,
    ).toBe(1);
    expect((await manifestOf(dir, "b")).fixed?.map((f) => f.check)).toEqual(["cppcheck:deallocret"]);
    const compared = run(dir, ["compare", "--base", "a", "--head", "b", "--run-id", "ab"]);
    const c = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "ab", "comparison.json"), "utf8"),
    );
    expect([compared.code, c.findings.fixed.map((f: { check: string }) => f.check)]).toEqual([
      0,
      ["cppcheck:deallocret"],
    ]);
    const listed = run(dir, ["checks", "--engine", "cppcheck"], fake, withFake);
    expect((listed.doc as { enabled: string[] }).enabled).toEqual([
      "cppcheck:deallocret",
      "cppcheck:nullPointer",
    ]);
  });

  it("runs both engines into one manifest and one SARIF with a run per engine", async () => {
    const dir = await bench();
    const db = await database(dir, configA());
    expect(
      run(
        dir,
        ["analyze", "--compile-db", db, "--project", "project", "--engine", "both", "--run-id", "b"],
        fake,
        withFake,
      ).code,
    ).toBe(1);
    const m = (await manifestOf(dir, "b")) as Manifest & { engines: { name: string; version: string }[] };
    expect(m.engines).toEqual([
      { name: "clang-tidy", version: "23.1.6" },
      { name: "cppcheck", version: "2.22.0" },
    ]);
    expect(at(m, "src/parser.c", 14).sort()).toEqual(["cppcheck:deallocret"]);
    expect(at(m, "src/parser.c", 24).sort()).toEqual([
      "clang-analyzer-core.NullDereference",
      "cppcheck:nullPointerRedundantCheck",
    ]);
    expect(unit(m, "src/parser.c")).toMatchObject({
      engines: { "clang-tidy": { status: "analyzed" }, cppcheck: { status: "analyzed" } },
    });
    const sarif = JSON.parse(
      await readFile(join(dir, "firmware-quality-results", "b", "results.sarif"), "utf8"),
    );
    expect(sarif.runs.map((r: { tool: { driver: { name: string } } }) => r.tool.driver.name)).toEqual([
      "clang-tidy",
      "cppcheck",
    ]);
    expect(await readFile(join(dir, "firmware-quality-results", "b", "report.md"), "utf8")).toContain(
      "cppcheck 2.22.0",
    );
  });
});

reportSkip(
  !realCppcheck,
  "the real cppcheck block",
  "set VERA_TEST_CPPCHECK to the pinned cppcheck 2.22.0 executable",
);
describe.skipIf(!realCppcheck)("real cppcheck (REQ-TEST-70883bfc)", () => {
  it("finds the planted defects with CWE numbers in both configurations", async () => {
    const dir = await bench();
    const real = { STATIC_ANALYSIS_CPPCHECK: realCppcheck as string };
    let db = await database(dir, configA());
    expect(
      run(
        dir,
        ["analyze", "--compile-db", db, "--project", "project", "--engine", "cppcheck", "--run-id", "a"],
        fake,
        real,
      ).code,
    ).toBe(1);
    const a = await manifestOf(dir, "a");
    expect(a.state).toBe("completed");
    expect(at(a, "src/parser.c", 14)).toContain("cppcheck:deallocret");
    expect(at(a, "src/parser.c", 20)).toContain("cppcheck:memleak");
    expect(at(a, "src/parser.c", 30)).toContain("cppcheck:doubleFree");
    expect(at(a, "src/protocol.cpp", 17)).toContain("cppcheck:mismatchAllocDealloc");
    const cwe = (check: string) =>
      (a.findings.find((f) => f.check === check) as Finding & { cwe: number }).cwe;
    expect([
      cwe("cppcheck:doubleFree"),
      cwe("cppcheck:deallocret"),
      cwe("cppcheck:memleak"),
      cwe("cppcheck:mismatchAllocDealloc"),
    ]).toEqual([415, 672, 401, 762]);
    db = await database(
      dir,
      configA().map((e) => ({ ...e, args: (e.args ?? []).filter((x) => x !== "-DCONFIG_RX_DOUBLE_FREE") })),
    );
    expect(
      run(
        dir,
        ["analyze", "--compile-db", db, "--project", "project", "--engine", "cppcheck", "--run-id", "b"],
        fake,
        real,
      ).code,
    ).toBe(1);
    expect(at(await manifestOf(dir, "b"), "src/parser.c", 30)).toEqual([]);
    const broken = await database(dir, [{ file: "src/board.c", args: ["-Iinclude"] }]);
    expect(
      run(
        dir,
        ["analyze", "--compile-db", broken, "--project", "project", "--engine", "cppcheck", "--run-id", "c"],
        fake,
        real,
      ).code,
    ).toBe(3);
    expect(unit(await manifestOf(dir, "c"), "src/board.c")).toMatchObject({
      engines: { cppcheck: { status: "failed", reason: "missing-include" } },
    });
  });
});
