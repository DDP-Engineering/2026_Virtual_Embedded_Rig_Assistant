"""The Markdown report of a PV run, rendered from its result document alone."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .errors import Refused
from .result import PRELIMINARY
from .workspace import PathRefused, confined

TITLES = {"simulate-yield": "yield simulation", "compare-configurations": "configuration comparison",
          "match-load-profile": "load matching"}


def _value(entry: dict[str, Any] | None) -> str:
    if not entry:
        return "-"
    value = entry.get("value")
    if value is None:
        return "unknown"
    return f"{value:g}" if entry["unit"] == "1" else f"{value:g} {entry['unit']}"


def _cell(text: Any) -> str:
    return str(text).replace("|", "\\|").replace("\n", " ")


def render(doc: dict[str, Any]) -> str:
    producer = doc["producer"]
    lines = [f"# Photovoltaic yield - {TITLES.get(producer['operation'], producer['operation'])} ({doc['runId']})", "",
             f"Status: **{doc['status']}**. {PRELIMINARY}", "",
             f"Engine: {producer['engine']['name']} {producer['engine']['version']} - {doc['method']['title']}.", ""]
    if doc.get("conditions"):
        lines += ["## Conditions", ""]
        for key, condition in doc["conditions"].items():
            lines.append(f"- {key}: {condition['text'] if 'text' in condition else _value(condition)}")
        lines.append("")
    if doc.get("summary"):
        summary = doc["summary"]
        lines += ["## Summary", "", "| " + " | ".join(_cell(name) for name in summary["columns"]) + " |",
                  "|" + "---|" * len(summary["columns"])]
        lines += ["| " + " | ".join(_cell(cell) for cell in row["cells"]) + " |" for row in summary["rows"]]
        lines.append("")
    lines += ["## Results", "", "| Quantity | Subject | Value |", "|---|---|---|"]
    lines += [f"| {_cell(entry['name'])} | {entry.get('subject', '-')} | {_value(entry)} |"
              for entry in doc["intermediate"]]
    lines.append("")
    if doc["criteria"]:
        lines += ["## Checks", "", "| Check | Subject | Verdict | Measured | Limit | Note |", "|---|---|---|---|---|---|"]
        lines += [f"| {entry['id']} | {entry.get('subject', '-')} | {entry['verdict']} | {_value(entry.get('measured'))} "
                  f"| {_value(entry.get('limit'))} | {_cell(entry.get('note', ''))} |" for entry in doc["criteria"]]
        lines.append("")
    for title, key in (("Assumptions", "assumptions"), ("Messages", "messages"), ("Sources", "sources"),
                       ("Limits of the method", "limits")):
        if doc.get(key):
            lines += [f"## {title}", ""] + [f"- {text}" for text in doc[key]] + [""]
    if doc.get("files"):
        lines += ["## Files read", ""] + [f"- {entry['path']} (SHA-256 {entry['sha256'][:12]}...)"
                                          for entry in doc["files"]] + [""]
    return "\n".join(lines)


def stored(cwd: Path, spelled: Path, raw: str) -> str:
    """The report of a run folder; refuses a folder without a photovoltaic-design result."""
    try:
        folder = confined(cwd, raw, "--run", spelled)
    except PathRefused as error:
        raise Refused(str(error)) from error
    path = folder / "result.json"
    if not path.is_file():
        raise Refused(f"--run {raw[:120]} holds no result.json.")
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise Refused(f"{raw[:120]}/result.json is not JSON.") from error
    required = ("runId", "producer", "method", "status", "conditions", "intermediate", "criteria", "assumptions",
                "messages", "limits")
    if not isinstance(doc, dict) or doc.get("kind") != "vera-electrical-result" or doc.get("format") != 1 \
            or not isinstance(doc.get("producer"), dict) or doc["producer"].get("plugin") != "photovoltaic-design":
        raise Refused(f"{raw[:120]}/result.json is not a format 1 photovoltaic-design result.")
    missing = [key for key in required if key not in doc]
    if missing:
        raise Refused(f"{raw[:120]}/result.json lacks {', '.join(missing)}: it is not a valid result.")
    try:
        return render(doc)
    except (KeyError, TypeError) as error:
        raise Refused(f"{raw[:120]}/result.json is incomplete: {error}.") from error
