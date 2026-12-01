// The firmware-fuzzing plugin. Default tests check the package, the checks before compiling (harness, MCU dependence,
// paths, defines), the stale-build refusal and the classifier on recorded outputs (tests/support/fuzz-units.py).
// VERA_TEST_FUZZ_CLANG names a clang with libFuzzer (llvm-mingw 20261117 on Windows, the distribution's clang on
// Linux): the real block builds the fixtures of tests/fixtures/fuzzing (README lists the expected endings) and runs,
// reproduces and minimizes them.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { reportSkip } from "../support/skip-marker.js";

const plugins = new URL("../../plugins/", import.meta.url);
const source = fileURLToPath(new URL("firmware-fuzzing/", plugins));
const script = join(source, "scripts", "fuzz_tool.py");
const fixtures = fileURLToPath(new URL("../fixtures/fuzzing/", import.meta.url));
const units = fileURLToPath(new URL("../support/fuzz-units.py", import.meta.url));
const windows = process.platform === "win32";
const clang = process.env.VERA_TEST_FUZZ_CLANG;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`These tests need Python 3.11 or newer as ${name}.`);
  return found.stdout.trim();
})();
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** Runs fuzz; `compiler` null runs it without any compiler. */
function run(cwd: string, args: string[], compiler: string | null = clang ?? null) {
  const env: Record<string, string | undefined> = { ...process.env, PYTHONDONTWRITEBYTECODE: "1" };
  if (compiler) env.VERA_PROGRAM_CLANG = compiler;
  else delete env.VERA_PROGRAM_CLANG;
  const result = spawnSync(python, ["-I", script, ...args], { cwd, encoding: "utf8", env, timeout: 600_000 });
  let doc: Record<string, unknown> | undefined;
  try {
    doc = result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
  } catch {
    doc = undefined;
  }
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, doc };
}
async function bench() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vera-fqa-fz-")));
  await cp(join(fixtures, "project"), dir, { recursive: true });
  return dir;
}
const read = async (dir: string, ...parts: string[]) =>
  JSON.parse(await readFile(join(dir, "firmware-quality-results", ...parts), "utf8"));
const errorCode = (doc: unknown) => (doc as { errors: { code: string }[] }).errors[0]?.code;

describe("package", () => {
  it("publishes the official package with a blocked compiler and device-write runs (REQ-FUNC-dd58f0c1)", async () => {
    const m: PluginManifest = parse(await readFile(join(source, "plugin.yaml"), "utf8"));
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(Object.keys(m.programs)).toEqual(["clang", "fuzz"]);
    expect(m.programs.fuzz?.uses).toEqual(["clang"]);
    const install = m.programs.clang?.install as {
      find: Record<string, string[]>;
      download: Record<string, { url: string; sha256: string; bytes: number; path: string }>;
    };
    expect(install.download["windows-x64"]).toEqual({
      url: "https://github.com/mstorsjo/llvm-mingw/releases/download/20261117/llvm-mingw-20261117-ucrt-x86_64.zip",
      sha256: "4d002e330a0f703625aa5ccbc37e96f8f824413e163bfc7336774aabd2c3a412",
      bytes: 191082415,
      path: "llvm-mingw-20261117-ucrt-x86_64/bin/clang.exe",
    });
    expect(install.find.linux).toContain("$PATH");
    const risk = (program: string, args: string[]) => classifyCommand(m.rules ?? [], program, args).risk;
    expect(risk("clang", ["-c", "x.c"])).toBe("blocked");
    for (const op of ["inspect", "build", "report"])
      expect(risk("fuzz", [op, "--harness", "h.c"])).toBe("safe");
    for (const op of ["run", "reproduce", "minimize"])
      expect(risk("fuzz", [op, "--build", "b"])).toBe("device-write");
    for (const language of ["en", "ro", "de", "fr"])
      expect(existsSync(join(source, "help", `${language}.md`))).toBe(true);
    expect(await readFile(join(source, "skills", "fuzz-portable-module", "SKILL.md"), "utf8")).toContain(
      "name: fuzz-portable-module",
    );
    const readme = await readFile(join(source, "README.md"), "utf8");
    for (const text of ["llvm-mingw 20261117", "libFuzzer", "apt install clang", "address,undefined"])
      expect(readme).toContain(text);
    const catalog = parse(await readFile(new URL("catalog.yaml", plugins), "utf8"));
    expect(catalog.official).toContain("firmware-fuzzing");
    const packs = parse(await readFile(new URL("packs.yaml", plugins), "utf8"));
    expect(packs.find((p: { id: string }) => p.id === "firmware-quality")?.groups).toContainEqual({
      name: "Fuzzing (libFuzzer)",
      plugins: ["firmware-fuzzing"],
      default: false,
    });
  });

  it("carries workspace.py as a byte-identical copy of the shared path rules", async () => {
    const ours = await readFile(join(source, "scripts", "fuzz_support", "workspace.py"));
    const shared = await readFile(
      fileURLToPath(new URL("ngspice/scripts/ngspice_support/workspace.py", plugins)),
    );
    expect(sha256(ours)).toBe(sha256(shared));
  });
});

