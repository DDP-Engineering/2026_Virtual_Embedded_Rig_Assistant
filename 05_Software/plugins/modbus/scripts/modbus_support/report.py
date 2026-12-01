"""Result documents, run folders, stdout output and Markdown reports of modbus-tool (spec REQ-DATA-50e0a9b5 section 8)."""

from __future__ import annotations

import json
import os
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import FORMAT, KIND, TOOL, VERSION, workspace

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "electrical-automation-results"
EXIT = {"pass": 0, "fail": 1, "blocked": 2, "incomplete": 3, "error": 3}


class Refused(Exception):
    """Blocked before any request that could change the device: `{code, message}` problems."""

    def __init__(self, problems: list[dict[str, Any]], **fields: Any) -> None:
        super().__init__(problems[0]["message"] if problems else "refused")
        self.problems = problems
        self.fields = fields


class Ended(Exception):
    """An operation that ended with `status` (fail, incomplete or error) after it reached the device."""

    def __init__(self, status: str, code: str, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.status = status
        self.problem = problem(code, message, **extra)


def problem(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def refused(code: str, message: str) -> Refused:
    return Refused([problem(code, message)])


def stamp(moment: datetime | None = None) -> str:
    moment = moment or datetime.now(timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def new_run_id(operation: str) -> str:
    return f"{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-{operation}-{secrets.token_hex(2)}"


def header(operation: str, started: str) -> dict[str, Any]:
    return {
        "format": FORMAT,
        "kind": KIND,
        "tool": TOOL,
        "version": VERSION,
        "operation": operation,
        "startedAt": started,
        "status": "pass",
        "errors": [],
        "warnings": [],
    }


def run_folder(cwd: Path, spelled: Path, results_dir: str, run_id: str) -> Path:
    """Creates `<results-dir>/<run-id>` exclusively inside the working directory and outside `.vera`."""
    try:
        results = workspace.results_directory(cwd, results_dir, spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    folder = results / run_id
    if folder.exists():
        raise refused("run-exists", f"The run folder {workspace.relative(cwd, folder)} exists already; choose another --run-id.")
    results.mkdir(parents=True, exist_ok=True)
    try:
        folder.mkdir()
    except FileExistsError as error:
        raise refused("run-exists", f"The run folder {workspace.relative(cwd, folder)} exists already.") from error
    if not workspace.allowed_output(cwd, folder):
        folder.rmdir()
        raise refused("path", "--results-dir resolves outside the working directory or into .vera.")
    return folder


def write_json(path: Path, document: dict[str, Any]) -> None:
    """Written aside and renamed, so a killed helper never leaves half a document."""
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    os.replace(temporary, path)


def _cell(value: Any) -> str:
    return str(value).replace("|", "\\|").replace("\n", " ")


def markdown(document: dict[str, Any]) -> str:
    lines = [f"# modbus-tool {document.get('operation', '')}: {document.get('status', '')}", ""]
    for key, label in (("runId", "Run"), ("startedAt", "Started"), ("finishedAt", "Finished")):
        if document.get(key):
            lines.append(f"- {label}: `{document[key]}`")
    device = document.get("device")
    if isinstance(device, dict):
        lines.append(f"- Device: `{device.get('alias')}`, {device.get('transport')} `{device.get('endpoint')}`, unit {device.get('unit')}")
    profile = document.get("profile")
    if isinstance(profile, dict):
        lines.append(f"- Profile: `{_cell(profile.get('path'))}` ({profile.get('name')}), sha256 `{profile.get('sha256')}`")
    identity = document.get("identity")
    if isinstance(identity, dict) and identity.get("reported"):
        lines.append(f"- Identity: {_cell(json.dumps(identity.get('reported'), sort_keys=True))}, matches {identity.get('matches')}")
    write = document.get("write")
    if isinstance(write, dict):
        lines.append(f"- Write `{write.get('point')}` = `{write.get('value')}` (FC {write.get('function')}), readback {write.get('readback')}")
    lifecycle = document.get("lifecycle")
    if isinstance(lifecycle, dict):
        lines.append(f"- Physical state: {lifecycle.get('physical')}")
    lines.append("")
    points = [item for item in document.get("points") or [] if isinstance(item, dict)]
    if points and document.get("operation") != "compare":
        lines += ["| Point | Table | Address | FC | Words | Value | Unit |", "|---|---|---|---|---|---|---|"]
        lines += [
            f"| {item.get('name')} | {item.get('table')} | {item.get('address')} (PDU {item.get('pdu')}) | {item.get('function')} | {' '.join(item.get('words') or [])} | {_cell(item.get('value', ''))} | {_cell(item.get('unit') or '')} |"
            for item in points
        ]
        lines.append("")
    if points and document.get("operation") == "compare":
        lines += ["| Point | Baseline | Candidate | Difference | Tolerance | Check |", "|---|---|---|---|---|---|"]
        lines += [
            f"| {item.get('name')} | {_cell(item.get('baseline'))} | {_cell(item.get('candidate'))} | {_cell(item.get('difference'))} | {_cell(item.get('tolerance'))} | {item.get('check')} |"
            for item in points
        ]
        lines.append("")
    capture = document.get("capture")
    if isinstance(capture, dict):
        lines += [f"Capture: {capture.get('rows')} rows in `{capture.get('file')}`.", ""]
        stats = capture.get("stats") or {}
        if stats:
            lines += ["| Point | Samples | Missing | Min | Max | Mean | Last |", "|---|---|---|---|---|---|---|"]
            lines += [
                f"| {name} | {item.get('samples')} | {item.get('missing')} | {item.get('min', '')} | {item.get('max', '')} | {item.get('mean', '')} | {item.get('last', '')} |"
                for name, item in stats.items()
            ]
            lines.append("")
    for key, title in (("errors", "Errors"), ("warnings", "Warnings")):
        items = document.get(key) or []
        if items:
            lines += [f"## {title}", ""] + [f"- {item.get('code')}: {_cell(item.get('message', ''))}" for item in items] + [""]
    return "\n".join(lines).rstrip() + "\n"


def write(folder: Path, document: dict[str, Any]) -> None:
    write_json(folder / "result.json", document)
    (folder / "report.md").write_text(markdown(document), encoding="utf-8", newline="\n")


def emit(document: dict[str, Any]) -> None:
    """One JSON document on stdout, long lists and the per-point capture statistics cut from the end until it fits
    OUTPUT_LIMIT UTF-16 units; result.json keeps them whole."""
    shown = json.loads(json.dumps(document))

    def render() -> str:
        return json.dumps(shown, ensure_ascii=False, indent=2) + "\n"

    def size() -> int:
        return len(render().encode("utf-16-le")) // 2

    profile = shown.get("profile") if isinstance(shown.get("profile"), dict) else {}
    lists = [("frames", shown.get("frames")), ("points", shown.get("points")), ("profile.points", profile.get("points")), ("warnings", shown.get("warnings")), ("errors", shown.get("errors"))]
    capture = shown.get("capture") if isinstance(shown.get("capture"), dict) else {}
    lists.insert(3, ("capture.stats", capture.get("stats")))
    for key, items in lists:
        while isinstance(items, (list, dict)) and items and size() > OUTPUT_LIMIT:
            shown.setdefault("omittedFromOutput", {})[key] = shown.get("omittedFromOutput", {}).get(key, 0) + 1
            if isinstance(items, list):
                items.pop()
            else:
                items.pop(next(reversed(items)))
    sys.stdout.write(render())
    sys.stdout.flush()
