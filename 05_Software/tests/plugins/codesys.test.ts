// The codesys plugin without a real CODESYS. Default tests check the package, the risk rules, and codesys-tool
// against a CODESYS.exe stand-in (tests/support/fake-codesys): a real executable made from pip's distlib launcher and
// a zip, placed in a fake "CODESYS <version>" install, that runs the plugin's fixed adapter script against a fake
// scripting API written from the spec's API description and imports nothing from the plugin. It is offline evidence of
// the adapter's own behaviour only, never proof that a real CODESYS or soft PLC answers this way. The import consumes
// a plcopen.xml that plc-engineering's plc-tool writes in this test. The stand-in needs Windows.
// REQ-DATA-8443e166 REQ-FUNC-f8a6c2c0 REQ-FUNC-508726b2 REQ-FUNC-4b3128f0 REQ-SEC-74d11a3a REQ-FUNC-02bfd2c4
// REQ-FUNC-650e1735 REQ-FUNC-cd2b3c0a REQ-FUNC-3a98e9af REQ-FUNC-7415f5e1 REQ-FUNC-26da324a REQ-SEC-ea583bc0
// REQ-FUNC-e837134a REQ-FUNC-af904396 REQ-REL-2b64df9a REQ-REL-f1af3883 REQ-PLAT-33f4a0b3 REQ-TEST-d85f46c7
// REQ-FUNC-d681d877 REQ-FUNC-a8c1275d REQ-SEC-a1374c9c REQ-REL-c7ef9db7
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const software = fileURLToPath(new URL("../../", import.meta.url));
const pluginFolder = join(software, "plugins", "codesys");
const scripts = join(pluginFolder, "scripts");
const script = join(scripts, "codesys_tool.py");
const adapter = join(scripts, "codesys_scripts", "vera_codesys.py");
const standIn = join(software, "tests", "support", "fake-codesys");
const fixtures = join(software, "tests", "fixtures", "codesys");
const plcExamples = join(software, "plugins", "plc-engineering", "examples");
const plcTool = join(software, "plugins", "plc-engineering", "scripts", "plc_tool.py");
const windows = process.platform === "win32";
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
// biome-ignore lint/suspicious/noExplicitAny: printed JSON documents, checked field by field.
type Json = Record<string, any>;

const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(
    name,
    ["-c", "import sys; assert sys.version_info >= (3, 11); print(sys.executable)"],
    {
      encoding: "utf8",
    },
  );
  if (found.status !== 0) throw new Error(`These tests need Python 3.11+ as ${name}: ${found.stderr}`);
  return found.stdout.trim();
})();
/** pip's distlib console launcher, which turns the stand-in into a real CODESYS.exe. */
const launcher = (() => {
  const found = spawnSync(
    python,
    [
      "-c",
      "import os, pip; print(os.path.join(os.path.dirname(pip.__file__), '_vendor', 'distlib', 't64.exe'))",
    ],
    { encoding: "utf8" },
  );
  const path = found.stdout.trim();
  return found.status === 0 && existsSync(path) ? path : undefined;
})();
const STAND_IN = windows && launcher !== undefined;

const VERSION = "3.5.20.40";
const PROFILE = "CODESYS V3.5 SP20 Patch 4";
const DEVICE = { type: 4096, id: "0000 0004", version: "3.5.20.0" };
const TARGET = {
  alias: "softplc",
  kind: "codesys-runtime",
  gateway: "Gateway-1",
  runtime: "control-win",
  deviceName: "VERA-LAB-PLC",
};
// A placeholder device user of the stand-in runtime, generated for the tests; it is not a credential of anything.
const USER = "vera-test";
const PASSWORD = `pläceholder-ü-${process.pid}`;
const USERS = { [USER]: createHash("sha256").update(PASSWORD).digest("hex") };
const credentialLine = (ref = "lab", password = PASSWORD) =>
  `${JSON.stringify({ format: 1, scope: "codesys", ref, username: USER, password })}\n`;

let base: string;
let exe: string;
let plcopen: string;

beforeAll(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "vera-codesys-base-")));
  if (STAND_IN) {
    exe = join(base, "CODESYS.exe");
    const made = spawnSync(python, [join(standIn, "make_exe.py"), launcher as string, exe], {
      encoding: "utf8",
    });
    expect(made.status, made.stderr).toBe(0);
  }
  // A real plc-engineering output to import: plc-tool design on the plugin's own two-pump example.
  const plc = join(base, "plc");
  await mkdir(join(plc, "plc"), { recursive: true });
  await mkdir(join(plc, "electrical-automation-catalogs"));
  await copyFile(join(plcExamples, "two-pump-request.json"), join(plc, "plc", "two-pump-request.json"));
  await copyFile(join(plcExamples, "two-pump-model.json"), join(plc, "electrical-automation-model.json"));
  await copyFile(
    join(plcExamples, "plc-catalog.json"),
    join(plc, "electrical-automation-catalogs", "cat-plc-example.json"),
  );
  const designed = spawnSync(python, ["-I", plcTool, "design", "--request", "plc/two-pump-request.json"], {
    cwd: plc,
    encoding: "utf8",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" },
  });
  expect(designed.status, designed.stdout + designed.stderr).toBe(0);
  plcopen = join(plc, JSON.parse(designed.stdout).run.path, "plcopen.xml");
  expect(existsSync(plcopen)).toBe(true);
}, 60_000);
afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

interface Bench {
  root: string;
  work: string;
  programFiles: string;
  scenario: string;
  state: string;
  run: (
    args: string[],
    extra?: Record<string, string>,
    input?: string,
  ) => { code: number | null; json: Json; stdout: string };
  calls: () => Json[];
  launches: () => Json[];
  setScenario: (fields: Json) => Promise<void>;
  runtime: () => Json;
}

async function install(
  programFiles: string,
  version = VERSION,
  parts: { exe?: boolean; profiles?: string[]; scripting?: boolean } = {},
) {
  const product = join(programFiles, `CODESYS ${version}`, "CODESYS");
  await mkdir(join(product, "Common"), { recursive: true });
  await mkdir(join(product, "Profiles"));
  for (const profile of parts.profiles ?? [PROFILE])
    await writeFile(join(product, "Profiles", `${profile}.profile.xml`), "<profile/>\n");
  if (parts.scripting ?? true) await mkdir(join(product, "ScriptLib"));
  if ((parts.exe ?? true) && STAND_IN) await copyFile(exe, join(product, "Common", "CODESYS.exe"));
  else if (parts.exe ?? true) await writeFile(join(product, "Common", "CODESYS.exe"), "not a program\n");
}

const roots: string[] = [];
afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

async function bench(options: { installs?: boolean } = {}): Promise<Bench> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vera-codesys-")));
  roots.push(root);
  const programFiles = join(root, "Program Files");
  await mkdir(programFiles);
  if (options.installs ?? true) await install(programFiles);
  const work = join(root, "work");
  await mkdir(join(work, "lab"), { recursive: true });
  await copyFile(join(fixtures, "pump-station.project"), join(work, "pump-station.project"));
  await writeFile(join(work, "lab", "resources.json"), JSON.stringify({ format: 1, resources: [TARGET] }));
  const state = join(root, "runtime.json");
  await writeFile(
    state,
    JSON.stringify({ deviceName: TARGET.deviceName, application: null, state: "none", users: USERS }),
  );
  const scenario = join(root, "scenario.json");
  const setScenario = (fields: Json) =>
    writeFile(scenario, JSON.stringify({ repository: [DEVICE], runtime: state, faults: [], ...fields }));
  await setScenario({});
  const env = (extra: Record<string, string>) => {
    const copy: Record<string, string | undefined> = { ...process.env };
    delete copy.VERA_RUN_CONTROL;
    delete copy.VERA_REGISTRY_SHA256;
    return {
      ...copy,
      PYTHONDONTWRITEBYTECODE: "1",
      PYTHONIOENCODING: "utf-8",
      VERA_CODESYS_PROGRAM_FILES: programFiles,
      VERA_FAKE_CODESYS: scenario,
      CODESYS_REGISTRY: join(work, "lab", "resources.json"),
      CODESYS_ENVIRONMENT: join(work, "codesys", "environment.json"),
      ...extra,
    };
  };
  const run = (args: string[], extra: Record<string, string> = {}, input?: string) => {
    const result = spawnSync(python, ["-I", script, ...args], {
      cwd: work,
      encoding: "utf8",
      env: env(extra),
      ...(input === undefined ? {} : { input }),
    });
    let json: Json = {};
    try {
      json = JSON.parse(result.stdout);
    } catch {
      json = {};
    }
    return { code: result.status, json, stdout: result.stdout + result.stderr };
  };
  const calls = () =>
    existsSync(`${scenario}.calls.jsonl`)
      ? readFileSync(`${scenario}.calls.jsonl`, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as Json)
      : [];
  return {
    root,
    work,
    programFiles,
    scenario,
    state,
    run,
    calls,
    launches: () => calls().filter((entry) => entry.launch),
    setScenario,
    runtime: () => JSON.parse(readFileSync(state, "utf8")),
  };
}
const codes = (json: Json): string[] => (json.errors ?? []).map((error: Json) => error.code);
const effects = (b: Bench): string[] => b.calls().flatMap((entry) => (entry.call ? [entry.call] : []));
const results = (b: Bench) => join(b.work, "electrical-automation-results");
const runs = (b: Bench) => (existsSync(results(b)) ? readdirSync(results(b)) : []);

