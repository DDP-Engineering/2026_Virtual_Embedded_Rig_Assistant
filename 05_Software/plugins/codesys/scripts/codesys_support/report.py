"""Result documents, run folders, stdout output and Markdown reports of codesys-tool (spec REQ-DATA-8443e166 section 1)."""

from __future__ import annotations

import hashlib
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
# executed: codesys-tool test ran the whole plan; its verdict is plc-test-tool evaluate's.
EXIT = {"pass": 0, "executed": 0, "fail": 1, "blocked": 2, "incomplete": 3, "error": 3}


class Refused(Exception):
    """Blocked before any effect (before CODESYS ran, or CODESYS refused before acting): `{code, message}` problems."""

    def __init__(self, problems: list[dict[str, Any]], **fields: Any) -> None:
        super().__init__(problems[0]["message"] if problems else "refused")
        self.problems = problems
        self.fields = fields


class Ended(Exception):
    """An operation that ended with `status` (fail, incomplete or error) after CODESYS ran."""

    def __init__(self, status: str, code: str, message: str, **fields: Any) -> None:
        super().__init__(message)
        self.status = status
        self.problem = problem(code, message)
        self.fields = fields


def problem(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def refused(code: str, message: str, **fields: Any) -> Refused:
    return Refused([problem(code, message)], **fields)


def stamp(moment: datetime | None = None) -> str:
    moment = moment or datetime.now(timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def new_run_id(operation: str) -> str:
    return f"{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-codesys-{operation}-{secrets.token_hex(2)}"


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


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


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
    lines = [f"# codesys-tool {document.get('operation', '')}: {document.get('status', '')}", ""]
    for key, label in (("runId", "Run"), ("startedAt", "Started"), ("finishedAt", "Finished")):
        if document.get(key):
            lines.append(f"- {label}: `{document[key]}`")
    environment = document.get("environment")
    if isinstance(environment, dict):
        lines.append(f"- CODESYS: {environment.get('version')}, profile `{_cell(environment.get('profile'))}`, adapter script sha256 `{environment.get('scriptSha256')}`")
    project = document.get("project")
    if isinstance(project, dict):
        lines.append(f"- Project: `{_cell(project.get('path'))}` sha256 `{project.get('sha256')}`, opened as the copy `{_cell(project.get('copy'))}`")
    target = document.get("target")
    if isinstance(target, dict):
        lines.append(f"- Target: `{target.get('alias')}` ({target.get('runtime')}), gateway `{_cell(target.get('gateway'))}`, address `{target.get('address')}`, device `{_cell(target.get('deviceName'))}`")
    runtime = document.get("runtime")
    if isinstance(runtime, dict):
        lines.append(f"- Runtime: application {runtime.get('applicationState')}, identity `{runtime.get('applicationIdentity')}`, matches the build: {runtime.get('matchesBuild')}")
    boot = document.get("bootApplication")
    if isinstance(boot, dict):
        lines.append(f"- Boot application: `{_cell(boot.get('path'))}` sha256 `{boot.get('sha256')}`")
    lifecycle = document.get("lifecycle")
    if isinstance(lifecycle, dict):
        lines.append(f"- Physical state: {lifecycle.get('physical')}")
    lines.append("")
    diagnostics = [item for item in document.get("diagnostics") or [] if isinstance(item, dict)]
    if diagnostics:
        lines += ["| Severity | Object | Position | Message |", "|---|---|---|---|"]
        lines += [f"| {item.get('severity')} | {_cell(item.get('object') or '')} | {_cell(item.get('position') or '')} | {_cell(item.get('text') or '')} |" for item in diagnostics]
        lines.append("")
    for key, title in (("imported", "Imported"), ("replaced", "Replaced"), ("notExported", "Not exported"), ("unmapped", "Left to CODESYS (unmapped)")):
        items = document.get(key) or []
        if items:
            lines += [f"## {title}", ""] + [f"- {_cell(item)}" for item in items] + [""]
    for key, title in (("errors", "Errors"), ("warnings", "Warnings")):
        items = document.get(key) or []
        if items:
            lines += [f"## {title}", ""] + [f"- {item.get('code')}: {_cell(item.get('message', ''))}" for item in items] + [""]
    lines += ["Not a safety validation. A build is not a test; nothing is downloaded or started unless the call was download or start.", ""]
    return "\n".join(lines).rstrip() + "\n"


def write(folder: Path, document: dict[str, Any]) -> None:
    write_json(folder / "result.json", document)
    (folder / "report.md").write_text(markdown(document), encoding="utf-8", newline="\n")


def emit(document: dict[str, Any]) -> None:
    """One JSON document on stdout, long lists cut from the end until it fits OUTPUT_LIMIT UTF-16 units; result.json
    keeps them whole."""
    shown = json.loads(json.dumps(document))

    def render() -> str:
        return json.dumps(shown, ensure_ascii=False, indent=2) + "\n"

    def size() -> int:
        return len(render().encode("utf-16-le")) // 2

    for key in ("objects", "installs", "diagnostics", "libraries", "devices", "imported", "replaced", "skipped", "notExported", "unmapped", "warnings", "errors"):
        items = shown.get(key)
        while isinstance(items, list) and items and size() > OUTPUT_LIMIT:
            shown.setdefault("omittedFromOutput", {})[key] = shown.get("omittedFromOutput", {}).get(key, 0) + 1
            items.pop()
    sys.stdout.write(render())
    sys.stdout.flush()
