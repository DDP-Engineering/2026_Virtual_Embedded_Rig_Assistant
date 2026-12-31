import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as api from "../../../src/libraries/core/src/index.js";
import { mergePluginTools } from "../../../src/libraries/core/src/plugins/tool-modules.js";
import { freecadCandidateTool } from "./candidate.js";
import { place } from "./window.js";

const applyCandidateTool = mergePluginTools([freecadCandidateTool])[0]!;

let root: string;
let storage: api.WorkbenchDatabase;
const signal = () => new AbortController().signal;
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-freecad-apply-"));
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
});
afterEach(async () => {
  storage?.close();
  await rm(root, { recursive: true, force: true });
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
  const freecad = (args: unknown, tool = applyCandidateTool) => tool.prepare!(context(), args, signal());
  const diffOf = (change: api.PreparedChange) => (change.request as api.FileChangeRequest).diff;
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

  it("applies a script candidate to its source, or to a new file when it has none (REQ-FUNC-a18d892b)", async () => {
    await freecadRun({ operation: "script" });
    await expect(freecad({ run: FC_RUN, target: "mech/x.FCStd" })).rejects.toThrow(/no target/);
    await (await freecad({ run: FC_RUN })).apply(signal());
    expect(Buffer.compare(await model(), CANDIDATE_FC)).toBe(0);
    await freecadRun({ operation: "script", source: null }, CANDIDATE_FC, "mechanical-results/part");
    await expect(freecad({ run: "mechanical-results/part" })).rejects.toThrow(/target/);
    const change = await freecad({ run: "mechanical-results/part", target: "mech/part.FCStd" });
    expect(change.request).toMatchObject({ path: "mech/part.FCStd", existed: false, beforeSha256: null });
    expect(diffOf(change)).toContain('+    <Cell address="B11" content="14 mm"');
    await change.apply(signal());
    expect(Buffer.compare(await readFile(join(root, "mech/part.FCStd")), CANDIDATE_FC)).toBe(0);
    await freecadRun({ operation: "modify", source: null });
    await expect(freecad({ run: FC_RUN, target: "mech/y.FCStd" })).rejects.toThrow(/no source/);
    await freecadRun({ operation: "generate", source: null });
    await expect(freecad({ run: FC_RUN, target: "mech/y.FCStd" })).rejects.toThrow(/no freecad state/);
  });

  it("refuses candidates that do not match their state, verdict, target or plugin (REQ-SEC-73d13b5d)", async () => {
    const refusals: [string, () => Promise<unknown>, unknown, RegExp][] = [
      ["verdict fail", () => freecadRun({ verdict: "fail" }), { run: FC_RUN }, /did not pass/],
      [
        "candidate changed",
        () => freecadRun({ candidate: { path: "candidate/case.FCStd", sha256: "0".repeat(64) } }),
        { run: FC_RUN },
        /candidate changed/,
      ],
      [
        "source changed",
        () => freecadRun({ source: { path: "mech/case.FCStd", sha256: "0".repeat(64) } }),
        { run: FC_RUN },
        /source.*changed/i,
      ],
      [
        "candidate not FCStd",
        () => freecadRun({ candidate: { path: "candidate/case.step", sha256: hash(CANDIDATE_FC) } }),
        { run: FC_RUN },
        /\.FCStd file inside the run folder/,
      ],
      ["not a zip", () => freecadRun({}, Buffer.from("hello")), { run: FC_RUN }, /not a FreeCAD document/],
      ["target on modify", () => freecadRun(), { run: FC_RUN, target: "mech/x.FCStd" }, /target/],
      [
        "new model onto an existing file",
        () => freecadRun({ operation: "script", source: null }),
        { run: FC_RUN, target: "mech/case.FCStd" },
        /already exists/,
      ],
      [
        "new target not FCStd",
        () => freecadRun({ operation: "script", source: null }),
        { run: FC_RUN, target: "mech/box.step" },
        /\.FCStd/,
      ],
    ];
    for (const [label, arrange, args, message] of refusals) {
      await arrange();
      await expect(freecad(args), label).rejects.toThrow(message);
    }
    await freecadRun();
    const other = { ...freecadCandidateTool, matches: async () => false };
    await expect(freecad({ run: FC_RUN }, mergePluginTools([other])[0])).rejects.toThrow(
      /No enabled provider/,
    );
    expect(Buffer.compare(await model(), SOURCE_FC)).toBe(0);
    expect(storage.db.prepare("SELECT * FROM changes").all()).toEqual([]);
  });

  describe("with VERA Link in FreeCAD", () => {
    const servers: ChildProcess[] = [];
    const { prefix } = place;
    const stub = fileURLToPath(new URL("../../../tests/support/freecad-window-stub.mjs", import.meta.url));
    const asked = () => readFile(join(root, "asked.txt"), "utf8").catch(() => "");
    beforeEach(() => {
      place.prefix = `vera-apply-${process.pid}-${crypto.randomUUID().slice(0, 8)}-`;
    });
    afterEach(async () => {
      place.prefix = prefix;
      for (const server of servers.splice(0)) {
        server.kill();
        if (server.exitCode === null && server.signalCode === null)
          await new Promise((done) => server.once("exit", done));
      }
    });
    async function open(behavior: string, path = join(root, "mech/case.FCStd")) {
      const pipe = `${place.base}${place.prefix}${servers.length + 1}`;
      const server = spawn(process.execPath, [stub, pipe, behavior, path, join(root, "asked.txt")]);
      servers.push(server);
      await new Promise((done) => server.stdout?.once("data", done));
    }

    it("writes an open document without unsaved changes and lets FreeCAD load it (REQ-FUNC-a18d892b)", async () => {
      await open("saved");
      const written = await (await freecad({ run: FC_RUN })).apply(signal());
      expect(written.freecad).toMatch(/loaded the new version.*Undo/);
      expect(Buffer.compare(await model(), CANDIDATE_FC)).toBe(0);
      expect(await asked()).toBe("status status status status reload ");
    });

    it("never writes below unsaved work, also when it began after the approval (REQ-SEC-73d13b5d)", async () => {
      await open("answers");
      await expect(freecad({ run: FC_RUN })).rejects.toThrow(/unsaved changes.*saves or closes.*live apply/);
      servers.pop()?.kill();
      place.prefix = `vera-apply-${process.pid}-later-`;
      const change = await freecad({ run: FC_RUN });
      await open("answers");
      await expect(change.apply(signal())).rejects.toThrow(/unsaved changes/);
      expect(Buffer.compare(await model(), SOURCE_FC)).toBe(0);
    });

    it("refuses while FreeCAD does not say what is open or the user edits a feature (REQ-SEC-73d13b5d)", async () => {
      await open("editing");
      await expect(freecad({ run: FC_RUN })).rejects.toThrow(/editing a feature/);
      servers.pop()?.kill();
      for (const behavior of ["silent", "closes"]) {
        place.prefix = `vera-apply-${process.pid}-${behavior}-`;
        await open(behavior);
        await expect(freecad({ run: FC_RUN }), behavior).rejects.toThrow(/does not say/);
        servers.pop()?.kill();
      }
    }, 20_000);

    it("does not ask FreeCAD to load another document, and says when loading failed (REQ-FUNC-a18d892b)", async () => {
      await open("answers", join(root, "mech/other.FCStd"));
      const written = await (await freecad({ run: FC_RUN })).apply(signal());
      expect(written).not.toHaveProperty("freecad");
      expect(await asked()).not.toContain("reload");
      await writeFile(join(root, "mech/case.FCStd"), SOURCE_FC);
      await open("keeps");
      const kept = await (await freecad({ run: FC_RUN })).apply(signal());
      expect(kept.freecad).toMatch(/still show the old version.*close the document/);
      expect(Buffer.compare(await model(), CANDIDATE_FC)).toBe(0);
    });
  });

  it("does not write a change that was proven on a snapshot over the snapshot (REQ-FUNC-a18d892b)", async () => {
    await freecadRun({ live: { files: [] } });
    await expect(freecad({ run: FC_RUN })).rejects.toThrow(/live apply/);
  });

  it("refuses when the source was saved again after preparing (REQ-SEC-73d13b5d)", async () => {
    const change = await freecad({ run: FC_RUN });
    await writeFile(join(root, "mech/case.FCStd"), fcstd("13 mm"));
    await expect(change.apply(signal())).rejects.toThrow(/Conflict/);
  });
});