describe("package", () => {
  it("publishes the official codesys package: Windows only, one helper, settings, a supervised runtime target, skills, help, catalog and pack", async () => {
    const m = manifest();
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(m).toMatchObject({ id: "codesys", platforms: ["windows-x64"], ecosystem: "automation" });
    expect(Object.keys(m.programs)).toEqual(["codesys-tool"]);
    const program = m.programs["codesys-tool"];
    expect(program?.install).toEqual({ script: "scripts/codesys_tool.py" });
    expect(program?.resources).toEqual({
      option: "--target",
      kinds: ["codesys-runtime"],
      grace: 10,
      cleanup: ["release"],
      cleanupTimeout: 30,
    });
    expect(program?.env).toEqual({
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the manifest placeholder, compared literally.
      CODESYS_ENVIRONMENT: "${workbench}/codesys/environment.json",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the manifest placeholder, compared literally.
      CODESYS_REGISTRY: "${workbench}/lab/resources.json",
    });
    expect(Object.keys(m.settings ?? {})).toEqual(["codesys-environment", "device-user", "lab-resources"]);
    expect(program?.credentials).toEqual({ option: "--credential", scope: "codesys" });
    expect(readFileSync(script, "utf8")).toContain("dependencies = []");
    const catalog = parse(readFileSync(join(software, "plugins", "catalog.yaml"), "utf8"));
    expect(catalog.official).toContain("codesys");
    const packs = parse(readFileSync(join(software, "plugins", "packs.yaml"), "utf8"));
    const automation = packs.find((pack: { id: string }) => pack.id === "automation");
    expect(automation.groups).toContainEqual({
      name: "CODESYS engineering and lab runtime (Windows)",
      plugins: ["codesys"],
      default: false,
    });
    expect(await core.checkCatalogSource(join(software, "plugins"))).toEqual([]);
    for (const locale of ["en", "ro", "de", "fr"])
      expect(existsSync(join(pluginFolder, "help", `${locale}.md`)), locale).toBe(true);
    const root = await realpath(await mkdtemp(join(tmpdir(), "vera-codesys-store-")));
    roots.push(root);
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await store.install(pluginFolder);
    const installed = await store.load("codesys");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const names = (await skills.list())
      .filter((skill) => skill.plugin === "codesys")
      .map((skill) => skill.name);
    expect(names.sort()).toEqual(["codesys-engineering", "codesys-runtime"]);
    const engineering = (await skills.read("plugin", "codesys-engineering")).content;
    for (const text of [
      "discover",
      "import-conflict",
      "--replace",
      "object-lost",
      "installation-incomplete",
      "build.json",
    ])
      expect(engineering).toContain(text);
    const runtime = (await skills.read("plugin", "codesys-runtime")).content;
    for (const text of [
      "login",
      "download",
      "application-mismatch",
      "runtime-running",
      "target-identity-mismatch",
    ])
      expect(runtime).toContain(text);
  });

  it("classifies engineering forms as safe, login as device-read and download, start and stop as device-write", () => {
    const m = manifest();
    const risk = (line: string) => {
      const [program, ...args] = line.split(" ");
      return classifyCommand(m.rules ?? [], program as string, args).risk;
    };
    const expected: [string, string][] = [
      ["codesys-tool --version", "safe"],
      ["codesys-tool capabilities", "safe"],
      ["codesys-tool discover", "safe"],
      ["codesys-tool inspect --project p.project", "safe"],
      ["codesys-tool import --project p.project --xml plcopen.xml --replace", "safe"],
      ["codesys-tool export --project p.project", "safe"],
      ["codesys-tool build --project p.project", "safe"],
      ["codesys-tool release --target softplc", "safe"],
      ["codesys-tool login --target softplc --build b", "device-read"],
      ["codesys-tool download --target softplc --build b", "device-write"],
      ["codesys-tool start --target softplc --build b", "device-write"],
      ["codesys-tool stop --target softplc --build b", "device-write"],
      ["codesys-tool test --target softplc --build b --plan p", "device-write"],
    ];
    for (const [line, level] of expected) expect(risk(line), line).toBe(level);
  });

  it("pins the shipped adapter script, offers no script option and carries workspace.py as a byte-identical copy", async () => {
    const b = await bench({ installs: false });
    const caps = b.run(["capabilities"]);
    expect(caps.code).toBe(0);
    expect(caps.json.adapter.scriptSha256).toBe(sha(adapter));
    expect(caps.json.adapter.scriptValid).toBe(true);
    expect(caps.json.adapter.risk).toMatchObject({
      build: "safe",
      login: "device-read",
      download: "device-write",
      test: "device-write",
    });
    for (const args of [
      ["build", "--project", "pump-station.project", "--script", "x.py"],
      ["build", "--project", "pump-station.project", "--scriptargs", "x"],
      ["run-script", "--file", "x.py"],
    ]) {
      const run = b.run(args);
      expect(run.code, args.join(" ")).toBe(2);
      expect(codes(run.json)).toEqual(["arguments"]);
    }
    expect(b.run(["--version"]).stdout.trim()).toMatch(/^codesys-tool \d+\.\d+\.\d+$/);
    const ours = await readFile(join(scripts, "codesys_support", "workspace.py"));
    const shared = await readFile(
      join(software, "plugins", "modbus", "scripts", "modbus_support", "workspace.py"),
    );
    expect(ours.equals(shared)).toBe(true);
    // The stand-in is independent of the adapter: it imports nothing from the plugin.
    const fake = readFileSync(join(standIn, "fake_codesys.py"), "utf8");
    expect(fake).not.toMatch(/codesys_support|codesys_tool/);
  });
});

