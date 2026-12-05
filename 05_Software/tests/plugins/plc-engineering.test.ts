// The plc-engineering plugin without a PLC or a vendor tool. plc-tool reads the two-pump example (design request,
// electrical model with terminals, a fictional PLC catalog: placeholder data only) and writes the engineering
// candidate; every call runs under a sitecustomize guard that makes opening a socket or starting a process fail.
// The result is checked with core's own result reader, and the commissioning io list with the commissioning plugin's
// own loader. Passing these tests is not vendor compilation, a PLC test or a safety validation.
// REQ-DATA-24a47b35 REQ-FUNC-9cbcc4d5 REQ-SEC-2b08bf5f REQ-REL-ca1e3b1f REQ-FUNC-cbabee56 REQ-FUNC-fb9d0aa2
// REQ-FUNC-afd00177 REQ-DATA-8b17aca8 REQ-FUNC-faac1a6b REQ-FUNC-076f5347 REQ-FUNC-469cc8aa REQ-REL-7aff021a
// REQ-FUNC-1329fe4f REQ-DATA-9faf9540 REQ-FUNC-4545289b REQ-SEC-c7f4c93c REQ-DATA-80951df4 REQ-TEST-bb896d31
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { checkModel, parseModel } from "../../plugins/electrical-model/src/model.js";
import { checkResult, resultFreshness } from "../../plugins/electrical-model/src/results.js";

const software = fileURLToPath(new URL("../../", import.meta.url));
const plugins = join(software, "plugins");
const pluginFolder = join(plugins, "plc-engineering");
const examples = join(pluginFolder, "examples");
const script = join(pluginFolder, "scripts", "plc_tool.py");
const commissioningScripts = join(plugins, "commissioning", "scripts");
const windows = process.platform === "win32";
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));
// biome-ignore lint/suspicious/noExplicitAny: printed JSON documents and fixture data, checked field by field.
type Json = Record<string, any>;

/** plc-tool uses the standard library only: any Python 3.11+ runs it. */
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

const GUARD = [
  "import os, socket, subprocess",
  "def _refuse(*args, **kwargs):",
  "    raise RuntimeError('guard: plc-tool opened a socket or a process')",
  "class _Socket:",
  "    def __init__(self, *args, **kwargs):",
  "        _refuse()",
  "socket.socket = _Socket",
  "socket.create_connection = _refuse",
  "subprocess.Popen = _Socket",
  "os.system = _refuse",
  "os.popen = _refuse",
  "",
].join("\n");

let guardFolder = "";
let root = "";

interface Run {
  code: number | null;
  json: Json;
  stdout: string;
  stderr: string;
}
function cleanEnv() {
  const { VERA_RUN_CONTROL: _a, VERA_RESOURCE_STATE: _b, VERA_PATH_SCOPE: _c, ...rest } = process.env;
  return rest;
}
/** plc-tool, always under the socket and process guard. */
function pt(args: string[]): Run {
  const result = spawnSync(python, [script, ...args], {
    cwd: root,
    env: { ...cleanEnv(), PYTHONPATH: guardFolder, PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1" },
    encoding: "utf8",
    timeout: 60_000,
  });
  let json: Json = {};
  try {
    json = JSON.parse(result.stdout || "{}");
  } catch {
    json = { unparsed: result.stdout, stderr: result.stderr };
  }
  return { code: result.status, json, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}
const codes = (run: Run): string[] => (run.json.errors ?? []).map((error: Json) => error.code);
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const results = () => join(root, "electrical-automation-results");
const runFolders = () => (existsSync(results()) ? readdirSync(results()) : []);
const REQUEST = "plc/two-pump-request.json";
const MODEL = "electrical-automation-model.json";
const CATALOG = "electrical-automation-catalogs/cat-plc-example.json";

async function readJson(path: string): Promise<Json> {
  return JSON.parse(await readFile(path, "utf8"));
}
async function changeJson(relative: string, change: (document: Json) => void) {
  const document = await readJson(join(root, relative));
  change(document);
  await writeFile(join(root, relative), `${JSON.stringify(document, null, 2)}\n`);
}
async function changeText(file: string, change: (text: string) => string) {
  const before = await readFile(file, "utf8");
  const after = change(before);
  expect(after, `${file} changed`).not.toBe(before);
  await writeFile(file, after);
}
/** design on the (possibly changed) example; returns the run folder (absolute) and the printed document. */
function design(extra: string[] = []): { folder: string; run: Run } {
  const run = pt(["design", "--request", REQUEST, ...extra]);
  expect(run.code, run.stdout + run.stderr).toBe(0);
  return { folder: join(root, run.json.run.path), run };
}
const findingCodes = (check: Json): string[] => check.findings.map((finding: Json) => finding.code);
const objectById = (model: Json, id: string): Json => model.objects.find((object: Json) => object.id === id);
const signal = (request: Json, tag: string): Json => request.signals.find((item: Json) => item.tag === tag);

beforeAll(async () => {
  guardFolder = await mkdtemp(join(tmpdir(), "vera-plc-guard-"));
  await writeFile(join(guardFolder, "sitecustomize.py"), GUARD);
});
afterAll(async () => {
  await rm(guardFolder, { recursive: true, force: true });
});
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-plc-"));
  await mkdir(join(root, "plc"));
  await mkdir(join(root, "electrical-automation-catalogs"));
  await copyFile(join(examples, "two-pump-request.json"), join(root, REQUEST));
  await copyFile(join(examples, "two-pump-model.json"), join(root, MODEL));
  await copyFile(join(examples, "plc-catalog.json"), join(root, CATALOG));
});

