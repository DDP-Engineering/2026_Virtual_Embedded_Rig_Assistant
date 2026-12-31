import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, normalize } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { classifyCommand, type PluginManifest } from "@vera/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  bench,
  folder,
  freecad,
  python,
  type Result,
  run,
  sha256,
  source,
  windows,
} from "../support/freecad.js";

const support = (name: string) => fileURLToPath(new URL(`../support/${name}`, import.meta.url));
interface Document {
  name: string;
  path: string | null;
  unsaved: boolean;
}
interface Window {
  pid: number;
  documents?: Document[];
  code?: string;
  editing?: { object: string } | null;
}

it("reads the open window without asking and asks before it touches FreeCAD's add-on folder (REQ-SEC-b23e2213)", async () => {
  const manifest: PluginManifest = parse(await readFile(join(source, "plugin.yaml"), "utf8"));
  const risk = (args: string[]) => classifyCommand(manifest.rules ?? [], "freecad-tool", args).risk;
  for (const what of ["status", "selection", "picture", "snapshot"])
    expect(risk(["live", what]), what).toBe("safe");
  expect(risk(["live", "snapshot", "--document", "a.FCStd"])).toBe("safe");
  for (const what of ["install", "remove"]) expect(risk(["link", what]), what).toBe("device-write");
  expect(risk(["live", "apply", "--run", "mechanical-results/a", "--state", "0123456789ab"])).toBe(
    "device-write",
  );
  expect(risk(["live", "--document", "status", "apply"])).not.toBe("safe");
  const note = manifest.rules?.find((rule) => rule.match === "freecad-tool live apply *")?.note;
  expect(note).toMatch(/open in your FreeCAD.*Undo.*not save.*with your rights.*not confined/);
});

