"""Arguments, dispatch and the one JSON document of plc-tool (spec REQ-DATA-24a47b35 section 1).

No operation reaches a PLC, opens a socket or starts a process (REQ-SEC-2b08bf5f): this module and the ones it
imports use neither sockets nor subprocesses.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

from . import DIALECTS, FUNCTION_KINDS, LANGUAGES, STATEMENT, TOOL, VERSION, approve, plcopen, report, request, workspace
from .catalog import CATEGORIES
from .design import design
from .jsonfile import Refused, clean_text, problem, refused, sha256

OPERATIONS = ("capabilities", "design", "check", "xml", "approve")
VOCABULARY = {
    "plc-cpu": {"parameters": ["programMemory kB", "maxModules 1", "supplyVoltage V", "supplyCurrent A"], "attributes": ["networks"]},
    "plc-io-module": {
        "parameters": ["channels 1", "inputVoltage V", "outputVoltage V", "outputCurrent A", "inputDelay ms", "conversionTime ms", "supplyCurrent A"],
        "attributes": ["signalType", "signalRange", "isolation"],
    },
    "plc-power-supply": {"parameters": ["outputVoltage V", "outputCurrent A"], "attributes": []},
}


class Parser(argparse.ArgumentParser):
    """argparse that refuses with a JSON document instead of printing usage."""

    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused([problem("arguments", f"{self.prog}: {message}")])


def _parser() -> Parser:
    parser = Parser(prog=TOOL, description="PLC engineering candidates; never contacts a PLC.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=Parser)
    sub.add_parser("capabilities", help="dialects, function kinds, catalog vocabulary and limits", allow_abbrev=False)
    build = sub.add_parser("design", help="write the engineering candidate of a design request into a new run folder", allow_abbrev=False)
    build.add_argument("--request", required=True, metavar="FILE")
    build.add_argument("--model", default=report.DEFAULT_MODEL, metavar="FILE")
    build.add_argument("--run-id", metavar="ID")
    build.add_argument("--results-dir", default=report.DEFAULT_RESULTS, metavar="DIR")
    check = sub.add_parser("check", help="re-check the run's ST files (replaces check.json), or check a folder of hand-written ST (writes nothing)", allow_abbrev=False)
    check.add_argument("--run", required=True, metavar="DIR")
    xml = sub.add_parser("xml", help="map a PLCopen TC6 XML file and list what it cannot map; writes nothing", allow_abbrev=False)
    xml.add_argument("--file", required=True, metavar="FILE")
    accept = sub.add_parser("approve", help="record the user's approval of the checked, unchanged candidate files", allow_abbrev=False)
    accept.add_argument("--run", required=True, metavar="DIR")
    accept.add_argument("--by", required=True, metavar="ROLE", help="the role of the person who approves, as the user states it")
    accept.add_argument("--statement", required=True, metavar="TEXT", help="the user's approval statement")
    return parser


def _dispatch(args: Any, document: dict[str, Any], started: str) -> None:
    cwd = Path(workspace.entered_directory()).resolve()
    spelled = workspace.entered_directory()
    if args.operation == "capabilities":
        document["operations"] = [name for name in OPERATIONS if name != "capabilities"]
        document["dialects"] = list(DIALECTS)
        document["languages"] = list(LANGUAGES)
        document["functionKinds"] = list(FUNCTION_KINDS)
        document["catalogCategories"] = list(CATEGORIES)
        document["vocabulary"] = VOCABULARY
        document["limits"] = request.LIMITS
        document["statement"] = STATEMENT
        document["plcAccess"] = "none: plc-tool writes files in the workbench only"
        return
    if args.operation == "design":
        if args.run_id is not None and not workspace.valid_run_id(args.run_id):
            raise refused("arguments", "--run-id takes 1-64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit.")
        document.update(design(cwd, spelled, args.request, args.model, args.results_dir, args.run_id, started))
        return
    if args.operation == "xml":
        try:
            file = workspace.regular_file(cwd, args.file, "--file", spelled)
        except workspace.PathRefused as error:
            raise refused("path", str(error)) from error
        raw = file.read_bytes() if file.stat().st_size <= plcopen.XML_LIMIT else b"x" * (plcopen.XML_LIMIT + 1)
        model, unmapped, regenerated = plcopen.read(raw, workspace.relative(cwd, file))
        document["file"] = {"path": workspace.relative(cwd, file), "sha256": sha256(raw)}
        document["exchangeStatus"] = "incomplete" if unmapped else "completed"
        document["roundTrip"] = plcopen.round_trip(model)
        document["unmapped"] = unmapped
        document["regenerated"] = regenerated
        document["mapped"] = plcopen.summary(model)
        return
    folder = approve.open_run(cwd, spelled, args.run, design_only=args.operation != "check")
    document["run"] = {"path": workspace.relative(cwd, folder)}
    if args.operation == "check" and not (folder / "candidate.json").is_file():
        checked = approve.check_handwritten(folder)
        document["check"] = {"status": checked["status"], "counts": checked["counts"], "statement": checked["statement"], "handwritten": True, "files": checked["files"]}
        document["findings"] = checked["findings"]
        return
    if args.operation == "check":
        checked = approve.check(folder)
        document["check"] = {"status": checked["status"], "counts": checked["counts"], "statement": checked["statement"]}
        document["findings"] = checked["findings"]
        return
    clean_text(args.by, "--by", 80)
    clean_text(args.statement, "--statement", 500)
    document["approval"] = approve.approve(folder, args.by, args.statement)
    document["statement"] = STATEMENT


def main(argv: list[str]) -> int:
    started = report.stamp()
    operation = next((value for value in argv if not value.startswith("-")), "arguments")
    document = report.header(operation if operation in OPERATIONS else "arguments", started)
    try:
        args = _parser().parse_args(argv)
        _dispatch(args, document, started)
    except Refused as refusal:
        document["status"] = "refused"
        document["errors"] = refusal.problems
    except SystemExit as exit_:
        # --version and --help print their text and exit 0.
        return int(exit_.code or 0)
    except Exception as error:  # noqa: BLE001 - one JSON document on every path
        document["status"] = "error"
        document["errors"] = [problem("internal", f"{type(error).__name__}: {str(error)[:300]}")]
    document["finishedAt"] = report.stamp()
    report.emit(document)
    return report.EXIT[document["status"]]
