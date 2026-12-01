"""Command line of fuzz (spec REQ-DATA-19157fe0): inspect, build, run, reproduce, minimize, report."""

from __future__ import annotations

import argparse
import json
import os
import secrets
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import FORMAT, TOOL, VERIFIED_SANITIZERS, VERSION, build, check, classify, runner, workspace
from .errors import Problem, Refused, refuse

OUTPUT_LIMIT = 11000
DEFAULT_RESULTS = "firmware-quality-results"
CORPUS_FILES = 10_000
CORPUS_BYTES = 256 * 1024 * 1024
INPUT_BYTES = 16 * 1024 * 1024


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
    parser = argparse.ArgumentParser(prog=TOOL, description="Bounded libFuzzer runs on host-portable firmware modules.", allow_abbrev=False)
    parser.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    commands = parser.add_subparsers(dest="operation", metavar="operation", required=True)
    helps = {"inspect": "check a harness and its module before anything is built", "build": "build a fuzz target with sanitizers",
             "run": "fuzz a build within a time, memory and corpus budget", "reproduce": "run a build once on one input",
             "minimize": "shrink a crashing input and check it still reproduces", "report": "rewrite a run's report.md"}
    for name, text in helps.items():
        c = commands.add_parser(name, help=text, description=text, allow_abbrev=False)
        if name in ("inspect", "build"):
            c.add_argument("--harness", action=_Once, required=True, metavar="FILE")
            c.add_argument("--source", action="append", default=[], metavar="FILE")
        if name == "build":
            c.add_argument("--include-dir", action="append", default=[], metavar="DIR")
            c.add_argument("--define", action="append", default=[], metavar="NAME[=VALUE]")
            c.add_argument("--sanitizers", action=_Once, choices=VERIFIED_SANITIZERS, default="address,undefined")
            c.add_argument("--std", action=_Once, choices=sorted(check.STANDARDS))
        if name in ("run", "reproduce", "minimize"):
            c.add_argument("--build", action=_Once, required=True, metavar="RUN")
            c.add_argument("--input-timeout", action=_Once, type=_bounded(1, 60), default=10)
            c.add_argument("--rss-mb", action=_Once, type=_bounded(64, 8192), default=2048)
        if name == "run":
            c.add_argument("--corpus", action=_Once, metavar="DIR")
            c.add_argument("--dict", action=_Once, metavar="FILE")
            c.add_argument("--seconds", action=_Once, type=_bounded(1, 3000), default=60)
            c.add_argument("--max-len", action=_Once, type=_bounded(1, 1048576), default=4096)
            c.add_argument("--max-corpus-files", action=_Once, type=_bounded(1, 100000), default=CORPUS_FILES)
            c.add_argument("--max-corpus-mb", action=_Once, type=_bounded(1, 65536), default=1024)
        if name in ("reproduce", "minimize"):
            c.add_argument("--input", action=_Once, required=True, metavar="FILE")
        if name == "minimize":
            c.add_argument("--seconds", action=_Once, type=_bounded(1, 600), default=60)
        if name == "report":
            c.add_argument("--run", action=_Once, required=True, metavar="RUN")
        if name != "inspect":
            c.add_argument("--results-dir", action=_Once, default=DEFAULT_RESULTS, metavar="DIR")
        if name in ("build", "run", "reproduce", "minimize"):
            c.add_argument("--run-id", action=_Once, type=_run_id, metavar="ID")
    return parser


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _emit(document: dict[str, Any]) -> None:
    text = json.dumps(document, ensure_ascii=False)
    if len(text) > OUTPUT_LIMIT:
        text = json.dumps({k: v for k, v in document.items() if not isinstance(v, (list, dict))} | {"outputTruncated": True}, ensure_ascii=False)
    print(text)


