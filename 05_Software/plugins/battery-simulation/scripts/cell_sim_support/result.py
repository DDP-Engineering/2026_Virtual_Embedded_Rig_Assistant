"""The run folder and its format 1 electrical result (spec REQ-DATA-06c0bd54 "Result document", REQ-DATA-d91d48ca
"Result mapping"). The folder is created only once the calculation finished and the result is serialised; an existing
folder is never touched (REQ-REL-6d7fb78a)."""

from __future__ import annotations

import json
import math
import os
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .errors import Refused
from .workspace import PathRefused, allowed_output, relative, results_directory, utf16_length, valid_run_id

DEFAULT_RESULTS = "electrical-automation-results"
OUTPUT_LIMIT = 11000
MAX_LIST = 2000
MAX_SUMMARY = 500  # electricalLimits.resultSummaryRows
MAX_INPUTS = 1000  # electricalLimits.resultInputs
EXIT = {"completed": 0, "incomplete": 3, "blocked": 2, "error": 4, "interrupted": 5}
PRELIMINARY = ("Physics-based simulation of one cell with the parameter set and conditions listed here: not a measured "
               "result, a lifetime or ageing prediction, or a BMS setting.")
LIMITS = [
    "One cell is simulated; a string is taken as identical, balanced cells carrying the same current or power.",
    "No degradation or ageing submodel: capacity fade, lithium plating and cycle life are not predicted.",
    "The parameter set is valid inside its declared domain; outside it a run is an extrapolation.",
    "No cell is charged, discharged or commanded and no BMS is configured: the run only calculates.",
]


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_run_id() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(2)


def emit(document: dict[str, Any]) -> None:
    text = json.dumps(document, ensure_ascii=False)
    if utf16_length(text) > OUTPUT_LIMIT:
        kept = ("format", "kind", "operation", "status", "verdict", "runId", "folder", "event", "preliminary",
                "checks", "initial", "hashes", "problems")
        text = json.dumps({key: document[key] for key in kept if key in document} | {"truncated": True},
                          ensure_ascii=False)
    print(text, flush=True)


def refusal(error: Refused) -> int:
    emit({"format": 1, "kind": "sim-refusal", "status": "refused", "problems": error.problems[:20]})
    return 2


def short(text: str, limit: int = 200) -> str:
    return text if len(text) <= limit else text[: limit - 1] + "…"


def rounded(value: float | None, digits: int = 3) -> float | None:
    return None if value is None or not math.isfinite(value) else round(value, digits)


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

    def write(self, document: dict[str, Any], report_md: str, extra: dict[str, str] | None = None) -> str:
        """Creates the folder and its files; the result is serialised first, so a failure there leaves no folder."""
        result_json = json.dumps(document, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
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
        for name, text in (("result.json", result_json), *(extra or {}).items(), ("report.md", report_md)):
            with open(self.folder / name, "x", encoding="utf-8", newline="\n") as handle:
                handle.write(text)
        return relative(self.cwd, self.folder)


def document(*, run_id: str, operation: str, status: str, started: str, preliminary: bool, engine_version: str,
             method_title: str, reference: str, model: dict[str, str] | None, inputs: list[dict[str, Any]],
             catalog: dict[str, str] | None,
             files: list[dict[str, str]], assumptions: list[str], sources: list[str], conditions: dict[str, Any],
             intermediate: list[dict[str, Any]], criteria: list[dict[str, Any]], messages: list[str],
             summary: dict[str, Any] | None) -> dict[str, Any]:
    doc: dict[str, Any] = {
        "kind": "vera-electrical-result",
        "format": 1,
        "runId": run_id,
        "producer": {"plugin": "battery-simulation", "operation": operation,
                     "engine": {"name": "PyBaMM", "version": engine_version}},
        "method": {"id": "pybamm-li-ion-1", "title": short(method_title), "reference": short(reference)},
        "status": status,
        "preliminary": preliminary,
        "startedAt": started,
        "finishedAt": now(),
        "model": model,
        "catalog": catalog,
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
    cut = [f"{len(source) - MAX_LIST} {key} entries beyond the first {MAX_LIST} are not listed."
           for key, source in (("intermediate", intermediate), ("criteria", criteria), ("messages", messages))
           if len(source) > MAX_LIST]
    if cut:
        doc["messages"] = [*doc["messages"][: MAX_LIST - len(cut)], *cut]
    if summary:
        if len(summary["rows"]) > MAX_SUMMARY:
            doc["messages"] = [*doc["messages"][: MAX_LIST - 1],
                               (f"The summary lists the first {MAX_SUMMARY} of {len(summary['rows'])} rows, in "
                                "their order (a ranking lists the best first).")]
        summary = {**summary, "rows": summary["rows"][:MAX_SUMMARY]}
        doc["summary"] = summary
    return doc


def criteria_counts(criteria: list[dict[str, Any]]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for entry in criteria:
        counts[entry["verdict"]] = counts.get(entry["verdict"], 0) + 1
    return counts
