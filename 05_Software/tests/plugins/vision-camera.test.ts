// vision-camera (VIS-01, spec REQ-DATA-2be517ef): the helper runs as a real process on VERA_VISION_PYTHON, a Python
// with the pinned opencv-python-headless, numpy and cv2-enumerate-cameras. Only the operating system's device list
// is scripted (tests/fixtures/vision-camera/fake-enumerate): its devices sit on OpenCV's image-sequence backend, so
// every frame read goes through real OpenCV. Calibration views are rendered through a known camera model by
// tests/support/render-chessboard-views.py - the ground truth the calibration must recover. Live capture on a real
// USB camera is a manual check (README); without VERA_VISION_PYTHON the helper tests report a skip.
// REQ-DATA-2be517ef REQ-DATA-68b6d598 REQ-FUNC-c3f56fe2 REQ-FUNC-f28f2d8e REQ-FUNC-cca4f65e REQ-FUNC-04c36b88
// REQ-FUNC-ad26535e REQ-FUNC-dffb124b REQ-REL-f9a543a3 REQ-REL-6dff7506 REQ-FUNC-fe27fd72 REQ-REL-a0e33f99
// REQ-REL-784212e1 REQ-FUNC-b86893b6 REQ-FUNC-df945a85 REQ-FUNC-3d0ebb3e REQ-REL-40b316bd REQ-FUNC-9527a4f6
// REQ-DATA-c3aefe3e REQ-FUNC-7a810333 REQ-FUNC-c8452d63 REQ-DATA-13460720 REQ-SEC-ebcfd128 REQ-SEC-b55a5b4e
// REQ-PLAT-95cf7a1b REQ-FUNC-d99d6147 REQ-FUNC-6677fff5 REQ-FUNC-30ae1ca5 REQ-REL-1cd86327 REQ-REL-e3ccc6ee
// REQ-FUNC-442b717f REQ-FUNC-c91df30b REQ-REL-1cf0ac3e
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import {
  classifyCommand,
  type LabResource,
  labRegistrySchema,
  labResourceKeys,
  type PluginManifest,
  validatePluginManifest,
} from "@vera/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { reportSkip } from "../support/skip-marker.js";

const software = fileURLToPath(new URL("../../", import.meta.url));
const plugins = join(software, "plugins");
const pluginFolder = join(plugins, "vision-camera");
const script = join(pluginFolder, "scripts", "camera_tool.py");
const support = join(pluginFolder, "scripts", "vision_camera");
const renderer = fileURLToPath(new URL("../support/render-chessboard-views.py", import.meta.url));
const stub = fileURLToPath(new URL("../support/vision-camera-stub.py", import.meta.url));
const fakeEnumerate = fileURLToPath(new URL("../fixtures/vision-camera/fake-enumerate", import.meta.url));
const python = process.env.VERA_VISION_PYTHON;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));

// biome-ignore lint/suspicious/noExplicitAny: result documents are checked field by field.
type Json = Record<string, any>;
interface Run {
  code: number | null;
  json: Json;
  stdout: string;
  stderr: string;
}

