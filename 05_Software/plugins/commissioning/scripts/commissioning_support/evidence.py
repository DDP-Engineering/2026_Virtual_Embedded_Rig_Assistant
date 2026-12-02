"""Binding a modbus-tool or opcua-tool result document to a prepared step, and the verdict it gives (spec
REQ-DATA-dbe88ed7 section 2.6; REQ-FUNC-e9559aa4, REQ-FUNC-6fb9271f, REQ-REL-7e2d3347).

The document is evidence only when it is the result of exactly the command the step stands for: same tool and
operation, same registry alias, same point (and written value), the profile frozen at start, produced after the step
was prepared and never recorded before. An interrupted write whose physical state is unknown becomes a hold; nothing
here ever repeats a command.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from .jsonfile import Loaded, refused

EVIDENCE_LIMIT = 8 * 1024 * 1024
KINDS = {"modbus": "modbus-tool-result", "opcua": "opcua-tool-result"}
STATUSES = ("pass", "fail", "blocked", "incomplete", "error")


@dataclass
class Outcome:
    verdict: str
    reason: str
    physical: str
    hold: bool = False
    clears: bool = False
    value: Any = None


def _alias(document: dict[str, Any], tool: str) -> Any:
    holder = document.get("device" if tool == "modbus" else "server")
    return holder.get("alias") if isinstance(holder, dict) else None


def _same(left: Any, right: Any) -> bool:
    if isinstance(left, bool) or isinstance(right, bool):
        return left is right
    if isinstance(left, (int, float)) and isinstance(right, (int, float)):
        return math.isclose(left, right, rel_tol=0, abs_tol=1e-9)
    return left == right


def _point(document: dict[str, Any], name: str) -> dict[str, Any] | None:
    points = document.get("points")
    if not isinstance(points, list):
        return None
    return next((item for item in points if isinstance(item, dict) and item.get("name") == name), None)


def bind(loaded: Loaded, step: dict[str, Any], prepared_at: str, profile_sha256: str, used: set[str]) -> None:
    document = loaded.data
    action = step["action"]
    where = f"{loaded.path} is not the result of step {step['id']}"
    if document.get("kind") != KINDS[action["tool"]]:
        raise refused("evidence-mismatch", f"{where}: kind {str(document.get('kind'))[:60]} instead of {KINDS[action['tool']]}.")
    if document.get("operation") != action["operation"]:
        raise refused("evidence-mismatch", f"{where}: operation {str(document.get('operation'))[:40]} instead of {action['operation']}.")
    if _alias(document, action["tool"]) != action["resource"]:
        raise refused("evidence-mismatch", f"{where}: resource {str(_alias(document, action['tool']))[:60]} instead of {action['resource']}.")
    status = document.get("status")
    if status not in STATUSES:
        raise refused("evidence-mismatch", f"{where}: status {str(status)[:40]} is not a result status.")
    if action["operation"] == "write":
        write = document.get("write")
        if isinstance(write, dict):
            if write.get("point") != action["point"] or not _same(write.get("value"), action["value"]):
                raise refused("evidence-mismatch", f"{where}: it writes {str(write.get('point'))[:60]} = {str(write.get('value'))[:60]}.")
        elif status != "blocked":
            raise refused("evidence-mismatch", f"{where}: it records no write.")
    else:
        names = {item.get("name") for item in document.get("points") or [] if isinstance(item, dict)}
        if (status == "pass" or names) and action["point"] not in names:
            raise refused("evidence-mismatch", f"{where}: it holds no value of point {action['point']}.")
    profile = document.get("profile")
    if isinstance(profile, dict) and profile.get("sha256"):
        if profile["sha256"] != profile_sha256:
            raise refused("profile-changed", f"{loaded.path} used a profile with SHA-256 {str(profile['sha256'])[:12]}, the run froze {profile_sha256[:12]}.")
    elif status != "blocked":
        raise refused("evidence-mismatch", f"{where}: it names no profile.")
    if loaded.sha256 in used:
        raise refused("evidence-reused", f"{loaded.path} was already recorded in this run; run the step again for a new attempt.")
    started = document.get("startedAt")
    if not isinstance(started, str):
        raise refused("evidence-mismatch", f"{where}: it has no startedAt.")
    if started < prepared_at:
        raise refused("evidence-stale", f"{loaded.path} started at {started[:30]}, before the step was prepared at {prepared_at}.")


def meets(value: Any, expect: dict[str, Any]) -> bool:
    """Whether a value meets an expectation: booleans and texts exactly, numbers within tolerance and limits."""
    if "equals" in expect:
        wanted = expect["equals"]
        if isinstance(wanted, bool) or isinstance(value, bool):
            if not (isinstance(wanted, bool) and isinstance(value, bool) and wanted is value):
                return False
        elif isinstance(wanted, str) or isinstance(value, str):
            if value != wanted:
                return False
        elif not isinstance(value, (int, float)) or abs(value - wanted) > expect.get("tolerance", 0) + 1e-9:
            return False
    numeric = isinstance(value, (int, float)) and not isinstance(value, bool)
    if "min" in expect and not (numeric and value >= expect["min"]):
        return False
    return not ("max" in expect and not (numeric and value <= expect["max"]))


def _first_error(document: dict[str, Any], fallback: str) -> str:
    errors = document.get("errors")
    if isinstance(errors, list):
        for item in errors:
            if isinstance(item, dict) and isinstance(item.get("code"), str):
                return item["code"][:64]
    return fallback


def evaluate(document: dict[str, Any], step: dict[str, Any]) -> Outcome:
    action = step["action"]
    status = document["status"]
    lifecycle = document.get("lifecycle")
    physical = lifecycle.get("physical") if isinstance(lifecycle, dict) else None
    physical = physical if physical in ("unchanged", "pending", "confirmed", "unknown") else "unknown"
    write = action["operation"] == "write"
    unknown = write and physical in ("unknown", "pending")
    if status == "pass":
        if write:
            entry = document.get("write") or {}
            if entry.get("readback") == "confirmed":
                return Outcome("pass", "readback-confirmed", physical, clears=True)
            return Outcome("blocked", "readback-not-evaluated", physical, hold=unknown)
        if action["operation"] == "read":
            point = _point(document, action["point"]) or {}
            severity = (point.get("status") or {}).get("severity") if isinstance(point.get("status"), dict) else "good"
            value = point.get("value")
            if severity == "uncertain":
                return Outcome("blocked", "quality-uncertain", physical, clears=True, value=value)
            if severity not in (None, "good"):
                return Outcome("fail", "quality-bad", physical, clears=True, value=value)
            verdict = "pass" if meets(value, step["expect"]) else "fail"
            return Outcome(verdict, "expectation-met" if verdict == "pass" else "expectation-not-met", physical, clears=True, value=value)
        holder = document.get("capture" if action["tool"] == "modbus" else "subscription")
        stats = ((holder or {}).get("stats") or {}).get(action["point"]) if isinstance(holder, dict) else None
        if not isinstance(stats, dict) or not stats.get("samples"):
            return Outcome("blocked", "no-samples", physical, clears=True)
        # opcua-tool counts samples by status severity and ends pass even with bad ones.
        if stats.get("bad"):
            return Outcome("fail", "quality-bad", physical, clears=True)
        if stats.get("uncertain"):
            return Outcome("blocked", "quality-uncertain", physical, clears=True)
        if not all(isinstance(stats.get(key), (int, float)) and not isinstance(stats.get(key), bool) for key in ("min", "max")):
            return Outcome("blocked", "no-statistics", physical, clears=True)
        expect = step["expect"]
        within = all(
            isinstance(stats.get(key), (int, float)) and meets(stats[key], {k: expect[k] for k in ("min", "max") if k in expect})
            for key in ("min", "max")
        )
        return Outcome("pass" if within else "fail", "expectation-met" if within else "expectation-not-met", physical, clears=True, value={"min": stats.get("min"), "max": stats.get("max")})
    if status == "fail":
        return Outcome("fail", _first_error(document, "fail"), physical, hold=unknown)
    if status == "blocked":
        return Outcome("blocked", _first_error(document, "blocked"), physical)
    return Outcome("blocked", _first_error(document, status), physical, hold=unknown)
