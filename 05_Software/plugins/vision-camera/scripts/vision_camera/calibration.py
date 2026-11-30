"""Calibration from chessboard views, independent validation and undistortion (spec REQ-DATA-2be517ef section 4).

calibrate: corners by OpenCV's sector-based detector (findChessboardCornersSB, falling back to the classic detector
with sub-pixel refinement), then calibrateCameraExtended with the intrinsics' standard deviations and per-view errors.
validate: on images that were not used for the calibration, each view's pose is solved with the calibration fixed
(reprojection RMS), and a plane homography fitted on every other corner (after undistortion), judged in millimetres on the corners it was not fitted on. A calibration applies
only to images of its resolution and, when both sides name one, of its camera and its manual focus.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import images as imageset
from . import report
from .errors import Refused
from .result import Result
from .target import chessboard, square
from .workspace import PathRefused, regular_file

GRID = (8, 6)
OVERLAY_WIDTH = 960


def object_points(cols: int, rows: int, size: float) -> np.ndarray:
    grid = np.zeros((cols * rows, 3), np.float32)
    grid[:, :2] = np.mgrid[0:cols, 0:rows].T.reshape(-1, 2) * size
    return grid


def detect(image: np.ndarray, cols: int, rows: int) -> np.ndarray | None:
    grey = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    flags = cv2.CALIB_CB_NORMALIZE_IMAGE | cv2.CALIB_CB_EXHAUSTIVE | cv2.CALIB_CB_ACCURACY
    found, corners = cv2.findChessboardCornersSB(grey, (cols, rows), flags=flags)
    if found:
        return corners.reshape(-1, 1, 2).astype(np.float32)
    found, corners = cv2.findChessboardCorners(grey, (cols, rows),
                                               cv2.CALIB_CB_ADAPTIVE_THRESH | cv2.CALIB_CB_NORMALIZE_IMAGE)
    if not found:
        return None
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 50, 1e-4)
    return cv2.cornerSubPix(grey, corners, (11, 11), (-1, -1), criteria)


def coverage(points: list[np.ndarray], width: int, height: int) -> float:
    cells = np.zeros((GRID[1], GRID[0]), bool)
    for corners in points:
        for x, y in corners.reshape(-1, 2):
            col = min(GRID[0] - 1, max(0, int(x * GRID[0] / width)))
            row = min(GRID[1] - 1, max(0, int(y * GRID[1] / height)))
            cells[row, col] = True
    return round(float(cells.mean()), 4)


def overlay(image: np.ndarray, corners: np.ndarray, cols: int, rows: int) -> bytes:
    drawn = image.copy() if image.ndim == 3 else cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    cv2.drawChessboardCorners(drawn, (cols, rows), corners, True)
    if drawn.shape[1] > OVERLAY_WIDTH:
        scale = OVERLAY_WIDTH / drawn.shape[1]
        drawn = cv2.resize(drawn, (OVERLAY_WIDTH, round(drawn.shape[0] * scale)), interpolation=cv2.INTER_AREA)
    return cv2.imencode(".png", drawn)[1].tobytes()


def _stem(name: str) -> str:
    return Path(name).stem


def calibrate(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    cols, rows = chessboard(args.chessboard)
    size = square(args.square_mm)
    if not (3 <= args.min_views <= 200):
        raise Refused("request", "--min-views must be from 3 to 200.")
    if not (0 <= args.min_coverage <= 1) or args.max_rms <= 0:
        raise Refused("request", "--min-coverage is 0-1 and --max-rms a positive number of pixels.")
    images = imageset.load(cwd, spelled, args.images)
    excluded = set(args.exclude or [])
    unknown = excluded - {item.name for item in images.items} - {_stem(item.name) for item in images.items}
    if unknown:
        raise Refused("request", f"--exclude names no image of the set: {', '.join(sorted(unknown))[:200]}.")
    width, height = imageset.check_sizes(images)
    result = Result("calibrate", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    result.engines(opencv=cv2.__version__, numpy=np.__version__)
    result["inputs"] = {"images": images.describe(),
                        "target": {"type": "chessboard", "inner": [cols, rows], "squareMm": size},
                        "model": args.model, "minViews": args.min_views, "maxRms": args.max_rms,
                        "minCoverage": args.min_coverage, "exclude": sorted(excluded)}
    if images.capture is not None and images.capture.get("status") != "completed":
        result.note("capture-incomplete", f"The source capture ended {images.capture.get('status')}; its flagged "
                                          "frames are used only where the board is detected.")
    grid = object_points(cols, rows, size)
    object_list: list[np.ndarray] = []
    image_list: list[np.ndarray] = []
    used: list[imageset.Item] = []
    rejected: list[dict[str, str]] = []
    for item in images.items:
        if item.name in excluded or _stem(item.name) in excluded:
            rejected.append({"file": item.name, "reason": "excluded"})
            continue
        image = imageset.decode(item)
        corners = detect(image, cols, rows) if image is not None else None
        if corners is None:
            rejected.append({"file": item.name, "reason": "board-not-detected"})
            continue
        object_list.append(grid)
        image_list.append(corners)
        used.append(item)
        result.write_bytes(f"views/{_stem(item.name)}.png", overlay(image, corners, cols, rows))
    result["rejected"] = rejected
    if len(used) < 3:
        result.problem("too-few-views", f"The board was detected in {len(used)} image(s); calibration needs at least 3 "
                                        f"and --min-views asks for {args.min_views}.", "incomplete")
        return result.finish(report.calibrate)
    flags = cv2.CALIB_RATIONAL_MODEL if args.model == "rational" else 0
    criteria = (cv2.TERM_CRITERIA_COUNT + cv2.TERM_CRITERIA_EPS, 200, 1e-10)
    rms, matrix, distortion, _, _, deviations, _, errors = cv2.calibrateCameraExtended(
        object_list, image_list, (width, height), None, None, flags=flags, criteria=criteria)
    deviations = deviations.ravel()
    covered = coverage(image_list, width, height)
    capture = images.capture or {}
    calibration = {
        "format": 1, "kind": "camera-calibration", "runId": result["runId"],
        "camera": capture.get("camera"), "image": {"width": width, "height": height},
        "settings": capture.get("settings"),
        "target": {"type": "chessboard", "inner": [cols, rows], "squareMm": size}, "model": args.model,
        "cameraMatrix": matrix.tolist(), "distortion": distortion.ravel().tolist(), "rms": round(float(rms), 5),
        "stdDeviations": {name: round(float(deviations[index]), 5) for index, name in enumerate(("fx", "fy", "cx", "cy"))},
        "perView": [{"file": item.name, "sha256": item.sha256, "rms": round(float(error), 5)}
                    for item, error in zip(used, errors.ravel())],
        "coverage": covered, "views": len(used), "rejected": rejected,
        "tool": result["tool"], "usable": True,
    }
    shortfalls = []
    if len(used) < args.min_views:
        shortfalls.append(("too-few-views", f"{len(used)} views; --min-views asks for {args.min_views}."))
    if rms > args.max_rms:
        shortfalls.append(("rms-high", f"RMS reprojection error {rms:.3f} px is above --max-rms {args.max_rms:g} px."))
    if covered < args.min_coverage:
        shortfalls.append(("coverage-low", f"The corners cover {covered:.0%} of the image's 8 x 6 cells; "
                                           f"--min-coverage asks for {args.min_coverage:.0%}. Move the board into the "
                                           "corners and edges of the image."))
    for code, message in shortfalls:
        result.problem(code, message, "incomplete")
    calibration["usable"] = not shortfalls
    if args.model == "standard" and images.capture is not None:
        requested = (images.capture.get("settings") or {}).get("requested") or {}
        if "focus" not in requested:
            result.note("autofocus", "The capture left focus automatic: a refocus changes the focal length, so lock "
                                     "the focus (--focus) for measurement work.")
    result.write_json("calibration.json", calibration)
    result["calibration"] = {key: calibration[key] for key in ("image", "cameraMatrix", "distortion", "rms",
                                                                "stdDeviations", "coverage", "views", "usable")}
    result["perView"] = calibration["perView"]
    result.note("not-dimensional", "A low RMS on the calibration images does not prove dimensional accuracy; run "
                                   "validate on independent views of the target.")
    return result.finish(report.calibrate)


def load_calibration(cwd: Path, spelled: Path, raw: str) -> tuple[dict[str, Any], str]:
    try:
        path = regular_file(cwd, raw, "--calibration", spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    try:
        data = path.read_bytes()
        document = json.loads(data.decode("utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        raise Refused("request", f"--calibration '{raw[:120]}' is not readable JSON.") from error
    try:
        matrix = np.array(document["cameraMatrix"], dtype=np.float64)
        distortion = np.array(document["distortion"], dtype=np.float64)
        ok = (document.get("format") == 1 and document.get("kind") == "camera-calibration" and matrix.shape == (3, 3)
              and distortion.ndim == 1 and distortion.size in (4, 5, 8, 12, 14)
              and isinstance(document["image"]["width"], int) and isinstance(document["image"]["height"], int))
    except (KeyError, TypeError, ValueError):
        ok = False
    if not ok:
        raise Refused("request", f"--calibration '{raw[:120]}' is not a vision-camera calibration (format 1).")
    if document.get("usable") is not True:
        raise Refused("calibration-unusable", "The calibration is marked unusable (too few views, a high error or a "
                                              "low coverage); calibrate again.")
    return document, hashlib.sha256(data).hexdigest()


def applies(calibration: dict[str, Any], images: imageset.ImageSet) -> list[tuple[str, str]]:
    """Refuse images the calibration does not apply to; returns notes for what could not be checked."""
    width, height = imageset.check_sizes(images)
    image = calibration["image"]
    if (width, height) != (image["width"], image["height"]):
        raise Refused("resolution-mismatch", f"The images are {width}x{height}; the calibration was made at "
                                             f"{image['width']}x{image['height']}. A calibration applies only to its "
                                             "own resolution.")
    notes = []
    mine, theirs = calibration.get("camera"), (images.capture or {}).get("camera")
    if mine and theirs:
        for key in ("resource", "name"):
            if mine.get(key) != theirs.get(key):
                raise Refused("camera-mismatch", f"The images come from {theirs.get('name')} ({theirs.get('resource')}); "
                                                 f"the calibration from {mine.get('name')} ({mine.get('resource')}).")
        focus = ((calibration.get("settings") or {}).get("requested") or {}).get("focus")
        other = (((images.capture or {}).get("settings") or {}).get("requested") or {}).get("focus")
        if focus is not None and other is not None and not math.isclose(float(focus), float(other)):
            raise Refused("focus-mismatch", f"The images were captured with focus {other:g}, the calibration with "
                                            f"focus {focus:g}; the focal length differs.")
        if focus is None:
            notes.append(("autofocus", "The calibration was captured with automatic focus; a refocus between the "
                                       "calibration and these images would change the focal length unnoticed."))
        elif other is None:
            notes.append(("focus-unchecked", f"The calibration was captured with manual focus {focus:g}, the images "
                                             "with automatic focus; their focus could not be compared."))
    else:
        notes.append(("camera-unchecked", "The calibration or the images carry no camera identity (a plain image "
                                          "folder), so only the resolution was checked."))
    return notes


def validate(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    cols, rows = chessboard(args.chessboard)
    size = square(args.square_mm)
    calibration, digest = load_calibration(cwd, spelled, args.calibration)
    images = imageset.load(cwd, spelled, args.images)
    used = {view.get("sha256"): view.get("file") for view in calibration.get("perView", [])}
    for item in images.items:
        if item.sha256 in used:
            raise Refused("not-independent", f"{item.name} is the calibration image {used[item.sha256]}; validate on "
                                             "views the calibration has not seen.")
    notes = applies(calibration, images)
    if (args.tolerance_mm is not None and args.tolerance_mm <= 0) or args.tolerance_px <= 0 or args.max_rms <= 0:
        raise Refused("request", "--tolerance-mm, --tolerance-px and --max-rms must be positive.")
    result = Result("validate", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    result.engines(opencv=cv2.__version__, numpy=np.__version__)
    for code, message in notes:
        result.note(code, message)
    result["inputs"] = {"calibration": {"path": args.calibration, "sha256": digest, "runId": calibration.get("runId")},
                        "images": images.describe(),
                        "target": {"type": "chessboard", "inner": [cols, rows], "squareMm": size},
                        "tolerance": ({"mm": args.tolerance_mm} if args.tolerance_mm is not None
                                      else {"px": args.tolerance_px}), "maxRms": args.max_rms}
    matrix = np.array(calibration["cameraMatrix"], dtype=np.float64)
    distortion = np.array(calibration["distortion"], dtype=np.float64)
    grid = object_points(cols, rows, size)
    # The plane homography is fitted on every other corner and judged on the others, which it has not seen.
    parity = (np.arange(cols * rows) % cols + np.arange(cols * rows) // cols) % 2
    fit, held = parity == 0, parity == 1
    views: list[dict[str, Any]] = []
    for item in images.items:
        image = imageset.decode(item)
        corners = detect(image, cols, rows) if image is not None else None
        if corners is None:
            views.append({"file": item.name, "sha256": item.sha256, "detected": False})
            continue
        ok, rvec, tvec = cv2.solvePnP(grid, corners, matrix, distortion, flags=cv2.SOLVEPNP_ITERATIVE)
        projected, _ = cv2.projectPoints(grid, rvec, tvec, matrix, distortion)
        rms = float(np.sqrt(np.mean(np.sum((projected.reshape(-1, 2) - corners.reshape(-1, 2)) ** 2, axis=1))))
        flat = cv2.undistortPoints(corners, matrix, distortion, P=matrix).reshape(-1, 2)
        homography, _ = cv2.findHomography(flat[fit], grid[fit, :2], 0)
        inverse, _ = cv2.findHomography(grid[fit, :2], flat[fit], 0)
        if homography is None or inverse is None:
            views.append({"file": item.name, "sha256": item.sha256, "detected": True, "poseSolved": bool(ok),
                          "rms": round(rms, 5), "planar": None, "pass": False})
            result.note("homography-degenerate", f"{item.name}: no plane homography could be fitted; the view fails.")
            continue
        plane = cv2.perspectiveTransform(flat[held].reshape(-1, 1, 2), homography).reshape(-1, 2)
        error = np.linalg.norm(plane - grid[held, :2], axis=1)
        predicted = cv2.perspectiveTransform(grid[held, :2].reshape(-1, 1, 2).astype(np.float64), inverse).reshape(-1, 2)
        pixels = np.linalg.norm(predicted - flat[held], axis=1)
        view = {"file": item.name, "sha256": item.sha256, "detected": True, "poseSolved": bool(ok),
                "distanceMm": round(float(np.linalg.norm(tvec)), 2), "rms": round(rms, 5),
                "planar": {"rms": round(float(np.sqrt(np.mean(error ** 2))), 5), "max": round(float(error.max()), 5),
                           "maxPx": round(float(pixels.max()), 5), "corners": int(error.size)}}
        planar = view["planar"]["max"] <= args.tolerance_mm if args.tolerance_mm is not None else             view["planar"]["maxPx"] <= args.tolerance_px
        view["pass"] = bool(ok) and rms <= args.max_rms and planar
        views.append(view)
    result["views"] = views
    detected = [view for view in views if view["detected"]]
    measured = [view for view in detected if view["planar"] is not None]
    missed = [view["file"] for view in views if not view["detected"]]
    if missed:
        result.note("board-not-detected", f"The board was not found in {len(missed)} image(s): {', '.join(missed[:6])}.")
    if not detected:
        result["verdict"] = "unknown"
        result.problem("no-views", "The board was detected in no validation image; nothing was measured.",
                       "incomplete")
    else:
        result["verdict"] = "pass" if all(view["pass"] for view in detected) else "fail"
        result["summary"] = {
            "views": len(detected),
            "rmsMax": max(view["rms"] for view in detected),
            "planarMaxMm": max((view["planar"]["max"] for view in measured), default=None),
            "planarMaxPx": max((view["planar"]["maxPx"] for view in measured), default=None),
            "planarRmsMm": round(float(np.sqrt(np.mean([view["planar"]["rms"] ** 2 for view in measured]))), 5)
            if measured else None,
        }
    result.note("method", "Reprojection RMS: pose solved with the calibration fixed (tests the intrinsics and distortion "
                          "on unseen views). Planar error: after undistortion, a plane homography fitted on every other "
                          "corner predicts the other corners in millimetres (tests the distortion correction a planar "
                          "measurement relies on); a plane homography absorbs scale, so it cannot test the focal length.")
    return result.finish(report.validate)


def undistort(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    if not (0 <= args.alpha <= 1):
        raise Refused("request", "--alpha must be from 0 (only valid pixels) to 1 (every source pixel).")
    calibration, digest = load_calibration(cwd, spelled, args.calibration)
    images = imageset.load(cwd, spelled, args.images)
    notes = applies(calibration, images)
    result = Result("undistort", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    result.engines(opencv=cv2.__version__, numpy=np.__version__)
    for code, message in notes:
        result.note(code, message)
    matrix = np.array(calibration["cameraMatrix"], dtype=np.float64)
    distortion = np.array(calibration["distortion"], dtype=np.float64)
    width, height = calibration["image"]["width"], calibration["image"]["height"]
    new, roi = cv2.getOptimalNewCameraMatrix(matrix, distortion, (width, height), args.alpha, (width, height))
    maps = cv2.initUndistortRectifyMap(matrix, distortion, None, new, (width, height), cv2.CV_32FC1)
    written = []
    for item in images.items:
        image = imageset.decode(item)
        assert image is not None
        corrected = cv2.remap(image, maps[0], maps[1], cv2.INTER_LINEAR)
        name = f"undistorted/{_stem(item.name)}.png"
        result.write_bytes(name, cv2.imencode(".png", corrected)[1].tobytes())
        written.append({"source": item.name, "file": name})
    result["inputs"] = {"calibration": {"path": args.calibration, "sha256": digest}, "images": images.describe(),
                        "alpha": args.alpha}
    result["images"] = written
    result["newCameraMatrix"] = new.tolist()
    result["validRoi"] = [int(value) for value in roi]
    return result.finish(report.undistort)
