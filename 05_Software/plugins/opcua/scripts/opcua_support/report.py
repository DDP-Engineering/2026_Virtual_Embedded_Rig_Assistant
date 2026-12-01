"""Result documents, run folders, stdout output and Markdown reports of opcua-tool (spec REQ-DATA-cc17ab09 section 8).

Nothing here ever receives the client private key: documents carry certificate subjects and thumbprints only
(REQ-SEC-639492da).
"""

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
    """Blocked before any request that could change the server: `{code, message}` problems."""

    def __init__(self, problems: list[dict[str, Any]], **fields: Any) -> None:
        super().__init__(problems[0]["message"] if problems else "refused")
        self.problems = problems
        self.fields = fields


class Ended(Exception):
    """An operation that ended with `status` (fail, incomplete or error) after it reached the server."""

    def __init__(self, status: str, code: str, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.status = status
        self.problem = problem(code, message, **extra)


def problem(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def refused(code: str, message: str, **extra: Any) -> Refused:
    return Refused([problem(code, message, **extra)])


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
    lines = [f"# opcua-tool {document.get('operation', '')}: {document.get('status', '')}", ""]
    for key, label in (("runId", "Run"), ("startedAt", "Started"), ("finishedAt", "Finished")):
        if document.get(key):
            lines.append(f"- {label}: `{document[key]}`")
    server = document.get("server")
    if isinstance(server, dict):
        lines.append(f"- Server: `{server.get('alias')}` at `{_cell(server.get('endpoint'))}`")
    profile = document.get("profile")
    if isinstance(profile, dict) and profile.get("sha256"):
        lines.append(f"- Profile: `{_cell(profile.get('path'))}` ({_cell(profile.get('name'))}), sha256 `{profile.get('sha256')}`")
    security = document.get("security")
    if isinstance(security, dict):
        lines.append(f"- Security: {security.get('policy')} / {security.get('mode')}, server certificate sha256 `{security.get('serverCertificateSha256', '-')}`")
    write = document.get("write")
    if isinstance(write, dict):
        lines.append(f"- Write `{write.get('point')}` = `{_cell(write.get('value'))}`, readback {write.get('readback')}")
    call = document.get("call")
    if isinstance(call, dict):
        lines.append(f"- Call `{call.get('method')}` with {_cell(json.dumps(call.get('inputs'), sort_keys=True))}: {_cell(call.get('status'))}")
    lifecycle = document.get("lifecycle")
    if isinstance(lifecycle, dict):
        lines.append(f"- Physical state: {lifecycle.get('physical')}")
    lines.append("")
    points = [item for item in document.get("points") or [] if isinstance(item, dict)]
    if points:
        lines += ["| Point | Node | Type | Value | Status | Source time | Unit |", "|---|---|---|---|---|---|---|"]
        lines += [
            f"| {item.get('name')} | {_cell(item.get('nodeId', item.get('node')))} | {item.get('variantType', item.get('type'))} | {_cell(item.get('value', ''))} | {_cell((item.get('status') or {}).get('name', ''))} | {_cell(item.get('sourceTimestamp') or '')} | {_cell(item.get('unit') or '')} |"
            for item in points
        ]
        lines.append("")
    endpoints = [item for item in document.get("endpoints") or [] if isinstance(item, dict)]
    if endpoints:
        lines += ["| Endpoint | Policy | Mode | Certificate sha256 | Pinned |", "|---|---|---|---|---|"]
        lines += [
            f"| {item.get('index')} | {item.get('securityPolicy')} | {item.get('securityMode')} | `{item.get('certificateSha256')}` | {item.get('pinned', '')} |"
            for item in endpoints
        ]
        lines.append("")
    browse = document.get("browse")
    if isinstance(browse, dict):
        nodes = [item for item in browse.get("nodes") or [] if isinstance(item, dict)]
        lines += [f"Browse: {len(nodes)} nodes, truncated {browse.get('truncated')}.", ""]
        if nodes:
            lines += ["| Root | Depth | Node | Browse name | Class | Declared |", "|---|---|---|---|---|---|"]
            lines += [
                f"| {item.get('root')} | {item.get('depth')} | {_cell(item.get('nodeId'))} | {_cell(item.get('browseName'))} | {item.get('nodeClass')} | {_cell(item.get('declared', ''))} |"
                for item in nodes
            ]
            lines.append("")
    subscription = document.get("subscription")
    if isinstance(subscription, dict):
        lines += [f"Subscription: {subscription.get('rows')} notifications in `{subscription.get('file')}`, {subscription.get('dropped')} dropped, {len(subscription.get('gaps') or [])} gaps.", ""]
        stats = subscription.get("stats") or {}
        if stats:
            lines += ["| Point | Samples | Good | Uncertain | Bad | Min | Max | Mean | Last | Last status |", "|---|---|---|---|---|---|---|---|---|---|"]
            lines += [
                f"| {name} | {item.get('samples')} | {item.get('good')} | {item.get('uncertain')} | {item.get('bad')} | {item.get('min', '')} | {item.get('max', '')} | {item.get('mean', '')} | {_cell(item.get('last', ''))} | {item.get('lastStatus', '')} |"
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
    """One JSON document on stdout, long lists cut from the end until it fits OUTPUT_LIMIT UTF-16 units; result.json
    keeps them whole."""
    shown = json.loads(json.dumps(document))

    def render() -> str:
        return json.dumps(shown, ensure_ascii=False, indent=2) + "\n"

    def size() -> int:
        return len(render().encode("utf-16-le")) // 2

    def part(key: str, field: str) -> Any:
        holder = shown.get(key)
        return holder.get(field) if isinstance(holder, dict) else None

    lists = [
        ("endpoints", shown.get("endpoints")),
        ("browse.nodes", part("browse", "nodes")),
        ("points", shown.get("points")),
        ("profile.points", part("profile", "points")),
        ("profile.methods", part("profile", "methods")),
        ("subscription.stats", part("subscription", "stats")),
        ("warnings", shown.get("warnings")),
        ("errors", shown.get("errors")),
    ]
    for key, items in lists:
        while isinstance(items, (list, dict)) and items and size() > OUTPUT_LIMIT:
            shown.setdefault("omittedFromOutput", {})[key] = shown.get("omittedFromOutput", {}).get(key, 0) + 1
            if isinstance(items, list):
                items.pop()
            else:
                items.pop(next(reversed(items)))
    sys.stdout.write(render())
    sys.stdout.flush()
