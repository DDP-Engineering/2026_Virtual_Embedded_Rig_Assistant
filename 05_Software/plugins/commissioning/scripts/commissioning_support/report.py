"""Printed documents, atomic JSON files and the acceptance report (spec REQ-DATA-dbe88ed7 section 2.8;
REQ-FUNC-f79988da). The report records evidence; it never certifies, declares conformity or signs."""

from __future__ import annotations

import json
import os
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import FORMAT, KIND, TOOL, VERSION

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "electrical-automation-results"
EXIT = {"ok": 0, "refused": 2, "error": 3}
STATEMENT = "This report records test evidence. It is not a certificate, a declaration of conformity or a signature."


def stamp(moment: datetime | None = None) -> str:
    moment = moment or datetime.now(timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def new_run_id(phase: str) -> str:
    return f"{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-{phase.lower()}-{secrets.token_hex(2)}"


def header(operation: str, started: str) -> dict[str, Any]:
    return {
        "format": FORMAT,
        "kind": KIND,
        "tool": TOOL,
        "version": VERSION,
        "operation": operation,
        "startedAt": started,
        "status": "ok",
        "errors": [],
        "warnings": [],
    }


def write_json(path: Path, document: dict[str, Any]) -> None:
    """Written aside and renamed, so a killed helper never leaves half a document."""
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    os.replace(temporary, path)


def _cell(value: Any) -> str:
    return str(value).replace("|", "\\|").replace("\n", " ")


def markdown(report: dict[str, Any]) -> str:
    plan = report["plan"]
    lines = [f"# {plan['phase']} report: {_cell(plan['name'])}", "", report["statement"], ""]
    lines.append(f"- Run: `{report['runId']}`, execution {report['execution']}, run revision {report['runRevision']}")
    lines.append(f"- Started: `{report['startedAt']}`" + (f", stopped `{report['stop']['at']}`: {_cell(report['stop']['reason'])}" if report.get("stop") else ""))
    lines.append(f"- Plan: `{_cell(plan['path'])}` sha256 `{plan['sha256']}`")
    inputs = report["inputs"]
    app = inputs["application"]
    lines.append(f"- Application: {_cell(app['name'])} {_cell(app['version'])}, build sha256 `{app['build']}`, contract sha256 `{app['sha256']}`")
    io = inputs["ioList"]
    lines.append(f"- Documentation: {_cell(io['document'])} revision {_cell(io['revision'])}, io list sha256 `{io['sha256']}`")
    if inputs.get("hmi"):
        hmi = inputs["hmi"]
        lines.append(f"- HMI: {_cell(hmi['name'])} {_cell(hmi['version'])}, build sha256 `{hmi['build']}`")
    for name, profile in sorted(inputs["profiles"].items()):
        lines.append(f"- Profile {name}: `{_cell(profile['path'])}` sha256 `{profile['sha256']}`")
    lines += ["", "## Requirements", "", "| Requirement | Verdict | Steps | Text |", "|---|---|---|---|"]
    lines += [
        f"| {item['id']} | {item['verdict']} | {', '.join(item['steps'])} | {_cell(item['text'])} |"
        for item in report["requirements"]
    ]
    lines += ["", "## Steps", "", "| Step | List | Stage | Verdict | Attempts | Objects | IO | Evidence (sha256) | Reason |", "|---|---|---|---|---|---|---|---|---|"]
    for step in report["steps"]:
        last = step["attempts"][-1] if step["attempts"] else {}
        evidence = last.get("evidence") or {}
        confirmation = last.get("confirmation") or {}
        shown = f"`{evidence.get('sha256', '')[:16]}`" if evidence else (f"stated by {_cell(confirmation.get('by'))}" if confirmation else "")
        lines.append(
            f"| {step['id']} | {step['list']} | {step['stage']} | {step['verdict']} | {len(step['attempts'])} | {_cell(', '.join(step['objects']))} | {_cell(step.get('io') or '')} | {shown} | {_cell(step.get('reason') or '')} |"
        )
    lines += ["", "## Nonconformities", ""]
    if report["nonconformities"]:
        lines += ["| Id | Status | Step | Requirements | Attempts | Description |", "|---|---|---|---|---|---|"]
        lines += [
            f"| {nc['id']} | {nc['status']} | {nc['step']} | {', '.join(nc['requirements'])} | {', '.join(str(n) for n in nc['attempts'])} | {_cell(nc['description'])} |"
            for nc in report["nonconformities"]
        ]
    else:
        lines.append("None recorded.")
    if report["holds"]:
        lines += ["", "## Points in an unknown state", ""]
        lines += [f"- {hold['resource']}/{hold['point']} after step {hold['step']} ({hold['reason']})" for hold in report["holds"]]
    lines += ["", "## Sign-off records", "", "Entries as the user stated them in VERA; they are not signatures.", ""]
    if report["signoffs"]:
        lines += ["| Role | Name | Decision | Report sha256 | At | Note |", "|---|---|---|---|---|---|"]
        lines += [
            f"| {_cell(item['role'])} | {_cell(item['name'])} | {item['decision']} | `{item['reportSha256'][:16]}` | {item['at']} | {_cell(item.get('note', ''))} |"
            for item in report["signoffs"]
        ]
    else:
        lines.append("None recorded.")
    return "\n".join(lines).rstrip() + "\n"


def emit(document: dict[str, Any]) -> None:
    """One JSON document on stdout, long lists cut from the end until it fits OUTPUT_LIMIT UTF-16 units; run.json and
    the report keep everything."""
    shown = json.loads(json.dumps(document))

    def render() -> str:
        return json.dumps(shown, ensure_ascii=False, indent=2) + "\n"

    def size() -> int:
        return len(render().encode("utf-16-le")) // 2

    for key in ("requirements", "traceability", "steps", "next", "nonconformities", "holds", "warnings", "errors"):
        items = shown.get(key)
        while isinstance(items, list) and items and size() > OUTPUT_LIMIT:
            shown.setdefault("omittedFromOutput", {})[key] = shown.get("omittedFromOutput", {}).get(key, 0) + 1
            items.pop()
    sys.stdout.write(render())
    sys.stdout.flush()