describe("checks before compiling (REQ-SEC-5e56602d)", () => {
  it("inspects a supported harness and module without running anything", async () => {
    const dir = await bench();
    const result = run(dir, ["inspect", "--harness", "fuzz/fuzz_tlv.c", "--source", "src/tlv.c"], null);
    expect(result.code).toBe(0);
    expect(result.doc).toMatchObject({
      kind: "vera-fuzz-inspection",
      supported: true,
      entryPoints: 1,
      mcuDependent: [],
    });
  });

  it("refuses MCU-dependent modules with every reason and writes nothing", async () => {
    const dir = await bench();
    const inspected = run(
      dir,
      ["inspect", "--harness", "fuzz/fuzz_mcu.c", "--source", "src/mcu_uart.c"],
      null,
    );
    expect(inspected.code).toBe(2);
    const reasons = (inspected.doc as { mcuDependent: { file: string; line: number; reason: string }[] })
      .mcuDependent;
    expect(reasons.map((r) => `${r.file}:${r.line}:${r.reason}`)).toEqual([
      "src/mcu_uart.c:3:device-header",
      "src/mcu_uart.c:6:register-address",
      "src/mcu_uart.c:7:inline-assembly",
    ]);
    const built = run(dir, ["build", "--harness", "fuzz/fuzz_mcu.c", "--source", "src/mcu_uart.c"], null);
    expect([built.code, errorCode(built.doc)]).toEqual([2, "mcu-dependent"]);
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });

  it("refuses an invalid harness, a hostile define and a path outside the workbench", async () => {
    const dir = await bench();
    for (const harness of ["fuzz/no_entry.c", "fuzz/with_main.c"]) {
      const result = run(dir, ["build", "--harness", harness, "--source", "src/tlv.c"], null);
      expect([result.code, errorCode(result.doc)]).toEqual([2, "harness-invalid"]);
    }
    const define = run(
      dir,
      ["build", "--harness", "fuzz/fuzz_tlv.c", "--source", "src/tlv.c", "--define=-fplugin=x"],
      null,
    );
    expect([define.code, errorCode(define.doc)]).toEqual([2, "define"]);
    const outside = run(
      join(dir, "src"),
      ["build", "--harness", "../fuzz/fuzz_tlv.c", "--source", "tlv.c"],
      null,
    );
    expect([outside.code, errorCode(outside.doc)]).toEqual([2, "path"]);
    const noCompiler = run(dir, ["build", "--harness", "fuzz/fuzz_tlv.c", "--source", "src/tlv.c"], null);
    expect([noCompiler.code, errorCode(noCompiler.doc)]).toEqual([2, "compiler-missing"]);
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });

  it("refuses a build.json that names any other program and option values out of bounds (REQ-SEC-5e56602d)", async () => {
    const dir = await bench();
    const folder = join(dir, "firmware-quality-results", "forged");
    await mkdir(folder, { recursive: true });
    const tool = join(dir, "tool.bin");
    await writeFile(tool, "x");
    const hash = async (file: string) => sha256(await readFile(join(dir, file)));
    await writeFile(
      join(folder, "build.json"),
      JSON.stringify({
        format: 1,
        kind: "vera-fuzz-build",
        runId: "forged",
        state: "completed",
        compiler: { path: tool, version: "1", sha256: sha256("x") },
        harness: { file: "fuzz/fuzz_tlv.c", sha256: await hash("fuzz/fuzz_tlv.c") },
        sources: [{ file: "src/tlv.c", sha256: await hash("src/tlv.c") }],
        target: { file: "../../tool.bin", sha256: sha256("x") },
      }),
    );
    const forged = run(dir, ["run", "--build", "forged", "--seconds", "5"], null);
    expect([forged.code, errorCode(forged.doc)]).toEqual([2, "build"]);
    for (const bad of [
      ["--seconds", "0"],
      ["--seconds", "3001"],
      ["--rss-mb", "63"],
      ["--input-timeout", "61"],
      ["--max-corpus-files", "0"],
    ])
      expect(run(dir, ["run", "--build", "forged", ...bad], null).code).toBe(2);
  });

  it("ends a run whose target exits without a report in state error, never no-crash", async () => {
    const dir = await bench();
    const folder = join(dir, "firmware-quality-results", "silent");
    await mkdir(folder, { recursive: true });
    const name = windows ? "target.exe" : "target";
    // A real program that exits non-zero for these arguments and prints no sanitizer or libFuzzer report.
    await cp(windows ? "C:/Windows/System32/where.exe" : "/bin/false", join(folder, name));
    const hash = async (file: string) => sha256(await readFile(join(dir, file)));
    await writeFile(
      join(folder, "build.json"),
      JSON.stringify({
        format: 1,
        kind: "vera-fuzz-build",
        runId: "silent",
        state: "completed",
        compiler: { path: "none", version: "0", sha256: "0" },
        sanitizers: "address",
        harness: { file: "fuzz/fuzz_tlv.c", sha256: await hash("fuzz/fuzz_tlv.c") },
        sources: [{ file: "src/tlv.c", sha256: await hash("src/tlv.c") }],
        target: { file: name, sha256: sha256(await readFile(join(folder, name))) },
      }),
    );
    const result = run(dir, ["run", "--build", "silent", "--seconds", "5", "--run-id", "s"], null);
    expect(result.code).toBe(3);
    const s = await read(dir, "s", "fuzz.json");
    expect([s.state, s.verdict]).toEqual(["error", "not-evaluated"]);
    expect(s.error).toContain("without a sanitizer or libFuzzer report");
    const replay = run(
      dir,
      ["reproduce", "--build", "silent", "--input", "seeds/tlv/seed1", "--run-id", "p"],
      null,
    );
    expect(replay.code).toBe(3);
    expect((await read(dir, "p", "reproduce.json")).state).toBe("error");
  });

  it("refuses to run a build whose sources changed (REQ-REL-c3ebe790)", async () => {
    const dir = await bench();
    const folder = join(dir, "firmware-quality-results", "b");
    await mkdir(folder, { recursive: true });
    const hash = async (file: string) => sha256(await readFile(join(dir, file)));
    await writeFile(join(folder, "target.exe"), "x");
    await writeFile(
      join(folder, "build.json"),
      JSON.stringify({
        format: 1,
        kind: "vera-fuzz-build",
        runId: "b",
        state: "completed",
        harness: { file: "fuzz/fuzz_tlv.c", sha256: await hash("fuzz/fuzz_tlv.c") },
        sources: [{ file: "src/tlv.c", sha256: await hash("src/tlv.c") }],
        target: { file: "target.exe", sha256: sha256("x") },
      }),
    );
    await writeFile(
      join(dir, "src", "tlv.c"),
      `${await readFile(join(dir, "src", "tlv.c"), "utf8")}\n/* edited */\n`,
    );
    for (const args of [
      ["run", "--build", "b"],
      ["reproduce", "--build", "b", "--input", "seeds/tlv/seed1"],
      ["minimize", "--build", "b", "--input", "seeds/tlv/seed1"],
    ]) {
      const result = run(dir, args, null);
      expect([result.code, errorCode(result.doc)]).toEqual([2, "build-stale"]);
    }
  });

  it("classifies recorded sanitizer and libFuzzer outputs (REQ-DATA-19157fe0, REQ-REL-2003a12d)", () => {
    const found = spawnSync(python, ["-I", units, join(source, "scripts")], { encoding: "utf8" });
    expect(found.status).toBe(0);
    const doc = JSON.parse(found.stdout);
    expect(doc.linux.findings[0]).toMatchObject({
      type: "crash",
      class: "application",
      sanitizer: "AddressSanitizer",
      summary: "heap-buffer-overflow",
      topProjectFrame: { function: "tlv_sum", file: "src/tlv.c", line: 9 },
    });
    expect(doc.linux.artifact).toBe("./crash-a08fd486bf5d8a1ef89ae2dff418b764550071c6");
    expect(doc.linux.stats).toMatchObject({ executions: 37, peakRssMb: 33 });
    expect(doc.windows.findings[0]).toMatchObject({
      type: "crash",
      class: "harness",
      topProjectFrame: { function: "LLVMFuzzerTestOneInput", file: "fuzz/fuzz_harness_bug.c", line: 10 },
    });
    expect(doc.timeout.findings[0]).toMatchObject({ type: "timeout", class: "resource" });
    expect(doc.oom.findings[0]).toMatchObject({
      type: "oom",
      class: "resource",
      summary: "out-of-memory (malloc(536870912))",
    });
    expect(doc.ubsan.findings[0]).toMatchObject({
      type: "crash",
      class: "application",
      sanitizer: "UndefinedBehaviorSanitizer",
    });
    expect(doc.clean.findings).toEqual([]);
    expect(doc.clean.stats.executions).toBe(5000);
  });
});

