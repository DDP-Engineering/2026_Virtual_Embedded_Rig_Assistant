// The firmware-rust-quality plugin. Default tests check the package, the refusals before cargo runs (lock file, paths,
// lint names, fuzzing platform) and the clippy flow on the fake cargo (tests/support/fake-cargo.py): argument list,
// findings, SARIF, fix candidates, baseline, comparison and compile errors. VERA_TEST_CARGO names a real cargo (a
// rustup proxy; VERA_TEST_RUSTUP_HOME and VERA_TEST_CARGO_HOME select an isolated install): the real block runs clippy
// on tests/fixtures/rust (README lists the expected lints) and, on Linux with nightly and cargo-fuzz, fuzzes it.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { reportSkip } from "../support/skip-marker.js";

const plugins = new URL("../../plugins/", import.meta.url);
const source = fileURLToPath(new URL("firmware-rust-quality/", plugins));
const script = join(source, "scripts", "rust_quality.py");
const fixtures = fileURLToPath(new URL("../fixtures/rust/", import.meta.url));
const fakeCargo = fileURLToPath(new URL("../support/fake-cargo.py", import.meta.url));
const units = fileURLToPath(new URL("../support/rust-units.py", import.meta.url));
const windows = process.platform === "win32";
const realCargo = process.env.VERA_TEST_CARGO;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`These tests need Python 3.11 or newer as ${name}.`);
  return found.stdout.trim();
})();
const fake = JSON.stringify([python, "-I", fakeCargo]);
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

type Finding = {
  fingerprint: string;
  check: string;
  line: number;
  severity: string;
  fix: boolean;
  suppressed?: unknown;
  baseline?: string;
};
type Manifest = {
  kind: string;
  state: string;
  verdict: string;
  units: { name: string; status: string; reason?: string }[];
  findings: Finding[];
  fixed?: { check: string }[];
  configuration: { profile: string; lintArguments: string[]; target: string | null };
  inputs: { manifest: string; lockSha256: string; sources: { file: string; sha256: string }[] };
  tools: { cargo: string; clippy: string };
};

/** Runs rust-quality; `cargo` null runs it without any cargo. */
function run(cwd: string, args: string[], cargo: string | null = fake, extra: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", ...extra };
  if (cargo) env.VERA_PROGRAM_CARGO = cargo;
  else delete env.VERA_PROGRAM_CARGO;
  if (cargo === realCargo) {
    if (process.env.VERA_TEST_RUSTUP_HOME) env.RUSTUP_HOME = process.env.VERA_TEST_RUSTUP_HOME;
    if (process.env.VERA_TEST_CARGO_HOME) env.CARGO_HOME = process.env.VERA_TEST_CARGO_HOME;
  }
  const result = spawnSync(python, ["-I", script, ...args], {
    cwd,
    encoding: "utf8",
    env,
    timeout: 1_200_000,
  });
  let doc: Record<string, unknown> | undefined;
  try {
    doc = result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
  } catch {
    doc = undefined;
  }
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, doc };
}
async function bench() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vera-fqa-rs-")));
  await cp(join(fixtures, "frame-parser"), join(dir, "frame-parser"), { recursive: true });
  await cp(join(fixtures, "seeds"), join(dir, "seeds"), { recursive: true });
  return dir;
}
const read = async (dir: string, ...parts: string[]) =>
  JSON.parse(await readFile(join(dir, "firmware-quality-results", ...parts), "utf8"));
const errorCode = (doc: unknown) => (doc as { errors: { code: string }[] }).errors[0]?.code;
const at = (m: Manifest) => m.findings.map((f) => `${f.line}:${f.check}`).sort();
/** Hashes of every file of the project copy, to prove a run wrote none. */
async function tree(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      out[path.slice(dir.length)] = sha256(await readFile(path));
    }
  }
  return out;
}

