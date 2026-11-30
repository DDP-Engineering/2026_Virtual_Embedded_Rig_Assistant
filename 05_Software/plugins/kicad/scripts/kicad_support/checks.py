"""KiCad's ERC and DRC reports as summaries (spec REQ-DATA-c32834e3 §6.4, §6.5).

Violations are results: counts by severity and type, every violation with its sheet, objects and positions, and
the checks KiCad ignored. KiCad 10 keeps an excluded violation's severity and marks it `"excluded": true`; such a
violation counts as an `exclusion`, never as an error or warning, and keeps KiCad's severity in `kicadSeverity`.
The reference of a symbol object comes from KiCad's item description ("Symbol U101 Pin 1 [...]"), because one pin
UUID serves every instance of a repeated sheet; a footprint object's from "... of R5" or "Footprint R5".
"""

from __future__ import annotations

import re
from collections import Counter
from typing import Any

SEVERITIES = ("error", "warning", "exclusion")
_SYMBOL = re.compile(r"^Symbol (\S+)")
_FOOTPRINT = re.compile(r"(?:\bof |^Footprint )([A-Za-z#_][\w#.-]*)")
_LIBRARY = re.compile(r"(symbol|footprint) library '([^']*)'")
_RANK = {severity: rank for rank, severity in enumerate(SEVERITIES)}

DRC_LIMIT = (
    "DRC compares the board with its design rules only: zero violations does not validate function, current "
    "capacity, impedance or return paths, and close placement alone does not prove good decoupling."
)


def _items(violation: dict[str, Any], symbols: bool) -> list[dict[str, Any]]:
    items = []
    for item in violation.get("items") or []:
        position = item.get("pos") or {}
        entry: dict[str, Any] = {
            "description": item.get("description", ""),
            "uuid": item.get("uuid", ""),
            "x": position.get("x"),
            "y": position.get("y"),
        }
        found = (_SYMBOL if symbols else _FOOTPRINT).search(entry["description"])
        if found:
            entry["reference"] = found.group(1)
        items.append(entry)
    return items


def _entry(violation: dict[str, Any], symbols: bool, sheet: dict[str, Any] | None = None) -> dict[str, Any]:
    severity = violation.get("severity", "")
    entry: dict[str, Any] = {
        "type": violation.get("type", ""),
        "severity": "exclusion" if violation.get("excluded") else severity,
        "description": violation.get("description", ""),
    }
    if violation.get("excluded"):
        entry["kicadSeverity"] = severity
    if sheet is not None:
        entry["sheet"] = {"path": sheet.get("path", ""), "uuidPath": sheet.get("uuid_path", "")}
    entry["items"] = _items(violation, symbols)
    return entry


def _counts(entries: list[dict[str, Any]]) -> dict[str, int]:
    found = Counter(entry["severity"] for entry in entries)
    return {severity: found.get(severity, 0) for severity in SEVERITIES} | {
        severity: count for severity, count in found.items() if severity not in SEVERITIES
    }


def _ordered(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(entries, key=lambda entry: _RANK.get(entry["severity"], len(SEVERITIES)))


def libraries(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Library issues grouped by library: [{kind, library, count}] (one missing library gives one line)."""
    found: Counter[tuple[str, str]] = Counter()
    for entry in entries:
        if entry["type"] in ("lib_symbol_issues", "footprint_link_issues", "lib_symbol_mismatch", "lib_footprint_issues"):
            match = _LIBRARY.search(entry["description"])
            kind = match.group(1) if match else ("symbol" if entry["type"].startswith("lib_symbol") else "footprint")
            found[(kind, match.group(2) if match else entry["description"][:80])] += 1
    return [{"kind": kind, "library": library, "count": count} for (kind, library), count in found.most_common()]


def _key(entry: dict[str, Any]) -> tuple:
    return (entry["type"], entry.get("sheet", {}).get("path", ""), tuple(sorted(item["uuid"] for item in entry["items"])))


def erc(report: dict[str, Any]) -> dict[str, Any]:
    found = [_entry(violation, True, sheet) for sheet in report.get("sheets") or [] for violation in sheet.get("violations") or []]
    # kicad-cli 10.0.8 reports an excluded ERC violation twice: once excluded and once again as found (observed);
    # the second is the same violation, so it is dropped.
    excluded = {_key(entry) for entry in found if entry["severity"] == "exclusion"}
    violations = _ordered([entry for entry in found if entry["severity"] == "exclusion" or _key(entry) not in excluded])
    return {
        "counts": _counts(violations),
        "types": dict(Counter(entry["type"] for entry in violations)),
        "violations": violations,
        "ignoredChecks": [check.get("key", "") for check in report.get("ignored_checks") or []],
        "libraryIssues": libraries(violations),
    }


def drc(report: dict[str, Any], parity_checked: bool, refilled: bool) -> dict[str, Any]:
    violations = _ordered([_entry(item, False) for item in report.get("violations") or []])
    unconnected = [_entry(item, False) for item in report.get("unconnected_items") or []]
    parity = [_entry(item, False) for item in report.get("schematic_parity") or []]
    return {
        "counts": {"violations": _counts(violations), "unconnected": len(unconnected), "parity": len(parity)},
        "types": dict(Counter(entry["type"] for entry in [*violations, *unconnected, *parity])),
        "violations": violations,
        "unconnected": unconnected,
        "parity": parity,
        "ignoredChecks": [check.get("key", "") for check in report.get("ignored_checks") or []],
        "libraryIssues": libraries(violations),
        "zonesRefilled": refilled,
        "parityChecked": parity_checked,
    }
