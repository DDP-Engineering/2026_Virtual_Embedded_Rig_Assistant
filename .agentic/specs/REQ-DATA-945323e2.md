# vision-inspection: recipe, dataset and result formats

Owner requirement: REQ-DATA-945323e2. Plugin `05_Software/plugins/vision-inspection/` (VIS-02, #169). Image sets,
calibration documents and their applicability come from vision-camera (spec `.agentic/specs/REQ-DATA-2be517ef.md`):
`images.py`, `calib.py`, `workspace.py` and `errors.py` are byte-identical copies in both plugins; `labelled.py`
(datasets, rates, test reuse, comparison) and `compare.py` are byte-identical in vision-inspection and edge-inference
(spec `.agentic/specs/REQ-DATA-b423f4c6.md`).

## 1 Program

`vision-inspect` - script `scripts/vision_inspect.py`, PEP 723, Python >= 3.12, `opencv-python-headless==5.1.0.95`,
`numpy==2.5.5`; support package `scripts/vision_inspection/`. Every operation is offline: no camera, network, shell
or other program; it reads the named files and writes a new run folder.

| Operation | Does |
|---|---|
| `validate-recipe --recipe <file>` | checks the recipe and its referenced files; prints `{kind: "recipe-check", status, problems}`; writes nothing |
| `evaluate-image --recipe <file> --image <file>` | one image: measurements, verdict per criterion, overlay |
| `evaluate-dataset --recipe <file> --dataset <file> [--split tune\|test\|all, default all]` | every image of the split: verdicts, confusion matrix, rates |
| `compare --a <run> --b <run>` | two dataset runs over the same images: disagreements and metric differences |

Common: `--results-dir` (default `vision-results`), `--run-id`; path rules of `workspace.py`. Exit codes: 0 completed
(evaluate-image: pass), 1 evaluate-image fail, 2 refused, 3 incomplete or evaluate-image unknown, 4 error (an
unexpected failure, with result.json when the run folder exists). Code 5 (interrupted) is never produced. A refusal
prints `{format: 1, kind: "inspection-refusal", status: "refused", problems}` and writes nothing.

## 2 Recipe (JSON, format 1, kind `inspection-recipe`, at most 256 KiB)

```json
{"format": 1, "kind": "inspection-recipe", "name": "plate-a", "units": "mm",
 "image": {"width": 960, "height": 540},
 "calibration": "../vision-results/C1/calibration.json",
 "plane": {"chessboard": {"image": "reference.png", "inner": [9, 6], "squareMm": 20}},
 "quality": {"minMean": 30, "maxMean": 225, "maxClipped": 0.2, "minSharpness": 40},
 "rois": {"plate": [100, 80, 700, 380], "hole1": [200, 150, 90, 90]},
 "criteria": [
  {"id": "plate-present", "roi": "plate", "measure": "area", "segment": {"polarity": "bright"}, "min": 20000},
  {"id": "holes", "roi": "plate", "measure": "count", "segment": {"polarity": "dark", "minAreaPx": 30}, "equals": 4},
  {"id": "hole1-d", "roi": "hole1", "measure": "diameter", "segment": {"polarity": "dark"}, "nominal": 5.0, "tolerance": 0.1}]}
```

- Paths (`calibration`, `plane.chessboard.image`) are relative to the recipe file and follow `workspace.py`.
- `units`: `mm` needs `plane`; `px` measures in the image as captured (no lens correction) and refuses a `plane`. Lengths are mm or px, areas mm2 or px2,
  angles degrees, mean intensity 0-255.
- `calibration` (optional): a usable vision-camera calibration; every measured pixel coordinate is undistorted with it
  (the image itself is never resampled), and the images must have its resolution (and camera and manual focus, when
  both name one).
- `plane` (optional): `chessboard {image, inner [C, R], squareMm}` - a reference image of the same camera and fixture
  with a chessboard lying on the fixture plane (C and R one even and one odd, so the board has one orientation), or
  `points` - 4-32 `{px: [u, v], mm: [x, y]}` pairs on the plane. The
  mapping is a homography from undistorted pixels to mm. The chessboard frame is fixed whatever order OpenCV returns
  the corners in: origin at the inner corner diagonally next to a black corner square, x along the C corners, y along
  the R corners, right-handed as seen in the image. The **reference region** is the convex hull of the reference
  points grown by one square (chessboard) or 10 % of its size (points); a measured object outside it is `unknown`.
- `quality` (optional; these defaults): `minMean` 30, `maxMean` 225, `maxClipped` 0.2 over the whole grey image;
  `minSharpness` (variance of the Laplacian) only when declared. An image outside them has every criterion `unknown`
  (`image-quality`).
- `rois`: 1-64 named rectangles `[x, y, width, height]` in pixels of the image as captured, inside `image`. Pixels are
  never resampled: each measured pixel coordinate is undistorted and mapped on its own.
- `criteria`: 1-64, unique `id`; `roi`; `measure`; `segment` `{method: otsu (default) | threshold, threshold
  (0-255, threshold only), polarity: dark | bright (the object against its background), blur: 0-31 odd (default 0),
  minAreaPx: default 20, minContrast: default 20}`; when the mean grey levels on the two sides of the threshold differ
  by less than `minContrast`, the ROI holds no object (a uniform background or noise); and exactly one rule: `min` and/or `max`, `nominal` + `tolerance` (> 0), or `equals`
  (count only). `distance` also takes `to` (another ROI).

Measures (objects are the connected components of the segmented ROI with at least `minAreaPx` pixels):

| measure | value | needs an object |
|---|---|---|
| `area` | summed area of the objects | no (none = 0) |
| `count` | number of objects lying entirely inside the ROI (not touching its border) | no |
| `diameter` | equivalent-area diameter of the largest object | yes |
| `angle` | direction of the long side of the largest object's minimum-area rectangle, -90..90 deg from the plane x axis | yes |
| `position` | centroid of the largest object; `nominal` [x, y], `tolerance` radial | yes |
| `distance` | between the centroids of the largest objects of `roi` and `to` | yes (both) |
| `mean` | mean grey level of the ROI (no segmentation) | no |

Areas and diameters use each object's pixel count times the mapping's local area scale at its centroid; positions
and distances its centroid; angles its outline, mapped to the plane (mm) or kept in pixels (px). A measure is unknown
`outside-reference` when an object it measures lies outside the reference region: the largest object for diameter,
angle, position and distance, every counted or summed object for count and area. Unknown reasons, per
criterion: `image-quality`, `no-object` (a measure that needs an object found none), `object-cut` (the largest object
touches the ROI border: occluded or misplaced), `outside-reference`. Criterion verdict: `pass` when the value meets
the rule, `fail` otherwise, `unknown` with a reason. Image verdict: `fail` if any criterion fails, else `unknown` if
any is unknown, else `pass`. Unknown never counts as accepted.

Refused at load (`recipe-invalid`, with the JSON path): unknown fields, a missing or second rule, `equals` on another
measure, `units: mm` without `plane`, a ROI outside `image`, a criterion naming an unknown ROI, a plane reference
whose chessboard is not found, of equal parity, or whose size differs from `image`, `units: px` with a plane, an
unusable calibration or one of another size. Every object of the recipe, each criterion and each dataset entry may
carry a free `note` text.

## 3 Dataset (JSON, format 1, kind `inspection-dataset`)

`{"format": 1, "kind": "inspection-dataset", "images": [{"file": "good/p01.png", "label": "good" | "defect",
"defect"?: "<text>", "split": "tune" | "test"}]}` - 1-2000 images, files relative to the dataset file, at most 64 MiB
each, unique by path and by content (the same image twice, or in both splits, is refused).

## 4 Results

Every run writes `<results-dir>/<run-id>/result.json` (format 1, kind `inspection-result`, `operation`, `runId`,
`status`, `verdict`, `tool` with OpenCV/numpy versions, `host`, `started`, `ended`, `problems`, `notes`, `inputs`
with each file's path and SHA-256 - recipe, calibration, reference, images, dataset - and `artifacts`) and
`report.md`.

- `evaluate-image`: `image {path, sha256, width, height, quality {mean, sharpness, clipped}}`, `criteria [{id, roi,
  measure, unit, value, rule, verdict, reason?}]`; files `input.png` (the image as read) and `overlay.png` (ROIs,
  objects and each criterion coloured by verdict).
- `evaluate-dataset`: `images [{file, sha256, label, defect?, split, verdict, failed [criterion ids], unknown
  [criterion ids]}]`; per split `metrics {n, confusion {good: {pass, fail, unknown}, defect: {...}}, falseAccept
  {count, of, rate, ci95}, falseReject {...}, unknownRate {good, defect}}` (positive = defect; false accept = defect
  judged pass; false reject = good judged fail; unknown is its own column and never an accept; ci95 is the Wilson
  score interval); `criteriaCounts` (fail and unknown per criterion id); `overlays/NNNN-<name>.png` (numbered in
  dataset order) for every image that is not a correct pass or fail.
  `testSet` is the SHA-256 of the sorted test-image hashes; `inputs.methodKind` is `recipe` and `inputs.methodSha256`
  the recipe's hash (edge-inference writes `model` and the hash of its model and spec). When the run includes the test
  split and an earlier run in the same results directory completed on the same `testSet` with the same method kind and
  another method hash, the run notes `test-reused`
  with those run ids: its test metrics no longer come from images unseen while tuning.
- `compare`: accepts vision-inspection `evaluate-dataset` and edge-inference `infer-dataset` runs in any pairing;
  both runs' kind, method kind and method hash, `images` - every image both evaluated (by SHA-256) with label, split and both
  verdicts - `disagreements` (those whose verdicts differ), and per split the differences of false-accept, false-reject
  and unknown rates.
