"""camera: the operations of the vision-camera plugin (spec REQ-DATA-2be517ef section 3).

OpenCV and the enumeration package are imported only by the operations that need them, so --help, --version and
refusals of the command line work without them.
"""

from __future__ import annotations

import argparse
import json
import math
import platform
import re
import sys
from pathlib import Path
from typing import Any

from . import VERSION
from .errors import Problem, Refused
from .result import emit, host_platform, refusal
from .workspace import entered_directory

USAGE = """camera <operation> [options]

  list [--backend auto|msmf|dshow|v4l2]          connected video devices and the registry aliases they match
  inspect --camera <alias> [--resolutions WxH,...] [--frame-timeout <s>]
                                                 negotiated format, resolutions tried, controls as reported
  capture --camera <alias> --frames <1-200> [--interval <s>] [--resolution WxH] [--warmup <0-100>]
          [--exposure <v>] [--gain <v>] [--focus <v>] [--frame-timeout <s>] [--label <text>]
                                                 bounded capture to lossless PNG frames with metadata
  watch --camera <alias> [--seconds <1-60>] [--region NAME=X,Y,W,H ...] [--min-contrast <5-200>]
        [--resolution WxH] [--warmup <0-100>] [--exposure <v>] [--gain <v>] [--focus <v>] [--frame-timeout <s>]
        [--label <text>]                         lights over time: steady, changed, blinking (Hz, duty), irregular
                                                 (transitions) or too fast; no --region finds the changing spots
  release --camera <alias>                       VERA's cleanup: automatic exposure and focus back on, read back
  target --chessboard CxR --square-mm <s> [--margin-mm <m>] [--page a4|a3|letter|fit]
                                                 exact-scale chessboard SVG to print
  calibrate --images <dir> --chessboard CxR --square-mm <s> [--model standard|rational] [--min-views <n>]
            [--max-rms <px>] [--min-coverage <0-1>] [--exclude <file>,...]
  validate --calibration <file> --images <dir> --chessboard CxR --square-mm <s> [--tolerance-mm <t>]
           [--tolerance-px <px>] [--max-rms <px>]
  undistort --calibration <file> --images <dir> [--alpha <0-1>]
  common: [--backend ...] for camera operations; [--results-dir <dir>] [--run-id <id>] for operations that write

--camera names a camera of lab/resources.json (kind camera, resource usb:VVVV:PPPP or name:<device name>); it is
never replaced by a device index. --images is a capture run folder (hash-checked) or a folder of images.
Exit codes: 0 completed (validate: pass), 1 validate fail, 2 refused or blocked, 3 incomplete or unknown, 4 error,
5 interrupted."""

OPERATIONS = ("list", "inspect", "capture", "watch", "release", "target", "calibrate", "validate", "undistort")
SIZE = re.compile(r"(\d{2,5})x(\d{2,5})")
REGION = re.compile(r"([A-Za-z0-9._-]{1,32})=(\d{1,5}),(\d{1,5}),(\d{1,5}),(\d{1,5})")
MAX_REGIONS = 16


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused("request", message)


def _size(text: str) -> tuple[int, int]:
    found = SIZE.fullmatch(text)
    if not found or not (16 <= int(found.group(1)) <= 8192 and 16 <= int(found.group(2)) <= 8192):
        raise Refused("request", f"{text[:20]!r} is not a resolution WxH from 16 to 8192, such as 1280x720.")
    return int(found.group(1)), int(found.group(2))


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="camera", allow_abbrev=False, add_help=False)
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=_Parser)
    ops = {name: sub.add_parser(name, allow_abbrev=False, add_help=False) for name in OPERATIONS}
    for name in ("list", "inspect", "capture", "watch", "release"):
        ops[name].add_argument("--backend")
    for name in ("inspect", "capture", "watch", "release"):
        ops[name].add_argument("--camera", required=True)
    for name in ("inspect", "capture", "watch", "target", "calibrate", "validate", "undistort"):
        ops[name].add_argument("--results-dir")
        ops[name].add_argument("--run-id")
    for name in ("inspect", "capture", "watch"):
        ops[name].add_argument("--frame-timeout", type=float, default=5.0)
    ops["inspect"].add_argument("--resolutions")
    ops["capture"].add_argument("--frames", type=int, required=True)
    ops["capture"].add_argument("--interval", type=float, default=0.0)
    for name in ("capture", "watch"):
        ops[name].add_argument("--resolution")
        ops[name].add_argument("--warmup", type=int, default=5)
        for option in ("--exposure", "--gain", "--focus"):
            ops[name].add_argument(option, type=float)
        ops[name].add_argument("--label")
    ops["watch"].add_argument("--seconds", type=float, default=10.0)
    ops["watch"].add_argument("--region", action="append", default=[])
    ops["watch"].add_argument("--min-contrast", type=float, default=30.0)
    for name in ("target", "calibrate", "validate"):
        ops[name].add_argument("--chessboard")
        ops[name].add_argument("--square-mm", type=float)
    ops["target"].add_argument("--margin-mm", type=float, default=10.0)
    ops["target"].add_argument("--page", choices=["a4", "a3", "letter", "fit"], default="a4")
    for name in ("calibrate", "validate", "undistort"):
        ops[name].add_argument("--images", required=True)
    for name in ("validate", "undistort"):
        ops[name].add_argument("--calibration", required=True)
    calibrate = ops["calibrate"]
    calibrate.add_argument("--model", choices=["standard", "rational"], default="standard")
    calibrate.add_argument("--min-views", type=int, default=10)
    calibrate.add_argument("--min-coverage", type=float, default=0.5)
    calibrate.add_argument("--exclude", type=lambda text: [part for part in text.split(",") if part])
    for name in ("calibrate", "validate"):
        ops[name].add_argument("--max-rms", type=float, default=1.0)
    ops["validate"].add_argument("--tolerance-mm", type=float)
    ops["validate"].add_argument("--tolerance-px", type=float, default=1.0)
    ops["undistort"].add_argument("--alpha", type=float, default=0.0)
    return parser


