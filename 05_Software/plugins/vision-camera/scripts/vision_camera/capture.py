"""The live operations: inspect, capture and the cleanup release (spec REQ-DATA-2be517ef sections 3-5).

A camera is opened only after its alias resolved to exactly one device. Every read waits at most --frame-timeout; a
capture reads at most the warm-up and the requested frames (and three failed reads in a row end it). Controls a
capture changes are read before, set, read back and restored to the earlier value at the end, on Stop and on errors.
Frames go only to the run folder as lossless PNG.
"""

from __future__ import annotations

import argparse
import math
import threading
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import devices, quality, registry, report
from .errors import Problem, Refused
from .lifecycle import Lifecycle
from .result import Result, emit, sha256_bytes

CONTROLS = {
    "autoExposure": cv2.CAP_PROP_AUTO_EXPOSURE,
    "exposure": cv2.CAP_PROP_EXPOSURE,
    "gain": cv2.CAP_PROP_GAIN,
    "brightness": cv2.CAP_PROP_BRIGHTNESS,
    "autoFocus": cv2.CAP_PROP_AUTOFOCUS,
    "focus": cv2.CAP_PROP_FOCUS,
    "autoWhiteBalance": cv2.CAP_PROP_AUTO_WB,
}
# The value each backend takes for manual and automatic exposure (OpenCV's own conventions); auto focus is 0 or 1.
EXPOSURE_MODE = {"msmf": (0.0, 1.0), "dshow": (0.25, 0.75), "v4l2": (1.0, 3.0), "images": (0.0, 1.0)}
FOCUS_MODE = (0.0, 1.0)
# DirectShow and Video4Linux2 read -1 for a property the camera does not expose: such an automatic mode is absent.
ABSENT = -1.0
# Larger sizes only on request: a UVC webcam left in its largest mode at close stopped opening until replugged.
DEFAULT_RESOLUTIONS = [(640, 480), (1280, 720), (1920, 1080)]
FAILED_IN_A_ROW = 3
RELEASE_WAIT = 15.0


def _close(value: float, wanted: float) -> bool:
    return math.isclose(value, wanted, rel_tol=1e-3, abs_tol=1e-3)


def fourcc(value: float) -> str | None:
    code = int(value)
    if code <= 0:
        return None
    text = "".join(chr((code >> (8 * i)) & 0xFF) for i in range(4))
    return text if text.isprintable() else None


class Reader:
    """Frame reads bounded by a timeout: a driver that stops answering never hangs the run."""

    def __init__(self, capture: Any, timeout: float) -> None:
        self.capture = capture
        self.timeout = timeout
        self.hung = False  # a read did not return within the timeout
        self.stuck = False  # the camera did not close within RELEASE_WAIT
        self.reads = 0

    def read(self) -> tuple[str, np.ndarray | None]:
        box: dict[str, Any] = {}

        def work() -> None:
            try:
                box["value"] = self.capture.read()
            except cv2.error as error:  # a driver error ends this read only
                box["error"] = error

        self.reads += 1
        thread = threading.Thread(target=work, daemon=True)
        thread.start()
        thread.join(self.timeout)
        if thread.is_alive():
            self.hung = True
            return "timeout", None
        ok, frame = box.get("value", (False, None))
        if not ok or frame is None or frame.size == 0:
            return "failed", None
        return "ok", frame

    def restore_size(self, size: tuple[int, int] | None) -> None:
        """Switch the camera back to the size it opened with before it is closed (never while a read hangs)."""
        if self.hung or size is None:
            return
        try:
            if [int(self.capture.get(cv2.CAP_PROP_FRAME_WIDTH)), int(self.capture.get(cv2.CAP_PROP_FRAME_HEIGHT))] != list(size):
                self.capture.set(cv2.CAP_PROP_FRAME_WIDTH, size[0])
                self.capture.set(cv2.CAP_PROP_FRAME_HEIGHT, size[1])
        except Exception:  # noqa: BLE001 - closing matters more than the size
            pass

    def release(self) -> None:
        """Close the camera, unless a read still hangs in the driver (closing would hang too)."""
        if self.hung:
            return
        done = threading.Event()

        def work() -> None:
            self.capture.release()
            done.set()

        threading.Thread(target=work, daemon=True).start()
        # A DirectShow graph can take seconds to stop; a process that exits during the teardown can leave the camera's
        # driver unusable until it is plugged in again.
        if not done.wait(RELEASE_WAIT):
            self.stuck = True


