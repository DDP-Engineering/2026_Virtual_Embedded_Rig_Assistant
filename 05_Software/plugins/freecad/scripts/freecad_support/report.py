from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from . import FORMAT, TOOL, VERSION

OUTPUT_LIMIT = 11000
LIMITS = [
    "Results hold for the model and FreeCAD version named; geometry checks compare FreeCAD's own geometry with values derived from the request, they are not a measurement of a part.",
    "FreeCAD ran in safe mode on a copy with the adaptor's own scripts; no macro, addon or Python object of the model was run.",
    "No mechanical certification: tolerances, fits and materials of a real part are outside these checks.",
]


def header(operation: str, run_id: str, started: str, status: str) -> dict[str, Any]:
    return {"format": FORMAT, "kind": "freecad-result", "tool": TOOL, "version": VERSION, "operation": operation,
            "runId": run_id, "startedAt": started, "status": status}


def json_bytes(document: dict[str, Any]) -> bytes:
    return (json.dumps(document, ensure_ascii=False, indent=1) + "\n").encode("utf-8")


def emit(document: dict[str, Any]) -> None:
    def render(value: dict[str, Any]) -> str:
        return "{\n" + ",\n".join(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in value.items()) + "\n}\n"

    text = render(document)
    for key in ("diagnostics", "failed", "files", "checks", "errors"):
        items = document.get(key)
        while isinstance(items, list) and items and len(text.encode("utf-16-le")) // 2 > OUTPUT_LIMIT:
            document.setdefault("omitted", {})[key] = document.get("omitted", {}).get(key, 0) + 1
            items.pop()
            text = render(document)
    sys.stdout.write(text)
    sys.stdout.flush()


def file_list(folder: Path) -> list[dict[str, Any]]:
    out = []
    for path in sorted(p for p in folder.rglob("*") if p.is_file()):
        data = path.read_bytes()
        out.append({"path": path.relative_to(folder).as_posix(), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
    return out


def _cell(value: Any) -> str:
    if value is None:
        return ""
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text.replace("|", "\\|").replace("\n", " ")[:160]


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
        lines += [f"| {c['id']} | {c['status']} | {_cell(c.get('expected'))} | {_cell(c.get('measured'))} | {_cell(c.get('detail'))} |" for c in result["checks"]]
        lines.append("")
    if result.get("diagnostics"):
        lines += ["## Diagnostics", "", "| Severity | Code | Object | Message |", "|---|---|---|---|"]
        lines += [f"| {d['severity']} | {d['code']} | {_cell(d.get('object'))} | {_cell(d['message'])} |" for d in result["diagnostics"]]
        lines.append("")
    if result.get("changes"):
        lines += ["## Changes", "", "| Target | Before | After |", "|---|---|---|"]
        lines += [f"| {_cell(c['target'])} | {_cell(c['before'])} | {_cell(c['after'])} |" for c in result["changes"]]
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
        lines += ["## Result solids", "", "| Object | Label | Volume mm^3 | Bounding box | Valid |", "|---|---|---|---|---|"]
        lines += [f"| {o['name']} | {_cell(o['label'])} | {o.get('volume')} | {_cell(o.get('bbox'))} | {o.get('valid')} |" for o in results]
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
    lines += ["## Limits", ""] + [f"- {text}" for text in LIMITS] + [""]
    return "\n".join(lines)
