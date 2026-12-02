---
name: camera-calibration
description: Calibrate a camera with a printed chessboard and prove the calibration on independent views with the vision-camera plugin - print an exact-scale target, capture calibration views that cover the image, calibrate (camera matrix, distortion, RMS, coverage), validate on other views (reprojection and planar error), and apply it only to images of the same camera, resolution and focus. Use when the user wants to calibrate a camera, remove lens distortion or prepare measurements in images.
---

Use `run_program` with program `camera`. The numbers come from OpenCV; you explain them.

## 1. Target

`camera target --chessboard 9x6 --square-mm 20` writes `target.svg` (A4; `--page a3|letter|fit`). The counts are
inner corners (9x6 = 10 x 7 squares; one even and one odd). Ask the user to print it at 100 % (no "fit to page"),
glue it flat to a rigid board and measure one square with a caliper: that measured value is `--square-mm` for
calibrate and validate.

## 2. Calibration views

Lock focus (and if possible exposure) and keep the resolution you will measure at - a calibration applies only
to that camera, resolution and focus. Capture 15-25 views while the user moves the board: tilted up to ~40 deg
in different directions, at different distances, and into every corner and edge of the image. Capture a second,
separate set of 5+ views for validation. One `camera capture --frames 20 --interval 3 ...` per set; tell the user
when the capture starts.

## 3. Calibrate

`camera calibrate --images vision-results/<capture-run> --chessboard 9x6 --square-mm 20.1` writes
`calibration.json`. Report RMS (px), coverage, views used and rejected, and the standard deviations of fx, fy,
cx, cy. `usable: false` (too-few-views, rms-high, coverage-low) means capture more views where coverage lacks;
never loosen `--max-rms` or `--min-coverage` silently - say why if the user wants that. `--model rational` is
for strong wide-angle distortion. A low RMS alone does not prove accuracy.

## 4. Validate on independent views

`camera validate --calibration vision-results/<run>/calibration.json --images vision-results/<other capture>
--chessboard 9x6 --square-mm 20.1` refuses images used for the calibration (`not-independent`). It reports per
view the reprojection RMS with the calibration fixed (tests the camera model) and the planar error of corners
predicted from the others after undistortion (tests the distortion correction planar measurements rely on).
Verdict pass/fail is judged against `--max-rms` and `--tolerance-px` (default 1 px), or `--tolerance-mm` when the
user gives an application tolerance. A plane homography absorbs scale, so validate cannot check focal length in
millimetres - say so if the user asks for absolute size accuracy.

## 5. Apply

`camera undistort --calibration ... --images ...` writes corrected PNGs. `resolution-mismatch`,
`camera-mismatch` and `focus-mismatch` mean the calibration does not apply: never resize images to make it fit.
