"""comparison.json, comparison.md and bom.csv in a new run folder, all or nothing (spec REQ-DATA-6b26f2a5 §5)."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
from collections.abc import Callable
from pathlib import Path
from typing import Any

from . import FORMAT, TOOL, VERSION, workspace

LIMITS = [
    "Offers are snapshots of each supplier's declared values at retrievedAt, not live stock; taxes, shipping, duties and future availability are not included.",
    "Only confirmed datasheet values with a page or table, stated under the constraint's conditions, count as evidence; typical, proposed and supplier values never pass a hard constraint (a lifecycle constraint reads the suppliers' lifecycle).",
    "Curves, graphs and scanned pages are not read: a value taken from a figure must be entered and confirmed by a person.",
    "Nothing is ordered, and no schematic, BOM or source file is changed; bom.csv is a proposal.",
]
BOM_HEADER = [
    "Status", "Reference", "Qty", "PerBoard", "Value", "Manufacturer", "MPN", "Package", "Footprint", "Datasheet",
    "Lifecycle", "DropIn", "Supplier", "SKU", "Packaging", "OrderQuantity", "UnitPrice", "ExtendedPrice", "Currency",
    "Stock", "LeadTime", "CapturedAt", "Stale",
]
ALTERNATES = 2


class OutputFailure(Exception):
    """An input or output failure after the request was accepted (exit code 3)."""


def list_separator(choice: str = "auto") -> tuple[str, str]:
    """The CSV separator and decimal mark: `comma` gives , and ., `semicolon` gives ; and , - and `auto` takes the
    Windows list separator Excel uses (Control Panel, Region), else a comma."""
    if choice == "comma":
        return ",", "."
    if choice == "semicolon":
        return ";", ","
    if os.name == "nt":
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Control Panel\International") as key:
                separator = str(winreg.QueryValueEx(key, "sList")[0]).strip()
                decimal = str(winreg.QueryValueEx(key, "sDecimal")[0]).strip()
            if separator == ";":
                return ";", decimal if decimal in (",", ".") else ","
        except OSError:
            pass
    return ",", "."


def _cell(value: object) -> str:
    text = "" if value is None else str(value)
    return text.replace("|", "\\|").replace("\n", " ")


def _table(head: list[str], rows: list[list[object]]) -> list[str]:
    lines = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    lines += ["| " + " | ".join(_cell(cell) for cell in row) + " |" for row in rows]
    return lines + [""]


def _source(source: dict[str, Any]) -> str:
    if source.get("kind") == "supplier":
        return f"supplier {source.get('supplier', source.get('field', ''))} {source.get('sku', '')}".strip()
    if source.get("kind") == "candidate":
        return "candidate package field"
    parts = [
        f"page {source['page']}" if source.get("page") else "",
        source.get("table", ""),
        source.get("figure", ""),
        source.get("revision", ""),
        f"document {source['document']}" if source.get("document") else "",
        source.get("url", ""),
    ]
    return "datasheet " + ", ".join(part for part in parts if part)


def _proposed(document: dict[str, Any]) -> dict[str, Any] | None:
    index = document["proposed"]
    return None if index is None else document["devices"][index]


def _plan_text(found: dict[str, Any] | None) -> str:
    if not found:
        return "-"
    total = f"{found['total']:g} {found['currency']}"
    lines = " + ".join(f"{line['orderQuantity']} at {line['supplier']}" for line in found["lines"])
    cover = {True: "", None: ", stock not stated", False: f", {found['short']} short"}[found["covers"]]
    return f"{total} ({lines}{cover})"


def markdown(document: dict[str, Any]) -> str:
    quantity = f"Quantity {document['quantity']}"
    if document.get("perBoard") or document.get("boards"):
        quantity += f" ({document.get('perBoard') or 1} per board x {document.get('boards') or 1} boards" + (
            f" + {document['attrition'] * 100:g} % attrition)" if document.get("attrition") else ")")
    lines = [f"# {document['title']}", "", f"Run `{document['runId']}`, {document['startedAt']}. {quantity}"
             + (f", prices in {document['currency']}." if document["currency"] else ", no comparable currency.")]
    if document.get("references") or document.get("value"):
        lines += ["", f"References: {document.get('references') or '-'}; value: {document.get('value') or '-'}."]
    lines.append("")
    proposed = _proposed(document)
    lines += [f"**Proposed:** {proposed['manufacturer']} {proposed['mpn']} ({proposed['package'] or 'package not stated'})." if proposed
              else "**Proposed:** none - no candidate meets every hard constraint with confirmed evidence.", ""]
    lines += ["## Summary", ""] + _table(
        ["Rank", "Outcome", "Manufacturer", "MPN", "Package", "Lifecycle", "Drop-in", "Plan", "Risks"],
        [[row["rank"] or "-", row["outcome"], row["manufacturer"] or "-", row["mpn"], row["package"] or "-",
          row["lifecycle"]["status"], row["dropIn"] or "-", _plan_text(row["plan"]), "; ".join(row["risks"]) or "-"]
         for row in document["devices"]],
    )
    for row in document["devices"]:
        lines += [f"## {row['manufacturer']} {row['mpn']} - {row['outcome']}".replace("##  ", "## "), ""]
        facts = []
        if row.get("description"):
            facts.append(row["description"])
        if row["datasheet"]:
            sheet = row["datasheet"]
            facts.append(f"Datasheet: {sheet.get('url') or sheet.get('document', '')} {sheet.get('revision', '')}".rstrip())
        facts.append(f"Lifecycle: {row['lifecycle']['status']}" + (f" ({row['lifecycle']['text']})" if row["lifecycle"]["text"] else ""))
        if row.get("footprint"):
            facts.append(f"KiCad footprint (suggested): {row['footprint']}")
        lines += [" - ".join(facts), ""]
        if row["checks"]:
            lines += _table(
                ["Constraint", "Requirement", "Status", "Value", "Evidence and conditions", "Why unknown", "Readings"],
                [
                    [
                        check["constraint"],
                        check["requirement"],
                        check["status"],
                        check["value"] or "-",
                        "; ".join(
                            f"{item['value']} ({item['basis']}"
                            + "".join(f", {name} {value}" for name, value in item["conditions"].items())
                            + f") - {_source(item['source'])}"
                            for item in check["evidence"]
                        ) or "-",
                        "; ".join(check["reasons"]) or "-",
                        "; ".join(check.get("notes", [])) or "-",
                    ]
                    for check in row["checks"]
                ],
            )
        if row["unconfirmedValues"]:
            lines += ["Unconfirmed values (not evidence):", ""] + [
                f"- {item['name']} {item['value']} ({item['status']}, {_source(item['source'])})" for item in row["unconfirmedValues"]
            ] + [""]
        if row["risks"]:
            lines += ["Risks: " + "; ".join(row["risks"]) + ".", ""]
        if row["plan"]:
            lines += [f"Purchase plan: {_plan_text(row['plan'])}." + (" " + "; ".join(row["plan"]["notes"]) + "." if row["plan"]["notes"] else ""), ""]
        if row["offers"]:
            lines += _table(
                ["Supplier", "SKU", "Packaging", "Stock", "MOQ", "Order qty", "Unit price", "Extended", "Currency", "Lead time", "Captured", "Stale", "Notes"],
                [
                    [o["supplier"], o["sku"], o["packaging"] or "-", "unknown" if o["stock"] is None else o["stock"], o["moq"] or "-",
                     o["orderQuantity"], "unknown" if o["unitPrice"] is None else o["unitPrice"],
                     "-" if o["extendedPrice"] is None else o["extendedPrice"], o["currency"] or "unknown",
                     o["leadTime"] or "-", o["retrievedAt"], "yes" if o["stale"] else "no", "; ".join(o["notes"]) or "-"]
                    for o in row["offers"]
                ],
            )
    if document["warnings"]:
        lines += ["## Warnings", ""] + [f"- {warning}" for warning in document["warnings"]] + [""]
    if document.get("assumptions"):
        lines += ["## Assumptions", "", "How the request was read where it was missing, misspelled or out of range:", ""]
        lines += [f"- {note}" for note in document["assumptions"]] + [""]
    lines += ["## Limits", ""] + [f"- {limit}" for limit in document["limits"]] + [""]
    return "\n".join(lines)


def _csv_cell(value: object) -> object:
    """A text cell a spreadsheet would run as a formula gets a leading quote; +3V3, -5V and numbers stay as they are."""
    if not isinstance(value, str):
        return value
    formula = value.startswith(("=", "@", "\t", "\r")) or (value.startswith(("+", "-")) and any(mark in value for mark in "(|!"))
    return "'" + value if formula else value


def _rows(document: dict[str, Any]) -> list[list[object]]:
    """The proposed device (one row per purchase line) and up to two alternates, ranked after it."""
    proposed = _proposed(document)
    if not proposed:
        return []
    chosen = [("proposed", proposed)] + [
        ("alternate", row) for row in document["devices"] if row["outcome"] == "eligible" and row is not proposed
    ][:ALTERNATES]
    rows: list[list[object]] = []
    for status, device in chosen:
        found = device["plan"]
        lines = (found["lines"] if status == "proposed" else found["lines"][:1]) if found else [{}]
        sheet = device["datasheet"] or {}
        for line in lines:
            rows.append([
                status, document.get("references") or "", document["quantity"], document.get("perBoard") or "",
                document.get("value") or "", device["manufacturer"], device["mpn"], device["package"] or "",
                device.get("footprint") or "", sheet.get("url") or sheet.get("document") or "",
                device["lifecycle"]["status"], device["dropIn"] or "", line.get("supplier", ""), line.get("sku", ""),
                line.get("packaging") or "", line.get("orderQuantity", ""), line.get("unitPrice"), line.get("extendedPrice"),
                line.get("currency") or "", line.get("stock"), line.get("leadTime") or "", line.get("retrievedAt", ""),
                "" if not line else ("yes" if line["stale"] else "no"),
            ])
    return rows


def bom(document: dict[str, Any], separator: str = ",", decimal: str = ".") -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=separator, lineterminator="\r\n")
    writer.writerow(BOM_HEADER)

    def number(cell: object) -> object:
        if isinstance(cell, float):
            text = f"{cell:.6f}".rstrip("0").rstrip(".")
            return text.replace(".", decimal)
        return "" if cell is None else cell

    for row in _rows(document):
        writer.writerow([_csv_cell(number(cell)) for cell in row])
    return buffer.getvalue()


def write(document: dict[str, Any], *, cwd: Path, results_dir: Path, unchanged: Callable[[], bool],
          files: dict[str, tuple[str, bytes]] | None = None) -> list[dict[str, Any]]:
    """Creates the run folder and its files exclusively; a failure removes what this run created."""
    run_dir = results_dir / document["runId"]
    if files is None:
        separator, decimal = document["bom"]["separator"], document["bom"]["decimal"]
        files = {
            "comparison.json": ("comparison-json", (json.dumps(document, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")),
            "comparison.md": ("comparison-markdown", markdown(document).encode("utf-8")),
            # UTF-8 with a byte order mark, so Excel reads Würth, µ and Ω as written.
            "bom.csv": ("bom-csv", bom(document, separator, decimal).encode("utf-8-sig")),
        }
    made: list[Path] = []
    folder = results_dir
    while not folder.exists() and folder != folder.parent:
        made.insert(0, folder)
        folder = folder.parent
    created: list[Path] = []
    try:
        results_dir.mkdir(parents=True, exist_ok=True)
        run_dir.mkdir()
        made.append(run_dir)
        if not workspace.allowed_output(cwd, run_dir):
            raise OutputFailure("The results directory changed while the program ran; the run was discarded.")
        for name, (_, data) in files.items():
            with open(run_dir / name, "xb") as handle:
                created.append(run_dir / name)
                handle.write(data)
        if not unchanged():
            raise OutputFailure("The input file changed while the program ran; the run was discarded.")
    except FileExistsError as error:
        _remove(created, [path for path in made if path != run_dir])
        raise FileExistsError(str(run_dir)) from error
    except (OSError, OutputFailure) as error:
        _remove(created, made)
        if isinstance(error, OutputFailure):
            raise
        raise OutputFailure(f"The results could not be written to '{workspace.relative(cwd, run_dir)}': {error.strerror or error}.") from error
    return [
        {"kind": kind, "path": workspace.relative(cwd, run_dir / name), "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        for name, (kind, data) in files.items()
    ]


def _remove(created: list[Path], made: list[Path]) -> None:
    for path in created:
        try:
            path.unlink()
        except OSError:
            pass
    for path in reversed(made):
        try:
            path.rmdir()
        except OSError:
            pass


def header(run_id: str, started: str, status: str, request: dict[str, Any] | None, operation: str = "compare") -> dict[str, Any]:
    return {
        "format": FORMAT,
        "kind": "parts-compare-summary",
        "tool": {"name": TOOL, "version": VERSION},
        "operation": operation,
        "runId": run_id,
        "startedAt": started,
        "status": status,
        **({"request": request} if request else {}),
    }
