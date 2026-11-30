"""`kicad-tool diff`: what changed between two revisions of a project (spec REQ-DATA-c32834e3 §6.9).

Schematic side from KiCad's netlists: parts added, removed or changed (value, footprint, MPN, DNP, BOM flag) and
nets whose pins changed. Board side from the board files: footprints added, removed, moved, turned, flipped or
changed, and the totals of copper layers, tracks, vias and zones. Items are matched by reference and net name: a
renamed net shows as one removed and one added.
"""

from __future__ import annotations

from typing import Any

from .board import Board

_PART_FIELDS = ("value", "footprint", "mpn", "dnp", "excludeFromBom")


def _components(data: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    return {item["reference"]: item for item in (data or {}).get("components", [])}


def _nets(data: dict[str, Any] | None) -> dict[str, set[str]]:
    return {net["name"]: {f"{node['reference']}.{node['pin']}" for node in net["nodes"]} for net in (data or {}).get("nets", []) if not net["name"].startswith("unconnected-(")}


def _shown(items: set[str], limit: int = 8) -> str:
    ordered = sorted(items)
    return ", ".join(ordered[:limit]) + (f", +{len(ordered) - limit}" if len(ordered) > limit else "")


def schematic(old: dict[str, Any] | None, new: dict[str, Any] | None) -> list[dict[str, Any]]:
    changes: list[dict[str, Any]] = []
    before, after = _components(old), _components(new)
    for ref in sorted(set(after) - set(before)):
        changes.append({"change": "added", "item": f"part {ref}", "detail": f"{after[ref]['value']} {after[ref]['footprint']}"})
    for ref in sorted(set(before) - set(after)):
        changes.append({"change": "removed", "item": f"part {ref}", "detail": f"{before[ref]['value']} {before[ref]['footprint']}"})
    for ref in sorted(set(before) & set(after)):
        differences = [f"{name} {before[ref].get(name)!r} -> {after[ref].get(name)!r}" for name in _PART_FIELDS if before[ref].get(name) != after[ref].get(name)]
        if differences:
            changes.append({"change": "changed", "item": f"part {ref}", "detail": "; ".join(differences)})
    nets_before, nets_after = _nets(old), _nets(new)
    for name in sorted(set(nets_after) - set(nets_before)):
        changes.append({"change": "added", "item": f"net {name}", "detail": _shown(nets_after[name])})
    for name in sorted(set(nets_before) - set(nets_after)):
        changes.append({"change": "removed", "item": f"net {name}", "detail": _shown(nets_before[name])})
    for name in sorted(set(nets_before) & set(nets_after)):
        gained, lost = nets_after[name] - nets_before[name], nets_before[name] - nets_after[name]
        if gained or lost:
            detail = "; ".join(part for part in (f"+ {_shown(gained)}" if gained else "", f"- {_shown(lost)}" if lost else "") if part)
            changes.append({"change": "connections", "item": f"net {name}", "detail": detail})
    return changes


def _totals(board: Board) -> dict[str, Any]:
    return {
        "copperLayers": len(board.copper()),
        "footprints": len(board.footprints),
        "trackSegments": sum(item["segments"] for item in board.tracks.values()),
        "trackLength": round(sum(item["length"] for item in board.tracks.values()), 3),
        "vias": sum(board.vias.values()),
        "zones": len(board.zones),
    }


def layout(old: Board | None, new: Board | None) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    if old is None or new is None:
        return [], {}
    changes: list[dict[str, Any]] = []
    before = {item["reference"]: item for item in old.footprints}
    after = {item["reference"]: item for item in new.footprints}
    for ref in sorted(set(after) - set(before)):
        changes.append({"change": "added", "item": f"footprint {ref}", "detail": f"{after[ref]['libId']} at ({after[ref]['x']}, {after[ref]['y']})"})
    for ref in sorted(set(before) - set(after)):
        changes.append({"change": "removed", "item": f"footprint {ref}", "detail": before[ref]["libId"]})
    for ref in sorted(set(before) & set(after)):
        a, b = before[ref], after[ref]
        details = []
        if abs(a["x"] - b["x"]) > 1e-4 or abs(a["y"] - b["y"]) > 1e-4:
            details.append(f"moved ({a['x']}, {a['y']}) -> ({b['x']}, {b['y']})")
        if abs((a["rotation"] or 0) - (b["rotation"] or 0)) > 1e-4:
            details.append(f"rotation {a['rotation']} -> {b['rotation']}")
        if a["layer"] != b["layer"]:
            details.append(f"side {a['layer']} -> {b['layer']}")
        for name in ("libId", "value", "dnp"):
            if a[name] != b[name]:
                details.append(f"{name} {a[name]!r} -> {b[name]!r}")
        if details:
            changes.append({"change": "moved" if details[0].startswith(("moved", "rotation", "side")) else "changed", "item": f"footprint {ref}", "detail": "; ".join(details)})
    totals_before, totals_after = _totals(old), _totals(new)
    return changes, {key: {"before": totals_before[key], "after": totals_after[key]} for key in totals_before if totals_before[key] != totals_after[key]}
