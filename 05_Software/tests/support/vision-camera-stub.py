"""Run the vision-camera helper with a scripted camera in place of cv2.VideoCapture (vision-camera plugin tests).

Usage: python vision-camera-stub.py <scenario> <frames-dir> <camera args...>

Only `devices.open_capture` is replaced; enumeration comes from the scripted cv2_enumerate_cameras on PYTHONPATH and
everything else is the helper's own code. Scenarios:
  hang        - two frames, then a read that never returns (the frame timeout path)
  dshow       - a camera like the DirectShow webcam of the bench: auto exposure and auto focus read -1 (absent),
                exposure and gain are set and read back
  crash       - calibration's corner detection raises, an error the helper does not expect
  leds        - a 320x240 bench scene at exactly 30 fps on a controlled clock (watch.clock), see `scene`
  leds-gap    - as leds, with the clock skipping 0.5 s once (after read 100)
  leds-stop   - as leds, creating VERA's stop file at read 60
  leds-budget - as leds, with watch's frame budget lowered to 40 frames
  leds-resize - as leds, with frames of half the size from read 100 on
  still       - the leds scene with every light steady
The scripted camera's calls go to stderr as JSON lines.
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

import cv2
import numpy as np

SCRIPTS = Path(__file__).resolve().parents[2] / "plugins" / "vision-camera" / "scripts"
sys.path.insert(0, str(SCRIPTS))
sys.dont_write_bytecode = True

from vision_camera import calibration, cli, devices, watch  # noqa: E402

scenario, folder, args = sys.argv[1], Path(sys.argv[2]), sys.argv[3:]
LEDS = scenario.startswith("leds") or scenario == "still"
FPS = 30
images = [] if LEDS else [cv2.imread(str(path)) for path in sorted(folder.glob("*.png"))]
clock = {"t": 0.0}


def log(**entry: object) -> None:
    print(json.dumps(entry), file=sys.stderr, flush=True)


def scene(n: int) -> np.ndarray:
    """Read n of the bench scene (n = 0 is the first read, warm-up included; t = n / 30 s):
    A (40, 60)  red, 2 Hz, on 4.5 of every 15 frames (duty 0.3)
    B (100, 60) green, steady on
    C (160, 60) white, 3 short (0.1 s on, 0.1 s off) and 1 long (0.6 s on, 0.6 s off): a 1.8 s cycle
    D (220, 60) blue, 12 Hz with duty 0.5 - faster than 30 fps resolves
    E (280, 60) yellow, off until read 65, then on
    H (100, 120) orange, a one-frame flash every 30 reads: 1 Hz with duty 1/30
    F a 64 x 60 rectangle (5 % of the frame) switching between dark and bright every second
    G a dim 6 x 6 patch at (250, 150) switching between levels 30 and 90 every 10 reads - not a light"""
    frame = np.full((240, 320, 3), 30, np.uint8)
    noise = np.random.default_rng(n).integers(-2, 3, frame.shape)
    frame = np.clip(frame.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    steady = scenario == "still"
    cycle = n % 54
    lights = [
        ((40, 60), (40, 40, 255), steady or (n % 15) < 4.5),
        ((100, 60), (60, 255, 60), True),
        ((160, 60), (255, 255, 255), steady or cycle < 3 or 6 <= cycle < 9 or 12 <= cycle < 15 or 18 <= cycle < 36),
        ((220, 60), (255, 80, 40), steady or (2 * n) % 5 < 2.5),
        ((280, 60), (40, 230, 240), steady or n >= 65),
        ((100, 120), (0, 140, 255), steady or n % 30 == 7),
    ]
    for centre, colour, on in lights:
        cv2.circle(frame, centre, 5, colour if on else (45, 45, 55), -1)
    bright = not steady and (n // FPS) % 2 == 1
    frame[150:210, 20:84] = 200 if bright else 40
    frame[147:153, 247:253] = 90 if not steady and (n // 10) % 2 else 30
    return frame


class Camera:
    def __init__(self) -> None:
        self.reads = 0
        height, width = (240, 320) if LEDS else images[0].shape[:2]
        self.values = {cv2.CAP_PROP_AUTO_EXPOSURE: -1.0, cv2.CAP_PROP_AUTOFOCUS: -1.0, cv2.CAP_PROP_EXPOSURE: -11.0,
                       cv2.CAP_PROP_GAIN: 50.0, cv2.CAP_PROP_FOCUS: -1.0, cv2.CAP_PROP_BRIGHTNESS: 128.0,
                       cv2.CAP_PROP_AUTO_WB: 1.0, cv2.CAP_PROP_FPS: float(FPS),
                       cv2.CAP_PROP_FRAME_WIDTH: float(width), cv2.CAP_PROP_FRAME_HEIGHT: float(height)}

    def isOpened(self) -> bool:  # noqa: N802 - OpenCV's name
        return True

    def getBackendName(self) -> str:  # noqa: N802
        return "STUB"

    def read(self):  # noqa: ANN201
        self.reads += 1
        log(call="read", n=self.reads)
        if scenario == "hang" and self.reads > 2:
            time.sleep(60)
        if not LEDS:
            return True, images[(self.reads - 1) % len(images)].copy()
        n = self.reads - 1
        clock["t"] = n / FPS + (0.5 if scenario == "leds-gap" and n > 100 else 0.0)
        if scenario == "leds-stop" and n == 60:
            (Path(os.environ["VERA_RUN_CONTROL"]) / "stop").write_text("", encoding="utf-8")
        if scenario == "leds-resize" and n >= 100:
            return True, cv2.resize(scene(n), (160, 120))
        return True, scene(n)

    def get(self, prop: int) -> float:
        return self.values.get(prop, 0.0)

    def set(self, prop: int, value: float) -> bool:
        log(call="set", prop=prop, value=value)
        if self.values.get(prop) == -1.0 and prop in (cv2.CAP_PROP_AUTO_EXPOSURE, cv2.CAP_PROP_AUTOFOCUS):
            return False
        self.values[prop] = float(value)
        return True

    def release(self) -> None:
        log(call="release")


devices.open_capture = lambda device: Camera()
if LEDS:
    watch.clock = lambda: clock["t"]
if scenario == "leds-budget":
    watch.FRAME_BUDGET = 40 * 320 * 240
if scenario == "crash":
    def broken(image, cols, rows):  # noqa: ANN001, ANN202
        raise RuntimeError("detector failed")

    calibration.detect = broken
code = cli.main(args)
sys.stdout.flush()
sys.stderr.flush()
# A read may still hang in its daemon thread: leave without waiting for it, as camera_tool.py does.
os._exit(code)