describe("vision-camera package", () => {
  it("validates the manifest, joins the vision pack and lists both skills", async () => {
    const checked = validatePluginManifest(manifest());
    expect(checked.issues).toEqual([]);
    expect(checked.manifest?.platforms).toEqual(["windows-x64", "linux-x64"]);
    expect(checked.manifest?.programs.camera?.resources).toMatchObject({
      option: "--camera",
      kinds: ["camera"],
      cleanup: ["release"],
    });
    expect(checked.manifest?.version).toBe("0.1.0");
    const catalog = parse(readFileSync(join(plugins, "catalog.yaml"), "utf8"));
    expect(catalog.official).toContain("vision-camera");
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    const vision = packs.find((pack: { id: string }) => pack.id === "vision");
    expect(vision.groups).toContainEqual({
      name: "Camera capture and calibration",
      plugins: ["vision-camera"],
      default: true,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    const root = await realpath(await mkdtemp(join(tmpdir(), "vera-vision-pkg-")));
    try {
      const store = new core.PluginStore({ root: join(root, "plugins") });
      await store.install(pluginFolder);
      const installed = await store.load("vision-camera");
      const skills = new core.SkillCatalog({
        root,
        disabled: () => [],
        plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
      });
      const names = (await skills.list())
        .filter((skill) => skill.plugin === "vision-camera")
        .map((s) => s.name);
      expect(names.sort()).toEqual(["camera-calibration", "camera-capture"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
    for (const language of ["en", "ro", "de", "fr"])
      expect(readFileSync(join(pluginFolder, "help", `${language}.md`), "utf8")).toContain("vision-results/");
    expect(readFileSync(join(support, "__init__.py"), "utf8")).toContain('VERSION = "0.1.0"');
  });

  it("rates offline work safe, listing, inspection and plain captures device-read, settings and release device-write (REQ-SEC-ebcfd128)", () => {
    const rules = manifest().rules;
    const cases: [string, string[]][] = [
      ["safe", ["--version"]],
      ["safe", ["target", "--chessboard", "9x6", "--square-mm", "20"]],
      ["safe", ["calibrate", "--images", "x", "--chessboard", "9x6", "--square-mm", "20"]],
      [
        "safe",
        ["validate", "--calibration", "c.json", "--images", "x", "--chessboard", "9x6", "--square-mm", "20"],
      ],
      ["safe", ["undistort", "--calibration", "c.json", "--images", "x"]],
      ["device-read", ["list"]],
      ["device-read", ["inspect", "--camera", "cam1"]],
      ["device-read", ["capture", "--camera", "cam1", "--frames", "5"]],
      ["device-write", ["capture", "--camera", "cam1", "--frames", "5", "--exposure", "-6"]],
      ["device-write", ["capture", "--camera", "cam1", "--gain", "10", "--frames", "5"]],
      ["device-write", ["capture", "--camera", "cam1", "--frames", "5", "--focus", "30"]],
      ["device-write", ["release", "--camera", "cam1"]],
      ["device-read", ["watch", "--camera", "cam1", "--seconds", "5"]],
      ["device-read", ["watch", "--camera", "cam1", "--region", "A=1,2,8,8"]],
      ["device-write", ["watch", "--camera", "cam1", "--exposure", "-8"]],
      ["device-write", ["watch", "--camera", "cam1", "--seconds", "5", "--gain", "20"]],
    ];
    for (const [expected, args] of cases)
      expect(classifyCommand(rules, "camera", args).risk, args.join(" ")).toBe(expected);
  });

  it("keeps workspace.py byte-identical with the lab plugins and imports no network module (REQ-SEC-b55a5b4e)", async () => {
    expect(sha256(await readFile(join(support, "workspace.py")))).toBe(
      sha256(await readFile(join(plugins, "lab-validation", "scripts", "lab_validation", "workspace.py"))),
    );
    for (const name of await readdir(support)) {
      if (!name.endsWith(".py")) continue;
      const text = await readFile(join(support, name), "utf8");
      expect(text, name).not.toMatch(
        /^\s*(?:import|from)\s+(?:socket|urllib|http|requests|ssl|ftplib|smtplib)\b/m,
      );
    }
  });

  it("declares a camera in the registry by USB id with a model-wide lease key (REQ-DATA-68b6d598)", () => {
    const entry = labRegistrySchema.parse({
      format: 1,
      resources: [{ alias: "cam1", kind: "camera", resource: "usb:1D6C:0103", match: "6&22186fc" }],
    }).resources[0] as LabResource;
    expect(labResourceKeys(entry)).toEqual(["camera:usb:1d6c:0103"]);
  });
});

reportSkip(
  !python,
  "vision-camera helper",
  "set VERA_VISION_PYTHON to a Python with the plugin's pinned packages",
);

describe.skipIf(!python)("vision-camera helper", () => {
  let shared = "";
  let root = "";
  const views = (name: string) => join(shared, name);

  const pythonRun = (args: string[], cwd: string) =>
    spawnSync(python as string, args, { cwd, encoding: "utf8", timeout: 240_000 });

  beforeAll(async () => {
    shared = await realpath(await mkdtemp(join(tmpdir(), "vera-vision-views-")));
    const render = (out: string, extra: string[]) => {
      const done = pythonRun([renderer, "--out", join(shared, out), ...extra], shared);
      if (done.status !== 0) throw Error(`render ${out}: ${done.stderr}`);
    };
    render("cal", ["--views", "15", "--seed", "1", "--blank", "1"]);
    render("val", ["--views", "5", "--seed", "7", "--prefix", "check"]);
    render("few", ["--views", "5", "--seed", "3"]);
    render("cluster", ["--views", "12", "--seed", "5", "--cluster"]);
    render("small", ["--views", "3", "--seed", "9", "--size", "640x480", "--fx", "470"]);
    render("blank", ["--views", "0", "--blank", "2"]);
    // Frames unfit for measurement, derived from a rendered view: good, dark, saturated, blurred, good, good.
    const derive = [
      "import sys, cv2, numpy as np, pathlib",
      "src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]); out.mkdir()",
      "good = [cv2.imread(str(src / f'view-{i:03d}.png')) for i in (1, 2, 3, 4, 5)]",
      "frames = [good[0], (good[1] * 0.05).astype(np.uint8), np.full_like(good[2], 255),",
      "          cv2.GaussianBlur(good[3], (0, 0), 6), good[4], good[0]]",
      "for i, frame in enumerate(frames): cv2.imwrite(str(out / f'img{i:03d}.png'), frame)",
    ].join("\n");
    const made = pythonRun(["-c", derive, join(shared, "cal"), join(shared, "quality")], shared);
    if (made.status !== 0) throw Error(made.stderr);
  }, 600_000);
  afterAll(async () => {
    if (shared) await rm(shared, { recursive: true, force: true });
  });
  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "vera-vision-")));
    await mkdir(join(root, "lab"));
    return async () => {
      await rm(root, { recursive: true, force: true });
    };
  });

  /** A device list for the scripted enumeration: each source folder becomes an image-sequence device. */
  const devices = async (
    list: { name: string; vid?: string; pid?: string; source?: string; path?: string }[],
  ) => {
    const entries = [];
    for (const [index, device] of list.entries()) {
      let path = device.path ?? "";
      if (device.source !== undefined) {
        const folder = join(root, "sources", `d${index}`);
        await mkdir(folder, { recursive: true });
        const files = (await readdir(device.source)).filter((name) => name.endsWith(".png")).sort();
        for (const [number, file] of files.entries())
          await writeFile(
            join(folder, `img${String(number).padStart(3, "0")}.png`),
            await readFile(join(device.source, file)),
          );
        path = `${folder.replaceAll("\\", "/")}/img%03d.png`;
      }
      entries.push({ index, name: device.name, vid: device.vid, pid: device.pid, path, backend: "images" });
    }
    await writeFile(join(root, "cams.json"), JSON.stringify(entries));
  };
  const registry = async (resources: Json[]) =>
    writeFile(join(root, "lab", "resources.json"), JSON.stringify({ format: 1, resources }));
  const ownEnv = (): Record<string, string> => ({
    PYTHONPATH: fakeEnumerate,
    PYTHONDONTWRITEBYTECODE: "1",
    FAKE_CAMERAS: join(root, "cams.json"),
    VISION_CAMERA_REGISTRY: join(root, "lab", "resources.json"),
  });
  const camera = (args: string[], env: Record<string, string> = {}): Run => {
    const done = spawnSync(python as string, [script, ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...ownEnv(), ...env },
      timeout: 240_000,
    });
    let json: Json = {};
    try {
      json = JSON.parse(done.stdout.trim().split("\n").at(-1) || "{}");
    } catch {
      json = {};
    }
    return { code: done.status, json, stdout: done.stdout, stderr: done.stderr };
  };
  /** The helper with a scripted camera in place of cv2.VideoCapture (tests/support/vision-camera-stub.py). */
  const stubbed = (scenario: string, args: string[], env: Record<string, string> = {}): Run => {
    const done = spawnSync(python as string, [stub, scenario, views("val"), ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...ownEnv(), ...env },
      timeout: 120_000,
    });
    let json: Json = {};
    try {
      json = JSON.parse(done.stdout.trim().split("\n").at(-1) || "{}");
    } catch {
      json = {};
    }
    return { code: done.status, json, stdout: done.stdout, stderr: done.stderr };
  };
  const result = (run: string): Json =>
    JSON.parse(readFileSync(join(root, "vision-results", run, "result.json"), "utf8"));
  const codes = (run: Run) => run.json.problems?.map((problem: Json) => problem.code) ?? [];
  /** Runs Python with OpenCV in the test's folder and returns its JSON line. */
  const check = (code: string, ...args: string[]): Json => {
    const done = pythonRun(["-c", code, ...args], root);
    if (done.status !== 0) throw Error(done.stderr);
    return JSON.parse(done.stdout);
  };
  const cam1 = { alias: "cam1", kind: "camera", resource: "usb:1d6c:0103" };

  it("prints its version and usage without opening anything, and refuses an unknown option (REQ-DATA-2be517ef)", async () => {
    expect(camera(["--version"]).stdout.trim()).toBe("vision-camera 0.1.0");
    expect(camera(["capture", "--help"]).stdout).toContain("Usage: camera <operation>");
    const unknown = camera(["target", "--chessboard", "9x6", "--square-mm", "20", "--colour", "red"]);
    expect(unknown.code).toBe(2);
    expect(unknown.json).toMatchObject({ kind: "camera-refusal", status: "refused" });
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("writes an exact-scale chessboard SVG in millimetres and refuses boards that do not fit or are symmetric (REQ-FUNC-b86893b6)", async () => {
    const made = camera(["target", "--chessboard", "9x6", "--square-mm", "20", "--run-id", "t1"]);
    expect(made.code).toBe(0);
    const svg = readFileSync(join(root, "vision-results", "t1", "target.svg"), "utf8");
    expect(svg).toMatch(/<svg [^>]*width="297mm" height="210mm" viewBox="0 0 297 210"/);
    const squares = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="20" height="20"\/>/g)];
    expect(squares).toHaveLength(35);
    const xs = new Set(squares.map((square) => Number(square[1])));
    expect(Math.max(...xs) - Math.min(...xs)).toBe(180);
    const target = JSON.parse(readFileSync(join(root, "vision-results", "t1", "target.json"), "utf8"));
    expect(target).toMatchObject({ kind: "camera-target", inner: [9, 6], squares: [10, 7], squareMm: 20 });
    const big = camera(["target", "--chessboard", "9x6", "--square-mm", "40"]);
    expect(big.code).toBe(2);
    expect(big.json.problems[0].message).toContain("does not fit A4");
    expect(camera(["target", "--chessboard", "8x6", "--square-mm", "20"]).json.problems[0].message).toContain(
      "one even and one odd",
    );
  });

  it("lists devices and the aliases they match without opening any or writing a file (REQ-FUNC-04c36b88)", async () => {
    await devices([
      { name: "Integrated Camera", vid: "5986", pid: "11ad", path: "/nowhere/a%03d.png" },
      { name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", path: "/nowhere/b%03d.png" },
      { name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", path: "/nowhere/c%03d.png" },
    ]);
    await registry([
      { alias: "laptop", kind: "camera", resource: "usb:5986:11ad" },
      { alias: "gone", kind: "camera", resource: "usb:dead:beef" },
      { alias: "twins", kind: "camera", resource: "usb:1d6c:0103" },
    ]);
    const listed = camera(["list"]);
    expect(listed.code).toBe(0);
    expect(listed.json.kind).toBe("camera-list");
    expect(listed.json.devices).toHaveLength(3);
    expect(listed.json.devices[1]).toMatchObject({ index: 1, name: "HD 3MP WEBCAM", usb: "1d6c:0103" });
    expect(listed.json.aliases.map((alias: Json) => alias.devices.length)).toEqual([1, 0, 2]);
    expect(existsSync(join(root, "vision-results"))).toBe(false);
    await rm(join(root, "lab", "resources.json"));
    const bare = camera(["list"]);
    expect(bare.code).toBe(0);
    expect(bare.json.notes.join(" ")).toContain("lab/resources.json is missing");
  });

  it("opens the one device the alias identifies, never index 0 (REQ-FUNC-c3f56fe2)", async () => {
    await devices([
      { name: "Integrated Camera", vid: "5986", pid: "11ad", source: views("val") },
      { name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("cal") },
    ]);
    await registry([cam1]);
    const run = camera(["capture", "--camera", "cam1", "--frames", "2", "--warmup", "0", "--run-id", "k"]);
    expect(run.code).toBe(0);
    expect(result("k").camera).toMatchObject({
      alias: "cam1",
      index: 1,
      name: "HD 3MP WEBCAM",
      usb: "1d6c:0103",
    });
    const same = check(
      "import sys, cv2, json; a = cv2.imread(sys.argv[1]); b = cv2.imread(sys.argv[2]); print(json.dumps((a == b).all().item()))",
      join(root, "vision-results", "k", "frames", "frame-0001.png"),
      join(views("cal"), "blank-001.png"),
    );
    expect(same).toBe(true); // sorted sources: blank-001.png is image 0 of the second device
  });

  it("refuses a camera that is not connected before opening any device (REQ-FUNC-f28f2d8e)", async () => {
    await devices([{ name: "Integrated Camera", vid: "5986", pid: "11ad", source: views("val") }]);
    await registry([cam1]);
    for (const args of [
      ["inspect", "--camera", "cam1"],
      ["capture", "--camera", "cam1", "--frames", "2"],
    ]) {
      const run = camera(args);
      expect(run.code).toBe(2);
      expect(codes(run)).toEqual(["camera-missing"]);
      expect(run.json.problems[0].message).toContain("never chosen by index");
    }
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("refuses two cameras of one model unless a match text tells them apart (REQ-FUNC-cca4f65e)", async () => {
    await devices([
      { name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("val") },
      { name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("cal") },
    ]);
    await registry([cam1]);
    const refused = camera(["capture", "--camera", "cam1", "--frames", "1"]);
    expect(refused.code).toBe(2);
    expect(codes(refused)).toEqual(["camera-ambiguous"]);
    expect(refused.json.problems[0].message).toContain("sources/d0/img%03d.png");
    expect(refused.json.problems[0].message).toContain("sources/d1/img%03d.png");
    await registry([{ ...cam1, match: "SOURCES/D1" }]);
    const chosen = camera(["capture", "--camera", "cam1", "--frames", "1", "--warmup", "0", "--run-id", "m"]);
    expect(chosen.code).toBe(0);
    expect(result("m").camera.index).toBe(1);
  });

  it("inspects the negotiated format, resolutions by readback and the reported controls (REQ-FUNC-ad26535e)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("cal") }]);
    await registry([cam1]);
    const run = camera(["inspect", "--camera", "cam1", "--resolutions", "960x540,1280x720", "--run-id", "i"]);
    expect(run.code).toBe(0);
    const document = result("i");
    expect(document.stream).toMatchObject({ width: 960, height: 540, api: "CV_IMAGES" });
    expect(Object.keys(document.stream)).toEqual(expect.arrayContaining(["fps", "fourcc", "frame"]));
    expect(document.resolutions).toEqual([
      expect.objectContaining({ requested: [960, 540], supported: true }),
      expect.objectContaining({ requested: [1280, 720], supported: false }),
    ]);
    expect(Object.keys(document.controls)).toEqual([
      "autoExposure",
      "exposure",
      "gain",
      "brightness",
      "autoFocus",
      "focus",
      "autoWhiteBalance",
    ]);
    expect(readFileSync(join(root, "vision-results", "i", "report.md"), "utf8")).toContain("## Resolutions");
  });

  it("saves bounded lossless frames with hashes, metrics and identity, and refuses an unbounded count (REQ-FUNC-dffb124b)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("val") }]);
    await registry([cam1]);
    const run = camera(["capture", "--camera", "cam1", "--frames", "5", "--warmup", "0", "--run-id", "k"]);
    expect(run.code).toBe(0);
    const document = result("k");
    expect(document).toMatchObject({
      kind: "camera-result",
      operation: "capture",
      status: "completed",
      dropped: 0,
    });
    expect(document.tool).toMatchObject({ name: "vision-camera", opencv: expect.stringMatching(/^5\./) });
    expect(document.frames).toHaveLength(5);
    expect(document.reads).toBe(5); // warm-up 0 + 5 frames: no read beyond the bound (REQ-SEC-b55a5b4e)
    expect(document.stream).toMatchObject({ width: 960, height: 540, api: "CV_IMAGES" });
    for (const frame of document.frames) {
      const bytes = readFileSync(join(root, "vision-results", "k", frame.file));
      expect(sha256(bytes)).toBe(frame.sha256);
      expect(frame).toMatchObject({ width: 960, height: 540, flags: [] });
      expect(frame.t).toBeGreaterThanOrEqual(0);
      expect(frame.mean).toBeGreaterThan(25);
      expect(frame.sharpness).toBeGreaterThan(0);
      expect(frame.clipped).toBeLessThan(0.2);
    }
    const equal = check(
      [
        "import sys, cv2, json, pathlib",
        "run, src = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])",
        "pairs = zip(sorted((run / 'frames').iterdir()), sorted(src.glob('*.png')))",
        "print(json.dumps(all((cv2.imread(str(a)) == cv2.imread(str(b))).all() for a, b in pairs)))",
      ].join("\n"),
      join(root, "vision-results", "k"),
      views("val"),
    );
    expect(equal).toBe(true);
    const unbounded = camera(["capture", "--camera", "cam1", "--frames", "201"]);
    expect(unbounded.code).toBe(2);
    expect(unbounded.json.problems[0].message).toContain("from 1 to 200");
  });

  it("flags dark, saturated and blurred frames and counts failed reads as incomplete (REQ-REL-f9a543a3)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("quality") }]);
    await registry([cam1]);
    const run = camera(["capture", "--camera", "cam1", "--frames", "7", "--warmup", "0", "--run-id", "q"]);
    expect(run.code).toBe(3);
    const document = result("q");
    expect(document.status).toBe("incomplete");
    expect(document.frames.map((frame: Json) => frame.flags)).toEqual([
      [],
      ["dark"],
      ["bright", "clipped"],
      ["blurred"],
      [],
      [],
    ]);
    expect(document.dropped).toBe(3);
    expect(document.reads).toBe(9); // 6 frames, then 3 failed reads in a row end the capture
    expect(codes(run)).toEqual(expect.arrayContaining(["frame-quality", "frames-dropped", "frames-missing"]));
  });

  it("blocks a camera that cannot be opened and keeps the frames of one that stops answering (REQ-REL-6dff7506)", async () => {
    await devices([
      {
        name: "HD 3MP WEBCAM",
        vid: "1d6c",
        pid: "0103",
        path: `${root.replaceAll("\\", "/")}/missing/img%03d.png`,
      },
    ]);
    await registry([cam1]);
    const blocked = camera(["capture", "--camera", "cam1", "--frames", "3", "--run-id", "b"]);
    expect(blocked.code).toBe(2);
    expect(result("b")).toMatchObject({ status: "blocked", frames: [] });
    expect(codes(blocked)).toEqual(["camera-unavailable"]);
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("val") }]);
    const partial = camera([
      "capture",
      "--camera",
      "cam1",
      "--frames",
      "8",
      "--warmup",
      "0",
      "--run-id",
      "p",
    ]);
    expect(partial.code).toBe(3);
    expect(result("p").frames).toHaveLength(5);
    expect(codes(partial)).toContain("frames-missing");
  });

  it("ends a capture whose camera stops answering at --frame-timeout, keeps its frames and never waits on it (REQ-REL-6dff7506)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", path: "stub" }]);
    await registry([cam1]);
    const started = Date.now();
    const run = stubbed("hang", [
      "capture",
      "--camera",
      "cam1",
      "--frames",
      "4",
      "--warmup",
      "0",
      "--frame-timeout",
      "1",
      "--run-id",
      "h",
    ]);
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(run.code).toBe(3);
    const document = result("h");
    expect(document.status).toBe("incomplete");
    expect(document.frames).toHaveLength(2);
    expect(codes(run)).toEqual(expect.arrayContaining(["frame-timeout", "release-unconfirmed"]));
    expect(run.stderr).not.toContain('"call": "release"'); // a camera whose read hangs is not closed (it would hang too)
  });

  it("records a refused manual setting with its readback and marks the capture incomplete (REQ-FUNC-fe27fd72)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("val") }]);
    await registry([cam1]);
    const run = camera([
      "capture",
      "--camera",
      "cam1",
      "--frames",
      "2",
      "--warmup",
      "0",
      "--exposure",
      "-6",
      "--run-id",
      "s",
    ]);
    expect(run.code).toBe(3);
    const document = result("s");
    expect(document.settings.requested).toEqual({ exposure: -6 });
    // OpenCV's image-sequence backend reads -1 for auto exposure: an absent mode is left alone, only the value is set.
    expect(Object.keys(document.settings.readback)).toEqual(["exposure"]);
    expect(document.notes.map((note: Json) => note.code)).toContain("auto-mode-absent");
    expect(codes(run)).toContain("setting-unsupported");
    expect(document.frames).toHaveLength(2);
  });

  it("sets exposure and gain on a camera without automatic-mode controls and restores them (REQ-FUNC-fe27fd72)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", path: "stub" }]);
    await registry([cam1]);
    const run = stubbed("dshow", [
      "capture",
      "--camera",
      "cam1",
      "--frames",
      "2",
      "--warmup",
      "0",
      "--exposure",
      "-7",
      "--gain",
      "40",
      "--run-id",
      "d",
    ]);
    expect(run.code).toBe(0);
    const document = result("d");
    expect(document.settings).toMatchObject({
      requested: { exposure: -7, gain: 40 },
      before: { exposure: -11, gain: 50 },
      readback: { exposure: -7, gain: 40 },
      restored: { exposure: -11, gain: 50 },
    });
    expect(document.physical).toBe("confirmed");
    expect(document.notes.map((note: Json) => note.code)).toContain("auto-mode-absent");
    expect(run.stderr).not.toMatch(/"prop": 21,/); // CAP_PROP_AUTO_EXPOSURE is never written when the camera lacks it
  });

  it("reports the physical state unknown when release finds no automatic mode to switch on (REQ-REL-784212e1)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", path: "stub" }]);
    await registry([cam1]);
    const run = stubbed("dshow", ["release", "--camera", "cam1"]);
    expect(run.code).toBe(3);
    expect(run.json).toMatchObject({
      kind: "camera-release",
      physical: "unknown",
      absent: ["autoExposure", "autoFocus"],
    });
  });

  it("ends an unexpected failure with result.json, status error and exit 4, never exit 1 (REQ-DATA-2be517ef)", async () => {
    const run = stubbed(
      "crash",
      ["calibrate", "--images", views("val"), "--chessboard", "9x6", "--square-mm", "20", "--run-id", "e"],
      { VERA_PATH_SCOPE: "filesystem" },
    );
    expect(run.code).toBe(4);
    expect(result("e")).toMatchObject({
      status: "error",
      problems: [expect.objectContaining({ code: "error" })],
    });
  });

  it("refuses non-finite numbers and two images of one name (REQ-DATA-2be517ef)", async () => {
    const env = { VERA_PATH_SCOPE: "filesystem" };
    const nan = camera(
      ["calibrate", "--images", views("val"), "--chessboard", "9x6", "--square-mm", "20", "--max-rms", "nan"],
      env,
    );
    expect(nan.code).toBe(2);
    expect(nan.json.problems[0].message).toContain("finite");
    await mkdir(join(root, "twins"));
    const png = readFileSync(join(views("val"), "check-001.png"));
    await writeFile(join(root, "twins", "a.png"), png);
    await writeFile(join(root, "twins", "a.PNG.bmp"), png);
    await writeFile(join(root, "twins", "A.tif"), png);
    const twins = camera(["calibrate", "--images", "twins", "--chessboard", "9x6", "--square-mm", "20"]);
    expect(twins.code).toBe(2);
    expect(twins.json.problems[0].message).toContain("share a name");
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("stops at VERA's stop request with the frames kept and phase released (REQ-REL-a0e33f99)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("cal") }]);
    await registry([cam1]);
    const control = join(root, "control");
    await mkdir(control);
    const child = spawn(
      python as string,
      [
        script,
        "capture",
        "--camera",
        "cam1",
        "--frames",
        "15",
        "--interval",
        "0.4",
        "--warmup",
        "0",
        "--run-id",
        "x",
      ],
      { cwd: root, env: { ...process.env, ...ownEnv(), VERA_RUN_CONTROL: control } },
    );
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    const exited = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
    const frames = join(root, "vision-results", "x", "frames");
    for (let i = 0; i < 400 && !(existsSync(frames) && (await readdir(frames)).length >= 2); i++)
      await sleep(25);
    await writeFile(join(control, "stop"), "");
    expect(await exited).toBe(5);
    const document = result("x");
    expect(document.status).toBe("interrupted");
    expect(document.frames.length).toBeGreaterThanOrEqual(2);
    expect(document.frames.length).toBeLessThan(15);
    for (const frame of document.frames)
      expect(sha256(readFileSync(join(root, "vision-results", "x", frame.file)))).toBe(frame.sha256);
    expect(JSON.parse(readFileSync(join(control, "state.json"), "utf8"))).toEqual({
      format: 1,
      phase: "released",
      physical: "unchanged",
    });
    expect(stdout).toContain('"interrupted"');
  });

  it("reports the physical state unknown when release cannot switch the automatic modes back on (REQ-REL-784212e1)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("val") }]);
    await registry([cam1]);
    const control = join(root, "control");
    await mkdir(control);
    const run = camera(["release", "--camera", "cam1"], { VERA_RUN_CONTROL: control });
    expect(run.code).toBe(3);
    expect(run.json).toMatchObject({ kind: "camera-release", physical: "unknown" });
    expect(JSON.parse(readFileSync(join(control, "state.json"), "utf8"))).toMatchObject({
      phase: "released",
      physical: "unknown",
    });
  });

  it("is supervised by VERA's runner: the camera is BUSY while held and Stop leaves no lease (REQ-REL-a0e33f99)", async () => {
    await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("cal") }]);
    await registry([cam1]);
    const leases = new core.ResourceLeases({ root: join(root, "leases"), app: "test" });
    const runner = new core.ProgramRunner({
      host: new core.NodeProcessHost(spawn),
      clock: { sleep },
      leases,
    });
    const keys = labResourceKeys(
      labRegistrySchema.parse({ format: 1, resources: [cam1] }).resources[0] as LabResource,
    );
    const claim = { kind: "camera" as const, alias: "cam1", resource: cam1.resource, keys, actuates: false };
    try {
      const run = await runner.start({
        sessionId: "s1",
        workbench: root,
        executable: python as string,
        args: [
          script,
          "capture",
          "--camera",
          "cam1",
          "--frames",
          "15",
          "--interval",
          "0.4",
          "--warmup",
          "0",
          "--run-id",
          "sup",
        ],
        env: ownEnv(),
        background: true,
        lease: { claims: [claim], graceMs: 10_000 },
      });
      const frames = join(root, "vision-results", "sup", "frames");
      for (let i = 0; i < 400 && !(existsSync(frames) && (await readdir(frames)).length >= 1); i++)
        await sleep(25);
      await expect(
        runner.start({
          sessionId: "s2",
          workbench: root,
          executable: python as string,
          args: ["-c", "0"],
          lease: { claims: [claim], graceMs: 1000 },
        }),
      ).rejects.toMatchObject({ code: "BUSY" });
      const stopped = await run.stop();
      expect(stopped).toMatchObject({ stopped: true });
      expect(result("sup").status).toBe("interrupted");
      expect((await readdir(join(root, "leases"))).filter((name) => name.endsWith(".lease"))).toEqual([]);
    } finally {
      await runner.stopAll();
    }
  });

  describe("watch", () => {
    // The scripted bench scene (tests/support/vision-camera-stub.py `scene`) runs at exactly 30 fps on a controlled
    // clock; the window starts after 5 warm-up reads, so window frame k is read n = k + 5.
    const leds = async () => {
      await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", path: "stub" }]);
      await registry([cam1]);
    };
    const box = (name: string, x: number, y = 60) => ["--region", `${name}=${x - 7},${y - 7},15,15`];
    const regions = [
      ...box("A", 40),
      ...box("B", 100),
      ...box("C", 160),
      ...box("D", 220),
      ...box("E", 280),
      ...box("H", 100, 120),
    ];
    const byName = (document: Json): Json =>
      Object.fromEntries(document.regions.map((region: Json) => [region.name, region]));
    const timeline = (document: Json, name: string): Json[] =>
      document.timelines.find((entry: Json) => entry.name === name).transitions;
    /** The pattern light C of the scene: 3 short and 1 long in a 54-frame cycle. */
    const patternOn = (n: number) => {
      const c = n % 54;
      return c < 3 || (c >= 6 && c < 9) || (c >= 12 && c < 15) || (c >= 18 && c < 36);
    };

    it("measures given regions: blink rate, duty, colour, a pattern, a steady light and one change (REQ-FUNC-d99d6147, REQ-SEC-b55a5b4e)", async () => {
      await leds();
      const run = stubbed("leds", [
        "watch",
        "--camera",
        "cam1",
        "--seconds",
        "6",
        ...regions,
        "--run-id",
        "w",
      ]);
      expect(run.code, run.stderr).toBe(0);
      const document = result("w");
      expect(document.watch).toMatchObject({
        mode: "regions",
        seconds: 6,
        frames: 181,
        fps: 30,
        minContrast: 30,
      });
      expect(document.reads).toBe(5 + 181);
      const found = byName(document);
      expect(found.A).toMatchObject({
        state: "blinking",
        color: "red",
        source: "given",
        box: [33, 53, 15, 15],
      });
      expect(found.A.hz).toBeCloseTo(2, 1);
      expect(Math.abs(found.A.hz - 2)).toBeLessThan(0.05);
      expect(Math.abs(found.A.dutyCycle - 0.3)).toBeLessThan(0.04);
      expect(found.A.periods).toBeGreaterThanOrEqual(10);
      expect(found.B).toMatchObject({ state: "steady", hz: null, color: null });
      // A one-frame flash once a second is a slow light, not a fast one.
      expect(found.H).toMatchObject({ state: "blinking", color: "orange" });
      expect(Math.abs(found.H.hz - 1)).toBeLessThan(0.05);
      expect(found.H.dutyCycle).toBeLessThan(0.05);
      expect(found.D.color).toBe("blue");
      expect(found.E.color).toBe("yellow");
      expect(found.A.hue === 0 || found.A.hue > 340 || found.A.hue < 15).toBe(true);
      expect(found.C.state).toBe("irregular");
      const expected: number[] = [];
      for (let k = 1; k < 181; k++) if (patternOn(k + 5) !== patternOn(k + 4)) expected.push((k - 0.5) / 30);
      const seen = timeline(document, "C").map((entry: Json) => entry.t);
      expect(seen).toHaveLength(expected.length);
      for (const [index, t] of seen.entries())
        expect(Math.abs(t - (expected[index] as number))).toBeLessThan(1 / 30);
      expect(found.E).toMatchObject({ state: "changed", hz: null });
      const switched = timeline(document, "E");
      expect(switched).toHaveLength(1);
      expect(switched[0]).toMatchObject({ on: true });
      expect(Math.abs((switched[0] as Json).t - 2)).toBeLessThan(1 / 30);
      const folder = join(root, "vision-results", "w");
      expect((await readdir(folder)).sort()).toEqual([
        "levels.csv",
        "overlay.png",
        "peak.png",
        "report.md",
        "result.json",
      ]);
      const csv = readFileSync(join(folder, "levels.csv"), "utf8").trim().split("\n");
      expect(csv[0]).toBe("t,A,B,C,D,E,H");
      expect(csv).toHaveLength(182);
      expect(document.notes.map((note: Json) => note.code)).toEqual(
        expect.arrayContaining(["auto-exposure", "frame-rate-limit"]),
      );
      expect(run.json.timelines).toBe("6 in result.json");
      expect(readFileSync(join(folder, "report.md"), "utf8")).toContain("| A | blinking |");
    });

    it("marks a light faster than the frame rate resolves too-fast with a lower bound (REQ-FUNC-30ae1ca5)", async () => {
      await leds();
      const run = stubbed("leds", [
        "watch",
        "--camera",
        "cam1",
        "--seconds",
        "4",
        ...regions,
        "--run-id",
        "f",
      ]);
      expect(run.code, run.stderr).toBe(0);
      const document = result("f");
      expect(document.watch.maxBlinkHz).toBe(15);
      expect(byName(document).D).toMatchObject({ state: "too-fast", hz: null, atLeastHz: 10 });
      expect(byName(document).A.state).toBe("blinking");
      expect(Math.abs(byName(document).A.hz - 2)).toBeLessThan(0.05);
      // One-frame flashes of a slow light are short on runs only: timed, not too fast.
      expect(byName(document).H.state).toBe("blinking");
      expect(Math.abs(byName(document).H.hz - 1)).toBeLessThan(0.05);
    });

    it("finds the lights that changed when no region is given, never a steady light or a large area (REQ-FUNC-6677fff5)", async () => {
      await leds();
      const run = stubbed("leds", ["watch", "--camera", "cam1", "--seconds", "6", "--run-id", "a"]);
      expect(run.code, run.stderr).toBe(0);
      const document = result("a");
      expect(document.watch).toMatchObject({ mode: "auto", found: 5 });
      expect(document.regions.map((region: Json) => [region.name, region.source, region.state])).toEqual([
        ["spot-1", "found", "blinking"],
        ["spot-2", "found", "blinking"],
        ["spot-3", "found", "irregular"],
        ["spot-4", "found", "too-fast"],
        ["spot-5", "found", "changed"],
      ]);
      const centres = document.regions.map((region: Json) => [
        region.box[0] + region.box[2] / 2,
        region.box[1] + region.box[3] / 2,
      ]);
      const lights = [
        [40, 60],
        [100, 120],
        [160, 60],
        [220, 60],
        [280, 60],
      ];
      for (const [index, [x, y]] of lights.entries()) {
        const [cx, cy] = centres[index] ?? [Number.NaN, Number.NaN];
        expect(Math.abs(cx - (x as number))).toBeLessThanOrEqual(1);
        expect(Math.abs(cy - (y as number))).toBeLessThanOrEqual(1);
      }
      const still = stubbed("still", ["watch", "--camera", "cam1", "--seconds", "2", "--run-id", "s"]);
      expect(still.code, still.stderr).toBe(0);
      expect(result("s").regions).toEqual([]);
      expect(result("s").notes.map((note: Json) => note.code)).toContain("no-change");
    });

    it("keeps the measurement and marks frame gaps incomplete (REQ-REL-1cd86327)", async () => {
      await leds();
      const run = stubbed("leds-gap", [
        "watch",
        "--camera",
        "cam1",
        "--seconds",
        "6",
        ...box("A", 40),
        "--run-id",
        "g",
      ]);
      expect(run.code, run.stderr).toBe(3);
      const document = result("g");
      const gap = document.problems.find((problem: Json) => problem.code === "frame-gaps");
      expect(gap.message).toMatch(/\b1 gap\b/);
      expect(gap.message).toContain("533 ms");
      // The period across the gap is left out: the rate stays 2 Hz, with one period fewer than without the gap.
      expect(byName(document).A.state).toBe("blinking");
      expect(Math.abs(byName(document).A.hz - 2)).toBeLessThan(0.05);
    });

    it("ends an automatic watch at its frame budget, but not a watch of given regions (REQ-REL-e3ccc6ee)", async () => {
      await leds();
      const auto = stubbed("leds-budget", ["watch", "--camera", "cam1", "--seconds", "6", "--run-id", "m"]);
      expect(auto.code, auto.stderr).toBe(3);
      const document = result("m");
      expect(document.watch.frames).toBe(40);
      const limit = document.problems.find((problem: Json) => problem.code === "memory-limit");
      expect(limit.message).toContain("s of 6 s");
      expect(document.regions.length).toBeGreaterThan(0);
      const given = stubbed("leds-budget", [
        "watch",
        "--camera",
        "cam1",
        "--seconds",
        "6",
        ...box("A", 40),
        "--run-id",
        "n",
      ]);
      expect(given.code, given.stderr).toBe(0);
      expect(result("n").watch.frames).toBe(181);
    });

    it("ends a watch whose frame size changes with the frames before the change measured (REQ-REL-1cf0ac3e)", async () => {
      await leds();
      const run = stubbed("leds-resize", [
        "watch",
        "--camera",
        "cam1",
        "--seconds",
        "6",
        ...box("A", 40),
        "--run-id",
        "z",
      ]);
      expect(run.code, run.stderr).toBe(3);
      const document = result("z");
      const changed = document.problems.find((problem: Json) => problem.code === "frame-size-changed");
      expect(changed.message).toContain("from 320x240 to 160x120");
      expect(document.watch.frames).toBe(95);
      expect(byName(document).A.state).toBe("blinking");
    });

    it("blocks a region outside the frame after closing the camera (REQ-FUNC-442b717f)", async () => {
      await leds();
      const run = stubbed("leds", [
        "watch",
        "--camera",
        "cam1",
        "--region",
        "X=300,200,50,50",
        "--run-id",
        "o",
      ]);
      expect(run.code).toBe(2);
      const document = result("o");
      expect(document.status).toBe("blocked");
      const problem = document.problems.find((entry: Json) => entry.code === "region-outside");
      expect(problem.message).toContain("X");
      expect(problem.message).toContain("320x240");
      expect(run.stderr).toContain('"call": "release"');
      expect(existsSync(join(root, "vision-results", "o", "levels.csv"))).toBe(false);
    });

    it("refuses malformed regions and limits before opening anything (REQ-FUNC-c91df30b)", async () => {
      const many = Array.from({ length: 17 }, (_, index) => ["--region", `L${index}=0,0,4,4`]).flat();
      for (const extra of [
        ["--seconds", "0"],
        ["--seconds", "61"],
        ["--min-contrast", "2"],
        ["--region", "LED=1,2,3"],
        ["--region", "a b=1,2,3,4"],
        ["--region", "W=0,0,1,4"],
        ["--region", "A=0,0,4,4", "--region", "A=8,8,4,4"],
        many,
      ]) {
        const run = camera(["watch", "--camera", "cam1", ...extra]);
        expect(run.code, extra.join(" ")).toBe(2);
        expect(run.json).toMatchObject({ kind: "camera-refusal", problems: [{ code: "request" }] });
      }
      expect(existsSync(join(root, "vision-results"))).toBe(false);
    });

    it("stops at VERA's stop request with the measurement kept (REQ-REL-a0e33f99)", async () => {
      await leds();
      const control = join(root, "control");
      await mkdir(control);
      const run = stubbed("leds-stop", ["watch", "--camera", "cam1", ...box("A", 40), "--run-id", "x"], {
        VERA_RUN_CONTROL: control,
      });
      expect(run.code, run.stderr).toBe(5);
      const document = result("x");
      expect(document.status).toBe("interrupted");
      expect(document.watch.frames).toBe(56);
      expect(byName(document).A.state).toBe("blinking");
      expect(JSON.parse(readFileSync(join(control, "state.json"), "utf8"))).toMatchObject({
        phase: "released",
      });
    });

    it("applies a manual exposure for the watch and restores it (REQ-FUNC-fe27fd72)", async () => {
      await leds();
      const run = stubbed("leds", [
        "watch",
        "--camera",
        "cam1",
        "--seconds",
        "1",
        "--exposure",
        "-8",
        ...box("A", 40),
        "--run-id",
        "e",
      ]);
      expect(run.code, run.stderr).toBe(0);
      const document = result("e");
      expect(document.settings).toMatchObject({ readback: { exposure: -8 }, restored: { exposure: -11 } });
      expect(document.physical).toBe("confirmed");
      expect(document.notes.map((note: Json) => note.code)).not.toContain("auto-exposure");
    });

    it("ends a watch whose camera stops answering incomplete with frame-timeout (REQ-REL-6dff7506)", async () => {
      await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", path: "stub" }]);
      await registry([cam1]);
      const run = stubbed("hang", [
        "watch",
        "--camera",
        "cam1",
        "--warmup",
        "0",
        "--frame-timeout",
        "1",
        "--run-id",
        "h",
      ]);
      expect(run.code).toBe(3);
      expect(result("h").problems.map((problem: Json) => problem.code)).toContain("frame-timeout");
    });
  });

  it("recovers the rendering camera's intrinsics and distortion and lists the image without a board (REQ-FUNC-df945a85)", async () => {
    const run = camera(
      ["calibrate", "--images", views("cal"), "--chessboard", "9x6", "--square-mm", "20", "--run-id", "c"],
      {
        VERA_PATH_SCOPE: "filesystem",
      },
    );
    expect(run.code).toBe(0);
    const truth = JSON.parse(readFileSync(join(views("cal"), "truth.json"), "utf8"));
    const calibration = JSON.parse(
      readFileSync(join(root, "vision-results", "c", "calibration.json"), "utf8"),
    );
    const k = calibration.cameraMatrix;
    const t = truth.cameraMatrix;
    for (const [row, col] of [
      [0, 0],
      [1, 1],
      [0, 2],
      [1, 2],
    ] as const)
      expect(Math.abs(k[row][col] - t[row][col]) / t[row][col]).toBeLessThan(0.01);
    expect(Math.abs(calibration.distortion[0] - truth.distortion[0])).toBeLessThan(0.02);
    expect(calibration).toMatchObject({
      kind: "camera-calibration",
      usable: true,
      views: 15,
      image: { width: 960, height: 540 },
    });
    expect(calibration.rms).toBeLessThan(0.5);
    expect(calibration.coverage).toBeGreaterThan(0.5);
    expect(calibration.rejected).toEqual([{ file: "blank-001.png", reason: "board-not-detected" }]);
    expect(Object.keys(calibration.stdDeviations)).toEqual(["fx", "fy", "cx", "cy"]);
    expect(calibration.perView).toHaveLength(15);
  });

  it("refuses calibrate and validate without the target's dimensions (REQ-FUNC-3d0ebb3e)", async () => {
    const env = { VERA_PATH_SCOPE: "filesystem" };
    const calibrate = camera(["calibrate", "--images", views("cal"), "--chessboard", "9x6"], env);
    const validate = camera(
      ["validate", "--calibration", "c.json", "--images", views("val"), "--square-mm", "20"],
      env,
    );
    for (const run of [calibrate, validate]) {
      expect(run.code).toBe(2);
      expect(codes(run)).toEqual(["target-undefined"]);
    }
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  describe("with a calibration", () => {
    const env = { VERA_PATH_SCOPE: "filesystem" };
    const calibrate = (run: string, images: string, extra: string[] = []) =>
      camera(
        [
          "calibrate",
          "--images",
          images,
          "--chessboard",
          "9x6",
          "--square-mm",
          "20",
          "--run-id",
          run,
          ...extra,
        ],
        env,
      );
    const validate = (calibration: string, images: string, extra: string[] = []) =>
      camera(
        [
          "validate",
          "--calibration",
          calibration,
          "--images",
          images,
          "--chessboard",
          "9x6",
          "--square-mm",
          "20",
          ...extra,
        ],
        env,
      );
    const calibrationOf = (run: string) => `vision-results/${run}/calibration.json`;

    it("marks too few views and a clustered set unusable and refuses to apply them (REQ-REL-40b316bd)", async () => {
      const few = calibrate("few", views("few"));
      expect(few.code).toBe(3);
      expect(codes(few)).toContain("too-few-views");
      expect(JSON.parse(readFileSync(join(root, calibrationOf("few")), "utf8")).usable).toBe(false);
      const clustered = calibrate("cl", views("cluster"));
      expect(codes(clustered)).toContain("coverage-low");
      const refused = validate(calibrationOf("few"), views("val"));
      expect(refused.code).toBe(2);
      expect(codes(refused)).toEqual(["calibration-unusable"]);
    });

    it("passes independent views, fails a calibration without distortion and gives unknown without a board (REQ-FUNC-9527a4f6)", async () => {
      expect(calibrate("c", views("cal")).code).toBe(0);
      const good = validate(calibrationOf("c"), views("val"), ["--run-id", "v"]);
      expect(good.code).toBe(0);
      expect(good.json).toMatchObject({ status: "completed", verdict: "pass" });
      const document = result("v");
      expect(document.views).toHaveLength(5);
      expect(document.summary.planarMaxPx).toBeLessThan(1);
      expect(document.summary.planarMaxMm).toBeLessThan(0.5);
      const calibration = JSON.parse(readFileSync(join(root, calibrationOf("c")), "utf8"));
      await writeFile(
        join(root, "nodist.json"),
        JSON.stringify({ ...calibration, distortion: calibration.distortion.map(() => 0) }),
      );
      const bad = validate("nodist.json", views("val"));
      expect(bad.code).toBe(1);
      expect(bad.json.verdict).toBe("fail");
      const none = validate(calibrationOf("c"), views("blank"));
      expect(none.code).toBe(3);
      expect(none.json).toMatchObject({ verdict: "unknown", status: "incomplete" });
    });

    it("refuses to validate on the calibration's own images (REQ-DATA-c3aefe3e)", async () => {
      calibrate("c", views("cal"));
      const run = validate(calibrationOf("c"), views("cal"));
      expect(run.code).toBe(2);
      expect(codes(run)).toEqual(["not-independent"]);
      // blank-001.png was rejected (no board), so it is not a calibration image; view-001.png is.
      expect(run.json.problems[0].message).toContain("view-001.png is the calibration image view-001.png");
      expect((await readdir(join(root, "vision-results"))).sort()).toEqual(["c"]);
    });

    it("refuses another resolution, another camera and another manual focus (REQ-FUNC-7a810333)", async () => {
      await devices([
        { name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("cal") },
        { name: "Integrated Camera", vid: "5986", pid: "11ad", source: views("val") },
        { name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("val") },
      ]);
      await registry([
        { ...cam1, match: "d0/" },
        { alias: "laptop", kind: "camera", resource: "usb:5986:11ad" },
        { alias: "camv", kind: "camera", resource: "usb:1d6c:0103", match: "d2/" },
      ]);
      const capture = (alias: string, run: string, frames: number, extra: string[] = []) =>
        camera([
          "capture",
          "--camera",
          alias,
          "--frames",
          String(frames),
          "--warmup",
          "0",
          "--run-id",
          run,
          ...extra,
        ]);
      capture("cam1", "kc", 16, ["--focus", "30"]);
      expect(calibrate("c", "vision-results/kc").code).toBe(0);
      const runs = async () => (await readdir(join(root, "vision-results"))).sort();
      const refused = async (images: string, code: string) => {
        const before = await runs();
        const run = validate(calibrationOf("c"), images);
        expect(run.code).toBe(2);
        expect(codes(run)).toEqual([code]);
        expect(await runs()).toEqual(before);
      };
      await refused(views("small"), "resolution-mismatch");
      capture("laptop", "kl", 5);
      await refused("vision-results/kl", "camera-mismatch");
      capture("camv", "kf", 5, ["--focus", "40"]);
      await refused("vision-results/kf", "focus-mismatch");
      capture("camv", "ks", 5, ["--focus", "30"]);
      const same = validate(calibrationOf("c"), "vision-results/ks");
      expect(same.json.verdict).toBe("pass");
      expect(existsSync(join(root, "vision-results", "kc", "result.json"))).toBe(true);
    });

    it("straightens the board's corner rows when it undistorts (REQ-FUNC-c8452d63)", async () => {
      calibrate("c", views("cal"));
      const run = camera(
        ["undistort", "--calibration", calibrationOf("c"), "--images", views("val"), "--run-id", "u"],
        env,
      );
      expect(run.code).toBe(0);
      const document = result("u");
      expect(document.images).toHaveLength(5);
      expect(document.newCameraMatrix).toHaveLength(3);
      const bend = [
        "import sys, json, pathlib, cv2, numpy as np",
        "def worst(path):",
        "    g = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)",
        "    ok, c = cv2.findChessboardCornersSB(g, (9, 6))",
        "    rows = c.reshape(6, 9, 2)",
        "    out = 0.0",
        "    for line in list(rows) + list(rows.transpose(1, 0, 2)):",
        "        a, b = line[0], line[-1]; d = (b - a) / np.linalg.norm(b - a)",
        "        out = max(out, float(np.abs((line - a) @ np.array([-d[1], d[0]])).max()))",
        "    return out",
        "src, run = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])",
        "print(json.dumps([[worst(src / f'check-{i:03d}.png'), worst(run / 'undistorted' / f'check-{i:03d}.png')] for i in range(1, 6)]))",
      ].join("\n");
      const bends = check(bend, views("val"), join(root, "vision-results", "u")) as unknown as number[][];
      expect(Math.max(...bends.map((pair) => pair[0] ?? 0))).toBeGreaterThan(1);
      for (const pair of bends) expect(pair[1]).toBeLessThan(0.5);
    });

    it("refuses a capture whose frame changed after the capture (REQ-DATA-13460720)", async () => {
      await devices([{ name: "HD 3MP WEBCAM", vid: "1d6c", pid: "0103", source: views("cal") }]);
      await registry([cam1]);
      camera(["capture", "--camera", "cam1", "--frames", "16", "--warmup", "0", "--run-id", "kc"]);
      const frame = join(root, "vision-results", "kc", "frames", "frame-0003.png");
      const bytes = readFileSync(frame);
      const at = bytes.length - 20;
      bytes.writeUInt8(bytes.readUInt8(at) ^ 0xff, at);
      await writeFile(frame, bytes);
      const run = calibrate("c", "vision-results/kc");
      expect(run.code).toBe(2);
      expect(codes(run)).toEqual(["image-changed"]);
      expect(run.json.problems[0].message).toContain("frame-0003.png");
      expect(existsSync(join(root, "vision-results", "c"))).toBe(false);
    });
  });
});
