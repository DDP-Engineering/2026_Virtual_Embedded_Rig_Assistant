"""The helper side of fit and freshness (spec REQ-DATA-e160bb28): reading kicad-tool run folders, the fit request
and the sources an earlier run recorded. Standard library only."""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

from . import workspace
from .request import Problem, Refused

DIRECTIONS = ("+x", "-x", "+y", "-y", "+z", "-z")
MAX_CONNECTORS = 32
RESULT_LIMIT = 64 * 1024 * 1024


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def kicad_run(cwd: Path, spelled: Path, raw: str, option: str, operation: str) -> tuple[Path, dict[str, Any], str]:
    """A kicad-tool run folder of `operation` and its result.json."""
    try:
        folder = workspace.confined(cwd, raw, option, spelled)
        result = workspace.regular_file(cwd, str(folder / "result.json"), option, spelled)
    except workspace.PathRefused as error:
        raise Refused([Problem("kicad-run", option, str(error))]) from error
    if result.stat().st_size > RESULT_LIMIT:
        raise Refused([Problem("kicad-run", option, f"{raw[:120]}/result.json is larger than 64 MiB.")])
    try:
        document = json.loads(result.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise Refused([Problem("kicad-run", option, f"{raw[:120]}/result.json is not readable JSON.")]) from error
    if not (isinstance(document, dict) and document.get("tool") == "kicad-tool" and document.get("format") == 1
            and document.get("operation") == operation and document.get("status") == "completed"):
        raise Refused([Problem("kicad-run", option, f"{raw[:120]} is not a completed kicad-tool {operation} run.")])
    return folder, document, workspace.relative(cwd, folder)


def board_sha(document: dict[str, Any]) -> str | None:
    for item in (document.get("project") or {}).get("files") or []:
        if isinstance(item, dict) and item.get("role") == "board":
            return item.get("sha256")
    return None


def board_facts(document: dict[str, Any], option: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    board = ((document.get("summary") or {}).get("board")) or {}
    footprints, dimensions = board.get("footprints"), board.get("dimensions")
    if (not isinstance(footprints, list) or not isinstance(dimensions, dict)
            or not all(_number(dimensions.get(k)) and dimensions[k] > 0 for k in ("width", "height", "thickness"))):
        raise Refused([Problem("kicad-run", option, "The inspect run has no board facts (footprints, width, height, thickness); inspect a project with a board.")])
    for item in footprints:
        if not (isinstance(item, dict) and isinstance(item.get("reference"), str) and _number(item.get("x")) and _number(item.get("y"))):
            raise Refused([Problem("kicad-run", option, "A footprint of the inspect run has no reference or numeric position.")])
    keep = ("reference", "value", "libId", "layer", "x", "y", "rotation", "excludeFromBom", "dnp", "attributes")
    return [{k: f.get(k) for k in keep} for f in footprints if isinstance(f, dict)], dimensions


def step_file(cwd: Path, spelled: Path, folder: Path, document: dict[str, Any], option: str) -> Path:
    """The STEP of an export run: its artifact path below the run folder (kicad-tool records it from its own cwd)."""
    summary = document.get("summary") or {}
    if summary.get("kind") != "step":
        raise Refused([Problem("kicad-run", option, "The export run is not a STEP export (kicad-tool export --kind step).")])
    run_id = str(document.get("runId", ""))
    for item in document.get("artifacts") or []:
        path = item.get("path", "") if isinstance(item, dict) else ""
        if isinstance(item, dict) and item.get("kind") == "export-step" and f"/{run_id}/" in f"/{path}":
            below = f"/{path}".split(f"/{run_id}/", 1)[1]
            try:
                return workspace.regular_file(cwd, str(folder / below), option, spelled)
            except workspace.PathRefused as error:
                raise Refused([Problem("kicad-run", option, str(error))]) from error
    raise Refused([Problem("kicad-run", option, "The export run lists no STEP file.")])


def board_file(cwd: Path, spelled: Path, document: dict[str, Any]) -> tuple[Path, str] | None:
    """The KiCad board the inspect run read, when it still lies where kicad-tool found it (kicad-tool records project
    files relative to the working directory it ran in, the workbench)."""
    for item in (document.get("project") or {}).get("files") or []:
        if isinstance(item, dict) and item.get("role") == "board" and isinstance(item.get("path"), str):
            try:
                path = workspace.confined(cwd, item["path"], "board", spelled)
            except workspace.PathRefused:
                return None
            return (path, workspace.relative(cwd, path)) if path.is_file() else None
    return None


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def request(document: dict[str, Any], footprints: list[dict[str, Any]]) -> dict[str, Any]:
    problems: list[Problem] = []
    allowed = {"origin", "rotation", "clearance", "tolerance", "holeTolerance", "connectors"}
    for key in document:
        if key not in allowed:
            problems.append(Problem("request", key, f"Unknown key {key}."))
    out: dict[str, Any] = {"clearance": 0.5, "tolerance": 0.2, "holeTolerance": 0.1, "rotation": 0, "connectors": []}
    origin = document.get("origin")
    if origin is not None:
        if not (isinstance(origin, list) and len(origin) == 3 and all(_number(v) for v in origin)):
            problems.append(Problem("request", "origin", "origin must be [x, y, z] in mm (the board's lower-left-bottom corner in the enclosure)."))
        else:
            out["origin"] = [float(v) for v in origin]
    if "rotation" in document:
        if document["rotation"] not in (0, 90, 180, 270) or isinstance(document["rotation"], bool):
            problems.append(Problem("request", "rotation", "rotation must be 0, 90, 180 or 270 (degrees about Z)."))
        else:
            out["rotation"] = int(document["rotation"])
    for key, positive in (("clearance", False), ("tolerance", False), ("holeTolerance", True)):
        if key in document:
            value = document[key]
            if not _number(value) or value < 0 or (positive and value == 0):
                problems.append(Problem("request", key, f"{key} must be a number of mm {'greater than 0' if positive else 'not below 0'}."))
            else:
                out[key] = float(value)
    references = {f.get("reference") for f in footprints}
    connectors = document.get("connectors", [])
    if not isinstance(connectors, list) or len(connectors) > MAX_CONNECTORS:
        problems.append(Problem("request", "connectors", f"connectors must be a list of at most {MAX_CONNECTORS} {{ref, direction}} objects."))
        connectors = []
    for index, item in enumerate(connectors):
        path = f"connectors[{index}]"
        if not isinstance(item, dict) or not {"ref", "direction"} <= set(item) or not set(item) <= {"ref", "direction", "depth"}:
            problems.append(Problem("request", path, f"{path} must be {{ref, direction, depth?}}."))
            continue
        if item["ref"] not in references:
            problems.append(Problem("connector", f"{path}.ref", f"The inspected board has no footprint {str(item['ref'])[:40]}."))
            continue
        if item["direction"] not in DIRECTIONS:
            problems.append(Problem("request", f"{path}.direction", f"{path}.direction must be one of {', '.join(DIRECTIONS)}."))
            continue
        depth = item.get("depth")
        if depth is not None and (not _number(depth) or depth <= 0):
            problems.append(Problem("request", f"{path}.depth", f"{path}.depth must be a positive number of mm."))
            continue
        out["connectors"].append({"ref": item["ref"], "direction": item["direction"], **({"depth": float(depth)} if depth else {})})
    if problems:
        raise Refused(problems)
    return out


def freshness(cwd: Path, spelled: Path, raw: str) -> dict[str, Any]:
    """Rehashes the sources an earlier run recorded; writes nothing."""
    try:
        folder = workspace.confined(cwd, raw, "--run", spelled)
        result = workspace.regular_file(cwd, str(folder / "result.json"), "--run", spelled)
        document = json.loads(result.read_text(encoding="utf-8"))
    except (workspace.PathRefused, OSError, ValueError) as error:
        raise Refused([Problem("run", "--run", f"{raw[:120]} holds no readable freecad-tool result.json.")]) from error
    if not isinstance(document, dict) or document.get("kind") != "freecad-result" or document.get("format") != 1:
        raise Refused([Problem("run", "--run", f"{raw[:120]} is not a freecad-tool run folder.")])
    entries = [dict(s) for s in document.get("sources") or [] if isinstance(s, dict)]
    origin = document.get("request") or {}
    if isinstance(origin, dict) and origin.get("origin") == "file" and origin.get("path"):
        entries.append({"path": origin["path"], "role": "request", "sha256": origin.get("sha256")})
    changed = []
    for entry in entries:
        try:
            path = workspace.regular_file(cwd, str(entry.get("path", "")), "source", spelled)
            reason = None if sha256(path) == entry.get("sha256") else "changed"
        except workspace.PathRefused:
            reason = "missing"
        if reason:
            changed.append({"path": entry.get("path"), "role": entry.get("role"), "reason": reason})
    return {"run": workspace.relative(cwd, folder), "operation": document.get("operation"), "runId": document.get("runId"),
            "status": "stale" if changed else "current", "sources": len(entries), "changed": changed}
