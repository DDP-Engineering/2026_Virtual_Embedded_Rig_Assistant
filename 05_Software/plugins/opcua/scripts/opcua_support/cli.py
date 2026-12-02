"""Arguments, dispatch and the one JSON document of opcua-tool (spec REQ-DATA-cc17ab09).

There is no raw service, node id option, scan or administration operation (REQ-SEC-daaa82ea): every server call names
a registry alias, and every node a profile declares.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import signal
from pathlib import Path
from typing import Any

from . import SERVICES, TOOL, VERSION, operations, report, workspace
from . import profile as profiles
from . import security as securities
from .lifecycle import Lifecycle
from .report import Ended, Refused, problem

OPERATIONS = ("capabilities", "endpoints", "browse", "read", "subscribe", "write", "call", "release")
SUPERVISED = ("endpoints", "browse", "read", "subscribe", "write", "call", "release")
SERVER_OPERATIONS = ("endpoints", "browse", "read", "subscribe", "write", "call")
LIMITS = {
    "timeoutMs": [100, 10000],
    "retries": [0, 2],
    "points": 64,
    "depth": [1, 3],
    "subscribeSeconds": [1, 3500],
    "intervalMs": [100, 60000],
    "maxNotifications": [1, 100000],
    "reconnects": [0, 3],
    "profileBytes": profiles.LIMIT_BYTES,
    "profilePoints": profiles.MAX_POINTS,
    "profileMethods": profiles.MAX_METHODS,
}


class Interrupted(BaseException):
    """SIGTERM on Linux: ends the run as incomplete; VERA's cleanup run records the server state."""


def _terminate(_signum: int, _frame: Any) -> None:
    raise Interrupted()


class Parser(argparse.ArgumentParser):
    """argparse that refuses with a JSON document instead of printing usage."""

    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused([problem("arguments", f"{self.prog}: {message}")])


