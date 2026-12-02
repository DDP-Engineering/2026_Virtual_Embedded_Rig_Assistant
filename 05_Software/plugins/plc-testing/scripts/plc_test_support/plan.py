"""The test plan `vera-plc-test-plan` format 1: shape and bounds (spec REQ-DATA-1c345177 section 2;
REQ-FUNC-7076c09d). Tags, types and requirements are checked against the application in prepare.py."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .common import refused

PLAN_LIMIT = 1024 * 1024
LIMITS = {
    "cycleMs": [1, 1000],
    "scenarios": 64,
    "stepsPerScenario": 256,
    "entriesPerStep": 32,
    "durationMs": [1, 3_600_000],
    "scenarioDurationMs": 3_600_000,
    "requirementsPerScenario": 32,
}
SCENARIO_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
TAG = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}(?:\.[A-Za-z_][A-Za-z0-9_]{0,63}){0,3}")
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
STEP_KEYS = ("set", "wait", "expect", "restart")


@dataclass
class Plan:
    name: str
    cycle: int
    scenarios: list[dict[str, Any]]


def _field(where: str, what: str) -> Exception:
    return refused("plan-field", f"plan{where} {what}.")


def _limit(where: str, what: str) -> Exception:
    return refused("plan-limit", f"plan{where} {what}.")


def _text(data: dict, key: str, where: str, high: int, required: bool = True) -> str | None:
    if key not in data and not required:
        return None
    value = data.get(key)
    if not isinstance(value, str) or not 1 <= len(value) <= high or _CONTROL.search(value):
        raise _field(f"{where}.{key}", f"must be text of 1-{high} characters without control characters")
    return value


def _duration(step: dict, key: str, where: str) -> int:
    value = step[key]
    if isinstance(value, bool) or not isinstance(value, int):
        raise _field(f"{where}.{key}", "must be an integer number of milliseconds")
    low, high = LIMITS["durationMs"]
    if not low <= value <= high:
        raise _limit(f"{where}.{key}", f"must be an integer {low}-{high} (ms)")
    return value


def _assignments(step: dict, key: str, where: str) -> dict[str, Any]:
    value = step[key]
    if not isinstance(value, dict) or not value:
        raise _field(f"{where}.{key}", "must be an object of tag: value")
    if len(value) > LIMITS["entriesPerStep"]:
        raise _limit(f"{where}.{key}", f"holds more than {LIMITS['entriesPerStep']} tags")
    for tag in value:
        if not TAG.fullmatch(tag):
            raise _field(f"{where}.{key}", f"names '{tag[:80]}', which is not a tag name (an identifier, members joined by '.')")
    return value


def _step(raw: Any, where: str) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise _field(where, "must be an object")
    kinds = [key for key in STEP_KEYS if key in raw]
    if len(kinds) != 1:
        raise _field(where, "must hold exactly one of set, wait, expect, restart")
    kind = kinds[0]
    allowed = {"expect", "within", "hold"} if kind == "expect" else {kind}
    unknown = sorted(set(raw) - allowed)
    if unknown:
        raise _field(where, f"has unknown field(s) {', '.join(unknown)[:120]} for a {kind} step")
    if kind == "set":
        return {"kind": "set", "values": _assignments(raw, "set", where)}
    if kind == "wait":
        return {"kind": "wait", "ms": _duration(raw, "wait", where)}
    if kind == "restart":
        if raw["restart"] != "cold":
            raise _field(f"{where}.restart", "must be \"cold\"")
        return {"kind": "restart", "mode": "cold"}
    if "within" in raw and "hold" in raw:
        raise _field(where, "takes within or hold, not both")
    step: dict[str, Any] = {"kind": "expect", "values": _assignments(raw, "expect", where)}
    for key in ("within", "hold"):
        if key in raw:
            step[key] = _duration(raw, key, where)
    return step


def parse(data: dict[str, Any]) -> Plan:
    unknown = sorted(set(data) - {"format", "kind", "name", "description", "cycle", "scenarios"})
    if unknown:
        raise _field("", f"has unknown field(s): {', '.join(unknown)[:200]}")
    name = _text(data, "name", "", 128) or ""
    _text(data, "description", "", 1024, required=False)
    cycle = data.get("cycle")
    if isinstance(cycle, bool) or not isinstance(cycle, int):
        raise _field(".cycle", "must be an integer number of milliseconds")
    low, high = LIMITS["cycleMs"]
    if not low <= cycle <= high:
        raise _limit(".cycle", f"must be {low}-{high} ms")
    scenarios = data.get("scenarios")
    if not isinstance(scenarios, list) or not scenarios:
        raise _field(".scenarios", "must be a non-empty list")
    if len(scenarios) > LIMITS["scenarios"]:
        raise _limit(".scenarios", f"holds more than {LIMITS['scenarios']} scenarios")
    seen: set[str] = set()
    parsed: list[dict[str, Any]] = []
    for position, raw in enumerate(scenarios):
        where = f".scenarios[{position}]"
        if not isinstance(raw, dict):
            raise _field(where, "must be an object")
        extra = sorted(set(raw) - {"id", "title", "requirements", "steps"})
        if extra:
            raise _field(where, f"has unknown field(s): {', '.join(extra)[:200]}")
        identifier = raw.get("id")
        if not isinstance(identifier, str) or not SCENARIO_ID.fullmatch(identifier):
            raise _field(f"{where}.id", "must be 1-64 letters, digits, '_' or '-', starting with a letter or digit")
        if identifier in seen:
            raise _field(f"{where}.id", f"repeats the scenario id {identifier}")
        seen.add(identifier)
        title = _text(raw, "title", where, 200)
        requirements = raw.get("requirements")
        if not isinstance(requirements, list) or not requirements or not all(isinstance(item, str) and 1 <= len(item) <= 64 for item in requirements):
            raise _field(f"{where}.requirements", "must be a non-empty list of requirement ids")
        if len(requirements) > LIMITS["requirementsPerScenario"]:
            raise _limit(f"{where}.requirements", f"holds more than {LIMITS['requirementsPerScenario']} ids")
        steps = raw.get("steps")
        if not isinstance(steps, list) or not steps:
            raise _field(f"{where}.steps", "must be a non-empty list")
        if len(steps) > LIMITS["stepsPerScenario"]:
            raise _limit(f"{where}.steps", f"holds more than {LIMITS['stepsPerScenario']} steps")
        normalised = []
        for index, step in enumerate(steps):
            normalised.append({"index": index, **_step(step, f"{where}.steps[{index}]")})
        duration = sum(step.get("ms", 0) + step.get("within", 0) + step.get("hold", 0) for step in normalised)
        if duration > LIMITS["scenarioDurationMs"]:
            raise _limit(f"{where}.steps", f"plan {duration} ms of waits, withins and holds; at most {LIMITS['scenarioDurationMs']} ms per scenario")
        parsed.append({"id": identifier, "title": title, "requirements": list(dict.fromkeys(requirements)), "steps": normalised})
    return Plan(name, cycle, parsed)