describe("package", () => {
  it("publishes the official package with cargo blocked and building operations device-write (REQ-FUNC-ffec65c3)", async () => {
    const m: PluginManifest = parse(await readFile(join(source, "plugin.yaml"), "utf8"));
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(Object.keys(m.programs)).toEqual(["cargo", "rust-quality"]);
    expect(m.programs["rust-quality"]?.uses).toEqual(["cargo"]);
    const install = m.programs.cargo?.install as { find: Record<string, string[]>; hint: string };
    expect(install.find.linux).toContain("$PATH");
    expect(install.find.windows).toContain("%PATH%");
    expect(install.hint).toContain("rustup");
    const risk = (program: string, args: string[]) => classifyCommand(m.rules ?? [], program, args).risk;
    expect(risk("cargo", ["build"])).toBe("blocked");
    for (const op of ["inspect", "fixes", "compare", "report"])
      expect(risk("rust-quality", [op, "--manifest", "x"])).toBe("safe");
    for (const op of ["clippy", "fetch", "fuzz", "reproduce"])
      expect(risk("rust-quality", [op, "--manifest", "x"])).toBe("device-write");
    for (const language of ["en", "ro", "de", "fr"])
      expect(existsSync(join(source, "help", `${language}.md`))).toBe(true);
    expect(await readFile(join(source, "skills", "rust-embedded-quality", "SKILL.md"), "utf8")).toContain(
      "name: rust-embedded-quality",
    );
    const readme = await readFile(join(source, "README.md"), "utf8");
    for (const text of ["rustup component add clippy", "cargo install cargo-fuzz", "--locked", "Cargo.lock"])
      expect(readme).toContain(text);
    const catalog = parse(await readFile(new URL("catalog.yaml", plugins), "utf8"));
    expect(catalog.official).toContain("firmware-rust-quality");
    const packs = parse(await readFile(new URL("packs.yaml", plugins), "utf8"));
    expect(packs.find((p: { id: string }) => p.id === "firmware-quality")?.groups).toContainEqual({
      name: "Rust (clippy, cargo-fuzz)",
      plugins: ["firmware-rust-quality"],
      default: false,
    });
  });

  it("carries workspace.py as a byte-identical copy of the shared path rules", async () => {
    const ours = await readFile(join(source, "scripts", "rust_quality_support", "workspace.py"));
    const shared = await readFile(
      fileURLToPath(new URL("ngspice/scripts/ngspice_support/workspace.py", plugins)),
    );
    expect(sha256(ours)).toBe(sha256(shared));
  });
});

