"""Result documents and the printed brief (spec REQ-DATA-c32834e3 §5 and §7).

`result.json` holds the complete document. The printed document is a brief that starts with the counts and the
top items by type, names the sections `kicad-tool query` pages through, and stays within BRIEF_LIMIT UTF-16
units, well under the 12 000 characters VERA's runner returns. File hashes appear only in result.json.
"""

from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timezone
from typing import Any

from . import FORMAT, TOOL, VERSION
from .workspace import utf16_length

BRIEF_LIMIT = 8_000
MESSAGE_LIMIT = 400  # UTF-16 units of one message, warning or assumption in the brief.
TEXT_LIMIT = 120  # Of a description in the brief.


def now() -> datetime:
    return datetime.now(timezone.utc)


def stamp(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def base(operation: str, run_id: str, started: datetime | None = None) -> dict[str, Any]:
    moment = stamp(started or now())
    return {
        "format": FORMAT,
        "tool": TOOL,
        "version": VERSION,
        "operation": operation,
        "status": "completed",
        "runId": run_id,
        "started": moment,
        "finished": moment,
        "kicad": None,
        "project": None,
        "summary": {},
        "warnings": [],
        "assumptions": [],
        "limits": [],
        "artifacts": [],
        "result": "",
    }


def clipped(text: str, limit: int = MESSAGE_LIMIT) -> str:
    """A text of at most `limit` UTF-16 units, cut with an ellipsis."""
    if utf16_length(text) <= limit:
        return text
    kept = []
    used = 1
    for character in text:
        used += 2 if ord(character) > 0xFFFF else 1
        if used > limit:
            break
        kept.append(character)
    return "".join(kept) + "…"


def error_document(operation: str | None, run_id: str | None, status: str, problems: list[tuple[str, str]]) -> dict[str, Any]:
    document: dict[str, Any] = {"format": FORMAT, "tool": TOOL, "version": VERSION, "operation": operation, "status": status}
    if run_id is not None:
        document["runId"] = run_id
    document["errors"] = [{"code": code, "path": "", "message": clipped(message, 600)} for code, message in problems]
    return document


def dumps(document: dict[str, Any], indent: int | None = None) -> str:
    return json.dumps(document, ensure_ascii=False, indent=indent, allow_nan=False)


# ---------------------------------------------------------------- brief


def _violation(entry: dict[str, Any]) -> dict[str, Any]:
    item: dict[str, Any] = {"severity": entry["severity"], "type": entry["type"], "description": clipped(entry.get("description", ""), TEXT_LIMIT)}
    if entry.get("sheet"):
        item["sheet"] = entry["sheet"].get("path", "")
    refs = [part["reference"] for part in entry.get("items", []) if part.get("reference")]
    if refs:
        item["refs"] = refs[:4]
    first = (entry.get("items") or [{}])[0]
    if first.get("x") is not None:
        item["at"] = [first.get("x"), first.get("y")]
    return item


def _top_by_type(entries: list[dict[str, Any]], count: int) -> list[dict[str, Any]]:
    """Up to `count` entries, severest first, at most three of one type before others get a turn."""
    chosen: list[dict[str, Any]] = []
    taken: Counter[str] = Counter()
    for rounds in (3, count):
        for entry in entries:
            if len(chosen) >= count:
                break
            if entry not in chosen and taken[entry["type"]] < rounds:
                chosen.append(entry)
                taken[entry["type"]] += 1
    return [_violation(entry) for entry in chosen]


def _check(summary: dict[str, Any] | None, top: int = 12) -> dict[str, Any] | None:
    if summary is None:
        return None
    brief: dict[str, Any] = {key: summary[key] for key in ("counts", "types", "ignoredChecks", "libraryIssues", "zonesRefilled", "parityChecked", "duplicateCount") if key in summary}
    if "libraryIssues" in brief:
        brief["libraryIssues"] = brief["libraryIssues"][:8]
    brief["top"] = _top_by_type(summary.get("violations", []), top)
    for key in ("unconnected", "parity"):
        if summary.get(key):
            brief[f"top{key.capitalize()}"] = [_violation(entry) for entry in summary[key][:4]]
    if summary.get("duplicateReferences"):
        brief["duplicates"] = [f"{item['reference']} x{item['count']}" for item in summary["duplicateReferences"][:10]]
    return brief


def _rows(rows: list[dict[str, Any]], count: int) -> list[dict[str, Any]]:
    out = []
    for row in rows[:count]:
        refs = row["references"]
        item = {"qty": row["quantity"], "refs": ",".join(refs[:6]) + (f",+{len(refs) - 6}" if len(refs) > 6 else ""), "value": row["value"], "footprint": row["footprint"].split(":")[-1]}
        for key in ("manufacturer", "mpn"):
            if row.get(key):
                item[key] = row[key]
        if row["dnp"]:
            item["dnp"] = True
        out.append(item)
    return out


def _facts(found: dict[str, Any]) -> dict[str, Any]:
    gaps = [f"{item['reference']} {item['net']}" for item in found.get("decoupling", []) if not item["capacitors"]]
    return {
        "counts": {key: len(value) for key, value in found.items() if isinstance(value, list)},
        "powerNets": found.get("powerNets", [])[:12],
        "powerTree": [f"{item['reference']}: {', '.join(item['inputs'])} -> {', '.join(rail['net'] for rail in item['outputs'])}" for item in found.get("powerTree", [])[:8]],
        "powerPinsWithoutCapacitor": gaps[:12],
        "i2c": [f"{item['net']}: pull-ups {', '.join(item['pullUps']) or 'none'}" for item in found.get("i2c", [])[:8]],
        "debugNets": [f"{item['net']} ({', '.join(item['connectors']) or 'no connector'})" for item in found.get("debugNets", [])[:8]],
        "withoutMpn": found.get("withoutMpn", [])[:15],
        "singleNodeNets": found.get("singleNodeNets", [])[:10],
    }


def _board(board: dict[str, Any] | None) -> dict[str, Any] | None:
    if board is None:
        return None
    if board.get("parsed") is False:
        return {key: board.get(key) for key in ("parsed", "note", "dimensions", "counts")}
    stats = board.get("statistics", {})
    return {
        "copperLayers": stats.get("copperLayerNames"),
        "dimensions": board.get("dimensions"),
        "counts": {"footprints": len(board.get("footprints", [])), "trackNets": len(board.get("tracks", [])), "vias": sum(item["count"] for item in board.get("vias", [])), "zones": len(board.get("zones", []))},
        "minTrackWidth": stats.get("minTrackWidth"),
        "viaSizes": stats.get("viaSizes"),
        "stackup": board.get("stackup", {}).get("available"),
        "netClasses": [item.get("name") for item in board.get("netClasses", [])],
        "narrowerThanRule": [item["netClass"] for item in stats.get("trackWidthsByNetClass", []) if item.get("narrowerThanRule")],
    }


def _export(summary: dict[str, Any]) -> dict[str, Any]:
    brief = {key: summary[key] for key in ("kind", "preset", "layers", "commonLayers", "variant", "options", "counts", "checks") if key in summary}
    files = summary.get("files", [])
    failed = [item for item in files if item["check"] != "pass"]
    brief["fileCount"] = len(files)
    brief["files"] = [{key: item[key] for key in ("path", "check", "reason") if key in item} for item in [*failed, *[item for item in files if item["check"] == "pass"]][:16]]
    return brief


def brief_summary(operation: str, summary: dict[str, Any]) -> dict[str, Any]:
    """The printed summary of an operation: counts first, then the top items."""
    if operation in ("erc", "drc"):
        found = _check(summary) or {}
        if summary.get("missingSheets"):
            found["missingSheets"] = summary["missingSheets"][:6]
        return found
    if operation == "inspect":
        nets = summary.get("nets", [])
        return {
            "counts": summary["counts"],
            "variants": summary.get("variants", []),
            "missingSheets": summary.get("missingSheets", [])[:6],
            "hierarchy": [f"{item['path']} ({item['file']})" for item in summary.get("hierarchy", [])[:12]],
            "largestNets": [f"{net['name']} ({len(net['nodes'])})" for net in sorted(nets, key=lambda net: -len(net["nodes"]))[:12]],
            "board": _board(summary.get("board")),
        }
    if operation == "bom":
        return {"counts": summary["counts"], "variant": summary.get("variant"), "missingSheets": summary.get("missingSheets", [])[:6], "rows": _rows(summary.get("rows", []), 20)}
    if operation == "netlist":
        nets = summary.get("nets", [])
        largest = [f"{net['name']} ({len(net['nodes'])})" for net in sorted(nets, key=lambda net: -len(net["nodes"]))[:20]]
        return {"counts": summary["counts"], "missingSheets": summary.get("missingSheets", [])[:6], "largestNets": largest}
    if operation == "export":
        return _export(summary)
    if operation == "review-report":
        return {
            "counts": summary["counts"],
            "missingSheets": summary.get("missingSheets", [])[:6],
            "erc": _check(summary.get("erc"), 8),
            "drc": _check(summary.get("drc"), 8),
            "facts": _facts(summary.get("facts", {})),
            "board": _board(summary.get("board")),
        }
    if operation == "pinmap":
        return {
            "counts": summary["counts"],
            "parts": summary.get("parts", [])[:10],
            "header": summary.get("header"),
            "pins": [f"{p['reference']}.{p['pin']} {p['name']} {p['type']} -> {p['net']}" for p in summary.get("pins", [])[:40]],
        }
    if operation == "diff":
        return {"counts": summary["counts"], "against": summary.get("against"), "fileChanges": summary.get("fileChanges", [])[:30], "changes": [f"{c['change']} {c['item']}: {clipped(c.get('detail', ''), TEXT_LIMIT)}" for c in summary.get("changes", [])[:30]]}
    if operation == "jobset":
        return {key: summary[key] for key in ("jobset", "counts", "rewritten", "jobs") if key in summary} | {"files": [item["path"] for item in summary.get("files", [])[:20]]}
    return summary


def sections(summary: dict[str, Any], prefix: str = "summary") -> dict[str, int]:
    """Every list a query can page through: dotted path -> length."""
    found: dict[str, int] = {}
    for key, value in summary.items():
        path = f"{prefix}.{key}"
        if isinstance(value, list) and value:
            found[path] = len(value)
        elif isinstance(value, dict) and prefix.count(".") < 2:
            found.update(sections(value, path))
    return found


def _shrink(node: Any) -> bool:
    """Halves the longest list inside `node`; False when no list longer than one is left."""
    best: tuple[int, Any, Any] | None = None

    def walk(item: Any) -> None:
        nonlocal best
        if isinstance(item, dict):
            for key, value in item.items():
                if isinstance(value, list) and len(value) > 1 and (best is None or len(value) > best[0]):
                    best = (len(value), item, key)
                walk(value)
        elif isinstance(item, list):
            for value in item:
                walk(value)

    walk(node)
    if best is None:
        return False
    _, holder, key = best
    holder[key] = holder[key][: len(holder[key]) // 2]
    return True


def printed(document: dict[str, Any], limit: int = BRIEF_LIMIT) -> str:
    """The brief of a completed run: counts and top items first, the sections to query, the notes; within `limit`."""
    summary = document.get("summary") or {}
    brief: dict[str, Any] = {
        "format": FORMAT,
        "tool": TOOL,
        "version": VERSION,
        "operation": document["operation"],
        "status": document["status"],
        "runId": document["runId"],
        "summary": brief_summary(document["operation"], summary),
        "warnings": [clipped(text) for text in document.get("warnings", [])][:12],
        "assumptions": [clipped(text) for text in document.get("assumptions", [])][:12],
        "limits": [clipped(text) for text in document.get("limits", [])],
        "project": {key: (document.get("project") or {}).get(key) for key in ("folder", "name")},
        "kicad": document.get("kicad"),
        "result": document.get("result", ""),
        "report": document.get("report", ""),
        "sections": sections(summary) | ({"project.files": len(document["project"]["files"])} if document.get("project") else {}),
        "artifacts": [item["path"] for item in document.get("artifacts", [])][:20],
        "artifactCount": len(document.get("artifacts", [])),
        "truncated": False,
    }
    if brief["sections"]:
        brief["query"] = f"kicad-tool query --run {document['runId']} --section <name> [--filter TEXT] [--offset N]"
    text = dumps(brief)
    while utf16_length(text) > limit:
        brief["truncated"] = True
        if not _shrink(brief["summary"]) and not _shrink(brief):
            break
        text = dumps(brief)
    return text


def fitted(document: dict[str, Any], limit: int = BRIEF_LIMIT) -> str:
    """Any other printed document (refusals, failures, query pages) within `limit`."""
    text = dumps(document)
    while utf16_length(text) > limit:
        if not _shrink(document):
            break
        document["truncated"] = True
        text = dumps(document)
    return text
