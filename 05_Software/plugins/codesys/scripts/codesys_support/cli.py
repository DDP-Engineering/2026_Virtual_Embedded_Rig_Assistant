"""Arguments, dispatch and the one JSON document of codesys-tool (spec REQ-DATA-8443e166).

No option names a script, script arguments or code: CODESYS runs only the shipped adapter script (REQ-SEC-74d11a3a).
Engineering operations open a copy of the project; runtime operations are separate calls on a declared lab target.
"""

from __future__ import annotations

import argparse
import os
import re
import signal
from pathlib import Path
from typing import Any

from . import SUPPORTED, TOOL, VERSION, discovery, engine, engineering, report, runtime, testrun, workspace
from . import registry as registries
from .lifecycle import Lifecycle
from .report import Ended, Refused, problem

ENGINEERING = ("inspect", "import", "export", "build")
RUNTIME = ("login", "download", "start", "stop", "test")
OPERATIONS = ("capabilities", "discover", *ENGINEERING, *RUNTIME, "release")
SUPERVISED = (*RUNTIME, "release")
RISK = {"login": "device-read", "download": "device-write", "start": "device-write", "stop": "device-write", "test": "device-write"}
TIMEOUTS = {"engineering": (10, 3000, 900), "runtime": (10, 600, 120), "test": (10, 3500, 600)}
NAME = r"[A-Za-z_][A-Za-z0-9_]{0,63}"


class Parser(argparse.ArgumentParser):
    """argparse that refuses with a JSON document instead of printing usage."""

    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused([problem("arguments", f"{self.prog}: {message}")])


