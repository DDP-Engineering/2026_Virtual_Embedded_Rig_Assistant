"""Arguments, dispatch and the one JSON document of modbus-tool (spec REQ-DATA-50e0a9b5).

There is no raw function code, frame, scan or broadcast operation (REQ-SEC-a7f6a654): every device call names a
registry alias, and every point a profile declares.
"""

from __future__ import annotations

import argparse
import os
import signal
from pathlib import Path
from typing import Any

from . import FUNCTIONS, TOOL, VERSION, compare, operations, report, workspace
from . import profile as profiles
from .lifecycle import Lifecycle
from .report import Ended, Refused, problem

OPERATIONS = ("capabilities", "identify", "read", "capture", "write", "compare", "release")
SUPERVISED = ("identify", "read", "capture", "write", "release")
LIMITS = {
    "timeoutMs": [100, 10000],
    "retries": [0, 2],
    "points": 64,
    "captureSeconds": [1, 3500],
    "intervalMs": [100, 60000],
    "captureCycles": 10000,
    "profileBytes": profiles.LIMIT_BYTES,
    "profilePoints": profiles.MAX_POINTS,
}


class Interrupted(BaseException):
    """SIGTERM on Linux: ends the run as incomplete; VERA's cleanup run records the device state."""


def _terminate(_signum: int, _frame: Any) -> None:
    raise Interrupted()


class Parser(argparse.ArgumentParser):
    """argparse that refuses with a JSON document instead of printing usage."""

    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused([problem("arguments", f"{self.prog}: {message}")])


