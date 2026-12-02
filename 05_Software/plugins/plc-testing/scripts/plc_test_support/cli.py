"""Arguments, dispatch and the one JSON document of plc-test-tool (spec REQ-DATA-1c345177 section 1).

No operation reaches a PLC, opens a socket or starts a process: this module and the ones it imports use neither
sockets nor subprocesses. Every refusal comes before the run folder exists.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

from . import PLUGIN, SIMULATOR_STATEMENT, STEP_KINDS, TOOL, VERSION, plan, prepare, results, simulate, workspace
from .common import (
    DEFAULT_RESULTS,
    EXIT,
    Refused,
    confined_file,
    confined_folder,
    create_folder,
    dumps,
    emit,
    header,
    load_json,
    planned_folder,
    problem,
    refused,
    sha256,
    stamp,
    write_bytes,
)
from .evaluate import OBSERVATION_LIMIT, check, evaluate
from .interpreter import Program, Unsupported
from .lifecycle import Lifecycle

OPERATIONS = ("capabilities", "prepare", "simulate", "evaluate")
CODESYS_STATEMENT = "Runtime backend on a lab soft PLC without field I/O; runtime time is the adapter host's clock, not the PLC task clock; not a CPU timing test."


class Parser(argparse.ArgumentParser):
    """argparse that refuses with a JSON document instead of printing usage."""

    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused([problem("arguments", f"{self.prog}: {message}")])


def _parser() -> Parser:
    parser = Parser(prog=TOOL, description="Declarative PLC application tests; never contacts a PLC.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=Parser)
    sub.add_parser("capabilities", help="step kinds, backends, limits and statements", allow_abbrev=False)
    bind = sub.add_parser("prepare", help="validate a test plan against a plc-engineering run folder and bind it by hash", allow_abbrev=False)
    bind.add_argument("--plan", required=True, metavar="FILE")
    bind.add_argument("--application", required=True, metavar="DIR", help="a plc-engineering run folder")
    run = sub.add_parser("simulate", help="run a prepared plan on the scan simulator and judge it", allow_abbrev=False)
    run.add_argument("--prepared", required=True, metavar="DIR")
    run.add_argument("--timeout", type=int, default=600, metavar="SECONDS", help="1-3500 (default 600)")
    judge = sub.add_parser("evaluate", help="judge a backend's observations of a prepared plan", allow_abbrev=False)
    judge.add_argument("--prepared", required=True, metavar="DIR")
    judge.add_argument("--observations", required=True, metavar="FILE")
    for command in (bind, run, judge):
        command.add_argument("--run-id", metavar="ID")
        command.add_argument("--results-dir", default=DEFAULT_RESULTS, metavar="DIR")
    return parser


def _capabilities(document: dict[str, Any]) -> None:
    document["operations"] = [name for name in OPERATIONS if name != "capabilities"]
    document["stepKinds"] = list(STEP_KINDS)
    document["limits"] = plan.LIMITS
    document["backends"] = [
        {"name": "simulator", "operation": f"{TOOL} simulate", "timeModel": "simulated-scan", "offers": simulate.OFFERS, "statement": SIMULATOR_STATEMENT},
        {"name": "codesys", "operation": "codesys-tool test (codesys plugin)", "timeModel": "runtime-wall-clock", "offers": list(STEP_KINDS), "statement": CODESYS_STATEMENT},
    ]
    document["stimulus"] = "Only plc-tags.json tags of class DI, AI or SW with an %I or %M address are written; outputs are never written or forced."
    document["plcAccess"] = f"none: {TOOL} writes files in the workbench only"
    document["plugin"] = PLUGIN


def _write_judged(cwd: Path, folder: Path, prepared: dict[str, Any], prepared_folder: Path, observations: dict[str, Any], observations_raw: bytes, document: dict[str, Any]) -> None:
    judged = evaluate(observations, prepared)
    write_bytes(folder / "observations.json", observations_raw)
    tested = results.document(judged, prepared, observations, workspace.relative(cwd, prepared_folder), {"path": workspace.relative(cwd, folder / "observations.json"), "sha256": sha256(observations_raw), "status": observations["status"]})
    write_bytes(folder / "test-results.json", dumps(tested))
    write_bytes(folder / "junit.xml", results.junit(tested))
    write_bytes(folder / "report.md", results.markdown(tested).encode("utf-8"))
    document["status"] = judged["status"]
    document["counts"] = judged["counts"]
    document["backend"] = tested["backend"]
    document["failing"] = [{"id": item["id"], "failure": item["failure"]} for item in judged["scenarios"] if item["verdict"] == "failed"]
    document["incomplete"] = [{"id": item["id"], "reason": item.get("reason")} for item in judged["scenarios"] if item["verdict"] == "incomplete"]
    document["skipped"] = [{"id": item["id"], "reason": item.get("reason")} for item in judged["scenarios"] if item["verdict"] == "skipped"]
    document["traceability"] = [{"requirement": entry["requirement"], "verdict": entry["verdict"]} for entry in judged["traceability"]]
    document["untested"] = judged["untested"]
    document["statement"] = tested["statement"]
    document["files"] = [workspace.relative(cwd, folder / name) for name in ("observations.json", "test-results.json", "junit.xml", "report.md", "result.json")]


def _dispatch(args: Any, document: dict[str, Any]) -> Path | None:
    cwd = Path(workspace.entered_directory()).resolve()
    spelled = workspace.entered_directory()
    if args.operation == "capabilities":
        _capabilities(document)
        return None
    if args.operation == "prepare":
        plan_data, plan_raw, plan_shown = prepare.load_plan(cwd, spelled, args.plan)
        app_folder = confined_folder(cwd, spelled, args.application, "--application", "application-format")
        prepared, warnings = prepare.derive(cwd, plan_data, plan_raw, plan_shown, app_folder)
        results_root, folder, run_id = planned_folder(cwd, spelled, args.results_dir, args.run_id, "prepare")
        create_folder(cwd, results_root, folder)
        (folder / "inputs").mkdir()
        write_bytes(folder / "inputs" / "test-plan.json", plan_raw)
        data = dumps(prepared)
        write_bytes(folder / "prepared-plan.json", data)
        document["status"] = "prepared"
        document["warnings"] = warnings
        document["run"] = {"id": run_id, "path": workspace.relative(cwd, folder)}
        document["preparedSha256"] = sha256(data)
        document["application"] = {key: prepared["application"][key] for key in ("path", "name", "sha256", "ioSha256")}
        document["scenarios"] = [{"id": item["id"], "requirements": item["requirements"], "steps": len(item["steps"])} for item in prepared["scenarios"]]
        document["stimulus"] = sorted(tag for tag, info in prepared["tags"].items() if info["stimulus"])
        document["untested"] = sorted({item["id"] for item in prepared["requirements"]} - {req for item in prepared["scenarios"] for req in item["requirements"]})
        document["statement"] = prepared["statement"]
        lines = [f"# Prepared PLC test plan: {prepared['name']}", "", prepared["statement"], "", f"- Plan: `{plan_shown}` sha256 `{prepared['plan']['sha256']}`"]
        lines.append(f"- Application: `{prepared['application']['path']}` program sha256 `{prepared['application']['sha256']}`, io sha256 `{prepared['application']['ioSha256']}`")
        lines += [f"- Scenario {item['id']}: {item['title']} ({', '.join(item['requirements'])}, {len(item['steps'])} steps)" for item in prepared["scenarios"]]
        write_bytes(folder / "report.md", ("\n".join(lines) + "\n").encode("utf-8"))
        return folder
    prepared_folder, prepared, prepared_raw = prepare.fresh(cwd, spelled, args.prepared)
    prepared_sha = sha256(prepared_raw)
    if args.operation == "simulate":
        if not 1 <= args.timeout <= 3500:
            raise refused("arguments", "--timeout takes 1 to 3500 s.")
        app_folder = confined_folder(cwd, spelled, prepared["application"]["path"], "application.path", "plan-stale")
        sources = {}
        for item in prepared["application"]["files"]:
            if item["part"] == "program" and item["path"].endswith(".st"):
                sources[item["path"]] = (app_folder / item["path"]).read_text(encoding="utf-8")
        try:
            program = Program(sources, int(prepared["cycle"]))
            for tag in prepared["tags"]:
                program.read(tag)
        except Unsupported as error:
            raise refused("program-unsupported", f"The simulator cannot run this application: {str(error)[:400]}. It runs only the Structured Text subset plc-tool generates and never guesses.") from error
        results_root, folder, run_id = planned_folder(cwd, spelled, args.results_dir, args.run_id, "simulate")
        create_folder(cwd, results_root, folder)
        document["run"] = {"id": run_id, "path": workspace.relative(cwd, folder)}
        observations = simulate.run(prepared, prepared_sha, program, args.timeout, Lifecycle())
        _write_judged(cwd, folder, prepared, prepared_folder, observations, dumps(observations), document)
        return folder
    file = confined_file(cwd, spelled, args.observations, "--observations")
    observations, raw = load_json(file, workspace.relative(cwd, file), OBSERVATION_LIMIT, "observations-format", "plc-test-observations")
    check(observations, prepared, prepared_sha)
    results_root, folder, run_id = planned_folder(cwd, spelled, args.results_dir, args.run_id, "evaluate")
    create_folder(cwd, results_root, folder)
    document["run"] = {"id": run_id, "path": workspace.relative(cwd, folder)}
    _write_judged(cwd, folder, prepared, prepared_folder, observations, raw, document)
    return folder


def main(argv: list[str]) -> int:
    started = stamp()
    operation = next((value for value in argv if not value.startswith("-")), "arguments")
    document = header(operation if operation in OPERATIONS else "arguments", started)
    folder: Path | None = None
    try:
        args = _parser().parse_args(argv)
        folder = _dispatch(args, document)
    except Refused as refusal:
        document["status"] = "blocked"
        document["errors"] = refusal.problems
    except SystemExit as exit_:
        # --version and --help print their text and exit 0.
        return int(exit_.code or 0)
    except Exception as error:  # noqa: BLE001 - one JSON document on every path
        document["status"] = "error"
        document["errors"] = [problem("internal", f"{type(error).__name__}: {str(error)[:300]}")]
    document["finishedAt"] = stamp()
    if folder is not None and folder.is_dir() and not (folder / "result.json").exists():
        try:
            write_bytes(folder / "result.json", dumps(document))
        except OSError:
            pass
    emit(document)
    return EXIT[document["status"]]
