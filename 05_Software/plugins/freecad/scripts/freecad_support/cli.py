from __future__ import annotations

import argparse
import hashlib
import os
import re
import secrets
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import TOOL, VERSION, document, engine, fea, fit, report, request, window, workspace
from .request import Problem, Refused

INPUT_LIMIT = 1024 * 1024
MODEL_LIMIT = 256 * 1024 * 1024
DEFAULT_RESULTS = "mechanical-results"
MODEL_TYPES = (".fcstd", ".step", ".stp", ".brep", ".brp")
OBJECT = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
STALE_STAGING = 6 * 3600
HELP = """
models: .FCStd, .step/.stp or .brep/.brp, at most 256 MiB; modify takes .FCStd only. FreeCAD runs in safe mode on a
copy; an FCStd holding Python objects from modules outside FreeCAD, pickled values or links to other files is refused.
script: --script FILE.py (--new NAME | --model FILE.FCStd). The script gets doc, parameters, App and Part, builds or changes doc and does not
  save it. It runs with your user's rights. Optional request {"parameters": {"width": "40 mm", "holes": 4, ...},
  "expect": {"size": [x, y, z], "volume": mm3, "solids": n, "holes": [{"id"?, "diameter", "axis": "x"|"y"|"z"|[x,y,z],
  "position": [x, y, z]}], "tolerance"?: 0.01}}: the dimensions the result must have, in mm.
generate request: {"template": "enclosure" | "bracket", "units": "mm" | "in", "name", ...template fields}
modify request: {"changes": [{"target": "Parameters.<alias>" | "<Object>.<Property>" | "<Sketch>.Constraints.<name>",
  "value": "14 mm" | number | true | false}]}   (lengths and angles need a unit)
fit: --enclosure FCStd --board-run <kicad-tool inspect run> --step-run <kicad-tool export --kind step run>, request
  {"origin"?: [x, y, z], "rotation"?: 0|90|180|270, "clearance"?: 0.5, "tolerance"?: 0.2, "holeTolerance"?: 0.1,
  "connectors"?: [{"ref": "J1", "direction": "-y", "depth"?: mm}]}; checks pass, fail or unknown.
freshness --run DIR: whether the sources an earlier run recorded changed (prints only).
fea: --model FILE, request {"analysis": "static"|"thermal", "material": {name, source, youngsModulus, poissonRatio |
  thermalConductivity}, "supports"/"loads" (static) or "temperatures"/"heatFlux"/"convection" (thermal) with "faces":
  {plane, at} | {box} | {face, center, area}, "mesh": {size, order}, "refinement"?: 3, "probes"?, "limits"?}.
Each run writes <results-dir>/<run-id>/ with result.json and report.md; script, generate and modify add candidate/<name>.FCStd,
its STEP, drawing.svg, views/ and, when the verdict passes, state.json for apply_candidate.
Exit codes: 0 completed (the verdict may fail), 2 refused, 3 failed (FreeCAD or the script failed or timed out, an input changed).
"""


class _Once(argparse.Action):
    def __call__(self, parser, namespace, values, option_string=None):  # type: ignore[no-untyped-def]
        if self.dest in ("models", "objects"):
            setattr(namespace, self.dest, [*(getattr(namespace, self.dest, None) or []), values])
            return
        if getattr(namespace, f"_seen_{self.dest}", False):
            parser.error(f"{option_string} was given more than once")
        setattr(namespace, f"_seen_{self.dest}", True)
        setattr(namespace, self.dest, values)


def _run_id(value: str) -> str:
    if not workspace.valid_run_id(value):
        raise argparse.ArgumentTypeError("use 1..64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit")
    return value