def _write_json(path: Path, document: Any) -> None:
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(document, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    os.replace(temporary, path)


def _results(cwd: Path, spelled: Path, raw: str) -> Path:
    return workspace.results_directory(cwd, raw, spelled)


def _new_folder(cwd: Path, spelled: Path, raw: str, run_id: str) -> Path:
    base = _results(cwd, spelled, raw)
    base.mkdir(parents=True, exist_ok=True)
    try:
        (base / run_id).mkdir()
    except FileExistsError as error:
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.") from error
    return base / run_id


def _build_folder(cwd: Path, spelled: Path, raw_results: str, ref: str) -> Path:
    base = _results(cwd, spelled, raw_results)
    if workspace.valid_run_id(ref) and (base / ref / "build.json").is_file():
        return base / ref
    folder = workspace.confined(cwd, ref, "--build", spelled)
    if not (folder / "build.json").is_file():
        raise refuse("build", f"'{ref[:120]}' is neither a build run id nor a build run folder.")
    return folder


def _current_build(cwd: Path, spelled: Path, args: argparse.Namespace) -> tuple[Path, dict[str, Any], Path | None]:
    """The build, refused when its files or its compiler changed; the compiler (and so the symbolizer) is the one VERA
    resolved now, never a path build.json names."""
    folder = _build_folder(cwd, spelled, args.results_dir, args.build)
    record = build.load(folder)
    changed = build.stale(cwd, record, folder)
    compiler, compiler_changed = build.current_compiler(record)
    changed += compiler_changed
    if changed:
        raise refuse("build-stale", f"The build no longer matches its files ({', '.join(changed[:10])} changed); build again.")
    return folder, record, compiler


def _report_text(kind: str, d: dict[str, Any]) -> str:
    lines = [f"# Fuzzing {kind} {d.get('runId')}", "", f"- State: **{d.get('state')}**" + (f", verdict **{d['verdict']}**" if d.get("verdict") else "")]
    if d.get("outcome"):
        lines.append(f"- Outcome: {d['outcome']}")
    if d.get("budget"):
        b = d["budget"]
        lines.append(f"- Budget: {b['seconds']} s, {b['inputTimeout']} s per input, {b['rssMb']} MB, inputs up to {b['maxLen']} bytes, "
                     f"{b['maxCorpusFiles']} corpus files and {b.get('maxCorpusMb')} MB of corpus")
    if d.get("stats"):
        lines.append(f"- Stats: {json.dumps(d['stats'])}")
    for f in d.get("findings") or ([d["finding"]] if d.get("finding") else []):
        top = f.get("topProjectFrame") or {}
        lines += ["", f"## {f['type']} ({f['class']})", "", f"- {f.get('sanitizer') or 'libFuzzer'}: {f['summary']}",
                  f"- Top project frame: {top.get('function')} {top.get('file')}:{top.get('line')}" if top else "- No project frame in the stack"]
        if f.get("artifact"):
            lines.append(f"- Input: {f['artifact']['file']} ({f['artifact']['bytes']} bytes, sha256 {f['artifact']['sha256']})")
        if f.get("reproduce"):
            lines.append(f"- Reproduce: `{f['reproduce']}`")
        if f.get("frames"):
            lines += ["", "```text"] + [f"{x['function']} {x['file']}:{x['line']}" for x in f["frames"][:16]] + ["```"]
    if d.get("error"):
        lines += ["", f"Error: {d['error']}"]
    lines += ["", "No crash within a budget certifies nothing about the module: fuzzing explores only the inputs it reached.", ""]
    return "\n".join(lines)


def _inspect(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    result = check.inspect(cwd, spelled, args.harness, args.source)
    result.pop("files")
    _emit({"format": FORMAT, "kind": "vera-fuzz-inspection", **result})
    return 0 if result["supported"] else 2


def _build(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    result = check.inspect(cwd, spelled, args.harness, args.source)
    if not args.source:
        raise refuse("source", "build needs at least one --source besides the harness.")
    check.ensure_supported(result)
    defines = check.defines(args.define)
    includes = [workspace.confined(cwd, d, "--include-dir", spelled) for d in args.include_dir]
    clang = build.compiler()
    clang_version = build.version(clang)
    if (_results(cwd, spelled, args.results_dir) / run_id).exists():
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.")
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)
    files = [path for path, _, _ in result["files"]]
    cxx = any(p.suffix.lower() in check.CXX_SUFFIXES for p in files)
    compile_flags = build.flags(args.sanitizers, args.std, defines, includes, cxx)
    record: dict[str, Any] = {
        "format": FORMAT, "kind": "vera-fuzz-build", "runId": run_id, "createdAt": _stamp(), "state": "interrupted",
        "compiler": {"path": clang.as_posix(), "version": clang_version, "sha256": build.sha256(clang)}, "platform": sys.platform,
        "sanitizers": args.sanitizers, "verifiedSanitizers": VERIFIED_SANITIZERS, "flags": [],
        "harness": {"file": result["harness"], "sha256": build.sha256(files[0])},
        "sources": [{"file": shown, "sha256": build.sha256(path)} for path, _, shown in result["files"][1:]],
        "includeDirs": [workspace.relative(cwd, d) for d in includes], "defines": defines,
    }
    _write_json(folder / "build.json", record)
    ok, target, argv, dlls = build.build(clang, folder, files, compile_flags, folder / "build.log")
    record["flags"] = argv
    record["runtime"] = [d.name for d in dlls]
    if ok:
        record.update({"state": "completed", "target": {"file": target.name, "sha256": build.sha256(target)}})
    else:
        record.update({"state": "error", "error": runner.tail(folder / "build.log", 4000)[-2000:]})
    record["finishedAt"] = _stamp()
    _write_json(folder / "build.json", record)
    _emit({"format": FORMAT, "kind": "vera-fuzz-summary", "runId": run_id, "folder": workspace.relative(cwd, folder), "state": record["state"],
           "compiler": clang_version, "sanitizers": args.sanitizers, **({"error": record["error"]} if not ok else {})})
    return 0 if ok else 3


def _seeds(cwd: Path, spelled: Path, raw: str | None, max_files: int) -> list[Path]:
    """The seed files to copy, checked before any run folder exists."""
    if raw is None:
        return []
    source = workspace.confined(cwd, raw, "--corpus", spelled)
    if not source.is_dir():
        raise refuse("corpus", f"--corpus '{raw[:120]}' is not a folder.")
    files = [entry for entry in sorted(source.iterdir()) if entry.is_file() and not entry.is_symlink()]
    if len(files) > min(CORPUS_FILES, max_files) or sum(f.stat().st_size for f in files) > CORPUS_BYTES:
        raise refuse("corpus", f"The seed corpus holds more than {min(CORPUS_FILES, max_files)} files (--max-corpus-files) or 256 MiB.")
    return files


def _finding(parsed: dict[str, Any], folder: Path, build_id: str) -> list[dict[str, Any]]:
    out = []
    for f in parsed["findings"]:
        artifact = parsed.get("artifact")
        if artifact:
            path = Path(artifact)
            path = path if path.is_absolute() else folder / path
            if path.is_file():
                rel = workspace.relative(folder, path)
                f["artifact"] = {"file": rel, "sha256": build.sha256(path), "bytes": path.stat().st_size}
                f["reproduce"] = f"fuzz reproduce --build {build_id} --input <results>/{folder.name}/{rel}"
        out.append(f)
    return out


def _environment(compiler: Path | None) -> dict[str, str]:
    return runner.environment(build.symbolizer(compiler) if compiler is not None else None)


def _failed(folder: Path, name: str, doc: dict[str, Any], error: Exception | str, kind: str) -> int:
    """A run that cannot finish ends with state error, its record and report written."""
    doc.update({"state": "error", "verdict": "not-evaluated", "finishedAt": _stamp(),
                "error": (error if isinstance(error, str) else f"{type(error).__name__}: {error}")[:2000]})
    doc.pop("targetPid", None)
    try:
        _write_json(folder / name, doc)
        (folder / "report.md").write_text(_report_text(kind, doc), encoding="utf-8", newline="\n")
    except OSError:
        pass
    _emit({"format": FORMAT, "kind": "vera-fuzz-summary", "runId": doc.get("runId"), "state": "error", "error": doc["error"][:600]})
    return 3


def _run(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    build_folder, record, compiler = _current_build(cwd, spelled, args)
    dictionary = workspace.regular_file(cwd, args.dict, "--dict", spelled) if args.dict else None
    seeds = _seeds(cwd, spelled, args.corpus, args.max_corpus_files)
    if (_results(cwd, spelled, args.results_dir) / run_id).exists():
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.")
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)
    budget = {"seconds": args.seconds, "inputTimeout": args.input_timeout, "rssMb": args.rss_mb, "maxLen": args.max_len,
              "maxCorpusFiles": args.max_corpus_files, "maxCorpusMb": args.max_corpus_mb}
    doc: dict[str, Any] = {"format": FORMAT, "kind": "vera-fuzz-run", "runId": run_id, "createdAt": _stamp(), "state": "interrupted", "verdict": "unknown",
                           "build": {"runId": record["runId"], "targetSha256": record["target"]["sha256"], "sanitizers": record["sanitizers"],
                                     "compiler": record["compiler"]["version"]}, "budget": budget, "seeds": len(seeds), "findings": []}
    try:
        (folder / "corpus").mkdir()
        (folder / "artifacts").mkdir()
        for seed in seeds:
            shutil.copyfile(seed, folder / "corpus" / seed.name)
        _write_json(folder / "fuzz.json", doc)
        argv = [str(build_folder / record["target"]["file"]), str(folder / "corpus"), f"-max_total_time={args.seconds}", f"-timeout={args.input_timeout}",
                f"-rss_limit_mb={args.rss_mb}", f"-malloc_limit_mb={args.rss_mb}", f"-max_len={args.max_len}",
                f"-artifact_prefix={(folder / 'artifacts').as_posix()}/", "-print_final_stats=1"]
        if dictionary is not None:
            shutil.copyfile(dictionary, folder / "dictionary.txt")
            argv.append(f"-dict={folder / 'dictionary.txt'}")

        def started(pid: int) -> None:
            doc["targetPid"] = pid
            _write_json(folder / "fuzz.json", doc)

        began = time.monotonic()
        code, ended = runner.run(argv, folder, _environment(compiler), args.seconds + 60, folder / "fuzz.log", folder / "corpus",
                                 args.max_corpus_files, started, args.max_corpus_mb * 1024 * 1024)
        elapsed = round(time.monotonic() - began, 1)
        parsed = classify.parse(runner.tail(folder / "fuzz.log"), record["harness"]["file"], [s["file"] for s in record["sources"]])
        doc["findings"] = _finding(parsed, folder, record["runId"])
        doc["stats"] = {**parsed["stats"], "corpusFiles": runner._count(folder / "corpus"), "seconds": elapsed}
        doc["exitCode"] = code
        if ended == "exited" and code not in (0, None) and not doc["findings"]:
            return _failed(folder, "fuzz.json", doc, f"The target exited with {code} without a sanitizer or libFuzzer report: "
                                                    f"{runner.tail(folder / 'fuzz.log', 2000).strip()[-1000:]}", "run")
        doc["state"] = {"exited": "completed", "wall": "interrupted", "limit": "limit", "log-limit": "limit"}[ended]
        if ended == "log-limit":
            doc["note"] = "The target's output exceeded 256 MiB; fuzzing was stopped."
        defects = [f for f in doc["findings"] if f["type"] in ("crash", "leak") and f["class"] in ("application", "harness", "unknown")]
        doc["outcome"] = doc["findings"][0]["type"] if doc["findings"] else "no-crash"
        doc["verdict"] = "fail" if defects else "unknown"
        doc["finishedAt"] = _stamp()
        doc.pop("targetPid", None)
        _write_json(folder / "fuzz.json", doc)
        (folder / "report.md").write_text(_report_text("run", doc), encoding="utf-8", newline="\n")
    except Exception as error:  # noqa: BLE001 - the run folder ends with a record that says what happened
        return _failed(folder, "fuzz.json", doc, error, "run")
    _emit({"format": FORMAT, "kind": "vera-fuzz-summary", "runId": run_id, "folder": workspace.relative(cwd, folder), "state": doc["state"],
           "outcome": doc["outcome"], "verdict": doc["verdict"], "stats": doc["stats"],
           "findings": [{"type": f["type"], "class": f["class"], "summary": f["summary"], "top": f.get("topProjectFrame"),
                         "input": (f.get("artifact") or {}).get("file")} for f in doc["findings"]]})
    if doc["state"] != "completed":
        return 3
    return 1 if doc["findings"] else 0


class TargetFailed(Exception):
    """The target ended without running the input to completion and without a finding (a missing runtime, a bad start)."""


def _once(cwd: Path, args: argparse.Namespace, build_folder: Path, record: dict[str, Any], compiler: Path | None, input_path: Path,
          folder: Path, name: str) -> dict[str, Any]:
    argv = [str(build_folder / record["target"]["file"]), f"-timeout={args.input_timeout}", f"-rss_limit_mb={args.rss_mb}",
            f"-malloc_limit_mb={args.rss_mb}", str(input_path)]
    code, ended = runner.run(argv, folder, _environment(compiler), args.input_timeout + 60, folder / f"{name}.log")
    parsed = classify.parse(runner.tail(folder / f"{name}.log"), record["harness"]["file"], [s["file"] for s in record["sources"]])
    finding = parsed["findings"][0] if parsed["findings"] else None
    if finding is None and (ended != "exited" or code != 0):
        raise TargetFailed(f"The target ended ({ended}, exit {code}) without a report: {runner.tail(folder / f'{name}.log', 2000).strip()[-1000:]}")
    return {"input": {"file": workspace.relative(cwd, input_path), "sha256": build.sha256(input_path), "bytes": input_path.stat().st_size},
            "exitCode": code, "finding": finding}


def _input(cwd: Path, spelled: Path, raw: str) -> Path:
    path = workspace.regular_file(cwd, raw, "--input", spelled)
    if path.stat().st_size > INPUT_BYTES:
        raise refuse("input", "--input is larger than 16 MiB.")
    return path


def _reproduce(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    build_folder, record, compiler = _current_build(cwd, spelled, args)
    input_path = _input(cwd, spelled, args.input)
    if (_results(cwd, spelled, args.results_dir) / run_id).exists():
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.")
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)
    doc: dict[str, Any] = {"format": FORMAT, "kind": "vera-fuzz-reproduction", "runId": run_id, "createdAt": _stamp(), "build": record["runId"], "state": "interrupted"}
    try:
        _write_json(folder / "reproduce.json", doc)
        doc.update(_once(cwd, args, build_folder, record, compiler, input_path, folder, "reproduce"))
        doc.update({"state": "completed", "verdict": "fail" if doc["finding"] else "unknown", "finishedAt": _stamp()})
        _write_json(folder / "reproduce.json", doc)
        (folder / "report.md").write_text(_report_text("reproduction", doc), encoding="utf-8", newline="\n")
    except Exception as error:  # noqa: BLE001
        return _failed(folder, "reproduce.json", doc, error, "reproduction")
    _emit({"format": FORMAT, "kind": "vera-fuzz-summary", "runId": run_id, "state": "completed", "finding": doc["finding"] and {
        k: doc["finding"].get(k) for k in ("type", "class", "summary", "topProjectFrame")}})
    return 1 if doc["finding"] else 0


def _same(a: dict[str, Any] | None, b: dict[str, Any] | None) -> bool:
    """Same type and the same top project frame (function and file; a line may move when the input shrinks)."""
    if not a or not b:
        return False
    top_a, top_b = a.get("topProjectFrame") or {}, b.get("topProjectFrame") or {}
    return a["type"] == b["type"] and (top_a.get("function"), top_a.get("file")) == (top_b.get("function"), top_b.get("file"))


def _minimize(cwd: Path, spelled: Path, args: argparse.Namespace, run_id: str) -> int:
    build_folder, record, compiler = _current_build(cwd, spelled, args)
    input_path = _input(cwd, spelled, args.input)
    if (_results(cwd, spelled, args.results_dir) / run_id).exists():
        raise refuse("run-id", f"The run folder {run_id} already exists; choose another --run-id.")
    folder = _new_folder(cwd, spelled, args.results_dir, run_id)
    doc: dict[str, Any] = {"format": FORMAT, "kind": "vera-fuzz-minimization", "runId": run_id, "createdAt": _stamp(), "build": record["runId"], "state": "interrupted"}
    try:
        _write_json(folder / "minimize.json", doc)
        original = _once(cwd, args, build_folder, record, compiler, input_path, folder, "original")
        if original["finding"] is None:
            return _failed(folder, "minimize.json", doc, "The input does not reproduce a finding with this build; nothing to minimize.", "minimization")
        minimized = folder / "minimized"
        argv = [str(build_folder / record["target"]["file"]), "-minimize_crash=1", f"-max_total_time={args.seconds}", f"-timeout={args.input_timeout}",
                f"-rss_limit_mb={args.rss_mb}", f"-exact_artifact_path={minimized}", str(input_path)]
        runner.run(argv, folder, _environment(compiler), args.seconds + 60, folder / "minimize.log")
        if not minimized.is_file():
            shutil.copyfile(input_path, minimized)
            doc["note"] = "libFuzzer wrote no smaller input; the original is kept."
        again = _once(cwd, args, build_folder, record, compiler, minimized, folder, "minimized")
        preserved = _same(original["finding"], again["finding"])
        doc.update({"state": "completed", "input": original["input"], "inputFinding": original["finding"],
                    "minimized": {**again["input"], "file": "minimized"}, "finding": again["finding"], "preserved": preserved, "finishedAt": _stamp()})
        _write_json(folder / "minimize.json", doc)
        (folder / "report.md").write_text(_report_text("minimization", doc), encoding="utf-8", newline="\n")
    except Exception as error:  # noqa: BLE001
        return _failed(folder, "minimize.json", doc, error, "minimization")
    _emit({"format": FORMAT, "kind": "vera-fuzz-summary", "runId": run_id, "state": "completed", "preserved": preserved,
           "bytes": {"input": original["input"]["bytes"], "minimized": again["input"]["bytes"]}})
    return 0 if preserved else 1


def _report(cwd: Path, spelled: Path, args: argparse.Namespace) -> int:
    base = _results(cwd, spelled, args.results_dir)
    folder = base / args.run if workspace.valid_run_id(args.run) and (base / args.run).is_dir() else workspace.confined(cwd, args.run, "--run", spelled)
    for name, kind in (("fuzz.json", "run"), ("reproduce.json", "reproduction"), ("minimize.json", "minimization"), ("build.json", "build")):
        if (folder / name).is_file():
            doc = json.loads((folder / name).read_text(encoding="utf-8"))
            (folder / "report.md").write_text(_report_text(kind, doc), encoding="utf-8", newline="\n")
            _emit({"format": FORMAT, "kind": "vera-fuzz-summary", "runId": doc.get("runId"), "state": doc.get("state"), "verdict": doc.get("verdict")})
            if doc.get("state") != "completed":
                return 3
            return 1 if doc.get("findings") or doc.get("finding") and kind != "minimization" else 0
    raise refuse("run", f"'{args.run[:120]}' is not a fuzzing run folder.")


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
        if operation == "build":
            return _build(cwd, spelled, args, run_id)
        if operation == "run":
            return _run(cwd, spelled, args, run_id)
        if operation == "reproduce":
            return _reproduce(cwd, spelled, args, run_id)
        if operation == "minimize":
            return _minimize(cwd, spelled, args, run_id)
        return _report(cwd, spelled, args)
    except workspace.PathRefused as error:
        _emit({"format": FORMAT, "kind": "vera-fuzz-error", "operation": operation, "errors": [Problem("path", str(error)).json()]})
        return 2
    except Refused as error:
        _emit({"format": FORMAT, "kind": "vera-fuzz-error", "operation": operation, "errors": [p.json() for p in error.problems[:20]]})
        return 2
    except Exception as error:  # noqa: BLE001 - an error document, never a traceback
        _emit({"format": FORMAT, "kind": "vera-fuzz-error", "operation": operation, "errors": [Problem("internal", f"{type(error).__name__}: {error}").json()]})
        return 3