// Discovery reads the Windows Program Files folder; on another system it finds no install by design.
describe.skipIf(!windows)("discovery and refusals before CODESYS starts", { timeout: 60_000 }, () => {
  it("lists installs with version, profiles and scripting, and selects the pinned or the only one", async () => {
    const b = await bench();
    await install(b.programFiles, "3.5.21.0", {
      profiles: ["CODESYS V3.5 SP21", "CODESYS V3.5 SP21 Patch 1"],
    });
    let run = b.run(["discover"]);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["environment-ambiguous"]);
    expect(
      run.json.installs.map((item: Json) => [item.version, item.profiles, item.scripting, item.supported]),
    ).toEqual([
      ["3.5.21.0", ["CODESYS V3.5 SP21", "CODESYS V3.5 SP21 Patch 1"], true, true],
      [VERSION, [PROFILE], true, true],
    ]);
    await mkdir(join(b.work, "codesys"));
    await writeFile(
      join(b.work, "codesys", "environment.json"),
      JSON.stringify({
        format: 1,
        kind: "vera-codesys-environment",
        version: "3.5.21.0",
        profile: "CODESYS V3.5 SP21 Patch 1",
      }),
    );
    run = b.run(["discover"]);
    expect(run.code).toBe(0);
    expect(run.json.selected).toMatchObject({ version: "3.5.21.0", profile: "CODESYS V3.5 SP21 Patch 1" });
    const single = await bench();
    run = single.run(["discover"]);
    expect(run.code).toBe(0);
    expect(run.json.selected).toMatchObject({
      version: VERSION,
      profile: PROFILE,
      scriptSha256: sha(adapter),
    });
    expect(b.launches()).toEqual([]);
    expect(single.launches()).toEqual([]);
  });

  it("refuses an absent CODESYS, executable, profile or scripting, an old version and a bad pin, with no run folder and no launch", async () => {
    const cases: [string, (b: Bench) => Promise<void>, string][] = [
      ["no install", async () => {}, "codesys-absent"],
      ["no CODESYS.exe", (b) => install(b.programFiles, VERSION, { exe: false }), "executable-missing"],
      ["no profile", (b) => install(b.programFiles, VERSION, { profiles: [] }), "profile-missing"],
      [
        "no ScriptLib",
        (b) => install(b.programFiles, VERSION, { scripting: false }),
        "scripting-unavailable",
      ],
      ["3.5.16", (b) => install(b.programFiles, "3.5.16.0"), "version-unsupported"],
      [
        "pinned version absent",
        async (b) => {
          await install(b.programFiles);
          await mkdir(join(b.work, "codesys"));
          await writeFile(
            join(b.work, "codesys", "environment.json"),
            JSON.stringify({
              format: 1,
              kind: "vera-codesys-environment",
              version: "3.5.19.0",
              profile: PROFILE,
            }),
          );
        },
        "environment-not-found",
      ],
      [
        "pin with an extra field",
        async (b) => {
          await install(b.programFiles);
          await mkdir(join(b.work, "codesys"));
          await writeFile(
            join(b.work, "codesys", "environment.json"),
            JSON.stringify({
              format: 1,
              kind: "vera-codesys-environment",
              version: VERSION,
              profile: PROFILE,
              exe: "C:/x.exe",
            }),
          );
        },
        "environment-format",
      ],
    ];
    for (const [label, prepare, code] of cases) {
      const b = await bench({ installs: false });
      await prepare(b);
      const run = b.run(["build", "--project", "pump-station.project"]);
      expect(run.code, label).toBe(2);
      expect(codes(run.json), label).toEqual([code]);
      expect(runs(b), label).toEqual([]);
      expect(b.launches(), label).toEqual([]);
    }
  });

  it.skipIf(!STAND_IN)("refuses a changed adapter script before starting CODESYS", async () => {
    const b = await bench();
    const copy = join(b.root, "plugin-copy");
    await cp(pluginFolder, copy, { recursive: true });
    const changed = join(copy, "scripts", "codesys_scripts", "vera_codesys.py");
    await writeFile(changed, `${readFileSync(changed, "utf8")}\n# changed\n`);
    const result = spawnSync(
      python,
      ["-I", join(copy, "scripts", "codesys_tool.py"), "inspect", "--project", "pump-station.project"],
      {
        cwd: b.work,
        encoding: "utf8",
        env: {
          ...process.env,
          PYTHONDONTWRITEBYTECODE: "1",
          VERA_CODESYS_PROGRAM_FILES: b.programFiles,
          VERA_FAKE_CODESYS: b.scenario,
        },
      },
    );
    expect(result.status).toBe(2);
    expect(codes(JSON.parse(result.stdout))).toEqual(["script-modified"]);
    expect(b.launches()).toEqual([]);
  });
});

