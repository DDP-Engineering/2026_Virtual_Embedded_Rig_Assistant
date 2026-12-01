# vision-camera

Declared bench cameras through OpenCV: identity-based selection, bounded lossless captures, an exact-scale
chessboard target, calibration and its validation on independent views. Contract: spec
`.agentic/specs/REQ-DATA-2be517ef.md`; registry kind `camera`: `.agentic/specs/REQ-DATA-f2cbfc23.md` section 1.

## Program

`camera` - `scripts/camera_tool.py`, a PEP 723 script (Python >= 3.12, `opencv-python-headless==5.1.0.95`,
`numpy==2.5.5`, `cv2-enumerate-cameras==1.4.0`) over the support package `scripts/vision_camera/`.

| Operation | Risk | Does |
|---|---|---|
| `list` | device-read | enumerates video devices (opens none), shows the aliases they match |
| `inspect --camera <alias>` | device-read | negotiated format, resolutions by readback and one frame, controls as reported |
| `capture --camera <alias> --frames <n>` | device-read; device-write with `--exposure`, `--gain`, `--focus` | bounded PNG frames with hashes, metrics and flags; manual controls set, read back, restored |
| `watch --camera <alias> [--region N=X,Y,W,H ...]` | device-read; device-write with `--exposure`, `--gain`, `--focus` | lights over at most 60 s: steady, changed, blinking (Hz, duty, jitter), irregular (transitions), too fast; no region finds the changing spots; `peak.png`, `overlay.png`, `levels.csv`, no other frame |
| `release --camera <alias>` | device-write | VERA's cleanup: automatic exposure and focus on, read back |
| `target --chessboard CxR --square-mm s` | safe | `target.svg` in millimetres, `target.json` |
| `calibrate --images <dir> ...` | safe | `calibration.json` (K, distortion, RMS, per-view errors, std deviations, coverage, usable) |
| `validate --calibration <f> --images <dir> ...` | safe | reprojection RMS with the calibration fixed, planar error on held-out corners, verdict |
| `undistort --calibration <f> --images <dir>` | safe | corrected PNGs and the new camera matrix |

Backends: DirectShow on Windows (the pinned OpenCV wheel has no Media Foundation; `--backend msmf` is refused when
the build lacks it), Video4Linux2 on Linux. A camera is selected by `usb:VVVV:PPPP` or `name:<device name>` and an
optional path `match`; zero matches are `camera-missing`, several `camera-ambiguous`; never an index fallback.

Exit codes: 0 completed (validate: pass), 1 validate fail, 2 refused or blocked, 3 incomplete or unknown, 4 error,
5 interrupted. Every writing run leaves `<results-dir>/<run-id>/result.json` (kind `camera-result`, format 1) and
`report.md`.

## Validation method

Calibration: `findChessboardCornersSB` (classic detector with sub-pixel refinement as fallback) and
`calibrateCameraExtended`. Validation on images whose SHA-256 is not among the calibration's views: per view, the
pose is solved with the calibration fixed (reprojection RMS, which tests the camera model), and after
undistortion a plane homography fitted on every other corner predicts the remaining corners (planar error in mm
and px, which tests the distortion correction a planar measurement relies on). A plane homography absorbs scale:
validation cannot test the focal length in millimetres.

## Watch method

Per frame the brightness image is the largest of B, G, R; a region's level is the mean of its brightest quarter of
pixels. Without regions the per-pixel range over the window finds compact spots (4 px to 1 % of the frame) that are lights:
their level changes by `--min-contrast` and reaches 128 (at most 16). Levels become on/off at the midpoint of their range with 10 % hysteresis; transitions are timed between frames,
the period is the median between same-kind edges (periods across a frame-timing gap left out). On and off runs both
of 1.5 frames or less are too fast for the camera; anything above half the frame rate can alias. Spec section 6 has the rules.

## Tests

`05_Software/tests/plugins/vision-camera.test.ts` runs the helper on `VERA_VISION_PYTHON` (a Python with the pinned
packages; the tests report a skip without it). Device enumeration is scripted by
`tests/fixtures/vision-camera/fake-enumerate/` (devices on OpenCV's image-sequence backend, so reads go through real
OpenCV); calibration views are rendered through a known camera model by `tests/support/render-chessboard-views.py`; watch
runs on a scripted 30 fps bench scene with a controlled clock (`tests/support/vision-camera-stub.py`).
