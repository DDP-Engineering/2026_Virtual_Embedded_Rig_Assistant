"""The run folder and its format 1 electrical result (spec REQ-DATA-06c0bd54 "Result document", REQ-DATA-0bd14a9e
"Result mapping"). The folder is created only once the calculation finished; an existing folder is never touched."""

from __future__ import annotations

import json
import math
import os
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from . import VERSION
from .errors import Refused
from .workspace import PathRefused, allowed_output, relative, results_directory, utf16_length, valid_run_id

DEFAULT_RESULTS = "electrical-automation-results"
OUTPUT_LIMIT = 11000
MAX_LIST = 2000
MAX_GAPS = 100
EXIT = {"completed": 0, "incomplete": 3, "blocked": 2, "error": 4, "interrupted": 5}
PRELIMINARY = ("Preliminary engineering estimate from pvlib with the inputs listed here: not a yield guarantee, a "
               "verified design or a grid connection approval.")
LIMITS = [
    "No detailed 3D shading: shading enters only as the declared loss percentage.",
    ("PVWatts DC model: power scales with effective irradiance and cell temperature; low-light and spectral effects "
     "are not modelled."),
    "The weather file is one scenario (a typical year or a measured period), not a forecast.",
    ("Limit checks use the datasheet values of the project; the inverter's own protections and the grid operator's "
     "conditions are not evaluated."),
]


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_run_id() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(2)


def emit(document: dict[str, Any]) -> None:
    text = json.dumps(document, ensure_ascii=False)
    if utf16_length(text) > OUTPUT_LIMIT:
        text = json.dumps({key: document.get(key) for key in ("format", "kind", "operation", "status", "verdict",
                                                                "runId", "folder", "problems")} | {"truncated": True},
                          ensure_ascii=False)
    print(text, flush=True)


def refusal(error: Refused) -> int:
    emit({"format": 1, "kind": "pv-refusal", "status": "refused", "problems": error.problems[:20]})
    return 2


def short(text: str, limit: int = 200) -> str:
    return text if len(text) <= limit else text[: limit - 1] + "…"


def clean(value: Any) -> Any:
    """JSON-safe: NaN and infinities become null, numpy scalars plain numbers."""
    if isinstance(value, dict):
        return {key: clean(item) for key, item in value.items()}
    if isinstance(value, list):
        return [clean(item) for item in value]
    if isinstance(value, (np.floating, float)):
        return float(value) if math.isfinite(float(value)) else None
    if isinstance(value, np.integer):
        return int(value)
    return value


class RunFolder:
    """Where a writing operation will put its files; checked before the calculation, created after it."""

    def __init__(self, cwd: Path, spelled: Path, raw_dir: str | None, run_id: str | None) -> None:
        if run_id is not None and not valid_run_id(run_id):
            raise Refused(f"--run-id {run_id[:64]!r} is not a plain folder name.")
        try:
            self.root = results_directory(cwd, raw_dir or DEFAULT_RESULTS, spelled)
        except PathRefused as error:
            raise Refused(str(error)) from error
        self.cwd = cwd
        self.run_id = run_id or new_run_id()
        self.folder = self.root / self.run_id
        if self.folder.exists():
            raise Refused(f"The run folder {relative(cwd, self.folder)} exists already; choose another --run-id.")

    def write(self, document: dict[str, Any], series_csv: str, report_md: str) -> str:
        """Creates the folder and its files; the result is serialised first, so a failure there leaves no folder."""
        result_json = json.dumps(clean(document), ensure_ascii=False, indent=2, allow_nan=False) + "\n"
        try:
            self.root.mkdir(parents=True, exist_ok=True)
            if not allowed_output(self.cwd, self.root):
                raise Refused("--results-dir resolves outside the working directory or into .vera.")
            os.mkdir(self.folder)
        except FileExistsError as error:
            raise Refused(f"The run folder {relative(self.cwd, self.folder)} exists already; choose another "
                          "--run-id.") from error
        except OSError as error:
            raise Refused(f"The run folder {relative(self.cwd, self.folder)} cannot be created: "
                          f"{error.strerror or error}.") from error
        for name, text in (("result.json", result_json), ("series.csv", series_csv), ("report.md", report_md)):
            with open(self.folder / name, "x", encoding="utf-8", newline="\n") as handle:
                handle.write(text)
        return relative(self.cwd, self.folder)