def _parser() -> Parser:
    parser = Parser(prog=TOOL, description="Bounded Modbus TCP and RTU operations on a declared device.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=Parser)
    commands: dict[str, Parser] = {}
    caps = sub.add_parser("capabilities", help="the backend, its limits and, with --profile, a profile's points", allow_abbrev=False)
    caps.add_argument("--profile", metavar="FILE")
    for name, text in (
        ("identify", "the device's basic identification (function 43/14)"),
        ("read", "read declared points once"),
        ("capture", "read declared points at an interval for a bounded time"),
        ("write", "write one writable point and read it back"),
    ):
        command = sub.add_parser(name, help=text, allow_abbrev=False)
        command.add_argument("--device", required=True, metavar="ALIAS")
        command.add_argument("--timeout", type=int, default=1000, metavar="MS", help="per request, 100-10000 (default 1000)")
        command.add_argument("--retries", type=int, default=1, metavar="N", help="repeats of a plain read without answer, 0-2 (default 1)")
        if name != "identify":
            command.add_argument("--profile", required=True, metavar="FILE")
        commands[name] = command
    for name in ("read", "capture"):
        commands[name].add_argument("--point", action="append", metavar="NAME", help="repeat for several; none takes every point")
        commands[name].add_argument("--clears", action="store_true", help="also read points declared readClears")
    commands["capture"].add_argument("--duration", type=int, required=True, metavar="SECONDS")
    commands["capture"].add_argument("--interval", type=int, required=True, metavar="MS")
    commands["write"].add_argument("--point", required=True, metavar="NAME")
    commands["write"].add_argument("--value", required=True, metavar="VALUE")
    commands["write"].add_argument("--acknowledge-effect", action="store_true", help="the user was told the point's declared effect")
    comparison = sub.add_parser("compare", help="compare two read or capture runs point by point", allow_abbrev=False)
    comparison.add_argument("--baseline", required=True, metavar="DIR")
    comparison.add_argument("--candidate", required=True, metavar="DIR")
    commands["compare"] = comparison
    release = sub.add_parser("release", help="VERA's cleanup: records the device state unknown, opens nothing", allow_abbrev=False)
    release.add_argument("--device", required=True, metavar="ALIAS")
    for name in ("identify", "read", "capture", "write", "compare"):
        commands[name].add_argument("--run-id", metavar="ID")
        commands[name].add_argument("--results-dir", default=report.DEFAULT_RESULTS, metavar="DIR")
    return parser


def _check(args: Any) -> None:
    def bad(message: str) -> Refused:
        return Refused([problem("arguments", message)])

    if getattr(args, "run_id", None) and not workspace.valid_run_id(args.run_id):
        raise bad("--run-id takes 1-64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit.")
    if hasattr(args, "timeout") and not 100 <= args.timeout <= 10000:
        raise bad("--timeout takes 100 to 10000 ms.")
    if hasattr(args, "retries") and not 0 <= args.retries <= 2:
        raise bad("--retries takes 0 to 2.")
    if args.operation in ("read", "capture") and args.point and len(args.point) > LIMITS["points"]:
        raise bad(f"--point repeats at most {LIMITS['points']} times.")
    if args.operation == "capture":
        if not 1 <= args.duration <= 3500:
            raise bad("--duration takes 1 to 3500 s.")
        if not 100 <= args.interval <= 60000:
            raise bad("--interval takes 100 to 60000 ms.")
        if args.duration * 1000 // args.interval > LIMITS["captureCycles"]:
            raise bad(f"--duration / --interval gives more than {LIMITS['captureCycles']} cycles.")


def _capabilities(args: Any, document: dict[str, Any], cwd: Path, spelled: Path) -> None:
    import pymodbus  # noqa: PLC0415

    document["backend"] = {
        "id": "pymodbus",
        "pymodbus": pymodbus.__version__,
        "pyserial": operations.pyserial_version(),
        "transports": ["tcp", "rtu"],
        "functions": list(FUNCTIONS),
        "operations": [name for name in OPERATIONS if name != "capabilities"],
        "limits": LIMITS,
        "verified": "simulator only",
    }
    if args.profile:
        try:
            file = workspace.regular_file(cwd, args.profile, "--profile", spelled)
        except workspace.PathRefused as error:
            raise Refused([problem("path", str(error))]) from error
        loaded = profiles.load(file, workspace.relative(cwd, file))
        document["profile"] = loaded.summary()
        document["warnings"].extend(loaded.warnings)


def _folder(cwd: Path, spelled: Path, args: Any, document: dict[str, Any]) -> Path:
    run_id = args.run_id or report.new_run_id(args.operation)
    folder = report.run_folder(cwd, spelled, args.results_dir, run_id)
    document["runId"] = run_id
    document["resultPath"] = workspace.relative(cwd, folder / "result.json")
    return folder


def _device(cwd: Path, spelled: Path, args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> Path:
    plan = operations.prepare(args, document, cwd, spelled)
    folder = _folder(cwd, spelled, args, document)
    session = operations.Session(args, document, lifecycle, plan, folder, cwd)
    try:
        session.run()
    except (Refused, Ended) as stop:
        stop.folder = folder  # type: ignore[attr-defined]
        raise
    except Interrupted as interrupted:
        interrupted.folder = folder  # type: ignore[attr-defined]
        raise
    except Exception as error:  # noqa: BLE001 - the run folder gets the same document as stdout
        end = Ended("error", "internal", f"{type(error).__name__}: {str(error)[:300]}")
        end.folder = folder  # type: ignore[attr-defined]
        raise end from error
    return folder


def main(argv: list[str]) -> int:
    started = report.stamp()
    operation = next((value for value in argv if not value.startswith("-")), "arguments")
    document = report.header(operation if operation in OPERATIONS else "arguments", started)
    if hasattr(signal, "SIGTERM") and os.name != "nt":
        signal.signal(signal.SIGTERM, _terminate)
    lifecycle = Lifecycle()
    folder: Path | None = None
    supervised = operation in SUPERVISED
    try:
        args = _parser().parse_args(argv)
        _check(args)
        cwd = Path(workspace.entered_directory()).resolve()
        spelled = workspace.entered_directory()
        if args.operation == "capabilities":
            _capabilities(args, document, cwd, spelled)
        elif args.operation == "compare":
            folder = _folder(cwd, spelled, args, document)
            compare.run(cwd, spelled, args, document)
        elif args.operation == "release":
            # VERA's cleanup after an interrupted run: Modbus has no state to return to, so the device state is
            # recorded unknown; nothing is opened (REQ-FUNC-5dd07ae1).
            document["device"] = {"alias": args.device}
            lifecycle.report("cleaning", "unknown")
        else:
            folder = _device(cwd, spelled, args, document, lifecycle)
        code = report.EXIT[document["status"]]
    except Refused as refusal:
        folder = getattr(refusal, "folder", folder)
        document.update(refusal.fields)
        document["status"] = "blocked"
        document["errors"] = refusal.problems
        code = 2
    except Ended as end:
        folder = getattr(end, "folder", folder)
        document["status"] = end.status
        document["errors"] = [*document["errors"], end.problem]
        code = report.EXIT[end.status]
    except Interrupted as interrupted:
        folder = getattr(interrupted, "folder", folder)
        document["status"] = "incomplete"
        document["errors"] = [problem("stopped", "VERA ended the run (SIGTERM).")]
        code = 3
    except SystemExit as exit_:
        # --version and --help print their text and exit 0.
        return int(exit_.code or 0)
    except Exception as error:  # noqa: BLE001 - one JSON document on every path
        document["status"] = "error"
        document["errors"] = [problem("internal", f"{type(error).__name__}: {str(error)[:300]}")]
        code = 3
    if supervised:
        if lifecycle.physical == "pending":
            lifecycle.physical = "unknown"
        lifecycle.stop_requested()
        document["lifecycle"] = {"phases": lifecycle.phases + ["released"], "physical": lifecycle.physical, "stopRequested": lifecycle.stopped}
        lifecycle.report("released")
    document.setdefault("finishedAt", report.stamp())
    if folder is not None:
        report.write(folder, document)
    report.emit(document)
    return code
