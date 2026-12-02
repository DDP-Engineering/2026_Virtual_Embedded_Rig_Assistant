"""Arguments, dispatch and the one JSON document of commissioning-tool (spec REQ-DATA-dbe88ed7 section 1).

There is no operation that reaches a device or runs a program (REQ-SEC-3a045171): this module and the ones it imports
use neither sockets nor subprocesses. A device step is handed out as the sibling helper's own command.
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
from typing import Any

from . import CONTRACTS, TOOL, VERSION, report, workspace
from . import plan as plans
from .jsonfile import Refused, clean_text, problem, refused
from .run import Run, start

OPERATIONS = ("capabilities", "validate", "start", "status", "prepare", "record", "confirm", "skip", "stop", "report", "signoff")
DECISIONS = ("accepted", "accepted-with-reservations", "rejected")


class Parser(argparse.ArgumentParser):
    """argparse that refuses with a JSON document instead of printing usage."""

    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused([problem("arguments", f"{self.prog}: {message}")])


def _parser() -> Parser:
    parser = Parser(prog=TOOL, description="FAT/SAT commissioning runs; never contacts a device.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=Parser)
    sub.add_parser("capabilities", help="limits, operations and input contracts", allow_abbrev=False)
    validate = sub.add_parser("validate", help="check a plan and its inputs; writes nothing", allow_abbrev=False)
    validate.add_argument("--plan", required=True, metavar="FILE")
    begin = sub.add_parser("start", help="check a plan and freeze it with its inputs in a new run folder", allow_abbrev=False)
    begin.add_argument("--plan", required=True, metavar="FILE")
    begin.add_argument("--run-id", metavar="ID")
    begin.add_argument("--results-dir", default=report.DEFAULT_RESULTS, metavar="DIR")
    commands: dict[str, Parser] = {}
    for name, text in (
        ("status", "the run's steps, holds, nonconformities and next steps"),
        ("prepare", "check an automatic step's gate and print its modbus-tool or opcua-tool command"),
        ("record", "bind a modbus-tool or opcua-tool result.json to the prepared step"),
        ("confirm", "record what the user stated for an inspection, measurement or operator step"),
        ("skip", "record a step as skipped, with the reason"),
        ("stop", "close the run as stopped, with its final state"),
        ("report", "write report.json and report.md"),
        ("signoff", "record a sign-off the user stated against the current report"),
    ):
        command = sub.add_parser(name, help=text, allow_abbrev=False)
        command.add_argument("--run", required=True, metavar="DIR")
        commands[name] = command
    for name in ("prepare", "record", "confirm", "skip"):
        commands[name].add_argument("--step", required=True, metavar="ID")
    for name in ("prepare", "confirm"):
        commands[name].add_argument("--retest", action="store_true", help="a new attempt of a failed or blocked step")
    commands["record"].add_argument("--evidence", required=True, metavar="FILE")
    confirm = commands["confirm"]
    confirm.add_argument("--outcome", choices=("pass", "fail"))
    confirm.add_argument("--measured", type=float, metavar="NUMBER")
    confirm.add_argument("--unit", metavar="UNIT")
    confirm.add_argument("--by", required=True, metavar="ROLE", help="the role of the person who stated the result")
    confirm.add_argument("--note", metavar="TEXT")
    commands["skip"].add_argument("--reason", required=True, metavar="TEXT")
    commands["stop"].add_argument("--reason", required=True, metavar="TEXT")
    signoff = commands["signoff"]
    signoff.add_argument("--role", required=True, metavar="ROLE")
    signoff.add_argument("--name", required=True, metavar="NAME")
    signoff.add_argument("--decision", required=True, choices=DECISIONS)
    signoff.add_argument("--note", metavar="TEXT")
    return parser


def _check(args: Any) -> None:
    if getattr(args, "run_id", None) and not workspace.valid_run_id(args.run_id):
        raise refused("arguments", "--run-id takes 1-64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit.")
    for option, high in (("reason", 500), ("note", 500), ("by", 80), ("role", 80), ("name", 80), ("unit", 16)):
        value = getattr(args, option, None)
        if value is not None:
            clean_text(value, f"--{option}", high)
    measured = getattr(args, "measured", None)
    if measured is not None and not math.isfinite(measured):
        raise refused("arguments", "--measured takes a finite number.")


def _capabilities(document: dict[str, Any]) -> None:
    document["operations"] = [name for name in OPERATIONS if name != "capabilities"]
    document["contracts"] = list(CONTRACTS)
    document["limits"] = plans.LIMITS
    document["stages"] = list(plans.STAGES)
    document["tools"] = {tool: list(operations) for tool, operations in plans.OPERATIONS.items()}
    document["deviceAccess"] = "none: automatic steps are run as the printed modbus-tool or opcua-tool command"


def _validated(document: dict[str, Any], found: plans.Context) -> None:
    document["plan"] = {"path": found.plan.loaded.path, "sha256": found.plan.loaded.sha256, "name": found.plan.name, "phase": found.plan.phase}
    document["versions"] = found.versions()
    document["requirements"] = list(found.plan.requirements.values())
    document["traceability"] = [found.trace(step) for step in found.plan.steps]
    document["warnings"].extend(found.warnings)


def _dispatch(args: Any, document: dict[str, Any]) -> None:
    cwd = Path(workspace.entered_directory()).resolve()
    spelled = workspace.entered_directory()
    if args.operation in ("validate", "start"):
        found = plans.context(cwd, spelled, args.plan)
        _validated(document, found)
        if args.operation == "start":
            run = start(found, cwd, spelled, args.results_dir, args.run_id)
            document["run"] = run.run_view()
            document["next"] = run.next_steps()
        return
    run = Run.open(cwd, spelled, args.run)
    operation = args.operation
    if operation == "prepare":
        document["command"] = run.prepare(args.step, args.retest)
        document["step"] = run.step_view(args.step)
    elif operation == "record":
        run.record(args.step, args.evidence)
        document["step"] = run.step_view(args.step)
    elif operation == "confirm":
        run.confirm(args.step, args.outcome, args.measured, args.unit, args.by, args.note, args.retest)
        document["step"] = run.step_view(args.step)
    elif operation == "skip":
        run.skip(args.step, args.reason)
        document["step"] = run.step_view(args.step)
    elif operation == "stop":
        run.stop(args.reason)
        document["final"] = run.final()
        document["steps"] = run.summary_steps()
    elif operation == "report":
        document["report"] = run.write_report()
        document["summary"] = run.summary()
    elif operation == "signoff":
        document["signoff"] = run.signoff(args.role, args.name, args.decision, args.note)
    else:
        document["steps"] = run.summary_steps()
        document["summary"] = run.summary()
    document["run"] = run.run_view()
    if operation in ("record", "confirm", "status", "stop"):
        document["holds"] = run.data["holds"]
        document["nonconformities"] = run.data["nonconformities"]
    if operation in ("status", "record", "confirm", "skip", "stop"):
        document["next"] = run.next_steps()


def main(argv: list[str]) -> int:
    started = report.stamp()
    operation = next((value for value in argv if not value.startswith("-")), "arguments")
    document = report.header(operation if operation in OPERATIONS else "arguments", started)
    try:
        args = _parser().parse_args(argv)
        _check(args)
        if args.operation == "capabilities":
            _capabilities(document)
        else:
            _dispatch(args, document)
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
