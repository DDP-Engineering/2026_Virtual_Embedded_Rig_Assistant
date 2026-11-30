"""`kicad-tool jobset`: the user's KiCad jobset, run on the work copy (spec REQ-DATA-c32834e3 §6.10).

A jobset names where its outputs go: each destination's `output_path` and each job's output names. kicad-tool
runs a rewritten copy: every destination writes below `kicad-tool-out/<n>/` inside the work copy and an absolute or
climbing job output keeps only its file name, so nothing lands next to the project or elsewhere (observed: KiCad
10.0.8 writes an archive destination's absolute path as it is). After the run every new file of the work copy
goes to the run folder under `exports/jobset/`.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any

OUT = "kicad-tool-out"
_OUTPUT_KEYS = ("output_path", "output_filename", "output_dir", "report_filename", "report_path")
_SKIP = re.compile(r"(\.kicad_prl|\.lck|fp-info-cache|-cache\.lib|\.bak)$|(^|/)_autosave-", re.IGNORECASE)


def _safe(value: str) -> str:
    """A relative path that stays below its base: absolute or climbing paths keep their last part."""
    text = value.replace("\\", "/")
    if PureWindowsPath(value).is_absolute() or PureWindowsPath(value).drive or text.startswith("/") or ".." in PurePosixPath(text).parts or "$" in text:
        name = PurePosixPath(text.rstrip("/")).name.replace("$", "_")
        return (name or "output") + ("/" if text.endswith("/") else "")
    return text


def rewrite(data: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """The jobset with every output kept inside the work copy, and what was changed."""
    notes: list[str] = []
    for index, destination in enumerate(data.get("outputs") or []):
        settings = destination.setdefault("settings", {}) if isinstance(destination, dict) else None
        if settings is None:
            continue
        original = str(settings.get("output_path", ""))
        settings["output_path"] = f"{OUT}/{index}/" + (_safe(original).lstrip("/") or "output")
        if destination.get("type") == "archive" and not settings["output_path"].lower().endswith(".zip"):
            settings["output_path"] += ".zip"
        notes.append(f"destination {index + 1} ({destination.get('description') or destination.get('type')}): '{original}' -> '{settings['output_path']}'")
    for job in data.get("jobs") or []:
        settings = job.get("settings") if isinstance(job, dict) else None
        for key in _OUTPUT_KEYS:
            if isinstance(settings, dict) and isinstance(settings.get(key), str) and settings[key]:
                safe = _safe(settings[key])
                if safe != settings[key]:
                    notes.append(f"job {job.get('description') or job.get('type')}: {key} '{settings[key]}' -> '{safe}'")
                    settings[key] = safe
    return data, notes


def snapshot(folder: Path) -> set[str]:
    found = set()
    for root, _, names in os.walk(folder):
        for name in names:
            found.add(os.path.relpath(os.path.join(root, name), folder).replace("\\", "/"))
    return found


def produced(folder: Path, before: set[str]) -> list[str]:
    return sorted(name for name in snapshot(folder) - before if not _SKIP.search(name))


def load(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text("utf-8-sig"))
    if not isinstance(data, dict):
        raise TypeError("the jobset holds no JSON object")
    return data
