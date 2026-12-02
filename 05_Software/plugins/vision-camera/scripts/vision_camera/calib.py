"""Chessboards, calibration documents and their applicability - shared by the vision plugins.

A byte-identical copy lives in vision-camera and vision-inspection (a test compares them): chessboard corners by
OpenCV's sector-based detector (the classic detector with sub-pixel refinement as fallback), a vision-camera
calibration (format 1, kind camera-calibration) loaded and checked as usable, and the rules that decide whether a
calibration applies to a set of images: their resolution, and their camera and requested manual focus when both name
one. This module imports only `errors`, `images` and `workspace`, which both packages hold under the same names.
"""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import images as imageset
from .errors import Refused
from .workspace import PathRefused, regular_file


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
