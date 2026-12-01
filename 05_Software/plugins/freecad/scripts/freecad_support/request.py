"""Strict reading of freecad-tool requests (spec REQ-DATA-10208140 §4): JSON, generate templates and modify changes.
Every problem found in one pass is reported together."""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from typing import Any

from . import templates

MAX_CHANGES = 64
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
    """A generate request: (template, parameters in mm). Request problems first, then the template's rules."""
    template, params, issues = templates.read(document)
    if issues:
        raise Refused([Problem(code, path, message) for code, path, message in issues])
    broken = templates.rules(template, params)
    if broken:
        raise Refused([Problem(code, path, message) for code, path, message in broken])
    return template, params


def changes(document: dict[str, Any]) -> list[dict[str, Any]]:
    """A modify request: the changes, each {target, value}; units and targets are checked inside FreeCAD."""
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