describe.skipIf(!STAND_IN)("engineering through the stand-in", { timeout: 120_000 }, () => {
  let b: Bench;
  beforeEach(async () => {
    b = await bench();
  });

  it("starts CODESYS once with only the profile, --noUI and its own copy of the fixed script, and inspects a copy", async () => {
    const original = sha(join(b.work, "pump-station.project"));
    const run = b.run(["inspect", "--project", "pump-station.project", "--run-id", "i1"]);
    expect(run.code, run.stdout).toBe(0);
    const launches = b.launches();
    expect(launches).toHaveLength(1);
    const argv = launches[0]?.launch.argv as string[];
    expect(argv).toHaveLength(3);
    expect(argv[0]).toBe(`--profile=${PROFILE}`);
    expect(argv[1]).toBe("--noUI");
    expect(argv[2]).toMatch(/^--runscript=.*[\\/]i1[\\/]\.work[\\/]vera_codesys\.py$/);
    expect(launches[0]?.launch.scriptSha256).toBe(sha(adapter));
    expect(run.json.environment).toMatchObject({
      version: VERSION,
      profile: PROFILE,
      scriptSha256: sha(adapter),
    });
    const kinds = Object.fromEntries(run.json.objects.map((item: Json) => [item.name, item.kind]));
    expect(kinds).toMatchObject({
      Device: "device",
      Application: "application",
      PLC_PRG: "pou",
      GVL_Station: "gvl",
    });
    expect(run.json.objects.find((item: Json) => item.name === "PLC_PRG").path).toBe(
      "Device/Plc Logic/Application",
    );
    expect(run.json.devices).toEqual([{ path: "Device", ...DEVICE, available: true }]);
    expect(run.json.libraries.map((item: Json) => item.name)).toContain("Standard, * (System)");
    expect(run.json.applications).toEqual(["Application"]);
    expect(run.json.project).toMatchObject({ path: "pump-station.project", sha256: original });
    expect(sha(join(b.work, "pump-station.project"))).toBe(original);
    const folder = join(results(b), "i1");
    expect(readdirSync(folder).sort()).toEqual(["codesys.log", "project", "report.md", "result.json"]);
    await b.setScenario({ repository: [] });
    const missing = b.run(["inspect", "--project", "pump-station.project"]);
    expect(missing.code).toBe(0);
    expect(missing.json.devices[0].available).toBe(false);
    expect(missing.json.warnings.map((item: Json) => item.code)).toEqual(["device-description-missing"]);
  });

  it("builds a copy with traceable diagnostics and a build record bound by hashes, never going online", async () => {
    const run = b.run(["build", "--project", "pump-station.project", "--run-id", "b1"]);
    expect(run.code, run.stdout).toBe(0);
    const folder = join(results(b), "b1");
    const record = JSON.parse(readFileSync(join(folder, "build.json"), "utf8"));
    expect(record).toMatchObject({ format: 1, kind: "codesys-build", application: "Application" });
    expect(record.projectSha256).toBe(sha(join(folder, record.project)));
    expect(record.bootApplication.sha256).toBe(sha(join(folder, record.bootApplication.path)));
    expect(run.json.bootApplication.sha256).toBe(record.bootApplication.sha256);
    expect(run.json.diagnostics).toEqual([
      { severity: "warning", text: "C0373: unused variable 'spare'", object: "PLC_PRG", position: "12" },
    ]);
    expect(effects(b)).toEqual([
      "projects.open",
      "build",
      "generate_code",
      "save",
      "create_boot_application",
    ]);
    await b.setScenario({ faults: ["build-error"] });
    const failed = b.run(["build", "--project", "pump-station.project", "--run-id", "b2"]);
    expect(failed.code).toBe(1);
    expect(codes(failed.json)).toEqual(["build-errors"]);
    expect(failed.json.diagnosticCounts).toEqual({ error: 1, warning: 1, info: 0 });
    expect(existsSync(join(results(b), "b2", "build.json"))).toBe(false);
  });

  it("refuses to build when a device description is missing, before any build call", async () => {
    await b.setScenario({ repository: [] });
    const run = b.run(["build", "--project", "pump-station.project", "--run-id", "b1"]);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["device-description-missing"]);
    expect(existsSync(join(results(b), "b1", "build.json"))).toBe(false);
    expect(effects(b)).toEqual(["projects.open"]);
  });

  it("imports plc-engineering's PLCopen XML into a copy and keeps every earlier object", async () => {
    await copyFile(plcopen, join(b.work, "plcopen.xml"));
    const before = b.run(["inspect", "--project", "pump-station.project"]).json.objects as Json[];
    const run = b.run([
      "import",
      "--project",
      "pump-station.project",
      "--xml",
      "plcopen.xml",
      "--run-id",
      "m1",
    ]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.imported.length).toBeGreaterThan(3);
    expect(run.json.imported).toEqual(run.json.xml.names);
    // plc-engineering's PLCopen configuration goes to CODESYS in CODESYS's form: its global variables as a global
    // variable list in CODESYS's addData, its task reported for the Task Configuration (the stand-in, like CODESYS
    // 3.5.22.50, rejects a configuration under an application).
    expect(run.json.xml.adapted.globalVars).toEqual(["GVL_Resource"]);
    expect(run.json.imported).toContain("GVL_Resource");
    expect(run.json.xml.adapted.tasks).toEqual([
      {
        name: "MainTask",
        interval: "PT0.01S",
        priority: "1",
        programs: [{ name: "Main", typeName: "PRG_Main" }],
        resource: "Config/Resource",
      },
    ]);
    expect(codes({ errors: run.json.warnings })).toEqual(["task-not-imported"]);
    const sent = readFileSync(join(results(b), "m1", "import.xml"), "utf8");
    expect(sent).not.toContain("<configuration ");
    expect(sent).toContain('name="http://www.3s-software.com/plcopenxml/globalvars"');
    expect(sent).toContain('address="%IX0.0"');
    expect(sha(join(results(b), "m1", "import.xml"))).toBe(run.json.xml.adapted.sha256);
    expect(sha(join(b.work, "plcopen.xml"))).toBe(run.json.xml.sha256);
    expect(run.json.preserved).toBe(before.length);
    expect(run.json.lost).toEqual([]);
    const after = new Set(run.json.objects.map((item: Json) => `${item.path}/${item.name}`));
    for (const item of before) expect(after.has(`${item.path}/${item.name}`), item.name).toBe(true);
    expect(sha(join(b.work, "pump-station.project"))).toBe(run.json.project.sha256);
    expect(run.json.projectCopySha256).not.toBe(run.json.project.sha256);
    await b.setScenario({ faults: ["lose-object"] });
    const lost = b.run(["import", "--project", "pump-station.project", "--xml", "plcopen.xml"]);
    expect(lost.code).toBe(1);
    expect(codes(lost.json)).toEqual(["object-lost"]);
    expect(lost.json.lost).toEqual(["Device/Plc Logic/Application/GVL_Station"]);
  });

  it("refuses an XML with a DOCTYPE before CODESYS starts, and lists vendor data it leaves to CODESYS", async () => {
    const xml = readFileSync(plcopen, "utf8");
    await writeFile(
      join(b.work, "doctype.xml"),
      xml.replace("<project", '<!DOCTYPE project [<!ENTITY x "y">]>\n<project'),
    );
    const run = b.run(["import", "--project", "pump-station.project", "--xml", "doctype.xml"]);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["xml-format"]);
    expect(b.launches()).toEqual([]);
    expect(runs(b)).toEqual([]);
    await writeFile(
      join(b.work, "vendor.xml"),
      xml.replace(
        "</project>",
        '<addData><data name="http://www.3s-software.com/plcopenxml/projectstructure" handleUnknown="discard"/></addData></project>',
      ),
    );
    const vendor = b.run(["import", "--project", "pump-station.project", "--xml", "vendor.xml"]);
    expect(vendor.code, vendor.stdout).toBe(0);
    expect(vendor.json.unmapped).toEqual(["http://www.3s-software.com/plcopenxml/projectstructure"]);
  });

  it("refuses an import whose names exist unless --replace, which replaces exactly those", async () => {
    const xml =
      '<?xml version="1.0" encoding="utf-8"?>\n<project xmlns="http://www.plcopen.org/xml/tc6_0201"><types><dataTypes/><pous>' +
      '<pou name="PLC_PRG" pouType="program"/><pou name="FB_New" pouType="functionBlock"/></pous></types></project>\n';
    await writeFile(join(b.work, "clash.xml"), xml);
    const run = b.run([
      "import",
      "--project",
      "pump-station.project",
      "--xml",
      "clash.xml",
      "--run-id",
      "c1",
    ]);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["import-conflict"]);
    expect(run.json.conflicts).toEqual(["PLC_PRG"]);
    expect(effects(b)).not.toContain("import_xml");
    expect(sha(join(results(b), "c1", "project", "pump-station.project"))).toBe(
      sha(join(b.work, "pump-station.project")),
    );
    const replaced = b.run([
      "import",
      "--project",
      "pump-station.project",
      "--xml",
      "clash.xml",
      "--replace",
    ]);
    expect(replaced.code, replaced.stdout).toBe(0);
    expect(replaced.json.replaced).toEqual(["PLC_PRG"]);
    expect(replaced.json.imported).toEqual(["FB_New"]);
    expect(replaced.json.lost).toEqual([]);
    // preserved: every earlier object still present, the replaced PLC_PRG included (the fixture holds 7).
    expect(replaced.json.preserved).toBe(7);
    expect(replaced.json.objects).toHaveLength(8);
  });

  it("exports a copy to PLCopen XML and lists objects the export left out", async () => {
    const run = b.run(["export", "--project", "pump-station.project", "--run-id", "e1"]);
    expect(run.code, run.stdout).toBe(0);
    expect(readFileSync(join(results(b), "e1", "export.xml"), "utf8")).toContain(
      "http://www.plcopen.org/xml/tc6_0200",
    );
    expect(run.json.exported).toEqual(["GVL_Station", "PLC_PRG"]);
    expect(run.json.notExported).toEqual([]);
    await b.setScenario({ faults: ["export-skip:GVL_Station"] });
    const skipped = b.run(["export", "--project", "pump-station.project"]);
    expect(skipped.code).toBe(0);
    expect(skipped.json.notExported).toEqual(["Device/Plc Logic/Application/GVL_Station"]);
    expect(skipped.json.warnings.map((item: Json) => item.code)).toEqual(["not-exported"]);
  });

  it("refuses an incompatible scripting API and an unfinished CODESYS installation", async () => {
    await b.setScenario({ faults: ["api-missing:system.get_message_objects"] });
    let run = b.run(["build", "--project", "pump-station.project"]);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["api-incompatible"]);
    expect(run.json.errors[0].message).toContain("system.get_message_objects");
    expect(effects(b)).toEqual([]);
    await b.setScenario({ faults: ["incomplete-install"] });
    const count = b.launches().length;
    run = b.run(["inspect", "--project", "pump-station.project"]);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["installation-incomplete"]);
    expect(b.launches().length - count).toBe(1);
  });
});

