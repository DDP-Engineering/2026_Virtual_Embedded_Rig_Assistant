// vision-inspection (VIS-02, spec REQ-DATA-945323e2): the helper runs as a real process on VERA_VISION_PYTHON (a Python
// with the pinned opencv-python-headless and numpy). tests/support/render-inspection-parts.py renders the bench through
// a known camera model and pose - a plate with 8 mm holes, a chessboard reference at the same pose, the true
// calibration, a recipe and a labelled tune/test set with planted defects - so measurements are checked against an
// exact truth. Without VERA_VISION_PYTHON the helper tests report a skip.
// REQ-DATA-945323e2 REQ-FUNC-d747cc40 REQ-FUNC-fd2e25b7 REQ-FUNC-27acb8ac REQ-REL-94b2e490 REQ-REL-677cb811
// REQ-REL-2341f2dd REQ-FUNC-e98e7316 REQ-FUNC-d10ef721 REQ-DATA-b8652e13 REQ-DATA-2367cdfe REQ-FUNC-767660f2
// REQ-SEC-60572f0a REQ-PLAT-eba77635
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { reportSkip } from "../support/skip-marker.js";

const software = fileURLToPath(new URL("../../", import.meta.url));
const plugins = join(software, "plugins");
const pluginFolder = join(plugins, "vision-inspection");
const support = join(pluginFolder, "scripts", "vision_inspection");
const script = join(pluginFolder, "scripts", "vision_inspect.py");
const renderer = fileURLToPath(new URL("../support/render-inspection-parts.py", import.meta.url));
const python = process.env.VERA_VISION_PYTHON;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));

// biome-ignore lint/suspicious/noExplicitAny: result documents are checked field by field.
type Json = Record<string, any>;

