// edge-inference (VIS-03, spec REQ-DATA-b423f4c6): the helper runs as a real process on VERA_VISION_PYTHON (a Python
// with the pinned onnxruntime, onnx, numpy and OpenCV). tests/support/render-inspection-parts.py renders the plate set
// and tests/support/make-plate-classifier.py trains a small softmax classifier on rendered plates in numpy, exports it
// to ONNX and writes its spec, examples and per-image predictions from a numpy forward pass - independent of ONNX
// Runtime and of the plugin's preprocessing. Without VERA_VISION_PYTHON the helper tests report a skip.
// REQ-DATA-b423f4c6 REQ-FUNC-01af5f7c REQ-SEC-1fce3c52 REQ-FUNC-329965f9 REQ-FUNC-ac309cca REQ-FUNC-8c467cb5
// REQ-REL-021cc051 REQ-FUNC-58a50f3c REQ-FUNC-fce55c9f REQ-FUNC-be5169e2 REQ-SEC-415733ac REQ-PLAT-bf6685d6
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
const pluginFolder = join(plugins, "edge-inference");
const support = join(pluginFolder, "scripts", "edge_inference");
const script = join(pluginFolder, "scripts", "edge_infer.py");
const inspectScript = join(plugins, "vision-inspection", "scripts", "vision_inspect.py");
const renderer = fileURLToPath(new URL("../support/render-inspection-parts.py", import.meta.url));
const trainer = fileURLToPath(new URL("../support/make-plate-classifier.py", import.meta.url));
const python = process.env.VERA_VISION_PYTHON;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const manifest = (): PluginManifest => parse(readFileSync(join(pluginFolder, "plugin.yaml"), "utf8"));

// biome-ignore lint/suspicious/noExplicitAny: result documents are checked field by field.
type Json = Record<string, any>;

describe("edge-inference package", () => {
  it("validates the manifest, joins the vision pack and lists its skill and help (REQ-DATA-b423f4c6)", async () => {
    const checked = validatePluginManifest(manifest());
    expect(checked.issues).toEqual([]);
    expect(checked.manifest?.platforms).toEqual(["windows-x64", "linux-x64"]);
    expect(Object.keys(checked.manifest?.programs ?? {})).toEqual(["edge-infer"]);
    expect(parse(readFileSync(join(plugins, "catalog.yaml"), "utf8")).official).toContain("edge-inference");
    const packs = parse(readFileSync(join(plugins, "packs.yaml"), "utf8"));
    expect(packs.find((pack: { id: string }) => pack.id === "vision").groups).toContainEqual({
      name: "Model evaluation (ONNX)",
      plugins: ["edge-inference"],
      default: false,
    });
    expect(await core.checkCatalogSource(plugins)).toEqual([]);
    for (const language of ["en", "ro", "de", "fr"])
      expect(readFileSync(join(pluginFolder, "help", `${language}.md`), "utf8")).toContain("vision-results/");
    expect(readFileSync(join(pluginFolder, "skills", "model-evaluation", "SKILL.md"), "utf8")).toContain(
      "name: model-evaluation",
    );
  });

  it("rates every operation safe and runs ONNX Runtime on the CPU only, with no device, network or process API (REQ-SEC-415733ac)", async () => {
    const rules = manifest().rules;
    for (const args of [
      ["--version"],
      ["inspect-model", "--model", "m.onnx"],
      ["validate-io", "--model", "m.onnx", "--spec", "s.json", "--examples", "e.json"],
      ["infer-dataset", "--model", "m.onnx", "--spec", "s.json", "--dataset", "d.json", "--split", "test"],
      ["benchmark", "--model", "m.onnx", "--spec", "s.json", "--dataset", "d.json", "--threads", "1"],
      ["quantize", "--model", "m.onnx", "--spec", "s.json", "--dataset", "d.json"],
      ["compare", "--a", "x", "--b", "y"],
    ])
      expect(classifyCommand(rules, "edge-infer", args).risk, args.join(" ")).toBe("safe");
    let sessions = 0;
    for (const name of await readdir(support)) {
      if (!name.endsWith(".py")) continue;
      const text = await readFile(join(support, name), "utf8");
      expect(text, name).not.toMatch(
        /^\s*(?:import|from)\s+(?:socket|urllib|http|requests|ssl|subprocess|cv2_enumerate_cameras)\b/m,
      );
      expect(text, name).not.toContain("VideoCapture");
      expect(text, name).not.toContain("register_custom_ops_library");
      for (const call of text.matchAll(/InferenceSession\(([^)]*)\)/g)) {
        sessions += 1;
        expect(call[1], name).toContain("providers=[PROVIDER]");
      }
    }
    expect(sessions).toBe(1);
    expect(readFileSync(join(support, "model.py"), "utf8")).toContain('PROVIDER = "CPUExecutionProvider"');
  });

  it("keeps the shared modules byte-identical with vision-inspection (REQ-DATA-b423f4c6)", async () => {
    for (const name of ["labelled.py", "compare.py", "images.py", "workspace.py", "errors.py"])
      expect(sha256(await readFile(join(support, name))), name).toBe(
        sha256(await readFile(join(plugins, "vision-inspection", "scripts", "vision_inspection", name))),
      );
  });
});