describe("live operations against a stand-in window", () => {
  let dir = "";
  let prefix = "";
  const servers: ChildProcess[] = [];
  beforeAll(async () => {
    dir = await bench();
  });
  afterEach(async () => {
    for (const server of servers.splice(0)) {
      server.kill();
      if (server.exitCode === null && server.signalCode === null)
        await new Promise((done) => server.once("exit", done));
    }
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  async function open(...behaviors: string[]) {
    prefix = `vera-test-${process.pid}-${Math.random().toString(36).slice(2, 8)}-`;
    const user = process.getuid?.();
    const base = windows
      ? "\\\\.\\pipe\\"
      : `${existsSync(`/run/user/${user}`) ? `/run/user/${user}` : tmpdir()}/`;
    for (const [index, behavior] of behaviors.entries()) {
      const file = join(dir, index === 0 ? "beam.FCStd" : "draft-wire.FCStd");
      const server = spawn(process.execPath, [
        support("freecad-window-stub.mjs"),
        `${base}${prefix}${index + 1}`,
        behavior,
        file,
      ]);
      servers.push(server);
      await new Promise((done) => server.stdout?.once("data", done));
    }
  }
  let running = "{}";
  const live = (...args: string[]) =>
    run(dir, ["live", ...args], {
      VERA_TEST: "1",
      VERA_FREECAD_TEST_WINDOWS: prefix,
      VERA_FREECAD_TEST_RUNNING: running,
    });
  const error = (...args: string[]) => {
    const r = live(...args);
    return [r.code, r.doc.status, r.doc.errors?.[0]?.code];
  };

  it("lists the open documents, the selection and copies a document into a run folder (REQ-FUNC-46cad73a)", async () => {
    await open("answers");
    const status = live("status");
    expect(status.code, status.stdout + status.stderr).toBe(0);
    expect(status.doc).toMatchObject({ connected: true });
    expect((status.doc.windows as Window[])[0]?.documents?.[0]).toMatchObject({
      name: "Plate",
      unsaved: true,
    });
    expect(status.stdout).not.toContain("pipe");
    expect(live("selection").doc).toMatchObject({
      units: "mm",
      selection: [{ object: "Drilled", element: "Face7" }],
    });
    const copy = live("snapshot", "--document", "beam.FCStd", "--run-id", "copy");
    expect(copy.doc).toMatchObject({ status: "completed", verdict: "not-evaluated" });
    expect(copy.doc.model).toBe("mechanical-results/copy/snapshot/beam.FCStd");
    expect(sha256(await readFile(join(dir, copy.doc.model as string)))).toBe(
      sha256(await readFile(join(dir, "beam.FCStd"))),
    );
    const result = await folder(dir, copy.doc);
    expect(result).toMatchObject({ operation: "live-snapshot", snapshot: { model: "snapshot/beam.FCStd" } });
    const shown = await readFile(join(dir, copy.doc.folder, "report.md"), "utf8");
    expect(shown).toContain("the FreeCAD window that the user had open");
    expect(shown).not.toContain("safe mode");
    expect(error("snapshot", "--run-id", "copy")).toEqual([2, "refused", "output"]);
  }, 60_000);

  it("counts a window that does not answer, and shortens a long answer (REQ-FUNC-46cad73a)", async () => {
    for (const [behavior, code] of [
      ["silent", "busy"],
      ["old", "addon-version"],
    ] as const) {
      await open("answers", behavior);
      expect(error("selection"), behavior).toEqual([2, "refused", "several-windows"]);
      expect(live("selection", "--document", "beam.FCStd").doc, behavior).toMatchObject({ pid: 1 });
      expect(error("selection", "--document", "draft-wire.FCStd"), behavior).toEqual([2, "refused", code]);
    }
    await open("many");
    for (const [what, list] of [
      ["selection", "selection"],
      ["status", "documents"],
    ] as const) {
      const r = live(what);
      expect(r.stdout.length, what).toBeLessThanOrEqual(11_000);
      expect((r.doc.omitted as Record<string, number>)[list], what).toBeGreaterThan(5);
    }
  }, 90_000);

  it("counts a FreeCAD window in which the add-on does not run (REQ-FUNC-46cad73a)", async () => {
    await open("answers");
    running = JSON.stringify({ 1: join(dir, "freecad"), 9: join(dir, "freecad") });
    try {
      expect(live("status").doc.windows).toMatchObject([{ pid: 1 }, { pid: 9, code: expect.any(String) }]);
      expect(error("selection")).toEqual([2, "refused", "several-windows"]);
      expect(live("selection", "--document", "beam.FCStd").doc).toMatchObject({ pid: 1 });
      expect(live("selection", "--document", "other.FCStd").doc.errors?.[0]?.message).toContain("window 9");
    } finally {
      running = "{}";
    }
  }, 60_000);

  it("answers the status without a FreeCAD on this computer (REQ-FUNC-46cad73a)", () => {
    const none = { VERA_TEST: "1", VERA_FREECAD_TEST_WINDOWS: "vera-none-", VERA_FREECAD_TEST_RUNNING: "{}" };
    const r = run(dir, ["live", "status"], { ...none, VERA_PROGRAM_FREECADCMD: join(dir, "missing") });
    expect([r.code, r.doc.connected, (r.doc.reason as { code: string }).code]).toEqual([0, false, "engine"]);
  });

  it("needs the document's name when two windows are open (REQ-FUNC-46cad73a)", async () => {
    await open("answers", "answers");
    expect(live("status").doc.windows).toHaveLength(2);
    expect(error("selection")).toEqual([2, "refused", "several-windows"]);
    expect(live("selection", "--document", "draft-wire.FCStd").doc).toMatchObject({ pid: 2 });
    expect(error("selection", "--document", "other.FCStd")).toEqual([2, "refused", "no-document"]);
  }, 60_000);

  /** A passing change on a snapshot, as a run writes it. */
  async function proven(id: string, change: Record<string, unknown> = {}) {
    const copy = live("snapshot", "--document", "beam.FCStd", "--run-id", `${id}-copy`);
    const model = copy.doc.model as string;
    const file = {
      path: model,
      document: join(dir, "beam.FCStd"),
      name: "Plate",
      sha256: sha256(await readFile(join(dir, model))),
    };
    const script = "print(1)\n";
    const state = {
      format: 1,
      kind: "freecad-state",
      runId: id,
      operation: "script",
      verdict: "pass",
      live: {
        files: [file],
        scriptName: "pin.py",
        scriptSha256: sha256(Buffer.from(script)),
        parameters: {},
        seconds: 1,
        objects: {},
        ...change,
      },
    };
    const run = join(dir, "mechanical-results", id);
    await mkdir(run, { recursive: true });
    await writeFile(join(run, "script.py"), script);
    await writeFile(join(run, "state.json"), JSON.stringify(state));
    const hash = sha256(await readFile(join(run, "state.json"))).slice(0, 12);
    return {
      model,
      args: ["apply", "--run", `mechanical-results/${id}`, "--state", hash, "--time-limit", "5"],
    };
  }

  it("sends exactly the change that was approved (REQ-SEC-02535efa, REQ-FUNC-f2f027bc)", async () => {
    await open("answers");
    const { args, model } = await proven("sent");
    const applied = live(...args);
    expect(applied.code, applied.stdout + applied.stderr).toBe(0);
    expect(applied.doc).toMatchObject({
      operation: "live-apply",
      undo: "VERA: pin.py",
      document: { name: "Plate" },
    });
    const plan = JSON.parse(applied.doc.printed as string);
    expect(plan).toMatchObject({
      operation: "script",
      scriptName: "pin.py",
      files: [{ document: join(dir, "beam.FCStd") }],
    });
    const run = join(dir, "mechanical-results", "sent");
    await writeFile(join(run, "script.py"), "print(2)\n");
    expect(error(...args)).toEqual([2, "refused", "run"]);
    await writeFile(join(run, "script.py"), "print(1)\n");
    const state = await readFile(join(run, "state.json"), "utf8");
    await writeFile(join(run, "state.json"), state.replace('"parameters":{}', '"parameters":{"a":1}'));
    expect(error(...args)).toEqual([2, "refused", "run"]);
    await writeFile(join(run, "state.json"), state);
    await writeFile(join(dir, model), "other");
    expect(error(...args)).toEqual([2, "refused", "run"]);
    expect(error("apply", "--run", "mechanical-results/sent-copy", "--state", "0".repeat(12))).toEqual([
      2,
      "refused",
      "run",
    ]);
  }, 60_000);

  it("says that nobody knows the result when the connection ends or no answer comes (REQ-FUNC-f2f027bc)", async () => {
    await open("answers");
    const { args } = await proven("lost");
    for (const [behavior, expected] of [
      ["changed", [2, "refused", "changed"]],
      ["dies", [3, "failed", "closed"]],
      ["sleeps", [3, "failed", "no-answer"]],
    ] as const) {
      servers.splice(0).forEach((server) => {
        server.kill();
      });
      await open(behavior);
      const r = live(...args);
      expect([r.code, r.doc.status, r.doc.errors?.[0]?.code], behavior).toEqual(expected);
      if (r.code === 3)
        expect(r.doc.errors?.[0]?.message).toMatch(/did not confirm the change.*may be in the document/);
    }
  }, 60_000);

  it("names what is wrong with the connection and leaves no run folder (REQ-FUNC-46cad73a)", async () => {
    const cases: [string, unknown[]][] = [
      ["old", [2, "refused", "addon-version"]],
      ["silent", [2, "refused", "busy"]],
      ["endless", [2, "refused", "message"]],
      ["dies", [2, "refused", "closed"]],
      ["forgets", [3, "failed", "output"]],
    ];
    for (const [behavior, expected] of cases) {
      await open(behavior);
      expect(error("snapshot", "--run-id", behavior), behavior).toEqual(expected);
      expect(existsSync(join(dir, "mechanical-results", behavior))).toBe(false);
    }
    const left = existsSync(join(dir, "mechanical-results"))
      ? await readdir(join(dir, "mechanical-results"))
      : [];
    expect(left.filter((name) => name.startsWith("."))).toEqual([]);
  }, 120_000);
});

const gui = join(dirname(freecad ?? "."), windows ? "freecad.exe" : "freecad");

describe.runIf(freecad)("the add-on's folder with FreeCAD", () => {
  it("installs and removes only its own files, and says why no window answers (REQ-SEC-b23e2213, REQ-FUNC-46cad73a)", async () => {
    const dir = await bench();
    try {
      const home = join(dir, "home");
      await mkdir(home);
      const env = {
        FREECAD_USER_HOME: home,
        VERA_TEST: "1",
        VERA_FREECAD_TEST_WINDOWS: `vera-none-${process.pid}-`,
        VERA_FREECAD_TEST_RUNNING: "{}",
      };
      const reason = () => (run(dir, ["live", "status"], env).doc.reason as { code: string }).code;
      expect(reason()).toBe("not-installed");
      const installed = run(dir, ["link", "install"], env);
      expect(installed.code, installed.stdout + installed.stderr).toBe(0);
      const [addon] = installed.doc.folders as [string];
      expect(basename(addon)).toBe("VERALink");
      expect(addon.toLowerCase()).toContain(home.toLowerCase());
      const own = ["InitGui.py", "vera_link.py", "vera_link_answers.py", "vera_link_apply.py"];
      const files = [...own, "vera_facts.py", "vera_modify.py", "vera_ops.py", "vera_script.py"].sort();
      expect((await readdir(addon)).sort()).toEqual(files);
      expect(reason()).toBe("not-running");
      env.VERA_FREECAD_TEST_RUNNING = JSON.stringify({ 7: gui });
      expect(reason()).toBe("not-loaded");
      await writeFile(join(addon, "off"), "");
      expect(reason()).toBe("switched-off");
      expect(run(dir, ["live", "selection"], env).code).toBe(2);
      await writeFile(join(addon, "vera_link.py"), "old");
      await mkdir(join(addon, "__pycache__"));
      await writeFile(join(addon, "__pycache__", "vera_link.cpython-311.pyc"), "x");
      expect(run(dir, ["link", "install"], env).doc.addon).toBe(installed.doc.addon);
      await writeFile(join(addon, "mine.txt"), "mine");
      expect(run(dir, ["link", "remove"], env).doc.kept).toEqual([join(addon, "mine.txt")]);
      expect(await readdir(addon)).toEqual(["mine.txt"]);
      await rm(join(addon, "mine.txt"));
      // The version that runs decides, not the one that this tool uses.
      const other = run(dir, ["link", "install"], { ...env, VERA_PROGRAM_FREECADCMD: join(dir, "missing") });
      expect(other.doc.folders, other.stdout).toEqual([addon]);
      expect(run(dir, ["link", "remove"], env).doc.status).toBe("completed");
      expect(existsSync(addon)).toBe(false);
      expect(run(dir, ["link", "remove"], env).doc.message).toContain("not installed");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe.runIf(freecad && process.env.VERA_TEST_FREECAD_WINDOW === "1")("a real FreeCAD window", () => {
  let dir = "";
  let env: Record<string, string> = {};
  let program: ChildProcess;
  let version = "";
  beforeAll(async () => {
    dir = await bench();
    env = { FREECAD_USER_HOME: join(dir, "home") };
    await mkdir(join(dir, "home"));
    const installed = run(dir, ["link", "install"], {
      ...env,
      VERA_TEST: "1",
      VERA_FREECAD_TEST_RUNNING: "{}",
    });
    expect(installed.code, installed.stdout).toBe(0);
    version = installed.doc.addon as string;
    start();
    await inside(plate);
  }, 120_000);
  afterAll(async () => {
    await stop();
    await rm(dir, { recursive: true, force: true });
  }, 60_000);

  function start() {
    program = spawn(gui, [support("freecad-window.py")], {
      cwd: dir,
      stdio: "ignore",
      env: { ...process.env, ...env, VERA_TEST_WINDOW_FOLDER: dir },
    });
  }
  async function stop() {
    await inside(
      "from PySide import QtCore, QtWidgets\nfor name in list(App.listDocuments()): App.closeDocument(name)\nQtCore.QTimer.singleShot(200, QtWidgets.QApplication.instance().quit)",
    );
    await Promise.race([new Promise((done) => program.once("exit", done)), wait(20_000)]);
    program.kill();
  }

  /** Runs Python in the window's main thread and returns what it prints. */
  async function inside(code: string) {
    await writeFile(join(dir, "do.new"), code);
    await rename(join(dir, "do.new"), join(dir, "do.py"));
    for (let tries = 0; tries < 900 && !existsSync(join(dir, "do.out")); tries++) await wait(100);
    const printed = readFileSync(join(dir, "do.out"), "utf8");
    rmSync(join(dir, "do.out"));
    expect(printed).not.toContain("Traceback");
    return printed.trim().split(/\r?\n/);
  }
  const live = (...args: string[]) => {
    const r = run(
      dir,
      ["live", ...args, ...(args[0] === "status" ? [] : ["--document", "plate.FCStd"])],
      env,
    );
    expect(r.code, r.stdout + r.stderr).toBe(0);
    return r.doc;
  };
  /** FreeCAD or a virus scanner can still hold the file for a moment. */
  async function saved() {
    for (let tries = 0; ; tries++)
      try {
        return sha256(await readFile(join(dir, "plate.FCStd")));
      } catch (error) {
        if (tries === 50) throw error;
        await wait(100);
      }
  }
  const window = () => ((live("status").windows ?? []) as Window[]).find((w) => w.pid === program.pid);
  /** Runs an operation on a fresh snapshot; its summary names the command that repeats the change in the window. */
  const prove = (operation: string, ...args: string[]) => {
    const r = run(dir, [operation, "--model", live("snapshot").model as string, ...args], env);
    expect([r.code, r.doc.verdict], r.stdout + r.stderr).toEqual([0, "pass"]);
    return r.doc;
  };
  const repeat = (proof: Result) =>
    run(dir, (proof.applyInFreecad as string).match(/(?<=")[^"]+(?=")|[^\s"]+/g)?.slice(1) ?? [], env);
  const apply = (proof: Result) => {
    const r = repeat(proof);
    expect(r.code, r.stdout + r.stderr).toBe(0);
    return r.doc;
  };
  const refused = (proof: Result) => {
    const r = repeat(proof);
    expect(r.code, r.stdout + r.stderr).not.toBe(0);
    return r.doc;
  };
  const reloading = `
import json, sys
sys.path.insert(0, sys.argv[1])
from freecad_support import live
name = next(name for pid, name in live._pipes() if pid == int(sys.argv[2]))
print(json.dumps(live.ask(name, "reload", 30.0, document=sys.argv[3])))
`;
  const state =
    "print(doc.UndoCount, doc.UndoNames, Gui.getDocument(doc.Name).Modified, doc.FileName, doc.Label)";
  const plate = `
doc = App.newDocument("Plate")
block, bore = doc.addObject("Part::Box", "Block"), doc.addObject("Part::Cylinder", "Bore")
block.Length, block.Width, block.Height = 40, 30, 6
bore.Radius, bore.Height, bore.Placement.Base = 2.1, 6, App.Vector(10, 8, 0)
drilled = doc.addObject("Part::Cut", "Drilled")
drilled.Base, drilled.Tool = block, bore
group = doc.addObject("App::Part", "Group")
group.Placement.Base = App.Vector(100, 0, 0)
group.addObject(drilled)
sketch = doc.addObject("Sketcher::SketchObject", "Outline")
doc.recompute()
doc.saveAs(FOLDER + "/plate.FCStd")
Gui.getDocument(doc.Name).activeView().viewIsometric()
Gui.SendMsgToActiveView("ViewFit")
Gui.SendMsgToActiveView("Save")
`;

  it("names the diameter and place of a selected hole (REQ-FUNC-46cad73a)", async () => {
    expect(window()?.documents?.[0]).toMatchObject({ name: "Plate", unsaved: false });
    await inside(`
face = next(i for i, f in enumerate(drilled.Shape.Faces, 1) if type(f.Surface).__name__ == "Cylinder")
Gui.Selection.addSelection(doc.Name, "Group", f"Drilled.Face{face}")
Gui.Selection.addSelection(doc.Name, "Bore")`);
    const [hole, bore] = live("selection").selection as Record<string, unknown>[];
    expect(hole).toMatchObject({
      object: "Drilled",
      inside: "Group",
      kind: "face",
      surface: "Cylinder",
      hole: true,
    });
    expect(hole).toMatchObject({ diameter: 4.2, length: 6, center: [110, 8, 3] });
    expect(bore).toMatchObject({ object: "Bore", kind: "object", solids: 1 });
    const picture = live("picture");
    expect(existsSync(join(dir, picture.folder, "views", "window.png"))).toBe(true);
  }, 60_000);

  it("copies unsaved changes and leaves the open document as it was (REQ-FUNC-46cad73a)", async () => {
    await inside(
      'doc.UndoMode = 1\ndoc.openTransaction("longer")\nblock.Length = 44\ndoc.recompute()\ndoc.commitTransaction()',
    );
    const [before] = await inside(state);
    const file = await saved();
    const copy = live("snapshot");
    expect(await inside(state)).toEqual([before]);
    expect(before).toContain("longer");
    expect(await saved()).toBe(file);
    const seen = run(dir, ["inspect", "--model", copy.model as string], env);
    const objects = (await folder(dir, seen.doc)).objects as { name: string; bbox: number[] }[];
    expect(objects.find((o) => o.name === "Drilled")?.bbox).toEqual([100, 0, 0, 144, 30, 6]);
  }, 60_000);

  it("puts a proven parameter change into the open document as one Undo step (REQ-FUNC-f2f027bc)", async () => {
    await inside('Gui.SendMsgToActiveView("Save")');
    const [before] = await inside(state);
    const file = await saved();
    const proof = prove(
      "modify",
      "--json",
      JSON.stringify({ changes: [{ target: "Bore.Radius", value: "2.15 mm" }] }),
      "--results-dir",
      "my results",
    );
    expect(proof.seconds).toBeLessThan(1);
    expect(apply(proof)).toMatchObject({ status: "completed", undo: "VERA: Bore.Radius" });
    const [after, radius] = await inside(
      `${state}\nprint(round(drilled.Shape.Volume - 44 * 30 * 6 + 6 * 3.14159265 * 2.15 ** 2, 3))`,
    );
    expect(after).toContain("VERA: Bore.Radius");
    expect(after).toContain("True");
    expect(Number(radius)).toBeCloseTo(0, 6);
    expect(await saved()).toBe(file);
    const again = refused(proof);
    expect(again).toMatchObject({ status: "refused", errors: [{ code: "changed" }] });
    const [undone] = await inside(`doc.undo()\ndoc.recompute()\n${state}\n`);
    expect(undone?.split(" True ")[0]).toBe(before?.split(" False ")[0]);
    expect(apply(proof).status).toBe("completed");
    await inside('doc.undo()\ndoc.recompute()\nGui.SendMsgToActiveView("Save")');
  }, 120_000);

  it("puts a script's change in only when it gives what was proven, else the document is as before (REQ-FUNC-f2f027bc)", async () => {
    const objects =
      "print([o.Name for o in doc.Objects], [o.Name for o in doc.Objects if 'Touched' in o.State], block.Length)";
    const script = (name: string, text: string) => writeFile(join(dir, name), text);
    await script(
      "pin.py",
      'import FreeCAD\nFreeCAD.newDocument("Scratch")\npin = doc.addObject("Part::Box", "Pin")\npin.Placement.Base = Vector(0, 0, parameters.length("height"))\n',
    );
    const pin = prove(
      "script",
      "--script",
      "pin.py",
      "--json",
      JSON.stringify({ parameters: { height: "20 mm" } }),
    );
    await inside(
      'block.ViewObject.Visibility = True\nline = doc.addObject("Part::Feature", "Line")\nimport Part\nline.Shape = Part.makePolygon([App.Vector(0, 0, 0), App.Vector(9, 0, 0)])\ndoc.recompute()',
    );
    expect(refused(pin).errors?.[0]?.code).toBe("changed");
    const drawn = prove(
      "script",
      "--script",
      "pin.py",
      "--json",
      JSON.stringify({ parameters: { height: "20 mm" } }),
    );
    await inside(
      "line.Shape = Part.makePolygon([App.Vector(0, 0, 0), App.Vector(0, 9, 0)])\ndoc.recompute()",
    );
    expect(refused(drawn).errors?.[0]?.code).toBe("changed");
    await inside('doc.removeObject("Line")\ndoc.recompute()');
    // Looking at the model is no change of it.
    await inside(
      'block.Visibility = True\nGui.Selection.addSelection(doc.Name, "Block")\nGui.getDocument(doc.Name).activeView().viewTop()',
    );
    expect(apply(pin)).toMatchObject({ status: "completed", undo: "VERA: pin.py" });
    expect(
      await inside(
        "print(doc.Pin.Placement.Base.z, doc.UndoNames[0])\ndoc.undo()\ndoc.recompute()\nprint(doc.getObject('Pin'))",
      ),
    ).toEqual(["20.0 VERA: pin.py", "None"]);
    await inside('Gui.SendMsgToActiveView("Save")');
    const before = await inside(`${state}\n${objects}`);
    const other =
      'import FreeCAD\ndoc.addObject("Part::Box", "Pin")\nif FreeCAD.GuiUp:\n    doc.Block.Length = 90\n';
    await script("other.py", other);
    await script(
      "stops.py",
      `${other}    doc.addObject("Part::Box", "Rest")\n    print("so far")\n    raise ValueError("no")\n`,
    );
    await script("steps.py", `${other}    doc.commitTransaction()\n`);
    await script("saves.py", `${other}    doc.save()\n`);
    await script("undoes.py", `${other}    doc.undo()\n`);
    const fillet = `${other.replace("doc.Block.Length = 90", 'bad = doc.addObject("Part::Fillet", "Bad")')}    bad.Base, bad.Edges = doc.Block, [(1, 100.0, 100.0)]\n`;
    await script("fails.py", fillet);
    await script(
      "first.py",
      'import FreeCAD\nif FreeCAD.GuiUp:\n    raise ValueError("at once")\ndoc.addObject("Part::Box", "Pin")\n',
    );
    for (const [name, message] of [
      ["steps.py", /as before.*uses commitTransaction: .*leave Undo steps, saving/],
      ["saves.py", /as before.*uses save: /],
      ["undoes.py", /as before.*uses undo: /],
      ["fails.py", /as before.*Bad/],
      ["first.py", /as before.*line 3: ValueError: at once/],
      ["other.py", /as before.*Block has a volume/],
      ["stops.py", /as before.*line 7: ValueError: no/],
    ] as const) {
      const failed = refused(prove("script", "--script", name));
      expect(failed).toMatchObject({ status: "failed", errors: [{ code: "failed-change" }] });
      expect(failed.errors?.[0]?.message).toMatch(message);
      expect(await inside(`${state}\n${objects}`)).toEqual(before);
    }
    // Nothing stays open that would take in the user's next edit.
    expect(
      await inside(
        'print(App.getActiveTransaction(), doc.HasPendingTransaction, "Scratch" in App.listDocuments())',
      ),
    ).toEqual(["None False False"]);
    const sneaky = 'import FreeCAD\ndoc.addObject("Part::Box", "Pin")\nif FreeCAD.GuiUp:\n';
    await script("writes.py", `${sneaky}    getattr(doc, "sa" + "ve")()\n`);
    const writes = refused(prove("script", "--script", "writes.py"));
    expect(writes.errors?.[0]?.message).toMatch(
      /as before.*wrote the file .*plate\.FCStd.*save the document again/,
    );
    await inside('Gui.SendMsgToActiveView("Save")');
    await script(
      "other-document.py",
      `${sneaky}    FreeCAD.getDocument("Mine").addObject("Part::Box", "Extra")\n`,
    );
    await inside('mine = App.newDocument("Mine")\nmine.UndoMode = 1\nApp.setActiveDocument(doc.Name)');
    const stranger = refused(prove("script", "--script", "other-document.py"));
    expect(stranger.errors?.[0]?.message).toMatch(/as before.*changed the document Mine/);
    expect(await inside('print(len(mine.Objects))\nApp.closeDocument("Mine")')).toEqual(["0"]);
    // What a script does behind the back of the Undo list cannot be taken back, and the message says so.
    await script(
      "behind.py",
      'import FreeCAD\ndoc.addObject("Part::Box", "Pin")\nif FreeCAD.GuiUp:\n    getattr(doc, "commit" + "Transaction")()\n    doc.addObject("Part::Box", "Rest")\n    raise ValueError("no")\n',
    );
    const behind = refused(prove("script", "--script", "behind.py"));
    expect(behind.errors?.[0]?.message).toMatch(/still in plate: close it without saving/);
    await inside('doc.removeObject("Rest")\ndoc.recompute()\nGui.SendMsgToActiveView("Save")');
  }, 120_000);

  it("refuses after a change by the user and while a sketch is being edited (REQ-FUNC-f2f027bc)", async () => {
    const proof = prove(
      "script",
      "--script",
      "pin.py",
      "--json",
      JSON.stringify({ parameters: { height: "20 mm" } }),
    );
    await inside('Gui.getDocument(doc.Name).setEdit("Outline")');
    expect(refused(proof).errors?.[0]?.code).toBe("editing");
    await inside(
      "Gui.getDocument(doc.Name).resetEdit()\nfrom PySide import QtWidgets\nasked = QtWidgets.QDialog(Gui.getMainWindow())\nasked.setModal(True)\nasked.show()",
    );
    expect(refused(proof).errors?.[0]?.code).toBe("editing");
    await inside("asked.close()");
    for (const change of [
      "block.Height = 7",
      'extra = doc.addObject("Part::Box", "Extra")',
      'doc.removeObject("Extra")\nblock.Height = 8',
    ]) {
      const [now] = await inside(`${change}\ndoc.recompute()\n${state}`);
      expect(refused(proof).errors?.[0]?.code, change).toBe("changed");
      expect(await inside(state)).toEqual([now]);
    }
    await inside("block.Height = 6\ndoc.recompute()");
    expect(apply(proof).status).toBe("completed");
    await inside('doc.undo()\ndoc.recompute()\nGui.SendMsgToActiveView("Save")');
  }, 120_000);

  it("loads a file that VERA wrote and keeps the view, but never drops unsaved work (REQ-FUNC-a18d892b)", async () => {
    const reload = async () => {
      const answer = join(dir, "reload.py");
      await writeFile(answer, reloading);
      const done = spawnSync(
        python,
        ["-I", answer, join(source, "scripts"), String(program.pid), join(dir, "plate.FCStd")],
        { encoding: "utf8" },
      );
      expect(done.stderr).toBe("");
      return JSON.parse(done.stdout) as { ok: boolean; code?: string };
    };
    const look =
      "print([round(v, 4) for v in Gui.getDocument('Plate').activeView().getCameraOrientation().Q])";
    await inside(
      `Gui.getDocument(doc.Name).activeView().setCameraOrientation(App.Rotation(10, 20, 30), True)`,
    );
    // FreeCAD turns the view step by step.
    let view = await inside(look);
    for (let last = ""; last !== view[0]; view = await inside(look)) {
      last = view[0] as string;
      await new Promise((done) => setTimeout(done, 300));
    }
    const kept = await readFile(join(dir, "plate.FCStd"));
    const longer = prove(
      "modify",
      "--json",
      JSON.stringify({ changes: [{ target: "Block.Length", value: "61 mm" }] }),
    );
    await inside("block.Width = 31\ndoc.recompute()");
    expect(await reload()).toMatchObject({ ok: false, code: "unsaved" });
    await inside('block.Width = 30\ndoc.recompute()\nGui.SendMsgToActiveView("Save")');
    await copyFile(join(dir, longer.folder, "candidate", "plate.FCStd"), join(dir, "plate.FCStd"));
    expect(await reload()).toMatchObject({ ok: true });
    expect(
      await inside(
        `doc = App.getDocument("Plate")\nprint(doc.Block.Length, doc.UndoCount, Gui.getDocument("Plate").Modified)\n${look}`,
      ),
    ).toEqual(["61.0 mm 0 False", ...view]);
    await writeFile(join(dir, "plate.FCStd"), kept);
    expect(await reload()).toMatchObject({ ok: true });
    await inside("block, drilled = doc.Block, doc.Drilled");
  }, 120_000);

  it("tells that a sketch is being edited, and copies linked files with the document (REQ-FUNC-46cad73a)", async () => {
    await inside('Gui.getDocument(doc.Name).setEdit("Outline")');
    expect(window()?.editing).toMatchObject({ object: "Outline" });
    expect(live("snapshot").editing).toMatchObject({ object: "Outline" });
    expect(
      await inside(
        "print(Gui.getDocument(doc.Name).getInEdit() is not None)\nGui.getDocument(doc.Name).resetEdit()",
      ),
    ).toEqual(["True"]);
    await inside(`
import os
os.makedirs(FOLDER + "/sub dir")
other = App.newDocument("Other")
part = other.addObject("Part::Box", "Part")
other.recompute()
other.saveAs(FOLDER + "/sub dir/piesă.FCStd")
link = doc.addObject("App::Link", "Linked")
link.LinkedObject, link.Placement.Base = part, App.Vector(0, 500, 0)
part.Length = 77
other.recompute()
doc.recompute()`);
    const copy = live("snapshot");
    expect(copy.files).toEqual(["snapshot/plate.FCStd", "snapshot/sub dir/piesă.FCStd"]);
    const seen = run(dir, ["inspect", "--model", copy.model as string], env);
    const objects = (await folder(dir, seen.doc)).objects as { name: string; bbox: number[] }[];
    expect(objects.find((o) => o.name === "Linked")?.bbox).toEqual([0, 500, 0, 77, 510, 10]);
    // A linked file that another FreeCAD version saved is the same as long as nobody changes it.
    await inside(`
import re, zipfile
other.save()
App.closeDocument("Other")
path = FOLDER + "/sub dir/piesă.FCStd"
with zipfile.ZipFile(path) as z:
    data = {n: z.read(n) for n in z.namelist()}
data["Document.xml"] = re.sub(rb'ProgramVersion="[^"]*"', b'ProgramVersion="1.0"', data["Document.xml"])
with zipfile.ZipFile(path, "w") as z:
    for n, d in data.items():
        z.writestr(n, d)
App.openDocument(path, True)
App.setActiveDocument(doc.Name)
doc.recompute()`);
    const proof = prove(
      "modify",
      "--json",
      JSON.stringify({ changes: [{ target: "Bore.Radius", value: "2.3 mm" }] }),
    );
    expect(apply(proof)).toMatchObject({ status: "completed", undo: "VERA: Bore.Radius" });
    expect(
      await inside("print(doc.Bore.Radius, len(App.listDocuments()))\ndoc.undo()\ndoc.recompute()"),
    ).toEqual(["2.3 mm 2"]);
    // The user has moved the file; the open document is still the one of the snapshot.
    await rename(join(dir, "plate.FCStd"), join(dir, "moved.FCStd"));
    expect(apply(proof).status).toBe("completed");
    await rename(join(dir, "moved.FCStd"), join(dir, "plate.FCStd"));
    // A change of the part reaches the open assembly with its next recompute.
    await inside(`
doc.undo()
part = App.getDocument(next(n for n, d in App.listDocuments().items() if d != doc))
size = doc.addObject("Part::Box", "Size")
size.setExpression("Length", part.Name + "#Part.Length * 2")
doc.recompute()`);
    const copied = run(dir, ["live", "snapshot", "--document", "sub dir/piesă.FCStd"], env);
    expect(copied.code, copied.stdout).toBe(0);
    const wider = JSON.stringify({ changes: [{ target: "Part.Length", value: "80 mm" }] });
    const grown = run(dir, ["modify", "--model", copied.doc.model as string, "--json", wider], env);
    expect(apply(grown.doc)).toMatchObject({ undo: "VERA: Part.Length" });
    expect(
      await inside(
        "def sizes():\n    doc.recompute()\n    print(size.Shape.BoundBox.XLength, doc.Linked.Shape.BoundBox.XLength)\nsizes()\npart.undo()\npart.recompute()\nsizes()",
      ),
    ).toEqual(["160.0 80.0", "154.0 77.0"]);
    await inside('doc.removeObject("Size")\ndoc.recompute()');
    // Two other documents that link each other, which FreeCAD cannot sort.
    const rounds = join(dir, "sub dir").replaceAll("\\", "/");
    await inside(`
ring = [App.newDocument(n) for n in ("RingA", "RingB")]
for each in ring:
    each.UndoMode = 1
    each.addObject("Part::Box", "Box")
    each.saveAs("${rounds}/" + each.Name + ".FCStd")
ring[0].addObject("App::Link", "To").LinkedObject = ring[1].Box
ring[1].addObject("App::Link", "To").LinkedObject = ring[0].Box
App.setActiveDocument(doc.Name)`);
    expect(apply(grown.doc)).toMatchObject({ undo: "VERA: Part.Length" });
    const open =
      "print(App.getActiveTransaction(), [d.Name for d in App.listDocuments().values() if d.HasPendingTransaction])";
    expect(await inside(`print(part.Part.Length)\npart.undo()\npart.recompute()\n${open}`)).toEqual([
      "80.0 mm",
      "None []",
    ]);
    // A script that closes the document leaves no transaction open in the others.
    await writeFile(
      join(dir, "closes.py"),
      'import FreeCAD\ndoc.addObject("Part::Box", "Pin")\nif FreeCAD.GuiUp:\n    FreeCAD.closeDocument(doc.Name)\n    raise ValueError("gone")\n',
    );
    await inside(
      'for each in ring:\n    App.closeDocument(each.Name)\nlone = App.newDocument("Lone")\nlone.UndoMode = 1\nlone.addObject("Part::Box", "Box")\nlone.recompute()',
    );
    const lone = run(dir, ["live", "snapshot", "--document", "Lone"], env);
    expect(lone.code, lone.stdout).toBe(0);
    const closing = run(dir, ["script", "--model", lone.doc.model as string, "--script", "closes.py"], env);
    expect(refused(closing.doc).errors?.[0]?.message).toMatch(/closed the document: .*gone/);
    expect(await inside(open)).toEqual(["None []"]);
  }, 60_000);

  it("is busy while FreeCAD computes and silent when the user switches it off (REQ-FUNC-46cad73a, REQ-SEC-b23e2213)", async () => {
    const sleeping = inside(
      'import time\nopen(FOLDER + "/asleep", "w").close()\ntime.sleep(8)\nprint("awake")',
    );
    while (!existsSync(join(dir, "asleep"))) await wait(20);
    expect(window()).toMatchObject({ code: "busy" });
    expect(await sleeping).toEqual(["awake"]);
    const [checked] = await inside(`
from PySide import QtWidgets
switch = Gui.getMainWindow().findChild(QtWidgets.QToolBar, "VERALink").actions()[0]
switch.trigger()
print(switch.isChecked())`);
    expect(checked).toBe("False");
    expect(window()?.documents).toBeUndefined();
    await inside("switch.trigger()");
    expect(window()?.documents).toHaveLength(2);
  }, 90_000);

  it("answers only complete, known and timely requests of its own version (REQ-SEC-b23e2213)", async () => {
    const user = process.getuid?.();
    const runtime = existsSync(`/run/user/${user}`) ? `/run/user/${user}` : tmpdir();
    const pipe = windows
      ? `\\\\.\\pipe\\vera-freecad-${program.pid}`
      : `${runtime}/vera-freecad-${user}-${program.pid}`;
    const ask = (text: string) =>
      new Promise<unknown>((done) => {
        let answer = "";
        const socket = connect(pipe);
        socket.on("data", (data) => {
          answer += data;
        });
        socket.on("error", () => {});
        socket.on("close", () => {
          const { ok, code } = JSON.parse(answer || "{}");
          done(ok ? "ok" : code);
        });
        socket.write(text);
      });
    const until = Date.now() / 1000 + 60;
    const line = (values: object) =>
      `${JSON.stringify({ format: 1, addon: version, request: "selection", until, ...values })}\n`;
    expect(await ask(line({}))).toBe("ok");
    expect(await ask(line({ request: "run" }))).toBe("message");
    expect(await ask(line({ format: 2 }))).toBe("message");
    expect(await ask("import os\n")).toBe("message");
    expect(await ask(line({ addon: "000000000000" }))).toBe("addon-version");
    expect(await ask(line({ until: until - 120 }))).toBe("busy");
    expect(await ask("x".repeat(256 * 1024 + 1))).toBe("message");
    expect(await ask('{"format": 1')).toBe("message");
    expect(await ask(line({}))).toBe("ok");
  }, 60_000);

  it("goes into the folder of the running FreeCAD, and stays off after a restart (REQ-SEC-b23e2213)", async () => {
    const elsewhere = { ...env, VERA_PROGRAM_FREECADCMD: join(dir, "missing") };
    const update = run(dir, ["link", "install"], elsewhere);
    const folders = update.doc.folders as string[];
    const [own] = await inside('print(App.getUserAppDataDir() + "Mod/VERALink")');
    expect(
      folders.map((path) => normalize(path)),
      update.stdout,
    ).toContain(normalize(own as string));
    await inside('Gui.getMainWindow().findChild(QtWidgets.QToolBar, "VERALink").actions()[0].trigger()');
    await stop();
    start();
    const [shown] = await inside(
      'from PySide import QtWidgets\nprint(Gui.getMainWindow().findChild(QtWidgets.QToolBar, "VERALink").actions()[0].isChecked())',
    );
    expect(shown).toBe("False");
    expect(window()?.documents).toBeUndefined();
    const status = run(dir, ["live", "status"], {
      ...env,
      VERA_TEST: "1",
      VERA_FREECAD_TEST_WINDOWS: "vera-none-",
      VERA_FREECAD_TEST_RUNNING: JSON.stringify({ 7: gui }),
    });
    expect(status.doc.reason).toMatchObject({ code: "switched-off" });
    const turn = 'Gui.getMainWindow().findChild(QtWidgets.QToolBar, "VERALink").actions()[0].trigger()';
    await inside(turn);
    expect(window()?.pid).toBe(program.pid);
    // Without its folder the add-on cannot keep the choice, but it still goes silent.
    await rm(own as string, { recursive: true });
    await inside(turn);
    expect(window()?.documents).toBeUndefined();
  }, 120_000);
});