def _parser() -> Parser:
    parser = Parser(prog=TOOL, description="Bounded OPC UA client operations on a declared server.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=Parser)
    commands: dict[str, Parser] = {}
    caps = sub.add_parser("capabilities", help="the backend, its limits and, with --profile, a profile's nodes", allow_abbrev=False)
    caps.add_argument("--profile", metavar="FILE")
    for name, text in (
        ("endpoints", "the server's endpoints and certificates, without a session"),
        ("browse", "the nodes below the profile's declared browse roots"),
        ("read", "read declared points once"),
        ("subscribe", "record data changes of declared points for a bounded time"),
        ("write", "write one writable point and read it back"),
        ("call", "call one declared method"),
    ):
        command = sub.add_parser(name, help=text, allow_abbrev=False)
        command.add_argument("--server", required=True, metavar="ALIAS")
        command.add_argument("--timeout", type=int, default=2000, metavar="MS", help="per request, 100-10000 (default 2000)")
        command.add_argument("--retries", type=int, default=1, metavar="N", help="repeats of a Read or Browse without answer, 0-2 (default 1)")
        command.add_argument("--profile", required=name != "endpoints", metavar="FILE")
        command.add_argument("--run-id", metavar="ID")
        command.add_argument("--results-dir", default=report.DEFAULT_RESULTS, metavar="DIR")
        commands[name] = command
    commands["browse"].add_argument("--root", action="append", metavar="NAME", help="a declared browse root; repeat for several, none takes all")
    commands["browse"].add_argument("--depth", type=int, metavar="N", help="1-3 (default the profile's browse.maxDepth)")
    for name in ("read", "subscribe"):
        commands[name].add_argument("--point", action="append", metavar="NAME", help="repeat for several; none takes every point")
    commands["subscribe"].add_argument("--duration", type=int, required=True, metavar="SECONDS")
    commands["subscribe"].add_argument("--interval", type=int, required=True, metavar="MS")
    commands["subscribe"].add_argument("--max-notifications", type=int, default=10000, metavar="N")
    commands["subscribe"].add_argument("--reconnects", type=int, default=1, metavar="N")
    commands["write"].add_argument("--point", required=True, metavar="NAME")
    commands["write"].add_argument("--value", required=True, metavar="VALUE")
    commands["call"].add_argument("--method", required=True, metavar="NAME")
    commands["call"].add_argument("--arg", action="append", metavar="NAME=VALUE", help="one per declared input")
    for name in ("write", "call"):
        commands[name].add_argument("--acknowledge-effect", action="store_true", help="the user was told the declared effect")
    release = sub.add_parser("release", help="VERA's cleanup: records the server state unknown, opens nothing", allow_abbrev=False)
    release.add_argument("--server", required=True, metavar="ALIAS")
    return parser


def _check(args: Any) -> None:
    def bad(message: str) -> Refused:
        return Refused([problem("arguments", message)])

    if getattr(args, "run_id", None) and not workspace.valid_run_id(args.run_id):
        raise bad("--run-id takes 1-64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit.")
    if args.operation in SERVER_OPERATIONS:
        if not 100 <= args.timeout <= 10000:
            raise bad("--timeout takes 100 to 10000 ms.")
        if not 0 <= args.retries <= 2:
            raise bad("--retries takes 0 to 2.")
    if args.operation in ("read", "subscribe") and args.point and len(args.point) > LIMITS["points"]:
        raise bad(f"--point repeats at most {LIMITS['points']} times.")
    if args.operation == "browse":
        if args.depth is not None and not 1 <= args.depth <= 3:
            raise bad("--depth takes 1 to 3.")
        if args.root and len(args.root) > profiles.MAX_ROOTS:
            raise bad(f"--root repeats at most {profiles.MAX_ROOTS} times.")
    if args.operation == "subscribe":
        if not 1 <= args.duration <= 3500:
            raise bad("--duration takes 1 to 3500 s.")
        if not 100 <= args.interval <= 60000:
            raise bad("--interval takes 100 to 60000 ms.")
        if not 1 <= args.max_notifications <= 100000:
            raise bad("--max-notifications takes 1 to 100000.")
        if not 0 <= args.reconnects <= 3:
            raise bad("--reconnects takes 0 to 3.")
    if args.operation == "call" and args.arg and len(args.arg) > profiles.MAX_INPUTS:
        raise bad(f"--arg repeats at most {profiles.MAX_INPUTS} times.")


def _capabilities(args: Any, document: dict[str, Any], cwd: Path, spelled: Path) -> None:
    from importlib.metadata import version  # noqa: PLC0415

    document["backend"] = {
        "id": "asyncua",
        "asyncua": version("asyncua"),
        "services": list(SERVICES),
        "policies": list(securities.POLICY_URIS),
        "identity": ["Anonymous"],
        "operations": [name for name in OPERATIONS if name != "capabilities"],
        "limits": LIMITS,
        "verified": "local test server only",
    }
    if args.profile:
        try:
            file = workspace.regular_file(cwd, args.profile, "--profile", spelled)
        except workspace.PathRefused as error:
            raise Refused([problem("path", str(error))]) from error
        loaded = profiles.load(file, workspace.relative(cwd, file))
        document["profile"] = loaded.summary()
        document["warnings"].extend(loaded.warnings)


def _server(cwd: Path, spelled: Path, args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> Path:
    plan = operations.prepare(args, document, cwd, spelled)
    run_id = args.run_id or report.new_run_id(args.operation)
    folder = report.run_folder(cwd, spelled, args.results_dir, run_id)
    document["runId"] = run_id
    document["resultPath"] = workspace.relative(cwd, folder / "result.json")
    session = operations.Session(args, document, lifecycle, plan, folder, cwd)
    try:
        asyncio.run(session.run())
    except (Refused, Ended, Interrupted) as stop:
        stop.folder = folder  # type: ignore[attr-defined]
        raise
    except Exception as error:  # noqa: BLE001 - the run folder gets the same document as stdout
        end = Ended("error", "internal", f"{type(error).__name__}: {str(error)[:300]}")
        end.folder = folder  # type: ignore[attr-defined]
        raise end from error
    finally:
        # The loop removed its SIGTERM handler on closing; the document is still to be written.
        if hasattr(signal, "SIGTERM") and os.name != "nt":
            signal.signal(signal.SIGTERM, _terminate)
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
        elif args.operation == "release":
            # VERA's cleanup after an interrupted run: a write or call may have been applied, so the server state is
            # recorded unknown; nothing is opened (REQ-FUNC-a5b25613).
            document["server"] = {"alias": args.server}
            lifecycle.report("cleaning", "unknown")
        else:
            folder = _server(cwd, spelled, args, document, lifecycle)
        code = report.EXIT[document["status"]]
    except Refused as refusal:
        folder = getattr(refusal, "folder", folder)
        document.update(refusal.fields)
        document["status"] = "blocked"
        document["errors"] = [*document["errors"], *refusal.problems] if document["errors"] else refusal.problems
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
        document["lifecycle"] = {"phases": [*lifecycle.phases, "released"], "physical": lifecycle.physical, "stopRequested": lifecycle.stopped}
        lifecycle.report("released")
    document.setdefault("finishedAt", report.stamp())
    if folder is not None:
        report.write(folder, document)
    report.emit(document)
    return code
