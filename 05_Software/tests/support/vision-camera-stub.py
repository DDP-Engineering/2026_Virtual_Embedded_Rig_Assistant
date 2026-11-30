"""Run the vision-camera helper with a scripted camera in place of cv2.VideoCapture (vision-camera plugin tests).

Usage: python vision-camera-stub.py <scenario> <frames-dir> <camera args...>

Only `devices.open_capture` is replaced; enumeration comes from the scripted cv2_enumerate_cameras on PYTHONPATH and
everything else is the helper's own code. Scenarios:
  hang        - two frames, then a read that never returns (the frame timeout path)
  dshow       - a camera like the DirectShow webcam of the bench: auto exposure and auto focus read -1 (absent),
                exposure and gain are set and read back
  crash       - calibration's corner detection raises, an error the helper does not expect
The scripted camera's calls go to stderr as JSON lines.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import cv2

SCRIPTS = Path(__file__).resolve().parents[2] / "plugins" / "vision-camera" / "scripts"
sys.path.insert(0, str(SCRIPTS))
sys.dont_write_bytecode = True

from vision_camera import calibration, cli, devices  # noqa: E402

scenario, folder, args = sys.argv[1], Path(sys.argv[2]), sys.argv[3:]
images = [cv2.imread(str(path)) for path in sorted(folder.glob("*.png"))]


def log(**entry: object) -> None:
    print(json.dumps(entry), file=sys.stderr, flush=True)


class Camera:
    def __init__(self) -> None:
        self.reads = 0
        self.values = {cv2.CAP_PROP_AUTO_EXPOSURE: -1.0, cv2.CAP_PROP_AUTOFOCUS: -1.0, cv2.CAP_PROP_EXPOSURE: -11.0,
                       cv2.CAP_PROP_GAIN: 50.0, cv2.CAP_PROP_FOCUS: -1.0, cv2.CAP_PROP_BRIGHTNESS: 128.0,
                       cv2.CAP_PROP_AUTO_WB: 1.0, cv2.CAP_PROP_FPS: 30.0,
                       cv2.CAP_PROP_FRAME_WIDTH: float(images[0].shape[1]),
                       cv2.CAP_PROP_FRAME_HEIGHT: float(images[0].shape[0])}

    def isOpened(self) -> bool:  # noqa: N802 - OpenCV's name
        return True

    def getBackendName(self) -> str:  # noqa: N802
        return "STUB"

    def read(self):  # noqa: ANN201
        self.reads += 1
        log(call="read", n=self.reads)
        if scenario == "hang" and self.reads > 2:
            time.sleep(60)
        return True, images[(self.reads - 1) % len(images)].copy()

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
if scenario == "crash":
    def broken(image, cols, rows):  # noqa: ANN001, ANN202
        raise RuntimeError("detector failed")

    calibration.detect = broken
code = cli.main(args)
sys.stdout.flush()
sys.stderr.flush()
# A read may still hang in its daemon thread: leave without waiting for it, as camera_tool.py does.
import os  # noqa: E402

os._exit(code)
