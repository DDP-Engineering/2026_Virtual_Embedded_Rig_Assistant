# Official plugins: industrial vision

## Routing

Select for `vision-camera` (program `camera`, a PEP 723 script on opencv-python-headless 5.1.0.95, numpy 2.5.5 and
cv2-enumerate-cameras 1.4.0): cameras declared in `lab/resources.json` (kind `camera`), device listing, inspection,
bounded captures, timed watches of the bench's lights (LED states, blink rates, patterns), the printable chessboard
target, calibration, validation on independent views and undistortion;
skills camera-capture and camera-calibration. Start at `05_Software/plugins/vision-camera/plugin.yaml`,
`scripts/camera_tool.py` and `scripts/vision_camera/` (cli.py dispatch and option bounds, registry.py, devices.py
enumeration and selection, capture.py inspect/capture/release, watch.py lights over time, quality.py frame flags, images.py image sets,
calibration.py calibrate/validate/undistort and applicability, target.py, report.py, result.py, lifecycle.py) with spec
`.agentic/specs/REQ-DATA-2be517ef.md`. Tests: `05_Software/tests/plugins/vision-camera.test.ts`, the scripted
enumeration `tests/fixtures/vision-camera/fake-enumerate/` and the view renderer
`tests/support/render-chessboard-views.py`.

Select also for `vision-inspection` (program `vision-inspect`, a PEP 723 script on opencv-python-headless 5.1.0.95 and
numpy 2.5.5): declarative inspection recipes, planar measurements in millimetres, verdicts per criterion, labelled
dataset evaluation with false-accept/false-reject rates, the test-reuse flag and run comparison; skill
visual-inspection. Start at `05_Software/plugins/vision-inspection/plugin.yaml`, `scripts/vision_inspect.py` and
`scripts/vision_inspection/` (cli.py, recipe.py checks and resolution, plane.py mapping and chessboard orientation,
measure.py segmentation and measures, evaluate.py one image, overlay.py, dataset.py, labelled.py, compare.py, report.py)
with spec `.agentic/specs/REQ-DATA-945323e2.md`; tests `05_Software/tests/plugins/vision-inspection.test.ts` with
`tests/support/render-inspection-parts.py`. `calib.py`, `images.py`, `workspace.py` and `errors.py` are byte-identical
in both vision plugins (vision-inspection.test.ts compares them).

Select also for `edge-inference` (program `edge-infer`, a PEP 723 script on onnxruntime 1.32.0, onnx 1.23.2, numpy
and OpenCV): ONNX image classifiers checked (opsets, operators, external data, custom domains), their preprocessing
proven on independent examples (model spec), inference on the labelled sets with the same rates, benchmarks and int8
candidates; skill model-evaluation. Start at `05_Software/plugins/edge-inference/plugin.yaml`, `scripts/edge_infer.py`
and `scripts/edge_inference/` (cli.py, model.py checks and the CPU session, spec.py spec/IO match and pre/post-
processing, infer.py, validate.py, benchmark.py, host.py, quantize.py, report.py) with spec
`.agentic/specs/REQ-DATA-b423f4c6.md`; tests `05_Software/tests/plugins/edge-inference.test.ts` with
`tests/support/make-plate-classifier.py`. `labelled.py` (datasets, rates, test reuse, comparison) and `compare.py` are
byte-identical in vision-inspection and edge-inference, with `images.py`, `workspace.py` and `errors.py`.

The registry kind `camera`, its lease key and the reservation belong to
[Plugin bench resources](plugins-bench-resources.md) (spec `.agentic/specs/REQ-DATA-f2cbfc23.md` §1). What all
official plugins share is on [Official plugins](official-plugins.md).

## Purpose and boundaries

