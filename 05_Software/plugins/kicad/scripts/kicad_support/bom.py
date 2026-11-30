"""The normalized BOM (spec REQ-DATA-c32834e3 §6.3): groups of equal value, footprint, manufacturer, MPN, DNP flag
and any extra field asked for. Its CSV columns are the ones parts-search's `bom-import` reads (Quantity,
References, Value, Footprint, Manufacturer, MPN, Datasheet, DNP), so a BOM goes to parts-search unchanged."""

from __future__ import annotations

import csv
import io
import re
from typing import Any

from .netlist import key

_DIGITS = re.compile(r"(\d+)")
HEADER = ["Quantity", "References", "Value", "Footprint", "Manufacturer", "MPN", "Description", "Datasheet", "DNP"]


def natural(text: str) -> tuple:
    """R2 before R10."""
    return tuple((1, int(part), "") if part.isdigit() else (0, 0, part) for part in _DIGITS.split(text))


def _extra(instance: dict[str, Any], name: str) -> str:
    for field, text in instance["fields"].items():
        if key(field) == key(name):
            return text
    return ""


def build(instances: list[dict[str, Any]], extra: list[str] | None = None) -> dict[str, Any]:
    extra = extra or []
    included = [item for item in instances if not item["excludeFromBom"]]
    excluded = sorted((item for item in instances if item["excludeFromBom"]), key=lambda item: natural(item["reference"]))
    groups: dict[tuple, list[dict[str, Any]]] = {}
    for item in included:
        group = (item["value"], item["footprint"], item.get("manufacturer") or "", item["mpn"] or "", item["dnp"], *(_extra(item, name) for name in extra))
        groups.setdefault(group, []).append(item)
    rows = []
    for group, members in groups.items():
        value, footprint, manufacturer, mpn, dnp, *extras = group
        references = sorted({item["reference"] for item in members}, key=natural)
        first = members[0]
        row: dict[str, Any] = {
            "quantity": len(references),
            "references": references,
            "value": value,
            "footprint": footprint,
            "manufacturer": manufacturer or None,
            "mpn": mpn or None,
            "description": first.get("description"),
            "datasheet": first.get("datasheet"),
            "dnp": dnp,
        }
        if extra:
            row["fields"] = dict(zip(extra, extras))
        rows.append(row)
    rows.sort(key=lambda row: natural(row["references"][0]))
    parts = len({item["reference"] for item in included})
    return {"rows": rows, "excluded": excluded, "instances": instances, "included": parts}


def _csv_cell(text: str) -> str:
    """A cell a spreadsheet would run as a formula gets a leading quote; values such as +3V3 or -5V stay as they are."""
    formula = text.startswith(("=", "@", "\t", "\r")) or (text.startswith(("+", "-")) and any(mark in text for mark in "(|!"))
    return "'" + text if formula else text


def csv_text(rows: list[dict[str, Any]], extra: list[str] | None = None) -> str:
    extra = extra or []
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow([*HEADER, *extra])
    for row in rows:
        texts = [",".join(row["references"]), row["value"], row["footprint"], row.get("manufacturer") or "", row["mpn"] or "", row.get("description") or "", row.get("datasheet") or ""]
        extras = [(row.get("fields") or {}).get(name, "") for name in extra]
        writer.writerow([row["quantity"], *(_csv_cell(text) for text in texts), "yes" if row["dnp"] else "", *(_csv_cell(text) for text in extras)])
    return buffer.getvalue()
