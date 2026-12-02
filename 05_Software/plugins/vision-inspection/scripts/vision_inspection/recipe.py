"""Inspection recipes: load, check every field, resolve the calibration and the plane (spec REQ-DATA-945323e2 §2).

A recipe is data: a closed list of measures and rules, no expressions or code. Every problem is collected with its
JSON path, so one refusal lists them all.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from . import calib
from . import images as imageset
from .errors import Refused
from .plane import Space, grown_hull, homography, oriented
from .workspace import PathRefused, regular_file

LIMIT = 256 * 1024
MEASURES = ("area", "count", "diameter", "angle", "position", "distance", "mean")
NEEDS_OBJECT = ("diameter", "angle", "position", "distance")
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
TOP = {"format", "kind", "name", "units", "image", "calibration", "plane", "quality", "rois", "criteria", "note"}
CRITERION = {"id", "roi", "to", "measure", "segment", "min", "max", "nominal", "tolerance", "equals", "note"}
SEGMENT = {"method", "threshold", "polarity", "blur", "minAreaPx", "minContrast"}
QUALITY = {"minMean": 30.0, "maxMean": 225.0, "maxClipped": 0.2, "minSharpness": None}


@dataclass
class Criterion:
    id: str
    roi: str
    measure: str
    segment: dict[str, Any]
    rule: dict[str, Any]
    to: str | None = None


@dataclass
class Recipe:
    path: Path
    shown: str
    sha256: str
    name: str
    units: str
    width: int
    height: int
    space: Space
    quality: dict[str, float | None]
    rois: dict[str, tuple[int, int, int, int]]
    criteria: list[Criterion]
    calibration: dict[str, Any] | None = None
    inputs: dict[str, Any] = field(default_factory=dict)


def _number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


class _Checker:
    def __init__(self) -> None:
        self.problems: list[dict[str, str]] = []

    def __call__(self, path: str, message: str) -> None:
        self.problems.append({"code": "recipe-invalid", "message": f"{path}: {message}"})

    def keys(self, value: dict[str, Any], allowed: set[str], path: str) -> None:
        for key in sorted(set(value) - allowed):
            self(f"{path}.{key}", "is not a recipe field")


def _relative(recipe_raw: str, raw: str) -> str:
    """A path of the recipe, relative to the recipe's folder unless absolute."""
    return raw if Path(raw).is_absolute() else str(Path(recipe_raw).parent / raw)