def resolve(alias: str, backend: str | None) -> tuple[registry.Camera, devices.Device, str, str]:
    """The declared camera, its one matching device, the backend name and the registry hash; refusals before any
    device is opened."""
    camera, digest = registry.read(alias)
    name = devices.backend_name(backend)
    device = devices.select(camera, devices.enumerate_devices(name))
    return camera, device, name, digest


def camera_document(camera: registry.Camera, device: devices.Device) -> dict[str, Any]:
    return {"alias": camera.alias, "resource": camera.resource, "match": camera.match, **device.describe()}


def negotiated(capture: Any) -> dict[str, Any]:
    return {"width": int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)), "height": int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT)),
            "fps": round(float(capture.get(cv2.CAP_PROP_FPS)), 3), "fourcc": fourcc(capture.get(cv2.CAP_PROP_FOURCC)),
            "api": capture.getBackendName()}


def controls(capture: Any) -> dict[str, float]:
    return {name: float(capture.get(prop)) for name, prop in CONTROLS.items()}


def _start(result: Result, args: argparse.Namespace, cwd: Path, spelled: Path, operation: str
           ) -> tuple[registry.Camera, devices.Device, str]:
    """Resolve the camera (refusals first), then create the run folder; `operation` names the run in errors."""
    camera, device, backend, digest = resolve(args.camera, args.backend)
    result.create_folder(cwd, spelled, args.results_dir)
    result.engines(opencv=cv2.__version__, numpy=np.__version__)
    result["camera"] = camera_document(camera, device)
    result["inputs"] = {"registry": {"path": "lab/resources.json", "sha256": digest}, "backend": backend}
    return camera, device, backend


def inspect(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    result = Result("inspect", args.run_id)
    camera, device, _ = _start(result, args, cwd, spelled, "inspect")
    sizes = args.resolutions or DEFAULT_RESOLUTIONS
    capture = devices.open_capture(device)
    if capture is None:
        result.problem("camera-unavailable", f"{camera.alias} could not be opened. {devices.access_hint(device)}",
                       "blocked")
        return result.finish(report.inspect)
    reader = Reader(capture, args.frame_timeout)
    opened: tuple[int, int] | None = None
    try:
        result["stream"] = negotiated(capture)
        opened = (result["stream"]["width"], result["stream"]["height"])
        state, frame = reader.read()
        if frame is None:
            result.problem("camera-unavailable", f"{camera.alias} opened but gave no frame ({state}). "
                                                 f"{devices.access_hint(device)}", "blocked")
            return result.finish(report.inspect)
        result["stream"]["frame"] = [int(frame.shape[1]), int(frame.shape[0])]
        result["controls"] = controls(capture)
        result.note("controls-as-reported", "Control values are as the backend reports them, in its own units; a "
                                            "backend reports 0 or -1 for a control the camera lacks.")
        tried = []
        for width, height in sizes:
            if reader.hung:
                break
            accepted = bool(capture.set(cv2.CAP_PROP_FRAME_WIDTH, width)) & bool(
                capture.set(cv2.CAP_PROP_FRAME_HEIGHT, height))
            readback = [int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)), int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))]
            state, frame = reader.read()
            shape = [int(frame.shape[1]), int(frame.shape[0])] if frame is not None else None
            tried.append({"requested": [width, height], "accepted": accepted, "readback": readback, "frame": shape,
                          "supported": readback == [width, height] and shape == [width, height]})
        result["resolutions"] = tried
        if reader.hung:
            result.problem("frame-timeout", f"{camera.alias} stopped answering within {args.frame_timeout} s.",
                           "incomplete")
    finally:
        reader.restore_size(opened)
        reader.release()
    return result.finish(report.inspect)


