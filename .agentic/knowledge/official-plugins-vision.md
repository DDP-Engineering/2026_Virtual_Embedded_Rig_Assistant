# Official plugins: industrial vision

## Routing

Select for `vision-camera` (program `camera`, a PEP 723 script on opencv-python-headless 5.1.0.95, numpy 2.5.5 and
cv2-enumerate-cameras 1.4.0): cameras declared in `lab/resources.json` (kind `camera`), device listing, inspection,
bounded captures, the printable chessboard target, calibration, validation on independent views and undistortion;
skills camera-capture and camera-calibration. Start at `05_Software/plugins/vision-camera/plugin.yaml`,
`scripts/camera_tool.py` and `scripts/vision_camera/` (cli.py dispatch and option bounds, registry.py, devices.py
enumeration and selection, capture.py inspect/capture/release, quality.py frame flags, images.py image sets,
calibration.py calibrate/validate/undistort and applicability, target.py, report.py, result.py, lifecycle.py) with spec
`.agentic/specs/REQ-DATA-2be517ef.md`. Tests: `05_Software/tests/plugins/vision-camera.test.ts`, the scripted
enumeration `tests/fixtures/vision-camera/fake-enumerate/` and the view renderer
`tests/support/render-chessboard-views.py`.

The registry kind `camera`, its lease key and the reservation belong to
[Plugin bench resources](plugins-bench-resources.md) (spec `.agentic/specs/REQ-DATA-f2cbfc23.md` §1). What all
official plugins share is on [Official plugins](official-plugins.md).

## Purpose and boundaries

`vision-camera` gives the agent a camera on the bench and a calibration it can prove. The operating system's device
list comes from cv2_enumerate_cameras, frames and calibration from OpenCV; the helper adds identity, bounds, quality
flags, traceable results and the applicability rules of a calibration. It captures still frames only: no preview,
streaming, video, stereo, depth or part inspection, and it changes no driver.

## Public interface

- `camera list` (device-read, opens no camera); `inspect`, `capture` (device-read; device-write with `--exposure`,
  `--gain` or `--focus`) and `release` (device-write, the manifest's cleanup) take `--camera <alias>`; `target`,
  `calibrate`, `validate` and `undistort` are offline and safe. Options, defaults and documents: spec
  REQ-DATA-2be517ef §3-4.
- Results: `<results-dir>/<run-id>/` (default `vision-results`) with `result.json` (kind `camera-result`, format 1),
  `report.md`, and `frames/`, `views/`, `calibration.json` (kind `camera-calibration`), `target.svg`/`target.json` or
  `undistorted/`. Run status completed|incomplete|blocked|error|interrupted and verdict pass|fail|unknown|not-evaluated
  are separate; exit codes 0 completed (validate pass), 1 validate fail, 2 refused or blocked, 3 incomplete or unknown,
  4 error, 5 interrupted. A refusal prints `camera-refusal` and writes nothing.
- Manifest: `VISION_CAMERA_REGISTRY=${workbench}/lab/resources.json`; `resources {option: --camera, kinds: [camera],
  grace: 5, cleanup: [release], cleanupTimeout: 30}`; ecosystem `vision`, pack `vision` (Industrial vision).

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
- Capture run folders are re-hashed before use (`image-changed`); images are decoded from bytes (non-ASCII paths);
  path options follow the shared `workspace.py` (byte-identical copy) (REQ-DATA-13460720).

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Device selection, backends, Linux and WSL notes | `vision_camera/devices.py`, `registry.py` | vision-camera.test.ts list/selection tests |
| Capture, inspect, release, controls, Stop | `vision_camera/capture.py`, `quality.py`, `lifecycle.py` | vision-camera.test.ts capture tests and runner supervision |
| Calibration, validation, undistortion, applicability | `vision_camera/calibration.py`, `images.py` | vision-camera.test.ts "with a calibration" |
| Target page sizes | `vision_camera/target.py` | target test |
| Risk rules | `plugin.yaml` | rule classification test |

## Key behaviors

- `REQ-DATA-2be517ef` - operations, documents, statuses and exit codes; `REQ-DATA-68b6d598` - registry kind camera.
- `REQ-FUNC-c3f56fe2` / `REQ-FUNC-f28f2d8e` / `REQ-FUNC-cca4f65e` / `REQ-FUNC-04c36b88` - selection by identity,
  missing and ambiguous cameras, listing without opening.
- `REQ-FUNC-ad26535e` / `REQ-FUNC-dffb124b` / `REQ-REL-f9a543a3` / `REQ-REL-6dff7506` / `REQ-FUNC-fe27fd72` /
  `REQ-REL-a0e33f99` / `REQ-REL-784212e1` - inspect, capture, quality flags, unavailable cameras, manual settings,
  Stop and the cleanup release.
- `REQ-FUNC-b86893b6` / `REQ-FUNC-df945a85` / `REQ-FUNC-3d0ebb3e` / `REQ-REL-40b316bd` / `REQ-FUNC-9527a4f6` /
  `REQ-DATA-c3aefe3e` / `REQ-FUNC-7a810333` / `REQ-FUNC-c8452d63` / `REQ-DATA-13460720` - target, calibration,
  validation, applicability, undistortion and image integrity.
- `REQ-SEC-ebcfd128` / `REQ-SEC-b55a5b4e` / `REQ-PLAT-95cf7a1b` - risk rules, local bounded frames, platforms.

## Files

- `05_Software/plugins/vision-camera/` - manifest, helper, skills camera-capture and camera-calibration, help, README.
- `05_Software/tests/plugins/vision-camera.test.ts` - runs on `VERA_VISION_PYTHON` (a Python with the pinned
  packages) and reports a skip without it; the package, rule and registry tests run everywhere.
- `05_Software/tests/fixtures/vision-camera/fake-enumerate/` - scripted cv2_enumerate_cameras (image-sequence devices).
- `05_Software/tests/support/render-chessboard-views.py` - chessboard views through a known camera model (truth.json).
- `05_Software/tests/support/vision-camera-stub.py` - the helper with a scripted camera (hung read, absent automatic
  modes, an unexpected failure) in place of cv2.VideoCapture.