describe.skipIf(!STAND_IN)("runtime operations on the stand-in soft PLC", { timeout: 120_000 }, () => {
  let b: Bench;
  let build: string;
  let crc: string;
  beforeEach(async () => {
    b = await bench();
    const built = b.run(["build", "--project", "pump-station.project", "--run-id", "b1"]);
    expect(built.code, built.stdout).toBe(0);
    build = "electrical-automation-results/b1";
    crc = readFileSync(join(b.work, build, "build", "application.crc")).toString("hex");
    const record = JSON.parse(readFileSync(join(b.work, build, "build.json"), "utf8"));
    expect(record.bootApplication.crc.sha256).toBe(sha(join(b.work, build, "build", "application.crc")));
  });
  const online = (operation: string, extra: string[] = [], input: string | null = credentialLine()) =>
    b.run(
      [
        operation,
        "--target",
        "softplc",
        "--build",
        build,
        ...(input === null ? [] : ["--credential", "lab"]),
        ...extra,
      ],
      {},
      input ?? undefined,
    );
  const launchesSince = (count: number) => b.launches().length - count;

  it("keeps login, download, start and stop separate, each one launch, bound to the scanned device and the build's boot CRC", async () => {
    let count = b.launches().length;
    let run = online("login");
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.runtime).toMatchObject({
      deviceName: "VERA-LAB-PLC",
      typeName: "CODESYS Control Win V3 x64",
      address: "030D.1000.2DDC.7F00.0001",
      bootCrc: null,
      matchesBuild: false,
    });
    expect(run.json.lifecycle.physical).toBe("unchanged");
    expect(launchesSince(count)).toBe(1);
    count = b.launches().length;
    run = online("start");
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["application-mismatch"]);
    expect(run.json.lifecycle.physical).toBe("unchanged");
    expect(effects(b)).not.toContain("start");
    expect(effects(b)).not.toContain("download");
    expect(launchesSince(count)).toBe(1);
    run = online("download");
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.runtime).toMatchObject({ applicationState: "stop", bootCrc: crc, matchesBuild: true });
    expect(run.json.lifecycle.physical).toBe("confirmed");
    expect(b.runtime()).toMatchObject({ state: "stop", application: { crc } });
    expect(effects(b).filter((call) => call === "start")).toEqual([]);
    run = online("login");
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.runtime).toMatchObject({ applicationState: "stop", matchesBuild: true });
    run = online("start");
    expect(run.code, run.stdout).toBe(0);
    expect(b.runtime().state).toBe("run");
    run = online("download");
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["runtime-running"]);
    run = online("stop");
    expect(run.code, run.stdout).toBe(0);
    expect(b.runtime().state).toBe("stop");
    expect(effects(b).filter((call) => call === "download")).toHaveLength(1);
    expect(effects(b)).not.toContain("add_new_gateway");
    expect(effects(b)).not.toContain("remove_gateway");
  });

  it("hands the stored device user to CODESYS only for the run and never writes the password anywhere", async () => {
    const run = online("login");
    expect(run.code, run.stdout).toBe(0);
    expect(b.calls().filter((entry) => entry.call === "set_specific_credentials")).toEqual([
      { call: "set_specific_credentials", user: USER },
    ]);
    expect(run.json.credential).toEqual({ ref: "lab" });
    const folder = join(results(b), run.json.runId);
    for (const file of readdirSync(folder))
      if (file !== "project") expect(readFileSync(join(folder, file), "utf8"), file).not.toContain(PASSWORD);
    expect(run.stdout).not.toContain(PASSWORD);
    expect(readFileSync(`${b.scenario}.calls.jsonl`, "utf8")).not.toContain(PASSWORD);
    expect(existsSync(join(folder, ".work"))).toBe(false);
  });

  it("refuses a runtime with user management when the call has no or a wrong device user, after one launch", async () => {
    for (const [label, input] of [
      ["none", null],
      ["wrong password", credentialLine("lab", "not-the-password")],
    ] as const) {
      const count = b.launches().length;
      const run = online("login", [], input);
      expect(run.code, label).toBe(2);
      expect(codes(run.json), label).toEqual(["access-denied"]);
      expect(launchesSince(count), label).toBe(1);
    }
    let count = b.launches().length;
    let run = online("login", [], credentialLine("other"));
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["credential-mismatch"]);
    expect(launchesSince(count)).toBe(0);
    run = online("login", [], "not json\n");
    expect(codes(run.json)).toEqual(["credential-missing"]);
    // A device user in codesys-tool's own environment never replaces --credential.
    count = b.launches().length;
    run = b.run(["login", "--target", "softplc", "--build", build], {
      VERA_CODESYS_DEVICE_USER: USER,
      VERA_CODESYS_DEVICE_PASSWORD: PASSWORD,
    });
    expect(codes(run.json)).toEqual(["access-denied"]);
    expect(launchesSince(count)).toBe(1);
  });

  it("refuses a changed build, a device the scan does not report, another kind and an unknown gateway before connecting", async () => {
    const copy = join(b.work, build, "project", "pump-station.project");
    const saved = readFileSync(copy, "utf8");
    await writeFile(copy, `${saved} `);
    let count = b.launches().length;
    let run = online("download");
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["build-changed"]);
    expect(launchesSince(count)).toBe(0);
    await writeFile(copy, saved);
    await writeFile(
      b.state,
      JSON.stringify({ deviceName: "OTHER-PLC", application: null, state: "none", users: USERS }),
    );
    count = b.launches().length;
    run = online("download");
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["target-identity-mismatch"]);
    expect(effects(b)).not.toContain("device.connect");
    expect(effects(b)).not.toContain("login");
    expect(launchesSince(count)).toBe(1);
    await writeFile(
      b.state,
      JSON.stringify({
        deviceName: "VERA-LAB-PLC",
        typeName: "CODESYS Control for Linux SL",
        application: null,
        state: "none",
        users: USERS,
      }),
    );
    run = online("login");
    expect(codes(run.json)).toEqual(["target-identity-mismatch"]);
    await writeFile(
      b.state,
      JSON.stringify({ deviceName: "VERA-LAB-PLC", application: null, state: "none", users: USERS }),
    );
    await b.setScenario({ faults: ["duplicate-device"] });
    run = online("login");
    expect(codes(run.json)).toEqual(["target-identity-mismatch"]);
    expect(run.json.errors[0].message).toContain("2 devices");
    await b.setScenario({});
    expect(effects(b)).not.toContain("device.connect");
    await writeFile(
      join(b.work, "lab", "resources.json"),
      JSON.stringify({
        format: 1,
        resources: [{ alias: "softplc", kind: "opcua-server", endpoint: "opc.tcp://plc.local" }],
      }),
    );
    run = online("login");
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["target-unknown"]);
    await writeFile(
      join(b.work, "lab", "resources.json"),
      JSON.stringify({ format: 1, resources: [{ ...TARGET, gateway: "Gateway-9" }] }),
    );
    run = online("login");
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["gateway-unknown"]);
    expect(run.json.errors[0].message).toContain("Communication Settings");
    expect(effects(b)).not.toContain("add_new_gateway");
    expect(effects(b)).not.toContain("device.connect");
  });

  it("reports a missing licence, denied access and an unavailable runtime after one launch, without retry", async () => {
    for (const [fault, code, exit] of [
      ["licence-missing", "licence-missing", 2],
      ["access-denied", "access-denied", 2],
      ["runtime-unavailable", "runtime-unavailable", 3],
    ] as const) {
      for (const operation of ["login", "download"]) {
        await b.setScenario({ faults: [fault] });
        const before = JSON.stringify(b.runtime());
        const count = b.launches().length;
        const run = online(operation);
        expect(run.code, `${fault} ${operation}`).toBe(exit);
        expect(codes(run.json), `${fault} ${operation}`).toEqual([code]);
        expect(launchesSince(count), `${fault} ${operation}`).toBe(1);
        expect(JSON.stringify(b.runtime())).toBe(before);
      }
    }
  });

  it("reports a failed network scan as an unavailable runtime that was never touched, not as a script error", async () => {
    for (const operation of ["login", "download"]) {
      await b.setScenario({ faults: ["scan-error"] });
      const before = JSON.stringify(b.runtime());
      const run = online(operation);
      expect(run.code, operation).toBe(3);
      expect(codes(run.json), operation).toEqual(["runtime-unavailable"]);
      expect(run.json.errors[0].message).toContain("could not scan the network");
      expect(run.json.lifecycle.physical, operation).toBe("unchanged");
      expect(effects(b)).not.toContain("device.connect");
      expect(JSON.stringify(b.runtime())).toBe(before);
    }
  });

  it("reports a download that failed after it began as a failure with the runtime state unknown, never as refused", async () => {
    await b.setScenario({ faults: ["download-error"] });
    const count = b.launches().length;
    const run = online("download");
    expect(run.code).toBe(1);
    expect(codes(run.json)).toEqual(["access-denied"]);
    expect(run.json.lifecycle.physical).toBe("unknown");
    expect(effects(b)).toContain("download-started");
    expect(launchesSince(count)).toBe(1);
  });

  it("ends a first connection that waits on the CODESYS GUI at its deadline with the setup hint", async () => {
    await b.setScenario({ faults: ["first-connection"] });
    const run = online("login", ["--timeout", "10"]);
    expect(run.code).toBe(3);
    expect(codes(run.json)).toEqual(["timeout"]);
    expect(run.json.errors[0].message).toContain("trust the certificate and create the device user");
    expect(b.launches()).toHaveLength(2);
  });

  it("refuses without a gateway, an incompatible online API, and records release as unknown without starting anything", async () => {
    await b.setScenario({ faults: ["no-gateway"] });
    let run = online("login");
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["gateway-unknown"]);
    await b.setScenario({ faults: ["api-missing:online.create_online_device"] });
    run = online("login");
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["api-incompatible"]);
    expect(run.json.errors[0].message).toContain("online.create_online_device");
    const count = b.launches().length;
    const release = b.run(["release", "--target", "softplc"]);
    expect(release.code).toBe(0);
    expect(release.json.lifecycle.physical).toBe("unknown");
    expect(launchesSince(count)).toBe(0);
  });
});

