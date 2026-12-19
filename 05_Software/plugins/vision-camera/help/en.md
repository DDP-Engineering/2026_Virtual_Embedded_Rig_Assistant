# Camera capture and calibration

This plugin lets the agent use a USB camera on the bench: list the cameras, inspect one, capture a bounded set of lossless PNG frames, watch a board's LEDs for a few seconds (steady, blinking with its rate and duty, a blink pattern), print a chessboard target at exact scale, calibrate the camera and check the calibration on views it has not seen. Each frame carries the camera's identity, the settings read back and a quality check (dark, bright, clipped or blurred). A calibration is applied only to images of the same camera, resolution and focus. Results go to `vision-results/`.

## What it needs

- **camera**, a Python script with OpenCV that VERA installs itself with **Install dependencies**.
- **A USB camera** (UVC). On Windows the plugin uses DirectShow. On Linux it uses Video4Linux2; WSL has no camera driver.
- **The bench registry** `lab/resources.json` in the workbench (required), which declares the camera by its USB id, for example `{"alias": "cam1", "kind": "camera", "resource": "usb:1d6c:0103"}`. `camera list` shows the ids. The plugin page's **Configuration** section shows whether the file is present and valid.
- A printer and a caliper for the calibration target.

## How to use it

The agent uses the `camera-capture` and `camera-calibration` skills.

- "List the cameras and declare the USB webcam as cam1."
- "Inspect cam1 and tell me which resolutions it supports."
- "Capture 5 frames of the board at 1920x1080 with the focus locked."
- "Watch the board for 8 seconds: which LEDs blink, and how fast?"
- "Make a 9x6 chessboard target with 20 mm squares for A4."
- "Calibrate cam1 from that capture and validate it on the second capture."
- "Undistort the images of capture X with that calibration."

## Risk and approvals

- **Safe** (runs without asking): the target, calibration, validation and undistortion, which only read images in the workbench.
- **Device read** (asks in **Ask** mode, runs on its own in **Auto-edit**): listing the cameras, inspecting one, and a capture or watch with the camera's automatic settings. Frames may show people or the room.
- **Device write** (asks in **Ask** and **Auto-edit**): a capture or watch that sets exposure, gain or focus (the earlier values are restored and read back), and VERA's cleanup after an interrupted capture.

A camera is never chosen by index: a missing or ambiguous camera is refused. Nothing streams or uploads.

## Limits

- Windows x64 and Linux x64; live capture is proven on Windows with a USB webcam, not yet on a native Linux host.
- A camera often opens at 640x480. The agent asks for the largest supported resolution for frames it looks at; you can name one, such as "at 1920x1080".
- A capture holds at most 200 frames; images of at most 40 megapixels. A watch lasts at most 60 seconds and measures up to 16 lights.
- A watch resolves blinks up to half the camera's frame rate (about 15 Hz on a 30 fps webcam); faster or PWM-dimmed LEDs are reported as too fast or steady.
- Control values are as the camera's driver reports them, in its own units.
- The calibration covers one camera, resolution and focus. Validation checks the camera model and the distortion correction on a plane; it cannot check absolute size without a reference.
- Not provided: live preview, video recording, stereo or depth, and inspection or measurement of parts.
