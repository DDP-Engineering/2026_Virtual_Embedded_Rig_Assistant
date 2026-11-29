"""Command line of parts-compare (spec REQ-DATA-6b26f2a5 §1): compare, scaffold, bom-import and bom-merge."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import secrets
import sys
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import TOOL, VERSION, kicad, scaffold, workspace
from .evaluate import compare
from .report import (
    BOM_HEADER,
    LIMITS,
    OutputFailure,
    _csv_cell,
    header,
    list_separator,
    write,
)
from .request import Problem, Refused, load_json, price_text, read
from .units import Quantity, read_value

INPUT_LIMIT = 4 * 1024 * 1024
OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "electronics-results"
DESCRIPTION = __doc__ or ""
FIELDS = """
request (every field may be missing or loosely spelled; each reading is listed under assumptions):
  "title", "quantity" (or "perBoard" x "boards" x (1 + "attrition")), "currency"? (none: the offers' common one),
  "rates"? {"USD": 0.92} (request-currency units per unit), "references"?, "value"?,
  "constraints": [{"id", "parameter", "op" (<=, >=, ==, in, covers, within), "value" (quantity, range, text or
    list), "conditions"? {name: {"op", "value"} | "value"}}],
  "preferences"?: [{"parameter", "goal": min|max} | {"criterion": price|stock|lifecycle}],
  "replaces"? {"manufacturer", "mpn", "pinout", "footprint"},
  "candidates": [{"manufacturer", "mpn", "package"?, "datasheet"? {"url" | "document", "revision"?},
    "pinout"? / "footprint"? {"value", "page"}, "lifecycle"?, "lifecycleStatus"?, "parameters"? [{"name", "value",
    "basis" (min|typ|max|nominal|rating|limit), "conditions"? {name: value}, "source" ({"kind": "datasheet", "page"?,
    "table"?, "figure"?, "document"?} or {"kind": "supplier", "supplier"}), "status" (confirmed|proposed)}],
    "offers"? [{"supplier", "sku", "retrievedAt", "priceBreaks": [{"quantity", "unitPrice"}], "packaging"?,
    "stock"?, "moq"?, "multiple"?, "currency"?, "region"?, "url"?, "leadTime"?}]}]
  A parts_search device or offer can be pasted as it is.
quantity: "40 mΩ", "4k7", "3V3", "1,5 V", "10 V/µs", {"value": 40, "unit": "mΩ"}; range: "-40..125 °C",
  "2.7 V to 5.5 V", "3.3 V ± 2 %". Only confirmed datasheet values with a page or table, under the constraint's
  conditions, are evidence. covers: the part's range holds the wanted one; within: every guaranteed value lies inside.
"""


class _Once(argparse.Action):
    def __call__(self, parser, namespace, values, option_string=None):  # type: ignore[no-untyped-def]
        if getattr(namespace, f"_seen_{self.dest}", False):
            parser.error(f"{option_string} was given more than once")
        setattr(namespace, f"_seen_{self.dest}", True)
        setattr(namespace, self.dest, values)


def _run_id(value: str) -> str:
    if not workspace.valid_run_id(value):
        raise argparse.ArgumentTypeError(
            "use 1..64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit; device names such as NUL are not accepted"
        )
    return value


def _common(command: argparse.ArgumentParser, source: bool = True) -> None:
    if source:
        group = command.add_mutually_exclusive_group(required=True)
        group.add_argument("--json", action=_Once, metavar="TEXT", help="the input as one JSON text")
        group.add_argument("--input", action=_Once, metavar="FILE", help="a UTF-8 input file inside the working directory")
    command.add_argument("--run-id", action=_Once, type=_run_id, metavar="ID", help="identifier of this run (default: UTC time and random hex)")
    command.add_argument(
        "--results-dir", action=_Once, default=DEFAULT_RESULTS, metavar="DIR",
        help=f"folder for run folders, inside the working directory (default: {DEFAULT_RESULTS})",
    )


def _separator_option(command: argparse.ArgumentParser) -> None:
    command.add_argument(
        "--csv-separator", action=_Once, choices=("auto", "comma", "semicolon"), default="auto",
        help="bom.csv separator: auto (the Windows list separator Excel uses, else comma), comma (with decimal point) or semicolon (with decimal comma)",
    )


def _parser() -> argparse.ArgumentParser:
    formatter = argparse.RawDescriptionHelpFormatter
    parser = argparse.ArgumentParser(prog=TOOL, description="Evidence-based component comparison and BOM help, offline.", allow_abbrev=False, formatter_class=formatter)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    commands = parser.add_subparsers(dest="operation", metavar="operation", required=True)
    text = "compare candidates against hard constraints, then preferences; write comparison.json, comparison.md and bom.csv"
    command = commands.add_parser("compare", help=text, description=text, epilog=FIELDS, allow_abbrev=False, formatter_class=formatter)
    _common(command)
    _separator_option(command)
    text = "turn saved parts_search results into a draft comparison request (request.json)"
    command = commands.add_parser("scaffold", help=text, description=text, allow_abbrev=False, formatter_class=formatter)
    _common(command)
    command.add_argument("--quantity", action=_Once, type=int, metavar="N", help="pieces to buy (default: the search's quantity, else 1)")
    command.add_argument("--title", action=_Once, metavar="TEXT", help="title of the comparison")
    text = "read a KiCad BOM CSV into lines with references, quantities, a search and a draft request each (bom-lines.json, bom-lines.md)"
    command = commands.add_parser("bom-import", help=text, description=text, allow_abbrev=False, formatter_class=formatter)
    _common(command)
    command.add_argument("--boards", action=_Once, type=int, default=1, metavar="N", help="boards to build (default 1)")
    command.add_argument("--attrition", action=_Once, default="0", metavar="SHARE", help="extra parts, such as 5%% or 0.05 (default 0)")
    text = "merge the proposed rows of the bom.csv of several comparison runs into one project bom.csv and bom.md"
    command = commands.add_parser("bom-merge", help=text, description=text, allow_abbrev=False, formatter_class=formatter)
    command.add_argument("--from", dest="sources", action=_Once, nargs="+", required=True, metavar="RUN", help="run folders or bom.csv files")
    _common(command, source=False)
    _separator_option(command)
    return parser


def _stamp(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def _emit(document: dict[str, Any]) -> None:
    """One field per line; lists are shortened from the end until the text fits the runner's window."""
    def render(value: dict[str, Any]) -> str:
        return "{\n" + ",\n".join(f"  {json.dumps(key)}: {json.dumps(item, ensure_ascii=False)}" for key, item in value.items()) + "\n}\n"

    text = render(document)
    for key in ("assumptions", "warnings", "errors", "devices", "lines"):
        items = document.get(key)
        while isinstance(items, list) and items and len(text.encode("utf-16-le")) // 2 > OUTPUT_LIMIT:
            dropped = document.setdefault("omitted", {})
            dropped[key] = dropped.get(key, 0) + 1
            items.pop()
            text = render(document)
    sys.stdout.write(text)
    sys.stdout.flush()


def _read_input(cwd: Path, raw: str, spelled: Path, option: str = "--input") -> tuple[bytes, str]:
    try:
        resolved = workspace.regular_file(cwd, raw, option, spelled)
        if resolved.stat().st_size > INPUT_LIMIT:
            raise Refused([Problem("path", "", f"{option} '{raw[:120]}' is larger than {INPUT_LIMIT} bytes.")])
        return resolved.read_bytes(), workspace.relative(cwd, resolved)
    except workspace.PathRefused as error:
        raise Refused([Problem("path", "", str(error))]) from error
    except OSError as error:
        raise Refused([Problem("path", "", f"{option} '{raw[:120]}' cannot be read: {error.strerror or error}.")]) from error


def _free_run(results_dir: Path, run_id: str, notes: list[str]) -> str:
    """The run id, or the first `<id>-<n>` whose folder does not exist yet: a run never overwrites another."""
    if not (results_dir / run_id).exists():
        return run_id
    for number in range(2, 1000):
        fresh = f"{run_id[:58]}-{number}"
        if not (results_dir / fresh).exists():
            notes.append(f"The run folder '{run_id}' already exists; this run is '{fresh}'.")
            return fresh
    raise Refused([Problem("output", "", f"The run folders '{run_id}' to '{run_id}-999' all exist. Use another --run-id.")])


def _write(document: dict[str, Any], cwd: Path, results_dir: Path, unchanged: Callable[[], bool],
           files: dict[str, tuple[str, bytes]] | None, notes: list[str]) -> list[dict[str, Any]]:
    for _ in range(3):
        document["runId"] = _free_run(results_dir, document["runId"], notes)
        try:
            return write(document, cwd=cwd, results_dir=results_dir, unchanged=unchanged, files=files)
        except FileExistsError:
            continue  # another run took the folder in between: take the next free one
    raise Refused([Problem("output", "", f"The run folder '{document['runId']}' could not be created. Use another --run-id.")])


def main(argv: list[str]) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")  # type: ignore[union-attr]
    args = _parser().parse_args(argv)
    started = datetime.now(timezone.utc)
    run_id: str = args.run_id or f"{started.strftime('%Y%m%dT%H%M%SZ')}-{secrets.token_hex(4)}"
    spelled = workspace.entered_directory()
    cwd = Path(os.path.realpath(spelled))
    request: dict[str, Any] | None = None
    try:
        try:
            results_dir = workspace.results_directory(cwd, args.results_dir, spelled)
        except workspace.PathRefused as error:
            raise Refused([Problem("path", "", str(error))]) from error
        data, request = b"", None
        if getattr(args, "input", None) is not None:
            data, relative = _read_input(cwd, args.input, spelled)
            request = {"origin": "file", "path": relative, "sha256": hashlib.sha256(data).hexdigest()}
        elif getattr(args, "json", None) is not None:
            data = os.fsencode(args.json)
            request = {"origin": "inline", "sha256": hashlib.sha256(data).hexdigest()}
        digest = request["sha256"] if request else ""

        def unchanged() -> bool:
            if getattr(args, "input", None) is None:
                return True
            try:
                return hashlib.sha256(_read_input(cwd, args.input, spelled)[0]).hexdigest() == digest
            except Refused:
                return False

        operation = {"compare": _compare, "scaffold": _scaffold, "bom-import": _bom_import, "bom-merge": _bom_merge}[args.operation]
        summary = operation(args, data, request, started, run_id, cwd, results_dir, spelled, unchanged)
        _emit(summary)
        return 0
    except Refused as error:
        _emit({**header(run_id, _stamp(started), "error", request, args.operation), "errors": [problem.json() for problem in error.problems]})
        return 2
    except OutputFailure as error:
        _emit({**header(run_id, _stamp(started), "error", request, args.operation), "errors": [Problem("output", "", str(error)).json()]})
        return 3


def _text(data: bytes) -> str:
    try:
        return data.decode("utf-8").removeprefix("﻿")
    except UnicodeDecodeError as error:
        raise Refused([Problem("json", "", "The input is not UTF-8 text.")]) from error


def _compare(args: Any, data: bytes, request: dict[str, Any], started: datetime, run_id: str, cwd: Path,
             results_dir: Path, spelled: Path, unchanged: Callable[[], bool]) -> dict[str, Any]:
    notes: list[str] = []
    parsed = read(load_json(_text(data), notes), started, notes)
    outcome = compare(parsed, started)
    separator, decimal = list_separator(args.csv_separator)
    document = {
        "format": 1,
        "kind": "parts-comparison",
        "tool": {"name": TOOL, "version": VERSION},
        "runId": run_id,
        "startedAt": _stamp(started),
        "finishedAt": _stamp(datetime.now(timezone.utc)),
        "request": request,
        "title": parsed.title,
        "quantity": parsed.quantity,
        "perBoard": parsed.per_board,
        "boards": parsed.boards,
        "attrition": parsed.attrition,
        "references": parsed.references,
        "value": parsed.value,
        "currency": outcome["currency"],
        "rates": parsed.rates,
        "constraints": [{"id": c.id, "parameter": c.parameter, "op": c.op} for c in parsed.constraints],
        "preferences": parsed.preferences,
        "devices": outcome["devices"],
        "proposed": None if outcome["proposed"] is None else outcome["devices"].index(outcome["proposed"]),
        "warnings": outcome["warnings"],
        "assumptions": parsed.notes,
        "bom": {"separator": separator, "decimal": decimal, "encoding": "utf-8 with byte order mark"},
        "limits": LIMITS,
    }
    artifacts = _write(document, cwd, results_dir, unchanged, None, parsed.notes)
    summary = header(document["runId"], _stamp(started), "ok", request)
    summary.update(
        {
            "artifacts": artifacts,
            "devices": [{"mpn": row["mpn"], "outcome": row["outcome"], "rank": row["rank"], "lifecycle": row["lifecycle"]["status"]} for row in outcome["devices"]],
            "proposed": None if outcome["proposed"] is None else outcome["proposed"]["mpn"],
            "warnings": outcome["warnings"],
            "assumptions": parsed.notes,
        }
    )
    return summary


def _scaffold(args: Any, data: bytes, request: dict[str, Any], started: datetime, run_id: str, cwd: Path,
              results_dir: Path, spelled: Path, unchanged: Callable[[], bool]) -> dict[str, Any]:
    notes: list[str] = []
    results = scaffold.results_of(load_json_any(_text(data)), notes)
    quantity = args.quantity if args.quantity and args.quantity > 0 else None
    if args.quantity is not None and quantity is None:
        notes.append(f"--quantity {args.quantity} is not a positive number; ignored.")
    body = scaffold.draft(results, quantity, args.title, notes)
    text = json.dumps(body, indent=2, ensure_ascii=False) + "\n"
    document = {"runId": run_id}
    files = {"request.json": ("request-json", text.encode("utf-8"))}
    artifacts = _write(document, cwd, results_dir, unchanged, files, notes)
    summary = header(document["runId"], _stamp(started), "ok", request, "scaffold")
    summary.update({
        "artifacts": artifacts,
        "candidates": len(body["candidates"]),
        "quantity": body["quantity"],
        "next": "Write the hard constraints and preferences, confirm the critical values in each datasheet, then run parts-compare compare --input " + artifacts[0]["path"],
        "assumptions": notes,
    })
    return summary


def load_json_any(text: str) -> Any:
    try:
        return json.loads(text)
    except json.JSONDecodeError as error:
        raise Refused([Problem("json", "", f"The input is not valid JSON: {error.msg} at line {error.lineno}, column {error.colno}.")]) from error


def _bom_import(args: Any, data: bytes, request: dict[str, Any], started: datetime, run_id: str, cwd: Path,
                results_dir: Path, spelled: Path, unchanged: Callable[[], bool]) -> dict[str, Any]:
    notes: list[str] = []
    boards = args.boards
    if boards < 1:
        notes.append(f"--boards {boards} is not positive; 1 is used.")
        boards = 1
    found = read_value(args.attrition)
    attrition = 0.0
    if isinstance(found, Quantity) and found.base in ("", "%") and found.si >= 0:
        attrition = found.si / 100 if found.base == "%" or found.si > 1 else found.si
    else:
        notes.append(f"--attrition '{args.attrition}' is not a share such as 5% or 0.05; none is used.")
    lines = kicad.import_bom(data, boards, attrition, notes)
    body = {"format": 1, "kind": "parts-bom-lines", "boards": boards, "attrition": attrition, "lines": lines, "notes": notes}
    files = {
        "bom-lines.json": ("bom-lines-json", (json.dumps(body, indent=2, ensure_ascii=False) + "\n").encode("utf-8")),
        "bom-lines.md": ("bom-lines-markdown", kicad.lines_markdown(lines, boards, attrition, notes).encode("utf-8")),
    }
    document = {"runId": run_id}
    artifacts = _write(document, cwd, results_dir, unchanged, files, notes)
    summary = header(document["runId"], _stamp(started), "ok", request, "bom-import")
    summary.update({
        "artifacts": artifacts,
        "lines": [{"line": line["line"], "references": line["references"], "quantity": line["quantity"], "search": line["search"]} for line in lines],
        "assumptions": notes,
    })
    return summary


def _bom_merge(args: Any, data: bytes, request: dict[str, Any] | None, started: datetime, run_id: str, cwd: Path,
               results_dir: Path, spelled: Path, unchanged: Callable[[], bool]) -> dict[str, Any]:
    notes: list[str] = []
    sources: list[tuple[str, bytes]] = []
    for raw in args.sources:
        path = raw if raw.lower().endswith(".csv") else f"{raw.rstrip('/').rstrip(chr(92))}/bom.csv"
        if not raw.lower().endswith(".csv") and "/" not in raw and "\\" not in raw and not (cwd / raw).is_dir():
            path = f"{args.results_dir}/{raw}/bom.csv"  # a bare run id names a run in the results directory
        try:
            content, relative = _read_input(cwd, path, spelled, "--from")
        except Refused as error:
            notes.append(f"{raw}: {error.problems[0].message}")
            continue
        sources.append((relative, content))
    header_row, rows, totals = kicad.merge_boms(sources, notes)
    separator, decimal = list_separator(args.csv_separator)
    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=separator, lineterminator="\r\n")
    writer.writerow(header_row or BOM_HEADER)
    prices = {header_row.index(name) for name in ("UnitPrice", "ExtendedPrice") if name in header_row}
    for row in rows:
        # Runs written with another separator keep their numbers: prices are written again with this run's decimal mark.
        cells = [
            (f"{amount:.6f}".rstrip("0").rstrip(".").replace(".", decimal) if (amount := price_text(cell)) is not None else cell)
            if position in prices else cell
            for position, cell in enumerate(row)
        ]
        writer.writerow([_csv_cell(cell) for cell in cells])
    totals_text = ", ".join(f"{amount:g} {currency}" for currency, amount in sorted(totals.items())) or "none"
    text = "\n".join(
        ["# Project BOM", "", f"{len(rows)} line(s) from {len(sources)} comparison run(s); extended price {totals_text}.", ""]
        + [f"- {note}" for note in notes]
    ) + "\n"
    files = {"bom.csv": ("bom-csv", buffer.getvalue().encode("utf-8-sig")), "bom.md": ("bom-markdown", text.encode("utf-8"))}
    document = {"runId": run_id}
    artifacts = _write(document, cwd, results_dir, lambda: True, files, notes)
    summary = header(document["runId"], _stamp(started), "ok", request, "bom-merge")
    summary.update({"artifacts": artifacts, "rows": len(rows), "totals": totals, "assumptions": notes,
                    "bom": {"separator": separator, "decimal": decimal}})
    return summary

