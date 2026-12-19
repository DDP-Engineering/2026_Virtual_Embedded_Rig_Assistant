---
name: camera-capture
description: Declare a bench camera, inspect it, capture a bounded set of identified frames and watch lights over time with the vision-camera plugin - camera identity by USB id (never by index), resolutions and controls, manual exposure or focus with readback and restore, frames flagged dark, bright, clipped or blurred, and LEDs timed as steady, blinking (Hz, duty), a blink pattern or too fast. Use when the user wants to see a board, fixture or part with a USB camera, check whether an LED blinks and how fast, or check what a camera supports.
---

Use `run_program` with program `camera`. There is no preview, no streaming and no upload: every capture is a
bounded number of PNG frames in a new run folder of the workbench (default `vision-results/<run-id>/`).

## 1. Declare the camera

- `camera list` shows the video devices with backend, index, name, USB id (`vvvv:pppp`) and path, and which
  registry aliases match them. It opens no camera.
- Declare the camera in `lab/resources.json` by identity, never by index (indices change when a camera is
  plugged in): `{"alias": "cam1", "kind": "camera", "resource": "usb:1d6c:0103"}`. A camera without a USB id
  (a virtual camera) uses `"resource": "name:<exact device name>"`. Two cameras of the same model need a
  `"match"` text that only one device path contains (for example the USB port part of the path).
- A missing camera is refused `camera-missing`, two matches `camera-ambiguous`: report it, never retry with
  another alias or an index.

## 2. Inspect

`camera inspect --camera cam1` records the negotiated format (width, height, fps, FourCC), tries resolutions
(`--resolutions 1280x720,1920x1080`) and reads the controls as the backend reports them. Values are in the
backend's own units (DirectShow exposure is a log2 seconds value such as -6); 0 or -1 can mean the camera lacks
the control. Use the supported resolutions for capture: inspect once before the first capture of a camera so
you know its largest supported size.

## 3. Capture

`camera capture --camera cam1 --frames 15 --interval 2 --resolution 1920x1080 --label "fixture A top"`
(device-read). `--warmup` (default 5) frames are read and dropped so exposure settles. For measurement work
lock the optics: `--focus <v>` and `--exposure <v>` (device-write) switch the automatic mode off, set the value,
read it back and restore the earlier values at the end.

Always pass `--resolution`. Without it a capture keeps the size the camera opens with, often 640x480, which is
too coarse to read silkscreen, part markings or jumpers. For a frame you will look at with `view_image` or
measure in, ask for the largest size `inspect` reported as supported (view_image keeps up to 2048 px on the long
side; 1920x1080 is a good default when inspect lists it). A calibration fixes the size: capture at the
resolution of the calibration you will apply. Say the resolution you used; if it read back differently
(`setting-unsupported`), retry with the next smaller supported size and say so.

Read the result:
- `status`: completed, incomplete (dropped reads, flagged frames, a setting the backend refused or read back
  differently), blocked (the camera could not be opened or gave no frame - another program may hold it),
  interrupted (Stop), error.
- each frame's `mean`, `sharpness` and `flags` (dark, bright, clipped, blurred); a flagged frame is not fit for
  measurement - say which and why (light, motion, focus).
- `physical`: `unchanged` (no setting changed), `confirmed` (restored and read back) or `unknown` (ask the
  user to unplug and reconnect the camera).

## 4. Watch lights (LEDs)

A still shows one instant; `camera watch` times the lights. To look at the board itself, capture one frame and
open it with `view_image` (vision models); to tell whether an LED blinks, use watch:

- `camera watch --camera cam1 --seconds 8` finds the spots that changed (blinking or switching LEDs) and names them
  `spot-1`... from left to right. A spot counts as a light when it changes by `--min-contrast` and reaches half
  brightness: a steady LED, or a dim one (for example under a short locked exposure), needs `--region`.
- With names from a still: `--region PWR=412,230,20,20 --region HB=470,231,20,20` (pixels of the frame, up to 16)
  measures exactly those, steady ones included. Use the frame size of the still (same `--resolution`).
- Watch does not need the large still size: without regions, a smaller `--resolution` (such as 1280x720 or
  640x480) usually keeps the frame rate, and so the fastest blink it resolves, higher.
- For stable levels lock the exposure (`--exposure <v>`, device-write, restored afterwards); a short exposure keeps
  a lit LED from blooming into its neighbours.

Read `regions`: `state` steady, changed (switched once - see its transition), blinking (`hz`, `dutyCycle`,
`periodJitter`), irregular (a pattern or activity flicker: read the `timelines` transitions in result.json for a
blink code), too-fast (`atLeastHz`: faster than the camera resolves) or unknown (too few frames). `color` is
approximate. `watch.maxBlinkHz` is half the measured frame rate: a faster blink can alias to a slower apparent
rate, and a PWM-dimmed LED looks steady. `frame-gaps` means the camera's timing stuttered. Open `overlay.png` with
`view_image` to tie spots to the board's silkscreen; say what is uncertain.

Frames may show people or the room: capture only what the user asked for and say where the frames are. Watch
writes no frame but its peak image and overlay.
