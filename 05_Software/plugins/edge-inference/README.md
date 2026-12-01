# edge-inference

ONNX image classifiers on the CPU, offline: model checks, the preprocessing proven on independent examples, error rates
on labelled image sets, benchmarks and int8 candidates. Contract: spec `.agentic/specs/REQ-DATA-b423f4c6.md`.

## Program

`edge-infer` - `scripts/edge_infer.py`, a PEP 723 script (Python >= 3.12, `onnxruntime==1.32.0`, `onnx==1.23.2`,
`numpy==2.5.5`, `opencv-python-headless==5.1.0.95`) over `scripts/edge_inference/`. `labelled.py` (datasets, rates,
test reuse, run comparison), `compare.py`, `images.py`, `workspace.py` and `errors.py` are byte-identical copies of
vision-inspection's modules; a test compares them.

| Operation | Does |
|---|---|
| `inspect-model --model <f>` | opsets, operator counts, inputs/outputs (named dimensions dynamic), metadata; writes nothing |
| `validate-io --model --spec --examples` | outputs on examples with known outputs; pass/fail per tolerance |
| `infer-dataset --model --spec --dataset [--split] [--max-seconds]` | class, confidence and verdict per image; confusion matrix and false accept/reject with Wilson 95 % intervals per split |
| `benchmark --model --spec --dataset [--warmup] [--runs] [--threads] [--batch] [--max-seconds]` | engine and end-to-end latency percentiles, throughput, peak memory, host and provider |
| `quantize --model --spec --dataset [--method static\|dynamic]` | `model-int8.onnx` in the run folder, calibrated on alternate tune images; metrics, verdict agreement, sizes and engine latency of baseline and candidate on the other tune images - the test split is never read |
| `compare --a <run> --b <run>` | recipe or model dataset runs: common images, differing verdicts, rate differences |

All operations are safe. ONNX Runtime runs on the CPU execution provider only, with no custom operator library;
models with external tensor data, operators outside `ai.onnx`, `ai.onnx.ml` and `com.microsoft`, more than 512 MiB or
an input over 50 M elements are refused.

## Tests

`05_Software/tests/plugins/edge-inference.test.ts` runs on `VERA_VISION_PYTHON` (a Python with the pinned packages)
with `tests/support/make-plate-classifier.py`: it renders plates with the vision-inspection renderer, trains a softmax
regression in numpy and exports it to ONNX (opset 17, dynamic batch) with its spec, examples from a numpy forward pass,
per-image numpy predictions and variant models (custom domain, external data, fixed batch).