reportSkip(
  !python,
  "edge-inference helper",
  "set VERA_VISION_PYTHON to a Python with the plugin's pinned packages",
);

describe.skipIf(!python)("edge-inference helper", () => {
  let parts = "";
  let root = "";
  let spec: Json = {};
  let predictions: Record<string, number[]> = {};

  beforeAll(async () => {
    parts = await realpath(await mkdtemp(join(tmpdir(), "vera-edge-parts-")));
    for (const [tool, args] of [
      [renderer, ["--out", parts]],
      [trainer, ["--parts", parts]],
    ] as const) {
      const done = spawnSync(python as string, [tool, ...args], { encoding: "utf8", timeout: 300_000 });
      if (done.status !== 0) throw Error(done.stderr);
    }
    spec = JSON.parse(readFileSync(join(parts, "model-spec.json"), "utf8"));
    predictions = JSON.parse(readFileSync(join(parts, "predictions.json"), "utf8"));
  }, 600_000);
  afterAll(async () => {
    if (parts) await rm(parts, { recursive: true, force: true });
  });
  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "vera-edge-")));
    return async () => {
      await rm(root, { recursive: true, force: true });
    };
  });

  const run = (program: string, args: string[]): { code: number | null; json: Json } => {
    const writes = !["inspect-model", "validate-recipe"].includes(args[0] as string);
    const done = spawnSync(
      python as string,
      [program, ...args, ...(writes ? ["--results-dir", join(root, "vision-results")] : [])],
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
    return { code: done.status, json };
  };
  const edge = (args: string[]) => run(script, args);
  const result = (id: string): Json =>
    JSON.parse(readFileSync(join(root, "vision-results", id, "result.json"), "utf8"));
  const specFile = async (name: string, change: (copy: Json) => void) => {
    const copy = structuredClone(spec);
    change(copy);
    await writeFile(join(parts, name), JSON.stringify(copy));
    return name;
  };
  const model = ["--model", "model.onnx", "--spec", "model-spec.json"];

  it("inspects the model's opsets, operators and dynamic input without running it on data (REQ-FUNC-01af5f7c)", () => {
    const checked = edge(["inspect-model", "--model", "model.onnx"]);
    expect(checked.code).toBe(0);
    expect(checked.json).toMatchObject({
      kind: "model-check",
      status: "completed",
      provider: "CPUExecutionProvider",
      model: {
        sha256: sha256(readFileSync(join(parts, "model.onnx"))),
        opsets: { "ai.onnx": 17 },
        operators: { Add: 1, Flatten: 1, MatMul: 1, Softmax: 1 },
        inputs: [{ name: "image", type: "float", shape: ["N", 1, 48, 64] }],
        outputs: [{ name: "probs", type: "float", shape: ["N", 2] }],
      },
    });
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("refuses custom operators, external tensor data and files that are not ONNX (REQ-SEC-1fce3c52)", async () => {
    await writeFile(join(parts, "not-a-model.onnx"), "this is text");
    const cases: [string, string, string][] = [
      ["custom-op.onnx", "custom-op", "com.example.custom:Mystery"],
      ["external.onnx", "model-invalid", "external files"],
      ["not-a-model.onnx", "model-invalid", "not an ONNX model"],
    ];
    for (const [file, code, text] of cases) {
      const refused = edge([
        "infer-dataset",
        "--model",
        file,
        "--spec",
        "model-spec.json",
        "--dataset",
        "dataset.json",
      ]);
      expect(refused.code, file).toBe(2);
      expect(refused.json).toMatchObject({ kind: "inference-refusal", status: "refused" });
      expect(refused.json.problems[0].code, file).toBe(code);
      expect(refused.json.problems[0].message, file).toContain(text);
    }
    expect(existsSync(join(root, "vision-results"))).toBe(false);
  });

  it("refuses a spec that does not fit the model's input or output (REQ-FUNC-329965f9)", async () => {
    const cases: [string, (copy: Json) => void, string][] = [
      ["wrong-name.json", (copy) => (copy.input.name = "pixels"), "the spec names one input 'pixels'"],
      [
        "rgb.json",
        (copy) => Object.assign(copy.input, { color: "rgb", mean: [0.5, 0.5, 0.5], std: [0.25, 0.25, 0.25] }),
        "channels is 1; the spec gives 3",
      ],
      ["wide.json", (copy) => (copy.input.width = 80), "width is 64; the spec gives 80"],
      ["three.json", (copy) => copy.output.labels.push("unsure"), "the spec lists 3 labels"],
    ];
    for (const [name, change, text] of cases) {
      const refused = edge([
        "infer-dataset",
        "--model",
        "model.onnx",
        "--spec",
        await specFile(name, change),
        "--dataset",
        "dataset.json",
      ]);
      expect(refused.code, name).toBe(2);
      expect(refused.json.problems[0], name).toMatchObject({ code: "io-mismatch" });
      expect(refused.json.problems[0].message, name).toContain(text);
    }
  });

  it("proves the preprocessing on examples from outside VERA, and catches a wrong scale (REQ-FUNC-ac309cca)", async () => {
    const good = edge(["validate-io", ...model, "--examples", "examples.json", "--run-id", "v"]);
    expect(good.code).toBe(0);
    expect(good.json).toMatchObject({ kind: "inference-result", operation: "validate-io", verdict: "pass" });
    expect(result("v").examples.every((row: Json) => row.pass && row.maxError <= 1e-4)).toBe(true);
    const wrong = await specFile("wrong-scale.json", (copy) => (copy.input.scale = 1));
    const bad = edge([
      "validate-io",
      "--model",
      "model.onnx",
      "--spec",
      wrong,
      "--examples",
      "examples.json",
    ]);
    expect(bad.code).toBe(1);
    expect(bad.json.verdict).toBe("fail");
    expect(bad.json.problems[0].code).toBe("output-mismatch");
  });

  it("gives each image the class, confidence and verdict of the independent forward pass, and the inspection rates (REQ-FUNC-8c467cb5)", async () => {
    const inferred = edge(["infer-dataset", ...model, "--dataset", "dataset.json", "--run-id", "i"]);
    expect(inferred.code).toBe(0);
    const document = result("i");
    expect(document).toMatchObject({
      format: 1,
      kind: "inference-result",
      operation: "infer-dataset",
      status: "completed",
      tool: { name: "edge-inference", onnxruntime: "1.32.0", provider: "CPUExecutionProvider" },
      inputs: { methodKind: "model", model: { sha256: sha256(readFileSync(join(parts, "model.onnx"))) } },
    });
    expect(document.host.logicalCores).toBeGreaterThan(0);
    const expected = { good: { pass: 0, fail: 0, unknown: 0 }, defect: { pass: 0, fail: 0, unknown: 0 } };
    for (const row of document.images) {
      const probs = predictions[row.file] as number[];
      const best = (probs[1] ?? 0) > (probs[0] ?? 0) ? 1 : 0;
      expect(row.class, row.file).toBe(["good", "defect"][best]);
      expect(Math.abs(row.confidence - (probs[best] ?? 0)), row.file).toBeLessThan(1e-5);
      const verdict = (probs[best] ?? 0) < 0.6 ? "unknown" : best === 0 ? "pass" : "fail";
      expect(row.verdict, row.file).toBe(verdict);
      if (row.split === "test") expected[row.label as "good" | "defect"][verdict as "pass"] += 1;
    }
    expect(document.metrics.test.confusion).toEqual(expected);
    const strict = await specFile("strict.json", (copy) => (copy.decision.minConfidence = 0.999));
    edge([
      "infer-dataset",
      "--model",
      "model.onnx",
      "--spec",
      strict,
      "--dataset",
      "dataset.json",
      "--run-id",
      "s",
    ]);
    for (const row of result("s").images)
      if (row.confidence < 0.999) expect(row.verdict, row.file).toBe("unknown");
    expect(result("s").images.some((row: Json) => row.verdict === "unknown")).toBe(true);
    expect(result("s").notes.map((note: Json) => note.code)).toContain("test-reused");
  });

  it("ends an inference at its time budget, keeping the images done (REQ-REL-021cc051)", () => {
    const limited = edge([
      "infer-dataset",
      ...model,
      "--dataset",
      "dataset.json",
      "--max-seconds",
      "0.000001",
      "--run-id",
      "t",
    ]);
    expect(limited.code).toBe(3);
    expect(result("t").status).toBe("incomplete");
    expect(result("t").problems.map((problem: Json) => problem.code)).toContain("time-limit");
    expect(result("t").images.length).toBeLessThan(18);
  });

  it("benchmarks engine and end-to-end latency on this host, and refuses a batch the model cannot take (REQ-FUNC-58a50f3c)", () => {
    const measured = edge([
      "benchmark",
      ...model,
      "--dataset",
      "dataset.json",
      "--runs",
      "20",
      "--warmup",
      "3",
      "--threads",
      "1",
      "--run-id",
      "b",
    ]);
    expect(measured.code).toBe(0);
    const document = result("b");
    expect(document.settings).toMatchObject({
      warmup: 3,
      runs: 20,
      threads: 1,
      batch: 1,
      provider: "CPUExecutionProvider",
    });
    expect(document.latency.engine.p50).toBeGreaterThan(0);
    expect(document.latency.endToEnd.p50).toBeGreaterThanOrEqual(document.latency.engine.p50);
    expect(document.peakMemoryMb).toBeGreaterThan(0);
    expect(document.host.cpu).toBeTruthy();
    expect(document.notes.map((note: Json) => note.code)).toContain("host-only");
    expect(
      edge(["benchmark", ...model, "--dataset", "dataset.json", "--runs", "4", "--batch", "2"]).code,
    ).toBe(0);
    const fixed = edge([
      "benchmark",
      "--model",
      "fixed-batch.onnx",
      "--spec",
      "model-spec.json",
      "--dataset",
      "dataset.json",
      "--batch",
      "2",
    ]);
    expect(fixed.code).toBe(2);
    expect(fixed.json.problems[0].code).toBe("batch-fixed");
  });

  it("quantizes a candidate on half the tune split and compares it on the other half, never on test (REQ-FUNC-fce55c9f)", async () => {
    const made = edge(["quantize", ...model, "--dataset", "dataset.json", "--run-id", "q"]);
    expect(made.code).toBe(0);
    const document = result("q");
    const dataset = JSON.parse(readFileSync(join(parts, "dataset.json"), "utf8"));
    const tune = dataset.images
      .filter((entry: Json) => entry.split === "tune")
      .map((entry: Json) => entry.file);
    const test = dataset.images
      .filter((entry: Json) => entry.split === "test")
      .map((entry: Json) => entry.file);
    expect(document.calibration.images).toEqual(tune.filter((_: string, index: number) => index % 2 === 0));
    expect(document.comparison.images).toEqual(tune.filter((_: string, index: number) => index % 2 === 1));
    for (const file of [...document.calibration.images, ...document.comparison.images])
      expect(test, file).not.toContain(file);
    expect(document.candidate.bytes).toBeLessThan(document.baseline.bytes);
    const candidate = join(root, "vision-results", "q", "model-int8.onnx");
    expect(sha256(readFileSync(candidate))).toBe(document.candidate.sha256);
    const operators = spawnSync(
      python as string,
      [
        "-c",
        "import onnx, sys; print(sorted({n.op_type for n in onnx.load(sys.argv[1]).graph.node}))",
        candidate,
      ],
      { encoding: "utf8" },
    );
    expect(operators.stdout).toContain("QuantizeLinear");
    expect(document.comparison.baseline.metrics.n).toBe(document.comparison.images.length);
    expect(document.comparison.candidate.metrics.n).toBe(document.comparison.images.length);
    expect(document.comparison.agreement).toBeGreaterThan(0);
    expect(document.comparison.agreement).toBeLessThanOrEqual(1);
    await writeFile(
      join(parts, "test-only.json"),
      JSON.stringify({ ...dataset, images: dataset.images.filter((entry: Json) => entry.split === "test") }),
    );
    const refused = edge(["quantize", ...model, "--dataset", "test-only.json"]);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0].message).toContain("the test split is never used here");
  });

  it("judges outputs that are not finite unknown and ends a model whose output does not fit its spec as an error (REQ-FUNC-8c467cb5)", () => {
    const poisoned = edge([
      "infer-dataset",
      "--model",
      "nan.onnx",
      "--spec",
      "model-spec.json",
      "--dataset",
      "dataset.json",
      "--run-id",
      "n",
    ]);
    expect(poisoned.code).toBe(3);
    expect(
      result("n").images.every((row: Json) => row.verdict === "unknown" && row.reason === "invalid-output"),
    ).toBe(true);
    expect(result("n").problems.map((problem: Json) => problem.code)).toContain("invalid-output");
    // ONNX Runtime infers the real output width from the graph, so a mismatch is refused before any run.
    const wide = edge([
      "infer-dataset",
      "--model",
      "wide-output.onnx",
      "--spec",
      "model-spec.json",
      "--dataset",
      "dataset.json",
    ]);
    expect(wide.code).toBe(2);
    expect(wide.json.problems[0]).toMatchObject({ code: "io-mismatch" });
    // A row of another length at run time (an output the runtime cannot size) is an error, a non-finite one unknown.
    const guard = [
      "import sys, json, numpy as np",
      "sys.path.insert(0, sys.argv[1])",
      "from edge_inference.spec import Spec, decide",
      "from edge_inference.errors import Problem",
      "spec = Spec(None, '', 'x', {}, {'kind': 'logits', 'labels': ['good', 'defect']}, {'pass': ['good'], 'minConfidence': 0.9})",
      "out = {'nan': list(decide(spec, np.array([np.nan, 1.0]))), 'inf': list(decide(spec, np.array([np.inf, 1.0])))}",
      "try:",
      "    decide(spec, np.array([1.0, 2.0, 3.0])); out['size'] = 'accepted'",
      "except Problem as problem:",
      "    out['size'] = problem.code",
      "print(json.dumps(out))",
    ].join("\n");
    const done = spawnSync(python as string, ["-c", guard, join(pluginFolder, "scripts")], {
      encoding: "utf8",
    });
    expect(done.status, done.stderr).toBe(0);
    expect(JSON.parse(done.stdout)).toEqual({
      nan: [null, null, "unknown", "invalid-output"],
      inf: [null, null, "unknown", "invalid-output"],
      size: "io-mismatch",
    });
  });

  it("refuses a batch whose input exceeds the element limit and a malformed decision (REQ-FUNC-329965f9)", async () => {
    const large = await specFile("large.json", (copy) => {
      Object.assign(copy.input, { color: "rgb", width: 2048, height: 2048, mean: [0, 0, 0], std: [1, 1, 1] });
      delete copy.input.crop;
      copy.output.labels = ["good", "defect", "other"];
    });
    const refused = edge([
      "benchmark",
      "--model",
      "free-size.onnx",
      "--spec",
      large,
      "--dataset",
      "dataset.json",
      "--batch",
      "4",
    ]);
    expect(refused.code).toBe(2);
    expect(refused.json.problems[0]).toMatchObject({ code: "input-too-large" });
    const malformed = await specFile("malformed.json", (copy) => (copy.decision.pass = [["good"]]));
    const bad = edge([
      "infer-dataset",
      "--model",
      "model.onnx",
      "--spec",
      malformed,
      "--dataset",
      "dataset.json",
    ]);
    expect(bad.code).toBe(2);
    expect(bad.json.problems[0].code).toBe("spec-invalid");
  });

  it("turns an image into the input the spec describes for rgb, bgr, gray, nchw and nhwc (REQ-FUNC-ac309cca)", () => {
    const check = [
      "import sys, json, numpy as np",
      "sys.path.insert(0, sys.argv[1])",
      "from edge_inference.spec import Spec, tensor",
      "image = np.zeros((4, 6, 3), np.uint8); image[..., 0] = 10; image[..., 1] = 20; image[..., 2] = 30  # BGR",
      "def make(colour, layout, mean, std):",
      "    return Spec(None, '', 'x', {'name': 'i', 'layout': layout, 'color': colour, 'width': 3, 'height': 2,",
      "                'scale': 0.5, 'mean': mean, 'std': std}, {}, {})",
      "out = {}",
      "out['rgb_nchw'] = tensor(make('rgb', 'nchw', [1, 2, 3], [1, 1, 1]), image)[0, :, 0, 0].tolist()",
      "out['bgr_nhwc'] = tensor(make('bgr', 'nhwc', [0, 0, 0], [5, 5, 5]), image)[0, 0, 0, :].tolist()",
      "out['gray_shape'] = list(tensor(make('gray', 'nchw', [0], [1]), image).shape)",
      "out['rgb_nhwc_shape'] = list(tensor(make('rgb', 'nhwc', [0, 0, 0], [1, 1, 1]), image).shape)",
      "print(json.dumps(out))",
    ].join("\n");
    const done = spawnSync(python as string, ["-c", check, join(pluginFolder, "scripts")], {
      encoding: "utf8",
    });
    expect(done.status, done.stderr).toBe(0);
    const out = JSON.parse(done.stdout);
    // RGB order is reversed from the BGR image, then (v * 0.5 - mean) / std per channel.
    expect(out.rgb_nchw).toEqual([30 * 0.5 - 1, 20 * 0.5 - 2, 10 * 0.5 - 3]);
    expect(out.bgr_nhwc).toEqual([1, 2, 3]);
    expect(out.gray_shape).toEqual([1, 1, 2, 3]);
    expect(out.rgb_nhwc_shape).toEqual([1, 2, 3, 3]);
  });

  it("compares a model run with a recipe run, from either plugin (REQ-FUNC-be5169e2)", () => {
    edge(["infer-dataset", ...model, "--dataset", "dataset.json", "--run-id", "m"]);
    run(inspectScript, [
      "evaluate-dataset",
      "--recipe",
      "recipe.json",
      "--dataset",
      "dataset.json",
      "--run-id",
      "r",
    ]);
    const fromEdge = edge([
      "compare",
      "--a",
      join(root, "vision-results", "r"),
      "--b",
      join(root, "vision-results", "m"),
      "--run-id",
      "c1",
    ]);
    expect(fromEdge.code).toBe(0);
    const document = result("c1");
    expect(document.inputs.a).toMatchObject({ kind: "inspection-result", methodKind: "recipe" });
    expect(document.inputs.b).toMatchObject({ kind: "inference-result", methodKind: "model" });
    expect(document.images).toHaveLength(18);
    const fromInspection = run(inspectScript, [
      "compare",
      "--a",
      join(root, "vision-results", "m"),
      "--b",
      join(root, "vision-results", "r"),
      "--run-id",
      "c2",
    ]);
    expect(fromInspection.code).toBe(0);
    expect(result("c2").common).toBe(18);
  });
});