`vision-camera` gives the agent a camera on the bench and a calibration it can prove. The operating system's device
list comes from cv2_enumerate_cameras, frames and calibration from OpenCV; the helper adds identity, bounds, quality
flags, traceable results and the applicability rules of a calibration. It captures still frames and bounded watches
of at most 60 s that save no frame but a peak image: no preview, streaming, video recording, stereo or depth, and it
changes no driver. Looking at a board is the built-in `view_image` on a captured frame; `watch` times what one still
cannot (blinking, patterns). `vision-inspection` inspects images offline with a recipe
that is data, not code, and drives nothing. `edge-inference` evaluates trained ONNX classifiers on the CPU; it does
not train, download models, load custom operators or deploy to a target device.

## Public interface

- `camera list` (device-read, opens no camera); `inspect`, `capture` and `watch` (device-read; device-write with
  `--exposure`, `--gain` or `--focus`) and `release` (device-write, the manifest's cleanup) take `--camera <alias>`; `target`,
  `calibrate`, `validate` and `undistort` are offline and safe. Options, defaults and documents: spec
  REQ-DATA-2be517ef §3-4.
- Results: `<results-dir>/<run-id>/` (default `vision-results`) with `result.json` (kind `camera-result`, format 1),
  `report.md`, and `frames/`, `views/`, `calibration.json` (kind `camera-calibration`), `target.svg`/`target.json` or
  `undistorted/`. Run status completed|incomplete|blocked|error|interrupted and verdict pass|fail|unknown|not-evaluated
  are separate; exit codes 0 completed (validate pass), 1 validate fail, 2 refused or blocked, 3 incomplete or unknown,
  4 error, 5 interrupted. A refusal prints `camera-refusal` and writes nothing.
- Manifest: `VISION_CAMERA_REGISTRY=${workbench}/lab/resources.json`; `resources {option: --camera, kinds: [camera],
  grace: 5, cleanup: [release], cleanupTimeout: 30}`; ecosystem `vision`, pack `vision` (Industrial vision).

- `vision-inspect` (all operations safe): `validate-recipe` prints `recipe-check`; `evaluate-image`, `evaluate-dataset
  [--split]` and `compare` write `vision-results/<run-id>/` with `result.json` (kind `inspection-result`), `report.md`,
  `input.png`/`overlay.png` or `overlays/`. Refusals print `inspection-refusal` with every problem (`recipe-invalid` with
  JSON paths, `dataset-invalid`, `size-mismatch`, calibration codes). Exit codes as vision-camera, 1 = evaluate-image
  fail.

- `edge-infer` (all operations safe): `inspect-model` prints `model-check`; `validate-io`, `infer-dataset`,
  `benchmark`, `quantize` and `compare` write run folders with `result.json` (kind `inference-result`). Refusals print
  `inference-refusal` (`model-invalid`, `custom-op`, `model-unsupported`, `spec-invalid`, `io-mismatch`,
  `input-too-large`, `batch-fixed`, `examples-invalid`, `dataset-invalid`). Exit 1 = validate-io fail.

## Invariants

- A camera is opened only when exactly one enumerated device matches the alias's `usb:VVVV:PPPP` (or `name:`) and
  optional path `match`; none is `camera-missing`, several `camera-ambiguous`; no index fallback (REQ-FUNC-c3f56fe2,
  REQ-FUNC-f28f2d8e, REQ-FUNC-cca4f65e). Devices open by index on DirectShow and Media Foundation, by path on
  Video4Linux2 and OpenCV's image-sequence backend.
- inspect probes 640x480, 1280x720 and 1920x1080 unless asked for more; inspect and a capture with `--resolution`
  switch the camera back to its opening size before closing it (a UVC webcam closed in its largest mode stopped opening
  until replugged). `camera_tool.py` leaves through `os._exit` so a read hung in a driver thread never delays the exit.
- Windows defaults to DirectShow: the pinned OpenCV 5.1 wheel has no Media Foundation, and `--backend msmf` is refused
  `backend-unavailable` when `cv2.videoio_registry.hasBackend` says so.
- Every read waits at most `--frame-timeout` (a hung read ends the run `frame-timeout` and the camera is not closed); a
  capture reads at most warm-up plus `--frames` (1-200) frames, three failed reads in a row end it (`frames-missing`),
  and `reads` records them. Frames are PNG with SHA-256; flags dark (<25), bright (>230), clipped (>20 % at 0
  or 255) and blurred (<25 % of the median sharpness of the run's well-exposed frames, at least three) make the run
  incomplete (REQ-FUNC-dffb124b, REQ-REL-f9a543a3, REQ-SEC-b55a5b4e).
- watch reads for `--seconds` (1-60) after the warm-up, keeping per frame only the time and the region levels (mean of
  the brightest quarter of max(B, G, R)) or, without `--region`, the brightness image (at most 512 MiB, else
  `memory-limit`), plus a per-pixel maximum for `peak.png`. A light is on/off at the middle of its range with 10 %
  hysteresis; periods across a frame-timing gap (> 2.5 x the median interval, `frame-gaps`) are left out; runs of
  1.5 frames or less, on and off alike, are `too-fast` (one-frame flashes of a slow LED are timed);
  a frame of another size ends the window (`frame-size-changed`). Found spots must change at region level by `--min-contrast` and reach level 128:
  the first live run on the bench webcam found 61 spots from jittering edges and motion without that rule (spec
  §6; REQ-FUNC-d99d6147, REQ-FUNC-6677fff5, REQ-FUNC-30ae1ca5, REQ-REL-1cd86327, REQ-REL-e3ccc6ee).
- Changed controls are read before the first change, set, read back and restored (values before modes) at the end, on
  Stop and on errors; an automatic mode reading -1 is absent (DirectShow webcams) and left alone (`auto-mode-absent`); `physical` is unchanged, confirmed or unknown, reported with phase `released` to `$VERA_RUN_CONTROL`; the
  camera release waits 15 s (REQ-FUNC-fe27fd72, REQ-REL-a0e33f99, REQ-REL-784212e1).
- Calibration: `findChessboardCornersSB` (classic detector + sub-pixel as fallback) and `calibrateCameraExtended`;
  `usable` needs views >= `--min-views`, RMS <= `--max-rms`, coverage of an 8 x 6 cell grid >= `--min-coverage`
  (REQ-FUNC-df945a85, REQ-REL-40b316bd). Chessboards are C x R inner corners, 3-30, one even and one odd.
- Validation refuses images whose SHA-256 the calibration used (`not-independent`), images of another size, a capture
  of another camera or another requested manual focus; it judges each view's reprojection RMS with the calibration
  fixed and the planar error of the corners a homography fitted on every other undistorted corner predicts
  (`--tolerance-px` 1 by default, or `--tolerance-mm`). A plane homography absorbs scale, so it cannot test the focal
  length in millimetres (REQ-FUNC-9527a4f6, REQ-DATA-c3aefe3e, REQ-FUNC-7a810333).
- An unexpected exception ends the run with `result.json`, status `error` and exit 4 (`result.CURRENT`), never exit 1.
- Inspection measures in the image as captured: each pixel coordinate is undistorted (K kept) and mapped through the plane
  homography; nothing is resampled. The chessboard frame is oriented (origin next to a black corner square, x along C,
  right-handed). Areas and diameters use component pixel counts times the local area scale (a contour polygon or
  cv2.circle-style edges bias small holes by about half a pixel); `count` counts objects not touching the ROI border
  and, like every measure, is unknown when one lies outside the reference region; chessboards need one even and one
  odd count; `px` recipes refuse a plane; datasets refuse a repeated image content; overlays are numbered;
  Otsu below `minContrast` finds no object. Unknown (`image-quality`, `no-object`, `object-cut`, `outside-reference`)
  is never a pass; image verdict fail > unknown > pass (REQ-FUNC-fd2e25b7, REQ-FUNC-27acb8ac, REQ-REL-94b2e490,
  REQ-REL-677cb811, REQ-REL-2341f2dd).
- Models: read without external data, nodes only of `ai.onnx`, `ai.onnx.ml`, `com.microsoft`, at most 512 MiB; one
  InferenceSession on `CPUExecutionProvider`, no custom operator library. The spec's preprocessing is crop, colour,
  area resize, scale, mean/std, layout; verdict unknown below `minConfidence` (REQ-SEC-1fce3c52, REQ-FUNC-329965f9,
  REQ-FUNC-8c467cb5, REQ-SEC-415733ac).
- `quantize` never reads the test split: with `--method static` (default) it calibrates on every other tune image and
  compares baseline and candidate on the rest, with `dynamic` it compares on all tune images; the candidate stays in the run folder. Benchmarks separate engine time from decode+preprocess+run and
  note that they describe the host (REQ-FUNC-fce55c9f, REQ-FUNC-58a50f3c).
- Dataset rates: positive = defect, false accept = defect judged pass, false reject = good judged fail, unknown its own
  column; Wilson 95 % intervals; `test-reused` when the results folder holds a run of the same test images (`testSet`
  hash) with the same method kind (recipe or model) and another method hash (REQ-FUNC-d10ef721, REQ-DATA-b8652e13);
  `compare` accepts recipe and model runs in any pairing (REQ-FUNC-be5169e2).
- Capture run folders are re-hashed before use (`image-changed`); images are decoded from bytes (non-ASCII paths);
  path options follow the shared `workspace.py` (byte-identical copy) (REQ-DATA-13460720).

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Device selection, backends, Linux and WSL notes | `vision_camera/devices.py`, `registry.py` | vision-camera.test.ts list/selection tests |
| Capture, inspect, release, controls, Stop | `vision_camera/capture.py`, `quality.py`, `lifecycle.py` | vision-camera.test.ts capture tests and runner supervision |
| LED states, blink timing, spot finding | `vision_camera/watch.py` (reuses capture.py's Reader, `_apply`, `_restore`) | vision-camera.test.ts describe "watch" on the stub's 30 fps scene (`tests/support/vision-camera-stub.py`) |
| Calibration, validation, undistortion, applicability | `vision_camera/calibration.py`, `images.py` | vision-camera.test.ts "with a calibration" |
| Target page sizes | `vision_camera/target.py` | target test |
| Risk rules | `plugin.yaml` | rule classification test |
| Recipe fields, measures, rules | `vision_inspection/recipe.py`, `measure.py` | vision-inspection.test.ts recipe and evaluation tests |
| Plane mapping, reference region | `vision_inspection/plane.py` | millimetre and outside-reference tests |
| Dataset metrics, reuse, comparison (shared) | `labelled.py`, `compare.py` in both plugins, `vision_inspection/dataset.py` | inspection dataset tests, edge compare test |
| Model checks, spec, preprocessing | `edge_inference/model.py`, `spec.py` | edge-inference.test.ts model and spec tests |
| Inference, benchmark, quantization | `edge_inference/infer.py`, `benchmark.py`, `quantize.py` | edge-inference.test.ts |

## Key behaviors

- `REQ-DATA-2be517ef` - operations, documents, statuses and exit codes; `REQ-DATA-68b6d598` - registry kind camera.
- `REQ-FUNC-c3f56fe2` / `REQ-FUNC-f28f2d8e` / `REQ-FUNC-cca4f65e` / `REQ-FUNC-04c36b88` - selection by identity,
  missing and ambiguous cameras, listing without opening.
- `REQ-FUNC-ad26535e` / `REQ-FUNC-dffb124b` / `REQ-REL-f9a543a3` / `REQ-REL-6dff7506` / `REQ-FUNC-fe27fd72` /
  `REQ-REL-a0e33f99` / `REQ-REL-784212e1` - inspect, capture, quality flags, unavailable cameras, manual settings,
  Stop and the cleanup release.
- `REQ-FUNC-d99d6147` / `REQ-FUNC-6677fff5` / `REQ-FUNC-30ae1ca5` / `REQ-REL-1cd86327` / `REQ-REL-e3ccc6ee` /
  `REQ-FUNC-442b717f` / `REQ-FUNC-c91df30b` - watch: given and found lights, too-fast, frame gaps, memory limit,
  regions outside the frame and malformed options.
- `REQ-FUNC-b86893b6` / `REQ-FUNC-df945a85` / `REQ-FUNC-3d0ebb3e` / `REQ-REL-40b316bd` / `REQ-FUNC-9527a4f6` /
  `REQ-DATA-c3aefe3e` / `REQ-FUNC-7a810333` / `REQ-FUNC-c8452d63` / `REQ-DATA-13460720` - target, calibration,
  validation, applicability, undistortion and image integrity.
- `REQ-SEC-ebcfd128` / `REQ-SEC-b55a5b4e` / `REQ-PLAT-95cf7a1b` - risk rules, local bounded frames, platforms.
- vision-inspection: `REQ-DATA-945323e2` formats; `REQ-FUNC-d747cc40` recipe checks; `REQ-FUNC-fd2e25b7` /
  `REQ-FUNC-27acb8ac` / `REQ-REL-94b2e490` / `REQ-REL-677cb811` / `REQ-REL-2341f2dd` / `REQ-FUNC-e98e7316` image
  evaluation; `REQ-FUNC-d10ef721` / `REQ-DATA-b8652e13` / `REQ-DATA-2367cdfe` / `REQ-FUNC-767660f2` datasets;
  `REQ-SEC-60572f0a` / `REQ-PLAT-eba77635` safety and platforms.
- edge-inference: `REQ-DATA-b423f4c6` formats; `REQ-FUNC-01af5f7c` / `REQ-SEC-1fce3c52` model checks;
  `REQ-FUNC-329965f9` / `REQ-FUNC-ac309cca` spec and preprocessing; `REQ-FUNC-8c467cb5` / `REQ-REL-021cc051`
  inference; `REQ-FUNC-58a50f3c` benchmark; `REQ-FUNC-fce55c9f` quantization; `REQ-FUNC-be5169e2` comparison;
  `REQ-SEC-415733ac` / `REQ-PLAT-bf6685d6` safety and platforms.

## Files

- `05_Software/plugins/vision-camera/` - manifest, helper, skills camera-capture and camera-calibration, help, README.
- `05_Software/tests/plugins/vision-camera.test.ts` - runs on `VERA_VISION_PYTHON` (a Python with the pinned
  packages) and reports a skip without it; the package, rule and registry tests run everywhere.
- `05_Software/tests/fixtures/vision-camera/fake-enumerate/` - scripted cv2_enumerate_cameras (image-sequence devices).
- `05_Software/tests/support/render-chessboard-views.py` - chessboard views through a known camera model (truth.json).
- `05_Software/plugins/vision-inspection/` - manifest, helper, skill visual-inspection, help, README.
- `05_Software/tests/plugins/vision-inspection.test.ts`, `05_Software/tests/support/render-inspection-parts.py` - a plate
  with 8 mm holes, a chessboard reference, the true calibration, a recipe and a labelled tune/test set rendered through a
  known camera and pose (holes drawn with exact coverage).
- `05_Software/plugins/edge-inference/` - manifest, helper, skill model-evaluation, help, README.
- `05_Software/tests/plugins/edge-inference.test.ts`, `05_Software/tests/support/make-plate-classifier.py` - a softmax
  classifier trained in numpy on rendered plates, exported to ONNX with its spec, examples (tune split) and numpy
  predictions, plus custom-domain, external-data and fixed-batch variants.
- `05_Software/tests/support/vision-camera-stub.py` - the helper with a scripted camera (hung read, absent automatic
  modes, an unexpected failure) in place of cv2.VideoCapture.
