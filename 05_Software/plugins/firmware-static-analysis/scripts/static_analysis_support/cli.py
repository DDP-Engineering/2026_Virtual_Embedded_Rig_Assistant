"""Command line of static-analysis (spec REQ-DATA-4dccfd8a): inspect, checks, analyze, fixes, compare, report."""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import secrets
import shutil
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import FORMAT, TOOL, VERSION, compdb, cppcheck, driver, engine, exportyaml, findings, report, sarif, workspace
from .errors import Problem, Refused, refuse

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "firmware-quality-results"
_DEFINE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*(=[ -~]{0,200})?")
_CHECKS = re.compile(r"[A-Za-z0-9*.,_-]{1,2000}")
_PRINTABLE = re.compile(r"[ -~ -￿]{1,200}")
UNIT_LIST = 20
FINDING_LIST = 25


class _Once(argparse.Action):
    def __call__(self, parser, namespace, values, option_string=None):  # type: ignore[no-untyped-def]
        if getattr(namespace, f"_seen_{self.dest}", False):
            parser.error(f"{option_string} was given more than once")
        setattr(namespace, f"_seen_{self.dest}", True)
        setattr(namespace, self.dest, values)


def _run_id(value: str) -> str:
    if not workspace.valid_run_id(value):
        raise argparse.ArgumentTypeError("use 1..64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit")
    return value


def _bounded(low: int, high: int):  # type: ignore[no-untyped-def]
    def parse(text: str) -> int:
        try:
            value = int(text)
        except ValueError as error:
            raise argparse.ArgumentTypeError(f"use a whole number from {low} to {high}") from error
        if not low <= value <= high:
            raise argparse.ArgumentTypeError(f"use a whole number from {low} to {high}")
        return value
    return parse


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog=TOOL, description="Static analysis of C/C++ firmware with the pinned clang-tidy, in the project's real build configuration.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    commands = parser.add_subparsers(dest="operation", metavar="operation", required=True)
    helps = {"inspect": "read a compile database: units, scope, compiler families, dropped and refused arguments; runs nothing",
             "checks": "list the checks a profile enables",
             "analyze": "analyse the units in scope and write a new run folder",
             "fixes": "list a run's engine fix candidates and whether each still applies",
             "compare": "compare two runs and write a new run folder",
             "report": "rewrite a run's report.md and print its summary"}
    for name, text in helps.items():
        c = commands.add_parser(name, help=text, description=text, allow_abbrev=False)
        if name in ("inspect", "analyze"):
            c.add_argument("--compile-db", action=_Once, required=True, metavar="FILE|DIR")
            c.add_argument("--include", action="append", default=[], metavar="GLOB")
            c.add_argument("--exclude", action="append", default=[], metavar="GLOB")
        if name in ("inspect", "analyze", "checks"):
            c.add_argument("--project", action=_Once, default=".", metavar="DIR")
        if name in ("analyze", "checks"):
            c.add_argument("--profile", action=_Once, default="default", choices=sorted(engine.PROFILES))
            c.add_argument("--checks", action=_Once, metavar="LIST")
            c.add_argument("--project-config", action="store_true")
            c.add_argument("--engine", action=_Once, choices=["clang-tidy", "cppcheck", "both"], default="clang-tidy")
        if name == "analyze":
            c.add_argument("--define", action="append", default=[], metavar="NAME[=VALUE]")
            c.add_argument("--undefine", action="append", default=[], metavar="NAME")
            c.add_argument("--include-dir", action="append", default=[], metavar="DIR")
            c.add_argument("--label", action=_Once, metavar="TEXT")
            c.add_argument("--query-driver", action="append", default=[], metavar="GLOB")
            c.add_argument("--baseline", action=_Once, metavar="RUN")
            c.add_argument("--suppressions", action=_Once, metavar="FILE")
            c.add_argument("--jobs", action=_Once, type=_bounded(1, 16), default=min(4, os.cpu_count() or 1))
            c.add_argument("--unit-timeout", action=_Once, type=_bounded(10, 3600), default=300)
            c.add_argument("--max-units", action=_Once, type=_bounded(1, 5000), default=2000)
        if name in ("fixes", "report"):
            c.add_argument("--run", action=_Once, required=True, metavar="RUN")
        if name == "fixes":
            c.add_argument("--finding", action=_Once, metavar="FINGERPRINT")
        if name == "compare":
            c.add_argument("--base", action=_Once, required=True, metavar="RUN")
            c.add_argument("--head", action=_Once, required=True, metavar="RUN")
        if name in ("analyze", "compare", "fixes", "report"):
            c.add_argument("--results-dir", action=_Once, default=DEFAULT_RESULTS, metavar="DIR")
        if name in ("analyze", "compare"):
            c.add_argument("--run-id", action=_Once, type=_run_id, metavar="ID")
    return parser


