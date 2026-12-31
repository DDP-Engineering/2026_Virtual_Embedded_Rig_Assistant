from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from .request import AXES, Problem, Refused, is_number, is_vector

MAX_MODELS = 16
MAX_ENTRIES = 200
KEYS = ("distance", "tolerance", "place", "only", "leaveOut", "touching", "overlapping", "holes")


def names(paths: list[Path]) -> list[str]:
    """What the request calls each model: its file name without the ending, with -2, -3 for one that comes again."""
    out: list[str] = []
    for path in paths:
        name, count = path.stem, 2
        while name in out:
            name, count = f"{path.stem}-{count}", count + 1
        out.append(name)
    return out


def _text(value: Any) -> bool:
    return isinstance(value, str) and 0 < len(value) <= 200


def _pair(value: Any) -> bool:
    return isinstance(value, list) and len(value) == 2 and all(_text(v) for v in value)


def _places(given: Any, models: list[str], problems: list[Problem]) -> dict[str, Any]:
    if not isinstance(given, dict):
        problems.append(Problem("request", "place", "place must be an object with one entry per model to move."))
        return {}
    out = {}
    for name, place in given.items():
        path = f"place.{name[:64]}"
        if name not in models:
            problems.append(Problem("request", path, f"No model is called {name[:64]}; the models are {', '.join(models)}."))
            continue
        if not isinstance(place, dict) or not place or not set(place) <= {"position", "axis", "angle"} or ("axis" in place) != ("angle" in place):
            problems.append(Problem("request", path, f"{path} must have position, or axis and angle, or all three."))
            continue
        axis = AXES.get(place["axis"]) if isinstance(place.get("axis"), str) else place.get("axis", [0, 0, 1])
        if not (is_vector(place.get("position", [0, 0, 0])) and is_vector(axis) and any(axis) and is_number(place.get("angle", 0))):
            problems.append(Problem("request", path, f"{path}: position is [x, y, z] in mm, axis is \"x\", \"y\", \"z\" or a direction [x, y, z], angle is a number of degrees."))
            continue
        out[name] = {"position": place.get("position", [0, 0, 0]), "axis": axis, "angle": place.get("angle", 0)}
    return out


def _cylinder(value: Any) -> bool:
    if not isinstance(value, dict) or not _text(value.get("part")) or set(value) not in ({"part", "position"}, {"part", "face"}):
        return False
    return is_vector(value["position"]) if "position" in value else isinstance(value["face"], str) and re.fullmatch(r"Face[1-9][0-9]{0,5}", value["face"]) is not None


def _holes(given: Any, problems: list[Problem]) -> list[dict[str, Any]]:
    if not isinstance(given, list) or len(given) > MAX_ENTRIES:
        problems.append(Problem("request", "holes", f"holes must be a list of at most {MAX_ENTRIES} pairs of holes."))
        return []
    out: list[dict[str, Any]] = []
    for index, item in enumerate(given, 1):
        path = f"holes[{index - 1}]"
        if not isinstance(item, dict) or not {"first", "second"} <= set(item) <= {"id", "first", "second", "tolerance"}:
            problems.append(Problem("request", path, f"{path} must have first and second, and may have an id and a tolerance."))
            continue
        name, tolerance = item.get("id", str(index)), item.get("tolerance", 0.01)
        if not (_cylinder(item["first"]) and _cylinder(item["second"]) and is_number(tolerance) and tolerance >= 0
                and isinstance(name, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", name)) or name in [h["id"] for h in out]:
            problems.append(Problem("request", path, f"{path}: first and second are {{\"part\", \"position\": [x, y, z]}} or {{\"part\", \"face\": \"Face3\"}}, tolerance is a number of mm, id is unique and has at most 40 letters, digits, '_' or '-'."))
            continue
        out.append({"id": name, "first": item["first"], "second": item["second"], "tolerance": tolerance})
    return out


def request(document: dict[str, Any], models: list[str]) -> dict[str, Any]:
    problems = [Problem("request", key[:64], f"Unknown key {key[:64]}.") for key in document if key not in KEYS]
    out: dict[str, Any] = {"modelNames": models}
    for key, default in (("distance", 0), ("tolerance", 0)):
        out[key] = document.get(key, default)
        if not is_number(out[key]) or out[key] < 0:
            problems.append(Problem("request", key, f"{key} must be a number of mm, 0 or more."))
    for key in ("only", "leaveOut", "touching", "overlapping"):
        entries = document.get(key, [])
        single = key in ("only", "leaveOut")
        if not isinstance(entries, list) or len(entries) > MAX_ENTRIES or not all(_pair(e) or single and _text(e) for e in entries):
            problems.append(Problem("request", key, f"{key} must be a list of at most {MAX_ENTRIES} pairs [\"first\", \"second\"]{' or single names' if single else ''}."))
            continue
        out[key] = [[e] if isinstance(e, str) else e for e in entries]
    out["place"] = _places(document.get("place", {}), models, problems)
    out["holes"] = _holes(document.get("holes", []), problems)
    if problems:
        raise Refused(problems)
    return out
