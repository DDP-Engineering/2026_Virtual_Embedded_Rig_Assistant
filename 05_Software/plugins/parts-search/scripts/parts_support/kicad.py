"""BOM import and export (spec REQ-DATA-6b26f2a5 §6): a KiCad BOM CSV becomes a worklist of lines, each with a
search and a draft comparison request; the bom.csv files of several comparison runs merge into one project BOM."""

from __future__ import annotations

import csv
import io
import math
import re
from typing import Any

from . import packages
from .request import price_text

_COLUMNS = {
    "reference": ("reference", "references", "ref", "refs", "designator", "designators", "refdes"),
    "value": ("value", "val", "comment"),
    "footprint": ("footprint", "package", "case", "packagecase"),
    "quantity": ("qty", "quantity", "qtyperboard", "count", "amount"),
    "dnp": ("dnp", "donotpopulate", "donotplace", "excludefrombom", "exclude", "notfitted"),
    "mpn": ("mpn", "manufacturerpartnumber", "mfrpartnumber", "mfrno", "mfrpn", "partnumber", "manufacturerpn", "pn"),
    "manufacturer": ("manufacturer", "mfr", "mfg", "maker", "manufacturername"),
    "datasheet": ("datasheet", "datasheeturl"),
}
_FAMILIES = (("FB", "ferrite bead"), ("LED", "LED"), ("SW", "switch"), ("TP", "test point"), ("R", "resistor"),
             ("C", "capacitor"), ("L", "inductor"), ("D", "diode"), ("Q", "transistor"), ("Y", "crystal"),
             ("X", "crystal"), ("F", "fuse"), ("J", "connector"), ("P", "connector"), ("K", "relay"), ("U", ""))


def _key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.casefold())


def decode(data: bytes) -> str:
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("latin-1")


def _dialect(text: str) -> str:
    first = next((line for line in text.splitlines() if line.strip()), "")
    counts = {mark: first.count(mark) for mark in (",", ";", "\t")}
    return max(counts, key=lambda mark: counts[mark]) if any(counts.values()) else ","


def _rows(text: str) -> list[dict[str, str]]:
    reader = csv.reader(io.StringIO(text), delimiter=_dialect(text))
    table = [row for row in reader if any(cell.strip() for cell in row)]
    if table and table[0] and table[0][0].lower().startswith("sep="):
        table = table[1:]
    if not table:
        return []
    head = [_key(cell) for cell in table[0]]
    columns: dict[int, str] = {}
    for position, name in enumerate(head):
        for field, spellings in _COLUMNS.items():
            if name in spellings and field not in columns.values():
                columns[position] = field
    return [{columns[i]: cell.strip() for i, cell in enumerate(row) if i in columns} for row in table[1:]]


def _family(references: list[str]) -> str:
    first = references[0] if references else ""
    for prefix, family in _FAMILIES:
        if re.fullmatch(rf"{prefix}\d+[A-Za-z]?", first, re.IGNORECASE):
            return family
    return ""


def _dnp(text: str | None) -> bool:
    return bool(text) and _key(text or "") not in ("", "0", "no", "false", "n", "fitted")


