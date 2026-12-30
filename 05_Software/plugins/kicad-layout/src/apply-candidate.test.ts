import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as api from "../../../src/libraries/core/src/index.js";
import { mergePluginTools } from "../../../src/libraries/core/src/plugins/tool-modules.js";
import { freecadCandidateTool } from "../../freecad/src/candidate.js";
import { kicadCandidateTool } from "./candidate.js";

const candidates = [kicadCandidateTool, freecadCandidateTool];
const applyCandidateTool = mergePluginTools(candidates)[0]!;
const prepareApplyCandidate = applyCandidateTool.prepare!;

let root: string;
let outside: string;
let storage: api.WorkbenchDatabase;
const signal = () => new AbortController().signal;
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const SOURCE = '(kicad_pcb\n\t(version 20260206)\n\t(footprint "C1"\n\t\t(at 140 125)\n\t)\n)\n';
const CANDIDATE = '(kicad_pcb\n\t(version 20260206)\n\t(footprint "C1"\n\t\t(at 124 112 90)\n\t)\n)\n';
const RUN = "electronics-results/r1";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-apply-"));
  outside = await mkdtemp(join(tmpdir(), "vera-apply-outside-"));
  await mkdir(join(root, ".vera"));
  storage = await api.openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  new api.SessionsRepository(storage.db).create({
    id: "ses_test",
    title: "",
    created_at: "now",
    updated_at: "now",
    model_ref: null,
    permission_mode: "auto-edit",
    status: "idle",
    archived: 0,
  });
  await mkdir(join(root, "boards"));
  await writeFile(join(root, "boards/main.kicad_pcb"), SOURCE);
  await run();
});
afterEach(async () => {
  storage?.close();
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

function context() {
  return {
    ...api.createToolContext(root),
    change: {
      db: storage.db,
      queue: new api.WriteQueue(),
      sessionId: "ses_test",
      turnId: "turn",
      callId: crypto.randomUUID(),
      now: () => "now",
      recorded: () => undefined,
    },
  };
}

async function run(candidate = CANDIDATE, state: Record<string, unknown> = {}, folder = RUN) {
  await mkdir(join(root, folder, "candidate"), { recursive: true });
  await writeFile(join(root, folder, "candidate/main.kicad_pcb"), candidate);
  const document = {
    format: 1,
    kind: "kicad-layout-state",
    runId: "r1",
    tool: "kicad-layout-tool",
    toolVersion: "1.0.0",
    kicad: "10.0.8",
    source: { path: "boards/main.kicad_pcb", sha256: hash(SOURCE), bytes: Buffer.byteLength(SOURCE) },
    candidate: { path: "candidate/main.kicad_pcb", sha256: hash(candidate), memorySha256: "0".repeat(64) },
    editor: { pid: 1 },
    edits: 1,
    objectives: { status: "pass" },
    ...state,
  };
  await writeFile(join(root, folder, "state.json"), JSON.stringify(document, null, 2));
}
const prepare = (args: unknown = { run: RUN }) => {
  const prepare = applyCandidateTool.prepare;
  if (!prepare) throw Error("apply_candidate has no prepare step");
  return prepare(context(), args, signal());
};
const source = () => readFile(join(root, "boards/main.kicad_pcb"), "utf8");
const diffOf = (change: api.PreparedChange) => (change.request as api.FileChangeRequest).diff;

describe("apply_candidate", () => {
  it("prepares a write-class change and applies the candidate's bytes over the source (REQ-FUNC-73b4e5d0)", async () => {
    expect(applyCandidateTool).toMatchObject({ name: "apply_candidate", class: "write" });
    const change = await prepare();
    expect(change.request).toMatchObject({
      tool: "apply_candidate",
      path: "boards/main.kicad_pcb",
      existed: true,
      beforeSha256: hash(SOURCE),
      afterSha256: hash(CANDIDATE),
      bytes: Buffer.byteLength(CANDIDATE),
      protected: false,
    });
    expect(diffOf(change)).toContain("-\t\t(at 140 125)");
    expect(diffOf(change)).toContain("+\t\t(at 124 112 90)");
    expect(await source()).toBe(SOURCE);
    const result = await change.apply(signal());
    expect(result).toMatchObject({ path: "boards/main.kicad_pcb", sha256: hash(CANDIDATE), run: RUN });
    expect(await source()).toBe(CANDIDATE);
    expect(storage.db.prepare("SELECT path,before_sha256,after_sha256,status FROM changes").get()).toEqual({
      path: "boards/main.kicad_pcb",
      before_sha256: hash(SOURCE),
      after_sha256: hash(CANDIDATE),
      status: "applied",
    });
  });

  it("applies through the registry like a write (REQ-FUNC-73b4e5d0)", async () => {
    const registry = new api.ToolRegistry([applyCandidateTool]);
    expect(
      registry
        .available()
        .filter((tool) => tool.class === "write")
        .map((tool) => tool.name),
    ).toContain("apply_candidate");
    const result = await registry.execute(context(), "apply_candidate", { run: RUN }, signal());
    expect(result.isError, result.text).toBe(false);
    expect(await source()).toBe(CANDIDATE);
  });

  it("refuses a source or candidate that changed, before and after preparing (REQ-SEC-c445ab5c)", async () => {
    await writeFile(join(root, "boards/main.kicad_pcb"), `${SOURCE} `);
    await expect(prepare()).rejects.toThrow(/source.*changed|changed.*source/i);
    await writeFile(join(root, "boards/main.kicad_pcb"), SOURCE);
    await writeFile(join(root, RUN, "candidate/main.kicad_pcb"), `${CANDIDATE} `);
    await expect(prepare()).rejects.toThrow(/candidate.*changed/i);
    await writeFile(join(root, RUN, "candidate/main.kicad_pcb"), CANDIDATE);
    const later = await prepare();
    await writeFile(join(root, RUN, "candidate/main.kicad_pcb"), `${CANDIDATE}\n`);
    await expect(later.apply(signal())).rejects.toThrow(/Conflict/);
    await writeFile(join(root, RUN, "candidate/main.kicad_pcb"), CANDIDATE);
    const again = await prepare();
    await writeFile(join(root, "boards/main.kicad_pcb"), `${SOURCE}\n`);
    await expect(again.apply(signal())).rejects.toThrow(/Conflict/);
    expect(await source()).toBe(`${SOURCE}\n`);
    expect(storage.db.prepare("SELECT * FROM changes WHERE status='applied'").all()).toEqual([]);
  });

  it("refuses while KiCad has the source board open (REQ-SEC-e27836d3)", async () => {
    await writeFile(join(root, "boards/~main.kicad_pcb.lck"), "{}");
    await expect(prepare()).rejects.toThrow(/open in KiCad/);
    await rm(join(root, "boards/~main.kicad_pcb.lck"));
    const change = await prepare();
    await writeFile(join(root, "boards/~main.kicad_pcb.lck"), "{}");
    await expect(change.apply(signal())).rejects.toThrow(/open in KiCad/);
    expect(await source()).toBe(SOURCE);
  });

  it("refuses runs, candidates and targets outside the contract (REQ-SEC-8483534b)", async () => {
    const refusals: [string, () => Promise<void>, RegExp][] = [
      [
        "another kind",
        () => run(CANDIDATE, { kind: "kicad-tool-result" }),
        /no kicad-layout state|No enabled provider/,
      ],
      ["format 2", () => run(CANDIDATE, { format: 2 }), /no kicad-layout state|No enabled provider/],
      [
        "candidate outside the run",
        () =>
          run(CANDIDATE, {
            candidate: { path: "../x.kicad_pcb", sha256: hash(CANDIDATE), memorySha256: "0".repeat(64) },
          }),
        /inside the run folder/,
      ],
      ["not a KiCad board", () => run("hello\n"), /not a KiCad board file/],
      ["no edit", () => run(CANDIDATE, { edits: 0 }), /no edit to apply/],
      [
        "objectives failed",
        () => run(CANDIDATE, { objectives: { status: "fail" } }),
        /did not pass its objectives/,
      ],
      [
        "target under .vera",
        () => run(CANDIDATE, { source: { path: ".vera/x.kicad_pcb", sha256: hash(SOURCE), bytes: 1 } }),
        /ignored by the workbench/,
      ],
      [
        "target not a board",
        () => run(CANDIDATE, { source: { path: "boards/notes.txt", sha256: hash(SOURCE), bytes: 1 } }),
        /must be a \.kicad_pcb file/,
      ],
      [
        "target outside the workbench",
        () =>
          run(CANDIDATE, {
            source: { path: join(outside, "main.kicad_pcb"), sha256: hash(SOURCE), bytes: 1 },
          }),
        /workbench|outside/i,
      ],
    ];
    await writeFile(join(root, ".vera/x.kicad_pcb"), SOURCE);
    await writeFile(join(root, "boards/notes.txt"), SOURCE);
    await writeFile(join(outside, "main.kicad_pcb"), SOURCE);
    for (const [label, arrange, message] of refusals) {
      await arrange();
      await expect(prepare(), label).rejects.toThrow(message);
    }
    await expect(prepare({ run: "../elsewhere" }), "run outside").rejects.toThrow(/workbench|outside/i);
    await expect(prepare({ run: "boards" }), "not a run folder").rejects.toThrow(
      /no kicad-layout state|No enabled provider/,
    );
    expect(await source()).toBe(SOURCE);
    expect(await readFile(join(root, ".vera/x.kicad_pcb"), "utf8")).toBe(SOURCE);
    expect(await readFile(join(root, "boards/notes.txt"), "utf8")).toBe(SOURCE);
    expect(await readFile(join(outside, "main.kicad_pcb"), "utf8")).toBe(SOURCE);
    expect(storage.db.prepare("SELECT * FROM changes").all()).toEqual([]);
  });

  it("cuts a long diff and says how many lines it left out (REQ-FUNC-73b4e5d0)", async () => {
    const lines = Array.from({ length: 3000 }, (_, index) => `\t(segment ${index})`).join("\n");
    await run(`(kicad_pcb\n${lines}\n)\n`);
    const change = await prepare();
    const diffLines = diffOf(change).split("\n");
    expect(diffLines.length).toBeLessThanOrEqual(2002);
    expect(diffOf(change)).toMatch(/lines left out/);
  });
});

it("refuses protected candidate inputs before preparation and rechecks the policy on apply", async () => {
  const ctx = { ...context(), permissionMode: () => "bypass" as const, managedRoots: [join(root, RUN)] };
  await expect(applyCandidateTool.prepare?.(ctx, { run: RUN }, signal())).rejects.toThrow(
    /VERA application data/,
  );
  ctx.managedRoots = [];
  const change = await applyCandidateTool.prepare?.(ctx, { run: RUN }, signal());
  ctx.managedRoots = [join(root, RUN)];
  await expect(change?.apply(signal())).rejects.toThrow(/VERA application data/);
  expect(await source()).toBe(SOURCE);
});

it("applies an outside candidate only in Bypass and records its absolute target", async () => {
  await cp(join(root, RUN), join(outside, "run"), { recursive: true });
  const target = join(outside, "main.kicad_pcb");
  await writeFile(target, SOURCE);
  const statePath = join(outside, "run/state.json");
  const state = JSON.parse(await readFile(statePath, "utf8"));
  state.source.path = target;
  await writeFile(statePath, JSON.stringify(state));
  await expect(prepare({ run: join(outside, "run") })).rejects.toThrow();
  const ctx = { ...context(), permissionMode: () => "bypass" as const };
  const change = await prepareApplyCandidate(ctx, { run: join(outside, "run") }, signal());
  expect(change.request).toMatchObject({ path: target.replaceAll("\\", "/") });
  await change.apply(signal());
  expect(await readFile(target, "utf8")).toBe(CANDIDATE);
  expect(await source()).toBe(SOURCE);
});

describe("apply_candidate with FreeCAD candidates", () => {
  const xml = (height: string) =>
    `<?xml version='1.0' encoding='utf-8'?>\n<Document SchemaVersion="4">\n  <Object name="Parameters">\n    <Cell address="B11" content="${height}" alias="componentHeight"/>\n  </Object>\n</Document>\n`;
  const fcstd = (height: string) =>
    Buffer.from(
      zipSync({ "Document.xml": strToU8(xml(height)), "Base.Shape.brp": strToU8(`brep ${height}`) }),
    );
  const SOURCE_FC = fcstd("12 mm");
  const CANDIDATE_FC = fcstd("14 mm");
  const FC_RUN = "mechanical-results/taller";
  async function freecadRun(
    state: Record<string, unknown> = {},
    candidate: Buffer = CANDIDATE_FC,
    folder = FC_RUN,
  ) {
    await mkdir(join(root, folder, "candidate"), { recursive: true });
    await writeFile(join(root, folder, "candidate/case.FCStd"), candidate);
    const document = {
      format: 1,
      kind: "freecad-state",
      runId: "taller",
      operation: "modify",
      source: { path: "mech/case.FCStd", sha256: hash(SOURCE_FC) },
      candidate: { path: "candidate/case.FCStd", sha256: hash(candidate) },
      verdict: "pass",
      changes: ["Parameters.componentHeight: 12 mm -> 14 mm"],
      ...state,
    };
    await writeFile(join(root, folder, "state.json"), JSON.stringify(document));
  }
  const freecad = (args: unknown, plugins: readonly string[] = ["freecad"]) =>
    mergePluginTools(plugins.includes("freecad") ? candidates : [kicadCandidateTool])[0]!.prepare!(
      context(),
      args,
      signal(),
    );
  const model = () => readFile(join(root, "mech/case.FCStd"));
  beforeEach(async () => {
    await mkdir(join(root, "mech"));
    await writeFile(join(root, "mech/case.FCStd"), SOURCE_FC);
    await freecadRun();
  });

  it("writes a modify candidate over its source with a Document.xml diff (REQ-FUNC-a18d892b)", async () => {
    const change = await freecad({ run: FC_RUN });
    expect(change.request).toMatchObject({
      tool: "apply_candidate",
      path: "mech/case.FCStd",
      existed: true,
      beforeSha256: hash(SOURCE_FC),
      afterSha256: hash(CANDIDATE_FC),
    });
    expect(diffOf(change)).toContain('-    <Cell address="B11" content="12 mm"');
    expect(diffOf(change)).toContain('+    <Cell address="B11" content="14 mm"');
    expect(diffOf(change)).toContain("Parameters.componentHeight: 12 mm -> 14 mm");
    expect(Buffer.compare(await model(), SOURCE_FC)).toBe(0);
    await change.apply(signal());
    expect(Buffer.compare(await model(), CANDIDATE_FC)).toBe(0);
    expect(storage.db.prepare("SELECT path,before_sha256,after_sha256,status FROM changes").get()).toEqual({
      path: "mech/case.FCStd",
      before_sha256: hash(SOURCE_FC),
      after_sha256: hash(CANDIDATE_FC),
      status: "applied",
    });
  });

  it("creates a new FCStd from a generate candidate (REQ-FUNC-a18d892b)", async () => {
    await freecadRun({ operation: "generate", source: null }, CANDIDATE_FC, "mechanical-results/new");
    await expect(freecad({ run: "mechanical-results/new" })).rejects.toThrow(/target/);
    const change = await freecad({ run: "mechanical-results/new", target: "mech/box.FCStd" });
    expect(change.request).toMatchObject({ path: "mech/box.FCStd", existed: false, beforeSha256: null });
    expect(diffOf(change)).toContain('+    <Cell address="B11" content="14 mm"');
    await change.apply(signal());
    expect(Buffer.compare(await readFile(join(root, "mech/box.FCStd")), CANDIDATE_FC)).toBe(0);
  });

  it("applies a script candidate to its source, or to a new file when it has none (REQ-FUNC-a18d892b)", async () => {
    await freecadRun({ operation: "script" });
    await expect(freecad({ run: FC_RUN, target: "mech/x.FCStd" })).rejects.toThrow(/no target/);
    await (await freecad({ run: FC_RUN })).apply(signal());
    expect(Buffer.compare(await model(), CANDIDATE_FC)).toBe(0);
    await freecadRun({ operation: "script", source: null }, CANDIDATE_FC, "mechanical-results/part");
    await expect(freecad({ run: "mechanical-results/part" })).rejects.toThrow(/target/);
    await (await freecad({ run: "mechanical-results/part", target: "mech/part.FCStd" })).apply(signal());
    expect(Buffer.compare(await readFile(join(root, "mech/part.FCStd")), CANDIDATE_FC)).toBe(0);
    for (const state of [{ operation: "modify", source: null }, { operation: "generate" }]) {
      await freecadRun(state);
      await expect(freecad({ run: FC_RUN, target: "mech/y.FCStd" })).rejects.toThrow(/source/);
    }
  });

  it("refuses candidates that do not match their state, verdict, target or plugin (REQ-SEC-73d13b5d)", async () => {
    const refusals: [string, () => Promise<unknown>, unknown, RegExp, readonly string[] | undefined][] = [
      ["verdict fail", () => freecadRun({ verdict: "fail" }), { run: FC_RUN }, /did not pass/, ["freecad"]],
      [
        "candidate changed",
        () => freecadRun({ candidate: { path: "candidate/case.FCStd", sha256: "0".repeat(64) } }),
        { run: FC_RUN },
        /candidate changed/,
        ["freecad"],
      ],
      [
        "source changed",
        () => freecadRun({ source: { path: "mech/case.FCStd", sha256: "0".repeat(64) } }),
        { run: FC_RUN },
        /source.*changed/i,
        ["freecad"],
      ],
      [
        "candidate not FCStd",
        () => freecadRun({ candidate: { path: "candidate/case.step", sha256: hash(CANDIDATE_FC) } }),
        { run: FC_RUN },
        /\.FCStd file inside the run folder/,
        ["freecad"],
      ],
      [
        "not a zip",
        () => freecadRun({}, Buffer.from("hello")),
        { run: FC_RUN },
        /not a FreeCAD document/,
        ["freecad"],
      ],
      [
        "target on modify",
        () => freecadRun(),
        { run: FC_RUN, target: "mech/x.FCStd" },
        /target/,
        ["freecad"],
      ],
      ["plugin not loaded", () => freecadRun(), { run: FC_RUN }, /No enabled provider/, ["kicad-layout"]],
      [
        "generate onto an existing file",
        () => freecadRun({ operation: "generate", source: null }),
        { run: FC_RUN, target: "mech/case.FCStd" },
        /already exists/,
        ["freecad"],
      ],
      [
        "generate target not FCStd",
        () => freecadRun({ operation: "generate", source: null }),
        { run: FC_RUN, target: "mech/box.step" },
        /\.FCStd/,
        ["freecad"],
      ],
    ];
    for (const [label, arrange, args, message, plugins] of refusals) {
      await arrange();
      await expect(freecad(args, plugins), label).rejects.toThrow(message);
    }
    expect(Buffer.compare(await model(), SOURCE_FC)).toBe(0);
    expect(storage.db.prepare("SELECT * FROM changes").all()).toEqual([]);
  });

  it("refuses when the source was saved again after preparing (REQ-SEC-73d13b5d)", async () => {
    const change = await freecad({ run: FC_RUN });
    await writeFile(join(root, "mech/case.FCStd"), fcstd("13 mm"));
    await expect(change.apply(signal())).rejects.toThrow(/Conflict/);
  });
});
