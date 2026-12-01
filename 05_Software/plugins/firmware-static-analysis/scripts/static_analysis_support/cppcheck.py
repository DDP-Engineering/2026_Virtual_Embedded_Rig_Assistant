"""The second engine: the pinned cppcheck (spec REQ-DATA-4dccfd8a section 9).

cppcheck reads a compile database the helper writes from the queued units and their rebuilt arguments, so it sees
exactly what clang-tidy sees and never a recorded flag the allow-list refused. One run per analysis, XML version 2 on
stderr, the active checkers from its checkers report. Never through a shell.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import xml.etree.ElementTree as ElementTree
from collections import Counter
from pathlib import Path
from typing import Any

from .compdb import Unit
from .errors import refuse

CLASSES = {"default": "warning,performance,portability,missingInclude",
           "security": "warning,style,performance,portability,missingInclude",
           "strict": "warning,style,performance,portability,missingInclude"}
SEVERITY = {"error": "high", "warning": "medium"}
UNIT_FAILURES = {"missingInclude": "missing-include", "syntaxError": "parse-error", "preprocessorErrorDirective": "parse-error",
                 "internalError": "engine-error", "cppcheckError": "engine-error", "unknownMacro": "parse-error"}
NOTES = {"missingIncludeSystem", "checkersReport", "toomanyconfigs", "normalCheckLevelMaxBranches", "noValidConfiguration",
         "unmatchedSuppression", "information"}
MAX_SECONDS = 3600
MIN_SECONDS = 60  # cppcheck's start-up and whole-program pass on a single small unit
XML_BYTES = 200 * 1024 * 1024


def locate() -> list[str]:
    given = os.environ.get("STATIC_ANALYSIS_CPPCHECK")
    if given:
        if given.startswith("["):
            try:
                argv = json.loads(given)
            except json.JSONDecodeError as error:
                raise refuse("engine-missing", "STATIC_ANALYSIS_CPPCHECK is not a JSON argv.") from error
            if isinstance(argv, list) and argv and all(isinstance(a, str) for a in argv):
                return argv
            raise refuse("engine-missing", "STATIC_ANALYSIS_CPPCHECK is not a JSON argv.")
        if Path(given).is_file():
            return [given]
        raise refuse("engine-missing", "STATIC_ANALYSIS_CPPCHECK does not name a file.")
    try:
        import cppcheck  # type: ignore[import-not-found]  # noqa: PLC0415 - only when the engine is selected
    except ImportError as error:
        raise refuse("engine-missing", "The pinned cppcheck package is not installed; choose Install dependencies on the plugin page.") from error
    path = Path(str(cppcheck.__file__ or ".")).parent / "Cppcheck" / ("cppcheck.exe" if os.name == "nt" else "cppcheck")
    if not path.is_file():
        raise refuse("engine-missing", "The cppcheck package holds no cppcheck executable for this platform.")
    return [str(path)]


def version(argv: list[str]) -> str:
    try:
        done = subprocess.run([*argv, "--version"], capture_output=True, timeout=60, check=False, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise refuse("engine-missing", f"cppcheck did not start: {type(error).__name__}.") from error
    found = re.search(r"Cppcheck (\d+\.\d+(?:\.\d+)?)", done.stdout.decode("utf-8", errors="replace"))
    if done.returncode != 0 or not found:
        raise refuse("engine-missing", "cppcheck --version gave no version.")
    return found.group(1)


def platform_of(unit: Unit) -> str:
    triple = unit.triple or ""
    if unit.kind == "arm":
        return "arm64-wchar_t4" if triple.startswith("aarch64") else "arm32-wchar_t4"
    if unit.kind == "riscv":
        return "riscv64" if triple.startswith("riscv64") else "riscv32"
    if unit.kind == "avr":
        return "avr8"
    if unit.kind == "host":
        return "native"
    return "unix32"


def _key(path: str | Path) -> str:
    return os.path.normcase(os.path.normpath(str(path)))


def run(argv_prefix: list[str], folder: Path, queue: list[Unit], profile: str, jobs: int, unit_timeout: int) -> dict[str, Any]:
    """Run cppcheck over the queued units; return per-unit results, located diagnostics, active checkers and notes."""
    platforms = Counter(platform_of(u) for u in queue)
    platform = platforms.most_common(1)[0][0] if platforms else "native"
    project = folder / "cppcheck-project.json"
    entries = []
    for u in queue:
        assert u.source is not None
        driver = "c++" if u.cxx or u.source.suffix.lower() in (".cc", ".cpp", ".cxx", ".c++", ".hpp") else "cc"
        entries.append({"directory": u.directory, "file": str(u.source), "arguments": [driver, *u.kept, "-c", str(u.source)]})
    project.write_text(json.dumps(entries, indent=1) + "\n", encoding="utf-8", newline="\n")
    (folder / "cppcheck-build").mkdir(exist_ok=True)
    checkers_file = folder / "cppcheck-checkers.txt"
    xml_file = folder / "cppcheck.xml"
    argv = [*argv_prefix, f"--project={project}", f"--enable={CLASSES[profile]}", f"--platform={platform}", "--xml", "--xml-version=2",
            f"--checkers-report={checkers_file}", f"--cppcheck-build-dir={folder / 'cppcheck-build'}", f"-j{jobs}", "--quiet"]
    timeout = min(MAX_SECONDS, max(MIN_SECONDS, unit_timeout * max(1, len(queue))))
    by_source = {_key(u.source): u for u in queue if u.source is not None}
    result: dict[str, Any] = {"platform": platform, "platformMismatch": [u.shown for u in queue if platform_of(u) != platform],
                              "units": {}, "diagnostics": [], "checkers": [], "notes": 0, "argv": argv}
    try:
        with xml_file.open("wb") as out:
            done = subprocess.run(argv, cwd=folder, stdout=subprocess.DEVNULL, stderr=out, stdin=subprocess.DEVNULL, timeout=timeout, check=False)
    except subprocess.TimeoutExpired:
        result["units"] = {u.id: {"status": "timeout", "reason": "engine-timeout"} for u in queue}
        return result
    except OSError as error:
        result["units"] = {u.id: {"status": "failed", "reason": "engine-error", "errors": [{"message": f"cppcheck did not start: {error}"}]} for u in queue}
        return result

    def all_failed(message: str) -> dict[str, Any]:
        result["units"] = {u.id: {"status": "failed", "reason": "engine-output", "errors": [{"message": message}]} for u in queue}
        result["diagnostics"] = []
        return result

    try:
        if xml_file.stat().st_size > XML_BYTES:
            return all_failed(f"cppcheck's output is larger than {XML_BYTES // (1024 * 1024)} MiB.")
        root = ElementTree.parse(xml_file).getroot()
    except (ElementTree.ParseError, OSError) as error:
        return all_failed(f"cppcheck's XML could not be read ({error}); exit {done.returncode}")
    failures: dict[str, dict[str, Any]] = {}

    def fail(u: Unit, reason: str, error: dict[str, Any]) -> None:
        entry = failures.setdefault(u.id, {"status": "failed", "reason": reason, "errors": []})
        if len(entry["errors"]) < 20:
            entry["errors"].append(error)

    try:
        for element in root.iter("error"):
            id_ = element.get("id") or "unknown"
            locations = [(loc.get("file") or "", int(loc.get("line") or 0), int(loc.get("column") or 0), loc.get("info"))
                         for loc in element.findall("location")]
            message = element.get("msg") or element.get("verbose") or ""
            if id_ in UNIT_FAILURES:
                error = {"message": message[:500], **({"file": locations[0][0], "line": locations[0][1]} if locations else {})}
                target = by_source.get(_key(locations[0][0])) if locations else None
                if target is not None:
                    fail(target, UNIT_FAILURES[id_], error)
                else:
                    # Reported in a header or without a location: every unit could depend on it, so none counts as
                    # analysed by cppcheck.
                    for u in queue:
                        fail(u, UNIT_FAILURES[id_], error)
                continue
            if id_ in NOTES or element.get("severity") == "information" or not locations:
                result["notes"] += 1
                continue
            cwe = element.get("cwe")
            result["diagnostics"].append({"id": id_, "severity": element.get("severity") or "style", "message": message,
                                          "cwe": int(cwe) if cwe and cwe.isdigit() and cwe != "0" else None, "locations": locations})
    except (TypeError, ValueError) as error:
        return all_failed(f"cppcheck's XML holds an unusable value ({error}).")
    processed = _processed(folder / "cppcheck-build")
    for u in queue:
        if u.id in failures:
            result["units"][u.id] = failures[u.id]
        elif processed is not None and _key(u.source) not in processed:
            result["units"][u.id] = {"status": "failed", "reason": "not-processed", "errors": [{"message": "cppcheck produced no result for this unit."}]}
        else:
            result["units"][u.id] = {"status": "analyzed"}
    try:
        text = checkers_file.read_text(encoding="utf-8", errors="replace")
        result["checkers"] = sorted({match.group(1) for match in re.finditer(r"^Yes\s+(\S+)", text, re.M)})
    except OSError:
        result["checkers"] = []
    return result


def _processed(build_dir: Path) -> set[str] | None:
    """Sources cppcheck processed: files.txt of its build folder lists `<dump>:::<source>` and the dump must exist."""
    listing = build_dir / "files.txt"
    if not listing.is_file():
        return None
    out = set()
    for line in listing.read_text(encoding="utf-8", errors="replace").splitlines():
        dump, sep, source = line.partition(":::")
        if sep and (build_dir / dump.split(":")[0]).is_file():
            out.add(_key(source))
    return out


def checks(argv: list[str]) -> list[str]:
    """Every check id this cppcheck can report (`--errorlist`)."""
    try:
        done = subprocess.run([*argv, "--errorlist"], capture_output=True, timeout=120, check=False, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise refuse("checks", f"cppcheck --errorlist failed: {type(error).__name__}.") from error
    return sorted({f"cppcheck:{m}" for m in re.findall(r'<error id="([^"]+)"', done.stdout.decode("utf-8", errors="replace"))})