def import_bom(data: bytes, boards: int, attrition: float, notes: list[str]) -> list[dict[str, Any]]:
    """Lines of a KiCad (or similar) BOM CSV: one per value, footprint, MPN and fitting, with its references."""
    rows = _rows(decode(data))
    if not rows:
        notes.append("The BOM holds no rows under a header line.")
        return []
    if not any("reference" in row for row in rows):
        notes.append("No Reference column was found; lines carry no references.")
    groups: dict[tuple[str, ...], dict[str, Any]] = {}
    for number, row in enumerate(rows, 2):
        references = [ref for ref in re.split(r"[\s,;]+", row.get("reference", "")) if ref]
        key = tuple(row.get(field, "").casefold() for field in ("value", "footprint", "mpn", "manufacturer")) + (str(_dnp(row.get("dnp"))),)
        group = groups.setdefault(key, {"references": [], "count": 0, "row": row})
        group["references"] += references
        stated = row.get("quantity", "")
        if re.fullmatch(r"\d+", stated):
            group["count"] += int(stated)
        else:
            if stated:
                notes.append(f"Row {number}: quantity '{stated[:20]}' is not a whole number; the references are counted.")
            group["count"] += max(1, len(references))
    lines = []
    for position, group in enumerate(groups.values(), 1):
        row = group["row"]
        per_board = group["count"]
        dnp = _dnp(row.get("dnp"))
        footprint = row.get("footprint") or None
        package = packages.from_kicad(footprint) if footprint and ":" in footprint else packages.canonical(footprint)
        references = ", ".join(dict.fromkeys(group["references"]))
        family = _family(group["references"])
        quantity = 0 if dnp else math.ceil(per_board * boards * (1 + attrition) - 1e-9)
        mpn = row.get("mpn") or None
        value = row.get("value") or None
        search = {"mpn": mpn} if mpn else {"query": " ".join(part for part in (family, value, package) if part)[:200] or (value or "part")}
        lines.append({
            "line": position,
            "references": references,
            "quantityPerBoard": per_board,
            "quantity": quantity,
            "dnp": dnp,
            "value": value,
            "footprint": footprint,
            "package": package,
            "manufacturer": row.get("manufacturer") or None,
            "mpn": mpn,
            "datasheet": row.get("datasheet") or None,
            "search": search,
            "request": {
                "title": f"{references or value or 'Line ' + str(position)}: {value or ''} {package or ''}".strip(),
                "references": references,
                "value": value,
                "perBoard": per_board,
                "boards": boards,
                **({"attrition": attrition} if attrition else {}),
                "constraints": [],
                "candidates": [],
            },
        })
    return lines


def lines_markdown(lines: list[dict[str, Any]], boards: int, attrition: float, notes: list[str]) -> str:
    out = [f"# BOM lines for {boards} board(s)" + (f" with {attrition * 100:g} % attrition" if attrition else ""), ""]
    out += ["| Line | References | Per board | Quantity | Value | Package | MPN | Search |", "|---|---|---|---|---|---|---|---|"]
    for line in lines:
        search = f"mpn {line['search']['mpn']}" if "mpn" in line["search"] else f"query '{line['search']['query']}'"
        out.append(
            f"| {line['line']} | {line['references'] or '-'} | {line['quantityPerBoard']} | "
            f"{'DNP' if line['dnp'] else line['quantity']} | {line['value'] or '-'} | {line['package'] or line['footprint'] or '-'} | "
            f"{line['mpn'] or '-'} | {search} |"
        )
    if notes:
        out += ["", "## Notes", ""] + [f"- {note}" for note in notes]
    return "\n".join(out) + "\n"


def merge_boms(sources: list[tuple[str, bytes]], notes: list[str]) -> tuple[list[str], list[list[str]], dict[str, float]]:
    """The proposed rows of several bom.csv files, with the total extended price per currency."""
    header: list[str] = []
    merged: list[list[str]] = []
    totals: dict[str, float] = {}
    for name, data in sources:
        text = decode(data)
        reader = list(csv.reader(io.StringIO(text), delimiter=_dialect(text)))
        if not reader:
            notes.append(f"{name} is empty.")
            continue
        head = reader[0]
        header = header or head
        index = {column: head.index(column) for column in head}
        for row in reader[1:]:
            if not row or row[index.get("Status", 0)] != "proposed":
                continue
            cells = [row[index[column]] if column in index and index[column] < len(row) else "" for column in header]
            merged.append(cells)
            amount = price_text(cells[header.index("ExtendedPrice")]) if "ExtendedPrice" in header else None
            currency = cells[header.index("Currency")] if "Currency" in header else ""
            if amount is not None and currency:
                totals[currency] = round(totals.get(currency, 0.0) + amount, 6)
        if not any(row and row[index.get("Status", 0)] == "proposed" for row in reader[1:]):
            notes.append(f"{name} proposes no part.")
    return header, merged, totals