def _regions(texts: list[str]) -> list[tuple[str, tuple[int, int, int, int]]]:
    if len(texts) > MAX_REGIONS:
        raise Refused("request", f"--region takes at most {MAX_REGIONS} regions.")
    regions: list[tuple[str, tuple[int, int, int, int]]] = []
    for text in texts:
        found = REGION.fullmatch(text)
        if not found:
            raise Refused("request", f"--region {text[:40]!r} is not NAME=X,Y,W,H (a name of 1-32 letters, digits, "
                                     "dots, underscores or hyphens and whole pixels).")
        x, y, w, h = (int(found.group(i)) for i in range(2, 6))
        if not (2 <= w <= 4096 and 2 <= h <= 4096):
            raise Refused("request", f"--region {found.group(1)}: width and height must be from 2 to 4096 pixels.")
        if any(name == found.group(1) for name, _ in regions):
            raise Refused("request", f"--region {found.group(1)} is given twice.")
        regions.append((found.group(1), (x, y, w, h)))
    return regions


def _check(args: argparse.Namespace) -> None:
    """Bounds every operation shares; checked before anything is opened or written."""
    for name, value in vars(args).items():
        if isinstance(value, float) and not math.isfinite(value):
            raise Refused("request", f"--{name.replace('_', '-')} must be a finite number.")
    if getattr(args, "frame_timeout", None) is not None and not (0.5 <= args.frame_timeout <= 30):
        raise Refused("request", "--frame-timeout must be from 0.5 to 30 s.")
    if args.operation == "capture":
        if not (1 <= args.frames <= 200):
            raise Refused("request", "--frames must be from 1 to 200: a capture is bounded.")
        if not (0 <= args.interval <= 60):
            raise Refused("request", "--interval must be from 0 to 60 s.")
    if args.operation == "watch":
        if not (1 <= args.seconds <= 60):
            raise Refused("request", "--seconds must be from 1 to 60: a watch is bounded.")
        if not (5 <= args.min_contrast <= 200):
            raise Refused("request", "--min-contrast must be from 5 to 200 levels.")
        args.region = _regions(args.region)
    if args.operation in ("capture", "watch"):
        if not (0 <= args.warmup <= 100):
            raise Refused("request", "--warmup must be from 0 to 100 frames.")
        if args.label is not None and not (1 <= len(args.label) <= 120 and args.label.isprintable()):
            raise Refused("request", "--label takes 1-120 printable characters.")
        args.resolution = _size(args.resolution) if args.resolution else None
    if args.operation == "inspect":
        args.resolutions = [_size(part) for part in args.resolutions.split(",")] if args.resolutions else None
        if args.resolutions is not None and len(args.resolutions) > 12:
            raise Refused("request", "--resolutions takes at most 12 sizes.")


def list_devices(args: argparse.Namespace) -> int:
    from . import devices, registry

    backend = devices.backend_name(args.backend)
    found = devices.enumerate_devices(backend)
    cameras, notes = registry.cameras()
    document: dict[str, Any] = {
        "format": 1, "kind": "camera-list", "status": "completed", "backend": backend,
        "host": {"platform": host_platform(), "python": platform.python_version()},
        "devices": [device.describe() for device in found],
        "aliases": [{"alias": camera.alias, "resource": camera.resource, "match": camera.match,
                     "devices": [device.describe() for device in found if devices.matches(camera, device)]}
                    for camera in cameras],
        "notes": notes,
    }
    if not found:
        reason = devices.empty_note()
        if reason:
            document["notes"].append(reason)
    print(json.dumps(document, ensure_ascii=False), flush=True)
    return 0


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv in (["--version"], ["-V"]):
        print(f"vision-camera {VERSION}")
        return 0
    if not argv or argv[0] in ("--help", "-h") or (len(argv) == 2 and argv[0] in OPERATIONS and argv[1] in ("--help", "-h")):
        print(f"Usage: {USAGE}")
        return 0
    if argv[0] not in OPERATIONS:
        return refusal(Refused("request", f"{argv[0][:40]!r} is not an operation of camera."))
    try:
        args = _parser().parse_args(argv)
        _check(args)
        if args.operation == "list":
            return list_devices(args)
        if args.operation == "release":
            from . import capture

            return capture.release(args)
        spelled = entered_directory()
        cwd = Path(spelled).resolve()
        if args.operation == "target":
            from . import target

            return target.target(args, cwd, spelled)
        if args.operation in ("inspect", "capture"):
            from . import capture

            return getattr(capture, args.operation)(args, cwd, spelled)
        if args.operation == "watch":
            from . import watch

            return watch.watch(args, cwd, spelled)
        from . import calibration

        return getattr(calibration, args.operation)(args, cwd, spelled)
    except Refused as error:
        return refusal(error)
    except Problem as problem:
        return _unexpected(problem.code, problem.message)
    except Exception as error:  # noqa: BLE001 - never a traceback without a result: exit 4, never 1 (validate fail)
        return _unexpected("error", f"{type(error).__name__}: {error}")


def _unexpected(code: str, message: str) -> int:
    """End the run in progress with status error and its result.json, or print an error document; exit 4."""
    from . import result as results

    run = results.CURRENT
    if run is not None and not run.finished and run.folder is not None:
        run.problem(code, message, "error")
        return run.finish()
    emit({"format": 1, "kind": "camera-result", "status": "error", "problems": [{"code": code, "message": message[:400]}]})
    return 4
