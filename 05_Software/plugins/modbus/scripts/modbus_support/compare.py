"""compare: two run folders of read or capture, point by point, without device contact (spec REQ-DATA-50e0a9b5
section 5, REQ-FUNC-63a54b9e).

A read contributes each point's `value`, a capture each point's `mean` (for a bit, the share of true samples). The candidate's
tolerance decides: |candidate - baseline| > tolerance is `fail`; a point in one run only, or a bit against a number,
is `not-evaluated`.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import FORMAT, KIND, workspace
from .report import problem, refused

LIMIT_BYTES = 4 * 1024 * 1024


def _load(cwd: Path, spelled: Path, raw: str, option: str) -> tuple[str, dict[str, Any]]:
    try:
        folder = workspace.confined(cwd, raw, option, spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    path = folder / "result.json"
    shown = workspace.relative(cwd, folder)
    try:
        if not path.is_file() or path.stat().st_size > LIMIT_BYTES:
            raise ValueError("missing")
        document = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(document, dict) or document.get("format") != FORMAT or document.get("kind") != KIND:
            raise ValueError("kind")
        if document.get("operation") not in ("read", "capture"):
            raise ValueError("operation")
    except (OSError, ValueError) as error:
        raise refused("run-invalid", f"{option} '{shown}' holds no modbus-tool read or capture result.json.") from error
    return shown, document


def _values(document: dict[str, Any]) -> dict[str, tuple[Any, float]]:
    """name -> (value, tolerance) of a read or capture result."""
    points = [item for item in document.get("points") or [] if isinstance(item, dict) and isinstance(item.get("name"), str)]
    stats = (document.get("capture") or {}).get("stats") or {}
    values: dict[str, tuple[Any, float]] = {}
    for item in points:
        name = item["name"]
        tolerance = item.get("tolerance", 0)
        if document.get("operation") == "read":
            if "value" in item:
                values[name] = (item["value"], tolerance)
        elif isinstance(stats.get(name), dict) and "mean" in stats[name]:
            values[name] = (stats[name]["mean"], tolerance)
    return values


def run(cwd: Path, spelled: Path, args: Any, document: dict[str, Any]) -> None:
    base_path, baseline = _load(cwd, spelled, args.baseline, "--baseline")
    cand_path, candidate = _load(cwd, spelled, args.candidate, "--candidate")
    document["baseline"] = {"path": base_path, "runId": baseline.get("runId"), "operation": baseline.get("operation")}
    document["candidate"] = {"path": cand_path, "runId": candidate.get("runId"), "operation": candidate.get("operation")}
    if (baseline.get("profile") or {}).get("sha256") != (candidate.get("profile") or {}).get("sha256"):
        document["warnings"].append(problem("profile-changed", "The two runs used different profiles; points are matched by name."))
    if (baseline.get("device") or {}).get("alias") != (candidate.get("device") or {}).get("alias"):
        document["warnings"].append(problem("device-changed", "The two runs read different devices."))
    before, after = _values(baseline), _values(candidate)
    names = list(before) + [name for name in after if name not in before]
    points = []
    for name in names:
        entry: dict[str, Any] = {"name": name}
        old = before.get(name)
        new = after.get(name)
        if old is not None:
            entry["baseline"] = old[0]
        if new is not None:
            entry["candidate"] = new[0]
            entry["tolerance"] = new[1]
        if old is None or new is None or isinstance(old[0], bool) != isinstance(new[0], bool):
            entry["check"] = "not-evaluated"
        elif isinstance(old[0], bool):
            entry["check"] = "pass" if old[0] == new[0] else "fail"
        else:
            difference = round(abs(float(new[0]) - float(old[0])), 9)
            entry["difference"] = difference
            entry["check"] = "pass" if difference <= float(new[1]) else "fail"
        points.append(entry)
    document["points"] = points
    if any(item["check"] == "fail" for item in points):
        document["status"] = "fail"
        failed = [item["name"] for item in points if item["check"] == "fail"]
        document["errors"].append(problem("difference", f"{', '.join(failed)} differ beyond the candidate's tolerance."))
