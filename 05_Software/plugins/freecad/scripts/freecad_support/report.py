from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from . import FORMAT, TOOL, VERSION

OUTPUT_LIMIT = 11000
PRINTED_SHOWN = 2000
LISTED = 20
PARTS_SHOWN = 50
OBJECTS_LISTED = 2000  # MAX_OBJECTS of the worker, which leaves out the rest
LIMITS = [
    "Results hold for the model and FreeCAD version named; geometry checks compare FreeCAD's own geometry with values derived from the request, they are not a measurement of a part.",
    "FreeCAD ran in safe mode on a copy with the adaptor's own scripts; no macro, addon or Python object of the model was run.",
    "No mechanical certification: tolerances, fits and materials of a real part are outside these checks.",
]


SCRIPT_LIMIT = ("The approved script ran in FreeCAD with the user's rights; script.py is the copy that ran. Declared dimensions come from the "
                "agent's request; the section Not checked names what nobody declared.")


LIVE_LIMIT = "These files come from the FreeCAD window that the user had open, through the VERA Link add-on: they show the document as it was at that moment, saved or not. Nothing was recomputed or checked."


def header(operation: str, run_id: str, started: str, status: str) -> dict[str, Any]:
    return {"format": FORMAT, "kind": "freecad-result", "tool": TOOL, "version": VERSION, "operation": operation,
            "runId": run_id, "startedAt": started, "status": status}


def json_bytes(document: dict[str, Any]) -> bytes:
    return (json.dumps(document, ensure_ascii=False, indent=1) + "\n").encode("utf-8")


def emit(document: dict[str, Any]) -> None:
    def render(value: dict[str, Any]) -> str:
        return "{\n" + ",\n".join(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in value.items()) + "\n}\n"

    text = render(document)
    if len(document.get("printed", "")) > PRINTED_SHOWN:
        document["printed"] = "[...]" + document["printed"][-PRINTED_SHOWN:]
        text = render(document)
    difference = document.get("difference")
    if difference and any(len(items) > LISTED for items in difference.values()):
        document["difference"] = {key: items[:LISTED] for key, items in difference.items()}
        document.setdefault("omitted", {})["difference"] = sum(max(len(items) - LISTED, 0) for items in difference.values())
        text = render(document)
    if len(document.get("results", [])) > PARTS_SHOWN:
        document.setdefault("omitted", {})["results"] = len(document["results"]) - PARTS_SHOWN
        document["results"] = document["results"][:PARTS_SHOWN]
        text = render(document)
    for key in ("holes", "pairs"):
        items = document.get("clearance", {}).get(key)
        while items and len(text.encode("utf-16-le")) // 2 > OUTPUT_LIMIT:
            document.setdefault("omitted", {})[key] = document.get("omitted", {}).get(key, 0) + 1
            items.pop()
            text = render(document)
    for window in document.get("windows", []):
        items = window.get("documents")
        while items and len(text.encode("utf-16-le")) // 2 > OUTPUT_LIMIT:
            document.setdefault("omitted", {})["documents"] = document.get("omitted", {}).get("documents", 0) + 1
            items.pop()
            text = render(document)
    for key in ("objects", "parameters"):
        items = document.get("comparison", {}).get(key)
        while items and len(text.encode("utf-16-le")) // 2 > OUTPUT_LIMIT:
            document.setdefault("omitted", {})[key] = document.get("omitted", {}).get(key, 0) + 1
            items.pop()
            text = render(document)
    for key in ("selection", "results", "geometry", "changes", "reasons", "diagnostics", "failed", "unknown", "notChecked", "files", "checks", "errors"):
        items = document.get(key)
        while isinstance(items, list) and items and len(text.encode("utf-16-le")) // 2 > OUTPUT_LIMIT:
            document.setdefault("omitted", {})[key] = document.get("omitted", {}).get(key, 0) + 1
            items.pop()
            text = render(document)
    sys.stdout.write(text)
    sys.stdout.flush()


