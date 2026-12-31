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

from . import TOOL, VERSION, arguments, clearance, document, engine, fea, freshness, live, models as model_files, report, request, window, workspace
from .request import Problem, Refused

INPUT_LIMIT = 1024 * 1024
MODEL_TYPES = (".fcstd", ".step", ".stp", ".brep", ".brp")
OBJECT = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
STALE_STAGING = 6 * 3600


def _stamp(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def _models(cwd: Path, spelled: Path, raws: list[str], operation: str) -> list[tuple[Path, str]]:
    least, most, takes = {"compare": (2, 2, "two --model files"), "clearance": (1, clearance.MAX_MODELS, f"1 to {clearance.MAX_MODELS} --model files")}.get(
        operation, (1, 1, "one --model file"))
    if not least <= len(raws) <= most:
        raise Refused([Problem("usage", "--model", f"{operation} takes {takes}.")])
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
        if path.stat().st_size > model_files.MODEL_LIMIT:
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


def _check_candidate(path: Path, modules: frozenset[str], model: model_files.Model | None) -> None:
    try:
        document.check(path, "the candidate", modules, *([model.links] if model else []))
    except Refused as error:
        raise Refused([Problem(p.code, p.path, f"The candidate could not be opened again: {p.message}") for p in error.problems]) from error


def _state_changes(response: dict[str, Any], payload: dict[str, Any], stem: str) -> list[str]:
    if "scriptName" not in payload:
        return [f"{c['target']}: {c['before']} -> {c['after']}"[:400] for c in response["changes"]]
    script = f"script {payload['scriptName']}"[:400]
    difference = response.get("difference")
    if difference is None:
        return [script, f"new model {stem}"]
    lines = [f"added {o['name']} ({o['type']})" for o in difference["added"]] + [f"removed {o['name']} ({o['type']})" for o in difference["removed"]]
    lines += [f"{o['name']} is now part of {', '.join(o['by'])}" for o in difference["used"]]
    lines += [f"changed {o['name']}: " + (f"volume {o['volumeBefore']} -> {o['volumeAfter']} mm^3" if "volume" in o["what"] else ", ".join(o["what"])) for o in difference["changed"]]
    lines += [f"{p['target']}: {'new' if p['before'] is None else p['before']} -> {'removed' if p['after'] is None else p['after']}" for p in [*difference["parameters"], *difference["properties"]]]
    if len(lines) > 150:
        lines = [*lines[:149], f"and {len(lines) - 149} more changes, listed in result.json"]
    return [script, *(line[:400] for line in lines)]


def _verdict(operation: str, response: dict[str, Any]) -> str:
    errors = any(d.get("severity") == "error" for d in response.get("diagnostics", []))
    failed = any(c.get("status") == "fail" for c in response.get("checks", []))
    if errors or failed:
        return "fail"
    if any(c.get("status") == "unknown" for c in response.get("checks", [])):
        return "unknown"
    if operation in ("modify", "script", "validate", "fea"):
        return "pass" if operation in ("validate", "fea") or response.get("files") else "fail"
    if operation in ("export", "clearance") and response.get("checks"):
        return "pass"
    return "not-evaluated"


def main(argv: list[str]) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")  # type: ignore[union-attr]
    args = arguments.parser().parse_args(argv)
    started = datetime.now(timezone.utc)
    operation: str = args.operation
    run_id: str = getattr(args, "run_id", None) or f"{operation}-{started.strftime('%Y%m%dT%H%M%SZ')}-{secrets.token_hex(2)}"
    spelled = workspace.entered_directory()
    cwd = Path(os.path.realpath(spelled))
    request_info: dict[str, Any] | None = None
    if operation in ("live", "link"):
        operation = f"{operation}-{args.what}"
        run_id = getattr(args, "run_id", None) or f"{operation}-{started.strftime('%Y%m%dT%H%M%SZ')}-{secrets.token_hex(2)}"
        return live.main(args, cwd, spelled, report.header(operation, run_id, _stamp(started), "completed"))
    if operation == "freshness":
        try:
            report.emit({**report.header(operation, run_id, _stamp(started), "completed"), **freshness.check(cwd, spelled, args.run)})
            return 0
        except Refused as error:
            report.emit({**report.header(operation, run_id, _stamp(started), "refused"), "errors": [p.json() for p in error.problems[:40]]})
            return 2
    extras: list[tuple[Path, str, str]] = []
    try:
        models = _models(cwd, spelled, getattr(args, "models", None) or [], operation) if getattr(args, "new", None) is None else []
        payload: dict[str, Any] = {}
        if operation == "modify":
            body, request_info = _request(cwd, spelled, args)
            payload = {"changes": request.changes(body)}
        if operation in ("script", "clearance"):
            body: dict[str, Any] = {}
            if args.json is not None or args.input is not None:
                body, request_info = _request(cwd, spelled, args)
            payload = clearance.request(body, clearance.names([path for path, _shown in models])) if operation == "clearance" else request.script(body)
        if operation == "script":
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
        gathered = [model_files.gather(cwd, spelled, path, shown, modules, operation) for path, shown in models]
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
    staging = results / f".staging-{secrets.token_hex(4)}"  # short, because the copies of linked files lie deep below it
    try:
        return _run(operation, args, cwd, run_id, started, request_info, payload, gathered, freecad, staging, final, extras)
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
         payload: dict[str, Any], models: list[model_files.Model], freecad: engine.Engine, staging: Path, final: Path,
         extras: list[tuple[Path, str, str]]) -> int:
    work, out = staging / "work", staging / "run"
    work.mkdir(parents=True)
    out.mkdir()
    engine.prepare(work)
    log = out / "freecad.log"
    modules = document.freecad_modules(freecad.executable)
    staged = [model_files.stage(model, work, f"model-{index}" if len(models) > 1 else "model", modules, freshness.sha256)
              for index, model in enumerate(models, 1)]
    copies = [str(model.copy) for model in models]
    sources = [entries[0] for entries in staged] + [entry for entries in staged for entry in entries[1:]]
    originals = [(model.main.path, entries[0]) for model, entries in zip(models, staged)]
    originals += [(file.path, entry) for model, entries in zip(models, staged) for file, entry in zip(model.files[1:], entries[1:])]
    for path, shown, role in extras:
        digest = freshness.sha256(path)
        copy = work / f"{role}{path.suffix.lower()}"
        shutil.copyfile(path, copy)
        if freshness.sha256(copy) != digest:
            raise engine.Failed("output", f"{shown} changed while it was copied.")
        sources.append({"path": shown, "role": role, "sha256": digest, "bytes": path.stat().st_size})
        payload[role] = str(copy)
        shutil.copyfile(copy, out / "script.py")
    stem = payload.get("name") or (models[0].main.path.stem if models else "model")
    stem = re.sub(r"[^A-Za-z0-9._-]", "_", stem)[:64] or "model"
    req: dict[str, Any] = {"operation": operation, "out": str(out), "runId": run_id, "tool": f"{TOOL} {VERSION}", "name": stem,
                           "timeLimit": args.time_limit, **payload}
    if copies:
        req["model"] = copies[0]
        req["models"] = copies
        req["documents"] = {str(copy): entry["path"] for model, entries in zip(models, staged) for copy, entry in zip(model.copies, entries)}
        req["beside"] = len(models[0].files) > 1
        req["missing"] = [{"document": str(copy), "object": link.object, "property": link.property, "file": link.file, "target": link.target, "shown": shown}
                          for model in models for file, copy in zip(model.files, model.copies) for of, link, shown in model.missing if of is file]
        req["old"] = [{"document": str(copy), "object": name} for model in models for file, copy in zip(model.files, model.copies) for of, name in model.old if of is file]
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
    notes: list[dict[str, Any]] = [note for model in models for note in model.diagnostics()]
    candidate = next((f for f, role in response.get("files", []) if role == "candidate-fcstd"), None)
    step = next((f for f, role in response.get("files", []) if role == "candidate-step"), None)
    assembly = next((f for f, role in response.get("files", []) if role == "assembly-fcstd"), None)
    if assembly:
        window.write(None, out / assembly, response["visible"], {})
    if candidate and step:
        _check_candidate(out / candidate, modules, models[0] if models else None)
        if window.write(models[0].main.path if models else None, out / candidate, response["visible"], response.get("views", {})):
            notes.append({"code": "gui-preserved", "severity": "info", "message": "GuiDocument.xml (colours, visibility) and the files it names were carried over from the source."})
        if os.environ.get("VERA_TEST") == "1" and os.environ.get("VERA_FREECAD_TEST_TRUNCATE"):
            data = (out / candidate).read_bytes()
            (out / candidate).write_bytes(data[: len(data) // 3])
        reopened_file = out / candidate
        if req.get("beside"):
            for file, copy in zip(models[0].files, models[0].copies):
                shutil.copyfile(file.path, copy)  # a script can have saved them
            reopened_file = shutil.copyfile(out / candidate, models[0].copy.with_name("vera-reopened.FCStd"))
            notes.append({"code": "linked-files", "severity": "warning", "message": f"The candidate links {len(models[0].files) - 1} other file(s) by their place beside the model. In the run folder FreeCAD "
                          "does not find them; the STEP file and the pictures show every part, and the links work after apply_candidate."})
        second = engine.run(freecad, work, {"operation": "reopen", "fcstd": str(reopened_file), "step": str(out / step),
                                            "expected": response["reopen"], "out": str(out), "runId": run_id, "tool": req["tool"], "name": stem},
                            log, args.time_limit)
        if not second.get("ok"):
            raise engine.Failed("engine", f"The reopen check could not run: {second.get('message', 'no message')}")
        reopened = second.get("checks", [])
        if any(c["status"] != "pass" for c in reopened):
            raise engine.Failed("output", "The candidate did not reopen with the same geometry: " + "; ".join(report.reopened(c) for c in reopened if c["status"] != "pass")[:800])
        checks += reopened
    for path, source in originals:
        if not path.is_file() or freshness.sha256(path) != source["sha256"]:
            raise engine.Failed("output", f"{source['path']} changed while FreeCAD ran; the run was discarded.")
    for path, shown, _role in extras:
        recorded = next(s["sha256"] for s in sources if s["path"] == shown)
        if not path.is_file() or freshness.sha256(path) != recorded:
            raise engine.Failed("output", f"{shown} changed while FreeCAD ran; the run was discarded.")
    response["checks"] = checks
    response["diagnostics"] = list(response.get("diagnostics", [])) + notes
    verdict = _verdict(operation, response)
    result: dict[str, Any] = {**report.header(operation, run_id, _stamp(started), "completed"), "verdict": verdict,
                              "engine": {"program": "freecadcmd", "version": freecad.version, "mode": "--safe-mode"},
                              "units": "mm", "request": request_info, "sources": sources,
                              "documents": [file.scan.info for model in models for file in model.files if file.scan] or None}
    for key in ("objects", "results", "parameters", "checks", "diagnostics", "changes",
                "parameterChanges", "geometry", "topology", "difference", "notChecked", "printed", "comparison", "clearance", "export", "scale", "pictures", "fea"):
        if response.get(key) is not None:
            result[key] = response[key]
    if operation == "script":
        result["inputs"] = {"parameters": payload["parameters"], "expect": payload["expect"]}
    if operation == "clearance":
        result["inputs"] = {key: payload[key] for key in ("modelNames", *clearance.KEYS)}
    opened = None
    if verdict == "pass" and candidate and operation in ("modify", "script"):
        opened = live.origin(cwd, workspace.entered_directory(), models[0].main.path, sources[0]["sha256"]) if models else None
        state = {"format": 1, "kind": "freecad-state", "runId": run_id, "operation": operation,
                 "source": {"path": sources[0]["path"], "sha256": sources[0]["sha256"]} if models else None,
                 "candidate": {"path": candidate, "sha256": freshness.sha256(out / candidate)}, "verdict": "pass",
                 "changes": _state_changes(response, payload, stem)}
        if opened:
            script = next((source["sha256"] for source in sources if source["role"] == "script"), None)
            state["live"] = live.plan(opened, operation, payload, script, response)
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
    summary.update(report.sizes(result))
    if "fea" in result:
        summary["levels"] = [{key: value for key, value in level.items() if key != "files"} for level in result["fea"]["levels"]]
    reasons = [{"id": c["id"], "detail": c["detail"][:400]} for c in checks if c.get("status") != "pass" and c.get("detail")]
    if reasons and "clearance" not in result:
        summary["reasons"] = reasons[:20]
    for key in ("scale", "export", "pictures", "changes", "geometry", "difference", "notChecked", "printed"):
        if key in result:
            summary[key] = result[key]
    if "clearance" in result:
        summary["clearance"] = {**result["clearance"], "pairs": result["clearance"]["pairs"][:10], "holes": result["clearance"]["holes"][:20]}
    if "comparison" in result:
        found = result["comparison"]
        differing = [o for o in found["objects"] if "only" in o or o["volumeDelta"] or o["topology"] or any(o["bboxDelta"])]
        summary.update(identical=found["identical"], comparison={"objects": differing, "parameters": found["parameters"][:40], "boolean": found["boolean"]})
    if (final / "state.json").exists():
        summary["state"] = f"{shown}/state.json"
    if opened:
        summary["seconds"] = response["changeSeconds"]
        named = f'"{shown}"' if " " in shown else shown
        summary["applyInFreecad"] = f"freecad-tool live apply --run {named} --state {freshness.sha256(final / 'state.json')[:12]}"
    report.emit(summary)
    return 0
