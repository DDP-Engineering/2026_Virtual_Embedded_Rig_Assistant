from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .errors import Refused
from .registry import Camera

CAP_V4L2 = 200
CAP_DSHOW = 700
CAP_MSMF = 1400
CAP_IMAGES = 2000
BACKENDS = {"msmf": CAP_MSMF, "dshow": CAP_DSHOW, "v4l2": CAP_V4L2}
NAMES = {CAP_V4L2: "v4l2", CAP_DSHOW: "dshow", CAP_MSMF: "msmf", CAP_IMAGES: "images"}
BY_INDEX = (CAP_MSMF, CAP_DSHOW)


@dataclass(frozen=True)
class Device:
    index: int
    name: str
    vid: int | None
    pid: int | None
    path: str
    backend: int

    def usb(self) -> str | None:
        return f"{self.vid:04x}:{self.pid:04x}" if self.vid is not None and self.pid is not None else None

    def describe(self) -> dict[str, Any]:
        return {"backend": NAMES.get(self.backend, str(self.backend)), "index": self.index, "name": self.name,
                "usb": self.usb(), "path": self.path}


def backend_name(requested: str | None) -> str:
    if requested in (None, "auto"):
        return "dshow" if sys.platform == "win32" else "v4l2"
    if requested not in BACKENDS:
        raise Refused("request", f"--backend {requested[:20]!r} is not auto, msmf, dshow or v4l2.")
    if (requested == "v4l2") != (sys.platform != "win32"):
        raise Refused("request", f"--backend {requested} is not available on this operating system.")
    if requested == "msmf" and not built_with(CAP_MSMF):
        raise Refused("backend-unavailable", "This OpenCV build has no Media Foundation backend; use --backend dshow "
                                             "(the default).")
    return requested


def built_with(api: int) -> bool:
    import cv2

    return bool(cv2.videoio_registry.hasBackend(api))


def enumerate_devices(backend: str) -> list[Device]:
    try:
        from cv2_enumerate_cameras import enumerate_cameras
    except ImportError as error:
        raise Refused("tools", f"cv2_enumerate_cameras cannot be imported: {error}. Install the plugin's program.") from error
    devices = []
    for info in enumerate_cameras(BACKENDS[backend]):
        vid, pid = getattr(info, "vid", None), getattr(info, "pid", None)
        devices.append(Device(int(info.index), str(info.name or ""), int(vid) if vid else None,
                              int(pid) if pid else None, str(info.path or ""), int(info.backend)))
    return devices


def matches(camera: Camera, device: Device) -> bool:
    if camera.name is not None:
        identity = device.name == camera.name
    else:
        identity = device.vid == camera.vid and device.pid == camera.pid
    return identity and (camera.match is None or camera.match.casefold() in device.path.casefold())


def select(camera: Camera, devices: list[Device]) -> Device:
    found = [device for device in devices if matches(camera, device)]
    if not found:
        listed = ", ".join(f"{d.name or '?'} ({d.usb() or 'no USB id'})" for d in devices[:8]) or "none"
        raise Refused("camera-missing", f"No connected camera matches {camera.alias} ({camera.describe()}); "
                                        f"connected: {listed}. The camera is never chosen by index.")
    if len(found) > 1:
        paths = "; ".join(device.path for device in found[:8])
        raise Refused("camera-ambiguous", f"{len(found)} cameras match {camera.alias} ({camera.describe()}): {paths}. "
                                          "Add a match text to its lab/resources.json entry that only one path contains.")
    return found[0]


def wsl() -> bool:
    try:
        return "microsoft" in Path("/proc/version").read_text(encoding="utf-8", errors="replace").lower()
    except OSError:
        return False


def empty_note() -> str | None:
    if sys.platform != "win32" and wsl():
        return ("This is WSL: its kernel has no UVC (uvcvideo) driver, so no USB camera appears here even when attached "
                "with usbipd. Capture on Windows or on a native Linux host.")
    if sys.platform != "win32" and not any(Path("/dev").glob("video*")):
        return "No /dev/video* device exists: no camera is connected or its driver is not loaded."
    return None


def open_capture(device: Device) -> Any:
    import cv2

    if device.backend in BY_INDEX:
        capture = cv2.VideoCapture(device.index, device.backend)
    else:
        capture = cv2.VideoCapture(device.path, device.backend)
    if not capture.isOpened():
        capture.release()
        return None
    return capture


def access_hint(device: Device) -> str:
    if device.backend == CAP_V4L2 and device.path.startswith("/dev/") and not os.access(device.path, os.R_OK):
        return f"{device.path} is not readable by this user; add the user to the video group."
    return ("Another program may hold the camera, the operating system's camera privacy setting may block desktop apps, or "
            "the camera's driver stopped answering (unplug and reconnect the camera).")
