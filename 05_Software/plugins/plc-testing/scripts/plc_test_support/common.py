"""Refusals, bounded JSON files, atomic writes, run folders and the printed document (spec REQ-DATA-1c345177 section 1)."""

from __future__ import annotations

import hashlib
import json
import math
import os
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import FORMAT, KIND, TOOL, VERSION, workspace

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "electrical-automation-results"
EXIT = {"ok": 0, "prepared": 0, "pass": 0, "fail": 1, "blocked": 2, "incomplete": 3, "error": 3}


class Refused(Exception):
    """Refused before any run folder exists: `{code, message}` problems, exit 2."""

    def __init__(self, problems: list[dict[str, Any]]) -> None:
        super().__init__(problems[0]["message"] if problems else "refused")
        self.problems = problems


def problem(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def refused(code: str, message: str, **extra: Any) -> Refused:
    return Refused([problem(code, message, **extra)])


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _no_constant(name: str) -> Any:
    raise ValueError(f"{name} is not a JSON number")


def _finite(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f"{text[:40]} does not fit a finite number")
    return value


def _bounded(text: str) -> int:
    if len(text) > 40:
        raise ValueError(f"{text[:40]}... is too long a number")
    return int(text)


def parse_json(raw: bytes, shown: str, code: str) -> Any:
    try:
        return json.loads(raw.decode("utf-8"), parse_constant=_no_constant, parse_float=_finite, parse_int=_bounded)
    except (UnicodeDecodeError, ValueError, RecursionError) as error:
        raise refused(code, f"{shown} is not UTF-8 JSON: {str(error)[:200]}.") from error


def read_bytes(file: Path, shown: str, limit: int, code: str) -> bytes:
    try:
        if not file.is_file():
            raise refused(code, f"{shown} is missing or not a file.")
        size = file.stat().st_size
        if size > limit:
            raise refused(code, f"{shown} has {size} bytes; at most {limit} are read.")
        return file.read_bytes()
    except OSError as error:
        raise refused(code, f"{shown} cannot be read: {error.strerror or error}.") from error


def load_json(file: Path, shown: str, limit: int, code: str, kind: str | None = None) -> tuple[dict[str, Any], bytes]:
    """A UTF-8 JSON object of at most `limit` bytes with format 1 (and `kind`, when given), and its bytes."""
    raw = read_bytes(file, shown, limit, code)
    data = parse_json(raw, shown, code)
    if not isinstance(data, dict):
        raise refused(code, f"{shown} must hold one JSON object.")
    if kind is not None and data.get("kind") != kind:
        raise refused(code, f"{shown}: kind must be {kind}, not {str(data.get('kind'))[:60]}.")
    if data.get("format") != 1 or isinstance(data.get("format"), bool):
        raise refused(code, f"{shown}: format must be 1.")
    return data, raw


def dumps(document: Any) -> bytes:
    return (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def write_bytes(path: Path, data: bytes, exclusive: bool = True) -> None:
    if exclusive:
        with open(path, "xb") as handle:
            handle.write(data)
        return
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_bytes(data)
    os.replace(temporary, path)


def stamp(moment: datetime | None = None) -> str:
    moment = moment or datetime.now(timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def new_run_id(operation: str) -> str:
    return f"{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-plctest-{operation}-{secrets.token_hex(2)}"


def confined_folder(cwd: Path, spelled: Path, raw: str, option: str, code: str) -> Path:
    try:
        folder = workspace.confined(cwd, raw, option, spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    if not folder.is_dir():
        raise refused(code, f"{option} {raw[:120]} is not a folder.")
    return folder


def confined_file(cwd: Path, spelled: Path, raw: str, option: str) -> Path:
    try:
        return workspace.regular_file(cwd, raw, option, spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error


def planned_folder(cwd: Path, spelled: Path, results_dir: str, run_id: str | None, operation: str) -> tuple[Path, Path, str]:
    """The results folder and the run folder a write operation will create; refused when it exists already."""
    if run_id is not None and not workspace.valid_run_id(run_id):
        raise refused("arguments", "--run-id takes 1-64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit.")
    try:
        results = workspace.results_directory(cwd, results_dir, spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    run_id = run_id or new_run_id(operation)
    folder = results / run_id
    if folder.exists():
        raise refused("run-exists", f"The run folder {workspace.relative(cwd, folder)} already exists; choose another --run-id.")
    return results, folder, run_id


def create_folder(cwd: Path, results: Path, folder: Path) -> None:
    results.mkdir(parents=True, exist_ok=True)
    if not workspace.allowed_output(cwd, results):
        raise refused("path", "--results-dir resolves outside the working directory or into .vera.")
    try:
        folder.mkdir()
    except FileExistsError as error:
        raise refused("run-exists", f"The run folder {workspace.relative(cwd, folder)} already exists; choose another --run-id.") from error


def header(operation: str, started: str) -> dict[str, Any]:
    return {"format": FORMAT, "kind": KIND, "tool": TOOL, "version": VERSION, "operation": operation, "startedAt": started, "status": "ok", "errors": [], "warnings": []}


def emit(document: dict[str, Any]) -> None:
    """One JSON document on stdout, long lists cut from the end until it fits OUTPUT_LIMIT UTF-16 units; the run
    folder keeps everything."""
    shown = json.loads(json.dumps(document))

    def render() -> str:
        return json.dumps(shown, ensure_ascii=False, indent=2) + "\n"

    def size() -> int:
        return len(render().encode("utf-16-le")) // 2

    def lists(node: Any, path: str) -> list[tuple[str, list[Any]]]:
        found: list[tuple[str, list[Any]]] = []
        if isinstance(node, dict):
            for key, value in node.items():
                found += lists(value, f"{path}.{key}" if path else key)
        elif isinstance(node, list):
            found.append((path, node))
            for item in node:
                found += lists(item, path)
        return found

    if size() > OUTPUT_LIMIT:
        for key, items in sorted(lists(shown, ""), key=lambda entry: -len(json.dumps(entry[1]))):
            while items and size() > OUTPUT_LIMIT:
                omitted = shown.setdefault("omittedFromOutput", {})
                omitted[key] = omitted.get(key, 0) + 1
                items.pop()
            if size() <= OUTPUT_LIMIT:
                break
    sys.stdout.write(render())
    sys.stdout.flush()
