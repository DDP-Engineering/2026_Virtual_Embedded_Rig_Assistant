// The firmware-supply-chain plugin. Default tests check the package, catalog and skill, every refusal and each
// operation's documents with fake Syft and Grype (tests/support/fake-supply-chain-tool.py): inspect, generate with the
// ESP-IDF components, validate, the database operations, scan states and verdicts, compare, report and Stop. With
// VERA_TEST_SYFT, VERA_TEST_GRYPE (the pinned executables) and VERA_TEST_GRYPE_DB (a database folder) the real block
// generates and scans the fixture of tests/fixtures/supply-chain (README lists the expected matches) offline.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { reportSkip } from "../support/skip-marker.js";

const plugins = new URL("../../plugins/", import.meta.url);
const source = fileURLToPath(new URL("firmware-supply-chain/", plugins));
const script = join(source, "scripts", "supply_chain.py");
const fixtures = fileURLToPath(new URL("../fixtures/supply-chain/", import.meta.url));
const elf = fileURLToPath(new URL("../fixtures/elf/arm-none-eabi-after.elf", import.meta.url));
const fakeTool = fileURLToPath(new URL("../support/fake-supply-chain-tool.py", import.meta.url));
const windows = process.platform === "win32";
const realSyft = process.env.VERA_TEST_SYFT;
const realGrype = process.env.VERA_TEST_GRYPE;
const realDb = process.env.VERA_TEST_GRYPE_DB;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`These tests need Python 3.11 or newer as ${name}.`);
  return found.stdout.trim();
})();
const fake = (tool: string) => JSON.stringify([python, "-I", fakeTool, tool]);
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

interface Tools {
  syft?: string | undefined;
  grype?: string | undefined;
  extra?: Record<string, string>;
}
function run(cwd: string, args: string[], tools: Tools = { syft: fake("syft"), grype: fake("grype") }) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    PYTHONDONTWRITEBYTECODE: "1",
    ...tools.extra,
  };
  delete env.VERA_PROGRAM_SYFT;
  delete env.VERA_PROGRAM_GRYPE;
  if (tools.syft) env.VERA_PROGRAM_SYFT = tools.syft;
  if (tools.grype) env.VERA_PROGRAM_GRYPE = tools.grype;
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
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vera-fqa-sc-")));
  await cp(fixtures, dir, { recursive: true });
  await mkdir(join(dir, "project", "firmware"), { recursive: true });
  await copyFile(elf, join(dir, "project", "firmware", "app.elf"));
  return dir;
}
const read = async (dir: string, ...parts: string[]) =>
  JSON.parse(await readFile(join(dir, "firmware-quality-results", ...parts), "utf8"));
