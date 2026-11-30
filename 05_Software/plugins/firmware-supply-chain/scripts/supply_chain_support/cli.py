"""Command line of supply-chain (spec REQ-DATA-fdc4b47f): inspect, generate, validate, db-status, db-update, db-import,
scan, compare, report."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import FORMAT, TOOL, VERSION, report, sbom, scan, tools, workspace
from .errors import Problem, Refused, refuse

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "firmware-quality-results"
_TEXT = re.compile(r"[ -~]{1,100}")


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
    parser = argparse.ArgumentParser(prog=TOOL, description="SBOMs and offline vulnerability scans with the pinned Syft and Grype.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    commands = parser.add_subparsers(dest="operation", metavar="operation", required=True)
    helps = {"inspect": "list the manifests, locks and binaries a source holds; runs nothing",
             "generate": "write a CycloneDX and an SPDX SBOM of a source into a new run folder",
             "validate": "check an SBOM's structure", "db-status": "show the vulnerability database's identity and age",
             "db-update": "download the current vulnerability database (network)", "db-import": "import a vulnerability database archive",
             "scan": "match an SBOM against the vulnerability database, offline", "compare": "compare two SBOMs",
             "report": "rewrite a run's report.md"}
    for name, text in helps.items():
        c = commands.add_parser(name, help=text, description=text, allow_abbrev=False)
        if name in ("inspect", "generate"):
            c.add_argument("--source", action=_Once, required=True, metavar="DIR|FILE")
            c.add_argument("--exclude", action="append", default=[], metavar="GLOB")
        if name == "generate":
            c.add_argument("--name", action=_Once, metavar="TEXT")
            c.add_argument("--version", dest="source_version", action=_Once, metavar="TEXT")
        if name == "validate":
            c.add_argument("--sbom", action=_Once, required=True, metavar="FILE|RUN")
        if name in ("db-status", "db-update", "db-import", "scan"):
            c.add_argument("--db-dir", action=_Once, metavar="DIR")
        if name == "db-import":
            c.add_argument("--archive", action=_Once, required=True, metavar="FILE")
        if name == "scan":
            c.add_argument("--sbom", action=_Once, required=True, metavar="FILE|RUN")
            c.add_argument("--max-db-age", action=_Once, type=_bounded(1, 365), default=7)
            c.add_argument("--fail-on", action=_Once, choices=["low", "medium", "high", "critical"], default="high")
        if name in ("generate", "scan", "db-update", "db-import"):
            c.add_argument("--timeout", action=_Once, type=_bounded(5, 7200), default=900)
        if name == "compare":
            c.add_argument("--base", action=_Once, required=True, metavar="FILE|RUN")
            c.add_argument("--head", action=_Once, required=True, metavar="FILE|RUN")
        if name == "report":
            c.add_argument("--run", action=_Once, required=True, metavar="RUN")
        if name in ("generate", "scan", "compare", "report", "validate"):
            c.add_argument("--results-dir", action=_Once, default=DEFAULT_RESULTS, metavar="DIR")
        if name in ("generate", "scan", "compare"):
            c.add_argument("--run-id", action=_Once, type=_run_id, metavar="ID")
    return parser


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _emit(document: dict[str, Any], shrink: tuple[str, ...] = ()) -> None:
    text = json.dumps(document, ensure_ascii=False)
    for key in shrink:
        while len(text) > OUTPUT_LIMIT and isinstance(document.get(key), list) and document[key]:
            document[key] = document[key][: len(document[key]) // 2]
            document[f"{key}Truncated"] = True
            text = json.dumps(document, ensure_ascii=False)
    if len(text) > OUTPUT_LIMIT * 4:
        text = json.dumps({k: v for k, v in document.items() if not isinstance(v, (list, dict))} | {"outputTruncated": True}, ensure_ascii=False)
    print(text)


def _write_json(path: Path, document: Any) -> None:
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(document, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    os.replace(temporary, path)


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _source(cwd: Path, spelled: Path, raw: str) -> Path:
    path = workspace.confined(cwd, raw, "--source", spelled)
    if not path.exists():
        raise refuse("source", f"--source '{raw[:120]}' does not exist.")
    return path


def _globs(values: list[str]) -> list[str]:
    for value in values:
        if not value or len(value) > 512 or not workspace.control_free(value) or ".." in value.split("/"):
            raise refuse("glob", "--exclude takes a relative glob of 1-512 characters without control characters or '..'.")
    return values


def _new_folder(cwd: Path, spelled: Path, results: str, run_id: str) -> Path:
    base = workspace.results_directory(cwd, results, spelled)
    base.mkdir(parents=True, exist_ok=True)
    folder = base / run_id
    try:
        folder.mkdir()
    except FileExistsError as error:
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.") from error
    return folder


def _check_run_id(cwd: Path, spelled: Path, results: str, run_id: str) -> None:
    if (workspace.results_directory(cwd, results, spelled) / run_id).exists():
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.")


def _sbom_file(cwd: Path, spelled: Path, results: str, ref: str, option: str) -> Path:
    base = workspace.results_directory(cwd, results, spelled)
    if workspace.valid_run_id(ref) and (base / ref / "sbom.cdx.json").is_file():
        return base / ref / "sbom.cdx.json"
    path = workspace.confined(cwd, ref, option, spelled)
    if path.is_dir() and (path / "sbom.cdx.json").is_file():
        return path / "sbom.cdx.json"
    if not path.is_file():
        raise refuse("sbom", f"{option} '{ref[:120]}' is neither an SBOM file nor a run with sbom.cdx.json.")
    return path


def _db(cwd: Path, spelled: Path, raw: str | None) -> Path:
    resolved = workspace.confined(cwd, raw, "--db-dir", spelled) if raw else None
    return tools.db_home(raw, resolved)


def _inspect(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    source = _source(cwd, spelled, args.source)
    found = sbom.walk(source, _globs(args.exclude), workspace.results_directory(cwd, DEFAULT_RESULTS, spelled))
    _emit({"format": FORMAT, "kind": "vera-supply-chain-inspection", "source": workspace.relative(cwd, source), **found},
          ("binaries", "archives", "notInventoried"))
    return 0


def _generate(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    source = _source(cwd, spelled, args.source)
    excludes = _globs(args.exclude)
    for value, option in ((args.name, "--name"), (args.source_version, "--version")):
        if value is not None and not _TEXT.fullmatch(value):
            raise refuse("text", f"{option} takes 1-100 printable ASCII characters.")
    _check_run_id(cwd, spelled, args.results_dir, run_id)
    syft = tools.locate("syft")
    with tempfile.TemporaryDirectory(prefix="vera-sc-") as scratch:
        syft_version = tools.version(syft, Path(scratch), tools.environment(None))
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)
    results = workspace.results_directory(cwd, args.results_dir, spelled)
    found = sbom.walk(source, excludes, results)
    kind_ = "dir" if source.is_dir() else "file"
    manifest: dict[str, Any] = {
        "format": FORMAT, "kind": "vera-supply-chain-run", "operation": "generate", "runId": run_id, "createdAt": _stamp(), "finishedAt": None,
        "state": "interrupted", "tools": {"syft": syft_version, "helper": VERSION, "python": sys.version.split()[0], "platform": sys.platform},
        "source": {"path": workspace.relative(cwd, source), "type": kind_, "files": found["files"],
                   **({"sha256": _sha256(source)} if kind_ == "file" else {})},
        "outputs": {}, "components": [], "coverage": {}, "toolWarnings": [], "files": {"report": "report.md"},
        "warnings": [] if syft_version == tools.PINNED["syft"] else [f"Syft {syft_version} is not the pinned {tools.PINNED['syft']}."],
    }
    _write_json(folder / "manifest.json", manifest)
    try:
        return _generate_run(cwd, args, run_id, source, kind_, excludes, results, found, syft, syft_version, folder, manifest)
    except Exception as error:  # noqa: BLE001 - the run folder ends with a manifest that says what happened
        return _failed(folder, manifest, run_id, error, report.generate_markdown)


def _failed(folder: Path, record: dict[str, Any], run_id: str, error: Exception, render: Any) -> int:
    record.update({"state": "error", "verdict": "not-evaluated" if "verdict" in record else None, "finishedAt": _stamp(),
                   "error": (str(error) if isinstance(error, (OSError, Refused)) else f"{type(error).__name__}: {error}")[:600]})
    record = {k: v for k, v in record.items() if v is not None}
    try:
        _write_json(folder / "manifest.json", record)
        (folder / "report.md").write_text(render(record), encoding="utf-8", newline="\n")
    except Exception:  # noqa: BLE001 - the error document below still reaches the caller
        pass
    _emit({"format": FORMAT, "kind": "vera-supply-chain-summary", "runId": run_id, "state": "error", "error": record["error"]})
    return 3


def _generate_run(cwd: Path, args: argparse.Namespace, run_id: str, source: Path, kind_: str, excludes: list[str], results: Path,
                  found: dict[str, Any], syft: list[str], syft_version: str, folder: Path, manifest: dict[str, Any]) -> int:
    log = folder / "syft.log"
    raw_cdx, raw_spdx = folder / "syft.cdx.json", folder / "syft.spdx.json"
    argv = [*syft, "scan", f"{kind_}:{source}", "-c", str(tools.config_file(folder, "syft")),
            "-o", f"syft-json={folder / 'syft.json'}", "-o", f"cyclonedx-json={raw_cdx}", "-o", f"spdx-json={raw_spdx}"]
    if args.name:
        argv += ["--source-name", args.name]
    if args.source_version:
        argv += ["--source-version", args.source_version]
    for pattern in excludes:
        argv += ["--exclude", pattern if pattern.startswith(("./", "**")) else f"./{pattern}"]
    if source.is_dir() and workspace.inside(source, results):
        argv += ["--exclude", f"./{workspace.relative(source, results)}/**"]
    try:
        code = tools.run(argv, folder, tools.environment(None), args.timeout, log)
    except subprocess.TimeoutExpired:
        code = None
    warnings = [line.strip() for line in tools.tail(log).splitlines() if re.search(r"\b(WARN|ERROR)\b", line)][:30]
    manifest["toolWarnings"] = warnings
    if code != 0 or not raw_cdx.is_file() or not raw_spdx.is_file():
        manifest["state"], manifest["finishedAt"] = "error", _stamp()
        manifest["error"] = f"Syft timed out after {args.timeout} s." if code is None else f"Syft exited with {code}: {tools.tail(log).strip()[-400:]}"
        _write_json(folder / "manifest.json", manifest)
        (folder / "report.md").write_text(report.generate_markdown(manifest), encoding="utf-8", newline="\n")
        _emit({"format": FORMAT, "kind": "vera-supply-chain-summary", "runId": run_id, "state": "error", "error": manifest["error"]})
        return 3
    esp, esp_errors = sbom.esp_components(source, found["espIdfLocks"])
    cdx = sbom.load(raw_cdx)
    spdx = sbom.load(raw_spdx)
    sbom.enrich_cyclonedx(cdx, esp)
    sbom.enrich_spdx(spdx, esp)
    _write_json(folder / "sbom.cdx.json", cdx)
    _write_json(folder / "sbom.spdx.json", spdx)
    raw_cdx.unlink()
    raw_spdx.unlink()
    syft_doc = sbom.load(folder / "syft.json")
    components = []
    ecosystems: dict[str, int] = {}
    for a in syft_doc.get("artifacts") or []:
        if not isinstance(a, dict):
            continue
        components.append({"name": a.get("name"), "version": a.get("version") or None, "type": a.get("type"), "purl": a.get("purl") or None,
                           "cpes": [c.get("cpe") for c in a.get("cpes") or [] if isinstance(c, dict)][:3],
                           "licenses": sorted({str(x.get("value")) for x in a.get("licenses") or [] if isinstance(x, dict) and x.get("value")}),
                           "foundBy": a.get("foundBy"), "locations": [x.get("path") for x in a.get("locations") or [] if isinstance(x, dict)][:5]})
        ecosystems[str(a.get("type"))] = ecosystems.get(str(a.get("type")), 0) + 1
    for c in esp:
        components.append({"name": c["name"], "version": c["version"], "type": "esp-idf-component", "purl": c["purl"], "cpes": [c["cpe"]] if c["cpe"] else [],
                           "licenses": [], "foundBy": "vera-esp-idf-dependencies-lock", "locations": [c["location"]], "sha256": c["sha256"],
                           "source": c["registry"] or c["git"]})
        ecosystems["esp-idf-component"] = ecosystems.get("esp-idf-component", 0) + 1
    used = (((syft_doc.get("descriptor") or {}).get("configuration") or {}).get("catalogers") or {}).get("used") or []
    manifest["components"] = components
    manifest["coverage"] = {"catalogersUsed": [*used, *(["vera-esp-idf-dependencies-lock"] if found["espIdfLocks"] else [])],
                            "catalogersWithComponents": sorted({str(c["foundBy"]) for c in components}), "ecosystems": ecosystems,
                            "componentsWithoutVersion": sum(1 for c in components if not c["version"]), "notInventoried": found["notInventoried"],
                            "binaries": found["binaries"], "errors": esp_errors, "filesSeen": found["files"], "filesTruncated": found["truncated"]}
    manifest["outputs"] = {"cyclonedx": {"file": "sbom.cdx.json", "sha256": _sha256(folder / "sbom.cdx.json"), "specVersion": cdx.get("specVersion")},
                           "spdx": {"file": "sbom.spdx.json", "sha256": _sha256(folder / "sbom.spdx.json"), "spdxVersion": spdx.get("spdxVersion")},
                           "syft": {"file": "syft.json", "sha256": _sha256(folder / "syft.json")}}
    manifest["files"].update({"cyclonedx": "sbom.cdx.json", "spdx": "sbom.spdx.json", "syft": "syft.json", "log": "syft.log"})
    manifest["state"], manifest["finishedAt"] = "completed", _stamp()
    _write_json(folder / "manifest.json", manifest)
    (folder / "report.md").write_text(report.generate_markdown(manifest), encoding="utf-8", newline="\n")
    _emit({"format": FORMAT, "kind": "vera-supply-chain-summary", "runId": run_id, "folder": workspace.relative(cwd, folder), "state": "completed",
           "syft": syft_version, "components": [f"{c['name']} {c['version']} ({c['foundBy']})" for c in components],
           "ecosystems": ecosystems, "notInventoried": [x["path"] for x in found["notInventoried"]], "binariesWithoutMetadata": [x["path"] for x in found["binaries"]],
           "errors": esp_errors, "toolWarnings": warnings[:5], "files": {k: f"{workspace.relative(cwd, folder)}/{v}" for k, v in manifest["files"].items()}},
          ("components", "binariesWithoutMetadata"))
    return 0


def _validate(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    path = _sbom_file(cwd, spelled, args.results_dir, args.sbom, "--sbom")
    document = sbom.load(path)
    result = sbom.validate(document)
    _emit({"format": FORMAT, "kind": "vera-supply-chain-validation", "sbom": workspace.relative(cwd, path), "sha256": _sha256(path), **result})
    if result["format"] == "unknown":
        return 2
    return 0 if result["valid"] else 1


def _db_status(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    home = _db(cwd, spelled, args.db_dir)
    grype = tools.locate("grype")
    with tempfile.TemporaryDirectory(prefix="vera-sc-") as scratch:
        state = scan.status(grype, Path(scratch), tools.environment(home))
    _emit({"format": FORMAT, "kind": "vera-supply-chain-database", "dbDir": str(home), **state})
    return 0


def _db_change(cwd: Path, spelled: Path, args: argparse.Namespace, operation: str) -> int:
    home = _db(cwd, spelled, args.db_dir)
    grype = tools.locate("grype")
    archive = workspace.regular_file(cwd, args.archive, "--archive", spelled) if operation == "db-import" else None
    home.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="vera-sc-") as scratch:
        folder = Path(scratch)
        env = tools.environment(home, online=operation == "db-update")
        argv = [*grype, "db", "update"] if archive is None else [*grype, "db", "import", str(archive)]
        log = folder / "grype.log"
        try:
            code = tools.run([*argv, "-c", str(tools.config_file(folder, "grype"))], folder, env, args.timeout, log)
        except subprocess.TimeoutExpired:
            code = None
        text = tools.tail(log).strip()[-400:]
        state = scan.status(grype, folder, tools.environment(home))
    _emit({"format": FORMAT, "kind": "vera-supply-chain-database", "operation": operation, "dbDir": str(home), "exitCode": code,
           **({"error": text or "timed out"} if code != 0 else {}), **state})
    return 0 if code == 0 and state.get("present") and state.get("valid") else 3


def _scan(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    path = _sbom_file(cwd, spelled, args.results_dir, args.sbom, "--sbom")
    document = sbom.load(path)
    form, spec_version = sbom.kind(document)
    if form == "unknown":
        raise refuse("sbom", "The SBOM is neither CycloneDX nor SPDX JSON.")
    home = _db(cwd, spelled, args.db_dir)
    _check_run_id(cwd, spelled, args.results_dir, run_id)
    grype = tools.locate("grype")
    with tempfile.TemporaryDirectory(prefix="vera-sc-") as scratch:
        env = tools.environment(home)
        grype_version = tools.version(grype, Path(scratch), env)
        database = scan.status(grype, Path(scratch), env)
    if not database.get("present") or not database.get("valid"):
        raise refuse("db-missing", f"No valid vulnerability database in {home}: {database.get('error', 'invalid')}. Run db-update (network) or db-import.")
    stale = database.get("ageDays") is None or database["ageDays"] > args.max_db_age
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)
    copy = folder / ("input.cdx.json" if form == "cyclonedx" else "input.spdx.json")
    shutil.copyfile(path, copy)
    record: dict[str, Any] = {"format": FORMAT, "kind": "vera-supply-chain-run", "operation": "scan", "runId": run_id, "createdAt": _stamp(),
                              "state": "interrupted", "verdict": "unknown", "files": {"scan": "scan.json", "grype": "grype.json", "report": "report.md"}}
    _write_json(folder / "manifest.json", record)
    try:
        return _scan_run(cwd, args, run_id, path, document, form, spec_version, home, env, grype, grype_version, database, stale, folder, copy, record)
    except Exception as error:  # noqa: BLE001 - the run folder ends with a manifest that says what happened
        return _failed(folder, record, run_id, error, lambda r: f"# Vulnerability scan {run_id}\n\n- State: **error**\n- {r.get('error')}\n")


def _scan_run(cwd: Path, args: argparse.Namespace, run_id: str, path: Path, document: dict[str, Any], form: str, spec_version: str, home: Path,
              env: dict[str, str], grype: list[str], grype_version: str, database: dict[str, Any], stale: bool, folder: Path, copy: Path,
              record: dict[str, Any]) -> int:
    log = folder / "grype.log"
    argv = [*grype, f"sbom:{copy}", "-o", "json", "--file", str(folder / "grype.json"), "-c", str(tools.config_file(folder, "grype"))]
    try:
        code = tools.run(argv, folder, env, args.timeout, log)
    except subprocess.TimeoutExpired:
        code = None
    items = sbom.components(document)
    result: dict[str, Any] = {
        "format": FORMAT, "kind": "vera-supply-chain-scan", "runId": run_id, "createdAt": record["createdAt"], "failOn": args.fail_on,
        "sbom": {"file": workspace.relative(cwd, path), "sha256": _sha256(path), "format": form, "specVersion": spec_version},
        "database": {"schemaVersion": database.get("schemaVersion"), "built": database.get("built"), "checksum": database.get("checksum"),
                     "ageDays": database.get("ageDays"), "stale": stale, "maxAgeDays": args.max_db_age, "dbDir": str(home)},
        "tools": {"grype": grype_version, "helper": VERSION},
        "warnings": [] if grype_version == tools.PINNED["grype"] else [f"Grype {grype_version} is not the pinned {tools.PINNED['grype']}."],
        "notMatchable": [{"name": c["name"], "version": c["version"]} for c in items if not c["purl"] and not c["cpes"]],
    }
    if code != 0 or not (folder / "grype.json").is_file():
        result.update({"state": "error", "verdict": "not-evaluated", "matches": [],
                       "error": f"Grype timed out after {args.timeout} s." if code is None else f"Grype exited with {code}: {tools.tail(log).strip()[-400:]}"})
    else:
        found = scan.matches(sbom.load(folder / "grype.json"))
        result.update({"state": "completed", "verdict": scan.verdict(found, args.fail_on, stale), "matches": found})
    result["summary"] = scan.summary(result["matches"], len(items), len(result["notMatchable"]))
    _write_json(folder / "scan.json", result)
    (folder / "report.md").write_text(report.scan_markdown(result), encoding="utf-8", newline="\n")
    record.update({"state": result["state"], "verdict": result["verdict"], "finishedAt": _stamp()})
    _write_json(folder / "manifest.json", record)
    _emit({"format": FORMAT, "kind": "vera-supply-chain-summary", "runId": run_id, "folder": workspace.relative(cwd, folder), "state": result["state"],
           "verdict": result["verdict"], "database": result["database"], "summary": result["summary"], **({"error": result["error"]} if "error" in result else {}),
           "matches": [f"{m['vulnerability']['severity']} {m['vulnerability']['id']} {m['artifact']['name']} {m['artifact']['version']} {m['matchType']}"
                       for m in result["matches"]][:40]}, ("matches",))
    if result["state"] != "completed":
        return 3
    return {"pass": 0, "fail": 1}.get(result["verdict"], 3)


def _compare(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    sides = {}
    for name, ref in (("base", args.base), ("head", args.head)):
        path = _sbom_file(cwd, spelled, args.results_dir, ref, f"--{name}")
        document = sbom.load(path)
        form, version = sbom.kind(document)
        if form == "unknown":
            raise refuse("sbom", f"--{name} is neither CycloneDX nor SPDX JSON.")
        sides[name] = (path, form, version, sbom.grouped(document))
    _check_run_id(cwd, spelled, args.results_dir, run_id)
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)
    base, head = sides["base"][3], sides["head"][3]
    brief = lambda k, c: {"key": k, "name": c["name"], "versions": c["versions"]}  # noqa: E731
    document = {
        "format": FORMAT, "kind": "vera-supply-chain-comparison", "runId": run_id, "createdAt": _stamp(),
        **{n: {"file": workspace.relative(cwd, sides[n][0]), "sha256": _sha256(sides[n][0]), "format": sides[n][1], "specVersion": sides[n][2],
               "components": len(sides[n][3])} for n in ("base", "head")},
        "added": [brief(k, c) for k, c in sorted(head.items()) if k not in base],
        "removed": [brief(k, c) for k, c in sorted(base.items()) if k not in head],
        "versionChanged": [{"key": k, "base": base[k]["versions"], "head": c["versions"]} for k, c in sorted(head.items()) if k in base and base[k]["versions"] != c["versions"]],
        "licenseChanged": [{"key": k, "base": base[k]["licenses"], "head": c["licenses"]} for k, c in sorted(head.items()) if k in base and base[k]["licenses"] != c["licenses"]],
    }
    document["unchanged"] = sum(1 for k, c in head.items() if k in base and base[k]["versions"] == c["versions"] and base[k]["licenses"] == c["licenses"])
    _write_json(folder / "comparison.json", document)
    (folder / "comparison.md").write_text(report.comparison_markdown(document), encoding="utf-8", newline="\n")
    _write_json(folder / "manifest.json", {"format": FORMAT, "kind": "vera-supply-chain-run", "operation": "compare", "runId": run_id, "state": "completed",
                                           "files": {"comparison": "comparison.json", "report": "comparison.md"}})
    _emit({"format": FORMAT, "kind": "vera-supply-chain-comparison-summary", "runId": run_id, "folder": workspace.relative(cwd, folder),
           **{k: document[k] for k in ("added", "removed", "versionChanged", "licenseChanged", "unchanged")}}, ("added", "removed", "licenseChanged"))
    changed = document["added"] or document["removed"] or document["versionChanged"] or document["licenseChanged"]
    return 1 if changed else 0


def _report(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    base = workspace.results_directory(cwd, args.results_dir, spelled)
    folder = base / args.run if workspace.valid_run_id(args.run) and (base / args.run / "manifest.json").is_file() else workspace.confined(cwd, args.run, "--run", spelled)
    try:
        record = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise refuse("run", f"'{args.run[:120]}' is not a supply-chain run folder.") from error
    if record.get("kind") != "vera-supply-chain-run" or record.get("format") != FORMAT:
        raise refuse("run", f"'{args.run[:120]}' is not a format-1 supply-chain run.")
    operation = record.get("operation")
    if operation == "scan" and (folder / "scan.json").is_file():
        result = json.loads((folder / "scan.json").read_text(encoding="utf-8"))
        (folder / "report.md").write_text(report.scan_markdown(result), encoding="utf-8", newline="\n")
    elif operation == "generate":
        (folder / "report.md").write_text(report.generate_markdown(record), encoding="utf-8", newline="\n")
    elif operation == "compare":
        result = json.loads((folder / "comparison.json").read_text(encoding="utf-8"))
        (folder / "comparison.md").write_text(report.comparison_markdown(result), encoding="utf-8", newline="\n")
    state = record.get("state")
    _emit({"format": FORMAT, "kind": "vera-supply-chain-summary", "runId": record.get("runId"), "operation": operation, "state": state,
           "verdict": record.get("verdict"), "folder": workspace.relative(cwd, folder)})
    if state != "completed":
        return 3
    return {"pass": 0, "fail": 1, None: 0}.get(record.get("verdict"), 3)


def main(argv: list[str]) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")  # type: ignore[union-attr]
    args = _parser().parse_args(argv)
    operation: str = args.operation
    run_id: str = getattr(args, "run_id", None) or f"{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}-{operation}-{secrets.token_hex(2)}"
    spelled = workspace.entered_directory()
    cwd = Path(os.path.realpath(spelled))
    try:
        if operation == "inspect":
            return _inspect(cwd, spelled, args)
        if operation == "generate":
            return _generate(cwd, spelled, args, run_id)
        if operation == "validate":
            return _validate(cwd, spelled, args)
        if operation == "db-status":
            return _db_status(cwd, spelled, args)
        if operation in ("db-update", "db-import"):
            return _db_change(cwd, spelled, args, operation)
        if operation == "scan":
            return _scan(cwd, spelled, args, run_id)
        if operation == "compare":
            return _compare(cwd, spelled, args, run_id)
        return _report(cwd, spelled, args)
    except workspace.PathRefused as error:
        _emit({"format": FORMAT, "kind": "vera-supply-chain-error", "operation": operation, "errors": [Problem("path", str(error)).json()]})
        return 2
    except Refused as error:
        _emit({"format": FORMAT, "kind": "vera-supply-chain-error", "operation": operation, "errors": [p.json() for p in error.problems[:20]]})
        return 2
    except OSError as error:
        _emit({"format": FORMAT, "kind": "vera-supply-chain-error", "operation": operation,
               "errors": [Problem("output", f"The run could not be written: {error.strerror or error}.").json()]})
        return 3
    except Exception as error:  # noqa: BLE001 - unexpected input shapes end in an error document, never a traceback
        _emit({"format": FORMAT, "kind": "vera-supply-chain-error", "operation": operation,
               "errors": [Problem("internal", f"{type(error).__name__}: {error}").json()]})
        return 3
