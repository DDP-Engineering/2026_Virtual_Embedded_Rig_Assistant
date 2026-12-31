# edge-inference: model spec, operations and result formats

Owner requirement: REQ-DATA-b423f4c6. Plugin `05_Software/plugins/edge-inference/` (VIS-03, #170). Labelled image sets,
rates and run comparison come from `labelled.py`, byte-identical in vision-inspection and edge-inference together with
`compare.py`, `images.py`, `workspace.py` and `errors.py` (spec `.agentic/specs/REQ-DATA-945323e2.md` sections 3-4 define the dataset
file, the rates and the `test-reused` rule).

## 1 Program

`edge-infer` - script `scripts/edge_infer.py`, PEP 723, Python >= 3.12, `onnxruntime==1.32.0`, `onnx==1.23.2`,
`numpy==2.5.5`, `opencv-python-headless==5.1.0.95`; support package `scripts/edge_inference/`. Offline: no camera,
network, shell or other program; ONNX Runtime runs on the CPU execution provider only, with no custom operator library.

| Operation | Does |
|---|---|
| `inspect-model --model <f>` | prints `model-check`: SHA-256, size, IR version, opsets per domain, operator counts, inputs and outputs with their element types and dimensions (named dimensions are dynamic), metadata, problems; writes nothing |
| `validate-io --model <f> --spec <f> --examples <f>` | runs the model on examples whose expected outputs come from outside VERA and compares them |
| `infer-dataset --model <f> --spec <f> --dataset <f> [--split tune\|test\|all] [--max-seconds <s>]` | a verdict per image and the rates of vision-inspection |
| `benchmark --model <f> --spec <f> --dataset <f> [--split] [--warmup <n>] [--runs <n>] [--threads <n>] [--batch <n>] [--max-seconds <s>]` | engine and end-to-end latency |
| `quantize --model <f> --spec <f> --dataset <f> [--method static\|dynamic] [--max-seconds <s>]` | an int8 candidate, calibrated on half the tune split and compared with the baseline on the other half |
| `compare --a <run> --b <run>` | two dataset runs - recipe or model - over the same images |

Common: `--results-dir` (default `vision-results`), `--run-id`. Exit codes: 0 completed (validate-io: pass), 1
validate-io fail, 2 refused, 3 incomplete, 4 error (with result.json when the run folder exists). A refusal prints
`{format: 1, kind: "inference-refusal", status: "refused", problems}` and writes nothing; codes `request`,
`model-invalid`, `custom-op`, `model-unsupported`, `spec-invalid`, `io-mismatch`, `input-too-large`, `batch-fixed`,
`examples-invalid`, `dataset-invalid`, `image-size-mixed`. Run problems: `time-limit`, `no-runs`, `output-mismatch`, `invalid-output`,
`io-mismatch` (an output row of the wrong length at run time, status error).

## 2 Model checks (every operation that loads a model)

The model file is at most 512 MiB and is read whole and parsed with `onnx.load_model_from_string`, which loads no external data. Refused `model-invalid`:
not an ONNX model, external tensor data (a model naming other files), or a node of a domain other than `""`/`ai.onnx`,
`ai.onnx.ml` and `com.microsoft` (`custom-op`, naming the operators). ONNX Runtime must then open it on the CPU
provider (`model-unsupported` with its message otherwise). The session's providers are recorded.

## 3 Model spec (JSON, format 1, kind `model-spec`, at most 64 KiB)

```json
{"format": 1, "kind": "model-spec", "name": "plate-classifier",
 "input": {"name": "image", "layout": "nchw", "color": "gray", "width": 64, "height": 48, "crop": [393, 330, 445, 278],
           "scale": 0.00392157, "mean": [0.5], "std": [0.25]},
 "output": {"name": "probs", "kind": "probabilities", "labels": ["good", "defect"]},
 "decision": {"pass": ["good"], "minConfidence": 0.6}}
```

- Preprocessing, in this order: decode (BGR), optional `crop [x, y, w, h]` (inside the image), colour conversion to
  `gray`, `rgb` or `bgr`, resize to `width x height` (area interpolation), float32 `value * scale`, then `(v - mean) /
  std` per channel (1 or 3 values), layout `nchw` or `nhwc`, batch first.
- The model must match (`io-mismatch` otherwise): exactly one input, of that name, rank 4, float32, channel and spatial
  dimensions equal to the spec where fixed; an output of that name whose last dimension equals the number of labels.
  A batch dimension that is not named fixes the batch to its value. At most 50 000 000 input elements per run -
  `input-too-large`, checked for the model's fixed batch and for benchmark's `--batch`.
- Postprocessing: `logits` are turned into probabilities with a softmax, `probabilities` are used as they are. The
  predicted class is the most probable; its probability is the confidence.
- Verdict: `unknown` with reason `invalid-output` (no class or confidence) when an output value is not finite,
  `unknown` with reason `low-confidence` below `decision.minConfidence` (default 0), else `pass` when the class is in
  `decision.pass`, else `fail`. An output row whose length differs from the labels ends the run as an error. Labels
  unique, `pass` a non-empty list of them. The spec and each example may carry a free `note`.

## 4 Results

Run folders `<results-dir>/<run-id>/` with `result.json` (format 1, kind `inference-result`, `operation`, `runId`,
`status`, `verdict`, `tool` with onnxruntime/onnx/numpy/OpenCV versions, `host {platform, python, cpu, logicalCores}`,
`started`, `ended`, `problems`, `notes`, `inputs` with paths and SHA-256 of model, spec, examples or dataset,
`methodSha256` (SHA-256 of the model's and the spec's hashes) on infer-dataset, benchmark and quantize and, on infer-dataset,
`methodKind: model`, `artifacts`) and `report.md`.

- `validate-io`: examples file `{format: 1, kind: "model-examples", examples: [{file, output: [numbers], tolerance?}]}`
  (at most 4 MiB, 1-500 examples, files relative to it and at most 64 MiB each, default tolerance 1e-4); per example `{file, sha256, expected, actual, maxError,
  pass}`; verdict `pass` when all are within tolerance, `fail` otherwise.
- `infer-dataset`: the rows and metrics of vision-inspection's `evaluate-dataset` (`images [{file, sha256, label,
  split, defect?, verdict, class, confidence, reason?}]`; a fixed batch above 1 repeats each image to fill it and
  `engineMeanMs` is then per batch; `metrics` per split, `testSet`, `test-reused` among model runs).
  `--max-seconds` (default 600) ends the loop early as `incomplete`, keeping the images done.
- `benchmark`: `settings {warmup, runs, threads, batch, provider}`, `latency {engine, endToEnd}` each `{mean, p50, p90,
  p99, min, max}` in ms (engine: `session.run` alone; end-to-end: decode, preprocessing and run), `throughput` images/s,
  `peakMemoryMb` of the process; note `host-only`: the numbers describe this computer, not a target device. Runs
  1-10000, warm-up 0-1000, threads 1-64 (default: ONNX Runtime's own choice), batch 1-64 (a fixed-batch model takes
  only its own batch: `batch-fixed`).
- `quantize`: `candidate {file: "model-int8.onnx", sha256, bytes}` in the run folder, `baseline {sha256, bytes}`,
  `method`; the tune split is divided in alternate images - `calibration {split: tune, images}` (the even ones, at most
  200, static only) and `comparison {split: tune, images, baseline {metrics, engineMeanMs}, candidate {...}, agreement,
  differing}` on the odd ones (the whole tune split for dynamic). Choosing a candidate is a tuning decision: no test
  image is ever inferred here (the dataset file is still checked whole); after a time-out both models are compared on
  the images the candidate reached; it stays for one infer-dataset of the chosen model. Fewer than 2 tune images (static) or
  none (dynamic) is refused. The candidate is never written over the model.
- `compare`: as vision-inspection's, accepting `inspection-result` evaluate-dataset runs and `inference-result`
  infer-dataset runs in any pairing.
