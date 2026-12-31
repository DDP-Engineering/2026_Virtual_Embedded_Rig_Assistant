import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, normalize } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { classifyCommand, type PluginManifest } from "@vera/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { bench, folder, freecad, run, sha256, source, windows } from "../support/freecad.js";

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
      const files = ["InitGui.py", "vera_link.py", "vera_link_answers.py"];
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