async function freshDb(dir: string, ageDays = 0) {
  const db = join(dir, "db");
  await mkdir(db, { recursive: true });
  const built = new Date(Date.now() - ageDays * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
  await writeFile(
    join(db, "status.json"),
    JSON.stringify({
      schemaVersion: "v6.1.10",
      built,
      valid: true,
      path: "x",
      from: "https://example.invalid/d?checksum=sha256%3Aabc",
    }),
  );
  return "db";
}
type Component = {
  name: string;
  version: string;
  purl?: string;
  cpe?: string;
  group?: string;
  hashes?: { content: string }[];
  properties?: { name: string; value: string }[];
  externalReferences?: { url: string }[];
};

describe("package", () => {
  it("publishes the official package with pinned Syft and Grype blocked for direct use (REQ-FUNC-2cbd294c)", async () => {
    const m: PluginManifest = parse(await readFile(join(source, "plugin.yaml"), "utf8"));
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(Object.keys(m.programs)).toEqual(["syft", "grype", "supply-chain"]);
    expect(m.programs["supply-chain"]?.uses).toEqual(["syft", "grype"]);
    const syft = m.programs.syft?.install as {
      download: Record<string, { url: string; sha256: string; bytes: number; path: string }>;
    };
    expect(syft.download["windows-x64"]).toEqual({
      url: "https://github.com/anchore/syft/releases/download/v1.57.2/syft_1.57.2_windows_amd64.zip",
      sha256: "0a10e03ffd124c304fd7e7491262dba2e5f68eb12378b106d7525146675b2e3a",
      bytes: 30303984,
      path: "syft.exe",
    });
    expect(syft.download["linux-x64"]).toMatchObject({
      sha256: "ad92bd3ec1b94a3df01d4d0aec199afa9c42b72e86da436ff5f837914d32706b",
      bytes: 31486443,
      path: "syft",
    });
    const grype = m.programs.grype?.install as {
      download: Record<string, { sha256: string; bytes: number }>;
    };
    expect(grype.download["windows-x64"]).toMatchObject({
      sha256: "24e19d6378782d2da343b80c632e342bcdd3bd1bf44e415a0ff81cf85ce1043a",
      bytes: 31617376,
    });
    expect(grype.download["linux-x64"]).toMatchObject({
      sha256: "f1ba7e2917ee1395618de20a98da0aa7c0fb1788927797651047c50502a37538",
      bytes: 32723797,
    });
    const risk = (program: string, args: string[]) => classifyCommand(m.rules ?? [], program, args).risk;
    expect(risk("syft", ["scan", "registry:alpine"])).toBe("blocked");
    expect(risk("grype", ["db", "update"])).toBe("blocked");
    for (const op of ["inspect", "generate", "validate", "db-status", "scan", "compare", "report"])
      expect(risk("supply-chain", [op, "--source", "."])).toBe("safe");
    expect(risk("supply-chain", ["db-update"])).toBe("device-write");
    expect(risk("supply-chain", ["db-import", "--archive", "db.tar.zst"])).toBe("device-write");
    for (const language of ["en", "ro", "de", "fr"])
      expect(existsSync(join(source, "help", `${language}.md`))).toBe(true);
    expect(await readFile(join(source, "skills", "sbom-vulnerability-triage", "SKILL.md"), "utf8")).toContain(
      "name: sbom-vulnerability-triage",
    );
    const readme = await readFile(join(source, "README.md"), "utf8");
    for (const text of ["Syft 1.57.2", "Grype 0.122.1", "Apache-2.0", "dependencies.lock", "db-update"])
      expect(readme).toContain(text);
    const catalog = parse(await readFile(new URL("catalog.yaml", plugins), "utf8"));
    expect(catalog.official).toContain("firmware-supply-chain");
    const packs = parse(await readFile(new URL("packs.yaml", plugins), "utf8"));
    expect(packs.find((p: { id: string }) => p.id === "firmware-quality")?.groups).toContainEqual({
      name: "SBOM and vulnerabilities (Syft, Grype)",
      plugins: ["firmware-supply-chain"],
      default: true,
    });
  });

  it("carries workspace.py and exportyaml.py as byte-identical copies", async () => {
    const pairs = [
      ["supply_chain_support/workspace.py", "../../ngspice/scripts/ngspice_support/workspace.py"],
      [
        "supply_chain_support/exportyaml.py",
        "../../firmware-static-analysis/scripts/static_analysis_support/exportyaml.py",
      ],
    ];
    for (const [ours, theirs] of pairs)
      expect(sha256(await readFile(join(source, "scripts", ours as string)))).toBe(
        sha256(await readFile(join(source, "scripts", theirs as string))),
      );
  });
});

describe("operations with fake tools (REQ-DATA-fdc4b47f)", () => {
  it("answers --version, refuses unknown options and a source outside the workbench", async () => {
    const dir = await bench();
    expect(run(dir, ["--version"]).stdout.trim()).toMatch(/^supply-chain \d+\.\d+\.\d+$/);
    expect(run(dir, ["generate", "--source", "project", "--no-such"]).code).toBe(2);
    const outside = run(join(dir, "project"), ["generate", "--source", ".."]);
    expect(outside.code).toBe(2);
    expect(existsSync(join(dir, "firmware-quality-results"))).toBe(false);
  });

  it("inspects manifests, locks, archives and binaries without running a tool", async () => {
    const dir = await bench();
    const log = join(dir, "tools.log");
    const result = run(dir, ["inspect", "--source", "project"], {
      syft: fake("syft"),
      grype: fake("grype"),
      extra: { FAKE_TOOL_LOG: log },
    });
    expect(result.code).toBe(0);
    expect(result.doc).toMatchObject({
      kind: "vera-supply-chain-inspection",
      manifests: { conan: ["conan.lock"], python: ["tools/requirements.txt"] },
      espIdfLocks: ["dependencies.lock"],
      archives: ["third_party/broken.zip"],
      binaries: [{ path: "firmware/app.elf", format: "elf" }],
    });
    expect((result.doc as { notInventoried: { path: string }[] }).notInventoried.map((x) => x.path)).toEqual([
      "platformio.ini",
    ]);
    expect(existsSync(log)).toBe(false);
  });

  it("generates CycloneDX and SPDX SBOMs with ESP-IDF components and offline tool settings (REQ-FUNC-8b055c9e, REQ-SEC-d1d98296)", async () => {
    const dir = await bench();
    const log = join(dir, "tools.log");
    const result = run(
      dir,
      ["generate", "--source", "project", "--name", "fw", "--version", "1.2.0", "--run-id", "g"],
      {
        syft: fake("syft"),
        grype: fake("grype"),
        extra: {
          FAKE_TOOL_LOG: log,
          SYFT_ENRICH: "all",
          GRYPE_DB_UPDATE_URL: "https://example.invalid/listing.json",
        },
      },
    );
    expect(result.code).toBe(0);
    const m = await read(dir, "g", "manifest.json");
    expect([m.kind, m.state, m.tools.syft]).toEqual(["vera-supply-chain-run", "completed", "1.57.2"]);
    expect(
      m.components.map(
        (c: { name: string; version: string; foundBy: string }) => `${c.name}@${c.version}:${c.foundBy}`,
      ),
    ).toEqual([
      "zlib@1.2.11:conan-cataloger",
      "pyyaml@5.3:python-package-cataloger",
      "espressif/led_strip@2.5.3:vera-esp-idf-dependencies-lock",
      "esp-idf@4.4.0:vera-esp-idf-dependencies-lock",
      "example/sensor_driver@6c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d:vera-esp-idf-dependencies-lock",
    ]);
    expect(m.coverage.binaries).toEqual([
      expect.objectContaining({ path: "firmware/app.elf", format: "elf" }),
    ]);
    expect(m.coverage.notInventoried.map((x: { path: string }) => x.path)).toEqual(["platformio.ini"]);
    expect(m.toolWarnings).toEqual(["[0000]  WARN fake syft warning"]);
    const cdx = await read(dir, "g", "sbom.cdx.json");
    expect(m.outputs.cyclonedx.sha256).toBe(
      sha256(await readFile(join(dir, "firmware-quality-results", "g", "sbom.cdx.json"))),
    );
    const led = (cdx.components as Component[]).find((c) => c.name === "espressif/led_strip") as Component;
    expect(led).toMatchObject({
      version: "2.5.3",
      purl: "pkg:generic/espressif/led_strip@2.5.3",
      group: "espressif",
    });
    expect(led.hashes?.[0]?.content).toBe("027f68f2b57b0dca1d68dff6cc1139d9093825aa808c2bc3ca42bb2ce530fce9");
    expect(led.externalReferences?.[0]?.url).toBe("https://components.espressif.com/");
    expect(led.properties).toContainEqual({
      name: "vera:cataloger",
      value: "vera-esp-idf-dependencies-lock",
    });
    const idf = (cdx.components as Component[]).find((c) => c.name === "esp-idf") as Component;
    expect(idf.cpe).toBe("cpe:2.3:a:espressif:esp-idf:4.4.0:*:*:*:*:*:*:*");
    expect(cdx.dependencies).toContainEqual({
      ref: "vera-esp-idf:espressif/led_strip@2.5.3",
      dependsOn: ["vera-esp-idf:idf@4.4.0"],
    });
    const spdx = await read(dir, "g", "sbom.spdx.json");
    const spdxIdf = spdx.packages.find((p: { name: string }) => p.name === "esp-idf");
    expect(spdxIdf.externalRefs).toContainEqual({
      referenceCategory: "SECURITY",
      referenceType: "cpe23Type",
      referenceLocator: idf.cpe,
    });
    expect(spdx.relationships).toHaveLength(1);
    const spdxLed = spdx.packages.find((p: { name: string }) => p.name === "espressif/led_strip");
    expect(spdxLed).toMatchObject({
      versionInfo: "2.5.3",
      downloadLocation: "https://components.espressif.com/",
      checksums: [
        {
          algorithm: "SHA256",
          checksumValue: "027f68f2b57b0dca1d68dff6cc1139d9093825aa808c2bc3ca42bb2ce530fce9",
        },
      ],
    });
    expect(spdxLed.externalRefs).toContainEqual({
      referenceCategory: "PACKAGE-MANAGER",
      referenceType: "purl",
      referenceLocator: "pkg:generic/espressif/led_strip@2.5.3",
    });
    expect(spdxLed.comment).toContain("vera-esp-idf-dependencies-lock");
    const sensor = (cdx.components as Component[]).find(
      (c) => c.name === "example/sensor_driver",
    ) as Component;
    expect(sensor.externalReferences?.[0]?.url).toBe("https://example.invalid/sensor_driver.git");
    expect(sensor.properties).toContainEqual({
      name: "vera:esp-idf:git-path",
      value: "components/sensor_driver",
    });
    const spdxSensor = spdx.packages.find((p: { name: string }) => p.name === "example/sensor_driver");
    expect(spdxSensor.downloadLocation).toBe("git+https://example.invalid/sensor_driver.git");
    const calls = (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const scanCall = calls.find((c: { argv: string[] }) => c.argv[0] === "scan");
    const folder = join(dir, "firmware-quality-results", "g");
    expect(scanCall.argv[1]).toBe(`dir:${join(dir, "project")}`);
    expect(scanCall.argv).toEqual(
      expect.arrayContaining(["-c", "--source-name", "fw", "--source-version", "1.2.0"]),
    );
    for (const output of scanCall.argv.filter((_: string, i: number) => scanCall.argv[i - 1] === "-o"))
      expect(output.split("=")[1].startsWith(folder)).toBe(true);
    expect(scanCall.cwd).toBe(folder);
    expect(scanCall.env).toEqual({
      SYFT_CHECK_FOR_APP_UPDATE: "false",
      SYFT_GOLANG_USE_PACKAGES_LIB: "false",
      SYFT_JAVA_USE_NETWORK: "false",
      SYFT_PYTHON_SEARCH_REMOTE_LICENSES: "false",
      SYFT_GOLANG_SEARCH_REMOTE_LICENSES: "false",
      SYFT_JAVASCRIPT_SEARCH_REMOTE_LICENSES: "false",
      SYFT_CPP_VCPKG_ALLOW_GIT_CLONE: "false",
      SYFT_JAVA_RESOLVE_TRANSITIVE_DEPENDENCIES: "false",
      SYFT_ENRICH: "",
      GRYPE_DB_AUTO_UPDATE: "false",
      GRYPE_CHECK_FOR_APP_UPDATE: "false",
      GRYPE_DB_VALIDATE_AGE: "false",
      GRYPE_DB_REQUIRE_UPDATE_CHECK: "false",
      GRYPE_EXTERNAL_SOURCES_ENABLE: "false",
      GRYPE_DB_CACHE_DIR: null,
      GRYPE_DB_UPDATE_URL: null,
    });
    expect(calls.every((c: { argv: string[] }) => c.argv.includes("-c"))).toBe(true);
  });

  it("lists an invalid ESP-IDF lock as an error and adds nothing from it (REQ-FUNC-8b055c9e)", async () => {
    const dir = await bench();
    await writeFile(
      join(dir, "project", "dependencies.lock"),
      "dependencies:\n  idf:\n    version: '>=4.4'\n",
    );
    expect(run(dir, ["generate", "--source", "project", "--run-id", "bad"]).code).toBe(0);
    const m = await read(dir, "bad", "manifest.json");
    expect(m.coverage.errors).toEqual(["dependencies.lock: 'idf' has no exact version"]);
    expect(
      m.components.some((c: { foundBy: string }) => c.foundBy === "vera-esp-idf-dependencies-lock"),
    ).toBe(false);
  });

  it("validates CycloneDX and SPDX documents", async () => {
    const dir = await bench();
    run(dir, ["generate", "--source", "project", "--run-id", "g"]);
    const ok = run(dir, ["validate", "--sbom", "g"]);
    expect([ok.code, (ok.doc as { valid: boolean }).valid]).toEqual([0, true]);
    expect((ok.doc as { counts: Record<string, number> }).counts).toMatchObject({
      components: 5,
      withVersion: 5,
      withPurl: 5,
      withCpe: 3,
      withHashes: 1,
      danglingReferences: 0,
    });
    const spdx = run(dir, ["validate", "--sbom", "firmware-quality-results/g/sbom.spdx.json"]);
    expect([spdx.code, (spdx.doc as { format: string }).format]).toEqual([0, "spdx"]);
    await writeFile(
      join(dir, "bad.json"),
      JSON.stringify({
        bomFormat: "CycloneDX",
        specVersion: "1.2",
        components: [{ version: "1" }],
        dependencies: [{ ref: "x" }],
      }),
    );
    const bad = run(dir, ["validate", "--sbom", "bad.json"]);
    expect(bad.code).toBe(1);
    expect((bad.doc as { issues: string[] }).issues).toEqual([
      "specVersion '1.2' is not 1.4-1.7",
      "a component has no name",
      "1 dependency references name no component",
    ]);
    await writeFile(join(dir, "other.json"), "{}");
    expect(run(dir, ["validate", "--sbom", "other.json"]).code).toBe(2);
    await writeFile(
      join(dir, "shapes.json"),
      JSON.stringify({
        bomFormat: "CycloneDX",
        specVersion: "1.6",
        metadata: [],
        components: 5,
        dependencies: [{ ref: {}, dependsOn: "x" }],
      }),
    );
    const shapes = run(dir, ["validate", "--sbom", "shapes.json"]);
    expect([shapes.code, (shapes.doc as { issues: string[] }).issues]).toEqual([
      1,
      ["components is not a list", "a dependency reference is not a text"],
    ]);
    expect(run(dir, ["compare", "--base", "shapes.json", "--head", "g", "--run-id", "shapes"]).code).toBe(1);
  });

  it("keeps two locked versions of one ESP-IDF component and honours ./ excludes (REQ-FUNC-8b055c9e)", async () => {
    const dir = await bench();
    await mkdir(join(dir, "project", "second"), { recursive: true });
    await mkdir(join(dir, "project", "ignored"), { recursive: true });
    const lock = (version: string) =>
      `dependencies:\n  espressif/led_strip:\n    dependencies: []\n    source:\n      type: service\n    version: ${version}\n`;
    await writeFile(join(dir, "project", "second", "dependencies.lock"), lock("3.0.0"));
    await writeFile(join(dir, "project", "ignored", "dependencies.lock"), lock("9.9.9"));
    expect(
      run(dir, ["generate", "--source", "project", "--exclude", "./ignored/**", "--run-id", "two"]).code,
    ).toBe(0);
    const cdx = await read(dir, "two", "sbom.cdx.json");
    const versions = (cdx.components as Component[])
      .filter((c) => c.name === "espressif/led_strip")
      .map((c) => c.version);
    expect(versions.sort()).toEqual(["2.5.3", "3.0.0"]);
  });

  it("downloads the database only in db-update, with update checks still off for the scan tools (REQ-SEC-d1d98296)", async () => {
    const dir = await bench();
    const log = join(dir, "tools.log");
    const result = run(dir, ["db-update", "--db-dir", "fresh-db"], {
      syft: fake("syft"),
      grype: fake("grype"),
      extra: { FAKE_TOOL_LOG: log, VERA_PATH_SCOPE: "" },
    });
    expect(result.code).toBe(0);
    expect(result.doc).toMatchObject({
      kind: "vera-supply-chain-database",
      operation: "db-update",
      present: true,
      valid: true,
    });
    const calls = (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { argv: string[]; env: Record<string, string | null> });
    const update = calls.find((c) => c.argv[0] === "db" && c.argv[1] === "update");
    expect(update?.env.GRYPE_DB_CACHE_DIR).toBe(join(dir, "fresh-db"));
    expect(update?.env.GRYPE_DB_REQUIRE_UPDATE_CHECK).toBeNull();
    expect(update?.env.GRYPE_CHECK_FOR_APP_UPDATE).toBe("false");
  });

  it("ends a run whose tool fails or writes garbage in state error with a final manifest", async () => {
    const dir = await bench();
    const failed = run(dir, ["generate", "--source", "project", "--run-id", "gfail"], {
      syft: fake("syft"),
      grype: fake("grype"),
      extra: { FAKE_SYFT_FAIL: "1" },
    });
    expect(failed.code).toBe(3);
    const gm = await read(dir, "gfail", "manifest.json");
    expect([gm.state, gm.error]).toEqual(["error", expect.stringContaining("Syft exited with 1")]);
    run(dir, ["generate", "--source", "project", "--run-id", "g"]);
    const db = await freshDb(dir);
    const garbage = run(dir, ["scan", "--sbom", "g", "--db-dir", db, "--run-id", "sfail"], {
      syft: fake("syft"),
      grype: fake("grype"),
      extra: { FAKE_GRYPE_GARBAGE: "1" },
    });
    expect(garbage.code).toBe(3);
    const sm = await read(dir, "sfail", "manifest.json");
    expect([sm.state, sm.verdict]).toEqual(["error", "not-evaluated"]);
    expect(run(dir, ["report", "--run", "sfail"]).code).toBe(3);
  });

  it("refuses a scan without a database and keeps database operations explicit (REQ-REL-c4e73e45, REQ-SEC-d1d98296)", async () => {
    const dir = await bench();
    run(dir, ["generate", "--source", "project", "--run-id", "g"]);
    await mkdir(join(dir, "empty"));
    const missing = run(dir, ["scan", "--sbom", "g", "--db-dir", "empty", "--run-id", "s"]);
    expect(missing.code).toBe(2);
    expect((missing.doc as { errors: { code: string }[] }).errors[0]?.code).toBe("db-missing");
    expect(existsSync(join(dir, "firmware-quality-results", "s"))).toBe(false);
    const status = run(dir, ["db-status", "--db-dir", "empty"]);
    expect((status.doc as { present: boolean }).present).toBe(false);
    await writeFile(
      join(dir, "db-archive.json"),
      JSON.stringify({
        schemaVersion: "v6.1.10",
        built: "2026-11-30T06:29:54Z",
        valid: true,
        from: "x?checksum=sha256%3Adef",
      }),
    );
    const imported = run(dir, ["db-import", "--archive", "db-archive.json", "--db-dir", "empty"]);
    expect([imported.code, (imported.doc as { checksum: string }).checksum]).toEqual([0, "sha256:def"]);
  });

  it("scans offline with an identified database: matches, confidence, stale database and verdicts (REQ-DATA-fdc4b47f, REQ-REL-c4e73e45)", async () => {
    const dir = await bench();
    run(dir, ["generate", "--source", "project", "--run-id", "g"]);
    const db = await freshDb(dir);
    const log = join(dir, "tools.log");
    const result = run(dir, ["scan", "--sbom", "g", "--db-dir", db, "--run-id", "s"], {
      syft: fake("syft"),
      grype: fake("grype"),
      extra: { FAKE_TOOL_LOG: log },
    });
    expect(result.code).toBe(1);
    const s = await read(dir, "s", "scan.json");
    expect([s.kind, s.state, s.verdict, s.database.stale, s.database.checksum]).toEqual([
      "vera-supply-chain-scan",
      "completed",
      "fail",
      false,
      "sha256:abc",
    ]);
    expect(s.sbom.sha256).toBe(
      sha256(await readFile(join(dir, "firmware-quality-results", "g", "sbom.cdx.json"))),
    );
    expect(
      s.matches.map(
        (m: { vulnerability: { id: string }; confidence: string }) => `${m.vulnerability.id}:${m.confidence}`,
      ),
    ).toEqual(["GHSA-8q59-q68h-6hv4:package", "CVE-2018-25032:cpe-triage", "CVE-2021-28139:cpe-triage"]);
    expect(s.matches[0].related).toEqual([{ id: "CVE-2020-14343", urls: [] }]);
    const scanCall = (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { argv: string[]; env: Record<string, string> })
      .find((c) => c.argv[0]?.startsWith("sbom:"));
    const scanFolder = join(dir, "firmware-quality-results", "s");
    expect(scanCall?.argv[0]).toBe(`sbom:${join(scanFolder, "input.cdx.json")}`);
    expect(scanCall?.argv[(scanCall?.argv.indexOf("--file") ?? 0) + 1]).toBe(join(scanFolder, "grype.json"));
    expect(scanCall?.env).toMatchObject({
      GRYPE_DB_AUTO_UPDATE: "false",
      GRYPE_CHECK_FOR_APP_UPDATE: "false",
      GRYPE_DB_VALIDATE_AGE: "false",
      GRYPE_EXTERNAL_SOURCES_ENABLE: "false",
    });
    expect(await readFile(join(dir, "firmware-quality-results", "s", "report.md"), "utf8")).toContain(
      "never proof of exploitability",
    );
    // Nothing vulnerable: pass with a current database, unknown with a stale one.
    await mkdir(join(dir, "clean"));
    await writeFile(join(dir, "clean", "requirements.txt"), "requests==2.32.3\n");
    run(dir, ["generate", "--source", "clean", "--run-id", "c"]);
    expect(run(dir, ["scan", "--sbom", "c", "--db-dir", db, "--run-id", "fresh"]).code).toBe(0);
    await freshDb(dir, 30);
    expect(run(dir, ["scan", "--sbom", "c", "--db-dir", db, "--run-id", "stale"]).code).toBe(3);
    const stale = await read(dir, "stale", "scan.json");
    expect([stale.verdict, stale.database.stale]).toEqual(["unknown", true]);
    expect(
      run(dir, ["scan", "--sbom", "c", "--db-dir", db, "--run-id", "allowed", "--max-db-age", "60"]).code,
    ).toBe(0);
    expect(run(dir, ["report", "--run", "stale"]).code).toBe(3);
  });

  it("compares two SBOMs by component: added, removed, version and licence changes with both hashes", async () => {
    const dir = await bench();
    run(dir, ["generate", "--source", "project", "--run-id", "g"]);
    const cdx = await read(dir, "g", "sbom.cdx.json");
    const changed = structuredClone(cdx);
    changed.components = changed.components.filter((c: Component) => c.name !== "pyyaml");
    const zlib = changed.components.find((c: Component) => c.name === "zlib");
    zlib.version = "1.3.1";
    zlib.purl = "pkg:conan/zlib@1.3.1";
    zlib.licenses = [{ license: { id: "BSD-3-Clause" } }];
    changed.components.push({
      type: "library",
      name: "mbedtls",
      version: "3.6.2",
      purl: "pkg:conan/mbedtls@3.6.2",
    });
    await writeFile(join(dir, "head.cdx.json"), JSON.stringify(changed));
    const result = run(dir, ["compare", "--base", "g", "--head", "head.cdx.json", "--run-id", "cmp"]);
    expect(result.code).toBe(1);
    const c = await read(dir, "cmp", "comparison.json");
    expect(c.added.map((x: { key: string }) => x.key)).toEqual(["pkg:conan/mbedtls"]);
    expect(c.removed.map((x: { key: string }) => x.key)).toEqual(["pkg:pypi/pyyaml"]);
    expect(c.versionChanged).toEqual([{ key: "pkg:conan/zlib", base: ["1.2.11"], head: ["1.3.1"] }]);
    expect(c.licenseChanged).toEqual([{ key: "pkg:conan/zlib", base: ["Zlib"], head: ["BSD-3-Clause"] }]);
    expect(c.head.sha256).toBe(sha256(await readFile(join(dir, "head.cdx.json"))));
    expect(
      run(dir, [
        "compare",
        "--base",
        "g",
        "--head",
        "firmware-quality-results/g/sbom.spdx.json",
        "--run-id",
        "same",
      ]).code,
    ).toBe(0);
    expect(run(dir, ["compare", "--base", "g", "--head", "g", "--run-id", "self"]).code).toBe(0);
  });

  it("leaves an interrupted manifest and no tool process when generate is stopped", async () => {
    const dir = await bench();
    await writeFile(join(dir, "project", "slow.marker"), "");
    const child = spawn(python, ["-I", script, "generate", "--source", "project", "--run-id", "stop"], {
      cwd: dir,
      env: { ...process.env, VERA_PROGRAM_SYFT: fake("syft"), VERA_PROGRAM_GRYPE: fake("grype") },
      detached: !windows,
      stdio: "ignore",
    });
    const pidFile = join(dir, "project", "slow.pid");
    const deadline = Date.now() + 60_000;
    while (!existsSync(pidFile)) {
      if (Date.now() > deadline) throw new Error("syft never started");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const pid = Number(await readFile(pidFile, "utf8"));
    if (windows) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)]);
    else process.kill(-(child.pid as number), "SIGKILL");
    await new Promise((resolve) => child.once("exit", resolve));
    for (let i = 0; i < 50 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    expect(alive(pid)).toBe(false);
    expect((await read(dir, "stop", "manifest.json")).state).toBe("interrupted");
    expect(run(dir, ["report", "--run", "stop"]).code).toBe(3);
    await rm(pidFile);
  }, 120_000);
});

reportSkip(
  !(realSyft && realGrype && realDb),
  "the real Syft and Grype block",
  "set VERA_TEST_SYFT, VERA_TEST_GRYPE and VERA_TEST_GRYPE_DB",
);
describe.skipIf(!(realSyft && realGrype && realDb))("real Syft and Grype (REQ-TEST-a7d7a789)", () => {
  // The database folder lies outside the bench: Bypass path scope, as a user would grant it.
  const tools = (extra: Record<string, string> = {}) => ({
    syft: realSyft,
    grype: realGrype,
    extra: { VERA_PATH_SCOPE: "filesystem", ...extra },
  });

  it("inventories the fixture and matches the right advisories offline, reproducibly, with the network refused", async () => {
    const dir = await bench();
    const offline = {
      HTTPS_PROXY: "http://127.0.0.1:9",
      HTTP_PROXY: "http://127.0.0.1:9",
      https_proxy: "http://127.0.0.1:9",
      http_proxy: "http://127.0.0.1:9",
    };
    expect(
      run(
        dir,
        ["generate", "--source", "project", "--name", "fw", "--version", "1.0.0", "--run-id", "g"],
        tools(offline),
      ).code,
    ).toBe(0);
    const m = await read(dir, "g", "manifest.json");
    expect(m.components.map((c: { purl: string }) => c.purl).sort()).toEqual([
      "pkg:conan/zlib@1.2.11",
      "pkg:generic/espressif/esp-idf@4.4.0",
      "pkg:generic/espressif/led_strip@2.5.3",
      "pkg:generic/example/sensor_driver@6c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d",
      "pkg:pypi/pyyaml@5.3",
    ]);
    expect(m.coverage.binaries.map((b: { path: string }) => b.path)).toEqual(["firmware/app.elf"]);
    expect(run(dir, ["validate", "--sbom", "g"], tools()).code).toBe(0);
    expect(
      run(
        dir,
        ["scan", "--sbom", "g", "--db-dir", realDb as string, "--run-id", "s1", "--max-db-age", "365"],
        tools(offline),
      ).code,
    ).toBe(1);
    const s1 = await read(dir, "s1", "scan.json");
    const pyyaml = s1.matches.find(
      (x: { vulnerability: { id: string } }) => x.vulnerability.id === "GHSA-8q59-q68h-6hv4",
    );
    expect([pyyaml.matchType, pyyaml.confidence, pyyaml.related.map((r: { id: string }) => r.id)]).toEqual([
      "exact-direct-match",
      "package",
      ["CVE-2020-14343"],
    ]);
    const zlib = s1.matches.find(
      (x: { vulnerability: { id: string } }) => x.vulnerability.id === "CVE-2018-25032",
    );
    expect([zlib.matchType, zlib.confidence]).toEqual(["cpe-match", "cpe-triage"]);
    expect(
      s1.matches.some(
        (x: { artifact: { version: string }; matchType: string }) =>
          x.artifact.version === "4.4.0" && x.matchType === "cpe-match",
      ),
    ).toBe(true);
    expect(
      run(
        dir,
        [
          "scan",
          "--sbom",
          "firmware-quality-results/g/sbom.spdx.json",
          "--db-dir",
          realDb as string,
          "--run-id",
          "s2",
          "--max-db-age",
          "365",
        ],
        tools(offline),
      ).code,
    ).toBe(1);
    const s2 = await read(dir, "s2", "scan.json");
    const ids = (s: { matches: { vulnerability: { id: string }; artifact: { version: string } }[] }) =>
      s.matches.map((x) => `${x.artifact.version}:${x.vulnerability.id}`).sort();
    expect(ids(s2)).toEqual(ids(s1));
    expect(
      run(
        dir,
        ["scan", "--sbom", "g", "--db-dir", realDb as string, "--run-id", "s3", "--max-db-age", "365"],
        tools(offline),
      ).code,
    ).toBe(1);
    const s3 = await read(dir, "s3", "scan.json");
    expect(s3.matches).toEqual(s1.matches);
    expect(s2.database.checksum).toBe(s1.database.checksum);
  }, 600_000);
});
