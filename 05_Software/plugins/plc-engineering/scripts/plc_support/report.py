"""The printed JSON document of every operation, its trimming, run ids and the Markdown report (spec
REQ-DATA-24a47b35 sections 1 and 3)."""

from __future__ import annotations

import json
import secrets
import sys
from datetime import datetime, timezone
from typing import Any

from . import FORMAT, KIND, STATEMENT, TOOL, VERSION

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "electrical-automation-results"
DEFAULT_MODEL = "electrical-automation-model.json"
EXIT = {"ok": 0, "refused": 2, "error": 3}


def stamp(moment: datetime | None = None) -> str:
    moment = moment or datetime.now(timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def new_run_id() -> str:
    return f"{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-plc-{secrets.token_hex(2)}"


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
        # Longest lists first, so a long finding list gives way before a short summary does.
        for key, items in sorted(lists(shown, ""), key=lambda entry: -len(json.dumps(entry[1]))):
            while items and size() > OUTPUT_LIMIT:
                omitted = shown.setdefault("omittedFromOutput", {})
                omitted[key] = omitted.get(key, 0) + 1
                items.pop()
            if size() <= OUTPUT_LIMIT:
                break
    sys.stdout.write(render())
    sys.stdout.flush()


def _cell(value: Any) -> str:
    return str(value if value is not None else "").replace("|", "\\|").replace("\n", " ")


def markdown(design: dict[str, Any]) -> str:
    """report.md of a design run: the statement first, then the figures an engineer reads."""
    lines = [f"# PLC engineering candidate: {_cell(design['name'])}", "", STATEMENT, ""]
    lines.append(f"- Run: `{design['runId']}`, status {design['status']}")
    lines.append(f"- Model: `{_cell(design['model']['path'])}` sha256 `{design['model']['sha256']}`")
    catalog = design["catalog"]
    lines.append(f"- Catalog: {_cell(catalog['id'])} {_cell(catalog['version'])}, sha256 `{catalog['sha256']}`")
    lines.append(f"- Dialect: {design['dialect']} (Structured Text only)")
    check = design["check"]
    lines.append(
        f"- Static check: {check['status']}, {check['counts']['errors']} errors, {check['counts']['warnings']} warnings, "
        f"{check['counts']['unparsed']} unparsed. {check['statement']}"
    )
    lines += ["", "## I/O list", "", "| Tag | Class | Address | Slot | Channel | Module | Terminal | Device | Requirements |", "|---|---|---|---|---|---|---|---|---|"]
    for row in design["rows"]:
        lines.append(
            f"| {row['tag']} | {row['class']} | {_cell(row['address'])} | {_cell(row['slot'])} | {_cell(row['channel'])} | "
            f"{_cell(row['module'])} | {_cell((row.get('terminal') or {}).get('ref'))} | {_cell((row.get('device') or {}).get('ref'))} | "
            f"{', '.join(row['requirements'])} |"
        )
    lines += ["", "| Software tag | Type | Address | Access |", "|---|---|---|---|"]
    lines += [f"| {tag['tag']} | {tag['type']} | {tag['address']} | {tag['access']} |" for tag in design["software"]]
    lines += ["", "## Hardware", "", "| Slot | Order code | Role |", "|---|---|---|"]
    lines += [f"| {slot['slot']} | {_cell(slot['orderCode'])} | {_cell(slot['role'])} |" for slot in design["slots"]]
    for name, block in (("CPU", design["cpu"]), ("Supply", design["supply"])):
        if block is not None and block.get("selection") is None:
            lines.append(f"- {name}: no eligible item ({_cell(block.get('verdict'))}).")
    for group in design["groups"]:
        if group["selection"] is None:
            lines.append(f"- {group['key']['class']} group: no eligible module.")
    lines += ["", "## Analog scaling", ""]
    for table in design["scaling"]:
        lines += [f"{table['tag']} ({table['range']}, {table['unit']}, invalid: {table['substitute']})", "", "| Raw | Value | Invalid |", "|---|---|---|"]
        lines += [f"| {point['raw']} | {_cell(point['value'])} | {point['invalid']} |" for point in table["points"]]
        lines.append("")
    lines += ["## Criteria", "", "| Criterion | Subject | Verdict | Note |", "|---|---|---|---|"]
    lines += [
        f"| {item['id']} | {_cell(item.get('subject'))} | {item['verdict']} | {_cell(item.get('note'))} |"
        for item in design["criteria"]
    ]
    lines += ["", "## Requirement trace", "", "| Requirement | Signals | Software | Functions | Interlocks | POUs |", "|---|---|---|---|---|---|"]
    lines += [
        f"| {entry['requirement']} | {', '.join(entry['signals'])} | {', '.join(entry['software'])} | {', '.join(entry['functions'])} | "
        f"{', '.join(entry['interlocks'])} | {', '.join(entry['pous'])} |"
        for entry in design["trace"]
    ]
    return "\n".join(lines).rstrip() + "\n"