def _stamp(moment: datetime | None = None) -> str:
    return (moment or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")


def _emit(document: dict[str, Any], shrink: tuple[str, ...] = ()) -> None:
    """Print a JSON document of at most OUTPUT_LIMIT characters, shortening the named lists first."""
    text = json.dumps(document, ensure_ascii=False)
    for key in shrink:
        while len(text) > OUTPUT_LIMIT and isinstance(document.get(key), list) and document[key]:
            document[key] = document[key][: len(document[key]) // 2]
            document[f"{key}Truncated"] = True
            text = json.dumps(document, ensure_ascii=False)
    print(text[: OUTPUT_LIMIT * 4])


def _write_json(path: Path, document: Any) -> None:
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(document, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    os.replace(temporary, path)


def _project(cwd: Path, spelled: Path, raw: str) -> Path:
    resolved = workspace.confined(cwd, raw, "--project", spelled)
    if not resolved.is_dir():
        raise refuse("project", f"--project '{raw[:120]}' is not a folder.")
    return resolved


def _globs(values: list[str], option: str) -> list[str]:
    for value in values:
        if not value or len(value) > 512 or not workspace.control_free(value):
            raise refuse("glob", f"{option} takes a glob of 1-512 characters without control characters.")
    return values


def _run_folder(cwd: Path, spelled: Path, results: str, ref: str) -> Path:
    base = workspace.results_directory(cwd, results, spelled)
    if workspace.valid_run_id(ref) and (base / ref / "manifest.json").is_file():
        return base / ref
    if workspace.valid_run_id(ref) and (base / ref / "comparison.json").is_file():
        return base / ref
    folder = workspace.confined(cwd, ref, "--run", spelled)
    if not (folder / "manifest.json").is_file():
        raise refuse("run", f"'{ref[:120]}' is neither a run id under {results} nor a run folder with manifest.json.")
    return folder


def _manifest(folder: Path) -> dict[str, Any]:
    try:
        document = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refuse("run", f"{folder.name}/manifest.json cannot be read: {type(error).__name__}.") from error
    if not isinstance(document, dict) or document.get("kind") != "vera-static-analysis-run" or document.get("format") != FORMAT:
        raise refuse("run", f"{folder.name}/manifest.json is not a format-1 static analysis run.")
    return document


def _new_folder(cwd: Path, spelled: Path, results: str, run_id: str) -> Path:
    base = workspace.results_directory(cwd, results, spelled)
    base.mkdir(parents=True, exist_ok=True)
    if not workspace.allowed_output(cwd, base):
        raise refuse("results-dir", "--results-dir resolves outside the allowed folders.")
    folder = base / run_id
    try:
        folder.mkdir()
    except FileExistsError as error:
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.") from error
    return folder


def _project_config(project: Path) -> tuple[str, list[tuple[str, str]], dict[str, Any]]:
    path = project / ".clang-tidy"
    if not path.is_file():
        raise refuse("project-config", "--project-config needs a .clang-tidy file in the project folder.")
    data = path.read_bytes()
    try:
        document = exportyaml.load(data.decode("utf-8-sig"))
    except (ValueError, UnicodeDecodeError) as error:
        raise refuse("project-config", f"The project's .clang-tidy uses YAML the helper does not read ({error}); write Checks as one quoted line.") from error
    if not isinstance(document, dict):
        raise refuse("project-config", "The project's .clang-tidy is not a mapping.")
    checks = str(document.get("Checks") or "").replace("\n", "").replace(" ", "")
    if checks and not _CHECKS.fullmatch(checks):
        raise refuse("project-config", "The project's Checks holds characters other than check globs.")
    options: list[tuple[str, str]] = []
    raw = document.get("CheckOptions")
    if isinstance(raw, dict):
        options = [(str(k), str(v)) for k, v in raw.items()]
    elif isinstance(raw, list):
        options = [(str(i.get("key")), str(i.get("value"))) for i in raw if isinstance(i, dict) and "key" in i]
    ignored = sorted(k for k in document if k not in ("Checks", "CheckOptions"))
    return checks, options, {"path": ".clang-tidy", "sha256": hashlib.sha256(data).hexdigest(), "ignoredKeys": ignored}


def _checks_text(args: argparse.Namespace, extra: str) -> str:
    text = engine.PROFILES[args.profile]
    for more in (extra, args.checks or ""):
        if more:
            text += "," + more
    if args.checks and not _CHECKS.fullmatch(args.checks):
        raise refuse("checks", "--checks takes check globs: letters, digits and * . , _ - (at most 2000 characters).")
    return text


def _enabled(engine_argv: list[str], checks: str, header: str, options: list[tuple[str, str]]) -> list[str]:
    folder = Path(tempfile.mkdtemp(prefix="vera-sa-"))
    try:
        config = folder / "clang-tidy.yaml"
        config.write_text(engine.config_text(checks, header, options), encoding="utf-8", newline="\n")
        return engine.list_checks(engine_argv, config)
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def _inspect(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    db_path = compdb.database_path(cwd, spelled, args.compile_db)
    project = _project(cwd, spelled, args.project)
    entries, data = compdb.load(db_path)
    units = compdb.units(entries, project, db_path.parent, _globs(args.include, "--include"), _globs(args.exclude, "--exclude"))
    skipped: dict[str, int] = {}
    families: dict[str, int] = {}
    refused: dict[str, int] = {}
    dropped: dict[str, int] = {}
    toolchains: dict[str, dict[str, Any]] = {}
    for u in units:
        if u.status == "skipped":
            skipped[u.reason] = skipped.get(u.reason, 0) + 1
        if u.in_scope:
            families[u.family] = families.get(u.family, 0) + 1
            for a in u.refused:
                refused[a] = refused.get(a, 0) + 1
            for a in u.dropped:
                dropped[a] = dropped.get(a, 0) + 1
            if u.compiler and u.compiler not in toolchains and u.kind not in ("msvc", "unknown"):
                resolved = driver.resolve(u)
                toolchains[u.compiler] = {"compiler": u.compiler, "family": u.family, "resolved": resolved.as_posix() if resolved else None,
                                          "includeSource": "layout" if resolved and u.triple and driver.layout(resolved, u.triple, u.cxx) else "none"}
    listed = [{"id": u.id, "file": u.shown or u.file, "directory": u.directory, "compiler": u.compiler, "family": u.family, "target": u.target or None,
               "inScope": u.in_scope, **({"status": u.status, "reason": u.reason} if u.status else {}), "defines": u.defines,
               "includeDirs": u.include_dirs, "dropped": u.dropped, "refused": u.refused} for u in units[:500]]
    document = {"format": FORMAT, "kind": "vera-static-analysis-inspection",
                "compileDb": {"path": workspace.relative(cwd, db_path), "sha256": hashlib.sha256(data).hexdigest(), "entries": len(entries)},
                "project": workspace.relative(cwd, project), "units": listed, "unitsTruncated": len(units) > 500,
                "summary": {"entries": len(entries), "inScope": sum(1 for u in units if u.in_scope), "byFamily": families, "skipped": skipped,
                            "unsupported": sum(1 for u in units if u.status == "unsupported"),
                            "refusedArguments": dict(sorted(refused.items(), key=lambda kv: -kv[1])[:40]),
                            "droppedArguments": dict(sorted(dropped.items(), key=lambda kv: -kv[1])[:40])},
                "toolchains": list(toolchains.values())[:20], "externalIncludeRoots": compdb.external_roots(units, project)}
    if len(json.dumps(document)) > OUTPUT_LIMIT:
        # A large database: the in-scope units first, the rest only counted.
        document["units"] = [u for u in listed if u["inScope"]][:40]
        document["unitsTruncated"] = True
    _emit(document, ("units", "externalIncludeRoots", "toolchains"))
    return 0


def _checks(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    project = _project(cwd, spelled, args.project)
    extra, options, _ = _project_config(project) if args.project_config else ("", [], {})
    checks = _checks_text(args, extra)
    engines: list[dict[str, str]] = []
    enabled: list[str] = []
    if args.engine in ("clang-tidy", "both"):
        argv = engine.locate()
        engines.append({"name": "clang-tidy", "version": engine.version(argv)})
        enabled += _enabled(argv, checks, engine.header_filter(project), options)
    if args.engine in ("cppcheck", "both"):
        cpp = cppcheck.locate()
        engines.append({"name": "cppcheck", "version": cppcheck.version(cpp)})
        enabled += cppcheck.checks(cpp)
    _emit({"format": FORMAT, "kind": "vera-static-analysis-checks", "engine": engines[0], "engines": engines, "profile": args.profile,
           **({"cppcheckClasses": cppcheck.CLASSES[args.profile]} if args.engine != "clang-tidy" else {}),
           "checks": checks, "count": len(enabled), "enabled": enabled}, ("enabled",))
    return 0


def _unit_json(u: compdb.Unit, result: dict[str, Any] | None = None, queued: bool = False) -> dict[str, Any]:
    out: dict[str, Any] = {"id": u.id, "file": u.shown or u.file, "entry": u.entry, "compiler": u.compiler, "family": u.family, "target": u.target or None,
                           "status": u.status, **({"reason": u.reason} if u.reason else {})}
    if u.in_scope:
        out.update({"findings": 0, "nolint": 0, "errors": u.errors, "dropped": u.dropped, "refused": u.refused})
    if queued:
        out.update({"arguments": f"units/{u.id}.args.json", "log": f"units/{u.id}.log"})
    if result:
        out.update(result)
    return out


def _summary(units: list[dict[str, Any]], listed: list[dict[str, Any]], entries: int, outside: int) -> dict[str, Any]:
    count = lambda status: sum(1 for u in units if u["status"] == status)  # noqa: E731
    skipped: dict[str, int] = {}
    for u in units:
        if u["status"] == "skipped":
            skipped[u.get("reason", "")] = skipped.get(u.get("reason", ""), 0) + 1
    active = [f for f in listed if not f.get("suppressed")]
    by_severity: dict[str, int] = {}
    by_check: dict[str, int] = {}
    for f in active:
        by_severity[f["severity"]] = by_severity.get(f["severity"], 0) + 1
        by_check[f["check"]] = by_check.get(f["check"], 0) + 1
    out = {"entries": entries, "inScope": sum(1 for u in units if u["status"] != "skipped"), "analyzed": count("analyzed"), "failed": count("failed"),
           "timeout": count("timeout"), "unsupported": count("unsupported"), "limit": count("limit"), "pending": count("pending"), "skipped": skipped,
           "findings": len(listed), "active": len(active), "suppressed": len(listed) - len(active),
           "nolint": sum(int(u.get("nolint") or 0) for u in units), "outsideProject": outside, "bySeverity": by_severity,
           "byCheck": dict(sorted(by_check.items(), key=lambda kv: -kv[1]))}
    if any("baseline" in f for f in listed):
        out["new"] = sum(1 for f in active if f.get("baseline") == "new")
        out["existing"] = sum(1 for f in active if f.get("baseline") == "existing")
    return out


def _public(finding: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in finding.items() if not k.startswith("_")}


def _analyze(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str, started: datetime) -> int:
    db_path = compdb.database_path(cwd, spelled, args.compile_db)
    project = _project(cwd, spelled, args.project)
    includes, excludes = _globs(args.include, "--include"), _globs(args.exclude, "--exclude")
    for value in args.define:
        if not _DEFINE.fullmatch(value):
            raise refuse("define", f"--define takes NAME or NAME=VALUE with printable text; '{value[:60]}' is not.")
    for value in args.undefine:
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", value):
            raise refuse("undefine", f"--undefine takes a macro name; '{value[:60]}' is not.")
    if args.label is not None and not _PRINTABLE.fullmatch(args.label):
        raise refuse("label", "--label takes 1-200 printable characters.")
    include_dirs = [workspace.confined(cwd, d, "--include-dir", spelled) for d in args.include_dir]
    globs = _globs(args.query_driver, "--query-driver")
    rules = findings.load_suppressions(workspace.regular_file(cwd, args.suppressions, "--suppressions", spelled)) if args.suppressions else []
    suppressions_info = None
    if args.suppressions:
        path = workspace.regular_file(cwd, args.suppressions, "--suppressions", spelled)
        suppressions_info = {"path": workspace.relative(cwd, path), "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
    baseline = None
    baseline_info = None
    if args.baseline:
        folder = _run_folder(cwd, spelled, args.results_dir, args.baseline)
        baseline = _manifest(folder)
        baseline_info = {"runId": baseline.get("runId"), "path": workspace.relative(cwd, folder)}
    extra, options, config_info = _project_config(project) if args.project_config else ("", [], None)
    checks = _checks_text(args, extra)
    entries, data = compdb.load(db_path)
    base = workspace.results_directory(cwd, args.results_dir, spelled)
    if (base / run_id).exists():
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.")
    # Only now, with every refusal behind, the engine package is imported and started.
    use_clang = args.engine in ("clang-tidy", "both")
    use_cppcheck = args.engine in ("cppcheck", "both")
    header = engine.header_filter(Path(os.path.realpath(project)))
    engine_argv: list[str] = []
    engines: list[dict[str, str]] = []
    enabled: list[str] = []
    if use_clang:
        engine_argv = engine.locate()
        engines.append({"name": "clang-tidy", "version": engine.version(engine_argv)})
        enabled = _enabled(engine_argv, checks, header, options)
    cppcheck_argv: list[str] = []
    if use_cppcheck:
        cppcheck_argv = cppcheck.locate()
        engines.append({"name": "cppcheck", "version": cppcheck.version(cppcheck_argv)})
    units = compdb.units(entries, project, Path(os.path.realpath(db_path.parent)), includes, excludes)
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)

    # From here on the run folder exists: it always ends with a manifest (state error when the run itself failed).
    manifest: dict[str, Any] = {
        "format": FORMAT, "kind": "vera-static-analysis-run", "runId": run_id, "operation": "analyze", "createdAt": _stamp(started), "finishedAt": None,
        "state": "interrupted", "verdict": "unknown",
        "engine": {**engines[0], "helper": VERSION, "python": sys.version.split()[0], "platform": engine.platform_text()}, "engines": engines,
        "inputs": {"compileDb": {"path": workspace.relative(cwd, db_path), "sha256": hashlib.sha256(data).hexdigest(), "entries": len(entries)},
                   "project": workspace.relative(cwd, project), "include": includes, "exclude": excludes,
                   **({"suppressions": suppressions_info} if suppressions_info else {}), **({"baseline": baseline_info} if baseline_info else {}),
                   **({"projectConfig": config_info} if config_info else {})},
        "configuration": {"label": args.label, "engine": args.engine, "profile": args.profile, "checks": args.checks, "enabledChecks": enabled, "defines": [],
                          "undefines": args.undefine, "includeDirs": [workspace.relative(cwd, d) for d in include_dirs], "queryDriver": globs,
                          "drivers": [], "jobs": args.jobs, "unitTimeout": args.unit_timeout, "maxUnits": args.max_units,
                          "headerFilter": header, "externalIncludeRoots": compdb.external_roots(units, project)},
        "units": [], "summary": {}, "findings": [], "sources": [], "files": {"sarif": "results.sarif", "report": "report.md"},
        "limits": {"findings": findings.FINDINGS_LIMIT, "notes": findings.NOTES_LIMIT}, "findingsTruncated": False,
    }
    try:
        return _analyze_units(cwd, project, folder, args, manifest, units, entries, enabled, engine_argv, checks, header, options, include_dirs, globs,
                              db_path, rules, baseline, cppcheck_argv)
    except Exception as error:  # noqa: BLE001 - the run folder must end with a manifest that says what happened
        manifest["state"], manifest["verdict"], manifest["finishedAt"] = "error", "not-evaluated", _stamp()
        manifest["error"] = (str(error) if isinstance(error, (OSError, Refused)) else f"{type(error).__name__}: {error}")[:600]
        try:
            _write_json(folder / "manifest.json", manifest)
            (folder / "report.md").write_text(report.run_markdown(manifest), encoding="utf-8", newline="\n")
        except OSError:
            pass
        _emit({"format": FORMAT, "kind": "vera-static-analysis-error", "operation": "analyze", "runId": run_id, "folder": workspace.relative(cwd, folder),
               "errors": [Problem("run", manifest["error"]).json()]})
        return 3


def _analyze_units(cwd: Path, project: Path, folder: Path, args: argparse.Namespace, manifest: dict[str, Any], units: list[compdb.Unit],
                   entries: list[Any], enabled: list[str], engine_argv: list[str], checks: str, header: str, options: list[tuple[str, str]],
                   include_dirs: list[Path], globs: list[str], db_path: Path, rules: list[dict[str, Any]], baseline: dict[str, Any] | None,
                   cppcheck_argv: list[str]) -> int:
    (folder / "units").mkdir()
    config = folder / "clang-tidy.yaml"
    config.write_text(engine.config_text(checks, header, options), encoding="utf-8", newline="\n")
    drivers = driver.Drivers(globs, [Path(os.path.realpath(project)), Path(os.path.realpath(db_path.parent))])
    queue: list[compdb.Unit] = []
    for u in units:
        if u.in_scope and not u.status:
            if len(queue) >= args.max_units:
                u.status, u.reason = "limit", "max-units"
                continue
            # The run's own defines and include folders come after the database's, then the toolchain's headers.
            u.kept += [f"-D{d}" for d in args.define] + [f"-U{d}" for d in args.undefine]
            for d in include_dirs:
                u.kept += ["-I", str(d)]
            u.defines += args.define
            drivers.apply(u)
            u.status = "pending"
            queue.append(u)
            (folder / "units" / f"{u.id}.args.json").write_text(json.dumps(u.kept, indent=1) + "\n", encoding="utf-8", newline="\n")
    queued = {u.id for u in queue}
    manifest["configuration"]["defines"] = sorted({d for u in units if u.in_scope for d in u.defines})
    manifest["configuration"]["drivers"] = drivers.records
    collector = findings.Collector(project)
    results: dict[str, dict[str, Any]] = {}

    def snapshot(final: bool) -> list[dict[str, Any]]:
        listed = collector.findings()
        findings.suppress(listed, rules)
        if final and baseline is not None:
            analyzed_files = {u.shown for u in units if u.status == "analyzed"}
            if queued and all(u.status == "analyzed" for u in units if u.id in queued):
                analyzed_files.add("*")
            enabled_set = set(manifest["configuration"]["enabledChecks"])
            if any(e["name"] == "cppcheck" for e in manifest.get("engines") or []):
                enabled_set.add("cppcheck:*")
            manifest["fixed"] = findings.apply_baseline(listed, baseline, analyzed_files, enabled_set)
        unit_docs = [_unit_json(u, results.get(u.id), u.id in queued) for u in units]
        manifest["units"] = unit_docs
        manifest["findings"] = [_public(f) for f in listed]
        manifest["summary"] = _summary(unit_docs, listed, len(entries), collector.outside)
        if final and baseline is not None:
            manifest["summary"]["fixed"] = len(manifest.get("fixed") or [])
        manifest["findingsTruncated"] = collector.truncated
        if not final:
            manifest["verdict"] = "fail" if manifest["summary"]["active"] else "unknown"
        return listed

    def interim() -> None:
        snapshot(False)
        try:
            _write_json(folder / "manifest.json", manifest)
        except OSError:
            pass  # a reader holding the file (Windows) delays this record; the next unit or the end writes it

    snapshot(False)
    _write_json(folder / "manifest.json", manifest)
    last_write = time.monotonic()

    def work(u: compdb.Unit) -> engine.UnitResult:
        assert u.source is not None
        return engine.run_unit(engine_argv, config, folder / "units" / f"{u.id}.export.yaml", folder / "units" / f"{u.id}.log",
                               u.source, u.directory, u.kept, args.unit_timeout)

    pool = concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs)
    try:
        futures = {pool.submit(work, u): u for u in queue} if engine_argv else {}
        for future in concurrent.futures.as_completed(futures):
            u = futures[future]
            outcome = future.result()
            count_before = len(collector.by_key)
            try:
                errors = []
                for e in outcome.errors:
                    item = {k: v for k, v in e.items() if k in ("message", "file", "line", "column")}
                    if e.get("path") is not None:
                        path = Path(str(e["path"]))
                        path = path if path.is_absolute() else Path(u.directory) / path
                        line, column, _ = collector.sources.position(path, int(e.get("offset") or 0))
                        item.update({"file": workspace.relative(project, path), "line": line, "column": column})
                    errors.append(item)
                if outcome.status == "analyzed":
                    for d in outcome.diagnostics:
                        collector.add(d, u.directory, u.shown)
                u.status, u.reason = outcome.status, outcome.reason
            except (AttributeError, TypeError, ValueError, OSError) as error:
                u.status, u.reason = "failed", "engine-output"
                errors = [{"message": f"The engine's output for this unit could not be used: {type(error).__name__}: {error}"[:500]}]
            results[u.id] = {"status": u.status, **({"reason": u.reason} if u.reason else {}), "durationMs": outcome.duration_ms,
                             "findings": len(collector.by_key) - count_before, "nolint": outcome.nolint, "errors": errors,
                             "engines": {"clang-tidy": {"status": u.status, **({"reason": u.reason} if u.reason else {})}}}
            # Every finished unit is on disk before the next one, so a Stop keeps it (runs above 200 units: once a second).
            if len(queue) <= 200 or time.monotonic() - last_write > 1.0 or len(results) == len(queue):
                interim()
                last_write = time.monotonic()
    except BaseException:
        pool.shutdown(wait=False, cancel_futures=True)
        raise
    pool.shutdown(wait=True)
    if cppcheck_argv and queue:
        _run_cppcheck(cppcheck_argv, folder, queue, args, collector, results, manifest)

    listed = snapshot(True)
    candidates = collector.candidates(listed)
    sources: dict[str, str] = {}
    for u in units:
        if u.in_scope and u.source is not None:
            digest = collector.sources.sha256(u.source)
            if digest:
                sources[u.shown] = digest
    for f in listed:
        if f.get("sourceSha256"):
            sources[f["file"]] = f["sourceSha256"]
    manifest["sources"] = [{"file": k, "sha256": v} for k, v in sorted(sources.items())]
    active = sum(1 for f in listed if not f.get("suppressed"))
    manifest["state"], manifest["verdict"] = findings.state_and_verdict(manifest["units"], active)
    manifest["finishedAt"] = _stamp()
    if candidates:
        manifest["files"]["fixes"] = "fixes.json"
        _write_json(folder / "fixes.json", {"format": FORMAT, "kind": "vera-static-analysis-fixes", "runId": manifest["runId"],
                                            "project": workspace.relative(cwd, project), "candidates": candidates})
    _write_json(folder / "results.sarif", sarif.document(manifest, Path(os.path.realpath(project))))
    (folder / "report.md").write_text(report.run_markdown(manifest), encoding="utf-8", newline="\n")
    _write_json(folder / "manifest.json", manifest)
    _print_run(manifest, workspace.relative(cwd, folder))
    return findings.exit_code(manifest["state"], manifest["verdict"])


def _run_cppcheck(argv: list[str], folder: Path, queue: list[compdb.Unit], args: argparse.Namespace, collector: findings.Collector,
                  results: dict[str, dict[str, Any]], manifest: dict[str, Any]) -> None:
    """cppcheck over the queued units; a unit is analysed only when every selected engine analysed it."""
    outcome = cppcheck.run(argv, folder, queue, args.profile, args.jobs, args.unit_timeout)
    by_source = {os.path.normcase(os.path.normpath(str(u.source))): u for u in queue}
    for d in outcome["diagnostics"]:
        target = by_source.get(os.path.normcase(os.path.normpath(d["locations"][0][0])))
        # A finding in a header cppcheck does not tie to one unit: "*" (all units) in the finding's units.
        unit_file = target.shown if target is not None else "*"
        directory = target.directory if target is not None else str(folder)
        before = len(collector.by_key)
        collector.add_located("cppcheck", f"cppcheck:{d['id']}", d["severity"], cppcheck.SEVERITY.get(d["severity"], "low"), d["message"],
                              d["locations"], directory, unit_file, d["cwe"])
        if target is not None and len(collector.by_key) > before:
            entry = results.setdefault(target.id, {"status": "pending", "findings": 0, "nolint": 0, "errors": [], "engines": {}})
            entry["findings"] = entry.get("findings", 0) + 1
    for u in queue:
        mine = outcome["units"].get(u.id, {"status": "failed", "reason": "engine-output"})
        entry = results.setdefault(u.id, {"status": "pending", "findings": 0, "nolint": 0, "errors": [], "engines": {}})
        entry["engines"]["cppcheck"] = {k: v for k, v in mine.items() if k in ("status", "reason")}
        entry["errors"] = [*entry.get("errors", []), *mine.get("errors", [])][:20]
        statuses = [e["status"] for e in entry["engines"].values()]
        if all(s == "analyzed" for s in statuses):
            u.status, u.reason = "analyzed", ""
        else:
            failing = next(e for e in entry["engines"].values() if e["status"] != "analyzed")
            u.status, u.reason = ("timeout" if "timeout" in statuses else "failed"), failing.get("reason", "")
        entry["status"] = u.status
        if u.reason:
            entry["reason"] = u.reason
        else:
            entry.pop("reason", None)
    manifest["configuration"]["enabledChecks"] = [*manifest["configuration"]["enabledChecks"], *[f"cppcheck:{c}" for c in outcome["checkers"]]]
    manifest["configuration"]["cppcheck"] = {"platform": outcome["platform"], "platformMismatch": outcome["platformMismatch"],
                                             "classes": cppcheck.CLASSES[args.profile], "project": "cppcheck-project.json",
                                             "notes": outcome["notes"]}


def _print_run(m: dict[str, Any], folder: str) -> None:
    not_analysed = [{"id": u["id"], "file": u["file"], "status": u["status"], "reason": u.get("reason"),
                     "error": ((u.get("errors") or [{}])[0].get("message") or "")[:200]} for u in m["units"] if u["status"] not in ("analyzed", "skipped")]
    top = [{"check": f["check"], "at": f"{f['file']}:{f['line']}:{f['column']}", "severity": f["severity"], "message": f["message"][:160],
            "fingerprint": f["fingerprint"][:12], **({"baseline": f["baseline"]} if f.get("baseline") else {}),
            **({"suppressed": True} if f.get("suppressed") else {}), **({"fix": True} if f.get("fix") else {})}
           for f in sorted(m["findings"], key=lambda f: ({"high": 0, "medium": 1, "low": 2}.get(f["severity"], 3), f["file"], f["line"]))]
    _emit({"format": FORMAT, "kind": "vera-static-analysis-summary", "runId": m["runId"], "folder": folder, "state": m["state"], "verdict": m["verdict"],
           "engine": m["engine"]["version"], "profile": m["configuration"]["profile"], "summary": m["summary"],
           "fixed": [f"{f['check']} {f['file']}:{f['line']}" for f in m.get("fixed") or []][:20],
           "notAnalysed": not_analysed[:UNIT_LIST], "findings": top[:FINDING_LIST],
           "files": {k: f"{folder}/{v}" for k, v in m["files"].items()}}, ("findings", "notAnalysed", "fixed"))


def _fixes(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    folder = _run_folder(cwd, spelled, args.results_dir, args.run)
    manifest = _manifest(folder)
    path = folder / "fixes.json"
    candidates: list[dict[str, Any]] = []
    if path.is_file():
        try:
            candidates = json.loads(path.read_text(encoding="utf-8")).get("candidates") or []
        except (OSError, json.JSONDecodeError) as error:
            raise refuse("run", f"fixes.json cannot be read: {type(error).__name__}.") from error
    if args.finding:
        candidates = [c for c in candidates if str(c.get("fingerprint", "")).startswith(args.finding)]
        if len(args.finding) < 8 or not candidates:
            raise refuse("finding", "--finding takes a fingerprint (or its first 8+ characters) of a candidate in this run.")
    project = workspace.confined(cwd, manifest["inputs"]["project"], "the run's project", spelled)
    out = []
    for c in candidates:
        file = project / c["file"]
        try:
            current = hashlib.sha256(file.read_bytes()).hexdigest()
        except OSError:
            current = None
        status = "ready" if current == c["baseSha256"] else "conflict"
        out.append({**c, "status": status, "currentSha256": current, "path": workspace.relative(cwd, file)})
    for i, a in enumerate(out):
        for b in out[i + 1:]:
            if a["file"] == b["file"] and a["status"] == "ready" and any(
                    ea["startLine"] <= eb["endLine"] and eb["startLine"] <= ea["endLine"] for ea in a["edits"] for eb in b["edits"]):
                a["status"] = b["status"] = "overlap"
    _emit({"format": FORMAT, "kind": "vera-static-analysis-fix-candidates", "runId": manifest.get("runId"), "candidates": out,
           "note": "The helper never writes a source. Apply a ready candidate with the edit tool: oldText -> newText."}, ("candidates",))
    return 0 if all(c["status"] == "ready" for c in out) else 3


def _compare(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str, started: datetime) -> int:
    base = _manifest(_run_folder(cwd, spelled, args.results_dir, args.base))
    head = _manifest(_run_folder(cwd, spelled, args.results_dir, args.head))
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)
    brief = lambda f: {k: f.get(k) for k in ("fingerprint", "check", "file", "line", "message", "severity")}  # noqa: E731
    b_active = {f["fingerprint"]: f for f in base["findings"] if not f.get("suppressed")}
    h_active = {f["fingerprint"]: f for f in head["findings"] if not f.get("suppressed")}
    h_all = {f["fingerprint"] for f in head["findings"]}
    b_units = {u["file"]: u["status"] for u in base["units"]}
    h_units = {u["file"]: u["status"] for u in head["units"]}
    changed = [{"file": f, "base": b_units.get(f, "absent"), "head": h_units.get(f, "absent")} for f in sorted(set(b_units) | set(h_units))
               if b_units.get(f) != h_units.get(f)]
    newly_failed = [u for u in changed if u["head"] in ("failed", "timeout", "unsupported", "limit") and u["base"] == "analyzed"]
    b_checks, h_checks = set(base["configuration"]["enabledChecks"]), set(head["configuration"]["enabledChecks"])
    analysed = {u["file"] for u in head["units"] if u["status"] == "analyzed"}

    def gone(f: dict[str, Any]) -> bool:
        """Absent from head while head analysed every unit that saw it with the check still enabled."""
        check = str(f.get("check") or "")
        units_seen = f.get("units") or []
        head_ran = h_checks | ({"cppcheck:*"} if any(e.get("name") == "cppcheck" for e in head.get("engines") or []) else set())
        every = "*" in units_seen and all(u["status"] in ("analyzed", "skipped") for u in head["units"])
        return bool(units_seen) and all(u in analysed or (u == "*" and every) for u in units_seen) and findings.check_enabled(check, head_ran)
    b_def, h_def = set(base["configuration"].get("defines") or []), set(head["configuration"].get("defines") or [])
    warnings = []
    for name, m in (("base", base), ("head", head)):
        if m["state"] != "completed":
            warnings.append(f"The {name} run is {m['state']}: findings of units it did not analyse are unknown.")
    engines_of = lambda m: [(e.get("name"), e.get("version")) for e in m.get("engines") or [m["engine"]]]  # noqa: E731
    if engines_of(base) != engines_of(head):
        warnings.append("The engines or their versions differ: a finding may appear or vanish because of the engine.")
    if b_checks != h_checks:
        warnings.append("The enabled checks differ: a finding of a removed check is not fixed.")
    document = {
        "format": FORMAT, "kind": "vera-static-analysis-comparison", "runId": run_id, "createdAt": _stamp(started),
        "base": {"runId": base["runId"], "state": base["state"], "verdict": base["verdict"]},
        "head": {"runId": head["runId"], "state": head["state"], "verdict": head["verdict"]},
        "findings": {"new": [brief(f) for k, f in h_active.items() if k not in b_active],
                     "fixed": [brief(f) for k, f in b_active.items() if k not in h_all and gone(f)],
                     "unknown": [brief(f) for k, f in b_active.items() if k not in h_all and not gone(f)],
                     "unchanged": [brief(f) for k, f in h_active.items() if k in b_active],
                     "suppressed": [brief(f) for f in head["findings"] if f.get("suppressed")]},
        "differences": {"engine": {"base": base["engine"]["version"], "head": head["engine"]["version"]},
                        "profile": {"base": base["configuration"]["profile"], "head": head["configuration"]["profile"]},
                        "checks": {"added": sorted(h_checks - b_checks), "removed": sorted(b_checks - h_checks)},
                        "defines": {"added": sorted(h_def - b_def), "removed": sorted(b_def - h_def)}, "units": changed},
        "warnings": warnings,
    }
    _write_json(folder / "comparison.json", document)
    (folder / "comparison.md").write_text(report.comparison_markdown(document), encoding="utf-8", newline="\n")
    _emit({"format": FORMAT, "kind": "vera-static-analysis-comparison-summary", "runId": run_id, "folder": workspace.relative(cwd, folder),
           "new": len(document["findings"]["new"]), "fixed": len(document["findings"]["fixed"]), "unknown": len(document["findings"]["unknown"]), "unchanged": len(document["findings"]["unchanged"]),
           "newlyFailedUnits": len(newly_failed), "warnings": warnings, "differences": {k: v for k, v in document["differences"].items() if k != "units"}})
    if base["state"] != "completed" or head["state"] != "completed":
        return 3
    return 1 if document["findings"]["new"] or newly_failed else 0


def _report(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    folder = _run_folder(cwd, spelled, args.results_dir, args.run)
    manifest = _manifest(folder)
    if manifest.get("state") == "interrupted":
        manifest["verdict"] = "fail" if manifest.get("summary", {}).get("active") else "unknown"
    (folder / "report.md").write_text(report.run_markdown(manifest), encoding="utf-8", newline="\n")
    _print_run(manifest, workspace.relative(cwd, folder))
    return findings.exit_code(manifest["state"], manifest["verdict"])


def main(argv: list[str]) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")  # type: ignore[union-attr]
    args = _parser().parse_args(argv)
    started = datetime.now(timezone.utc)
    operation: str = args.operation
    run_id: str = getattr(args, "run_id", None) or f"{started.strftime('%Y%m%dT%H%M%SZ')}-{operation}-{secrets.token_hex(2)}"
    spelled = workspace.entered_directory()
    cwd = Path(os.path.realpath(spelled))
    try:
        if operation == "inspect":
            return _inspect(cwd, spelled, args)
        if operation == "checks":
            return _checks(cwd, spelled, args)
        if operation == "analyze":
            return _analyze(cwd, spelled, args, run_id, started)
        if operation == "fixes":
            return _fixes(cwd, spelled, args)
        if operation == "compare":
            return _compare(cwd, spelled, args, run_id, started)
        return _report(cwd, spelled, args)
    except workspace.PathRefused as error:
        _emit({"format": FORMAT, "kind": "vera-static-analysis-error", "operation": operation, "errors": [Problem("path", str(error)).json()]})
        return 2
    except Refused as error:
        _emit({"format": FORMAT, "kind": "vera-static-analysis-error", "operation": operation, "errors": [p.json() for p in error.problems[:20]]})
        return 2
    except OSError as error:
        _emit({"format": FORMAT, "kind": "vera-static-analysis-error", "operation": operation,
               "errors": [Problem("output", f"The run could not be written: {error.strerror or error}.").json()]})
        return 3