def _model_name(value: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", value):
        raise argparse.ArgumentTypeError("use 1..64 letters, digits, '_' or '-', starting with a letter or digit")
    return value


def _seconds(value: str) -> float:
    try:
        seconds = float(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("give seconds as a number") from error
    if not 5 <= seconds <= 1800:
        raise argparse.ArgumentTypeError("the time limit is 5..1800 s")
    return seconds


def _parser() -> argparse.ArgumentParser:
    formatter = argparse.RawDescriptionHelpFormatter
    parser = argparse.ArgumentParser(prog=TOOL, description="Mechanical models with FreeCAD: inspect, validate, generate, modify, export, compare.",
                                     allow_abbrev=False, formatter_class=formatter, epilog=HELP)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    commands = parser.add_subparsers(dest="operation", metavar="operation", required=True)
    helps = {"inspect": "list a model's objects, shapes and parameters", "validate": "recompute a copy and report errors, invalid shapes and sketch conflicts",
             "generate": "build an enclosure or bracket candidate from a template", "modify": "change parameters on a copy and write a candidate",
             "script": "run your FreeCAD Python script on a new document or a copy of a model and write a candidate",
             "export": "export objects to STEP, STL, BREP or an SVG drawing", "compare": "compare two models",
             "fit": "place a KiCad board in an enclosure and check collisions, clearances, holes and connector access",
             "freshness": "report whether the sources of an earlier run changed",
             "fea": "linear static or steady thermal finite element analysis with CalculiX over a mesh refinement study"}
    for name, text in helps.items():
        command = commands.add_parser(name, help=text, description=text, epilog=HELP, allow_abbrev=False, formatter_class=formatter)
        if name == "freshness":
            command.add_argument("--run", action=_Once, required=True, metavar="DIR")
            continue
        if name == "fit":
            command.add_argument("--enclosure", dest="models", action=_Once, required=True, metavar="FILE")
            command.add_argument("--board-run", action=_Once, required=True, metavar="DIR")
            command.add_argument("--step-run", action=_Once, required=True, metavar="DIR")
            source = command.add_mutually_exclusive_group(required=False)
            source.add_argument("--json", action=_Once, metavar="TEXT")
            source.add_argument("--input", action=_Once, metavar="FILE")
        elif name == "script":
            command.add_argument("--script", action=_Once, required=True, metavar="FILE")
            subject = command.add_mutually_exclusive_group(required=True)
            subject.add_argument("--new", action=_Once, type=_model_name, metavar="NAME")
            subject.add_argument("--model", dest="models", action=_Once, metavar="FILE")
            source = command.add_mutually_exclusive_group(required=False)
            source.add_argument("--json", action=_Once, metavar="TEXT")
            source.add_argument("--input", action=_Once, metavar="FILE")
        elif name != "generate":
            command.add_argument("--model", dest="models", action=_Once, required=True, metavar="FILE")
        if name in ("generate", "modify", "fea"):
            source = command.add_mutually_exclusive_group(required=True)
            source.add_argument("--json", action=_Once, metavar="TEXT")
            source.add_argument("--input", action=_Once, metavar="FILE")
        if name == "inspect":
            command.add_argument("--views", action="store_true", help="also write drawing.svg and views/ (SVG and PNG)")
        if name == "export":
            command.add_argument("--format", action=_Once, required=True, choices=("step", "stl", "brep", "svg"))
            command.add_argument("--object", dest="objects", action=_Once, metavar="NAME")
        command.add_argument("--run-id", action=_Once, type=_run_id, metavar="ID")
        command.add_argument("--results-dir", action=_Once, default=DEFAULT_RESULTS, metavar="DIR")
        command.add_argument("--time-limit", action=_Once, type=_seconds, default=300.0, metavar="SECONDS")
    return parser


def _stamp(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def _sha(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _models(cwd: Path, spelled: Path, raws: list[str], operation: str) -> list[tuple[Path, str]]:
    expected = 2 if operation == "compare" else 1
    if len(raws) != expected:
        raise Refused([Problem("usage", "--model", f"{operation} takes {'two --model files' if expected == 2 else 'one --model file'}.")])
    out = []
    for raw in raws:
        try:
            path = workspace.regular_file(cwd, raw, "--model", spelled)
        except workspace.PathRefused as error:
            raise Refused([Problem("path", "--model", str(error))]) from error
        suffix = path.suffix.lower()
        if suffix not in MODEL_TYPES:
            raise Refused([Problem("model", "--model", f"'{raw[:120]}' is not an .FCStd, .step, .stp, .brep or .brp model.")])
        if operation == "modify" and suffix != ".fcstd":
            raise Refused([Problem("not-parametric", "--model", "modify changes the parameters of an FCStd document; a STEP or BREP file has none.")])
        if operation == "script" and suffix != ".fcstd":
            raise Refused([Problem("not-parametric", "--model", "script changes an FCStd document. To start from a STEP or BREP file, use --new and import the file in the script.")])
        if operation == "fit" and suffix != ".fcstd":
            raise Refused([Problem("enclosure", "--enclosure", "fit takes the enclosure as an FCStd document.")])
        if path.stat().st_size > MODEL_LIMIT:
            raise Refused([Problem("model", "--model", f"'{raw[:120]}' is larger than 256 MiB.")])
        out.append((path, workspace.relative(cwd, path)))
    return out


def _script(cwd: Path, spelled: Path, raw: str) -> tuple[Path, str]:
    try:
        path = workspace.regular_file(cwd, raw, "--script", spelled)
    except workspace.PathRefused as error:
        raise Refused([Problem("path", "--script", str(error))]) from error
    if path.suffix.lower() != ".py" or path.stat().st_size > INPUT_LIMIT:
        raise Refused([Problem("path", "--script", f"'{raw[:120]}' is not a .py file of at most 1 MiB.")])
    return path, workspace.relative(cwd, path)


def _request(cwd: Path, spelled: Path, args: argparse.Namespace) -> tuple[dict[str, Any], dict[str, Any]]:
    if args.input is not None:
        try:
            path = workspace.regular_file(cwd, args.input, "--input", spelled)
        except workspace.PathRefused as error:
            raise Refused([Problem("path", "--input", str(error))]) from error
        if path.stat().st_size > INPUT_LIMIT:
            raise Refused([Problem("path", "--input", "The request file is larger than 1 MiB.")])
        data = path.read_bytes()
        info = {"origin": "file", "path": workspace.relative(cwd, path), "sha256": hashlib.sha256(data).hexdigest()}
    else:
        data = os.fsencode(args.json)
        info = {"origin": "inline", "sha256": hashlib.sha256(data).hexdigest()}
    try:
        return request.load_json(data.decode("utf-8").removeprefix("﻿")), info
    except UnicodeDecodeError as error:
        raise Refused([Problem("json", "", "The request is not UTF-8 text.")]) from error


def _sweep(results: Path) -> None:
    try:
        for entry in results.iterdir():
            if entry.name.startswith(".staging-") and entry.is_dir() and time.time() - entry.stat().st_mtime > STALE_STAGING:
                shutil.rmtree(entry, ignore_errors=True)
    except OSError:
        pass


def _check_candidate(path: Path, modules: frozenset[str]) -> None:
    try:
        document.check(path, "the candidate", modules)
    except Refused as error:
        raise Refused([Problem(p.code, p.path, f"The candidate could not be opened again: {p.message}") for p in error.problems]) from error


def _state_changes(response: dict[str, Any], payload: dict[str, Any], stem: str) -> list[str]:
    script = [f"script {payload['scriptName']}"] if "scriptName" in payload else []
    difference = response.get("difference")
    if difference is None:
        lines = [f"{c['target']}: {c['before']} -> {c['after']}" for c in response.get("changes", [])]
        return [*script, *(lines or [f"new {payload.get('template', 'model')} {stem}"])]
    lines = [f"added {o['name']} ({o['type']})" for o in difference["added"]] + [f"removed {o['name']} ({o['type']})" for o in difference["removed"]]
    lines += [f"{o['name']} is now part of {', '.join(o['by'])}" for o in difference["used"]]
    lines += [f"changed {o['name']}: " + (f"volume {o['volumeBefore']} -> {o['volumeAfter']} mm^3" if "volume" in o["what"] else ", ".join(o["what"])) for o in difference["changed"]]
    lines += [f"{p['target']}: {'new' if p['before'] is None else p['before']} -> {'removed' if p['after'] is None else p['after']}" for p in [*difference["parameters"], *difference["properties"]]]
    if len(lines) > 150:
        lines = [*lines[:149], f"and {len(lines) - 149} more changes, listed in result.json"]
    return [line[:400] for line in [*script, *lines]]


def _verdict(operation: str, response: dict[str, Any]) -> str:
    errors = any(d.get("severity") == "error" for d in response.get("diagnostics", []))
    failed = any(c.get("status") == "fail" for c in response.get("checks", []))
    if errors or failed:
        return "fail"
    if any(c.get("status") == "unknown" for c in response.get("checks", [])):
        return "unknown"
    if operation in ("generate", "modify", "script", "validate", "fit", "fea"):
        return "pass" if operation in ("validate", "fit", "fea") or response.get("files") else "fail"
    if operation == "export" and response.get("checks"):
        return "pass"
    return "not-evaluated"


def main(argv: list[str]) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")  # type: ignore[union-attr]
    args = _parser().parse_args(argv)
    started = datetime.now(timezone.utc)
    operation: str = args.operation
    run_id: str = getattr(args, "run_id", None) or f"{operation}-{started.strftime('%Y%m%dT%H%M%SZ')}-{secrets.token_hex(2)}"
    spelled = workspace.entered_directory()
    cwd = Path(os.path.realpath(spelled))
    request_info: dict[str, Any] | None = None
    if operation == "freshness":
        try:
            report.emit({**report.header(operation, run_id, _stamp(started), "completed"), **fit.freshness(cwd, spelled, args.run)})
            return 0
        except Refused as error:
            report.emit({**report.header(operation, run_id, _stamp(started), "refused"), "errors": [p.json() for p in error.problems[:40]]})
            return 2
    extras: list[tuple[Path, str, str]] = []
    hashed: list[tuple[Path, str, str]] = []
    notes: list[dict[str, str]] = []
    try:
        models = _models(cwd, spelled, getattr(args, "models", None) or [], operation) if operation != "generate" and getattr(args, "new", None) is None else []
        payload: dict[str, Any] = {}
        if operation == "fit":
            board_dir, board_doc, board_shown = fit.kicad_run(cwd, spelled, args.board_run, "--board-run", "inspect")
            step_dir, step_doc, step_shown = fit.kicad_run(cwd, spelled, args.step_run, "--step-run", "export")
            if not fit.board_sha(board_doc) or fit.board_sha(board_doc) != fit.board_sha(step_doc):
                raise Refused([Problem("revision", "--step-run", "The inspect and STEP export runs read different board files (project.files board sha256); run both on the same board revision.")])
            footprints, dimensions = fit.board_facts(board_doc, "--board-run")
            step = fit.step_file(cwd, spelled, step_dir, step_doc, "--step-run")
            body: dict[str, Any] = {}
            if args.json is not None or args.input is not None:
                body, request_info = _request(cwd, spelled, args)
            payload = {**fit.request(body, footprints), "footprints": footprints, "dimensions": dimensions}
            extras.append((step, workspace.relative(cwd, step), "board-step"))
            hashed += [(board_dir / "result.json", f"{board_shown}/result.json", "kicad-inspect"),
                       (step_dir / "result.json", f"{step_shown}/result.json", "kicad-export")]
            located = fit.board_file(cwd, spelled, board_doc)
            if located:
                if fit.sha256(located[0]) != fit.board_sha(board_doc):
                    raise Refused([Problem("revision", "--board-run", f"{located[1]} changed since the kicad-tool runs; run kicad-tool inspect and export again.")])
                hashed.append((located[0], located[1], "kicad-board"))
            else:
                notes.append({"code": "board-file", "severity": "warning", "message": "The KiCad board file is not where kicad-tool read it; freshness cannot watch it."})
        if operation in ("generate", "modify"):
            body, request_info = _request(cwd, spelled, args)
            if operation == "generate":
                template, params = request.generate(body)
                payload = {"template": template, "params": params, "name": params["name"]}
            else:
                payload = {"changes": request.changes(body)}
        if operation == "script":
            body = {}
            if args.json is not None or args.input is not None:
                body, request_info = _request(cwd, spelled, args)
            payload = request.script(body)
            path, shown = _script(cwd, spelled, args.script)
            payload.update(scriptName=shown, **({"name": args.new} if args.new else {}))
            extras.append((path, shown, "script"))
        if operation == "fea":
            body, request_info = _request(cwd, spelled, args)
            payload = fea.request(body)
        if operation == "export":
            for name in args.objects or []:
                if not OBJECT.fullmatch(name):
                    raise Refused([Problem("object", "--object", f"'{name[:80]}' is not a FreeCAD object name.")])
            payload = {"format": args.format, "objects": args.objects or []}
        given = os.environ.get("VERA_PROGRAM_FREECADCMD")
        freecad = None if given else engine.locate()
        modules = document.freecad_modules(given or freecad.executable)  # type: ignore[union-attr]
        scans = [document.check(path, shown, modules) if document.is_fcstd(str(path)) else None for path, shown in models]
        if freecad is None:
            freecad = engine.locate()
        try:
            results = workspace.results_directory(cwd, args.results_dir, spelled)
        except workspace.PathRefused as error:
            raise Refused([Problem("path", "--results-dir", str(error))]) from error
        final = results / run_id
        if final.exists():
            raise Refused([Problem("output", "--run-id", f"The run folder '{workspace.relative(cwd, final)}' already exists; runs are never overwritten.")])
    except Refused as error:
        report.emit({**report.header(operation, run_id, _stamp(started), "refused"), "errors": [p.json() for p in error.problems[:40]]})
        return 2
    results.mkdir(parents=True, exist_ok=True)
    _sweep(results)
    staging = results / f".staging-{run_id}-{secrets.token_hex(3)}"
    try:
        return _run(operation, args, cwd, run_id, started, request_info, payload, models, scans, freecad, staging, final, extras, hashed, notes)
    except Refused as error:
        shutil.rmtree(staging, ignore_errors=True)
        report.emit({**report.header(operation, run_id, _stamp(started), "refused"), "errors": [p.json() for p in error.problems[:40]]})
        return 2
    except engine.Failed as error:
        shutil.rmtree(staging, ignore_errors=True)
        report.emit({**report.header(operation, run_id, _stamp(started), "failed"), "errors": [Problem(error.code, "", str(error)).json()],
                     **({"printed": error.printed} if error.printed else {})})
        return 3
    except Exception as error:  # noqa: BLE001
        shutil.rmtree(staging, ignore_errors=True)
        message = str(error) if isinstance(error, OSError) else f"The run failed: {type(error).__name__}: {error}"
        report.emit({**report.header(operation, run_id, _stamp(started), "failed"), "errors": [Problem("output", "", message[:600]).json()]})
        return 3


def _run(operation: str, args: argparse.Namespace, cwd: Path, run_id: str, started: datetime, request_info: dict[str, Any] | None,
         payload: dict[str, Any], models: list[tuple[Path, str]], scans: list[Any], freecad: engine.Engine, staging: Path, final: Path,
         extras: list[tuple[Path, str, str]], hashed: list[tuple[Path, str, str]], early: list[dict[str, str]]) -> int:
    work, out = staging / "work", staging / "run"
    work.mkdir(parents=True)
    out.mkdir()
    engine.prepare(work)
    log = out / "freecad.log"
    sources = []
    copies = []
    for index, (path, shown) in enumerate(models, 1):
        digest = _sha(path)
        copy = work / (f"model-{index}{path.suffix}" if len(models) > 1 else f"model{path.suffix}")
        shutil.copyfile(path, copy)
        if _sha(copy) != digest:
            raise engine.Failed("output", f"{shown} changed while it was copied.")
        if document.is_fcstd(str(copy)):
            document.check(copy, shown, document.freecad_modules(freecad.executable))
        sources.append({"path": shown, "role": "model", "sha256": digest, "bytes": path.stat().st_size})
        copies.append(str(copy))
    if operation == "fit" and sources:
        sources[0]["role"] = "enclosure"
    for path, shown, role in extras:
        digest = _sha(path)
        copy = work / f"{role}{path.suffix.lower()}"
        shutil.copyfile(path, copy)
        if _sha(copy) != digest:
            raise engine.Failed("output", f"{shown} changed while it was copied.")
        sources.append({"path": shown, "role": role, "sha256": digest, "bytes": path.stat().st_size})
        payload[role.replace("board-", "")] = str(copy)
        if role == "script":
            shutil.copyfile(copy, out / "script.py")
    for path, shown, role in hashed:
        sources.append({"path": shown, "role": role, "sha256": _sha(path), "bytes": path.stat().st_size})
    stem = payload.get("name") or (models[0][0].stem if models else "model")
    stem = re.sub(r"[^A-Za-z0-9._-]", "_", stem)[:64] or "model"
    req: dict[str, Any] = {"operation": operation, "out": str(out), "runId": run_id, "tool": f"{TOOL} {VERSION}", "name": stem,
                           "timeLimit": args.time_limit, **payload}
    if copies:
        req["model"] = copies[0]
        req["models"] = copies
    if operation == "inspect":
        req["views"] = bool(args.views)
    if operation == "fea":
        tools = fea.versions(freecad.executable)
        req.update(ccxVersion=tools.get("ccx"), gmshVersion=tools.get("gmsh"), work=str(work / "fea"))
    if os.environ.get("VERA_TEST") == "1" and os.environ.get("VERA_FREECAD_TEST_SLEEP"):
        req["testSleep"] = float(os.environ["VERA_FREECAD_TEST_SLEEP"])
    if os.environ.get("VERA_TEST") == "1" and os.environ.get("VERA_FREECAD_TEST_PICTURES"):
        req["testPictures"] = True
    response = engine.run(freecad, work, req, log, args.time_limit)
    if not response.get("ok"):
        if response.get("refused"):
            raise Refused([Problem(response.get("code", "request"), "", response.get("message", "refused"))])
        if response.get("code") == "script":
            raise engine.Failed("script", response["message"], response.get("printed", ""))
        raise engine.Failed("engine", f"FreeCAD failed: {response.get('message', 'no message')}")
    checks = list(response.get("checks", []))
    notes = list(early)
    candidate = next((f for f, role in response.get("files", []) if role == "candidate-fcstd"), None)
    step = next((f for f, role in response.get("files", []) if role == "candidate-step"), None)
    if candidate and step:
        if operation in ("modify", "script"):
            _check_candidate(out / candidate, document.freecad_modules(freecad.executable))
        if window.write(models[0][0] if models else None, out / candidate, response["visible"], response.get("views", {})):
            notes.append({"code": "gui-preserved", "severity": "info", "message": "GuiDocument.xml (colours, visibility) and the files it names were carried over from the source."})
        if os.environ.get("VERA_TEST") == "1" and os.environ.get("VERA_FREECAD_TEST_TRUNCATE"):
            data = (out / candidate).read_bytes()
            (out / candidate).write_bytes(data[: len(data) // 3])
        second = engine.run(freecad, work, {"operation": "reopen", "fcstd": str(out / candidate), "step": str(out / step),
                                            "expected": response["reopen"], "out": str(out), "runId": run_id, "tool": req["tool"], "name": stem},
                            log, args.time_limit)
        if not second.get("ok"):
            raise engine.Failed("engine", f"The reopen check could not run: {second.get('message', 'no message')}")
        reopened = second.get("checks", [])
        if any(c["status"] != "pass" for c in reopened):
            raise engine.Failed("output", "The candidate did not reopen with the same geometry: " + "; ".join(c.get("detail", "") for c in reopened if c["status"] != "pass")[:500])
        checks += reopened
    for (path, shown), source in zip(models, sources):
        if _sha(path) != source["sha256"]:
            raise engine.Failed("output", f"{shown} changed while FreeCAD ran; the run was discarded.")
    for path, shown, _role in [*extras, *hashed]:
        recorded = next(s["sha256"] for s in sources if s["path"] == shown)
        if not path.is_file() or _sha(path) != recorded:
            raise engine.Failed("output", f"{shown} changed while FreeCAD ran; the run was discarded.")
    response["checks"] = checks
    response["diagnostics"] = list(response.get("diagnostics", [])) + notes
    verdict = _verdict(operation, response)
    result: dict[str, Any] = {**report.header(operation, run_id, _stamp(started), "completed"), "verdict": verdict,
                              "engine": {"program": "freecadcmd", "version": freecad.version, "mode": "--safe-mode"},
                              "units": "mm", "request": request_info, "sources": sources,
                              "documents": [s for s in scans if s] or None}
    for key in ("template", "structure", "boardPlacement", "objects", "results", "parameters", "checks", "diagnostics", "changes",
                "parameterChanges", "geometry", "topology", "difference", "notChecked", "printed", "comparison", "export", "scale", "pictures", "fit", "fea"):
        if response.get(key) is not None:
            result[key] = response[key]
    if operation == "generate":
        result["inputs"] = payload["params"]
    if operation == "script":
        result["inputs"] = {"parameters": payload["parameters"], "expect": payload["expect"]}
    if verdict == "pass" and candidate and operation in ("generate", "modify", "script"):
        state = {"format": 1, "kind": "freecad-state", "runId": run_id, "operation": operation,
                 "source": {"path": sources[0]["path"], "sha256": sources[0]["sha256"]} if models else None,
                 "candidate": {"path": candidate, "sha256": _sha(out / candidate)}, "verdict": "pass",
                 "changes": _state_changes(response, payload, stem)}
        (out / "state.json").write_bytes(report.json_bytes(state))
    elif candidate:
        shutil.rmtree(out / "candidate", ignore_errors=True)
    result["finishedAt"] = _stamp(datetime.now(timezone.utc))
    (out / "report.md").write_text("", encoding="utf-8")
    result["files"] = [f for f in report.file_list(out) if f["path"] not in ("report.md",)]
    (out / "report.md").write_bytes(report.markdown(result).encode("utf-8"))
    (out / "result.json").write_bytes(report.json_bytes(result))
    os.replace(out, final)
    shutil.rmtree(staging, ignore_errors=True)
    shown = workspace.relative(cwd, final)
    failed = [c["id"] for c in checks if c.get("status") == "fail"]
    unknown = [c["id"] for c in checks if c.get("status") == "unknown"]
    summary = {k: result[k] for k in ("format", "kind", "tool", "version", "operation", "runId", "status", "verdict")}
    summary.update({"folder": shown, "engine": result["engine"],
                    "checks": {"pass": sum(1 for c in checks if c.get("status") == "pass"), "fail": len(failed), "unknown": len(unknown)},
                    "failed": failed, "unknown": unknown,
                    "diagnostics": [d for d in result.get("diagnostics", []) if d.get("severity") != "info"][:20],
                    "files": [f["path"] for f in result["files"] if not f["path"].endswith(".png")]})
    for key in ("boardPlacement", "scale", "export", "pictures", "difference", "notChecked", "printed"):
        if key in result:
            summary[key] = result[key]
    if "comparison" in result:
        summary["identical"] = result["comparison"]["identical"]
    if (final / "state.json").exists():
        summary["state"] = f"{shown}/state.json"
    report.emit(summary)
    return 0
