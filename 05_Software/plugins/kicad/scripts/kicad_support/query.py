"""`kicad-tool query`: pages through one list of a run's result.json (spec REQ-DATA-c32834e3 §6.11).

A section is a dotted path to a list (`summary.nets`, `summary.erc.violations`, `project.files`) or the last name
of one (`nets`, `violations`). Items can be filtered by a text anywhere in them (`--filter`, any case) or by an
exact value such as a reference or net name (`--ref`, `--net`, `--match`). Each page fits the printed bound; `next`
gives the offset of the following page. A query reads only; it writes no run folder.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import FORMAT, TOOL, VERSION, document

DEFAULT_LIMIT = 50


def _lists(node: Any, prefix: str, found: dict[str, list[Any]]) -> None:
    if isinstance(node, dict):
        for key, value in node.items():
            path = f"{prefix}.{key}" if prefix else key
            if isinstance(value, list):
                found[path] = value
            _lists(value, path, found)


def _has(node: Any, wanted: str) -> bool:
    if isinstance(node, dict):
        return any(_has(value, wanted) for value in node.values())
    if isinstance(node, list):
        return any(_has(value, wanted) for value in node)
    return isinstance(node, str) and (node.casefold() == wanted or node.casefold().startswith(wanted + "."))


def run(result: Path, section: str | None, text: str | None, exact: list[str], offset: int, limit: int) -> dict[str, Any]:
    data = json.loads(result.read_text("utf-8"))
    lists: dict[str, list[Any]] = {}
    _lists(data, "", lists)
    lists = {path: value for path, value in lists.items() if value and all(isinstance(item, (dict, str, int, float)) for item in value)}
    out: dict[str, Any] = {"format": FORMAT, "tool": TOOL, "version": VERSION, "operation": "query", "status": "completed", "run": data.get("runId"), "of": data.get("operation")}
    if not section:
        out["sections"] = {path: len(value) for path, value in sorted(lists.items())}
        out["hint"] = "Name one with --section; --filter TEXT, --ref, --net and --offset narrow and page it."
        return out
    matches = [path for path in lists if path == section or path.endswith("." + section)]
    if not matches:
        out["status"] = "completed"
        out["section"] = section
        out["note"] = f"No list named '{section}' in this run."
        out["sections"] = {path: len(value) for path, value in sorted(lists.items())}
        return out
    path = min(matches, key=len)
    items = lists[path]
    if text:
        needle = text.casefold()
        items = [item for item in items if needle in json.dumps(item, ensure_ascii=False).casefold()]
    for value in exact:
        wanted = value.casefold()
        items = [item for item in items if _has(item, wanted)]
    total = len(items)
    page = items[offset : offset + limit]
    out.update({"section": path, "total": total, "offset": offset, "items": page})
    while len(document.dumps(out)) > document.BRIEF_LIMIT and len(out["items"]) > 1:
        out["items"] = out["items"][: len(out["items"]) // 2]
    if len(document.dumps(out)) > document.BRIEF_LIMIT and out["items"]:
        out["items"] = [document.clipped(json.dumps(out["items"][0], ensure_ascii=False), document.BRIEF_LIMIT - 1500)]
    out["returned"] = len(out["items"])
    following = offset + out["returned"]
    out["next"] = following if following < total else None
    if len(matches) > 1:
        out["otherSections"] = [other for other in matches if other != path]
    return out