def document(*, run_id: str, operation: str, status: str, started: str, engine_version: str, method_title: str,
             model: dict[str, str] | None, inputs: list[dict[str, Any]], files: list[dict[str, str]],
             assumptions: list[str], sources: list[str], conditions: dict[str, Any],
             intermediate: list[dict[str, Any]], criteria: list[dict[str, Any]], messages: list[str],
             summary: dict[str, Any] | None) -> dict[str, Any]:
    doc: dict[str, Any] = {
        "kind": "vera-electrical-result",
        "format": 1,
        "runId": run_id,
        "producer": {"plugin": "photovoltaic-design", "operation": operation,
                     "engine": {"name": "pvlib", "version": engine_version}},
        "method": {"id": "pvwatts-1", "title": short(method_title),
                   "reference": short(f"pvlib {engine_version}; pv-design {VERSION}")},
        "status": status,
        "preliminary": True,
        "startedAt": started,
        "finishedAt": now(),
        "model": model,
        "catalog": None,
        "inputs": inputs,
        "files": files,
        "assumptions": [short(text, 1000) for text in dict.fromkeys(assumptions)][:MAX_LIST],
        "sources": [short(text) for text in dict.fromkeys(sources)][:MAX_LIST],
        "conditions": conditions,
        "intermediate": intermediate[:MAX_LIST],
        "criteria": [{**entry, "title": short(entry["title"]), **({"note": short(entry["note"], 1000)}
                                                                    if "note" in entry else {})}
                     for entry in criteria][:MAX_LIST],
        "limits": LIMITS,
        "messages": [short(text, 1000) for text in messages][:MAX_LIST],
    }
    for key, source in (("intermediate", intermediate), ("criteria", criteria), ("messages", messages)):
        if len(source) > MAX_LIST:
            doc["messages"] = [*doc["messages"][: MAX_LIST - 1],
                               f"{len(source) - MAX_LIST} {key} entries beyond the first {MAX_LIST} are not listed."]
    if summary:
        doc["summary"] = summary
    return doc


def gap_messages(gaps: list[tuple[Any, int]], stamp, step_minutes: int) -> list[str]:
    """One line per gap: the start of its first interval, the end of its last, and the interval count."""
    lines = [f"Gap from {stamp(start)} to {stamp(start + pd.Timedelta(minutes=count * step_minutes))}: {count} "
             f"interval{'s' if count != 1 else ''} without valid weather data; their energy is unknown and left out "
             "of every total." for start, count in gaps[:MAX_GAPS]]
    if len(gaps) > MAX_GAPS:
        lines.append(f"... and {len(gaps) - MAX_GAPS} more gaps.")
    return lines


def series_csv(index, columns: dict[str, np.ndarray]) -> str:
    """One row per interval: time_utc and the named columns in kW, W/m² or °C; gap cells are empty."""
    names = list(columns)
    stamps = index.tz_convert("UTC").strftime("%Y-%m-%dT%H:%M:%SZ")
    data = np.column_stack([columns[name] for name in names]) if names else np.empty((len(index), 0))
    lines = [",".join(["time_utc", *names])]
    for moment, row in zip(stamps, data):
        lines.append(",".join([moment, *("" if not math.isfinite(value) else f"{value:.6f}" for value in row)]))
    return "\n".join(lines) + "\n"


def criteria_counts(criteria: list[dict[str, Any]]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for entry in criteria:
        counts[entry["verdict"]] = counts.get(entry["verdict"], 0) + 1
    return counts