def load(cwd: Path, spelled: Path, raw: str) -> Recipe:
    try:
        path = regular_file(cwd, raw, "--recipe", spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    data = path.read_bytes()[: LIMIT + 1]
    if len(data) > LIMIT:
        raise Refused("recipe-invalid", "The recipe is larger than 256 KiB.")
    try:
        document = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        raise Refused("recipe-invalid", f"The recipe is not valid UTF-8 JSON: {error}") from error
    check = _Checker()
    if not isinstance(document, dict):
        raise Refused("recipe-invalid", "The recipe is not a JSON object.")
    check.keys(document, TOP, "$")
    if document.get("format") != 1 or document.get("kind") != "inspection-recipe":
        check("$", "needs format 1 and kind inspection-recipe")
    name = document.get("name")
    if not (isinstance(name, str) and 1 <= len(name) <= 120):
        check("$.name", "needs 1-120 characters")
    units = document.get("units")
    if units not in ("mm", "px"):
        check("$.units", "is mm or px")
    image = document.get("image")
    width = height = 0
    if isinstance(image, dict) and set(image) == {"width", "height"} and all(
            isinstance(image[k], int) and 16 <= image[k] <= 16384 for k in image):
        width, height = image["width"], image["height"]
    else:
        check("$.image", "needs width and height in pixels (16-16384)")
    quality = dict(QUALITY)
    given = document.get("quality", {})
    if not isinstance(given, dict):
        check("$.quality", "is an object")
        given = {}
    check.keys(given, set(QUALITY), "$.quality")
    for key, value in given.items():
        if key in QUALITY:
            if not (_number(value) and value >= 0):
                check(f"$.quality.{key}", "is a number >= 0")
            else:
                quality[key] = float(value)
    rois = _rois(document.get("rois"), width, height, check)
    criteria = _criteria(document.get("criteria"), rois, check)
    inputs: dict[str, Any] = {"recipe": {"path": raw, "sha256": hashlib.sha256(data).hexdigest()}}
    calibration = None
    space = Space(None, None, None, None, {"type": "pixels"})
    if not check.problems and "calibration" in document:
        calibration = _calibration(cwd, spelled, raw, document["calibration"], width, height, check, inputs)
    if not check.problems and "plane" in document and units == "mm":
        space = _plane(cwd, spelled, raw, document["plane"], width, height, calibration, check, inputs)
    elif calibration is not None:
        matrix = np.array(calibration["cameraMatrix"], np.float64)
        space = Space(matrix, np.array(calibration["distortion"], np.float64), None, None, {"type": "pixels"})
    if units == "mm" and "plane" not in document:
        check("$.units", "mm needs a plane")
    if units == "px" and "plane" in document:
        check("$.units", "px measures in the image as captured; remove the plane or use mm")
    if check.problems:
        raise Refused("recipe-invalid", f"The recipe has {len(check.problems)} problem(s): "
                                        f"{check.problems[0]['message']}", check.problems)
    return Recipe(path, raw, inputs["recipe"]["sha256"], str(name), str(units), width, height, space, quality, rois,
                  criteria, calibration, inputs)


def _rois(value: object, width: int, height: int, check: _Checker) -> dict[str, tuple[int, int, int, int]]:
    rois: dict[str, tuple[int, int, int, int]] = {}
    if not (isinstance(value, dict) and 1 <= len(value) <= 64):
        check("$.rois", "needs 1-64 named rectangles")
        return rois
    for name, rect in value.items():
        path = f"$.rois.{name}"
        if not ID.fullmatch(str(name)):
            check(path, "is not a name of lower-case letters, digits and dashes")
        elif not (isinstance(rect, list) and len(rect) == 4 and all(isinstance(v, int) for v in rect)):
            check(path, "is [x, y, width, height] in whole pixels")
        elif rect[2] < 2 or rect[3] < 2 or rect[0] < 0 or rect[1] < 0 or (
                width and (rect[0] + rect[2] > width or rect[1] + rect[3] > height)):
            check(path, f"lies outside the {width}x{height} image or is smaller than 2x2")
        else:
            rois[str(name)] = (rect[0], rect[1], rect[2], rect[3])
    return rois


def _criteria(value: object, rois: dict[str, tuple[int, int, int, int]], check: _Checker) -> list[Criterion]:
    criteria: list[Criterion] = []
    if not (isinstance(value, list) and 1 <= len(value) <= 64):
        check("$.criteria", "needs 1-64 criteria")
        return criteria
    seen: set[str] = set()
    for index, entry in enumerate(value):
        path = f"$.criteria[{index}]"
        if not isinstance(entry, dict):
            check(path, "is an object")
            continue
        check.keys(entry, CRITERION, path)
        cid, roi, measure = entry.get("id"), entry.get("roi"), entry.get("measure")
        if not (isinstance(cid, str) and ID.fullmatch(cid)) or cid in seen:
            check(f"{path}.id", "is a unique name of lower-case letters, digits and dashes")
        seen.add(str(cid))
        if not isinstance(roi, str) or roi not in rois:
            check(f"{path}.roi", f"names no ROI of $.rois ({str(roi)[:40]})")
        if not isinstance(measure, str) or measure not in MEASURES:
            check(f"{path}.measure", f"is one of {', '.join(MEASURES)}")
            continue
        to = entry.get("to")
        if measure == "distance" and not (isinstance(to, str) and to in rois):
            check(f"{path}.to", "names the second ROI of a distance")
        if measure != "distance" and to is not None:
            check(f"{path}.to", "is only for distance")
        segment = _segment(entry.get("segment"), measure, f"{path}.segment", check)
        rule = _rule(entry, measure, path, check)
        criteria.append(Criterion(str(cid), str(roi), measure, segment, rule, to if isinstance(to, str) else None))
    return criteria


def _segment(value: object, measure: str, path: str, check: _Checker) -> dict[str, Any]:
    if measure == "mean":
        if value is not None:
            check(path, "is not used by mean")
        return {}
    if not isinstance(value, dict):
        check(path, "needs at least polarity dark or bright")
        return {}
    check.keys(value, SEGMENT, path)
    segment = {"method": value.get("method", "otsu"), "polarity": value.get("polarity"),
               "blur": value.get("blur", 0), "minAreaPx": value.get("minAreaPx", 20),
               "minContrast": value.get("minContrast", 20)}
    if segment["method"] not in ("otsu", "threshold"):
        check(f"{path}.method", "is otsu or threshold")
    if segment["polarity"] not in ("dark", "bright"):
        check(f"{path}.polarity", "is dark or bright (the object against its background)")
    if segment["method"] == "threshold":
        threshold = value.get("threshold")
        if not (isinstance(threshold, int) and 0 <= threshold <= 255):
            check(f"{path}.threshold", "is 0-255 with method threshold")
        segment["threshold"] = threshold
    elif "threshold" in value:
        check(f"{path}.threshold", "is only for method threshold")
    if not (isinstance(segment["blur"], int) and 0 <= segment["blur"] <= 31 and (segment["blur"] == 0 or segment["blur"] % 2)):
        check(f"{path}.blur", "is 0 or an odd kernel size up to 31")
    if not (_number(segment["minContrast"]) and 0 <= segment["minContrast"] <= 255):
        check(f"{path}.minContrast", "is 0-255 grey levels")
    if not (isinstance(segment["minAreaPx"], int) and 1 <= segment["minAreaPx"] <= 10_000_000):
        check(f"{path}.minAreaPx", "is a whole number of pixels >= 1")
    return segment


def _rule(entry: dict[str, Any], measure: str, path: str, check: _Checker) -> dict[str, Any]:
    families = [name for name, keys in (("range", ("min", "max")), ("nominal", ("nominal", "tolerance")),
                                        ("equals", ("equals",))) if any(k in entry for k in keys)]
    if len(families) != 1:
        check(path, "needs exactly one rule: min/max, nominal with tolerance, or equals")
        return {}
    family = families[0]
    if family == "equals":
        if measure != "count" or not (isinstance(entry["equals"], int) and entry["equals"] >= 0):
            check(f"{path}.equals", "is a whole number, for count only")
        return {"equals": entry.get("equals")}
    if family == "nominal":
        nominal, tolerance = entry.get("nominal"), entry.get("tolerance")
        point = measure == "position"
        if point and not (isinstance(nominal, list) and len(nominal) == 2 and all(map(_number, nominal))):
            check(f"{path}.nominal", "is [x, y] for position")
        if not point and not _number(nominal):
            check(f"{path}.nominal", "is a number")
        if not (_number(tolerance) and tolerance > 0):
            check(f"{path}.tolerance", "is a number > 0")
        return {"nominal": nominal, "tolerance": tolerance}
    if measure == "position":
        check(path, "position takes nominal [x, y] with a tolerance")
    rule = {key: entry[key] for key in ("min", "max") if key in entry}
    for key, value in rule.items():
        if not _number(value):
            check(f"{path}.{key}", "is a number")
    if len(rule) == 2 and all(map(_number, rule.values())) and rule["min"] > rule["max"]:
        check(path, "min is above max")
    return rule


def _calibration(cwd: Path, spelled: Path, raw: str, value: object, width: int, height: int, check: _Checker,
                 inputs: dict[str, Any]) -> dict[str, Any] | None:
    if not isinstance(value, str):
        check("$.calibration", "is the path of a vision-camera calibration.json")
        return None
    try:
        calibration, digest = calib.load_calibration(cwd, spelled, _relative(raw, value))
    except Refused as error:
        check("$.calibration", error.message)
        return None
    if (calibration["image"]["width"], calibration["image"]["height"]) != (width, height):
        check("$.calibration", f"was made at {calibration['image']['width']}x{calibration['image']['height']}, "
                               f"the recipe's images are {width}x{height}")
        return None
    inputs["calibration"] = {"path": value, "sha256": digest, "runId": calibration.get("runId")}
    return calibration


def _plane(cwd: Path, spelled: Path, raw: str, value: object, width: int, height: int,
           calibration: dict[str, Any] | None, check: _Checker, inputs: dict[str, Any]) -> Space:
    matrix = distortion = None
    if calibration is not None:
        matrix = np.array(calibration["cameraMatrix"], np.float64)
        distortion = np.array(calibration["distortion"], np.float64)
    bare = Space(matrix, distortion, None, None, {})
    if isinstance(value, dict) and set(value) == {"chessboard"} and isinstance(value["chessboard"], dict):
        board = value["chessboard"]
        if set(board) != {"image", "inner", "squareMm"} or not (
                isinstance(board["inner"], list) and len(board["inner"]) == 2
                and all(isinstance(v, int) and 3 <= v <= 30 for v in board["inner"])
                and _number(board["squareMm"]) and board["squareMm"] > 0 and isinstance(board["image"], str)):
            check("$.plane.chessboard", "needs image, inner [C, R] (3-30) and squareMm > 0")
            return bare
        if board["inner"][0] % 2 == board["inner"][1] % 2:
            check("$.plane.chessboard.inner", "needs one even and one odd count: otherwise the board looks the same "
                                              "turned by 180 degrees and its frame cannot be fixed")
            return bare
        try:
            path = regular_file(cwd, _relative(raw, board["image"]), "$.plane.chessboard.image", spelled)
        except PathRefused as error:
            check("$.plane.chessboard.image", str(error))
            return bare
        item = imageset.Item(path.name, path, hashlib.sha256(path.read_bytes()).hexdigest())
        reference = imageset.decode(item)
        if reference is None or reference.shape[:2] != (height, width):
            check("$.plane.chessboard.image", f"is not a decodable {width}x{height} image")
            return bare
        cols, rows = board["inner"]
        corners = calib.detect(reference, cols, rows)
        if corners is None:
            check("$.plane.chessboard.image", f"shows no {cols}x{rows} chessboard")
            return bare
        size = float(board["squareMm"])
        grid = calib.object_points(cols, rows, size)[:, :2].astype(np.float64)
        matrix_h = homography(oriented(corners, reference, cols, rows), grid, bare)
        region = np.array([[-size, -size], [cols * size, -size], [cols * size, rows * size], [-size, rows * size]])
        inputs["plane"] = {"type": "chessboard", "image": board["image"], "sha256": item.sha256,
                           "inner": [cols, rows], "squareMm": size}
        return Space(matrix, distortion, matrix_h, region, inputs["plane"])
    if isinstance(value, dict) and set(value) == {"points"} and isinstance(value["points"], list):
        pairs = value["points"]
        ok = 4 <= len(pairs) <= 32 and all(
            isinstance(p, dict) and set(p) == {"px", "mm"} and all(
                isinstance(p[k], list) and len(p[k]) == 2 and all(map(_number, p[k])) for k in ("px", "mm"))
            for p in pairs)
        if not ok:
            check("$.plane.points", "needs 4-32 pairs {px: [u, v], mm: [x, y]}")
            return bare
        pixels = np.array([p["px"] for p in pairs], np.float64)
        plane = np.array([p["mm"] for p in pairs], np.float64)
        try:
            matrix_h = homography(pixels, plane, bare)
        except ValueError:
            check("$.plane.points", "do not define a plane mapping (collinear or repeated points)")
            return bare
        inputs["plane"] = {"type": "points", "count": len(pairs)}
        return Space(matrix, distortion, matrix_h, grown_hull(plane, 1.1), inputs["plane"])
    check("$.plane", "is {chessboard: {...}} or {points: [...]}")
    return bare