describe.skipIf(!STAND_IN)("stop and timeout", { timeout: 120_000 }, () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  it("kills CODESYS's process tree on VERA's stop request, never starts it again and leaves the run folder removable", async () => {
    const b = await bench();
    const built = b.run(["build", "--project", "pump-station.project", "--run-id", "b1"]);
    expect(built.code).toBe(0);
    await b.setScenario({ faults: ["hang"] });
    const control = join(b.root, "control");
    await mkdir(control);
    const env: Record<string, string | undefined> = {
      ...process.env,
      PYTHONDONTWRITEBYTECODE: "1",
      VERA_CODESYS_PROGRAM_FILES: b.programFiles,
      VERA_FAKE_CODESYS: b.scenario,
      CODESYS_REGISTRY: join(b.work, "lab", "resources.json"),
      VERA_RUN_CONTROL: control,
    };
    const child = spawn(
      python,
      [
        "-I",
        script,
        "download",
        "--target",
        "softplc",
        "--build",
        "electrical-automation-results/b1",
        "--credential",
        "lab",
        "--run-id",
        "d1",
      ],
      { cwd: b.work, env },
    );
    child.stdin.end(credentialLine());
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    const exited = new Promise<number | null>((done) => child.on("close", done));
    const started = Date.now();
    while (b.launches().length < 2 && Date.now() - started < 30_000) await sleep(100);
    const pid = b.launches()[1]?.launch.pid as number;
    expect(alive(pid)).toBe(true);
    await writeFile(join(control, "stop"), "");
    expect(await exited).toBe(3);
    const json = JSON.parse(stdout);
    expect(codes(json)).toEqual(["stopped"]);
    expect(json.lifecycle).toMatchObject({ physical: "unknown", stopRequested: true });
    expect(JSON.parse(readFileSync(join(control, "state.json"), "utf8"))).toMatchObject({
      phase: "released",
      physical: "unknown",
    });
    expect(alive(pid)).toBe(false);
    await sleep(500);
    expect(b.launches()).toHaveLength(2);
    await rm(join(results(b), "d1"), { recursive: true });
    expect(existsSync(join(results(b), "d1"))).toBe(false);
  });

  it("ends a build that passes its --timeout as incomplete with no process left", async () => {
    const b = await bench();
    await b.setScenario({ faults: ["hang"] });
    const run = b.run(["build", "--project", "pump-station.project", "--timeout", "10", "--run-id", "t1"]);
    expect(run.code).toBe(3);
    expect(codes(run.json)).toEqual(["timeout"]);
    const pid = b.launches()[0]?.launch.pid as number;
    expect(alive(pid)).toBe(false);
    expect(b.launches()).toHaveLength(1);
    expect(existsSync(join(results(b), "t1", ".work"))).toBe(false);
    await rm(join(results(b), "t1"), { recursive: true });
  });
});

// codesys-tool test runs a plc-testing prepared plan on the stand-in soft PLC. The stand-in's `rules` stand in for the
// PLC program; the verdict comes from plc-testing's own plc-test-tool evaluate. REQ-FUNC-a8c1275d REQ-SEC-a1374c9c
// REQ-REL-c7ef9db7 REQ-FUNC-634190e1
const plcTestTool = join(software, "plugins", "plc-testing", "scripts", "plc_test_tool.py");
const GVL = "GVL_Resource";
const RULES = [
  {
    when: { [`${GVL}.Auto_Mode`]: "TRUE", [`${GVL}.Tank_Level_Raw`]: "23501" },
    values: { [`${GVL}.P1_Cmd`]: "TRUE" },
  },
  { when: { [`${GVL}.P1_Running`]: "TRUE" }, values: { [`${GVL}.Pump1_Status.Running`]: "TRUE" } },
];
const TEST_PLAN = {
  format: 1,
  kind: "vera-plc-test-plan",
  name: "Two pumps on the stand-in soft PLC",
  cycle: 10,
  scenarios: [
    {
      id: "auto-start",
      title: "The duty pump starts at high level and confirms running",
      requirements: ["R-01"],
      steps: [
        { set: { Auto_Mode: true, Tank_Level_Raw: 23501 } },
        { expect: { P1_Cmd: true }, within: 500 },
        { set: { P1_Running: true } },
        { wait: 100 },
        { expect: { "Pump1_Status.Running": true, P2_Cmd: false }, hold: 200 },
      ],
    },
    {
      id: "restart",
      title: "A cold restart keeps the field inputs and clears the commands",
      requirements: ["R-03"],
      steps: [
        { set: { Auto_Mode: true, Tank_Level_Raw: 23501 } },
        { restart: "cold" },
        { expect: { Auto_Mode: false, Tank_Level_Raw: 23501 } },
      ],
    },
  ],
};