def _apply(capture: Any, backend: str, requested: dict[str, float], result: Result, before: dict[str, float]) -> None:
    """Set the manual controls. `before` receives the earlier value of every control this run may touch, read before the
    first change, so a failure part-way still restores them. An automatic mode the camera reports as absent is left
    alone and noted; only the value is set."""
    manual, _ = EXPOSURE_MODE.get(backend, EXPOSURE_MODE["msmf"])
    plan: list[tuple[str, float]] = []
    if "exposure" in requested:
        plan += [("autoExposure", manual), ("exposure", requested["exposure"])]
    if "gain" in requested:
        plan.append(("gain", requested["gain"]))
    if "focus" in requested:
        plan += [("autoFocus", FOCUS_MODE[0]), ("focus", requested["focus"])]
    readings = {name: float(capture.get(CONTROLS[name])) for name, _ in plan}
    for name, value in readings.items():
        if name.startswith("auto") and value == ABSENT:
            result.note("auto-mode-absent", f"The camera reports no {name} control on the {backend} backend; only the "
                                            "value was set.")
    plan = [(name, value) for name, value in plan if not (name.startswith("auto") and readings[name] == ABSENT)]
    before.update({name: readings[name] for name, _ in plan})
    readback: dict[str, float] = {}
    for name, value in plan:
        accepted = bool(capture.set(CONTROLS[name], value))
        readback[name] = float(capture.get(CONTROLS[name]))
        if not accepted:
            result.problem("setting-unsupported", f"The {backend} backend refused {name} {value:g}.", "incomplete")
        elif not _close(readback[name], value):
            result.problem("setting-unsupported", f"{name} {value:g} read back as {readback[name]:g} on the {backend} "
                                                  "backend.", "incomplete")
    result["settings"]["readback"] = readback


def _restore(capture: Any, before: dict[str, float]) -> tuple[dict[str, float], bool]:
    """Set every touched control back (values first, modes last); True when all read back their earlier value. A driver
    error on one control leaves it unconfirmed and goes on with the others."""
    restored: dict[str, float] = {}
    confirmed = True
    for name in sorted(before, key=lambda name: name.startswith("auto")):
        try:
            capture.set(CONTROLS[name], before[name])
            restored[name] = float(capture.get(CONTROLS[name]))
            confirmed = confirmed and _close(restored[name], before[name])
        except Exception:  # noqa: BLE001 - the restore must reach every control and the release
            confirmed = False
    return restored, confirmed


def configure(handle: Any, args: argparse.Namespace, backend: str, requested: dict[str, float], result: Result,
              before: dict[str, float], life: Lifecycle) -> None:
    """The resolution and manual settings of a capture or watch, then the negotiated stream; `before` receives the
    earlier value of each control so close() can restore it."""
    if args.resolution:
        width, height = args.resolution
        handle.set(cv2.CAP_PROP_FRAME_WIDTH, width)
        handle.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
    if requested:
        life.report("configuring", "unknown")
        _apply(handle, backend, requested, result, before)
    result["stream"] = negotiated(handle)
    if args.resolution and [result["stream"]["width"], result["stream"]["height"]] != list(args.resolution):
        result.problem("setting-unsupported", f"The resolution {args.resolution[0]}x{args.resolution[1]} read back "
                                              f"as {result['stream']['width']}x{result['stream']['height']}.",
                       "incomplete")