def _parser() -> Parser:
    parser = Parser(prog=TOOL, description="A CODESYS Development System adapter: engineering on project copies and separate runtime operations on a lab target.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=Parser)
    sub.add_parser("capabilities", help="operations, risks, limits and the adapter script's SHA-256", allow_abbrev=False)
    sub.add_parser("discover", help="the CODESYS installs and the selected version and profile; starts nothing", allow_abbrev=False)
    texts = {
        "inspect": "objects, devices with device descriptions, libraries and applications of a project copy",
        "import": "import a PLCopen XML file into a project copy, keeping every other object",
        "export": "export a project copy's application to PLCopen XML",
        "build": "build a project copy, with diagnostics and a boot application; never goes online",
        "login": "read the lab runtime's device name, application state and identity; no download",
        "download": "download a passing build to the lab runtime and leave it stopped",
        "start": "start the application when the runtime holds the build's application",
        "stop": "stop the application on the lab runtime",
        "test": "run a plc-testing prepared plan on the lab runtime: cold reset, write inputs, wait and read; never forces",
    }
    for name in (*ENGINEERING, *RUNTIME):
        command = sub.add_parser(name, help=texts[name], allow_abbrev=False)
        low, high, default = TIMEOUTS[_timeouts(name)]
        if name in ENGINEERING:
            command.add_argument("--project", required=True, metavar="FILE")
        else:
            command.add_argument("--target", required=True, metavar="ALIAS")
            command.add_argument("--build", required=True, metavar="DIR", help="the run folder of a passing build")
            command.add_argument("--credential", metavar="REF", help="a stored codesys device user; VERA passes it on stdin")
        command.add_argument("--timeout", type=int, default=default, metavar="SECONDS", help=f"{low}-{high} (default {default})")
        command.add_argument("--run-id", metavar="ID")
        command.add_argument("--results-dir", default=report.DEFAULT_RESULTS, metavar="DIR")
        if name == "import":
            command.add_argument("--xml", required=True, metavar="FILE", help="a PLCopen TC6 XML 2.00 or 2.01 file")
            command.add_argument("--replace", action="store_true", help="replace existing objects with the same names")
        if name == "build":
            command.add_argument("--application", metavar="NAME", help="default: the active application")
        if name == "test":
            command.add_argument("--plan", required=True, metavar="DIR", help="a plc-testing prepared run folder")
            command.add_argument("--gvl", default=testrun.DEFAULT_GVL, metavar="NAME", help=f"the GVL that holds the global tags (default {testrun.DEFAULT_GVL})")
    release = sub.add_parser("release", help="VERA's cleanup: records the runtime state unknown, starts nothing", allow_abbrev=False)
    release.add_argument("--target", required=True, metavar="ALIAS")
    return parser


def _timeouts(operation: str) -> str:
    return "engineering" if operation in ENGINEERING else "test" if operation == "test" else "runtime"


def _check(args: Any) -> None:
    def bad(message: str) -> Refused:
        return Refused([problem("arguments", message)])

    if getattr(args, "run_id", None) and not workspace.valid_run_id(args.run_id):
        raise bad("--run-id takes 1-64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit.")
    if hasattr(args, "timeout"):
        low, high, _ = TIMEOUTS[_timeouts(args.operation)]
        if not low <= args.timeout <= high:
            raise bad(f"--timeout takes {low} to {high} s for {args.operation}.")
    if getattr(args, "gvl", None) is not None and not re.fullmatch(NAME, args.gvl):
        raise bad("--gvl takes an IEC identifier of at most 64 characters.")
    if getattr(args, "application", None):
        if not re.fullmatch(NAME, args.application):
            raise bad("--application takes an IEC identifier of at most 64 characters.")
    if hasattr(args, "target") and not registries.ALIAS.fullmatch(args.target):
        raise bad("--target takes a registry alias ([a-z][a-z0-9-]{0,31}).")
    if getattr(args, "credential", None) is not None and not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?", args.credential):
        raise bad("--credential takes a reference of 1-64 lowercase letters, digits and dashes.")


def _capabilities(document: dict[str, Any]) -> None:
    document["adapter"] = {
        "operations": [name for name in OPERATIONS if name != "capabilities"],
        "risk": {**{name: "safe" for name in ("discover", *ENGINEERING, "release")}, **RISK},
        "supportedVersions": discovery.supported_text(),
        "script": "codesys_scripts/vera_codesys.py",
        "scriptSha256": engine.script_sha256(),
        "scriptValid": engine.script_sha256() == engine.SCRIPT_SHA256,
        "timeouts": {key: {"min": low, "max": high, "default": default} for key, (low, high, default) in TIMEOUTS.items()},
        "limits": {"projectBytes": engineering.PROJECT_LIMIT, "xmlBytes": 8 * 1024 * 1024},
        "runtimeKinds": ["codesys-runtime"],
        "verified": "Engineering (discover, inspect, import, export, build) on CODESYS 3.5.22.50; login, download, start, stop and test on a stand-in that answers like the 3.5.22.50 online API",
        "statement": "A build is not a download; download, start and stop are separate approved calls on a declared lab runtime. Nothing here is a safety validation.",
    }
    document["supported"] = [".".join(map(str, SUPPORTED[0])), ".".join(map(str, SUPPORTED[1]))]


def _discover(document: dict[str, Any]) -> None:
    found = discovery.installs()
    document["installs"] = [item.summary() for item in found]
    document["programFiles"] = os.environ.get("ProgramFiles")
    for item in found:
        if item.deferred:
            document["warnings"].append({"code": "deferred-installation", "message": f"CODESYS {item.version} has deferred plug-in installations; it may refuse to run scripts until it is started once as administrator."})
    environment = discovery.select(found)
    document["selected"] = environment.summary(engine.script_sha256())


def _folder(cwd: Path, spelled: Path, args: Any, document: dict[str, Any]) -> Path:
    run_id = args.run_id or report.new_run_id(args.operation)
    folder = report.run_folder(cwd, spelled, args.results_dir, run_id)
    document["runId"] = run_id
    document["resultPath"] = workspace.relative(cwd, folder / "result.json")
    return folder


def _operate(cwd: Path, spelled: Path, args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> Path:
    """Every refusal that needs no CODESYS happens before the run folder exists."""
    operation = args.operation
    xml = project = built = target = plan = None
    registry_sha = ""
    if operation in ENGINEERING:
        project = engineering.project_file(cwd, spelled, args.project)
        if operation == "import":
            xml = engineering.read_xml(cwd, spelled, args.xml)
    else:
        target, registry_sha = registries.load(args.target)
        built = runtime.build_record(cwd, spelled, args.build)
        if operation == "test":
            plan = testrun.load(cwd, spelled, args.plan, target, args.gvl)
        lifecycle.report("identified")
    environment = discovery.select()
    script_sha = engine.check_script()
    document["environment"] = environment.summary(script_sha)
    folder = _folder(cwd, spelled, args, document)
    try:
        if operation in ENGINEERING:
            copy = engineering.copy_project(cwd, project, folder, document)
            if operation == "inspect":
                engineering.inspect(environment, cwd, folder, copy, args, document, lifecycle)
            elif operation == "import":
                engineering.do_import(environment, cwd, folder, copy, xml, args, document, lifecycle)
            elif operation == "export":
                engineering.export(environment, cwd, folder, copy, args, document, lifecycle)
            else:
                engineering.build(environment, cwd, folder, copy, args, document, lifecycle)
        elif operation == "test":
            testrun.run(environment, cwd, folder, target, registry_sha, built, plan, args, document, lifecycle)
        else:
            runtime.run(environment, cwd, folder, target, registry_sha, built, args, document, lifecycle)
        document["codesysLog"] = workspace.relative(cwd, folder / "codesys.log")
    except (Refused, Ended, engine.Interrupted) as stop:
        stop.folder = folder  # type: ignore[attr-defined]
        if (folder / "codesys.log").exists():
            document["codesysLog"] = workspace.relative(cwd, folder / "codesys.log")
        raise
    except Exception as error:  # noqa: BLE001 - the run folder gets the same document as stdout
        end = Ended("error", "internal", f"{type(error).__name__}: {str(error)[:300]}")
        end.folder = folder  # type: ignore[attr-defined]
        raise end from error
    return folder


def _terminate(_signum: int, _frame: Any) -> None:
    raise engine.Interrupted()


def main(argv: list[str]) -> int:
    started = report.stamp()
    operation = next((value for value in argv if not value.startswith("-")), "arguments")
    document = report.header(operation if operation in OPERATIONS else "arguments", started)
    if hasattr(signal, "SIGTERM") and os.name != "nt":
        signal.signal(signal.SIGTERM, _terminate)
    lifecycle = Lifecycle()
    folder: Path | None = None
    supervised = operation in SUPERVISED
    if supervised:
        lifecycle.report("start")
    try:
        args = _parser().parse_args(argv)
        _check(args)
        cwd = Path(workspace.entered_directory()).resolve()
        spelled = workspace.entered_directory()
        if args.operation == "capabilities":
            _capabilities(document)
        elif args.operation == "discover":
            _discover(document)
        elif args.operation == "release":
            # VERA's cleanup after an interrupted runtime call: CODESYS is not started; the application state on the
            # runtime is recorded unknown and is never restarted or downloaded again automatically.
            document["target"] = {"alias": args.target}
            lifecycle.report("cleaning", "unknown")
        else:
            folder = _operate(cwd, spelled, args, document, lifecycle)
        code = report.EXIT[document["status"]]
    except Refused as refusal:
        folder = getattr(refusal, "folder", folder)
        document.update(refusal.fields)
        document["status"] = "blocked"
        document["errors"] = [*document["errors"], *refusal.problems]
        code = 2
    except Ended as end:
        folder = getattr(end, "folder", folder)
        document.update(end.fields)
        document["status"] = end.status
        document["errors"] = [*document["errors"], end.problem]
        code = report.EXIT[end.status]
    except engine.Interrupted as interrupted:
        folder = getattr(interrupted, "folder", folder)
        document["status"] = "incomplete"
        document["errors"] = [*document["errors"], problem("stopped", "VERA ended the run (SIGTERM); CODESYS was ended.")]
        code = 3
    except SystemExit as exit_:
        # --version and --help print their text and exit 0.
        return int(exit_.code or 0)
    except Exception as error:  # noqa: BLE001 - one JSON document on every path
        document["status"] = "error"
        document["errors"] = [*document["errors"], problem("internal", f"{type(error).__name__}: {str(error)[:300]}")]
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