describe("before cargo runs (REQ-SEC-e53aaec1)", () => {
  it("inspects the crate, its lock, no_std, the fuzz targets and the toolchain without running cargo in the project", async () => {
    const dir = await bench();
    await mkdir(join(dir, "frame-parser", ".cargo"));
    await writeFile(
      join(dir, "frame-parser", ".cargo", "config.toml"),
      '[build]\ntarget = "thumbv7em-none-eabihf"\n\n[alias]\nclippy = ["run", "--quiet", "--"]\n',
    );
    const log = join(dir, "cargo.log");
    const result = run(dir, ["inspect", "--manifest", "frame-parser"], fake, { FAKE_CARGO_LOG: log });
    expect(result.code).toBe(0);
    expect(result.doc).toMatchObject({
      configuredTarget: "thumbv7em-none-eabihf",
      aliases: { clippy: "run --quiet --" },
    });
    const cwds = (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => (JSON.parse(line) as { cwd: string }).cwd);
    expect(cwds.length).toBeGreaterThan(0);
    for (const cwd of cwds) expect(cwd.startsWith(dir)).toBe(false);
    const aliased = run(dir, ["clippy", "--manifest", "frame-parser"]);
    expect([aliased.code, errorCode(aliased.doc)]).toEqual([2, "alias"]);
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });

  it("inspects the plain crate", async () => {
    const dir = await bench();
    const result = run(dir, ["inspect", "--manifest", "frame-parser"]);
    expect(result.code).toBe(0);
    expect(result.doc).toMatchObject({
      kind: "vera-rust-inspection",
      manifest: "frame-parser/Cargo.toml",
      lock: { file: "frame-parser/Cargo.lock", packages: 1 },
      packages: [{ name: "frame-parser", version: "0.1.0", noStd: true, buildScript: false }],
      fuzz: { folder: "frame-parser/fuzz", targets: ["checksum"], locked: true },
      toolchain: { cargo: "1.100.1", clippy: "0.1.100" },
    });
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });

  it("refuses a project without Cargo.lock, a path outside the workbench, a bad lint and writes nothing", async () => {
    const dir = await bench();
    await rm(join(dir, "frame-parser", "Cargo.lock"));
    const before = await tree(join(dir, "frame-parser"));
    const result = run(dir, ["clippy", "--manifest", "frame-parser"]);
    expect([result.code, errorCode(result.doc)]).toEqual([2, "lock-missing"]);
    expect((result.doc as { errors: { message: string }[] }).errors[0]?.message).toContain(
      "rust-quality fetch",
    );
    const inspected = run(dir, ["inspect", "--manifest", "frame-parser"]);
    expect([
      inspected.code,
      (inspected.doc as { lock: unknown }).lock,
      errorCode({ errors: (inspected.doc as { problems: unknown[] }).problems }),
    ]).toEqual([0, null, "lock-missing"]);
    expect(await tree(join(dir, "frame-parser"))).toEqual(before);
    // fetch, the network step, creates the missing lock once and writes nothing else in the project.
    const fetched = run(dir, ["fetch", "--manifest", "frame-parser"]);
    expect(fetched.code).toBe(0);
    expect((fetched.doc as { results: { lockCreated: boolean }[] }).results[0]?.lockCreated).toBe(true);
    const after = await tree(join(dir, "frame-parser"));
    expect(Object.keys(after).filter((path) => !(path in before))).toEqual([
      expect.stringMatching(/Cargo\.lock$/),
    ]);
    await rm(join(dir, "frame-parser", "Cargo.lock"));
    const outside = run(join(dir, "seeds"), ["clippy", "--manifest", "../frame-parser"]);
    expect([outside.code, errorCode(outside.doc)]).toEqual([2, "path"]);
    await cp(join(fixtures, "frame-parser", "Cargo.lock"), join(dir, "frame-parser", "Cargo.lock"));
    const lint = run(dir, ["clippy", "--manifest", "frame-parser", "--lint", "deny:clippy::x;rm"]);
    expect([lint.code, errorCode(lint.doc)]).toEqual([2, "lint"]);
    const features = run(dir, ["clippy", "--manifest", "frame-parser", "--features", "a b"]);
    expect([features.code, errorCode(features.doc)]).toEqual([2, "features"]);
    const unknown = run(dir, ["clippy", "--manifest", "frame-parser", "--bogus"]);
    expect([unknown.code, unknown.stderr]).toEqual([
      2,
      expect.stringContaining("unrecognized arguments: --bogus"),
    ]);
    const noCargo = run(dir, ["clippy", "--manifest", "frame-parser"], null, { PATH: "" });
    expect([noCargo.code, errorCode(noCargo.doc)]).toEqual([2, "cargo-missing"]);
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });

  it("refuses fuzzing on Windows, and a fuzz target the project does not declare (REQ-FUNC-8900483a)", async () => {
    const dir = await bench();
    const result = run(dir, [
      "fuzz",
      "--manifest",
      "frame-parser",
      "--target",
      windows ? "checksum" : "nope",
    ]);
    expect([result.code, errorCode(result.doc)]).toEqual([
      2,
      windows ? "unsupported-platform" : "fuzz-target",
    ]);
    const replay = run(dir, [
      "reproduce",
      "--manifest",
      "frame-parser",
      "--target",
      "nope",
      "--input",
      "seeds/seed1",
    ]);
    expect([replay.code, errorCode(replay.doc)]).toEqual([
      2,
      windows ? "unsupported-platform" : "fuzz-target",
    ]);
    for (const bad of [
      ["--seconds", "0"],
      ["--seconds", "3001"],
      ["--rss-mb", "63"],
      ["--input-timeout", "61"],
    ])
      expect(run(dir, ["fuzz", "--manifest", "frame-parser", "--target", "checksum", ...bad]).code).toBe(2);
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });
});

