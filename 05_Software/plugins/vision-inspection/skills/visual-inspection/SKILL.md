---
name: visual-inspection
description: Inspect parts in images with the vision-inspection plugin - write a declarative recipe (ROIs, segmentation, measures, rules), measure in millimetres on a calibrated fixture plane, judge each criterion, and evaluate the recipe on a labelled image set with false-accept and false-reject rates without tuning on the test images. Use when the user wants to check parts, holes, presence, orientation or dimensions in camera images.
---

Use `run_program` with program `vision-inspect`. Everything is offline: images come from files or from a
vision-camera capture run; nothing here drives a camera, a machine or an ejector.

## 1. Set up the measurement

- Lens: a usable vision-camera `calibration.json` of the same camera, resolution and focus (camera-calibration skill).
- Plane: a reference image, taken with the same fixed camera, of a chessboard lying flat on the fixture where the parts
  sit (`plane.chessboard {image, inner [C, R], squareMm}`) - its frame starts at the inner corner next to a black
  corner square, x along the C corners. Or 4+ declared points `{px, mm}` from a drawing. Without a plane use
  `units: px`. Measurements outside the reference region are unknown: put the board where the features are.
- Light: fixed and even; the recipe's `quality` limits reject dark, saturated or blurred images (`minSharpness` from
  good images, about half their value).

## 2. Write the recipe

ROIs are rectangles `[x, y, w, h]` in the images as captured; make each a little larger than its feature and avoid
other edges (an object touching its ROI's border is `object-cut`). Criteria pick one measure - area, count (objects
entirely inside the ROI), diameter, angle, position (nominal [x, y] + radial tolerance), distance (`to` a second ROI),
mean - a `segment {polarity: dark|bright}` (otsu by default; `minContrast` 20 grey levels, `minAreaPx` 20) and one
rule: `min`/`max`, `nominal` + `tolerance`, or `equals` (count). Run `vision-inspect validate-recipe --recipe ...`
until it reports no problem, then `evaluate-image` on a good and a bad part and look at `overlay.png`.

## 3. Evaluate on labelled images - without fooling yourself

Ask for a dataset JSON (`{format: 1, kind: inspection-dataset, images: [{file, label: good|defect, defect?, split:
tune|test}]}`), with enough defects of each kind. Tune the recipe on `--split tune` only. Then evaluate `--split
test` once. If you change the recipe after that, the next test run is marked `test-reused`: say so, the test numbers
are no longer independent - collect new test images instead. Report the confusion matrix, false accept (defect judged
pass) and false reject (good judged fail) with their 95 % intervals - with 10 defects and 0 false accepts the
interval still reaches about 28 %. Unknown is never an accept; say how many images were unknown and why.
`compare --a <run> --b <run>` shows which images changed verdict between two recipes.

## 4. Limits to state

Planar measurements on the reference plane only: no height or depth, and a part that is not flat on the plane is
measured wrongly. Pixel scale bounds accuracy (check it on known parts). A verdict is not a metrological uncertainty.
