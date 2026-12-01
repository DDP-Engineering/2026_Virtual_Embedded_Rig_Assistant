"""Scripted stand-in for cv2_enumerate_cameras (vision-camera plugin tests).

Only the operating system's device list is scripted: $FAKE_CAMERAS names a JSON file `[{index, name, vid, pid,
path, backend}]`. A device of backend "images" (OpenCV's CAP_IMAGES, 2000) has a printf pattern of image files as its
path, so the helper opens it through OpenCV's real image-sequence reader; a pattern whose files do not exist cannot be
opened. Each call is appended to $FAKE_CAMERAS_LOG when set.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass

BACKENDS = {"images": 2000, "msmf": 1400, "dshow": 700, "v4l2": 200}


@dataclass
class CameraInfo:
    index: int
    name: str
    path: str
    vid: int | None
    pid: int | None
    backend: int


def enumerate_cameras(apiPreference: int = 0) -> list[CameraInfo]:  # noqa: N803 - the real package's name
    log = os.environ.get("FAKE_CAMERAS_LOG")
    if log:
        with open(log, "a", encoding="utf-8") as handle:
            handle.write(json.dumps({"call": "enumerate_cameras", "api": apiPreference}) + "\n")
    with open(os.environ["FAKE_CAMERAS"], encoding="utf-8") as handle:
        devices = json.load(handle)
    return [CameraInfo(int(device["index"]), device["name"], device["path"],
                       int(device["vid"], 16) if device.get("vid") else None,
                       int(device["pid"], 16) if device.get("pid") else None,
                       BACKENDS[device.get("backend", "images")]) for device in devices]
