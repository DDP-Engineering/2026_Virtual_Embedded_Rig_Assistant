# vision-camera: operations, camera identity, calibration and result formats

Owner requirement: REQ-DATA-2be517ef. Plugin `05_Software/plugins/vision-camera/` (VIS-01, #168). Registry kind
`camera` and its lease keys: `.agentic/specs/REQ-DATA-f2cbfc23.md` section 1 (REQ-DATA-68b6d598). Lease and
supervision contract: `.agentic/specs/REQ-DATA-f2cbfc23.md` sections 5-6.

## 1 Program

| Program | Install | Role |
|---|---|---|
| `camera` | script `scripts/camera_tool.py`, PEP 723, Python >= 3.12, `opencv-python-headless==5.1.0.95`, `numpy==2.5.5`, `cv2-enumerate-cameras==1.4.0` | live: `list`, `inspect`, `capture`, `watch`; cleanup `release`; offline: `target`, `calibrate`, `validate`, `undistort` |

The support package is `scripts/vision_camera/`; `workspace.py` is a byte-identical copy of the ELEC/lab path module.
`--help`, `--version` and refusals of the command line import neither OpenCV nor the enumeration package.

Manifest: `camera` gets `VISION_CAMERA_REGISTRY=${workbench}/lab/resources.json` and
`resources {option: --camera, kinds: [camera], grace: 5, cleanup: [release], cleanupTimeout: 30}`.

## 2 Camera identity and selection

A registry entry of kind `camera` (REQ-DATA-f2cbfc23 section 1) has `resource` `usb:VVVV:PPPP` (USB vendor and product
id, four hex digits each) or `name:<exact device name>` (a camera without a USB identity, such as a virtual camera),
optional `match` (1-128 printable ASCII) and optional `note`.

Selection: the helper enumerates the operating system's video devices for the backend (`cv2_enumerate_cameras`):
DirectShow (`dshow`, default) or Media Foundation (`msmf`, refused `backend-unavailable` when the OpenCV build lacks it -
the pinned 5.1 wheel does) on Windows, Video4Linux2 (`v4l2`) on Linux. A
device matches a `usb:` entry when its vendor and product ids are equal, a `name:` entry when its name is equal
(letter case kept); with `match` its device path must also contain that text (compared without letter case). Exactly
one match is opened - by index for msmf and dshow, by device path for v4l2. No match is refused `camera-missing`,
more than one `camera-ambiguous` (the refusal lists the matching paths and asks for `match`). The helper never falls
back to an index the entry does not identify.

The lease key is `camera:usb:<vvvv>:<pppp>` or `camera:name:<lower-case name>`: two cameras of one model share one
reservation.

## 3 Options

Every option is `--name value` (argparse, abbreviations off); a number that is not finite is refused. Operations that write take `--results-dir <dir>`
(default `vision-results`; path rules of `workspace.py`: inside the working directory, anywhere in Bypass mode, never
`.vera`) and `--run-id <1-64 of [A-Za-z0-9._-]>` (default a ULID-like id). The run folder is created exclusively after
the inputs were read and checked.

- `list [--backend auto|msmf|dshow|v4l2]` - prints every enumerated device (backend, index, name, USB id, path) and,
  for each camera alias of the registry, the devices it matches; opens no device and writes nothing; it prints `{format: 1, kind: "camera-list", status, backend,
  host, devices, aliases, notes}`. A registry that is missing is a note, not a refusal.
- `inspect --camera <alias> [--backend ...] [--resolutions <W>x<H>,... (at most 12)] [--frame-timeout <0.5-30 s>,
  default 5]` - opens the camera, records the negotiated
  width, height, frame rate and FourCC, tries each resolution (default 640x480, 1280x720 and 1920x1080; larger
  sizes only when listed) by setting and reading it back and grabbing one frame, and reads the controls auto exposure, exposure,
  gain, brightness, auto focus, focus and auto white balance as the backend reports them.
- `capture --camera <alias> --frames <1-200> [--interval <0-60 s>] [--resolution <W>x<H>] [--warmup <0-100 frames>,
  default 5] [--exposure <v>] [--gain <v>] [--focus <v>] [--frame-timeout <0.5-30 s>, default 5] [--label <text>]
  [--backend ...]` - saves each frame as a lossless PNG `frames/frame-NNNN.png`. A manual setting turns the matching
  automatic mode off first (auto exposure for `--exposure`, auto focus for `--focus`); each requested value is read
  back. An automatic mode the backend reads as -1 (absent, as on the DirectShow webcam of the bench) is left alone
  with a note `auto-mode-absent`; only the value is set. The earlier value of every touched control is read before
  the first change. At the end, on Stop and after an error, the helper restores every control it changed to that
  value.
- `watch --camera <alias> [--seconds <1-60>, default 10] [--region <NAME>=<X>,<Y>,<W>,<H> ...] [--min-contrast
  <5-200>, default 30] [--resolution <W>x<H>] [--warmup <0-100 frames>, default 5] [--exposure <v>] [--gain <v>]
  [--focus <v>] [--frame-timeout <0.5-30 s>, default 5] [--label <text>] [--backend ...]` - reads the camera for
  `--seconds` after the warm-up and measures light regions over time (section 6). `--region` may repeat up to 16
  times; NAME is 1-32 of `[A-Za-z0-9._-]`, unique; X, Y >= 0 and W, H 2-4096 in pixels of the frame. Manual settings
  behave as in capture. Without `--region` the helper finds the spots itself (section 6).
- `release --camera <alias> [--backend ...]` - VERA's cleanup after an interrupted capture: opens the camera, switches
  each automatic mode it has (auto exposure, auto focus; one reading -1 is absent) back on, reads it back and closes
  it. It prints `{format: 1, kind: "camera-release", status, physical, readback, absent, problems}` and writes nothing:
  `physical` confirmed when at least one mode read back on and none failed, else unknown; exit 0, 2 (camera missing or
  unopenable), 3 (unconfirmed) or 4 (a driver error).
- `target --chessboard <C>x<R> --square-mm <s> [--margin-mm <m>, default 10] [--page a4|a3|letter|fit, default a4]` -
  writes `target.svg` sized in millimetres with C x R inner corners ((C+1) x (R+1) squares) and `target.json`.
  C and R are 3-30 with one even and one odd, so the board's orientation is unambiguous; refused when the board and
  margins do not fit the page. `calibrate` and `validate` take the same `--chessboard` rule.
- `calibrate --images <dir> --chessboard <C>x<R> --square-mm <s> [--model standard|rational, default standard]
  [--min-views <3-200>, default 10] [--max-rms <px>, default 1.0] [--min-coverage <0-1>, default 0.5]
  [--exclude <file>,...]`.
- `validate --calibration <file> --images <dir> --chessboard <C>x<R> --square-mm <s> [--tolerance-mm <t>]
  [--tolerance-px <px>, default 1.0] [--max-rms <px>, default 1.0]`.
- `undistort --calibration <file> --images <dir> [--alpha <0-1>, default 0]`.

`--images` names a capture run folder (its `result.json` of operation `capture`; every listed frame must still have its
recorded SHA-256, else refused `image-changed`) or a folder of `.png`, `.jpg`, `.jpeg`, `.bmp`, `.tif` and `.tiff`
files (not recursive, 1-500 files, each at most 64 MiB and 40 megapixels). Images of one run must share one size.

## 4 Results

Every run writes `<results-dir>/<run-id>/result.json`:

```json
{"format": 1, "kind": "camera-result", "operation": "capture", "runId": "...", "status": "completed",
 "verdict": "not-evaluated", "tool": {"name": "vision-camera", "version": "0.1.0", "opencv": "5.1.0",
 "numpy": "2.5.5"}, "host": {"platform": "windows-x64", "python": "3.13.x"}, "started": "...", "ended": "...",
 "problems": [{"code": "...", "message": "..."}], "notes": [], "inputs": {}, "artifacts": [{"path", "bytes", "sha256"}]}
```

plus `report.md` and the operation's files. The printed line is the same document without `artifacts` and bulky
lists, at most 11000 UTF-16 units.

`status`: `completed`, `incomplete` (a result exists, but part of it is missing or unreliable), `blocked` (nothing
could be measured: camera missing, busy or unopenable), `error`, `interrupted` (Stop). `verdict`: `pass`, `fail`,
`unknown` or `not-evaluated`; only `validate` evaluates one. Exit codes: 0 completed (validate: and pass), 1 completed
with verdict fail, 2 refused or blocked, 3 incomplete or verdict unknown, 4 error, 5 interrupted. A refusal prints
`{"format": 1, "kind": "camera-refusal", "status": "refused", "problems": [...]}` and writes nothing.

Operation fields:

- `camera` (inspect, capture, release): `{alias, resource, name, usb, path, backend, index}`.
- `inspect`: `stream {width, height, fps, fourcc, api, frame}`, `resolutions [{requested, accepted, readback, frame,
  supported}]`, `controls {autoExposure, exposure, gain, brightness, autoFocus, focus, autoWhiteBalance}` as reported.
- `capture`: `stream {width, height, fps, fourcc, api}`, `settings {requested, before, readback, restored}`,
  `frames [{file, sha256, index, t (s since the first frame), mean (0-255), sharpness (variance of the Laplacian),
  clipped (fraction of pixels at 0 or 255), flags []}]`, `dropped` (frame reads that failed), `reads` (every read,
  warm-up included: at most warm-up + frames + the failed reads, which end the capture three in a row). Flags: `dark` (mean < 25),
  `bright` (mean > 230), `clipped` (clipped > 0.2), `blurred` (sharpness < 25% of the run's median, with at least 3
  frames, judged among the frames without an exposure flag). Any flag, dropped frame or setting whose readback differs
  from the request makes the run `incomplete`. Three failed reads in a row end the capture with `frames-missing`; a
  read that does not return within `--frame-timeout` ends it with `frame-timeout`; with no frame saved either is
  `camera-unavailable` and the run `blocked`. A capture with `--resolution` (and every inspect) switches the camera
  back to the size it opened with before closing it. `physical`: as section 5.
- `watch`: `stream`, `settings`, `limits`, `label`, `dropped`, `reads`, `physical` as capture, and
  `watch {mode: regions|auto, seconds, duration (s), frames, fps (measured), maxBlinkHz (fps / 2), minContrast,
  found (auto: lights before the cap of 16)}`, `regions [{name, box [x, y, w, h], source given|found, state, level
  {min, median, max}, threshold, onFraction, hz, atLeastHz, periods, periodJitter, dutyCycle, transitions (count),
  color, hue}]` (fields that do not apply are null) and `timelines [{name, transitions [{t, on}] (at most 200),
  truncated}]`. Artifacts: `peak.png` (the per-pixel maximum of the frames: every light at its brightest),
  `overlay.png` (the peak image with each region's box and name, and a legend of states) and `levels.csv` (`t` then
  one column per region, one row per frame); no other frame is written. Problems: `region-outside` (blocked),
  `frame-gaps`, `memory-limit`, `frame-size-changed` (incomplete), and those of capture; notes `no-change`,
  `spots-capped` (more than 16 lights found), `auto-exposure` (no `--exposure` given: levels may follow the
  camera's exposure), `frame-rate-limit`. A run that read no frame measures nothing and has none of these notes.
- `calibrate`: `calibration.json` `{format: 1, kind: "camera-calibration", camera (from the capture, or null), image
  {width, height}, settings (from the capture, or null), target {type: chessboard, inner [C, R], squareMm}, model,
  cameraMatrix [[...]], distortion [...], rms (px), stdDeviations {fx, fy, cx, cy} (px), perView [{file, sha256, rms}],
  coverage (fraction of an 8 x 6 grid of image cells that hold a detected corner), views, rejected [{file, reason}],
  usable}`; `views/` overlays of the detected corners (images of one folder must differ in name without their
  extension). Below three detected views no calibration is computed or written. `usable` is true when views >= min-views, rms <= max-rms and
  coverage >= min-coverage; otherwise the run is `incomplete` with `too-few-views`, `rms-high` or `coverage-low`.
  A missing `--chessboard` or `--square-mm` is refused `target-undefined`.
- `validate`: per view `{file, sha256, detected, rms (px, pose solved with the calibration fixed), planar {rms, max (mm),
  maxPx, corners}}`, where after undistortion a plane homography fitted on the inner corners with even (column + row)
  predicts the other corners, judged in millimetres on the board and in pixels in the undistorted image; summary and
  `verdict`: `pass` when every detected view's rms <= max-rms and its planar maximum is within the tolerance
  (`--tolerance-mm` when given, else `--tolerance-px`), `fail` otherwise, `unknown` (status incomplete, `no-views`)
  when no view was detected. A plane homography absorbs scale: validate does not test the focal length in mm. Images that are also in the
  calibration's `perView` (by SHA-256) are refused `not-independent`.
- `undistort`: `undistorted/<name>.png` and the new camera matrix.

Applicability (validate, undistort): the calibration must be `usable` (else refused `calibration-unusable`), every
image must have the calibration's width and height (else refused `resolution-mismatch`), and when both the calibration
and a capture run carry a camera, their `resource` and `name` must be equal (else refused `camera-mismatch`) and a
manual focus recorded by both must be equal (else `focus-mismatch`); an automatic focus at calibration time is a note (`autofocus`), and a manual focus at calibration time with automatic
focus in the images is a note (`focus-unchecked`).

## 5 Supervision

`capture`, `watch` and `release` report their phase to `$VERA_RUN_CONTROL/state.json` (`opening`, `configuring`, `capturing`,
`restoring`, `released`; the runner reads only `released`; physical `unchanged` without a manual setting, `confirmed` when every changed control read back its earlier
value, `unknown` otherwise) and stop at the next frame when VERA creates `stop`: the frames saved so far (watch: the measurement of the frames
read) stay, the
status is `interrupted`, the camera is closed. A camera that is opened but answers no frame within `--frame-timeout`
ends the run `blocked` (no frame) or `incomplete` (some frames); a camera whose read still hangs is not closed (closing
would hang as well) and the run adds `release-unconfirmed`, as when closing takes longer than 15 s. Any failure the
helper does not expect ends the run with status `error`, its `result.json` and exit 4. Frames never leave the run folder; the
helper opens no network connection and never streams beyond the bounded frame count.

## 6 Watch measurement

Each frame read in the window gets its time `t` (s since the window's first frame, from the monotonic clock taken
after the read returns) and its brightness image `v` (per pixel the largest of B, G and R).

- Level of a region in a frame: the mean of the brightest quarter of the region's `v` pixels (at least one pixel), so
  a box larger than the LED still follows the LED.
- Auto mode (no `--region`): the helper keeps the frames' `v` images (at most 512 MiB; reaching it ends the window
  with `memory-limit`) and the per-pixel range `max(v) - min(v)`. Pixels with a range >= `--min-contrast`, closed with
  a 3x3 kernel, form 8-connected spots; spots of 4 pixels to 1 % of the frame are candidates, their bounding box
  grown by 2 pixels and clipped to the frame. A candidate is a light when its region level (below) changes by at least
  `--min-contrast` and reaches 128 at least once: edges that jitter by a pixel and dark moving things are not lights.
  At most 16 lights are kept, by the largest change of their level, named `spot-1` onwards by box centre from left to
  right. None: note `no-change`.
- Classification of a region's levels (min `lo`, max `hi`, range `hi - lo`): fewer than 8 frames - `unknown`; range
  < `--min-contrast` - `steady`; otherwise on/off with the threshold `(lo + hi) / 2` and a hysteresis of 10 % of the
  range either side, starting from the side of the threshold the first level is on. A transition is timed midway
  between the two frames around it. One or two transitions - `changed`. Otherwise, when the median length of the
  inner on runs and the median length of the inner off runs (between two transitions) are both <= 1.5 frames -
  `too-fast`, `atLeastHz` fps / 3; a slow light with one-frame flashes has long off runs and is timed. Otherwise the period comes
  from the edges of the kind (on or off) that occurs more often: `hz` = 1 / median period, `periods` = their count,
  `periodJitter` = standard deviation / mean (null for one period), `dutyCycle` = the on time between the first and
  last such edge divided by that span; `blinking` when `periodJitter` is null or <= 0.2, else `irregular`.
  `onFraction` is the fraction of frames on.
- Colour (regions that are not steady or unknown): from the peak image's pixels in the region whose `v` >= the
  threshold and whose smallest channel is < 250 (not white-clipped): the saturation-weighted circular mean hue;
  `white` when no such pixel or a mean saturation < 60 (of 255). Names by hue in degrees: red < 15 or >= 330, orange
  < 40, yellow < 70, green < 170, cyan < 200, blue < 260, magenta < 330. The colour is approximate: a camera's white
  balance shifts it.
- Frame timing: an interval > 2.5 x the median interval is a gap; any gap makes the run `incomplete` with
  `frame-gaps` (count and longest in ms); a period that spans a gap is left out of `hz`, `periodJitter`,
  `periods` and `dutyCycle` unless every period spans one. `fps` = (frames - 1) / (last t - first t). A blink faster than `maxBlinkHz`
  can alias to a slower apparent rate; the note `frame-rate-limit` says so.
- Regions are checked against the first frame's size: a region outside ends the run `blocked` with `region-outside`
  before any measurement. A later frame of another size ends the window before it with `frame-size-changed`; the
  frames before it are measured.