reportSkip(!clang, "the real libFuzzer block", "set VERA_TEST_FUZZ_CLANG to a clang with libFuzzer");
describe.skipIf(!clang)("real clang and libFuzzer (REQ-TEST-97d56160)", () => {
  const build = (dir: string, id: string, harness: string, src: string, extra: string[] = []) =>
    run(dir, ["build", "--harness", harness, "--source", src, "--run-id", id, ...extra]);

  it("finds, reproduces and minimizes the planted defect, and refuses the build after the source changed", async () => {
    const dir = await bench();
    const built = build(dir, "b", "fuzz/fuzz_tlv.c", "src/tlv.c");
    expect(built.code).toBe(0);
    const b = await read(dir, "b", "build.json");
    expect([b.kind, b.state, b.sanitizers, b.verifiedSanitizers]).toEqual([
      "vera-fuzz-build",
      "completed",
      "address,undefined",
      ["address", "address,undefined"],
    ]);
    expect(b.sources).toEqual([
      { file: "src/tlv.c", sha256: sha256(await readFile(join(dir, "src", "tlv.c"))) },
    ]);
    expect(b.harness).toEqual({
      file: "fuzz/fuzz_tlv.c",
      sha256: sha256(await readFile(join(dir, "fuzz", "fuzz_tlv.c"))),
    });
    expect(b.compiler).toMatchObject({ sha256: sha256(await readFile(clang as string)) });
    expect(b.compiler.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(b.platform).toBe(process.platform);
    expect(b.flags).toEqual(
      expect.arrayContaining(["-fsanitize=address,undefined", "-fno-sanitize-recover=all"]),
    );
    expect(b.target.sha256).toBe(
      sha256(await readFile(join(dir, "firmware-quality-results", "b", b.target.file))),
    );
    await writeFile(join(dir, "tlv.dict"), 'kw="\\x01\\x02"\n');
    const fuzzed = run(dir, [
      "run",
      "--build",
      "b",
      "--corpus",
      "seeds/tlv",
      "--seconds",
      "120",
      "--dict",
      "tlv.dict",
      "--run-id",
      "r",
    ]);
    expect(fuzzed.code).toBe(1);
    const r = await read(dir, "r", "fuzz.json");
    expect([r.kind, r.state, r.outcome, r.verdict]).toEqual(["vera-fuzz-run", "completed", "crash", "fail"]);
    expect(r.build).toMatchObject({ runId: "b", targetSha256: b.target.sha256 });
    expect(r.budget).toEqual({
      seconds: 120,
      inputTimeout: 10,
      rssMb: 2048,
      maxLen: 4096,
      maxCorpusFiles: 10000,
      maxCorpusMb: 1024,
    });
    expect(r.stats.seconds).toBeGreaterThan(0);
    expect(existsSync(join(dir, "firmware-quality-results", "r", "dictionary.txt"))).toBe(true);
    expect(r.findings[0].reproduce).toContain("fuzz reproduce --build b --input");
    expect(await readFile(join(dir, "firmware-quality-results", "r", "report.md"), "utf8")).toContain(
      "certifies nothing",
    );
    const crash = r.findings[0];
    expect(crash).toMatchObject({
      type: "crash",
      class: "application",
      topProjectFrame: { function: "tlv_sum", file: "src/tlv.c" },
    });
    const input = join(dir, "firmware-quality-results", "r", crash.artifact.file);
    expect(sha256(await readFile(input))).toBe(crash.artifact.sha256);
    expect(await readdir(join(dir, "seeds", "tlv"))).toEqual(["seed1"]);
    const replay = run(dir, [
      "reproduce",
      "--build",
      "b",
      "--input",
      `firmware-quality-results/r/${crash.artifact.file}`,
      "--run-id",
      "p",
    ]);
    expect(replay.code).toBe(1);
    const p = await read(dir, "p", "reproduce.json");
    expect([p.kind, p.state, p.input.sha256, p.finding.topProjectFrame.function]).toEqual([
      "vera-fuzz-reproduction",
      "completed",
      crash.artifact.sha256,
      "tlv_sum",
    ]);
    const minimized = run(dir, [
      "minimize",
      "--build",
      "b",
      "--input",
      `firmware-quality-results/r/${crash.artifact.file}`,
      "--seconds",
      "30",
      "--run-id",
      "m",
    ]);
    expect(minimized.code).toBe(0);
    const m = await read(dir, "m", "minimize.json");
    expect([m.kind, m.preserved, m.input.sha256, m.inputFinding.type]).toEqual([
      "vera-fuzz-minimization",
      true,
      crash.artifact.sha256,
      "crash",
    ]);
    expect(m.minimized.bytes).toBeLessThanOrEqual(m.input.bytes);
    expect(m.minimized.sha256).toBe(
      sha256(await readFile(join(dir, "firmware-quality-results", "m", "minimized"))),
    );
    const again = run(dir, [
      "reproduce",
      "--build",
      "b",
      "--input",
      "firmware-quality-results/m/minimized",
      "--run-id",
      "pm",
    ]);
    expect(again.code).toBe(1);
    expect((await read(dir, "pm", "reproduce.json")).finding).toMatchObject({
      type: "crash",
      topProjectFrame: { function: "tlv_sum", file: "src/tlv.c" },
    });
    await writeFile(join(dir, "src", "tlv.c"), `${await readFile(join(dir, "src", "tlv.c"), "utf8")}\n`);
    expect(errorCode(run(dir, ["run", "--build", "b", "--run-id", "stale"]).doc)).toBe("build-stale");
  }, 600_000);

  it("ends a clean module at its budget with verdict unknown and stops at the corpus limit (REQ-REL-2003a12d)", async () => {
    const dir = await bench();
    expect(build(dir, "f", "fuzz/fuzz_tlv.c", "src/tlv_fixed.c", ["--sanitizers", "address"]).code).toBe(0);
    const clean = run(dir, [
      "run",
      "--build",
      "f",
      "--corpus",
      "seeds/tlv",
      "--seconds",
      "5",
      "--run-id",
      "c",
    ]);
    expect(clean.code).toBe(0);
    const c = await read(dir, "c", "fuzz.json");
    expect([c.state, c.outcome, c.verdict, c.findings]).toEqual(["completed", "no-crash", "unknown", []]);
    expect(c.stats.executions).toBeGreaterThan(100);
    const limited = run(dir, [
      "run",
      "--build",
      "f",
      "--corpus",
      "seeds/tlv",
      "--seconds",
      "60",
      "--max-corpus-files",
      "3",
      "--run-id",
      "l",
    ]);
    expect(limited.code).toBe(3);
    expect((await read(dir, "l", "fuzz.json")).state).toBe("limit");
  }, 600_000);

  it("classifies a hang, an allocation bomb and a harness defect apart from application defects (REQ-REL-2003a12d)", async () => {
    const dir = await bench();
    expect(build(dir, "h", "fuzz/fuzz_hang.c", "src/hang.c").code).toBe(0);
    expect(
      run(dir, [
        "run",
        "--build",
        "h",
        "--corpus",
        "seeds/hang",
        "--seconds",
        "60",
        "--input-timeout",
        "2",
        "--run-id",
        "rh",
      ]).code,
    ).toBe(1);
    expect((await read(dir, "rh", "fuzz.json")).findings[0]).toMatchObject({
      type: "timeout",
      class: "resource",
    });
    expect(build(dir, "o", "fuzz/fuzz_bomb.c", "src/bomb.c").code).toBe(0);
    expect(
      run(dir, [
        "run",
        "--build",
        "o",
        "--corpus",
        "seeds/bomb",
        "--seconds",
        "60",
        "--rss-mb",
        "64",
        "--run-id",
        "ro",
      ]).code,
    ).toBe(1);
    expect((await read(dir, "ro", "fuzz.json")).findings[0]).toMatchObject({
      type: "oom",
      class: "resource",
    });
    expect(build(dir, "x", "fuzz/fuzz_harness_bug.c", "src/tlv_fixed.c").code).toBe(0);
    expect(
      run(dir, ["run", "--build", "x", "--corpus", "seeds/harness", "--seconds", "60", "--run-id", "rx"])
        .code,
    ).toBe(1);
    expect((await read(dir, "rx", "fuzz.json")).findings[0]).toMatchObject({
      type: "crash",
      class: "harness",
    });
  }, 600_000);

  it("leaves an interrupted record and no target process when the run is killed", async () => {
    const dir = await bench();
    expect(build(dir, "f", "fuzz/fuzz_tlv.c", "src/tlv_fixed.c").code).toBe(0);
    const child = spawn(
      python,
      ["-I", script, "run", "--build", "f", "--corpus", "seeds/tlv", "--seconds", "120", "--run-id", "k"],
      {
        cwd: dir,
        env: { ...process.env, VERA_PROGRAM_CLANG: clang },
        detached: !windows,
        stdio: "ignore",
      },
    );
    const record = join(dir, "firmware-quality-results", "k", "fuzz.json");
    const deadline = Date.now() + 60_000;
    let pid = 0;
    while (!pid) {
      if (existsSync(record))
        pid = Number((JSON.parse(await readFile(record, "utf8")) as { targetPid?: number }).targetPid ?? 0);
      if (Date.now() > deadline) throw new Error("the target never started");
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (windows) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)]);
    else process.kill(-(child.pid as number), "SIGKILL");
    await new Promise((resolve) => child.once("exit", resolve));
    for (let i = 0; i < 50 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    expect(alive(pid)).toBe(false);
    const k = await read(dir, "k", "fuzz.json");
    expect([k.state, k.findings]).toEqual(["interrupted", []]);
    expect(run(dir, ["report", "--run", "k"]).code).toBe(3);
  }, 180_000);
});