describe("vision-inspection package", () => {
  it("validates the manifest, joins the vision pack and lists its skill and help (REQ-DATA-945323e2)", async () => {
    const checked = validatePluginManifest(manifest());
    expect(checked.issues).toEqual([]);
    expect(checked.manifest?.platforms).toEqual(["windows-x64", "linux-x64"]);
    expect(Object.keys(checked.manifest?.programs ?? {})).toEqual(["vision-inspect"]);
    const catalog = parse(readFileSync(join(plugins, "catalog.yaml"), "utf8"));
    expect(catalog.official).toContain("vision-inspection");
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    expect(packs.find((pack: { id: string }) => pack.id === "vision").groups).toContainEqual({
      name: "Visual inspection",
      plugins: ["vision-inspection"],
      default: true,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    for (const language of ["en", "ro", "de", "fr"])
      expect(readFileSync(join(pluginFolder, "help", `${language}.md`), "utf8")).toContain("vision-results/");
    expect(readFileSync(join(pluginFolder, "skills", "visual-inspection", "SKILL.md"), "utf8")).toContain(
      "name: visual-inspection",
    );
  });

  it("rates every operation safe and imports no device, network or process API (REQ-SEC-60572f0a)", async () => {
    const rules = manifest().rules;
    for (const args of [
      ["--version"],
      ["validate-recipe", "--recipe", "r.json"],
      ["evaluate-image", "--recipe", "r.json", "--image", "a.png"],
      ["evaluate-dataset", "--recipe", "r.json", "--dataset", "d.json", "--split", "test"],
      ["compare", "--a", "x", "--b", "y"],
    ])
      expect(classifyCommand(rules, "vision-inspect", args).risk, args.join(" ")).toBe("safe");
    for (const name of await readdir(support)) {
      if (!name.endsWith(".py")) continue;
      const text = await readFile(join(support, name), "utf8");
      expect(text, name).not.toMatch(
        /^\s*(?:import|from)\s+(?:socket|urllib|http|requests|ssl|subprocess|cv2_enumerate_cameras)\b/m,
      );
      expect(text, name).not.toContain("VideoCapture");
    }
  });

  it("keeps the shared vision modules byte-identical with vision-camera (REQ-DATA-945323e2)", async () => {
    for (const name of ["calib.py", "images.py", "workspace.py", "errors.py"])
      expect(sha256(await readFile(join(support, name))), name).toBe(
        sha256(await readFile(join(plugins, "vision-camera", "scripts", "vision_camera", name))),
      );
  });
});

reportSkip(
  !python,
  "vision-inspection helper",
  "set VERA_VISION_PYTHON to a Python with the plugin's pinned packages",
);

describe.skipIf(!python)("vision-inspection helper", () => {
  let parts = "";
  let root = "";
  let truth: Json = {};
  let recipe: Json = {};

  beforeAll(async () => {
    parts = await realpath(await mkdtemp(join(tmpdir(), "vera-inspection-parts-")));
    const done = spawnSync(python as string, [renderer, "--out", parts], {
      encoding: "utf8",
      timeout: 300_000,
    });
    if (done.status !== 0) throw Error(done.stderr);
    truth = JSON.parse(readFileSync(join(parts, "truth.json"), "utf8"));
    recipe = JSON.parse(readFileSync(join(parts, "recipe.json"), "utf8"));
  }, 600_000);
  afterAll(async () => {
    if (parts) await rm(parts, { recursive: true, force: true, maxRetries: 3 });
  });
  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "vera-inspection-")));
    return async () => {
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    };
  });

  /** Runs vision-inspect in the parts folder; run folders go to the test's own results folder. */
  const inspect = (args: string[]): { code: number | null; json: Json; stderr: string } => {
    const writes = ["evaluate-image", "evaluate-dataset", "compare"].includes(args[0] as string);
    const done = spawnSync(
      python as string,
      [script, ...args, ...(writes ? ["--results-dir", join(root, "vision-results")] : [])],
      {
        cwd: parts,
        encoding: "utf8",
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", VERA_PATH_SCOPE: "filesystem" },
        timeout: 300_000,
      },
    );
    let json: Json = {};
    try {
      json = JSON.parse(done.stdout.trim().split("\n").at(-1) || "{}");
    } catch {
      json = {};
    }
    return { code: done.status, json, stderr: done.stderr };
  };
  const result = (run: string): Json =>
    JSON.parse(readFileSync(join(root, "vision-results", run, "result.json"), "utf8"));
  const recipeFile = async (name: string, change: (copy: Json) => void) => {
    const copy = structuredClone(recipe);
    change(copy);
    await writeFile(join(parts, name), JSON.stringify(copy));
    return name;
  };
  const evaluate = (image: string, run: string, recipeName = "recipe.json") =>
    inspect(["evaluate-image", "--recipe", recipeName, "--image", image, "--run-id", run]);
  const criteria = (run: string): Record<string, Json> =>
    Object.fromEntries(result(run).criteria.map((row: Json) => [row.id, row]));

  it("accepts the rendered recipe and lists every problem of a faulty one with its path (REQ-FUNC-d747cc40)", async () => {
    const ok = inspect(["validate-recipe", "--recipe", "recipe.json"]);
    expect(ok.code).toBe(0);
    expect(ok.json).toMatchObject({ kind: "recipe-check", status: "completed", problems: [] });
    expect(ok.json.recipe.space).toMatchObject({ type: "chessboard", inner: [9, 6] });
    const faulty = await recipeFile("faulty.json", (copy) => {
      copy.colour = "red";
      copy.rois.huge = [1200, 900, 200, 200];
      copy.criteria[0].max = 5;
      copy.criteria[0].nominal = 4;
      copy.criteria[3].equals = 1;
      delete copy.criteria[3].nominal;
      delete copy.criteria[3].tolerance;
      copy.criteria[2].roi = "nowhere";
    });
    const refused = inspect(["validate-recipe", "--recipe", faulty]);
    expect(refused.code).toBe(2);
    const messages = refused.json.problems.map((problem: Json) => problem.message).join("\n");
    for (const path of [
      "$.colour",
      "$.rois.huge",
      "$.criteria[0]",
      "$.criteria[3].equals",
      "$.criteria[2].roi",
    ])
      expect(messages).toContain(path);
    expect(refused.json.problems.every((problem: Json) => problem.code === "recipe-invalid")).toBe(true);
    const noPlane = await recipeFile("no-plane.json", (copy) => {
      delete copy.plane;
    });
    expect(inspect(["validate-recipe", "--recipe", noPlane]).json.problems[0].message).toContain(
      "mm needs a plane",
    );
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("rejects mismatched references and unusable calibration without writing results", async () => {
    const badReference = await recipeFile("bad-reference.json", (copy) => {
      copy.plane.chessboard.image = "images/good-01.png";
    });
    expect(inspect(["validate-recipe", "--recipe", badReference]).json.problems[0].message).toContain(
      "shows no 9x6 chessboard",
    );
    const calibration = JSON.parse(readFileSync(join(parts, "calibration.json"), "utf8"));
    await writeFile(
      join(parts, "small-cal.json"),
      JSON.stringify({ ...calibration, image: { width: 640, height: 480 } }),
    );
    const otherSize = await recipeFile("other-size.json", (copy) => {
      copy.calibration = "small-cal.json";
    });
    expect(inspect(["validate-recipe", "--recipe", otherSize]).json.problems[0].message).toContain("640x480");
    await writeFile(join(parts, "unusable-cal.json"), JSON.stringify({ ...calibration, usable: false }));
    const unusable = await recipeFile("unusable.json", (copy) => {
      copy.calibration = "unusable-cal.json";
    });
    expect(inspect(["validate-recipe", "--recipe", unusable]).json.problems[0].message).toContain("unusable");
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("reports invalid rules, units, regions and reference sizes without writing results", async () => {
    const more: [string, (copy: Json) => void, string][] = [
      [
        "no-rule.json",
        (copy) => delete copy.criteria[1].min && delete copy.criteria[1].max,
        "exactly one rule",
      ],
      ["even.json", (copy) => (copy.plane.chessboard.inner = [8, 6]), "one even and one odd"],
      ["px-plane.json", (copy) => (copy.units = "px"), "remove the plane or use mm"],
      ["list-roi.json", (copy) => (copy.criteria[0].roi = ["plate"]), "$.criteria[0].roi"],
      ["small-ref.json", (copy) => (copy.plane.chessboard.image = "extra/resized.png"), "1280x960"],
    ];
    for (const [name, change, text] of more) {
      const run = inspect(["validate-recipe", "--recipe", await recipeFile(name, change)]);
      expect(run.code, name).toBe(2);
      expect(run.json.problems.map((problem: Json) => problem.message).join("\n"), name).toContain(text);
    }
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("passes good plates and fails each planted defect on its criterion, with the image and an overlay (REQ-FUNC-fd2e25b7)", async () => {
    const good = evaluate("images/good-01.png", "g");
    expect(good.code).toBe(0);
    expect(good.json).toMatchObject({ verdict: "pass", summary: { fail: [], unknown: [] } });
    const document = result("g");
    expect(document).toMatchObject({
      format: 1,
      kind: "inspection-result",
      operation: "evaluate-image",
      status: "completed",
      tool: { name: "vision-inspection", version: "0.1.0", opencv: expect.stringMatching(/^5\./) },
      host: { platform: expect.stringMatching(/-x64$/) },
      inputs: {
        recipe: { sha256: sha256(readFileSync(join(parts, "recipe.json"))) },
        calibration: { sha256: sha256(readFileSync(join(parts, "calibration.json"))) },
        plane: { type: "chessboard", sha256: sha256(readFileSync(join(parts, "reference.png"))) },
        image: { sha256: sha256(readFileSync(join(parts, "images", "good-01.png"))) },
      },
    });
    expect(document.started <= document.ended).toBe(true);
    expect(document.artifacts.map((artifact: Json) => artifact.path).sort()).toEqual([
      "input.png",
      "overlay.png",
      "report.md",
    ]);
    expect(result("g").criteria[0]).toMatchObject({
      id: "plate-present",
      roi: "plate",
      unit: "mm2",
      verdict: "pass",
    });
    for (const file of ["input.png", "overlay.png", "report.md"])
      expect(existsSync(join(root, "vision-results", "g", file)), file).toBe(true);
    const cases: [string, string[], Json[]][] = [
      ["small-hole-1", ["hole2-d"], []],
      ["missing-hole-1", ["hole-count"], [{ id: "hole3-d", reason: "no-object" }]],
      ["rotated-1", ["plate-angle", "hole1-pos"], []],
      [
        "empty-1",
        ["plate-present", "hole-count"],
        expect.arrayContaining([{ id: "hole1-d", reason: "no-object" }]),
      ],
    ];
    for (const [image, failed, unknown] of cases) {
      const run = evaluate(`images/${image}.png`, image);
      expect(run.code, image).toBe(1);
      expect(run.json.verdict, image).toBe("fail");
      expect(run.json.summary.fail, image).toEqual(failed);
      expect(run.json.summary.unknown, image).toEqual(unknown);
    }
  });

  it("measures holes in millimetres against the rendering's truth, and needs the calibration for it (REQ-FUNC-27acb8ac)", async () => {
    for (const image of ["good-01", "good-02", "good-03"]) {
      evaluate(`images/${image}.png`, image);
      const rows = criteria(image);
      const holes = truth.images[image].holes;
      for (const id of ["hole1-d", "hole2-d", "hole3-d", "hole4-d"])
        expect(Math.abs(rows[id]?.value - 8), `${image} ${id}`).toBeLessThan(0.1);
      const [x, y] = rows["hole1-pos"]?.value ?? [Number.NaN, Number.NaN];
      expect(Math.hypot(x - holes[0].centre[0], y - holes[0].centre[1]), image).toBeLessThan(0.15);
      const pitch = Math.hypot(
        holes[1].centre[0] - holes[0].centre[0],
        holes[1].centre[1] - holes[0].centre[1],
      );
      expect(Math.abs(rows.pitch?.value - pitch), image).toBeLessThan(0.05);
      expect(Math.abs(rows["plate-angle"]?.value - truth.images[image].angle), image).toBeLessThan(0.1);
    }
    const uncalibrated = await recipeFile("no-calibration.json", (copy) => {
      delete copy.calibration;
    });
    evaluate("images/good-01.png", "nc", uncalibrated);
    const holes = truth.images["good-01"].holes;
    const pitch = Math.hypot(
      holes[1].centre[0] - holes[0].centre[0],
      holes[1].centre[1] - holes[0].centre[1],
    );
    expect(Math.abs(criteria("nc").pitch?.value - pitch)).toBeGreaterThan(0.3);
  });

  it("keeps the plane frame on the board whatever corner OpenCV starts from (REQ-FUNC-27acb8ac)", async () => {
    const turn = [
      "import sys, cv2",
      "for source, target in zip(sys.argv[1::2], sys.argv[2::2]):",
      "    cv2.imwrite(target, cv2.rotate(cv2.imread(source), cv2.ROTATE_180))",
    ].join("\n");
    const done = spawnSync(
      python as string,
      ["-c", turn, "reference.png", "reference-turned.png", "images/good-01.png", "good-01-turned.png"],
      { cwd: parts, encoding: "utf8" },
    );
    expect(done.status, done.stderr).toBe(0);
    const rect = (r: number[]) => [
      1280 - (r[0] ?? 0) - (r[2] ?? 0),
      960 - (r[1] ?? 0) - (r[3] ?? 0),
      r[2],
      r[3],
    ];
    const turned = await recipeFile("turned.json", (copy) => {
      copy.plane.chessboard.image = "reference-turned.png";
      copy.rois = Object.fromEntries(
        Object.entries(copy.rois).map(([name, r]) => [name, rect(r as number[])]),
      );
      delete copy.calibration; // the lens model is not symmetric under the turn; the frame is what is checked
    });
    const straight = await recipeFile("straight.json", (copy) => {
      delete copy.calibration;
    });
    evaluate("good-01-turned.png", "turned", turned);
    evaluate("images/good-01.png", "straight", straight);
    const [x1, y1] = criteria("turned")["hole1-pos"]?.value ?? [Number.NaN, Number.NaN];
    const [x2, y2] = criteria("straight")["hole1-pos"]?.value ?? [Number.NaN, Number.NaN];
    expect(Math.hypot(x1 - x2, y1 - y2)).toBeLessThan(0.5);
    expect(
      Math.abs(criteria("turned")["plate-angle"]?.value - criteria("straight")["plate-angle"]?.value),
    ).toBeLessThan(0.2);
  });

  it("does not measure a hole outside the reference region (REQ-REL-94b2e490)", async () => {
    const tab = await recipeFile("tab.json", (copy) => {
      copy.rois.tab = truth.tabRoi;
      copy.criteria.push({
        id: "tab-d",
        roi: "tab",
        measure: "diameter",
        segment: { polarity: "dark" },
        nominal: 6,
        tolerance: 0.25,
      });
    });
    const run = evaluate("extra/tab.png", "t", tab);
    expect(run.json.summary.unknown).toEqual([{ id: "tab-d", reason: "outside-reference" }]);
    expect(run.json.verdict).not.toBe("pass");
  });

  it("makes every criterion unknown for a blurred or dark image (REQ-REL-677cb811)", async () => {
    for (const image of ["blurred", "dark"]) {
      const run = evaluate(`extra/${image}.png`, image);
      expect(run.code, image).toBe(3);
      expect(run.json.verdict, image).toBe("unknown");
      expect(
        result(image).criteria.every((row: Json) => row.reason === "image-quality"),
        image,
      ).toBe(true);
      expect(run.json.problems[0].code).toBe("image-quality");
    }
  });

  it("never passes a hole that is covered or missing (REQ-REL-2341f2dd)", async () => {
    const run = evaluate("extra/occluded.png", "o");
    expect(run.json.verdict).not.toBe("pass");
    expect(criteria("o")["hole1-d"]).toMatchObject({ verdict: "unknown", reason: "object-cut" });
    evaluate("images/empty-1.png", "e");
    expect(criteria("e")["hole2-d"]).toMatchObject({ verdict: "unknown", reason: "no-object" });
  });

  it("refuses an image of another size before writing anything (REQ-FUNC-e98e7316)", () => {
    const run = evaluate("extra/resized.png", "r");
    expect(run.code).toBe(2);
    expect(run.json).toMatchObject({ format: 1, kind: "inspection-refusal", status: "refused" });
    expect(run.json.problems[0].code).toBe("size-mismatch");
    expect(existsSync(join(root, "vision-results", "r"))).toBe(false);
  });

  it("reports per split the confusion matrix, Wilson intervals and unknowns, never as accepts (REQ-FUNC-d10ef721)", async () => {
    const dataset = JSON.parse(readFileSync(join(parts, "dataset.json"), "utf8"));
    dataset.images.push({ file: "extra/blurred.png", label: "good", split: "tune" });
    await writeFile(join(parts, "with-unknown.json"), JSON.stringify(dataset));
    const run = inspect([
      "evaluate-dataset",
      "--recipe",
      "recipe.json",
      "--dataset",
      "with-unknown.json",
      "--run-id",
      "d",
    ]);
    expect(run.code).toBe(0);
    const metrics = result("d").metrics;
    expect(metrics.test.confusion).toEqual({
      good: { pass: 5, fail: 0, unknown: 0 },
      defect: { pass: 0, fail: 4, unknown: 0 },
    });
    expect(metrics.tune.confusion).toEqual({
      good: { pass: 5, fail: 0, unknown: 1 },
      defect: { pass: 0, fail: 4, unknown: 0 },
    });
    // Wilson upper bounds for 0 of n: z^2 / (n + z^2).
    expect(metrics.test.falseAccept).toEqual({ count: 0, of: 4, rate: 0, ci95: [0, 0.489891] });
    expect(metrics.test.falseReject).toEqual({ count: 0, of: 5, rate: 0, ci95: [0, 0.434482] });
    expect(metrics.tune.falseReject).toMatchObject({ count: 0, of: 6 });
    expect(metrics.tune.unknownRate.good).toMatchObject({ count: 1, of: 6 });
    const blurred = result("d").images.find((row: Json) => row.file === "extra/blurred.png");
    expect(blurred).toMatchObject({
      verdict: "unknown",
      overlay: expect.stringMatching(/^overlays\/\d{4}-blurred\.png$/),
    });
    expect(existsSync(join(root, "vision-results", "d", blurred.overlay))).toBe(true);
    // Two misjudged images of one name in two folders get two overlays (numbered), not a failed run.
    const copy = [
      "import cv2, pathlib",
      "image = cv2.imread('extra/occluded.png'); image[0, 0] = (0, 0, 0)",
      "pathlib.Path('more').mkdir(exist_ok=True); cv2.imwrite('more/occluded.png', image)",
    ].join("\n");
    expect(spawnSync(python as string, ["-c", copy], { cwd: parts }).status).toBe(0);
    const twins = {
      ...dataset,
      images: [
        ...dataset.images,
        { file: "extra/occluded.png", label: "good", split: "tune" },
        { file: "more/occluded.png", label: "good", split: "tune" },
      ],
    };
    await writeFile(join(parts, "twins.json"), JSON.stringify(twins));
    const both = inspect([
      "evaluate-dataset",
      "--recipe",
      "recipe.json",
      "--dataset",
      "twins.json",
      "--run-id",
      "tw",
    ]);
    expect(both.code).toBe(0);
    const overlays = result("tw")
      .images.filter((row: Json) => row.overlay)
      .map((row: Json) => row.overlay);
    expect(new Set(overlays).size).toBe(overlays.length);
    expect(overlays.filter((name: string) => name.endsWith("-occluded.png"))).toHaveLength(2);
  });

  it("flags a test split evaluated again after the recipe changed (REQ-DATA-b8652e13)", async () => {
    const test = (recipeName: string, run: string) =>
      inspect([
        "evaluate-dataset",
        "--recipe",
        recipeName,
        "--dataset",
        "dataset.json",
        "--split",
        "test",
        "--run-id",
        run,
      ]);
    test("recipe.json", "a1");
    const again = test("recipe.json", "a2");
    expect(again.json.notes.map((note: Json) => note.code)).not.toContain("test-reused");
    const tuned = await recipeFile("tuned.json", (copy) => {
      copy.criteria[3].tolerance = 0.2;
    });
    const changed = test(tuned, "b1");
    const note = changed.json.notes.find((entry: Json) => entry.code === "test-reused");
    expect(note.message).toContain("a1");
    expect(readFileSync(join(root, "vision-results", "b1", "report.md"), "utf8")).toContain("test-reused");
  });

  it("refuses a dataset with a missing, repeated or mislabelled entry (REQ-DATA-2367cdfe)", async () => {
    const base = JSON.parse(readFileSync(join(parts, "dataset.json"), "utf8"));
    await writeFile(join(parts, "extra", "copy.png"), readFileSync(join(parts, "images", "good-01.png")));
    const cases: [Json, string][] = [
      [{ file: "images/nowhere.png", label: "good", split: "tune" }, "nowhere.png"],
      [{ ...base.images[0] }, "a second time"],
      [{ file: "images/good-02.png", label: "ok", split: "tune" }, "use good or defect"],
      [{ file: "images/good-02.png", label: "good", split: "validation" }, "use tune or test"],
      [{ file: "extra/copy.png", label: "good", split: "test" }, "is the same image as images/good-01.png"],
    ];
    for (const [entry, text] of cases) {
      await writeFile(
        join(parts, "bad-dataset.json"),
        JSON.stringify({ ...base, images: [...base.images, entry] }),
      );
      const run = inspect(["evaluate-dataset", "--recipe", "recipe.json", "--dataset", "bad-dataset.json"]);
      expect(run.code, text).toBe(2);
      expect(run.json.problems[0].code, text).toBe("dataset-invalid");
      expect(run.json.problems[0].message, text).toContain(text);
    }
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("compares two recipe runs image by image and by rate (REQ-FUNC-767660f2)", async () => {
    inspect(["evaluate-dataset", "--recipe", "recipe.json", "--dataset", "dataset.json", "--run-id", "a"]);
    const strict = await recipeFile("strict.json", (copy) => {
      copy.criteria[3].tolerance = 0.001;
    });
    inspect(["evaluate-dataset", "--recipe", strict, "--dataset", "dataset.json", "--run-id", "b"]);
    const run = inspect([
      "compare",
      "--a",
      join(root, "vision-results", "a"),
      "--b",
      join(root, "vision-results", "b"),
      "--run-id",
      "c",
    ]);
    expect(run.code).toBe(0);
    const document = result("c");
    const a = Object.fromEntries(result("a").images.map((row: Json) => [row.sha256, row.verdict]));
    const b = Object.fromEntries(result("b").images.map((row: Json) => [row.sha256, row.verdict]));
    const changed = Object.keys(a).filter((sha) => a[sha] !== b[sha]);
    expect(document.images).toHaveLength(Object.keys(a).length);
    expect(document.images[0]).toMatchObject({
      label: expect.any(String),
      split: expect.any(String),
      a: expect.any(String),
    });
    expect(document.disagreements.map((row: Json) => row.sha256).sort()).toEqual(changed.sort());
    expect(document.deltas.test.falseReject).toBeCloseTo(
      result("b").metrics.test.falseReject.rate - result("a").metrics.test.falseReject.rate,
      6,
    );
    const notDataset = inspect([
      "compare",
      "--a",
      join(root, "vision-results", "c"),
      "--b",
      join(root, "vision-results", "a"),
    ]);
    expect(notDataset.code).toBe(2);
  });
});
