---
name: camera-capture
description: Declare a bench camera, inspect it and capture a bounded set of identified frames with the vision-camera plugin - camera identity by USB id (never by index), resolutions and controls, manual exposure or focus with readback and restore, and frames flagged dark, bright, clipped or blurred. Use when the user wants to take pictures of a board, fixture or part with a USB camera, or check what a camera supports.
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
the control. Use the supported resolutions for capture.

## 3. Capture

`camera capture --camera cam1 --frames 15 --interval 2 --resolution 1920x1080 --label "fixture A top"`
(device-read). `--warmup` (default 5) frames are read and dropped so exposure settles. For measurement work
lock the optics: `--focus <v>` and `--exposure <v>` (device-write) switch the automatic mode off, set the value,
read it back and restore the earlier values at the end.

Read the result:
- `status`: completed, incomplete (dropped reads, flagged frames, a setting the backend refused or read back
  differently), blocked (the camera could not be opened or gave no frame - another program may hold it),
  interrupted (Stop), error.
- each frame's `mean`, `sharpness` and `flags` (dark, bright, clipped, blurred); a flagged frame is not fit for
  measurement - say which and why (light, motion, focus).
- `physical`: `unchanged` (no setting changed), `confirmed` (restored and read back) or `unknown` (ask the
  user to unplug and reconnect the camera).

Frames may show people or the room: capture only what the user asked for and say where the frames are.
