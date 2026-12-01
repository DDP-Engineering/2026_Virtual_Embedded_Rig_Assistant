# TASK-b01d14b4 - VIS-02 vision-inspection plugin: declarative recipes, planar measurements and dataset evaluation (#169)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-945323e2, REQ-FUNC-d747cc40, REQ-FUNC-fd2e25b7, REQ-FUNC-27acb8ac, REQ-REL-94b2e490, REQ-REL-677cb811, REQ-REL-2341f2dd, REQ-FUNC-e98e7316, REQ-FUNC-d10ef721, REQ-DATA-b8652e13, REQ-DATA-2367cdfe, REQ-FUNC-767660f2, REQ-SEC-60572f0a, REQ-PLAT-eba77635
parent:
branch: feature/150-industrial-vision
base: aaeadcbe49927b35f8090072320c4361c55926c0
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: VERA can capture and calibrate a camera (VIS-01, vision-camera 0.1.0) but cannot inspect a part: there is no
declarative way to locate regions, segment, measure in millimetres on the fixture plane, decide per criterion, or
evaluate a recipe on a labelled image set with false-accept and false-reject rates. STATED (ticket VIS-02 #169);
OBSERVED: no inspection plugin in `05_Software/plugins/`.

Desired outcome: an official `vision-inspection` plugin (program `vision-inspect`) whose finite operations validate a
declarative recipe, evaluate one image (overlay, measurements with units, verdict per criterion with unknown reasons),
evaluate a labelled dataset (confusion matrix, false accept/reject with sample-size intervals) per split, flag a test
split already evaluated with another recipe, and compare two dataset runs; every run writes its report.md (the ticket's
`report` operation). STATED (ticket operations validate-recipe, evaluate-image, evaluate-dataset, compare, report; "Pragurile sunt stabilite înainte de evaluarea pe setul separat");
the user allows deviating from the ticket ("cerintele din tichet nu sunt obligatorii").

Actors: the engineer (writes or approves the recipe, labels the image set); the agent (drafts recipes, runs the
program, explains results); VERA's runner.

Primary scenario: a fixed USB camera calibrated with vision-camera looks at a fixture plate; a reference image of a
chessboard lying on the fixture plane gives the plane-to-mm mapping; a recipe declares ROIs and criteria (part present,
hole count, hole diameter 5.0 +/- 0.1 mm, orientation within 2 deg); evaluate-image gives per-criterion verdicts;
the recipe is tuned on the `tune` split, then evaluated once on the `test` split.

Examples: a good plate -> all criteria pass; a plate with a 4.5 mm hole -> hole-diameter fail; an empty fixture ->
part-present fail; a blurred image -> quality unknown, never pass. Counterexamples: a criterion in mm without a plane
reference is refused at validate-recipe; a hole outside the reference region is unknown (outside-reference), not
measured; evaluating `test` again after changing the recipe is reported `test-reused`, never as a clean result.

In scope: plugin `05_Software/plugins/vision-inspection/` (manifest, helper, skills, help en/ro/de/fr, README), recipe
and dataset formats, image and calibration modules shared byte-identically with vision-camera, catalog/pack entry,
tests with rendered parts of known dimensions, knowledge page section. INFERRED from VIS-01's layout.

Out of scope: trainable classifiers and ONNX (VIS-03 #170), 3D/depth measurement, live capture inside an evaluation,
PLC/ejector/actuator commands (STATED: "Nu se comandă ejectoare sau actuatoare"), arbitrary code in recipes (STATED:
"Rețeta nu este Python arbitrar").

Constraints: plugin.yaml format 1, finite operations, no shell; formats version 1; results never inside `.vera`;
offline and safe (no device); Windows x64 and Linux x64. OBSERVED VIS-01 contracts.

Success signals: VIS-02-A..E - planted defects detected with links to criterion/ROI/image; planar measurements within
declared tolerance against the rendering's ground truth and refused outside the reference region; confusion matrix and
FAR/FRR with intervals on a held-out split with the reuse check; occlusion, blur, wrong scale/calibration and missing ROI
give unknown or refusal; identical results on Windows and WSL Linux.

Evidence: OBSERVED vision-camera 0.1.0 on this branch (calibration.json format, image sets with SHA-256, applicability
rules); OBSERVED OpenCV 5.1 contour, minAreaRect, findHomography and connectedComponents functions in the pinned wheel.

Assumptions: a planar fixture under a fixed camera; illumination is declared, not measured.

Unknowns: a real fixture and part for a live proof (the bench camera exists; a printed test plate can stand in).

Decision-blocking questions: none.

Proposed behaviors (decided under the user's delegation, recorded as a ruling):
- Recipe JSON format 1: `image` size, optional `calibration`, `plane` (a chessboard reference image or four declared
  image/mm point pairs), `quality` limits, `rois` (rectangles in image pixels), `criteria` from a closed list of
  measures (area, count, diameter, angle, position, distance, mean) with
  segmentation (fixed threshold or Otsu, polarity, blur, minimum blob area) and rules (min/max, nominal+/-tolerance,
  equals). Unknown fields refused.
- Image verdict: fail if any criterion fails, else unknown if any is unknown, else pass; unknown never counts as accept.
- Dataset: labels good/defect, splits tune/test; every run records the recipe hash and the images' hashes; a test
  evaluation that finds an earlier test run on the same test images with another recipe hash is flagged `test-reused`
  (the user said: no overengineering, so no separate freeze operation).

## Requirement coverage

| Behavior | Requirement | Status |
|---|---|---|
| Define the vision-inspection recipe, dataset and result formats | REQ-DATA-945323e2 | new |
| Check an inspection recipe before it is used | REQ-FUNC-d747cc40 | new |
| Evaluate one image against a recipe | REQ-FUNC-fd2e25b7 | new |
| Measure in millimetres on the fixture plane | REQ-FUNC-27acb8ac | new |
| Make objects outside the reference region unknown | REQ-REL-94b2e490 | new |
| Make every criterion unknown for an unfit image | REQ-REL-677cb811 | new |
| Never pass a criterion for a missing or cut object | REQ-REL-2341f2dd | new |
| Refuse an image the recipe does not apply to | REQ-FUNC-e98e7316 | new |
| Evaluate a labelled image set with error rates | REQ-FUNC-d10ef721 | new |
| Flag a test split already evaluated with another recipe | REQ-DATA-b8652e13 | new |
| Check a dataset before evaluating it | REQ-DATA-2367cdfe | new |
| Compare two dataset runs | REQ-FUNC-767660f2 | new |
| Keep inspection offline and safe | REQ-SEC-60572f0a | new |
| Reproduce inspection results on Windows and Linux | REQ-PLAT-eba77635 | new |

## Design

**Approach.** A second plugin package `vision-inspection` beside `vision-camera`, same helper shape (PEP 723 script
over `scripts/vision_inspection/`), all operations offline and safe. The camera plugin's image-set and calibration code
is moved into `calib.py` (object points, chessboard detection, calibration loading, applicability) and, with
`images.py` and `workspace.py`, kept byte-identical in both plugins (a test compares them) - one implementation of
"which calibration applies to which image". A recipe is plain JSON validated by hand-written checks (no schema
library), measured with a closed list of seven measures. Rejected: a rule language or Python hooks (ticket and
REQ-SEC-60572f0a), a separate freeze operation (user: no overengineering; REQ-DATA-b8652e13 flags reuse instead).

**Interfaces and data.** Spec REQ-DATA-945323e2. Flow per image: decode -> size check -> calibration applies ->
quality -> per criterion: ROI crop of the image as captured, blur, Otsu/fixed threshold by polarity (minContrast),
connected components >= minAreaPx -> pixel coordinates undistorted point by point (K kept) and mapped -> value ->
rule -> verdict. Plane: reference corners (or declared points)
undistorted with P=K, homography to mm, reference region = convex hull grown by one square (10 % for points).
Areas and diameters use component pixel counts times the homography's local area scale at the centroid (unbiased,
unlike a contour polygon on a small hole); centroids from component moments; angle from minAreaRect of the largest
component's contour mapped to mm. Dataset: same per-image core, metrics with Wilson intervals (`stats.py`), test reuse
by scanning `<results-dir>/*/result.json`. Exit codes as vision-camera.

**Files and test seams.** vision-camera: `calibration.py` imports the moved functions from new `calib.py` (no behavior
change; its suite proves it). vision-inspection: `cli.py`, `errors.py`, `result.py` (kind inspection-result),
`recipe.py`, `plane.py`, `measure.py`, `evaluate.py`, `overlay.py`, `dataset.py`, `stats.py`, `compare.py`,
`report.py`, shared `calib.py`/`images.py`/`workspace.py`/`errors.py`; manifest, skill `visual-inspection`, help, README;
catalog + vision pack group. Tests `tests/plugins/vision-inspection.test.ts` on `VERA_VISION_PYTHON` with
`tests/support/render-inspection-parts.py`: a plate with holes of known size rendered through a known camera and pose,
a chessboard reference at the same pose, the true calibration, a recipe, a labelled tune/test set and planted
defects (missing/undersized hole, rotated plate, empty fixture, blur, dark, occlusion, a hole outside the reference).

**Risks and open decisions.** Measurement accuracy is bounded by pixel scale (about 3 px/mm in the tests); the
verification tolerances are checked against the rendering, not assumed. Illumination is declared by the user, not
measured beyond the quality limits.

**Requirement map.** recipe checks -> recipe.py (REQ-FUNC-d747cc40); evaluate-image and verdict aggregation ->
evaluate.py, measure.py, overlay.py (REQ-FUNC-fd2e25b7); plane mm and reference region -> plane.py, measure.py
(REQ-FUNC-27acb8ac, REQ-REL-94b2e490); quality and missing/cut objects -> evaluate.py, measure.py (REQ-REL-677cb811,
REQ-REL-2341f2dd); applicability -> evaluate.py, calib.py (REQ-FUNC-e98e7316); dataset, rates, reuse, dataset checks
-> dataset.py, stats.py (REQ-FUNC-d10ef721, REQ-DATA-b8652e13, REQ-DATA-2367cdfe); compare -> compare.py
(REQ-FUNC-767660f2); rules -> plugin.yaml (REQ-SEC-60572f0a); platforms -> plugin.yaml (REQ-PLAT-eba77635); formats ->
cli.py, result.py (REQ-DATA-945323e2).

Diagrams: [diagram_TASK-b01d14b4.md](diagram_TASK-b01d14b4.md)


## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify - scope recorded (autopilot) (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-01 build: green: VERA_VISION_PYTHON vitest --project plugins tests/plugins/vision-inspection.test.ts exit 0 (14 tests); found and fixed while building: chessboard corner order (180 deg frame flip), count of ROI-border objects, Otsu on noise (minContrast), and a renderer bias of cv2.circle's antialiased edge (+0.125 mm diameter at 10 px/mm) replaced by exact coverage
- 2026-12-01 build: DEVIATION build: tests written after the helper, not red-first per requirement - accepted as in VIS-01; every requirement has a passing test
- 2026-12-01 build: manual: Linux WSL2 Ubuntu 24.04 venv (Python 3.12, pinned packages from PyPI) on the Windows-rendered parts: evaluate-dataset metrics and every verdict identical; criterion values identical except plate area at the 4th decimal (relative 1e-8) (REQ-PLAT-eba77635)
- 2026-12-01 build: manual: live VERA desktop session (GPT-6.2-Sol, Ask): the agent validated recipe.json, evaluated tune then test once (FA 0/4 [0,49%], FR 0/5 [0,43.4%]) and explained extra/occluded.png (3 holes counted, hole1 object-cut, no claim the plate has 3 holes); asked to tighten the tolerance it wrote recipe-strict.json, validate-recipe refused its malformed ROI copy, it fixed it, re-evaluated test (FR 1/5, good-06 hole3-d) and reported test-reused and the need for a new test set. Finding fixed: overlay labels overlapped - now ROI names on dark boxes and a legend strip
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 1 findings: spec - compare lists no common images, criteriaCounts vs spec name, px with a plane measures mm, result/refusal document fields untested, stale undistortion/contour wording, count skips outside-reference, note fields undocumented, untested recipe faults, Frame out of date, exit 5 and errors.py sharing unstated; quality - chessboard frame flips for boards of equal parity, overlay file names collide on equal stems (exit 4), list-valued roi crashes, duplicate image content collapses in compare, crashed runs count for test-reused, no byte cap on dataset images, orientation untested
- 2026-12-01 validate: returned to build - review round 1: changes required by both reviewers
- 2026-12-01 build: green: vision-inspection 15/15 after round-1 fixes (equal-parity chessboards refused, px+plane refused, count checks the reference region, numbered overlays, duplicate content refused, completed runs only for test-reused, compare lists common images, string checks for roi/to/measure); tsc 0, lint 0
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: DEVIATION validate: the reviewers' three non-blocking round-2 minors (spec sentence on outside-reference, errors.py in the Design file list, a stronger overlay-collision assertion) were applied after both approvals without a third round - text and test tightening only, the affected test rerun green
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-b01d14b4 --strict --run exit 1; ran lint, typecheck, i18n, help: lint, typecheck and help pass; i18n fails only on the unused key errors.providerOffline, pre-existing on master and out of scope; evolution reviewed; remaining warnings pre-existing (context size, other journals). Targeted: vision-inspection 15/15, vision-camera 31/31.
- 2026-12-01 validate: completed; next done - validated: reviews approved round 2, Linux and live session evidence, final proof run (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=vision-inspection: declarative JSON recipe (closed measure list, plane from a chessboard reference image or 4 point pairs), unknown never accepts, dataset splits with test-reused flag instead of a freeze operation, compare of two dataset runs; images/calibration modules byte-identical with vision-camera | reason=user: best solution, not limited to the ticket, no overengineering, clear implementation | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-b01d14b4.md
changed: vision-inspection plugin (VIS-02), shared calib.py/errors.py, tests, renderer, knowledge
evidence: vision-inspection 15/15, vision-camera 31/31, tsc 0, lint 0, help 0; i18n pre-existing failure
issues: i18n unused key errors.providerOffline pre-existing; open: real parts on a real fixture
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/150-industrial-vision
- requirements:
  - REQ-DATA-945323e2 - Define the vision-inspection recipe, dataset and result formats
  - REQ-FUNC-d747cc40 - Check an inspection recipe before it is used
  - REQ-FUNC-fd2e25b7 - Evaluate one image against a recipe
  - REQ-FUNC-27acb8ac - Measure in millimetres on the fixture plane
  - REQ-REL-94b2e490 - Make objects outside the reference region unknown
  - REQ-REL-677cb811 - Make every criterion unknown for an unfit image
  - REQ-REL-2341f2dd - Never pass a criterion for a missing or cut object
  - REQ-FUNC-e98e7316 - Refuse an image the recipe does not apply to
  - REQ-FUNC-d10ef721 - Evaluate a labelled image set with error rates
  - REQ-DATA-b8652e13 - Flag a test split already evaluated with another recipe
  - REQ-DATA-2367cdfe - Check a dataset before evaluating it
  - REQ-FUNC-767660f2 - Compare two dataset runs
  - REQ-SEC-60572f0a - Keep inspection offline and safe
  - REQ-PLAT-eba77635 - Reproduce inspection results on Windows and Linux
- deviations: 2 recorded
  - build: tests written after the helper, not red-first per requirement - accepted as in VIS-01; every requirement has a passing test
  - validate: the reviewers' three non-blocking round-2 minors (spec sentence on outside-reference, errors.py in the Design file list, a stronger overlay-collision assertion) were applied after both approvals without a third round - text and test tightening only, the affected test rerun green
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base aaeadcb: 52 file(s) changed, 3875 line(s) added
- checks: errors=0 warnings=46 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