describe("package", () => {
  it("publishes the official plc-engineering package: one standard-library helper, no reservation, skills, help, catalog and pack", async () => {
    const m = manifest();
    expect(validatePluginManifest(m).issues).toEqual([]);
    expect(m).toMatchObject({
      id: "plc-engineering",
      ecosystem: "automation",
      platforms: ["windows-x64", "linux-x64"],
    });
    expect(Object.keys(m.programs ?? {})).toEqual(["plc-tool"]);
    const program = m.programs?.["plc-tool"];
    expect(program?.install).toEqual({ script: "scripts/plc_tool.py" });
    expect(program?.resources).toBeUndefined();
    expect(readFileSync(script, "utf8")).toContain("dependencies = []");
    const catalog = parse(readFileSync(join(plugins, "catalog.yaml"), "utf8"));
    expect(catalog.official).toContain("plc-engineering");
    expect(catalog.metadata["plc-engineering"].keywords).toContain("PLCopen");
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    const automation = packs.find((pack: { id: string }) => pack.id === "automation");
    expect(automation).toMatchObject({ name: "PLC and HMI" });
    expect(automation.groups).toContainEqual({
      name: "PLC engineering and I/O",
      plugins: ["plc-engineering"],
      default: true,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    for (const locale of ["en", "ro", "de", "fr"])
      expect(existsSync(join(pluginFolder, "help", `${locale}.md`)), locale).toBe(true);
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await store.install(pluginFolder);
    const installed = await store.load("plc-engineering");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const names = (await skills.list())
      .filter((skill) => skill.plugin === "plc-engineering")
      .map((skill) => skill.name);
    expect(names).toEqual(["plc-design"]);
    const text = (await skills.read("plugin", "plc-design")).content;
    for (const word of [
      "vera-plc-design",
      "electrical_model",
      "industrial_catalog",
      "approve",
      "not safety-validated",
    ])
      expect(text).toContain(word);
  });

  it("classifies every command form as safe and carries workspace.py as a byte-identical copy", async () => {
    const m = manifest();
    for (const line of [
      "plc-tool --version",
      "plc-tool capabilities",
      "plc-tool design --request r.json",
      "plc-tool design --request r.json --model m.json --run-id x --results-dir out",
      "plc-tool check --run out/x",
      "plc-tool xml --file p.xml",
      "plc-tool approve --run out/x --by engineer --statement ok",
    ]) {
      const [program, ...args] = line.split(" ");
      expect(classifyCommand(m.rules ?? [], program as string, args).risk, line).toBe("safe");
    }
    for (const args of [["download"], ["write"], ["design", "--request", REQUEST, "--download"]]) {
      const run = pt(args);
      expect(run.code, args.join(" ")).toBe(2);
      expect(codes(run)).toEqual(["arguments"]);
    }
    expect(pt(["--version"]).stdout.trim()).toMatch(/^plc-tool \d+\.\d+\.\d+$/);
    const capabilities = pt(["capabilities"]);
    expect(capabilities.json).toMatchObject({
      status: "ok",
      kind: "plc-tool-result",
      dialects: ["iec-61131-3"],
    });
    expect(capabilities.json.functionKinds).toEqual(["motor", "duty-standby", "analog-alarm"]);
    const ours = await readFile(join(pluginFolder, "scripts", "plc_support", "workspace.py"));
    const shared = await readFile(join(commissioningScripts, "commissioning_support", "workspace.py"));
    expect(ours.equals(shared)).toBe(true);
  });

  it("runs under a guard that really refuses sockets and processes", () => {
    const probe = spawnSync(python, ["-c", "import socket; socket.socket()"], {
      env: { ...cleanEnv(), PYTHONPATH: guardFolder },
      encoding: "utf8",
    });
    expect(probe.status).not.toBe(0);
    expect(probe.stderr).toContain("guard:");
  });
});

describe("design: the two-pump example (PLC-01-A)", { timeout: 120_000 }, () => {
  it("writes the documented files with a reconciled I/O list, a cited hardware selection and a clean candidate", async () => {
    const { folder, run } = design(["--run-id", "pumps-1"]);
    expect(run.json).toMatchObject({ status: "ok", resultStatus: "completed", run: { id: "pumps-1" } });
    for (const file of [
      "inputs/design-request.json",
      "plc-io-list.json",
      "plc-hardware.json",
      "plc-tags.json",
      "plc-tags.csv",
      "program/types.st",
      "program/gvl.st",
      "program/fb_analog_in.st",
      "program/fb_motor.st",
      "program/fb_duty_standby.st",
      "program/fb_alarm_high.st",
      "program/prg_main.st",
      "plcopen.xml",
      "commissioning-io-list.json",
      "candidate.json",
      "check.json",
      "report.md",
      "result.json",
    ])
      expect(existsSync(join(folder, file)), file).toBe(true);
    expect(
      readFileSync(join(folder, "inputs/design-request.json")).equals(readFileSync(join(root, REQUEST))),
    ).toBe(true);

    const io = await readJson(join(folder, "plc-io-list.json"));
    expect(io).toMatchObject({
      format: 1,
      kind: "plc-io-list",
      plc: { id: "dev-a1", ref: "A1" },
      unusedModelIo: [],
    });
    const rows = Object.fromEntries(io.rows.map((row: Json) => [row.tag, row]));
    expect(
      [
        "P1_Running",
        "P2_Running",
        "P1_Fault",
        "P2_Fault",
        "P1_Cmd",
        "P2_Cmd",
        "High_Level_Alarm",
        "Tank_Level",
      ].map((tag) => [tag, rows[tag].address, rows[tag].slot, rows[tag].channel]),
    ).toEqual([
      ["P1_Running", "%IX0.0", 1, 0],
      ["P2_Running", "%IX0.1", 1, 1],
      ["P1_Fault", "%IX0.2", 1, 2],
      ["P2_Fault", "%IX0.3", 1, 3],
      ["P1_Cmd", "%QX0.0", 2, 0],
      ["P2_Cmd", "%QX0.1", 2, 1],
      ["High_Level_Alarm", "%QX0.2", 2, 2],
      ["Tank_Level", "%IW64", 3, 0],
    ]);
    expect(rows.Tank_Level).toMatchObject({
      rawTag: "Tank_Level_Raw",
      dataType: "REAL",
      module: "EXA-AI2-I",
      terminal: { id: "trm-x4-1", ref: "X4:1" },
      device: { id: "sen-lt1", ref: "LT1" },
      io: { id: "io-ai0", ref: "IW64" },
      range: "4-20 mA",
    });
    expect(rows.P1_Running).toMatchObject({
      dataType: "BOOL",
      module: "EXA-DI8-24",
      terminal: { ref: "X2:1" },
    });
    expect(io.software.map((tag: Json) => [tag.tag, tag.address])).toEqual([
      ["Auto_Mode", "%MX100.0"],
      ["Fault_Reset", "%MX100.1"],
      ["P1_Manual", "%MX100.2"],
      ["P2_Manual", "%MX100.3"],
    ]);
    const addresses = [...io.rows, ...io.software].map((row: Json) => row.address);
    expect(new Set(addresses).size).toBe(addresses.length);

    const hardware = await readJson(join(folder, "plc-hardware.json"));
    expect(hardware).toMatchObject({
      format: 1,
      kind: "plc-hardware",
      catalog: {
        id: "cat-plc-example",
        version: "2026-12-01.1",
        path: CATALOG,
        sha256: sha(join(root, CATALOG)),
      },
      cpu: { selection: { orderCode: "EXA-CPU-20" } },
      supply: { selection: { orderCode: "EXA-PS-05" } },
    });
    const groups = Object.fromEntries(hardware.groups.map((group: Json) => [group.key.class, group]));
    expect(groups.DI).toMatchObject({
      signals: 4,
      requiredChannels: 5,
      selection: { orderCode: "EXA-DI8-24", modules: 1 },
    });
    expect(groups.DO).toMatchObject({
      signals: 3,
      requiredChannels: 4,
      selection: { orderCode: "EXA-DO4-T", modules: 1 },
    });
    expect(groups.AI).toMatchObject({
      signals: 1,
      requiredChannels: 2,
      selection: { orderCode: "EXA-AI2-I", modules: 1 },
    });
    expect(groups.AI.eliminated.map((item: Json) => item.orderCode)).toContain("EXA-AI4-U");
    expect(groups.AI.evidence).toContainEqual(
      expect.objectContaining({
        item: "itm-exa-ai2i",
        parameter: "channels",
        source: "src-exa-datasheet",
        page: "9",
      }),
    );
    expect(hardware.cpu.eliminated.map((item: Json) => [item.orderCode, item.reasons[0].criterion])).toEqual([
      ["EXA-CPU-10", "programMemory"],
      ["EXA-CPU-30", "networks"],
    ]);
    expect(hardware.slots.map((slot: Json) => [slot.slot, slot.orderCode])).toEqual([
      [0, "EXA-CPU-20"],
      [1, "EXA-DI8-24"],
      [2, "EXA-DO4-T"],
      [3, "EXA-AI2-I"],
      ["PS", "EXA-PS-05"],
    ]);

    const tags = await readJson(join(folder, "plc-tags.json"));
    expect(tags.kind).toBe("plc-tags");
    expect(tags.tags).toContainEqual(
      expect.objectContaining({ name: "Tank_Level_Raw", type: "INT", address: "%IW64" }),
    );
    expect(tags.tags).toContainEqual(
      expect.objectContaining({ name: "Tank_Level", type: "REAL", address: null }),
    );
    expect(readFileSync(join(folder, "plc-tags.csv"), "utf8").split("\n")[0]).toBe(
      "name,type,address,class,requirements,comment",
    );

    const check = await readJson(join(folder, "check.json"));
    expect(check).toMatchObject({
      format: 1,
      kind: "plc-check",
      status: "completed",
      counts: { errors: 0, unparsed: 0 },
    });
    expect(check.statement).toContain("not vendor compilation");
    const candidate = await readJson(join(folder, "candidate.json"));
    expect(candidate.statement).toBe(
      "Engineering candidate. Not compiled by a vendor tool, not downloaded to a PLC and not safety-validated.",
    );
    expect(candidate.untraced).toEqual([]);
    const r06 = candidate.trace.find((entry: Json) => entry.requirement === "R-06");
    expect(r06).toMatchObject({ interlocks: ["IL1", "IL2"], signals: ["P1_Fault", "P2_Fault"] });
    expect(r06.pous).toContain("PRG_Main");
    for (const file of candidate.files) expect(sha(join(folder, file.path)), file.path).toBe(file.sha256);
    expect(readFileSync(join(folder, "report.md"), "utf8")).toContain(candidate.statement);
  });

  it("generates traceable ST in the declared dialect and refuses other dialects and languages", async () => {
    const { folder } = design();
    const main = readFileSync(join(folder, "program/prg_main.st"), "utf8");
    expect(main).toContain("PROGRAM PRG_Main");
    expect(main).toContain("P1_Cmd := fbPump1.Run AND NOT P1_Fault;");
    // The motor's start carries the interlock too, so a blocked contactor never latches Failed for missing feedback.
    expect(main).toContain(
      "fbPump1(Start := (fbStation.Run1 OR (NOT Auto_Mode AND P1_Manual)) AND NOT P1_Fault,",
    );
    expect(main).toMatch(/\/\/ REQ: [^\n]*R-06[^\n]*\(interlock IL1\)\nP1_Cmd :=/);
    expect(readFileSync(join(folder, "program/fb_duty_standby.st"), "utf8")).toContain(
      "FUNCTION_BLOCK FB_DutyStandby",
    );
    expect(readFileSync(join(folder, "program/types.st"), "utf8")).toContain("ST_Motor : STRUCT");
    expect(readFileSync(join(folder, "program/gvl.st"), "utf8")).toContain("Tank_Level_Raw AT %IW64 : INT;");
    await changeJson(REQUEST, (request) => {
      request.dialect = "step7-scl";
    });
    let run = pt(["design", "--request", REQUEST]);
    expect([run.code, codes(run)]).toEqual([2, ["dialect-unsupported"]]);
    await changeJson(REQUEST, (request) => {
      request.dialect = "iec-61131-3";
      request.languages = ["st", "ld"];
    });
    run = pt(["design", "--request", REQUEST]);
    expect([run.code, codes(run)]).toEqual([2, ["dialect-unsupported"]]);
    expect(runFolders()).toEqual([folder.split(/[\\/]/).pop()]);
  });

  it("writes a valid electrical result that turns stale when an input io changes", async () => {
    const { folder } = design(["--run-id", "pumps-r"]);
    const raw = await readJson(join(folder, "result.json"));
    const checked = checkResult(raw, "pumps-r");
    if (!("result" in checked)) throw new Error(`invalid result: ${JSON.stringify(checked.problem)}`);
    const result = checked.result;
    expect(raw).toMatchObject({
      producer: { plugin: "plc-engineering", operation: "design", engine: { name: "plc-tool" } },
      preliminary: true,
      status: "completed",
      model: { path: MODEL, sha256: sha(join(root, MODEL)) },
      catalog: { id: "cat-plc-example", version: "2026-12-01.1" },
    });
    expect(raw.files.map((file: Json) => file.path).sort()).toEqual([CATALOG, REQUEST].sort());
    const reconcile = raw.criteria.filter((criterion: Json) => criterion.id.startsWith("reconcile-"));
    expect(reconcile.length).toBeGreaterThan(30);
    expect(reconcile.filter((criterion: Json) => criterion.verdict !== "pass")).toEqual([]);
    expect(raw.criteria).toContainEqual(expect.objectContaining({ id: "static-check", verdict: "pass" }));
    const model = parseModel(readFileSync(join(root, MODEL), "utf8"));
    expect(resultFreshness(result, model).freshness).toBe("current");
    objectById(model, "io-di0").attributes.signal = "DO";
    expect(resultFreshness(result, model)).toMatchObject({ freshness: "stale", changed: ["io-di0"] });
  });

  it("fails the reconciliation where the model disagrees and lists unused model io", async () => {
    await changeJson(MODEL, (model) => {
      objectById(model, "io-di0").attributes.signal = "DO";
      model.relations.find((relation: Json) => relation.id === "rel-con-x2-1").to = "io-di1";
      objectById(model, "tag-p2-run").ref = "P2_Run";
      model.objects.push({
        id: "io-di4",
        type: "io",
        ref: "I0.4",
        name: "Spare",
        attributes: { signal: "DI" },
      });
      model.relations.push({ id: "rel-a1-di4", type: "contains", from: "dev-a1", to: "io-di4" });
    });
    expect("model" in checkModel(await readJson(join(root, MODEL)))).toBe(true);
    const { folder } = design();
    const result = await readJson(join(folder, "result.json"));
    const failing = result.criteria
      .filter((criterion: Json) => criterion.verdict === "fail")
      .map((criterion: Json) => [criterion.id, criterion.subject]);
    expect(failing).toEqual(
      expect.arrayContaining([
        ["reconcile-class", "io-di0"],
        ["reconcile-terminal", "io-di0"],
        ["reconcile-tag", "io-di1"],
        ["unused-io", "io-di4"],
      ]),
    );
    const io = await readJson(join(folder, "plc-io-list.json"));
    expect(io.unusedModelIo).toEqual([{ id: "io-di4", ref: "I0.4" }]);
  });
});

describe("allocation, hardware selection and unknown catalog values", { timeout: 120_000 }, () => {
  it("moves only the analog addresses with the analog base and re-selects with a larger spare", async () => {
    await changeJson(REQUEST, (request) => {
      request.addressing.analogInputs = 100;
      request.hardware.spare = 100;
    });
    const { folder } = design();
    const io = await readJson(join(folder, "plc-io-list.json"));
    const rows = Object.fromEntries(io.rows.map((row: Json) => [row.tag, row.address]));
    expect(rows).toMatchObject({ P1_Running: "%IX0.0", P1_Cmd: "%QX0.0", Tank_Level: "%IW100" });
    const hardware = await readJson(join(folder, "plc-hardware.json"));
    // Six DO channels: one 8-channel module beats two 4-channel modules (fewest modules first).
    const output = hardware.groups.find((group: Json) => group.key.class === "DO");
    expect(output).toMatchObject({ requiredChannels: 6, selection: { orderCode: "EXA-DO8-R", modules: 1 } });
    const di = hardware.groups.find((group: Json) => group.key.class === "DI");
    expect(di).toMatchObject({ requiredChannels: 8, selection: { orderCode: "EXA-DI8-24", modules: 1 } });
  });

  it("places INT and REAL software tags after the BOOL bytes and takes a terminal from the model", async () => {
    await changeJson(REQUEST, (request) => {
      request.software.push(
        { tag: "Level_Start", type: "INT", access: "write", requirements: ["R-01"] },
        {
          tag: "Level_Setpoint",
          type: "REAL",
          access: "write",
          unit: "%",
          range: [0, 100],
          requirements: ["R-01"],
        },
      );
      delete signal(request, "P2_Running").terminal;
    });
    const { folder } = design();
    const io = await readJson(join(folder, "plc-io-list.json"));
    expect(io.software.map((tag: Json) => [tag.tag, tag.address])).toEqual([
      ["Auto_Mode", "%MX100.0"],
      ["Fault_Reset", "%MX100.1"],
      ["P1_Manual", "%MX100.2"],
      ["P2_Manual", "%MX100.3"],
      ["Level_Start", "%MW102"],
      ["Level_Setpoint", "%MD104"],
    ]);
    expect(io.rows.find((row: Json) => row.tag === "P2_Running").terminal).toEqual({
      id: "trm-x2-2",
      ref: "X2:2",
    });
    const result = await readJson(join(folder, "result.json"));
    expect(result.criteria).toContainEqual(
      expect.objectContaining({ id: "reconcile-terminal", subject: "io-di1", verdict: "pass" }),
    );
  });

  it("treats an extracted catalog value as unknown, selects nothing on it and marks the run incomplete", async () => {
    await changeJson(CATALOG, (catalog) => {
      const item = catalog.items.find((entry: Json) => entry.id === "itm-exa-ai2i");
      item.parameters.find((parameter: Json) => parameter.name === "channels").status = "extracted";
    });
    const { folder, run } = design();
    expect(run.json.resultStatus).toBe("incomplete");
    const hardware = await readJson(join(folder, "plc-hardware.json"));
    const ai = hardware.groups.find((group: Json) => group.key.class === "AI");
    expect(ai.selection).toBeNull();
    expect(ai.unknown).toEqual([
      {
        item: "itm-exa-ai2i",
        orderCode: "EXA-AI2-I",
        reasons: [{ criterion: "channels", reason: "extracted" }],
      },
    ]);
    const result = await readJson(join(folder, "result.json"));
    expect(result.status).toBe("incomplete");
    expect(result.criteria).toContainEqual(
      expect.objectContaining({ id: "hardware-AI", verdict: "unknown" }),
    );
    const io = await readJson(join(folder, "plc-io-list.json"));
    expect(io.rows.find((row: Json) => row.tag === "Tank_Level")).toMatchObject({
      address: null,
      slot: null,
    });
  });
});

describe("analog scaling and invalid values (PLC-01-B)", { timeout: 120_000 }, () => {
  it("writes a scaling table that matches an independent computation", async () => {
    const { folder } = design();
    const io = await readJson(join(folder, "plc-io-list.json"));
    const table = io.scaling.find((entry: Json) => entry.tag === "Tank_Level");
    const scale = (raw: number) => Math.min(100, Math.max(0, ((raw - 0) * (100 - 0)) / (27648 - 0)));
    const expected = [-865, -864, 0, 13824, 27648, 28512, 28513].map((raw) => {
      const invalid = raw < -864 || raw > 28512;
      return { raw, value: invalid ? null : scale(raw), invalid };
    });
    expect(table.points.map((point: Json) => point.raw)).toEqual(expected.map((point) => point.raw));
    for (const [index, point] of table.points.entries()) {
      expect(point.invalid, String(point.raw)).toBe(expected[index]?.invalid);
      if (expected[index]?.value === null) expect(point.value).toBeNull();
      else expect(point.value).toBeCloseTo(expected[index]?.value as number, 6);
    }
    expect(table).toMatchObject({ unit: "%", substitute: "hold" });
    const fb = readFileSync(join(folder, "program/fb_analog_in.st"), "utf8");
    expect(fb).toContain("IF Raw < UnderRange OR Raw > OverRange THEN");
    await changeJson(REQUEST, (request) => {
      delete signal(request, "Tank_Level").raw;
    });
    const refused = pt(["design", "--request", REQUEST]);
    expect([refused.code, codes(refused)]).toEqual([2, ["signal-field"]]);
  });
});

describe("static check (PLC-01-B)", { timeout: 120_000 }, () => {
  it("reports each planted type, addressing, sequence, interlock and timer error", async () => {
    const { folder } = design(["--run-id", "planted"]);
    const program = join(folder, "program");
    await changeText(join(program, "gvl.st"), (text) =>
      text
        .replace("P1_Running AT %IX0.0 : BOOL;", "P1_Running AT %IX0.0 : INT;")
        .replace("VAR_GLOBAL\n", "VAR_GLOBAL\n    Spare_In AT %IX0.1 : BOOL;\n"),
    );
    await changeText(join(program, "prg_main.st"), (text) =>
      text
        .replace("P1_Cmd := fbPump1.Run AND NOT P1_Fault;", "P1_Cmd := fbPump1.Run;")
        .replace("END_PROGRAM", "P2_Running := TRUE;\nAuto_Mode := 5;\nGhost := TRUE;\nEND_PROGRAM"),
    );
    await changeText(join(program, "fb_duty_standby.st"), (text) =>
      text.replace("State := 30;", "State := 40;").replaceAll("State := 0;", "State := 90;"),
    );
    await changeText(join(program, "fb_motor.st"), (text) =>
      text.replace(
        "tFeedback(IN := Run AND NOT Feedback, PT := FeedbackTime);",
        "tFeedback(IN := Run AND NOT Feedback, PT := FeedbackTime);\ntFeedback(IN := FALSE, PT := FeedbackTime);",
      ),
    );
    const run = pt(["check", "--run", "electrical-automation-results/planted"]);
    expect(run.code, run.stdout).toBe(0);
    const check = await readJson(join(folder, "check.json"));
    expect(findingCodes(check)).toEqual(
      expect.arrayContaining([
        "address-type",
        "address-duplicate",
        "address-unknown",
        "input-write",
        "type-mismatch",
        "undeclared",
        "state-unhandled",
        "no-reset",
        "interlock-missing",
        "timer-multiple-calls",
      ]),
    );
    const at = (code: string) => check.findings.find((finding: Json) => finding.code === code);
    expect(at("interlock-missing")).toMatchObject({ file: "program/prg_main.st", severity: "error" });
    expect(at("state-unhandled").message).toContain("40");
    expect(at("undeclared").message).toContain("Ghost");
    expect(check.counts.errors).toBeGreaterThanOrEqual(10);
    expect(check.statement).toContain("does not validate safety functions");
  });

  it("reports constructs outside the parser subset as unparsed and a timer read without a call", async () => {
    const { folder } = design(["--run-id", "subset"]);
    await changeText(join(folder, "program/prg_main.st"), (text) =>
      text.replace(
        "END_PROGRAM",
        "WHILE Auto_Mode DO\n  Auto_Mode := FALSE;\nEND_WHILE;\nAuto_Mode := Ptr^;\nEND_PROGRAM",
      ),
    );
    await changeText(join(folder, "program/fb_motor.st"), (text) =>
      text.replace("tFeedback(IN := Run AND NOT Feedback, PT := FeedbackTime);", ""),
    );
    const run = pt(["check", "--run", "electrical-automation-results/subset"]);
    expect(run.code, run.stdout).toBe(0);
    const check = await readJson(join(folder, "check.json"));
    expect(check.status).toBe("incomplete");
    const unparsed = check.findings.filter((finding: Json) => finding.code === "unparsed");
    expect(unparsed.length).toBe(2);
    for (const finding of unparsed) expect(finding).toMatchObject({ file: "program/prg_main.st" });
    expect(unparsed.every((finding: Json) => finding.line > 1)).toBe(true);
    expect(findingCodes(check)).toContain("timer-not-called");
  });
});

describe("PLCopen exchange (PLC-01-C)", { timeout: 120_000 }, () => {
  it("reads its own export back with nothing unmapped and the same names and addresses", async () => {
    const { folder } = design(["--run-id", "xml"]);
    const run = pt(["xml", "--file", "electrical-automation-results/xml/plcopen.xml"]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json).toMatchObject({
      status: "ok",
      exchangeStatus: "completed",
      unmapped: [],
      roundTrip: "equal",
    });
    expect(run.json.mapped.pous.map((pou: Json) => pou.name).sort()).toEqual(
      ["FB_AlarmHigh", "FB_AnalogIn", "FB_DutyStandby", "FB_Motor", "PRG_Main"].sort(),
    );
    expect(run.json.mapped.dataTypes).toEqual(["ST_Motor", "ST_Analog"]);
    const tags = await readJson(join(folder, "plc-tags.json"));
    const addressed = tags.tags
      .filter((tag: Json) => tag.address)
      .map((tag: Json) => [tag.name, tag.address]);
    const globals = run.json.mapped.globalVars
      .filter((variable: Json) => variable.address)
      .map((variable: Json) => [variable.name, variable.address]);
    expect(globals).toEqual(addressed);
    const check = await readJson(join(folder, "check.json"));
    expect(findingCodes(check)).not.toContain("exchange-stale");
  });

  it("lists vendor data, graphical bodies and foreign attributes as unmapped and refuses a DOCTYPE", async () => {
    const vendor = `<?xml version="1.0" encoding="utf-8"?>
<project xmlns="http://www.plcopen.org/xml/tc6_0201" xmlns:v="urn:example:vendor">
  <fileHeader companyName="Example Tools (fictional)" productName="Example IDE" productVersion="1.0" creationDateTime="2026-12-01T10:00:00"/>
  <contentHeader name="Imported">
    <coordinateInfo><fbd><scaling x="1" y="1"/></fbd><ld><scaling x="1" y="1"/></ld><sfc><scaling x="1" y="1"/></sfc></coordinateInfo>
  </contentHeader>
  <types>
    <dataTypes>
      <dataType name="ST_Valve"><baseType><struct>
        <variable name="Open"><type><BOOL/></type></variable>
        <variable name="Closed" v:color="red"><type><BOOL/></type></variable>
      </struct></baseType></dataType>
    </dataTypes>
    <pous>
      <pou name="FB_Valve" pouType="functionBlock">
        <interface>
          <inputVars><variable name="Cmd"><type><BOOL/></type></variable></inputVars>
          <outputVars><variable name="Out"><type><BOOL/></type></variable></outputVars>
        </interface>
        <body><ST><xhtml xmlns="http://www.w3.org/1999/xhtml">Out := Cmd;</xhtml></ST></body>
        <documentation><xhtml xmlns="http://www.w3.org/1999/xhtml">Valve block</xhtml></documentation>
      </pou>
      <pou name="FB_Ladder" pouType="functionBlock">
        <interface><inputVars><variable name="A"><type><BOOL/></type></variable></inputVars></interface>
        <body><LD><leftPowerRail localId="1"/></LD></body>
      </pou>
      <pou name="PRG_Seq" pouType="program">
        <body><SFC><step localId="1" name="Init" initialStep="true"/></SFC></body>
      </pou>
    </pous>
  </types>
  <instances><configurations/></instances>
  <addData><data name="urn:example:vendor:settings" handleUnknown="discard"><v:settings level="3"/></data></addData>
</project>
`;
    await writeFile(join(root, "plc", "vendor.xml"), vendor);
    const run = pt(["xml", "--file", "plc/vendor.xml"]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.exchangeStatus).toBe("incomplete");
    const unmapped = run.json.unmapped.map((entry: Json) => [entry.kind, entry.name]);
    expect(unmapped).toEqual(
      expect.arrayContaining([
        ["body", "LD"],
        ["body", "SFC"],
        ["element", "addData"],
        ["element", "documentation"],
        ["attribute", "{urn:example:vendor}color"],
      ]),
    );
    for (const entry of run.json.unmapped) expect(entry.path).toMatch(/^\/project/);
    expect(run.json.mapped.pous.map((pou: Json) => pou.name)).toContain("FB_Valve");
    expect(run.json.mapped.dataTypes).toEqual(["ST_Valve"]);
    expect(run.json.regenerated).toEqual(expect.arrayContaining(["companyName", "productName"]));
    expect(run.json.roundTrip).toBe("equal");
    await writeFile(
      join(root, "plc", "doctype.xml"),
      `<?xml version="1.0"?>\n<!DOCTYPE project [<!ENTITY a "aaaa">]>\n<project xmlns="http://www.plcopen.org/xml/tc6_0201"/>\n`,
    );
    const refused = pt(["xml", "--file", "plc/doctype.xml"]);
    expect([refused.code, codes(refused)]).toEqual([2, ["xml-format"]]);
    // The same declaration in UTF-16 is refused too, and its entity never reaches the mapped name.
    const utf16 = `<?xml version="1.0" encoding="UTF-16"?>\n<!DOCTYPE project [<!ENTITY a "EXPANDED">]>\n<project xmlns="http://www.plcopen.org/xml/tc6_0201"><contentHeader name="&a;"/></project>\n`;
    await writeFile(join(root, "plc", "doctype16.xml"), Buffer.from(`﻿${utf16}`, "utf16le"));
    const refused16 = pt(["xml", "--file", "plc/doctype16.xml"]);
    expect([refused16.code, codes(refused16)]).toEqual([2, ["xml-format"]]);
  });

  it("lists vendor content in the header and coordinate information instead of regenerating it silently", async () => {
    const own = design(["--run-id", "header"]).folder;
    const xml = readFileSync(join(own, "plcopen.xml"), "utf8")
      .replace(
        '<fileHeader companyName="VERA"',
        '<fileHeader xmlns:v="urn:example:vendor" v:secret="1" companyName="VERA"',
      )
      .replace("<coordinateInfo>", '<coordinateInfo>\n      <thing xmlns="urn:example:vendor"/>')
      .replace('<scaling x="1" y="1" />', '<scaling x="7" y="1" />');
    await writeFile(join(root, "plc", "header.xml"), xml);
    const run = pt(["xml", "--file", "plc/header.xml"]);
    expect(run.code, run.stdout).toBe(0);
    expect(run.json.exchangeStatus).toBe("incomplete");
    expect(run.json.unmapped.map((entry: Json) => [entry.kind, entry.name])).toEqual([
      ["attribute", "{urn:example:vendor}secret"],
      ["element", "{urn:example:vendor}thing"],
      ["attribute", "x"],
    ]);
    expect(run.json.regenerated).not.toContain("{urn:example:vendor}secret");
  });
});

describe("contracts and approval (PLC-01-D)", { timeout: 120_000 }, () => {
  it("writes a commissioning io list that the commissioning plugin's own loader accepts", async () => {
    const { folder } = design();
    const file = join(folder, "commissioning-io-list.json");
    const loaded = spawnSync(
      python,
      [
        "-c",
        [
          "import json, sys",
          "sys.dont_write_bytecode = True",
          "sys.path.insert(0, sys.argv[1])",
          "from pathlib import Path",
          "from commissioning_support.inputs import io_list",
          "found = io_list(Path(sys.argv[2]), 'io')",
          "print(json.dumps({'plugin': found.plugin, 'io': found.io}))",
        ].join("\n"),
        commissioningScripts,
        file,
      ],
      { encoding: "utf8" },
    );
    expect(loaded.status, loaded.stderr).toBe(0);
    const found = JSON.parse(loaded.stdout);
    expect(found.plugin).toBe("plc-engineering");
    expect(found.io.Tank_Level).toEqual({
      tag: "Tank_Level",
      signal: "AI",
      object: "LT1",
      terminal: "X4:1",
      plc: "%IW64",
      unit: "%",
      range: [0, 100],
    });
    expect(found.io.P1_Cmd).toMatchObject({ signal: "DO", object: "KM1", terminal: "X3:1", plc: "%QX0.0" });
    expect(found.io.Auto_Mode).toMatchObject({ signal: "SW", object: "A1", plc: "%MX100.0" });
    const io = await readJson(join(folder, "plc-io-list.json"));
    expect(Object.keys(found.io).length).toBe(io.rows.length + io.software.length);
  });

  it("approves only unchanged, checked candidate files and states what the approval is not", async () => {
    const { folder } = design(["--run-id", "approve"]);
    const runPath = "electrical-automation-results/approve";
    const before = readdirSync(folder).sort();
    await changeText(join(folder, "program/prg_main.st"), (text) =>
      text.replace("// Outputs, each with its interlocks", "// Outputs, each with its interlocks (reviewed)"),
    );
    let run = pt([
      "approve",
      "--run",
      runPath,
      "--by",
      "controls engineer",
      "--statement",
      "Reviewed for FAT",
    ]);
    expect([run.code, codes(run)]).toEqual([2, ["candidate-changed"]]);
    expect(existsSync(join(folder, "approval.json"))).toBe(false);
    run = pt(["check", "--run", runPath]);
    expect(run.code).toBe(0);
    expect(findingCodes(await readJson(join(folder, "check.json")))).toContain("exchange-stale");
    run = pt(["approve", "--run", runPath, "--by", "controls engineer", "--statement", "Reviewed for FAT"]);
    expect(run.code, run.stdout).toBe(0);
    const approval = await readJson(join(folder, "approval.json"));
    const candidate = await readJson(join(folder, "candidate.json"));
    expect(approval).toMatchObject({
      format: 1,
      kind: "plc-approval",
      by: "controls engineer",
      statement: "Reviewed for FAT",
      scope:
        "Engineering candidate. Not compiled by a vendor tool, not downloaded to a PLC and not safety-validated.",
      trace: candidate.trace,
    });
    expect(approval.files.find((entry: Json) => entry.path === "program/prg_main.st").sha256).toBe(
      sha(join(folder, "program/prg_main.st")),
    );
    expect(readdirSync(folder).sort()).toEqual([...before, "approval.json"].sort());
    run = pt(["approve", "--run", runPath, "--by", "controls engineer", "--statement", "again"]);
    expect([run.code, codes(run)]).toEqual([2, ["already-approved"]]);

    const second = design(["--run-id", "failing"]).folder;
    await changeText(join(second, "program/prg_main.st"), (text) =>
      text.replace("END_PROGRAM", "Ghost := TRUE;\nEND_PROGRAM"),
    );
    expect(pt(["check", "--run", "electrical-automation-results/failing"]).code).toBe(0);
    run = pt([
      "approve",
      "--run",
      "electrical-automation-results/failing",
      "--by",
      "lead",
      "--statement",
      "ok",
    ]);
    expect([run.code, codes(run)]).toEqual([2, ["check-failed"]]);
    expect(existsSync(join(second, "approval.json"))).toBe(false);
  });
});

describe("refusals before anything is written", { timeout: 120_000 }, () => {
  it("refuses invalid requests, models and catalogs and an existing or .vera run folder with no folder", async () => {
    const cases: [string, (request: Json) => void][] = [
      ["request-field", (request) => (request.colour = "blue")],
      ["unknown-entity", (request) => (signal(request, "P1_Running").io = "io-missing")],
      ["unknown-requirement", (request) => (signal(request, "P1_Running").requirements = ["R-99"])],
      ["duplicate-tag", (request) => (signal(request, "P2_Running").tag = "p1_running")],
      ["request-format", (request) => (request.format = 2)],
      ["request-format", (request) => (request.kind = "vera-plc-other")],
      ["function-field", (request) => (request.functions[0].run = "P1_Running")],
      // A second driver of one output would silently replace the first.
      ["function-field", (request) => (request.functions[1].run = "P1_Cmd")],
      ["function-field", (request) => (request.functions[3].output = "P1_Cmd")],
      ["function-field", (request) => request.interlocks[0].blockedBy.push("P1_Cmd")],
      ["unknown-tag", (request) => (request.functions[3].output = "Lamp_Missing")],
    ];
    const original = await readFile(join(root, REQUEST), "utf8");
    for (const [code, change] of cases) {
      await writeFile(join(root, REQUEST), original);
      await changeJson(REQUEST, change);
      const run = pt(["design", "--request", REQUEST]);
      expect([run.code, codes(run)], code).toEqual([2, [code]]);
    }
    await writeFile(join(root, REQUEST), original.replace('"spare": 20', '"spare": NaN'));
    let refusedNaN = pt(["design", "--request", REQUEST]);
    expect([refusedNaN.code, codes(refusedNaN)]).toEqual([2, ["request-format"]]);
    // A number too large for a float would become infinity: refused the same way.
    for (const huge of ["1e400", `1${"0".repeat(400)}`]) {
      await writeFile(join(root, REQUEST), original.replace('"spare": 20', `"spare": ${huge}`));
      refusedNaN = pt(["design", "--request", REQUEST]);
      expect([refusedNaN.code, codes(refusedNaN)], huge.slice(0, 8)).toEqual([2, ["request-format"]]);
    }
    await writeFile(join(root, REQUEST), original);
    await changeJson(MODEL, (model) => {
      objectById(model, "io-di0").attributes = ["DI"];
    });
    refusedNaN = pt(["design", "--request", REQUEST]);
    expect([refusedNaN.code, codes(refusedNaN)]).toEqual([2, ["model-format"]]);
    await copyFile(join(examples, "two-pump-model.json"), join(root, MODEL));
    await changeJson(CATALOG, (catalog) => {
      catalog.kind = "vera-electrical-model";
    });
    let run = pt(["design", "--request", REQUEST]);
    expect([run.code, codes(run)]).toEqual([2, ["catalog-format"]]);
    await copyFile(join(examples, "plc-catalog.json"), join(root, CATALOG));
    await changeJson(MODEL, (model) => {
      model.kind = "other";
    });
    run = pt(["design", "--request", REQUEST]);
    expect([run.code, codes(run)]).toEqual([2, ["model-format"]]);
    expect(runFolders()).toEqual([]);
    await copyFile(join(examples, "two-pump-model.json"), join(root, MODEL));
    design(["--run-id", "once"]);
    run = pt(["design", "--request", REQUEST, "--run-id", "once"]);
    expect([run.code, codes(run)]).toEqual([2, ["run-exists"]]);
    run = pt(["design", "--request", REQUEST, "--results-dir", ".vera/results"]);
    expect(run.code).toBe(2);
    expect(existsSync(join(root, ".vera"))).toBe(false);
    expect(runFolders()).toEqual(["once"]);
  });
});

describe("check of hand-written Structured Text (review 2026-12-02)", { timeout: 120_000 }, () => {
  const GOOD = [
    "TYPE E_Line : (IDLE, START_CV2, RUN); END_TYPE",
    "VAR_GLOBAL",
    "    StartPB, CV2Running : BOOL;",
    "    CV1Cmd, CV2Cmd : BOOL;",
    "    State : E_Line := IDLE;",
    "END_VAR",
    "PROGRAM PRG_Line",
    "VAR",
    "    StartEdge : R_TRIG;",
    "    Overrun : TOF;",
    "END_VAR",
    "StartEdge(CLK := StartPB);",
    "CASE State OF",
    "    IDLE: IF StartEdge.Q THEN State := START_CV2; END_IF;",
    "    START_CV2: IF CV2Running THEN State := E_Line#RUN; END_IF;",
    "    RUN: IF NOT CV2Running THEN State := IDLE; END_IF;",
    "ELSE",
    "    State := IDLE;",
    "END_CASE;",
    "Overrun(IN := State <> IDLE, PT := T#1S);",
    "CV2Cmd := Overrun.Q;",
    "CV1Cmd := State = RUN AND CV2Running;",
    "END_PROGRAM",
    "",
  ].join("\n");

  it("checks a folder without candidate.json, writes nothing, and finds planted errors", async () => {
    await mkdir(join(root, "conveyor", "program"), { recursive: true });
    const file = join(root, "conveyor", "program", "line.st");
    await writeFile(file, GOOD);
    const clean = pt(["check", "--run", "conveyor"]);
    expect(clean.code, clean.stdout).toBe(0);
    expect(clean.json.check).toMatchObject({
      status: "completed",
      handwritten: true,
      counts: { errors: 0, warnings: 0, unparsed: 0 },
      files: [{ path: "program/line.st", sha256: sha(file) }],
    });
    expect(readdirSync(join(root, "conveyor")).sort()).toEqual(["program"]);
    expect(readdirSync(join(root, "conveyor", "program"))).toEqual(["line.st"]);

    await writeFile(
      file,
      GOOD.replace("State := E_Line#RUN;", "State := 7;").replace(
        "CV1Cmd := State = RUN",
        "CV1Cmd := State = LATER",
      ),
    );
    const planted = pt(["check", "--run", "conveyor"]);
    expect(planted.code).toBe(0);
    const found = planted.json.findings.map((finding: Json) => finding.code);
    expect(found).toContain("type-mismatch");
    expect(found).toContain("undeclared");
  });

  it("refuses a folder without ST files, and approve still needs a design run", async () => {
    await mkdir(join(root, "empty"));
    expect(codes(pt(["check", "--run", "empty"]))).toEqual(["run-format"]);
    await mkdir(join(root, "conveyor"));
    await writeFile(join(root, "conveyor", "line.st"), GOOD);
    expect(pt(["check", "--run", "conveyor"]).json.check.files).toEqual([
      { path: "line.st", sha256: sha(join(root, "conveyor", "line.st")) },
    ]);
    expect(
      codes(pt(["approve", "--run", "conveyor", "--by", "controls engineer", "--statement", "I approve"])),
    ).toEqual(["run-format"]);
  });
});