def reopened(check: dict[str, Any]) -> str:
    keys = ("solids", "faces", "volume", "area", "bbox")
    if "measured" not in check:
        return check["detail"]
    return f"{check['detail']}: expected {({key: check['expected'][key] for key in keys})}, measured {({key: check['measured'][key] for key in keys})}"


def sizes(result: dict[str, Any]) -> dict[str, Any]:
    """The parts of a model with their boxes, and the size of all of them together."""
    parts = [o for o in result.get("objects", []) if o.get("result") and o.get("bbox")]
    if not parts or result["operation"] in ("compare", "clearance"):
        return {}
    low, high = ([pick(o["bbox"][i + side] for o in parts) for i in range(3)] for side, pick in ((0, min), (3, max)))
    whole = {} if len(result["objects"]) >= OBJECTS_LISTED else {"size": [round(b - a, 6) for a, b in zip(low, high)]}
    return {**whole, "results": [{key: o[key] for key in ("name", "label", "body", "bbox", "volume", "solids") if key in o} for o in parts]}


def file_list(folder: Path) -> list[dict[str, Any]]:
    out = []
    for path in sorted(p for p in folder.rglob("*") if p.is_file()):
        data = path.read_bytes()
        out.append({"path": path.relative_to(folder).as_posix(), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
    return out


def _cell(value: Any, longest: int = 160) -> str:
    if value is None:
        return ""
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text.replace("|", "\\|").replace("\n", " ")[:longest]


def _difference(difference: dict[str, Any]) -> list[str]:
    lines = ["## Difference", "", "| Object | Change | Volume before | Volume after | Bounding box after |", "|---|---|---|---|---|"]
    lines += [f"| {_cell(o['name'])} | {change} |  |  |  |" for change in ("added", "removed") for o in difference[change]]
    lines += [f"| {_cell(o['name'])} | now part of {_cell(', '.join(o['by']))} |  |  |  |" for o in difference["used"]]
    lines += [f"| {_cell(o['name'])} | changed: {', '.join(o['what'])} | {_cell(o['volumeBefore'])} | {_cell(o['volumeAfter'])} | {_cell(o['bboxAfter'])} |" for o in difference["changed"]]
    for key, title in (("parameters", "Parameter"), ("properties", "Property")):
        if difference[key]:
            lines += ["", f"| {title} | Before | After |", "|---|---|---|"]
            lines += [f"| {_cell(p['target'])} | {_cell(p['before'])} | {_cell(p['after'])} |" for p in difference[key][:200]]
    return [*lines, ""]


def markdown(result: dict[str, Any]) -> str:
    lines = [f"# freecad-tool {result['operation']} - {result['runId']}", "",
             f"Status **{result['status']}**, verdict **{result['verdict']}**. FreeCAD {result.get('engine', {}).get('version', '?')}, "
             f"{TOOL} {VERSION}, units mm.", ""]
    if result.get("sources"):
        lines += ["## Sources", "", "| Role | Path | SHA-256 |", "|---|---|---|"]
        lines += [f"| {s['role']} | {_cell(s['path'])} | `{s['sha256'][:16]}` |" for s in result["sources"]]
        lines.append("")
    if result.get("checks"):
        lines += ["## Checks", "", "| Check | Status | Expected | Measured | Detail |", "|---|---|---|---|---|"]
        lines += [f"| {c['id']} | {c['status']} | {_cell(c.get('expected'))} | {_cell(c.get('measured'))} | {_cell(c.get('detail'), 600)} |" for c in result["checks"]]
        lines.append("")
    if result.get("diagnostics"):
        lines += ["## Diagnostics", "", "| Severity | Code | Object | Message |", "|---|---|---|---|"]
        lines += [f"| {d['severity']} | {d['code']} | {_cell(d.get('object'))} | {_cell(d['message'])} |" for d in result["diagnostics"]]
        lines.append("")
    if result.get("changes"):
        lines += ["## Changes", "", "| Target | Before | After |", "|---|---|---|"]
        lines += [f"| {_cell(c['target'])} | {_cell(c['before'])} | {_cell(c['after'])} |" for c in result["changes"]]
        lines.append("")
    if result.get("notChecked"):
        lines += ["## Not checked", ""] + [f"- {text}" for text in result["notChecked"]] + [""]
    if result.get("difference"):
        lines += _difference(result["difference"])
    if result.get("clearance"):
        found = result["clearance"]
        lines += ["## Pairs, worst first", "", f"{found['parts']} parts; {found['farApart']} pair(s) judged by their bounding boxes, {found['leftOut']} left out.", "",
                  "| First | Second | Status | Finding | Nearest points or box of the overlap |", "|---|---|---|---|---|"]
        lines += [f"| {_cell(p['first'])} | {_cell(p['second'])} | {p['status']} | {_cell(p['detail'])} | {_cell(p.get('nearest') or p.get('where'))} |" for p in found["pairs"][:500]]
        lines.append("")
    if result.get("comparison"):
        comparison = result["comparison"]
        lines += ["## Comparison", "", f"Identical: **{comparison['identical']}**. Boolean volumes (mm^3): {_cell(comparison.get('boolean'))}.", ""]
        if comparison.get("parameters"):
            lines += ["| Parameter | First | Second |", "|---|---|---|"]
            lines += [f"| {_cell(p['target'])} | {_cell(p['first'])} | {_cell(p['second'])} |" for p in comparison["parameters"]]
            lines.append("")
        lines += ["| Object | Volume delta | Bounding box delta | Topology |", "|---|---|---|---|"]
        lines += [f"| {_cell(o['name'])} | {_cell(o.get('volumeDelta', o.get('only')))} | {_cell(o.get('bboxDelta'))} | {_cell(o.get('topology'))} |" for o in comparison["objects"]]
        lines.append("")
    results = [o for o in result.get("objects", []) if o.get("result")]
    if results:
        found = sizes(result).get("size")
        lines += ["## Result solids", "", *([f"Overall size: {_cell(found)} mm.", ""] if found else []), "| Object | Label | Volume mm^3 | Bounding box | Valid |", "|---|---|---|---|---|"]
        lines += [f"| {o['name']} | {_cell(o['label'])} | {o.get('volume')} | {_cell(o.get('bbox'))} | {o.get('valid')} |" for o in results]
        lines.append("")
    if result.get("fea"):
        levels = [{key: value for key, value in level.items() if key not in ("files", "level")} for level in result["fea"]["levels"]]
        keys = list(dict.fromkeys(key for level in levels for key in level))
        lines += ["## Mesh levels", "", "| Value | " + " | ".join(f"Level {index}" for index in range(1, len(levels) + 1)) + " |", "|---" * (len(levels) + 1) + "|"]
        lines += [f"| {key} | " + " | ".join(_cell(level.get(key)) for level in levels) + " |" for key in keys]
        lines.append("")
    parameters = result.get("parameters") or []
    if parameters:
        lines += ["## Parameters", "", "| Target | Value | Expression |", "|---|---|---|"]
        lines += [f"| {_cell(p['target'])} | {_cell(str(p['value']) + (' ' + p['unit'] if p.get('unit') else ''))} | {_cell(p.get('expression'))} |" for p in parameters[:200]]
        if len(parameters) > 200:
            lines.append(f"\n{len(parameters) - 200} more in result.json.")
        lines.append("")
    if result.get("pictures"):
        lines += ["## Pictures", ""] + [f"- `{p['path']}`: {p['shows']}" for p in result["pictures"]] + [""]
    if result.get("files"):
        lines += ["## Files", ""] + [f"- `{f['path']}` ({f['bytes']} bytes)" for f in result["files"]] + [""]
    limits = [LIMITS[0], SCRIPT_LIMIT, LIMITS[2]] if result["operation"] == "script" else [LIVE_LIMIT] if result["operation"].startswith("live-") else LIMITS
    lines += ["## Limits", ""] + [f"- {text}" for text in limits] + [""]
    return "\n".join(lines)
