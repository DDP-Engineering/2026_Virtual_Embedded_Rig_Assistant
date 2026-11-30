# vision-inspection

Offline visual inspection with declarative recipes: planar measurements in millimetres, a verdict per criterion and
error rates on labelled image sets. Contract: spec `.agentic/specs/REQ-DATA-945323e2.md`.

## Program

`vision-inspect` - `scripts/vision_inspect.py`, a PEP 723 script (Python >= 3.12, `opencv-python-headless==5.1.0.95`,
`numpy==2.5.5`) over `scripts/vision_inspection/`. `calib.py`, `images.py`, `workspace.py` and `errors.py` are
byte-identical copies of vision-camera's modules (calibration documents and their applicability, image sets, path
rules); a test compares them.

| Operation | Does |
|---|---|
| `validate-recipe --recipe <f>` | every recipe problem with its JSON path; writes nothing |
| `evaluate-image --recipe <f> --image <f>` | values, verdict per criterion, `input.png`, `overlay.png` |
| `evaluate-dataset --recipe <f> --dataset <f> [--split tune\|test\|all]` | confusion matrix, false accept/reject with Wilson 95 % intervals per split, overlays of images not judged as labelled, `test-reused` note |
| `compare --a <run> --b <run>` | verdicts that differ and rate differences on the images both runs evaluated |

All operations are rated safe: no camera, network, shell or other program.

## Measurement

Pixels are those of the image as captured. With a calibration each pixel is undistorted (camera matrix kept), then the
plane homography maps it to millimetres; the plane comes from a chessboard on the fixture (oriented: origin at the
inner corner next to a black corner square, x along the C corners, right-handed) or from declared point pairs. Objects
are 8-connected components of a ROI's segmentation (Otsu or a fixed threshold, polarity, blur, `minContrast`,
`minAreaPx`). Areas and diameters use pixel counts times the mapping's local area scale at the centroid; positions
the component centroids; angles the minimum-area rectangle of the outline in mm. Unknown reasons: `image-quality`,
`no-object`, `object-cut` (touches the ROI border), `outside-reference`.

## Tests

`05_Software/tests/plugins/vision-inspection.test.ts` runs on `VERA_VISION_PYTHON` with
`tests/support/render-inspection-parts.py`: a plate with 8 mm holes rendered through a known camera model and pose, a
chessboard reference at the same pose, the true calibration, a recipe and a labelled tune/test set with planted
defects. On it the helper measures diameters within 0.05 mm, positions within 0.1 mm and the 100 mm pitch within
0.02 mm; without the calibration the pitch is off by about 0.4 mm.
