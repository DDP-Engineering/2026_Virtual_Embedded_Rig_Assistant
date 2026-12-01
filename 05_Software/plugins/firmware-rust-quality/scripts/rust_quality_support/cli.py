"""Command line of rust-quality (spec REQ-DATA-47799708): inspect, fetch, clippy, fixes, compare, report, fuzz,
reproduce."""

from __future__ import annotations

import argparse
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

from . import FORMAT, TOOL, VERSION, cargo, clippy, findings, fuzzing, report, workspace
from .errors import Problem, Refused, refuse

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "firmware-quality-results"
CACHE = "rust-target-cache"
WINDOWS = os.name == "nt"
TRIPLE = re.compile(r"[A-Za-z0-9_.-]{1,80}")
NAME = re.compile(r"[A-Za-z0-9_-]{1,64}")
FEATURES = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_+./:-]{0,80}(,[A-Za-z0-9_][A-Za-z0-9_+./:-]{0,80}){0,63}")
CORPUS_FILES = 10_000
CORPUS_BYTES = 256 * 1024 * 1024
INPUT_BYTES = 16 * 1024 * 1024
BUILD_SECONDS = 600
WALL_LIMIT = 3540
FETCH_TIMEOUT = 900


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
    parser = argparse.ArgumentParser(prog=TOOL, description="Quality checks of Rust firmware: clippy on locked projects offline, and cargo-fuzz on Linux.",
                                     allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    commands = parser.add_subparsers(dest="operation", metavar="operation", required=True)
    helps = {"inspect": "read the Cargo project, its lock file, fuzz targets and the toolchain; builds nothing",
             "fetch": "download the locked dependencies into cargo's cache (the only operation that uses the network)",
             "clippy": "run clippy offline on the locked project and write a new run folder",
             "fixes": "list a clippy run's machine-applicable suggestions and whether each still applies",
             "compare": "compare two clippy runs and write a new run folder",
             "report": "rewrite a run's report.md and print its summary",
             "fuzz": "run a cargo-fuzz target within a time and memory budget (Linux)",
             "reproduce": "run a cargo-fuzz target once on one input (Linux)"}
    for name, text in helps.items():
        c = commands.add_parser(name, help=text, description=text, allow_abbrev=False)
        if name in ("inspect", "fetch", "clippy", "fuzz", "reproduce"):
            c.add_argument("--manifest", action=_Once, required=True, metavar="CARGO_TOML|DIR")
        if name == "fetch":
            c.add_argument("--fuzz", action="store_true")
        if name == "clippy":
            c.add_argument("--target", action=_Once, metavar="TRIPLE")
            c.add_argument("--package", action=_Once, metavar="NAME")
            c.add_argument("--features", action=_Once, metavar="A,B")
            c.add_argument("--all-features", action="store_true")
            c.add_argument("--no-default-features", action="store_true")
            c.add_argument("--profile", action=_Once, choices=clippy.PROFILES, default="default")
            c.add_argument("--lint", action="append", default=[], metavar="warn|deny|allow:NAME")
            c.add_argument("--baseline", action=_Once, metavar="RUN")
            c.add_argument("--suppressions", action=_Once, metavar="FILE")
            c.add_argument("--timeout", action=_Once, type=_bounded(10, 3300), default=900)
        if name in ("fuzz", "reproduce"):
            c.add_argument("--target", action=_Once, required=True, metavar="FUZZ_TARGET")
            c.add_argument("--input-timeout", action=_Once, type=_bounded(1, 60), default=10)
            c.add_argument("--rss-mb", action=_Once, type=_bounded(64, 8192), default=2048)
        if name == "fuzz":
            c.add_argument("--seconds", action=_Once, type=_bounded(1, 3000), default=60)
            c.add_argument("--max-len", action=_Once, type=_bounded(1, 1048576), default=4096)
            c.add_argument("--corpus", action=_Once, metavar="DIR")
        if name == "reproduce":
            c.add_argument("--input", action=_Once, required=True, metavar="FILE")
        if name in ("fixes", "report"):
            c.add_argument("--run", action=_Once, required=True, metavar="RUN")
        if name == "fixes":
            c.add_argument("--finding", action=_Once, metavar="FINGERPRINT")
        if name == "compare":
            c.add_argument("--base", action=_Once, required=True, metavar="RUN")
            c.add_argument("--head", action=_Once, required=True, metavar="RUN")
        if name not in ("inspect", "fetch"):
            c.add_argument("--results-dir", action=_Once, default=DEFAULT_RESULTS, metavar="DIR")
        if name in ("clippy", "compare", "fuzz", "reproduce"):
            c.add_argument("--run-id", action=_Once, type=_run_id, metavar="ID")
    return parser


def _stamp(moment: datetime | None = None) -> str:
    return (moment or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")


def _emit(document: dict[str, Any], shrink: tuple[str, ...] = ()) -> None:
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


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _tail(path: Path, size: int = 4000) -> str:
    try:
        with path.open("rb") as handle:
            handle.seek(max(0, path.stat().st_size - size))
            return handle.read().decode("utf-8", errors="replace")
    except OSError:
        return ""


def _new_folder(base: Path, cwd: Path, run_id: str) -> Path:
    base.mkdir(parents=True, exist_ok=True)
    if not workspace.allowed_output(cwd, base):
        raise refuse("results-dir", "--results-dir resolves outside the allowed folders.")
    try:
        (base / run_id).mkdir()
    except FileExistsError as error:
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.") from error
    return base / run_id


def _free(base: Path, run_id: str) -> None:
    if (base / run_id).exists():
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.")


RECORDS = ("manifest.json", "comparison.json", "fuzz.json", "reproduce.json")


def _run_folder(cwd: Path, spelled: Path, results: str, ref: str) -> Path:
    base = workspace.results_directory(cwd, results, spelled)
    if workspace.valid_run_id(ref) and any((base / ref / name).is_file() for name in RECORDS):
        return base / ref
    folder = workspace.confined(cwd, ref, "--run", spelled)
    if not any((folder / name).is_file() for name in RECORDS):
        raise refuse("run", f"'{ref[:120]}' is neither a run id under {results} nor a run folder.")
    return folder


def _clippy_manifest(folder: Path) -> dict[str, Any]:
    try:
        document = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refuse("run", f"{folder.name}/manifest.json cannot be read: {type(error).__name__}.") from error
    if not isinstance(document, dict) or document.get("kind") != "vera-rust-clippy-run" or document.get("format") != FORMAT:
        raise refuse("run", f"{folder.name} is not a format-1 clippy run.")
    shape = {"runId": str, "state": str, "verdict": str, "findings": list, "units": list, "configuration": dict, "tools": dict, "inputs": dict}
    if any(not isinstance(document.get(k), kind) for k, kind in shape.items()) or not isinstance(document["configuration"].get("lintArguments"), list)             or not isinstance(document["inputs"].get("project"), str)             or not all(isinstance(f, dict) and isinstance(f.get("fingerprint"), str) for f in document["findings"])             or not all(isinstance(u, dict) and isinstance(u.get("name"), str) for u in document["units"]):
        raise refuse("run", f"{folder.name}/manifest.json is not a complete clippy run.")
    return document


BUILD_KEYS = ("target", "package", "features", "allFeatures", "noDefaultFeatures")


def _same_build(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Same target, package and features: other ones can compile other code (cfg), so a missing finding is unknown."""
    return all(a.get(k) == b.get(k) for k in BUILD_KEYS)


# ---- inspect and fetch -------------------------------------------------------------------------------------------


def _package_json(cwd: Path, p: dict[str, Any]) -> dict[str, Any]:
    return {**{k: v for k, v in p.items() if k != "folder"}, "folder": workspace.relative(cwd, p["folder"])}


def _inspect(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    project = cargo.load(cwd, spelled, args.manifest)
    problems: list[dict[str, str]] = []
    if project.lock is None:
        try:
            cargo.require_lock(project, cwd)
        except Refused as error:
            problems += [p.json() for p in error.problems]
    fuzz = cargo.fuzz_folder(project)
    toolchain: dict[str, Any] | None = None
    rustup: dict[str, Any] = {"rustup": False}
    # The probes run in a neutral folder: in the project folder its .cargo/config.toml aliases and rust-toolchain file
    # would apply, and an alias can turn `cargo clippy --version` into a build of project code (inspect is safe).
    neutral = Path(tempfile.gettempdir())
    try:
        argv = cargo.locate()
        toolchain = cargo.toolchain(argv, neutral, require_clippy=False)
        rustup = cargo.rustup_facts(argv, neutral)
        if toolchain.get("clippy") is None:
            problems.append(Problem("clippy-missing", "clippy is not installed for this toolchain: run `rustup component add clippy`.").json())
    except Refused as error:
        problems += [p.json() for p in error.problems]
    configured = cargo.configured_target(project)
    pinned = cargo.toolchain_file(project)
    if configured and not pinned and rustup.get("targets") is not None and configured not in rustup["targets"]:
        problems.append(Problem("target-missing", f"The project builds for {configured}, which is not installed: run `rustup target add {configured}`.").json())
    _emit({"format": FORMAT, "kind": "vera-rust-inspection", "manifest": workspace.relative(cwd, project.manifest),
           "root": workspace.relative(cwd, project.root), "virtual": project.virtual,
           "lock": {"file": workspace.relative(cwd, project.lock), "packages": cargo.lock_packages(project.lock)} if project.lock else None,
           "packages": [_package_json(cwd, p) for p in project.packages[:200]], "configuredTarget": configured,
           "toolchainFile": pinned, "aliases": cargo.aliases(project),
           "fuzz": {"folder": workspace.relative(cwd, fuzz["folder"]), "targets": fuzz["targets"], "locked": fuzz["lock"] is not None} if fuzz else None,
           "toolchain": toolchain, **rustup, "problems": problems}, ("packages",))
    return 0


def _fetch(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    project = cargo.load(cwd, spelled, args.manifest)
    cargo.refuse_alias(project, ("fetch",))
    # fetch is the one network operation: a missing Cargo.lock is created here (cargo generate-lockfile), once.
    manifests = [(project.manifest, project.root / "Cargo.lock")]
    if args.fuzz:
        fuzz = cargo.fuzz_folder(project)
        if fuzz is None:
            raise refuse("fuzz-target", "The project has no cargo-fuzz folder (fuzz/Cargo.toml with cargo-fuzz = true).")
        manifests.append((fuzz["folder"] / "Cargo.toml", fuzz["folder"] / "Cargo.lock"))
    argv = cargo.locate()
    results = []
    scratch = Path(os.environ.get("TEMP") or os.environ.get("TMPDIR") or "/tmp")
    for manifest, lock in manifests:
        created = False
        if not lock.is_file():
            log = scratch / f"vera-rust-lock-{secrets.token_hex(4)}.log"
            try:
                code, timed_out = cargo.run([*argv, "generate-lockfile", "--manifest-path", str(manifest)], manifest.parent,
                                            cargo.environment(offline=False), FETCH_TIMEOUT, log)
                text = _tail(log, 3000)
            finally:
                log.unlink(missing_ok=True)
            if code != 0 or timed_out or not lock.is_file():
                results.append({"manifest": workspace.relative(cwd, manifest), "exitCode": code, "timedOut": timed_out,
                                "lockCreated": False, "log": text.strip()[-1500:]})
                continue
            created = True
        before = _sha256(lock)
        log = scratch / f"vera-rust-fetch-{secrets.token_hex(4)}.log"
        try:
            code, timed_out = cargo.run([*argv, "fetch", "--locked", "--manifest-path", str(manifest)], manifest.parent, cargo.environment(offline=False),
                                        FETCH_TIMEOUT, log)
            text = _tail(log, 3000)
        finally:
            log.unlink(missing_ok=True)
        results.append({"manifest": workspace.relative(cwd, manifest), "exitCode": code, "timedOut": timed_out, "lockUnchanged": _sha256(lock) == before,
                        "lockCreated": created,
                        **({"log": text.strip()[-1500:]} if code != 0 else {})})
    ok = all(r["exitCode"] == 0 for r in results)
    _emit({"format": FORMAT, "kind": "vera-rust-fetch", "state": "completed" if ok else "error", "results": results})
    return 0 if ok else 3


# ---- clippy ------------------------------------------------------------------------------------------------------


def _check_options(args: argparse.Namespace) -> None:
    if args.target is not None and not TRIPLE.fullmatch(args.target):
        raise refuse("target", "--target takes a target triple (letters, digits, '_', '.', '-').")
    if args.package is not None and not NAME.fullmatch(args.package):
        raise refuse("package", "--package takes a package name.")
    if args.features is not None and not FEATURES.fullmatch(args.features):
        raise refuse("features", "--features takes a comma-separated list of feature names without spaces.")
    for lint in args.lint:
        if not clippy.LINT.fullmatch(lint):
            raise refuse("lint", f"--lint takes warn:NAME, deny:NAME or allow:NAME with a lint such as clippy::unwrap_used; '{lint[:60]}' is not.")


def _summary(units: list[dict[str, Any]], listed: list[dict[str, Any]], outside: int, errors: int) -> dict[str, Any]:
    active = [f for f in listed if not f.get("suppressed")]
    by_severity: dict[str, int] = {}
    by_check: dict[str, int] = {}
    for f in active:
        by_severity[f["severity"]] = by_severity.get(f["severity"], 0) + 1
        by_check[f["check"]] = by_check.get(f["check"], 0) + 1
    out = {"packages": len(units), "analyzed": sum(1 for u in units if u["status"] == "analyzed"),
           "failed": sum(1 for u in units if u["status"] != "analyzed"), "compileErrors": errors, "findings": len(listed), "active": len(active),
           "suppressed": len(listed) - len(active), "outsideProject": outside, "bySeverity": by_severity,
           "byCheck": dict(sorted(by_check.items(), key=lambda kv: -kv[1]))}
    if any("baseline" in f for f in listed):
        out["new"] = sum(1 for f in active if f.get("baseline") == "new")
        out["existing"] = sum(1 for f in active if f.get("baseline") == "existing")
    return out


def _clippy(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str, started: datetime) -> int:
    project = cargo.load(cwd, spelled, args.manifest)
    lock = cargo.require_lock(project, cwd)
    cargo.refuse_alias(project, ("clippy",))
    _check_options(args)
    if args.package and args.package not in [p["name"] for p in project.packages]:
        raise refuse("package", f"--package {args.package} is not a package of this manifest ({', '.join(p['name'] for p in project.packages[:20])}).")
    rules: list[dict[str, Any]] = []
    suppressions_info = None
    if args.suppressions:
        path = workspace.regular_file(cwd, args.suppressions, "--suppressions", spelled)
        rules = findings.load_suppressions(path)
        suppressions_info = {"path": workspace.relative(cwd, path), "sha256": _sha256(path)}
    baseline = None
    if args.baseline:
        baseline_folder = _run_folder(cwd, spelled, args.results_dir, args.baseline)
        baseline = _clippy_manifest(baseline_folder)
    base = workspace.results_directory(cwd, args.results_dir, spelled)
    _free(base, run_id)
    argv = cargo.locate()
    tools = cargo.toolchain(argv, project.folder, require_clippy=True)
    folder = _new_folder(base, cwd, run_id)
    cache = base / CACHE
    lint_args = clippy.lint_arguments(args.profile, args.lint)
    manifest: dict[str, Any] = {
        "format": FORMAT, "kind": "vera-rust-clippy-run", "runId": run_id, "operation": "clippy", "createdAt": _stamp(started), "finishedAt": None,
        "state": "interrupted", "verdict": "unknown",
        "tools": {**tools, "helper": VERSION, "python": sys.version.split()[0], "platform": sys.platform},
        "inputs": {"manifest": workspace.relative(cwd, project.manifest), "project": workspace.relative(cwd, project.folder), "lockSha256": _sha256(lock),
                   "sources": [], **({"suppressions": suppressions_info} if suppressions_info else {}),
                   **({"baseline": {"runId": baseline.get("runId")}} if baseline else {})},
        "configuration": {"target": args.target, "package": args.package, "features": args.features, "allFeatures": args.all_features,
                          "noDefaultFeatures": args.no_default_features, "profile": args.profile, "lintArguments": lint_args, "timeout": args.timeout},
        "units": [{"name": p["name"], "status": "pending"} for p in project.packages], "summary": {}, "findings": [], "errors": [],
        "files": {"sarif": "results.sarif", "report": "report.md", "messages": "clippy.jsonl", "log": "clippy.log"},
        "limits": {"findings": findings.FINDINGS_LIMIT}, "findingsTruncated": False,
    }
    try:
        _write_json(folder / "manifest.json", manifest)
        cache.mkdir(exist_ok=True)
        command = [*argv, "clippy", "--manifest-path", str(project.manifest), "--locked", "--offline", "--target-dir", str(cache), "--message-format=json"]
        if args.target:
            command += ["--target", args.target]
        if args.package:
            command += ["--package", args.package]
        if args.features:
            command += ["--features", args.features]
        if args.all_features:
            command.append("--all-features")
        if args.no_default_features:
            command.append("--no-default-features")
        command += ["--", *lint_args]
        code, timed_out = cargo.run(command, project.folder, cargo.environment(), args.timeout, folder / "clippy.jsonl", folder / "clippy.log")
        return _finish_clippy(cwd, project, folder, manifest, args, code, timed_out, rules, baseline, base)
    except Exception as error:  # noqa: BLE001 - the run folder must end with a manifest that says what happened
        manifest.update({"state": "error", "verdict": "not-evaluated", "finishedAt": _stamp(),
                         "error": (str(error) if isinstance(error, (OSError, Refused)) else f"{type(error).__name__}: {error}")[:600]})
        try:
            _write_json(folder / "manifest.json", manifest)
            (folder / "report.md").write_text(report.run_markdown(manifest), encoding="utf-8", newline="\n")
        except OSError:
            pass
        _emit({"format": FORMAT, "kind": "vera-rust-error", "operation": "clippy", "runId": run_id, "folder": workspace.relative(cwd, folder),
               "errors": [Problem("run", manifest["error"]).json()]})
        return 3


def _finish_clippy(cwd: Path, project: cargo.Project, folder: Path, manifest: dict[str, Any], args: argparse.Namespace, code: int | None,
                   timed_out: bool, rules: list[dict[str, Any]], baseline: dict[str, Any] | None, base: Path) -> int:
    reader = clippy.Reader(project.root, project.folder)
    result = reader.read(folder / "clippy.jsonl")
    expected = [args.package] if args.package else [p["name"] for p in project.packages]
    units = clippy.units(expected, result)
    if timed_out:
        units = [u if u["status"] == "analyzed" else {**u, "reason": "timeout"} for u in units]
        manifest["error"] = f"cargo clippy did not finish within {args.timeout} s."
    elif code not in (0, None) and not any(u["status"] == "analyzed" for u in units) and not result.errors:
        manifest["error"] = f"cargo clippy failed (exit {code}): {_tail(folder / 'clippy.log', 3000).strip()[-1500:]}"
    listed = result.findings
    findings.suppress(listed, rules)
    if baseline is not None:
        analysed = {u["name"] for u in units if u["status"] == "analyzed"}
        same = findings.lints_kept(baseline["configuration"]["lintArguments"], manifest["configuration"]["lintArguments"]) and             _same_build(baseline["configuration"], manifest["configuration"])
        manifest["fixed"] = findings.apply_baseline(listed, baseline, analysed, same)
    manifest["units"] = units
    manifest["errors"] = result.errors[:200]
    manifest["findings"] = [findings.public(f) for f in listed]
    manifest["summary"] = _summary(units, listed, result.outside, len(result.errors))
    if baseline is not None:
        manifest["summary"]["fixed"] = len(manifest.get("fixed") or [])
    manifest["findingsTruncated"] = result.truncated
    manifest["inputs"]["sources"] = [{"file": workspace.relative(project.folder, p), "sha256": _sha256(p)} for p in cargo.sources(project, base)]
    active = sum(1 for f in listed if not f.get("suppressed"))
    if timed_out:
        manifest["state"], manifest["verdict"] = "interrupted", "fail" if active else "unknown"
    elif manifest.get("error"):
        manifest["state"], manifest["verdict"] = "error", "not-evaluated"
    else:
        manifest["state"], manifest["verdict"] = findings.state_and_verdict(units, active)
    manifest["finishedAt"] = _stamp()
    candidates = findings.candidates(listed, project.folder, reader.sources, reader._inside)
    with_fix = {c["fingerprint"] for c in candidates}
    for f in manifest["findings"]:
        f["fix"] = f["fingerprint"] in with_fix
    if candidates:
        manifest["files"]["fixes"] = "fixes.json"
        _write_json(folder / "fixes.json", {"format": FORMAT, "kind": "vera-rust-clippy-fixes", "runId": manifest["runId"],
                                            "project": workspace.relative(cwd, project.folder), "candidates": candidates})
    _write_json(folder / "results.sarif", report.sarif(manifest, project.folder))
    (folder / "report.md").write_text(report.run_markdown(manifest), encoding="utf-8", newline="\n")
    _write_json(folder / "manifest.json", manifest)
    _print_run(manifest, workspace.relative(cwd, folder))
    return findings.exit_code(manifest["state"], manifest["verdict"])


def _print_run(m: dict[str, Any], folder: str) -> None:
    top = [{"check": f["check"], "at": f"{f['file']}:{f['line']}:{f['column']}", "severity": f["severity"], "message": f["message"][:160],
            "fingerprint": f["fingerprint"][:12], **({"baseline": f["baseline"]} if f.get("baseline") else {}),
            **({"suppressed": True} if f.get("suppressed") else {}), **({"fix": True} if f.get("fix") else {})}
           for f in sorted(m["findings"], key=lambda f: ({"high": 0, "medium": 1, "low": 2}.get(f["severity"], 3), f["file"], f["line"]))]
    _emit({"format": FORMAT, "kind": "vera-rust-clippy-summary", "runId": m["runId"], "folder": folder, "state": m["state"], "verdict": m["verdict"],
           "profile": m["configuration"]["profile"], "summary": m["summary"], "units": m["units"][:20],
           "compileErrors": [{k: e.get(k) for k in ("package", "file", "line", "message")} for e in (m.get("errors") or [])[:10]],
           **({"error": m["error"]} if m.get("error") else {}),
           "fixed": [f"{f['check']} {f['file']}:{f['line']}" for f in m.get("fixed") or []][:20], "findings": top[:25],
           "files": {k: f"{folder}/{v}" for k, v in m["files"].items()}}, ("findings", "fixed", "units"))


def _fixes(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    folder = _run_folder(cwd, spelled, args.results_dir, args.run)
    manifest = _clippy_manifest(folder)
    candidates: list[dict[str, Any]] = []
    if (folder / "fixes.json").is_file():
        try:
            candidates = json.loads((folder / "fixes.json").read_text(encoding="utf-8")).get("candidates") or []
        except (OSError, json.JSONDecodeError) as error:
            raise refuse("run", f"fixes.json cannot be read: {type(error).__name__}.") from error
    if args.finding:
        candidates = [c for c in candidates if str(c.get("fingerprint", "")).startswith(args.finding)]
        if len(args.finding) < 8 or not candidates:
            raise refuse("finding", "--finding takes a fingerprint (or its first 8+ characters) of a candidate in this run.")
    project = workspace.confined(cwd, manifest["inputs"]["project"], "the run's project", spelled)
    out = []
    for c in candidates:
        if not (isinstance(c, dict) and isinstance(c.get("file"), str) and isinstance(c.get("baseSha256"), str) and isinstance(c.get("edits"), list)
                and all(isinstance(e, dict) and isinstance(e.get("startLine"), int) and isinstance(e.get("endLine"), int) for e in c["edits"])):
            raise refuse("run", "fixes.json holds a candidate without file, baseSha256 or edits.")
        file = workspace.confined(project, c["file"], "a candidate's file")
        try:
            current = hashlib.sha256(file.read_bytes()).hexdigest()
        except OSError:
            current = None
        out.append({**c, "status": "ready" if current == c["baseSha256"] else "conflict", "currentSha256": current, "path": workspace.relative(cwd, file)})
    overlapping: set[int] = set()
    for i, a in enumerate(out):
        for j in range(i + 1, len(out)):
            b = out[j]
            if a["file"] == b["file"] and any(ea["startLine"] <= eb["endLine"] and eb["startLine"] <= ea["endLine"] for ea in a["edits"] for eb in b["edits"]):
                overlapping |= {i, j}
    for i in overlapping:
        if out[i]["status"] == "ready":
            out[i]["status"] = "overlap"
    _emit({"format": FORMAT, "kind": "vera-rust-clippy-fix-candidates", "runId": manifest.get("runId"), "candidates": out,
           "note": "The helper never writes a source. Apply a ready candidate with the edit tool: oldText -> newText."}, ("candidates",))
    return 0 if all(c["status"] == "ready" for c in out) else 3


def _compare(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str, started: datetime) -> int:
    base_doc = _clippy_manifest(_run_folder(cwd, spelled, args.results_dir, args.base))
    head = _clippy_manifest(_run_folder(cwd, spelled, args.results_dir, args.head))
    results = workspace.results_directory(cwd, args.results_dir, spelled)
    _free(results, run_id)
    folder = _new_folder(results, cwd, run_id)
    brief = lambda f: {k: f.get(k) for k in ("fingerprint", "check", "file", "line", "message", "severity")}
    b_active = {f["fingerprint"]: f for f in base_doc["findings"] if not f.get("suppressed")}
    h_active = {f["fingerprint"]: f for f in head["findings"] if not f.get("suppressed")}
    h_all = {f["fingerprint"] for f in head["findings"]}
    analysed = {u["name"] for u in head["units"] if u["status"] == "analyzed"}
    kept = findings.lints_kept(base_doc["configuration"]["lintArguments"], head["configuration"]["lintArguments"]) and         _same_build(base_doc["configuration"], head["configuration"])
    gone = lambda f: kept and bool(f.get("units")) and all(u in analysed for u in f["units"])
    b_units = {u["name"]: u["status"] for u in base_doc["units"]}
    h_units = {u["name"]: u["status"] for u in head["units"]}
    newly_failed = [n for n in h_units if h_units[n] != "analyzed" and b_units.get(n) == "analyzed"]
    warnings = [f"The {name} run is {m['state']}: findings of packages it did not analyse are unknown." for name, m in (("base", base_doc), ("head", head))
                if m["state"] != "completed"]
    tool = lambda m: f"clippy {m['tools'].get('clippy')}"
    if tool(base_doc) != tool(head):
        warnings.append("The clippy versions differ: a finding may appear or vanish because of the version.")
    if not kept:
        warnings.append("Lint arguments were removed or allowed, or the target, package or features differ: no finding counts as fixed.")
    document = {
        "format": FORMAT, "kind": "vera-rust-clippy-comparison", "runId": run_id, "createdAt": _stamp(started),
        "base": {"runId": base_doc["runId"], "state": base_doc["state"], "verdict": base_doc["verdict"]},
        "head": {"runId": head["runId"], "state": head["state"], "verdict": head["verdict"]},
        "findings": {"new": [brief(f) for k, f in h_active.items() if k not in b_active],
                     "fixed": [brief(f) for k, f in b_active.items() if k not in h_all and gone(f)],
                     "unknown": [brief(f) for k, f in b_active.items() if k not in h_all and not gone(f)],
                     "unchanged": [brief(f) for k, f in h_active.items() if k in b_active],
                     "suppressed": [brief(f) for f in head["findings"] if f.get("suppressed")]},
        "differences": {"tools": {"base": tool(base_doc), "head": tool(head)},
                        "profile": {"base": base_doc["configuration"]["profile"], "head": head["configuration"]["profile"]},
                        "newlyFailedPackages": newly_failed},
        "warnings": warnings,
    }
    _write_json(folder / "comparison.json", document)
    (folder / "comparison.md").write_text(report.comparison_markdown(document), encoding="utf-8", newline="\n")
    _emit({"format": FORMAT, "kind": "vera-rust-clippy-comparison-summary", "runId": run_id, "folder": workspace.relative(cwd, folder),
           **{k: len(v) for k, v in document["findings"].items()}, "newlyFailedPackages": newly_failed, "warnings": warnings})
    if base_doc["state"] != "completed" or head["state"] != "completed":
        return 3
    return 1 if document["findings"]["new"] or newly_failed else 0


# ---- fuzzing (Linux) ---------------------------------------------------------------------------------------------


def _fuzz_project(cwd: Path, spelled: Path, args: argparse.Namespace) -> tuple[cargo.Project, dict[str, Any]]:
    if WINDOWS:
        raise refuse("unsupported-platform", "cargo-fuzz runs on Linux only here (on Windows it needs the MSVC toolchain and AddressSanitizer "
                                             "runtime). Run fuzz from Linux or WSL2; clippy works on both.")
    if not NAME.fullmatch(args.target):
        raise refuse("fuzz-target", "--target takes the name of a fuzz target.")
    project = cargo.load(cwd, spelled, args.manifest)
    fuzz = cargo.fuzz_folder(project)
    if fuzz is None:
        raise refuse("fuzz-target", "The project has no cargo-fuzz folder (fuzz/Cargo.toml with [package.metadata] cargo-fuzz = true); "
                                    "create one with `cargo fuzz init`.")
    if args.target not in fuzz["targets"]:
        raise refuse("fuzz-target", f"fuzz/Cargo.toml declares no target {args.target} (targets: {', '.join(fuzz['targets'][:20]) or 'none'}).")
    if fuzz["lock"] is None:
        raise refuse("lock-missing", f"{workspace.relative(cwd, fuzz['folder'] / 'Cargo.lock')} is missing; create it with `cargo generate-lockfile` "
                                     "in the fuzz folder, then run fetch --fuzz.")
    cargo.refuse_alias(project, ("fuzz", "metadata"))
    return project, fuzz


def _check_fuzz_lock(argv: list[str], project: cargo.Project, fuzz: dict[str, Any]) -> None:
    """cargo-fuzz has no --locked: before it builds, `cargo metadata --locked --offline` proves that fuzz/Cargo.lock
    is complete and its packages are in cargo's cache, so the build has nothing to resolve or rewrite."""
    code, text = cargo.capture([*argv, "+nightly", "metadata", "--locked", "--offline", "--format-version", "1",
                                "--manifest-path", str(fuzz["folder"] / "Cargo.toml")], project.folder, cargo.environment(), 300)
    if code != 0:
        tail = text.strip()[-600:]
        hint = "run `rust-quality fetch --fuzz` first" if "offline" in tail or "download" in tail else             "update fuzz/Cargo.lock with `cargo generate-lockfile` in the fuzz folder"
        raise refuse("lock-stale", f"fuzz/Cargo.lock cannot be used locked and offline ({hint}): {tail}")


def _new_folders(fuzz: dict[str, Any], target: str) -> list[Path]:
    """The folders cargo-fuzz creates in the fuzz folder although the run passes its own corpus and artifact folders;
    those missing now are removed after the run when they are still empty."""
    candidates = [fuzz["folder"] / "artifacts" / target, fuzz["folder"] / "artifacts", fuzz["folder"] / "corpus" / target, fuzz["folder"] / "corpus"]
    return [c for c in candidates if not c.exists()]


def _remove_empty(folders: list[Path]) -> None:
    for folder in folders:
        try:
            folder.rmdir()  # only an empty folder; anything cargo-fuzz put there stays
        except OSError:
            pass


def _fuzz_toolchain(argv: list[str], cwd: Path) -> dict[str, Any]:
    env = cargo.environment()
    code, text = cargo.capture([*argv, "+nightly", "--version"], cwd, env)
    nightly = re.search(r"cargo (\d+\.\d+\.\d+\S*)", text) if code == 0 else None
    if nightly is None:
        raise refuse("nightly-missing", f"cargo-fuzz needs the nightly toolchain: run `rustup toolchain install nightly`. ({text.strip()[:200]})")
    code, text = cargo.capture([*argv, "fuzz", "--version"], cwd, env)
    fuzz = re.search(r"cargo-fuzz (\d+\.\d+\.\d+\S*)", text) if code == 0 else None
    if fuzz is None:
        raise refuse("cargo-fuzz-missing", f"cargo-fuzz is not installed: run `cargo install cargo-fuzz`. ({text.strip()[:200]})")
    return {"nightlyCargo": nightly.group(1), "cargoFuzz": fuzz.group(1)}


def _seeds(cwd: Path, spelled: Path, raw: str | None) -> list[Path]:
    if raw is None:
        return []
    source = workspace.confined(cwd, raw, "--corpus", spelled)
    if not source.is_dir():
        raise refuse("corpus", f"--corpus '{raw[:120]}' is not a folder.")
    files = [entry for entry in sorted(source.iterdir()) if entry.is_file() and not entry.is_symlink()]
    if len(files) > CORPUS_FILES or sum(f.stat().st_size for f in files) > CORPUS_BYTES:
        raise refuse("corpus", f"The seed corpus holds more than {CORPUS_FILES} files or 256 MiB.")
    return files


def _fuzz_failed(folder: Path, name: str, doc: dict[str, Any], error: Exception | str, kind: str) -> int:
    doc.update({"state": "error", "verdict": "not-evaluated", "finishedAt": _stamp(),
                "error": (error if isinstance(error, str) else f"{type(error).__name__}: {error}")[:2000]})
    try:
        _write_json(folder / name, doc)
        (folder / "report.md").write_text(report.fuzz_markdown(kind, doc), encoding="utf-8", newline="\n")
    except OSError:
        pass
    _emit({"format": FORMAT, "kind": "vera-rust-fuzz-summary", "runId": doc.get("runId"), "state": "error", "error": doc["error"][:600]})
    return 3


def _artifact(parsed: dict[str, Any], folder: Path, args: argparse.Namespace, cwd: Path) -> None:
    raw = parsed.get("artifact")
    if not raw or not parsed["findings"]:
        return
    path = Path(raw)
    path = path if path.is_absolute() else folder / path
    if path.is_file() and workspace.inside(Path(os.path.realpath(folder)), Path(os.path.realpath(path))):
        rel = workspace.relative(folder, path)
        f = parsed["findings"][0]
        f["artifact"] = {"file": rel, "sha256": _sha256(path), "bytes": path.stat().st_size}
        f["reproduce"] = (f"rust-quality reproduce --manifest {args.manifest} --target {args.target} "
                          f"--input {workspace.relative(cwd, folder)}/{rel}")


def _fuzz(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    project, fuzz = _fuzz_project(cwd, spelled, args)
    seeds = _seeds(cwd, spelled, args.corpus)
    base = workspace.results_directory(cwd, args.results_dir, spelled)
    _free(base, run_id)
    argv = cargo.locate()
    toolchain = _fuzz_toolchain(argv, project.folder)
    _check_fuzz_lock(argv, project, fuzz)
    folder = _new_folder(base, cwd, run_id)
    budget = {"seconds": args.seconds, "inputTimeout": args.input_timeout, "rssMb": args.rss_mb, "maxLen": args.max_len}
    doc: dict[str, Any] = {"format": FORMAT, "kind": "vera-rust-fuzz-run", "runId": run_id, "createdAt": _stamp(), "state": "interrupted", "verdict": "unknown",
                           "manifest": workspace.relative(cwd, project.manifest), "fuzzFolder": workspace.relative(cwd, fuzz["folder"]), "target": args.target,
                           "fuzzLockSha256": _sha256(fuzz["lock"]), "toolchain": toolchain, "budget": budget, "seeds": len(seeds), "findings": []}
    try:
        (folder / "corpus").mkdir()
        (folder / "artifacts").mkdir()
        for seed in seeds:
            shutil.copyfile(seed, folder / "corpus" / seed.name)
        _write_json(folder / "fuzz.json", doc)
        (base / CACHE).mkdir(exist_ok=True)
        command = fuzzing.run_argv(argv, args.target, fuzz["folder"], base / CACHE, [str(folder / "corpus")],
                                   [f"-max_total_time={args.seconds}", f"-timeout={args.input_timeout}", f"-rss_limit_mb={args.rss_mb}",
                                    f"-malloc_limit_mb={args.rss_mb}", f"-max_len={args.max_len}", f"-artifact_prefix={folder / 'artifacts'}/",
                                    "-print_final_stats=1"])
        began = time.monotonic()
        created = _new_folders(fuzz, args.target)
        try:
            code, timed_out = cargo.run(command, project.folder, cargo.environment(), min(args.seconds + BUILD_SECONDS, WALL_LIMIT), folder / "fuzz.log")
        finally:
            _remove_empty(created)
        parsed = fuzzing.parse(_tail(folder / "fuzz.log", 512 * 1024), project.folder, fuzz["folder"])
        if code == 0:
            parsed["findings"] = []  # a panic text in a clean run is the code's own output, not an ending
        _artifact(parsed, folder, args, cwd)
        doc["findings"] = parsed["findings"]
        doc["stats"] = {**parsed["stats"], "corpusFiles": sum(1 for p in (folder / "corpus").iterdir() if p.is_file()),
                        "seconds": round(time.monotonic() - began, 1)}
        doc["exitCode"] = code
        if _sha256(fuzz["lock"]) != doc["fuzzLockSha256"]:
            return _fuzz_failed(folder, "fuzz.json", doc, "cargo changed fuzz/Cargo.lock during the run; restore it from version control.", "run")
        if timed_out:
            doc["state"] = "interrupted"
            doc["error"] = "The run passed its wall deadline (build time plus the budget) and was stopped."
        elif code != 0 and not doc["findings"]:
            return _fuzz_failed(folder, "fuzz.json", doc, f"cargo fuzz ended with exit {code} without a finding (a build failure?): "
                                                          f"{_tail(folder / 'fuzz.log', 3000).strip()[-1500:]}", "run")
        else:
            doc["state"] = "completed"
        defects = [f for f in doc["findings"] if f["type"] == "crash"]
        doc["outcome"] = doc["findings"][0]["type"] if doc["findings"] else "no-crash"
        doc["verdict"] = "fail" if defects else "unknown"
        doc["finishedAt"] = _stamp()
        _write_json(folder / "fuzz.json", doc)
        (folder / "report.md").write_text(report.fuzz_markdown("run", doc), encoding="utf-8", newline="\n")
    except Exception as error:  # noqa: BLE001 - the run folder ends with a record that says what happened
        return _fuzz_failed(folder, "fuzz.json", doc, error, "run")
    _emit({"format": FORMAT, "kind": "vera-rust-fuzz-summary", "runId": run_id, "folder": workspace.relative(cwd, folder), "state": doc["state"],
           "outcome": doc["outcome"], "verdict": doc["verdict"], "stats": doc["stats"],
           "findings": [{k: f.get(k) for k in ("type", "class", "summary", "panic", "reproduce")} for f in doc["findings"]]})
    if doc["state"] != "completed":
        return 3
    return 1 if doc["findings"] else 0


def _reproduce(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    project, fuzz = _fuzz_project(cwd, spelled, args)
    input_path = workspace.regular_file(cwd, args.input, "--input", spelled)
    if input_path.stat().st_size > INPUT_BYTES:
        raise refuse("input", "--input is larger than 16 MiB.")
    base = workspace.results_directory(cwd, args.results_dir, spelled)
    _free(base, run_id)
    argv = cargo.locate()
    toolchain = _fuzz_toolchain(argv, project.folder)
    _check_fuzz_lock(argv, project, fuzz)
    folder = _new_folder(base, cwd, run_id)
    doc: dict[str, Any] = {"format": FORMAT, "kind": "vera-rust-fuzz-reproduction", "runId": run_id, "createdAt": _stamp(), "state": "interrupted",
                           "manifest": workspace.relative(cwd, project.manifest), "fuzzFolder": workspace.relative(cwd, fuzz["folder"]), "target": args.target,
                           "toolchain": toolchain, "fuzzLockSha256": _sha256(fuzz["lock"]),
                           "input": {"file": workspace.relative(cwd, input_path), "sha256": _sha256(input_path), "bytes": input_path.stat().st_size}}
    try:
        _write_json(folder / "reproduce.json", doc)
        (folder / "artifacts").mkdir()
        (base / CACHE).mkdir(exist_ok=True)
        command = fuzzing.run_argv(argv, args.target, fuzz["folder"], base / CACHE, [str(input_path)],
                                   [f"-timeout={args.input_timeout}", f"-rss_limit_mb={args.rss_mb}", f"-malloc_limit_mb={args.rss_mb}",
                                    f"-artifact_prefix={folder / 'artifacts'}/"])
        created = _new_folders(fuzz, args.target)
        try:
            code, timed_out = cargo.run(command, project.folder, cargo.environment(), args.input_timeout + BUILD_SECONDS, folder / "reproduce.log")
        finally:
            _remove_empty(created)
        parsed = fuzzing.parse(_tail(folder / "reproduce.log", 512 * 1024), project.folder, fuzz["folder"])
        if code == 0:
            parsed["findings"] = []
        finding = parsed["findings"][0] if parsed["findings"] else None
        if _sha256(fuzz["lock"]) != doc["fuzzLockSha256"]:
            return _fuzz_failed(folder, "reproduce.json", doc, "cargo changed fuzz/Cargo.lock during the run; restore it from version control.",
                                "reproduction")
        if finding is None and (timed_out or code != 0):
            return _fuzz_failed(folder, "reproduce.json", doc, f"cargo fuzz ended ({'wall deadline' if timed_out else f'exit {code}'}) without a finding: "
                                                               f"{_tail(folder / 'reproduce.log', 3000).strip()[-1500:]}", "reproduction")
        doc.update({"state": "completed", "exitCode": code, "finding": finding, "verdict": "fail" if finding and finding["type"] == "crash" else "unknown",
                    "finishedAt": _stamp()})
        _write_json(folder / "reproduce.json", doc)
        (folder / "report.md").write_text(report.fuzz_markdown("reproduction", doc), encoding="utf-8", newline="\n")
    except Exception as error:  # noqa: BLE001
        return _fuzz_failed(folder, "reproduce.json", doc, error, "reproduction")
    _emit({"format": FORMAT, "kind": "vera-rust-fuzz-summary", "runId": run_id, "state": "completed",
           "finding": finding and {k: finding.get(k) for k in ("type", "class", "summary", "panic")}})
    return 1 if finding else 0


# ---- report and main ---------------------------------------------------------------------------------------------


def _report(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    folder = _run_folder(cwd, spelled, args.results_dir, args.run)
    if (folder / "manifest.json").is_file():
        manifest = _clippy_manifest(folder)
        (folder / "report.md").write_text(report.run_markdown(manifest), encoding="utf-8", newline="\n")
        _print_run(manifest, workspace.relative(cwd, folder))
        return findings.exit_code(manifest["state"], manifest["verdict"])
    for name, kind in (("fuzz.json", "run"), ("reproduce.json", "reproduction")):
        if (folder / name).is_file():
            try:
                doc = json.loads((folder / name).read_text(encoding="utf-8"))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
                raise refuse("run", f"{name} cannot be read: {type(error).__name__}.") from error
            (folder / "report.md").write_text(report.fuzz_markdown(kind, doc), encoding="utf-8", newline="\n")
            _emit({"format": FORMAT, "kind": "vera-rust-fuzz-summary", "runId": doc.get("runId"), "state": doc.get("state"), "verdict": doc.get("verdict")})
            if doc.get("state") != "completed":
                return 3
            return 1 if doc.get("findings") or doc.get("finding") else 0
    raise refuse("run", "A comparison has no report to rewrite; read its comparison.md.")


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
        if operation == "fetch":
            return _fetch(cwd, spelled, args)
        if operation == "clippy":
            return _clippy(cwd, spelled, args, run_id, started)
        if operation == "fixes":
            return _fixes(cwd, spelled, args)
        if operation == "compare":
            return _compare(cwd, spelled, args, run_id, started)
        if operation == "fuzz":
            return _fuzz(cwd, spelled, args, run_id)
        if operation == "reproduce":
            return _reproduce(cwd, spelled, args, run_id)
        return _report(cwd, spelled, args)
    except workspace.PathRefused as error:
        _emit({"format": FORMAT, "kind": "vera-rust-error", "operation": operation, "errors": [Problem("path", str(error)).json()]})
        return 2
    except Refused as error:
        _emit({"format": FORMAT, "kind": "vera-rust-error", "operation": operation, "errors": [p.json() for p in error.problems[:20]]})
        return 2
    except Exception as error:  # noqa: BLE001 - an error document, never a traceback
        _emit({"format": FORMAT, "kind": "vera-rust-error", "operation": operation, "errors": [Problem("internal", f"{type(error).__name__}: {error}").json()]})
        return 3