def close(handle: Any, reader: Reader, life: Lifecycle, result: Result, requested: dict[str, float],
          before: dict[str, float], opened: tuple[int, int] | None) -> None:
    """End of a capture or watch on every path: restore the changed controls, the size the camera opened with (when
    `opened` is given) and close it; records settings.restored, physical and reads."""
    life.report("restoring")
    physical = "unchanged"
    if requested:
        # A run that asked for a manual setting changed the camera unless every touched control reads back.
        physical = "unknown"
        if before and not reader.hung:
            restored, confirmed = _restore(handle, before)
            result["settings"]["restored"] = restored
            physical = "confirmed" if confirmed else "unknown"
        if physical == "unknown":
            result.problem("restore-unconfirmed", "A changed control was not read back at its earlier value; the "
                                                  "camera may keep the manual setting until it is unplugged.")
    reader.restore_size(opened)
    reader.release()
    if reader.hung or reader.stuck:
        if requested:
            physical = "unknown"
        result.problem("release-unconfirmed", "The camera was not closed: a read hung, or closing took longer than "
                                              f"{RELEASE_WAIT:g} s; unplug and reconnect it if another program cannot "
                                              "open it.")
    life.report("released", physical)
    result["physical"] = physical
    result["reads"] = reader.reads


def capture(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    result = Result("capture", args.run_id)
    camera, device, _ = _start(result, args, cwd, spelled, "capture")
    backend = devices.NAMES.get(device.backend, "msmf")
    requested = {name: value for name, value in (("exposure", args.exposure), ("gain", args.gain),
                                                 ("focus", args.focus)) if value is not None}
    result["settings"] = {"requested": dict(requested, **({"resolution": list(args.resolution)} if args.resolution
                                                           else {})), "before": {}, "readback": {}, "restored": {}}
    result["label"] = args.label
    result["limits"] = {"frames": args.frames, "warmup": args.warmup, "interval": args.interval,
                        "frameTimeout": args.frame_timeout}
    frames: list[dict[str, Any]] = []
    result["frames"] = frames
    result["dropped"] = 0
    life = Lifecycle()
    life.report("opening")
    handle = devices.open_capture(device)
    if handle is None:
        result.problem("camera-unavailable", f"{camera.alias} could not be opened. {devices.access_hint(device)}",
                       "blocked")
        life.report("released")
        return result.finish(report.capture)
    reader = Reader(handle, args.frame_timeout)
    before: dict[str, float] = {}
    result["settings"]["before"] = before
    opened = (int(handle.get(cv2.CAP_PROP_FRAME_WIDTH)), int(handle.get(cv2.CAP_PROP_FRAME_HEIGHT)))
    try:
        configure(handle, args, backend, requested, result, before, life)
        life.report("capturing")
        for _ in range(args.warmup):
            if life.stop_requested() or reader.read()[0] == "timeout":
                break
        first: float | None = None
        failed = 0
        while len(frames) < args.frames and not reader.hung and not life.stop_requested():
            if frames and args.interval > 0 and life.wait(args.interval):
                break
            state, frame = reader.read()
            if frame is None:
                result["dropped"] += 1
                failed += 1
                if state == "timeout" or failed >= FAILED_IN_A_ROW:
                    break
                continue
            failed = 0
            moment = time.monotonic()
            first = moment if first is None else first
            ok, encoded = cv2.imencode(".png", frame)
            if not ok:
                raise Problem("write", "A frame could not be encoded as PNG.")
            data = encoded.tobytes()
            name = f"frames/frame-{len(frames) + 1:04d}.png"
            result.write_bytes(name, data)
            frames.append({"file": name, "sha256": sha256_bytes(data), "index": len(frames) + 1,
                           "t": round(moment - first, 4), "width": int(frame.shape[1]), "height": int(frame.shape[0]),
                           **quality.measure(frame)})
        quality.flag_blur(frames)
    except Problem as problem:
        result.fail(problem)
    except Exception as error:  # noqa: BLE001 - any failure still restores the camera and keeps the frames
        result.problem("error", f"{type(error).__name__}: {error}", "error")
    finally:
        close(handle, reader, life, result, requested, before, opened if args.resolution else None)
    _judge(result, frames, args, reader, life, camera)
    return result.finish(report.capture)


def _judge(result: Result, frames: list[dict[str, Any]], args: argparse.Namespace, reader: Reader, life: Lifecycle,
           camera: registry.Camera) -> None:
    if result["status"] == "error":
        return
    flagged = [frame["file"] for frame in frames if frame["flags"]]
    if flagged:
        result.problem("frame-quality", f"{len(flagged)} frame(s) are dark, bright, clipped or blurred: "
                                        f"{', '.join(flagged[:6])}.", "incomplete")
    if result["dropped"]:
        result.problem("frames-dropped", f"{result['dropped']} frame read(s) failed.", "incomplete")
    if life.stopped:
        result.problem("stopped", f"Stopped by VERA after {len(frames)} of {args.frames} frames; the saved frames "
                                  "are kept.", "interrupted")
    elif len(frames) < args.frames:
        if reader.hung:
            code, how = "frame-timeout", f"answered no read within {args.frame_timeout:g} s"
        else:
            code, how = "frames-missing", f"failed {FAILED_IN_A_ROW} reads in a row"
        if not frames:
            result.problem("camera-unavailable", f"{camera.alias} gave no frame: it {how}.", "blocked")
        else:
            result.problem(code, f"{camera.alias} {how} after {len(frames)} of {args.frames} frames; the saved frames "
                                 "are kept.", "incomplete")


def release(args: argparse.Namespace) -> int:
    """VERA's cleanup: automatic exposure and focus back on, read back, camera closed; nothing written."""
    life = Lifecycle()
    life.report("opening")
    document: dict[str, Any] = {"format": 1, "kind": "camera-release", "status": "completed", "problems": []}
    try:
        camera, device, _, _ = resolve(args.camera, args.backend)
    except Refused as error:
        life.report("released", "unknown")
        document.update(status="blocked", physical="unknown", problems=[{"code": error.code, "message": error.message}])
        emit(document)
        return 2
    document["camera"] = camera_document(camera, device)
    handle = devices.open_capture(device)
    if handle is None:
        life.report("released", "unknown")
        document.update(status="blocked", physical="unknown", problems=[
            {"code": "camera-unavailable", "message": f"{camera.alias} could not be opened. {devices.access_hint(device)}"}])
        emit(document)
        return 2
    life.report("restoring", "unknown")
    automatic = {"autoExposure": EXPOSURE_MODE.get(devices.NAMES.get(device.backend, "msmf"), EXPOSURE_MODE["msmf"])[1],
                 "autoFocus": FOCUS_MODE[1]}
    readback: dict[str, float] = {}
    absent: list[str] = []
    try:
        for name, value in automatic.items():
            if float(handle.get(CONTROLS[name])) == ABSENT:
                absent.append(name)
                continue
            handle.set(CONTROLS[name], value)
            readback[name] = float(handle.get(CONTROLS[name]))
    except Exception as error:  # noqa: BLE001 - the cleanup reports, it never ends in a traceback
        document["problems"].append({"code": "error", "message": f"{type(error).__name__}: {error}"[:400]})
    finally:
        try:
            handle.release()
        except Exception:  # noqa: BLE001
            pass
    confirmed = bool(readback) and not document["problems"] and all(
        _close(readback[name], automatic[name]) for name in readback)
    physical = "confirmed" if confirmed else "unknown"
    life.report("released", physical)
    document.update(readback=readback, absent=absent, physical=physical)
    if document["problems"]:
        document["status"] = "error"
        emit(document)
        return 4
    if not confirmed:
        document["status"] = "incomplete"
        document["problems"].append({"code": "restore-unconfirmed", "message": "No automatic exposure or focus mode read "
                                     "back on (or the camera reports none); unplug the camera to reset it."})
    emit(document)
    return 0 if confirmed else 3