describe("clippy runs (REQ-DATA-47799708)", () => {
  it("runs cargo clippy locked and offline with the shared target cache and writes findings, SARIF and a fix candidate", async () => {
    const dir = await bench();
    const log = join(dir, "cargo.log");
    const before = await tree(join(dir, "frame-parser"));
    const result = run(
      dir,
      [
        "clippy",
        "--manifest",
        "frame-parser/Cargo.toml",
        "--profile",
        "embedded",
        "--lint",
        "deny:clippy::unwrap_used",
        "--run-id",
        "a",
      ],
      fake,
      { FAKE_CARGO_LOG: log },
    );
    expect(result.code).toBe(1);
    const calls = (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { argv: string[]; cwd: string; offline: string | null });
    const clippy = calls.find((c) => c.argv[0] === "clippy" && c.argv[1] !== "--version");
    expect(clippy).toBeDefined();
    const argv = clippy?.argv ?? [];
    const split = argv.indexOf("--");
    for (const flag of ["--locked", "--offline", "--message-format=json"])
      expect(argv.slice(0, split)).toContain(flag);
    expect(argv[argv.indexOf("--target-dir") + 1]).toBe(
      join(dir, "firmware-quality-results", "rust-target-cache"),
    );
    expect(argv.slice(split + 1)).toEqual([
      "-W",
      "clippy::all",
      ...[
        "indexing_slicing",
        "unwrap_used",
        "expect_used",
        "panic",
        "arithmetic_side_effects",
        "missing_safety_doc",
      ]
        .concat(["undocumented_unsafe_blocks", "cast_possible_truncation"])
        .flatMap((lint) => ["-W", `clippy::${lint}`]),
      "-D",
      "clippy::unwrap_used",
    ]);
    expect([clippy?.cwd, clippy?.offline]).toEqual([join(dir, "frame-parser"), "true"]);
    const m: Manifest = await read(dir, "a", "manifest.json");
    expect([m.kind, m.state, m.verdict]).toEqual(["vera-rust-clippy-run", "completed", "fail"]);
    expect(m.tools).toMatchObject({ cargo: "1.100.1", clippy: "0.1.100" });
    expect(m.units).toEqual([{ name: "frame-parser", status: "analyzed" }]);
    expect(at(m)).toEqual(["20:clippy::missing_safety_doc", "26:clippy::assign_op_pattern"]);
    expect(m.findings.map((f) => [f.severity, f.fix])).toEqual([
      ["medium", false],
      ["medium", true],
    ]);
    expect(m.inputs.lockSha256).toBe(sha256(await readFile(join(dir, "frame-parser", "Cargo.lock"))));
    expect(m.inputs.sources).toContainEqual({
      file: "src/lib.rs",
      sha256: sha256(await readFile(join(dir, "frame-parser", "src", "lib.rs"))),
    });
    expect(m.configuration.profile).toBe("embedded");
    expect(existsSync(join(dir, "firmware-quality-results", "a", "clippy.jsonl"))).toBe(true);
    const sarif = await read(dir, "a", "results.sarif");
    expect(sarif.runs.map((r: { tool: { driver: { name: string } } }) => r.tool.driver.name)).toEqual([
      "clippy",
    ]);
    expect(sarif.runs[0].results.map((r: { ruleId: string }) => r.ruleId).sort()).toEqual([
      "clippy::assign_op_pattern",
      "clippy::missing_safety_doc",
    ]);
    expect(await readFile(join(dir, "firmware-quality-results", "a", "report.md"), "utf8")).toContain(
      "does not prove",
    );
    const fixes = run(dir, ["fixes", "--run", "a"]);
    expect(fixes.code).toBe(0);
    const candidate = (
      fixes.doc as { candidates: { status: string; edits: { oldText: string; newText: string }[] }[] }
    ).candidates[0];
    expect(candidate?.status).toBe("ready");
    expect(candidate?.edits).toEqual([
      { startLine: 26, endLine: 26, oldText: "    out = out * factor;\n", newText: "    out *= factor;\n" },
    ]);
    expect(await tree(join(dir, "frame-parser"))).toEqual(before);
    const lib = join(dir, "frame-parser", "src", "lib.rs");
    await writeFile(lib, `${await readFile(lib, "utf8")}\n`);
    const conflict = run(dir, ["fixes", "--run", "a"]);
    expect([
      conflict.code,
      (conflict.doc as { candidates: { status: string }[] }).candidates[0]?.status,
    ]).toEqual([3, "conflict"]);
  });

  it("marks baseline findings, lists the fixed one, compares runs and applies suppressions", async () => {
    const dir = await bench();
    expect(run(dir, ["clippy", "--manifest", "frame-parser", "--run-id", "a"]).code).toBe(1);
    const b = run(dir, ["clippy", "--manifest", "frame-parser", "--run-id", "b", "--baseline", "a"], fake, {
      FAKE_CARGO_SKIP: "assign_op_pattern",
    });
    expect(b.code).toBe(1);
    const head: Manifest = await read(dir, "b", "manifest.json");
    expect(head.findings.map((f) => f.baseline)).toEqual(["existing"]);
    expect(head.fixed?.map((f) => f.check)).toEqual(["clippy::assign_op_pattern"]);
    const compared = run(dir, ["compare", "--base", "a", "--head", "b", "--run-id", "ab"]);
    const c = await read(dir, "ab", "comparison.json");
    expect([compared.code, c.findings.fixed.map((f: { check: string }) => f.check), c.findings.new]).toEqual([
      0,
      ["clippy::assign_op_pattern"],
      [],
    ]);
    await writeFile(
      join(dir, "suppress.json"),
      JSON.stringify({
        format: 1,
        kind: "vera-rust-clippy-suppressions",
        entries: [
          {
            check: "clippy::missing_safety_doc",
            path: "src/*.rs",
            reason: "register access is documented in the HAL",
          },
        ],
      }),
    );
    const s = run(
      dir,
      ["clippy", "--manifest", "frame-parser", "--run-id", "s", "--suppressions", "suppress.json"],
      fake,
      {
        FAKE_CARGO_SKIP: "assign_op_pattern",
      },
    );
    expect(s.code).toBe(0);
    const suppressed: Manifest = await read(dir, "s", "manifest.json");
    expect([suppressed.verdict, suppressed.findings[0]?.suppressed]).toEqual([
      "pass",
      { reason: "register access is documented in the HAL", source: "suppressions-file" },
    ]);
    const report = run(dir, ["report", "--run", "s"]);
    expect([report.code, (report.doc as { verdict: string }).verdict]).toEqual([0, "pass"]);
  });

  it("ends a run that passes its timeout interrupted, never pass, and ends cargo's children", async () => {
    const dir = await bench();
    const childFile = join(dir, "child.pid");
    const result = run(
      dir,
      ["clippy", "--manifest", "frame-parser", "--timeout", "10", "--run-id", "t"],
      fake,
      {
        FAKE_CARGO_SLEEP: "60",
        FAKE_CARGO_CHILD: childFile,
      },
    );
    expect(result.code).toBe(3);
    const child = Number(await readFile(childFile, "utf8"));
    for (let i = 0; i < 50 && alive(child); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    expect(alive(child)).toBe(false);
    const m: Manifest & { error: string } = await read(dir, "t", "manifest.json");
    expect([m.state, m.verdict, m.units[0]?.status, m.error]).toEqual([
      "interrupted",
      "unknown",
      "failed",
      "cargo clippy did not finish within 10 s.",
    ]);
  }, 60_000);

  it("reads cargo messages, lint levels, fix offsets and fuzzing endings (tests/support/rust-units.py)", () => {
    const found = spawnSync(python, ["-I", units, join(source, "scripts")], { encoding: "utf8" });
    expect(found.status).toBe(0);
    const doc = JSON.parse(found.stdout);
    expect(doc.reader.units).toEqual([
      { name: "frame-parser", status: "analyzed" },
      { name: "b", status: "failed", reason: "not-built" },
    ]);
    expect([doc.reader.findings, doc.reader.errors, doc.reader.names]).toEqual([
      [["clippy::unwrap_used", "src/lib.rs", 17, "high"]],
      [],
      ["frame-parser", "frame-parser", "frame-parser"],
    ]);
    expect(doc.candidates).toEqual([
      [{ startLine: 4, endLine: 4, oldText: "    out = out * k;\r\n", newText: "    out *= k;\r\n" }],
      [{ startLine: 6, endLine: 6, oldText: "}", newText: "}\r\n" }],
    ]);
    expect(doc.kept).toEqual({ same: true, denied: true, allowed: false, removed: false, baseAllowed: true });
    const first = (name: string) => doc.fuzz[name].findings[0];
    expect(first("new")).toMatchObject({
      type: "crash",
      class: "application",
      panic: { file: "src/lib.rs", line: 11, column: 31 },
    });
    expect(doc.fuzz.new.stats).toEqual({ executions: 4211, peakRssMb: 41 });
    expect(first("old")).toMatchObject({
      class: "harness",
      panic: { file: "fuzz/fuzz_targets/checksum.rs", message: "boom" },
    });
    expect(first("std").class).toBe("unknown");
    expect([first("timeout").type, first("timeout").class, first("oom").type, first("asan").summary]).toEqual(
      ["timeout", "resource", "oom", "AddressSanitizer: heap-buffer-overflow"],
    );
    expect(doc.fuzz.clean.findings).toEqual([]);
  });

  it("ends a run with a compile error incomplete, its package failed", async () => {
    const dir = await bench();
    const result = run(dir, ["clippy", "--manifest", "frame-parser", "--run-id", "e"], fake, {
      FAKE_CARGO_ERROR: "1",
    });
    expect(result.code).toBe(3);
    const m: Manifest = await read(dir, "e", "manifest.json");
    expect([m.state, m.verdict, m.units]).toEqual([
      "incomplete",
      "fail",
      [{ name: "frame-parser", status: "failed", reason: "compile-error" }],
    ]);
    expect(m.findings.map((f) => f.check)).not.toContain("E0425");
    expect(JSON.stringify(m)).toContain("cannot find value");
  });
});

reportSkip(!realCargo, "the real cargo block", "set VERA_TEST_CARGO to a rustup cargo with clippy");
describe.skipIf(!realCargo)("real cargo (REQ-TEST-8e31a6bf)", () => {
  it("finds the planted lints of every profile in the fixture without writing to it", async () => {
    const dir = await bench();
    const before = await tree(join(dir, "frame-parser"));
    const d = run(dir, ["clippy", "--manifest", "frame-parser", "--run-id", "d"], realCargo as string);
    expect(d.code).toBe(1);
    const dm: Manifest = await read(dir, "d", "manifest.json");
    expect([dm.state, at(dm)]).toEqual([
      "completed",
      ["20:clippy::missing_safety_doc", "26:clippy::assign_op_pattern"],
    ]);
    const e = run(
      dir,
      ["clippy", "--manifest", "frame-parser", "--profile", "embedded", "--run-id", "e", "--baseline", "d"],
      realCargo as string,
    );
    expect(e.code).toBe(1);
    const em: Manifest = await read(dir, "e", "manifest.json");
    expect(at(em)).toEqual([
      "11:clippy::arithmetic_side_effects",
      "11:clippy::indexing_slicing",
      "17:clippy::unwrap_used",
      "20:clippy::missing_safety_doc",
      "26:clippy::arithmetic_side_effects",
      "26:clippy::assign_op_pattern",
      "8:clippy::indexing_slicing",
    ]);
    expect(em.findings.filter((f) => f.baseline === "new").length).toBe(5);
    const fixes = run(dir, ["fixes", "--run", "d"]);
    expect(
      (fixes.doc as { candidates: { status: string; edits: { newText: string }[] }[] }).candidates,
    ).toEqual([
      expect.objectContaining({
        status: "ready",
        edits: [expect.objectContaining({ newText: "    out *= factor;\n" })],
      }),
    ]);
    expect(await tree(join(dir, "frame-parser"))).toEqual(before);
  }, 1_200_000);

  it.skipIf(windows)(
    "refuses a stale fuzz lock before cargo-fuzz could rewrite it",
    async () => {
      const dir = await bench();
      expect(run(dir, ["fetch", "--manifest", "frame-parser", "--fuzz"], realCargo as string).code).toBe(0);
      const lock = join(dir, "frame-parser", "fuzz", "Cargo.lock");
      const text = await readFile(lock, "utf8");
      const stale = text.replace(
        /\[\[package\]\]\r?\nname = "libfuzzer-sys"[\s\S]*?(?=\[\[package\]\]|$)/,
        "",
      );
      expect(stale).not.toBe(text);
      await writeFile(lock, stale);
      const result = run(
        dir,
        ["fuzz", "--manifest", "frame-parser", "--target", "checksum", "--seconds", "5"],
        realCargo as string,
      );
      expect([result.code, errorCode(result.doc)]).toEqual([2, "lock-stale"]);
      expect(await readFile(lock, "utf8")).toBe(stale);
      expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
    },
    600_000,
  );

  it.skipIf(windows)(
    "fetches the fuzz dependencies, finds the planted panic with cargo-fuzz and reproduces it",
    async () => {
      const dir = await bench();
      expect(run(dir, ["fetch", "--manifest", "frame-parser", "--fuzz"], realCargo as string).code).toBe(0);
      const before = await tree(join(dir, "frame-parser"));
      const fuzzed = run(
        dir,
        [
          "fuzz",
          "--manifest",
          "frame-parser",
          "--target",
          "checksum",
          "--corpus",
          "seeds",
          "--seconds",
          "120",
          "--run-id",
          "f",
        ],
        realCargo as string,
      );
      expect(fuzzed.code).toBe(1);
      const f = await read(dir, "f", "fuzz.json");
      expect([f.kind, f.state, f.outcome, f.verdict]).toEqual([
        "vera-rust-fuzz-run",
        "completed",
        "crash",
        "fail",
      ]);
      const crash = f.findings[0];
      expect(crash).toMatchObject({
        type: "crash",
        class: "application",
        panic: { file: "src/lib.rs", line: 11 },
      });
      expect(crash.panic.message).toContain("index out of bounds");
      const input = join(dir, "firmware-quality-results", "f", crash.artifact.file);
      expect(sha256(await readFile(input))).toBe(crash.artifact.sha256);
      expect(await readdir(join(dir, "seeds"))).toEqual(["seed1"]);
      const replay = run(
        dir,
        [
          "reproduce",
          "--manifest",
          "frame-parser",
          "--target",
          "checksum",
          "--input",
          `firmware-quality-results/f/${crash.artifact.file}`,
          "--run-id",
          "p",
        ],
        realCargo as string,
      );
      expect(replay.code).toBe(1);
      const p = await read(dir, "p", "reproduce.json");
      expect([p.kind, p.state, p.finding.panic.line]).toEqual([
        "vera-rust-fuzz-reproduction",
        "completed",
        11,
      ]);
      expect(await tree(join(dir, "frame-parser"))).toEqual(before);
      for (const folder of ["artifacts", "corpus"])
        expect(existsSync(join(dir, "frame-parser", "fuzz", folder))).toBe(false);
    },
    1_200_000,
  );
});