describe.skipIf(!STAND_IN)("plc-testing plans on the stand-in soft PLC", { timeout: 180_000 }, () => {
  let b: Bench;
  const build = "electrical-automation-results/b1";
  const tool = (args: string[]) => {
    const result = spawnSync(python, ["-I", plcTestTool, ...args], {
      cwd: b.work,
      encoding: "utf8",
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" },
    });
    return {
      code: result.status,
      json: JSON.parse(result.stdout || "{}") as Json,
      stdout: result.stdout + result.stderr,
    };
  };
  const prepare = async (plan: Json, runId: string) => {
    await writeFile(join(b.work, "plc-tests", `${runId}.json`), JSON.stringify(plan));
    const run = tool([
      "prepare",
      "--plan",
      `plc-tests/${runId}.json`,
      "--application",
      "electrical-automation-results/app",
      "--run-id",
      runId,
    ]);
    expect(run.code, run.stdout).toBe(0);
    return `electrical-automation-results/${runId}`;
  };
  const registry = (injection: boolean) =>
    writeFile(
      join(b.work, "lab", "resources.json"),
      JSON.stringify({
        format: 1,
        resources: [{ ...TARGET, ...(injection ? { injection: "simulated-io" } : {}) }],
      }),
    );
  const rules = async (list: Json[]) => {
    const state = b.runtime();
    state.rules = list;
    await writeFile(b.state, JSON.stringify(state));
  };
  const test = (plan: string, extra: string[] = []) =>
    b.run(
      ["test", "--target", "softplc", "--build", build, "--plan", plan, "--credential", "lab", ...extra],
      {},
      credentialLine(),
    );

  beforeEach(async () => {
    b = await bench();
    await registry(true);
    await mkdir(join(b.work, "plc"));
    await mkdir(join(b.work, "plc-tests"));
    await mkdir(join(b.work, "electrical-automation-catalogs"));
    await copyFile(join(plcExamples, "two-pump-request.json"), join(b.work, "plc", "two-pump-request.json"));
    await copyFile(
      join(plcExamples, "two-pump-model.json"),
      join(b.work, "electrical-automation-model.json"),
    );
    await copyFile(
      join(plcExamples, "plc-catalog.json"),
      join(b.work, "electrical-automation-catalogs", "cat-plc-example.json"),
    );
    const designed = spawnSync(
      python,
      ["-I", plcTool, "design", "--request", "plc/two-pump-request.json", "--run-id", "app"],
      {
        cwd: b.work,
        encoding: "utf8",
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" },
      },
    );
    expect(designed.status, designed.stdout).toBe(0);
    const built = b.run(["build", "--project", "pump-station.project", "--run-id", "b1"]);
    expect(built.code, built.stdout).toBe(0);
    const downloaded = b.run(
      ["download", "--target", "softplc", "--build", build, "--credential", "lab"],
      {},
      credentialLine(),
    );
    expect(downloaded.code, downloaded.stdout).toBe(0);
  });

  it("runs the prepared plan with one launch, cold reset per scenario, writes only stimulus inputs and never forces", async () => {
    const prepared = await prepare(TEST_PLAN, "prepared");
    await rules(RULES);
    const count = b.launches().length;
    const run = test(prepared, ["--run-id", "t1"]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json).toMatchObject({
      operation: "test",
      status: "executed",
      observationsStatus: "completed",
    });
    expect(run.json.lifecycle.physical).toBe("confirmed");
    expect(b.launches().length - count).toBe(1);
    const observations = JSON.parse(
      readFileSync(join(b.work, "electrical-automation-results", "t1", "observations.json"), "utf8"),
    );
    expect(observations).toMatchObject({
      kind: "plc-test-observations",
      status: "completed",
      backend: { name: "codesys", timeModel: "runtime-wall-clock" },
      prepared: { sha256: sha(join(b.work, prepared, "prepared-plan.json")) },
    });
    expect(observations.backend.statement).toContain("not the PLC task clock");
    expect(observations.backend.build).toMatchObject({
      path: build,
      bootApplicationSha256: sha(join(b.work, build, "build", "application.app")),
    });
    const steps = observations.scenarios[0].steps as Json[];
    const [, , , wait = {}, hold = {}] = steps;
    expect(wait.runtimeMs).toBeGreaterThanOrEqual(100);
    expect(hold.samples.length).toBeGreaterThan(1);
    for (const sample of hold.samples) {
      expect(sample.simulatedMs).toBeNull();
      expect(sample.values).toEqual({ "Pump1_Status.Running": true, P2_Cmd: false });
    }
    const calls = b.calls().filter((entry) => entry.call);
    const written = [
      ...new Set(
        calls.filter((entry) => entry.call === "set_prepared_value").map((entry) => entry.expression),
      ),
    ];
    expect(written.sort()).toEqual([`${GVL}.Auto_Mode`, `${GVL}.P1_Running`, `${GVL}.Tank_Level_Raw`]);
    expect(calls.filter((entry) => entry.call === "reset").map((entry) => entry.option)).toEqual([
      "Cold",
      "Cold",
      "Cold",
    ]);
    expect(effects(b)).not.toContain("force_prepared_values");
    expect(effects(b)).toContain("write_prepared_values");
    // After the restart the field input Tank_Level_Raw is written again; the %M command Auto_Mode is not.
    const lastWrite = calls.filter((entry) => entry.call === "write_prepared_values").at(-1);
    expect(lastWrite?.values).toEqual({ [`${GVL}.Tank_Level_Raw`]: "23501" });
    const evaluated = tool([
      "evaluate",
      "--prepared",
      prepared,
      "--observations",
      "electrical-automation-results/t1/observations.json",
      "--run-id",
      "e1",
    ]);
    expect(evaluated.code, evaluated.stdout).toBe(0);
    expect(evaluated.json).toMatchObject({ status: "pass", counts: { passed: 2 } });
    const junit = readFileSync(join(b.work, "electrical-automation-results", "e1", "junit.xml"), "utf8");
    expect(junit).toContain('classname="plc-testing.codesys"');
    expect(junit).toContain('<property name="timeModel" value="runtime-wall-clock" />');
  });

  it("follows the sample timestamps for within and hold on a runtime that answers after a delay", async () => {
    const slow = structuredClone(TEST_PLAN) as Json;
    slow.scenarios[0].steps[1].within = 60;
    slow.scenarios[0].steps[4].hold = 215;
    const prepared = await prepare(slow, "prepared-slow");
    await rules(RULES);
    await b.setScenario({ faults: ["read-latency:30"] });
    const run = test(prepared, ["--run-id", "t3"]);
    expect(run.code, run.stdout).toBe(0);
    const observations = JSON.parse(
      readFileSync(join(b.work, "electrical-automation-results", "t3", "observations.json"), "utf8"),
    );
    const samples = observations.scenarios[0].steps[4].samples as Json[];
    expect(samples.at(-1)?.measuredMs - (samples[0]?.measuredMs ?? 0)).toBeGreaterThanOrEqual(215);
    const evaluated = tool([
      "evaluate",
      "--prepared",
      prepared,
      "--observations",
      "electrical-automation-results/t3/observations.json",
    ]);
    expect(evaluated.code, evaluated.stdout).toBe(0);
  });

  it("records a runtime that does not do what the plan expects, and evaluate fails it", async () => {
    const prepared = await prepare(TEST_PLAN, "prepared");
    await rules([]);
    const run = test(prepared, ["--run-id", "t2"]);
    expect(run.code, run.stdout).toBe(0);
    const evaluated = tool([
      "evaluate",
      "--prepared",
      prepared,
      "--observations",
      "electrical-automation-results/t2/observations.json",
    ]);
    expect(evaluated.code).toBe(1);
    expect(evaluated.json.failing[0]).toMatchObject({
      id: "auto-start",
      failure: { tag: "P1_Cmd", expected: { equals: true }, observed: false },
    });
    expect(evaluated.json.counts).toMatchObject({ failed: 1, passed: 1 });
  });

  it("refuses a target not declared for injection and a plan that writes an output, before CODESYS starts", async () => {
    const prepared = await prepare(TEST_PLAN, "prepared");
    await registry(false);
    const count = b.launches().length;
    let run = test(prepared);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["injection-not-reserved"]);
    await registry(true);
    const file = join(b.work, prepared, "prepared-plan.json");
    const document = JSON.parse(readFileSync(file, "utf8"));
    document.scenarios[0].steps[0].values.P1_Cmd = true;
    // The labels inside the prepared plan claim an input; the application's plc-tags.json decides.
    document.tags.P1_Cmd = { type: "BOOL", class: "DI", address: "%IX0.0", stimulus: true };
    await writeFile(file, JSON.stringify(document));
    run = test(prepared);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["output-write"]);
    // An application changed after prepare is stale for codesys-tool too.
    const fresh = await prepare(TEST_PLAN, "prepared-2");
    const main = join(b.work, "electrical-automation-results", "app", "program", "prg_main.st");
    await writeFile(main, readFileSync(main, "utf8").replace("Limit := 90.0", "Limit := 95.0"));
    run = test(fresh);
    expect(run.code).toBe(2);
    expect(codes(run.json)).toEqual(["plan-stale"]);
    expect(b.launches().length - count).toBe(0);
    expect(effects(b)).not.toContain("set_prepared_value");
    // plc-test-tool refuses the edited prepared plan as stale as well.
    expect(tool(["evaluate", "--prepared", prepared, "--observations", "x.json"]).json.errors[0].code).toBe(
      "plan-stale",
    );
  });

  it("keeps the observed progress when VERA stops the test or its deadline passes, and evaluate reports it incomplete", async () => {
    const long: Json = structuredClone(TEST_PLAN);
    long.scenarios[0].steps.splice(3, 1, { wait: 60_000 });
    const prepared = await prepare(long, "prepared-long");
    await rules(RULES);
    const control = join(b.root, "control");
    await mkdir(control);
    const env: Record<string, string | undefined> = {
      ...process.env,
      PYTHONDONTWRITEBYTECODE: "1",
      VERA_CODESYS_PROGRAM_FILES: b.programFiles,
      VERA_FAKE_CODESYS: b.scenario,
      CODESYS_REGISTRY: join(b.work, "lab", "resources.json"),
      VERA_RUN_CONTROL: control,
    };
    const child = spawn(
      python,
      [
        "-I",
        script,
        "test",
        "--target",
        "softplc",
        "--build",
        build,
        "--plan",
        prepared,
        "--credential",
        "lab",
        "--run-id",
        "s1",
      ],
      { cwd: b.work, env },
    );
    child.stdin.end(credentialLine());
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    const exited = new Promise<number | null>((done) => child.on("close", done));
    const progress = join(b.work, "electrical-automation-results", "s1", "progress.jsonl");
    const started = Date.now();
    while (
      !(existsSync(progress) && readFileSync(progress, "utf8").includes('"index": 2')) &&
      Date.now() - started < 60_000
    )
      await sleep(100);
    await writeFile(join(control, "stop"), "");
    expect(await exited).toBe(3);
    const json = JSON.parse(stdout);
    expect(codes(json)).toEqual(["stopped"]);
    expect(json.lifecycle).toMatchObject({ physical: "unknown", stopRequested: true });
    const pid = b.launches().at(-1)?.launch.pid as number;
    let gone = false;
    try {
      process.kill(pid, 0);
    } catch {
      gone = true;
    }
    expect(gone, "no CODESYS process left").toBe(true);
    const observations = JSON.parse(
      readFileSync(join(b.work, "electrical-automation-results", "s1", "observations.json"), "utf8"),
    );
    expect(observations.status).toBe("stopped");
    expect(observations.scenarios[0]).toMatchObject({
      id: "auto-start",
      status: "aborted",
      error: { code: "stopped" },
    });
    expect(observations.scenarios[0].steps.map((step: Json) => step.index)).toEqual([0, 1, 2]);
    expect(observations.scenarios[1]).toMatchObject({ id: "restart", status: "not-started" });
    const evaluated = tool([
      "evaluate",
      "--prepared",
      prepared,
      "--observations",
      "electrical-automation-results/s1/observations.json",
      "--run-id",
      "e3",
    ]);
    expect(evaluated.code).toBe(3);
    expect(evaluated.json.counts).toEqual({ passed: 0, failed: 0, skipped: 0, incomplete: 2 });
    expect(readFileSync(join(b.work, "electrical-automation-results", "e3", "junit.xml"), "utf8")).toContain(
      '<error type="incomplete"',
    );

    const timed = test(prepared, ["--run-id", "s2", "--timeout", "10"]);
    expect(timed.code).toBe(3);
    expect(codes(timed.json)).toEqual(["timeout"]);
    const timedOut = JSON.parse(
      readFileSync(join(b.work, "electrical-automation-results", "s2", "observations.json"), "utf8"),
    );
    expect(timedOut.status).toBe("timeout");
    expect(timedOut.scenarios[0].status).toBe("aborted");
  });
});

