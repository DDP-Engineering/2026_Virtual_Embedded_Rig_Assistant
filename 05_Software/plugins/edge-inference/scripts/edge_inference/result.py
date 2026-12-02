"""The format 1 result document `inference-result` and its run folder (spec REQ-DATA-b423f4c6 section 4).

The run status (completed, incomplete, blocked, error, interrupted) says whether the run produced its result; the
verdict (pass, fail, unknown, not-evaluated) is the technical judgement of an operation that evaluates one. A missing
input never becomes a pass.
"""

from __future__ import annotations

import hashlib
import json
import os
import platform
import secrets
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from . import VERSION
from .errors import Problem, Refused
from .workspace import PathRefused, allowed_output, results_directory, utf16_length, valid_run_id

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "vision-results"
KIND = "inference-result"
TOOL = "edge-inference"
REFUSAL = "inference-refusal"
# Rank of the statuses: a later one replaces an earlier one, never the reverse.
ORDER = ["completed", "incomplete", "interrupted", "blocked", "error"]
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
# The run this process is writing; cli.main finishes it with status error after an unexpected exception.
CURRENT: "Result | None" = None
BULKY = ("artifacts", "images", "criteria", "disagreements", "examples")


def now() -> str:
    moment = datetime.now(timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def ulid() -> str:
    """A ULID-like run id: 48-bit milliseconds and 80 random bits in Crockford base 32."""
    value = (int(time.time() * 1000) << 80) | secrets.randbits(80)
    return "".join(ALPHABET[(value >> shift) & 31] for shift in range(125, -1, -5))


def host_platform() -> str:
    machine = platform.machine().lower()
    arch = "x64" if machine in ("amd64", "x86_64") else machine
    system = "windows" if sys.platform == "win32" else sys.platform
    return f"{system}-{arch}"


def emit(document: dict[str, Any]) -> None:
    text = json.dumps(document, ensure_ascii=False)
    if utf16_length(text) > OUTPUT_LIMIT:
        text = json.dumps({key: document.get(key) for key in ("format", "kind", "operation", "status", "verdict",
                                                                "result", "problems")} | {"truncated": True},
                          ensure_ascii=False)
    print(text, flush=True)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def exit_code(status: str, verdict: str) -> int:
    if status == "completed":
        return {"fail": 1, "unknown": 3}.get(verdict, 0)
    return {"incomplete": 3, "blocked": 2, "error": 4, "interrupted": 5}[status]


class Result:
    def __init__(self, operation: str, run_id: str | None) -> None:
        if run_id is not None and not valid_run_id(run_id):
            raise Refused("request", f"--run-id {run_id[:64]!r} is not a plain folder name.")
        self.document: dict[str, Any] = {
            "format": 1,
            "kind": KIND,
            "operation": operation,
            "runId": run_id or ulid(),
            "status": "completed",
            "verdict": "not-evaluated",
            "tool": {"name": TOOL, "version": VERSION},
            "host": {"platform": host_platform(), "python": platform.python_version()},
            "started": now(),
            "ended": None,
            "problems": [],
            "notes": [],
            "inputs": {},
            "artifacts": [],
        }
        self.folder: Path | None = None
        self.cwd: Path | None = None
        self.files: list[Path] = []
        self.finished = False
        global CURRENT
        CURRENT = self

    def __setitem__(self, key: str, value: Any) -> None:
        self.document[key] = value

    def __getitem__(self, key: str) -> Any:
        return self.document[key]

    def engines(self, **versions: str) -> None:
        """The versions of the engines this run computed with (OpenCV, numpy)."""
        self.document["tool"].update(versions)

    def problem(self, code: str, message: str, status: str | None = None) -> None:
        entry = {"code": code, "message": message[:400]}
        if entry not in self.document["problems"]:
            self.document["problems"].append(entry)
        if status is not None:
            self.raise_status(status)

    def note(self, code: str, message: str) -> None:
        """A default, an assumption or an observation the result rests on: it never changes the status."""
        entry = {"code": code, "message": message[:400]}
        if entry not in self.document["notes"]:
            self.document["notes"].append(entry)

    def raise_status(self, status: str) -> None:
        if ORDER.index(status) > ORDER.index(self.document["status"]):
            self.document["status"] = status

    def fail(self, problem: Problem) -> None:
        self.problem(problem.code, problem.message, problem.status)

    def create_folder(self, cwd: Path, spelled: Path, raw: str | None) -> Path:
        """A new run folder `<results-dir>/<run-id>/`, never inside .vera, never an existing one."""
        try:
            base = results_directory(cwd, raw or DEFAULT_RESULTS, spelled)
        except PathRefused as error:
            raise Refused("request", str(error)) from error
        try:
            base.mkdir(parents=True, exist_ok=True)
        except OSError as error:
            raise Refused("request", f"--results-dir cannot be created: {error.strerror or error}.") from error
        if not allowed_output(cwd, base):
            raise Refused("request", "--results-dir resolves outside the working directory or inside .vera.")
        folder = base / str(self.document["runId"])
        try:
            folder.mkdir()
        except FileExistsError as error:
            raise Refused("request", f"The run folder {folder.name} exists already; choose another --run-id.") from error
        except OSError as error:
            raise Refused("request", f"The run folder cannot be created: {error.strerror or error}.") from error
        self.folder = folder
        self.cwd = cwd
        return folder

    def relative(self, path: Path) -> str:
        assert self.cwd is not None
        try:
            return Path(os.path.relpath(path, self.cwd)).as_posix()
        except ValueError:
            return path.as_posix()

    def write_bytes(self, name: str, data: bytes) -> Path:
        """A new file of the run folder (`name` may hold one sub-folder); never overwrites."""
        assert self.folder is not None
        path = self.folder / name
        path.parent.mkdir(exist_ok=True)
        with open(path, "xb") as handle:
            handle.write(data)
        self.files.append(path)
        return path

    def write(self, name: str, text: str) -> Path:
        return self.write_bytes(name, text.replace("\r\n", "\n").encode("utf-8"))

    def write_json(self, name: str, document: Any) -> Path:
        return self.write(name, json.dumps(document, ensure_ascii=False, indent=1) + "\n")

    def finish(self, report: Callable[[dict[str, Any]], str] | None = None) -> int:
        self.finished = True
        self.document["ended"] = now()
        if self.folder is not None and self.cwd is not None:
            if report is not None:
                try:
                    self.write("report.md", report(self.document))
                except Exception as error:  # noqa: BLE001 - a report failure must not lose result.json
                    self.problem("write", f"report.md could not be written: {error}", "error")
            for path in self.files:
                data = path.read_bytes()
                self.document["artifacts"].append({"path": path.relative_to(self.folder).as_posix(),
                                                   "bytes": len(data), "sha256": sha256_bytes(data)})
            text = json.dumps(self.document, ensure_ascii=False, indent=1) + "\n"
            try:
                with open(self.folder / "result.json", "x", encoding="utf-8", newline="\n") as handle:
                    handle.write(text)
            except OSError as error:
                self.problem("write", f"result.json could not be written: {error.strerror or error}", "error")
        emit(self.summary())
        return exit_code(self.document["status"], self.document["verdict"])

    def summary(self) -> dict[str, Any]:
        """The printed document: bulky lists stay in result.json."""
        shown: dict[str, Any] = {}
        for key, value in self.document.items():
            if key in BULKY and isinstance(value, list):
                shown[key] = f"{len(value)} in result.json"
            else:
                shown[key] = value
        if self.folder is not None and self.cwd is not None:
            shown["result"] = self.relative(self.folder / "result.json")
            shown["folder"] = self.relative(self.folder)
        for key in ("notes", "problems"):
            while utf16_length(json.dumps(shown, ensure_ascii=False)) > OUTPUT_LIMIT and shown[key]:
                shown[key] = shown[key][:-1]
                shown["truncated"] = True
        return shown


def refusal(error: Refused) -> int:
    emit({"format": 1, "kind": REFUSAL, "status": "refused",
          "problems": [{"code": item["code"], "message": item["message"][:600]} for item in error.problems[:40]]})
    return 2
