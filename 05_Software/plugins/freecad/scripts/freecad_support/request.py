from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from typing import Any

from . import templates

MAX_CHANGES = 64
MAX_PARAMETERS = 200
MAX_HOLES = 200
NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
BARE_NUMBER = re.compile(r"\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*")
AXES = {"x": [1, 0, 0], "y": [0, 1, 0], "z": [0, 0, 1]}
TARGET = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}\.(?:Constraints\.[A-Za-z0-9_ -]{1,64}|[A-Za-z_][A-Za-z0-9_]{0,63})")


@dataclass
class Problem:
    code: str
    path: str
    message: str

    def json(self) -> dict[str, str]:
        return {"code": self.code, "path": self.path[:200], "message": self.message[:600]}


class Refused(Exception):
    def __init__(self, problems: list[Problem]) -> None:
        super().__init__(problems[0].message if problems else "refused")
        self.problems = problems


def load_json(text: str) -> dict[str, Any]:
    def pairs(items: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in items:
            if key in result:
                raise Refused([Problem("json", "", f"The key '{key[:60]}' appears twice in one object.")])
            result[key] = value
        return result

    def constant(name: str) -> Any:
        raise Refused([Problem("json", "", f"{name} is not a finite number.")])

    try:
        data = json.loads(text, object_pairs_hook=pairs, parse_constant=constant)
    except json.JSONDecodeError as error:
        raise Refused([Problem("json", "", f"The request is not valid JSON: {error.msg} at line {error.lineno}, column {error.colno}.")]) from error
    except (RecursionError, ValueError) as error:
        raise Refused([Problem("json", "", "The request cannot be read as JSON text.")]) from error
    if not isinstance(data, dict):
        raise Refused([Problem("json", "", "The request must be one JSON object.")])
    return data


def generate(document: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    template, params, issues = templates.read(document)
    if issues:
        raise Refused([Problem(code, path, message) for code, path, message in issues])
    broken = templates.rules(template, params)
    if broken:
        raise Refused([Problem(code, path, message) for code, path, message in broken])
    return template, params


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _vector(value: Any) -> bool:
    return isinstance(value, list) and len(value) == 3 and all(_number(v) for v in value)


def _parameters(given: Any, problems: list[Problem]) -> dict[str, Any]:
    if not isinstance(given, dict) or len(given) > MAX_PARAMETERS:
        problems.append(Problem("request", "parameters", f"parameters must be an object with at most {MAX_PARAMETERS} names."))
        return {}
    for name, value in given.items():
        path = f"parameters.{name[:64]}"
        if not NAME.fullmatch(name):
            problems.append(Problem("request", path, "A parameter name has 1..64 letters, digits or '_' and starts with a letter or '_'."))
        elif isinstance(value, str) and BARE_NUMBER.fullmatch(value):
            problems.append(Problem("unit-required", path, f"{path} is the text '{value}' without a unit: write \"{value.strip()} mm\" for a length, \"{value.strip()} deg\" for an angle, or the number {value.strip()} without quotes."))
        elif not (isinstance(value, bool) or _number(value) or isinstance(value, str) and len(value) <= 400):
            problems.append(Problem("request", path, f"{path} must be a number, a length or angle with its unit such as \"40 mm\", a text of at most 400 characters, true or false."))
    return given


def _expect(given: Any, problems: list[Problem]) -> dict[str, Any]:
    if not isinstance(given, dict):
        problems.append(Problem("request", "expect", "expect must be an object with size, volume, solids, holes and tolerance."))
        return {}
    for key in given:
        if key not in ("size", "volume", "solids", "holes", "tolerance"):
            problems.append(Problem("request", f"expect.{key[:64]}", f"Unknown key {key[:64]} in expect."))
    out = {k: given[k] for k in ("size", "volume", "solids", "tolerance") if k in given}
    if "size" in given and not (_vector(given["size"]) and min(given["size"]) > 0):
        problems.append(Problem("request", "expect.size", "expect.size must be [x, y, z], three positive numbers in mm."))
    if "volume" in given and not (_number(given["volume"]) and given["volume"] > 0):
        problems.append(Problem("request", "expect.volume", "expect.volume must be a positive number in mm^3."))
    if "solids" in given and not (type(given["solids"]) is int and given["solids"] > 0):
        problems.append(Problem("request", "expect.solids", "expect.solids must be a positive whole number."))
    if "tolerance" in given and not (_number(given["tolerance"]) and 0 < given["tolerance"] <= 1):
        problems.append(Problem("request", "expect.tolerance", "expect.tolerance must be a number above 0 and at most 1, in mm."))
    holes = given.get("holes", [])
    if not isinstance(holes, list) or len(holes) > MAX_HOLES:
        problems.append(Problem("request", "expect.holes", f"expect.holes must be a list of at most {MAX_HOLES} holes."))
        holes = []
    out["holes"] = []
    for index, hole in enumerate(holes, 1):
        path = f"expect.holes[{index - 1}]"
        if not isinstance(hole, dict) or not {"diameter", "axis", "position"} <= set(hole) <= {"id", "diameter", "axis", "position"}:
            problems.append(Problem("request", path, f"{path} must have diameter, axis and position, and may have an id."))
            continue
        axis = AXES.get(hole["axis"]) if isinstance(hole["axis"], str) else hole["axis"]
        name = hole.get("id", str(index))
        if not (_number(hole["diameter"]) and hole["diameter"] > 0 and _vector(axis) and any(axis) and _vector(hole["position"])
                and isinstance(name, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", name)):
            problems.append(Problem("request", path, f"{path}: diameter is a positive number in mm, axis is \"x\", \"y\", \"z\" or a direction [x, y, z], position is a point [x, y, z] on the axis in mm, id has at most 40 letters, digits, '_' or '-'."))
        elif any(h["id"] == name for h in out["holes"]):
            problems.append(Problem("request", path, f"{path}: the id {name} is used twice."))
        else:
            out["holes"].append({"id": name, "diameter": hole["diameter"], "axis": axis, "position": hole["position"]})
    return out


def script(document: dict[str, Any]) -> dict[str, Any]:
    """The optional request of a script: what it reads as `parameters`, and the dimensions its result must have."""
    problems = [Problem("request", key[:64], f"Unknown key {key[:64]}.") for key in document if key not in ("parameters", "expect")]
    parameters = _parameters(document.get("parameters", {}), problems)
    expect = _expect(document.get("expect", {}), problems)
    if problems:
        raise Refused(problems)
    return {"parameters": parameters, "expect": expect}


def changes(document: dict[str, Any]) -> list[dict[str, Any]]:
    problems: list[Problem] = []
    for key in document:
        if key != "changes":
            problems.append(Problem("request", key, f"Unknown key {key}."))
    items = document.get("changes")
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_CHANGES:
        problems.append(Problem("request", "changes", f"changes must be a list of 1..{MAX_CHANGES} {{target, value}} objects."))
        items = []
    out = []
    for index, item in enumerate(items):
        path = f"changes[{index}]"
        if not isinstance(item, dict) or set(item) != {"target", "value"}:
            problems.append(Problem("request", path, f"{path} must be an object with exactly target and value."))
            continue
        target, value = item["target"], item["value"]
        if not isinstance(target, str) or not TARGET.fullmatch(target):
            problems.append(Problem("request", f"{path}.target", f"{path}.target must be <Object>.<Property>, <Spreadsheet>.<alias> or <Sketch>.Constraints.<name>."))
            continue
        if not (isinstance(value, bool) or isinstance(value, str) and 0 < len(value) <= 64
                or isinstance(value, (int, float)) and math.isfinite(value)):
            problems.append(Problem("request", f"{path}.value", f"{path}.value must be a number, true or false, or a text such as \"14 mm\" (at most 64 characters)."))
            continue
        if any(c["target"] == target for c in out):
            problems.append(Problem("request", f"{path}.target", f"{target} is changed twice."))
            continue
        out.append({"target": target, "value": value})
    if problems:
        raise Refused(problems)
    return out