// VERA_TEST_CODESYS_PROJECT names a real CODESYS project (a Control Win V3 x64 device, a task and PLC_PRG) for the
// installed CODESYS under Program Files: discover, inspect, build, export and import of plc-engineering's plcopen.xml
// then run on the real tool. Nothing goes online.
const realProject =
  process.env.VERA_TEST_CODESYS_PROJECT && existsSync(process.env.VERA_TEST_CODESYS_PROJECT)
    ? process.env.VERA_TEST_CODESYS_PROJECT
    : undefined;
describe.skipIf(!windows || realProject === undefined)("a real CODESYS install", { timeout: 900_000 }, () => {
  it("inspects, builds, exports and imports into copies of a real project, keeping every earlier object", async () => {
    const work = await realpath(await mkdtemp(join(tmpdir(), "vera-codesys-real-")));
    roots.push(work);
    await copyFile(realProject as string, join(work, "real.project"));
    await copyFile(plcopen, join(work, "plcopen.xml"));
    // The environment VERA's runner gives a program: its allow-list only, no ProgramFiles or ProgramData.
    const allowed = [
      "SystemRoot",
      "USERPROFILE",
      "APPDATA",
      "LOCALAPPDATA",
      "TEMP",
      "TMP",
      "PATH",
      "PATHEXT",
    ];
    const reduced: Record<string, string> = { PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" };
    for (const [name, value] of Object.entries(process.env))
      if (value !== undefined && allowed.some((item) => item.toUpperCase() === name.toUpperCase()))
        reduced[name] = value;
    const run = (args: string[]) => {
      const result = spawnSync(python, ["-I", script, ...args], {
        cwd: work,
        encoding: "utf8",
        env: reduced,
      });
      return { code: result.status, json: JSON.parse(result.stdout) as Json };
    };
    const original = sha(join(work, "real.project"));
    expect(run(["discover"]).code).toBe(0);
    const inspected = run(["inspect", "--project", "real.project"]);
    expect(inspected.code).toBe(0);
    expect(inspected.json.devices[0].available).toBe(true);
    const built = run(["build", "--project", "real.project", "--run-id", "real-build"]);
    expect(built.code).toBe(0);
    const record = JSON.parse(
      readFileSync(join(work, "electrical-automation-results", "real-build", "build.json"), "utf8"),
    );
    expect(record.bootApplication.sha256).toBe(built.json.bootApplication.sha256);
    const exported = run(["export", "--project", "real.project"]);
    expect(exported.code).toBe(0);
    expect(exported.json.notExported).toEqual([]);
    const imported = run([
      "import",
      "--project",
      "real.project",
      "--xml",
      "plcopen.xml",
      "--run-id",
      "real-import",
    ]);
    // The configuration goes in CODESYS's form: POUs, data types and GVL_Resource import, the task is reported.
    expect(imported.code, JSON.stringify(imported.json.errors)).toBe(0);
    expect(imported.json.lost).toEqual([]);
    // CODESYS adds data types before POUs; every name of the file is imported once.
    expect([...imported.json.imported].sort()).toEqual([...imported.json.xml.names].sort());
    expect(imported.json.imported).toContain("GVL_Resource");
    expect(codes({ errors: imported.json.warnings })).toEqual(["task-not-imported"]);
    // The imported program compiles: build the imported copy.
    await copyFile(
      join(work, "electrical-automation-results", "real-import", "project", "real.project"),
      join(work, "imported.project"),
    );
    const rebuilt = run(["build", "--project", "imported.project"]);
    expect(rebuilt.code, JSON.stringify(rebuilt.json.errors)).toBe(0);
    expect(sha(join(work, "real.project"))).toBe(original);
  });
});

// The real runtime: VERA_TEST_CODESYS_PROJECT as above, a CODESYS Control Win V3 runtime reachable through the CODESYS
// gateway named Gateway-1, its device name in VERA_TEST_CODESYS_DEVICE, and a device user the user created in CODESYS,
// given only to this test as VERA_TEST_CODESYS_USER and VERA_TEST_CODESYS_PASSWORD. It builds, logs in, downloads,
// starts, reads the running state, stops and leaves the application stopped. Skipped unless all are set.
const realRuntime =
  realProject !== undefined &&
  process.env.VERA_TEST_CODESYS_DEVICE &&
  process.env.VERA_TEST_CODESYS_USER &&
  process.env.VERA_TEST_CODESYS_PASSWORD
    ? {
        device: process.env.VERA_TEST_CODESYS_DEVICE,
        user: process.env.VERA_TEST_CODESYS_USER,
        password: process.env.VERA_TEST_CODESYS_PASSWORD,
      }
    : undefined;
describe.skipIf(!windows || realRuntime === undefined)(
  "a real CODESYS Control Win runtime",
  { timeout: 1_800_000 },
  () => {
    it("builds, logs in, downloads, starts, runs, stops and logs out as separate calls bound to the boot CRC", async () => {
      const work = await realpath(await mkdtemp(join(tmpdir(), "vera-codesys-runtime-")));
      roots.push(work);
      await copyFile(realProject as string, join(work, "real.project"));
      await mkdir(join(work, "lab"));
      await writeFile(
        join(work, "lab", "resources.json"),
        JSON.stringify({
          format: 1,
          resources: [{ ...TARGET, deviceName: (realRuntime as { device: string }).device }],
        }),
      );
      const env: Record<string, string | undefined> = {
        ...process.env,
        PYTHONDONTWRITEBYTECODE: "1",
        PYTHONIOENCODING: "utf-8",
        CODESYS_REGISTRY: join(work, "lab", "resources.json"),
      };
      delete env.VERA_TEST_CODESYS_PASSWORD;
      const line = `${JSON.stringify({ format: 1, scope: "codesys", ref: "lab", username: realRuntime?.user, password: realRuntime?.password })}\n`;
      const run = (args: string[], online = true) => {
        const result = spawnSync(
          python,
          ["-I", script, ...args, ...(online ? ["--credential", "lab"] : [])],
          { cwd: work, encoding: "utf8", env, ...(online ? { input: line } : {}) },
        );
        expect(result.stdout).not.toContain(realRuntime?.password as string);
        return { code: result.status, json: JSON.parse(result.stdout) as Json };
      };
      expect(run(["build", "--project", "real.project", "--run-id", "rt-build"], false).code).toBe(0);
      const target = ["--target", "softplc", "--build", "electrical-automation-results/rt-build"];
      const login = run(["login", ...target]);
      expect(login.code, JSON.stringify(login.json.errors)).toBe(0);
      const download = run(["download", ...target]);
      expect(download.code, JSON.stringify(download.json.errors)).toBe(0);
      expect(download.json.runtime).toMatchObject({ applicationState: "stop", matchesBuild: true });
      const start = run(["start", ...target]);
      expect(start.code, JSON.stringify(start.json.errors)).toBe(0);
      expect(start.json.runtime.applicationState).toBe("run");
      const stop = run(["stop", ...target]);
      expect(stop.code, JSON.stringify(stop.json.errors)).toBe(0);
      expect(stop.json.runtime.applicationState).toBe("stop");
      // Nothing of CODESYS's engineering tool is left running.
      const tasks = spawnSync("tasklist", ["/FI", "IMAGENAME eq CODESYS.exe"], { encoding: "utf8" });
      expect(tasks.stdout).not.toMatch(/CODESYS\.exe/i);
    });
  },
);
