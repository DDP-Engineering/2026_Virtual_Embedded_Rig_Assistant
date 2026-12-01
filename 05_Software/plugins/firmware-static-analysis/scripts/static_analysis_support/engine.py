"""The pinned clang-tidy: where it is, its version and checks, and one unit's run (never through a shell)."""

from __future__ import annotations

import json
import os
import platform
import re
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import exportyaml
from .errors import refuse

PROFILES = {
    "default": "clang-analyzer-*,-clang-analyzer-security.insecureAPI.DeprecatedOrUnsafeBufferHandling,bugprone-*,"
               "-bugprone-easily-swappable-parameters,-bugprone-reserved-identifier,-bugprone-macro-parentheses",
    "security": "clang-analyzer-*,bugprone-*,-bugprone-easily-swappable-parameters,cert-*",
}
PROFILES["strict"] = PROFILES["security"] + ",misc-*,performance-*,portability-*,readability-*,cppcoreguidelines-*"
OUTPUT_TAIL = 256 * 1024


def locate() -> list[str]:
    """The engine's argv prefix: STATIC_ANALYSIS_CLANG_TIDY (a path or a JSON argv), else the clang_tidy package."""
    given = os.environ.get("STATIC_ANALYSIS_CLANG_TIDY")
    if given:
        if given.startswith("["):
            try:
                argv = json.loads(given)
            except json.JSONDecodeError as error:
                raise refuse("engine-missing", "STATIC_ANALYSIS_CLANG_TIDY is not a JSON argv.") from error
            if isinstance(argv, list) and argv and all(isinstance(a, str) for a in argv):
                return argv
            raise refuse("engine-missing", "STATIC_ANALYSIS_CLANG_TIDY is not a JSON argv.")
        if Path(given).is_file():
            return [given]
        raise refuse("engine-missing", "STATIC_ANALYSIS_CLANG_TIDY does not name a file.")
    try:
        import clang_tidy  # type: ignore[import-not-found]  # noqa: PLC0415 - the engine is imported only when needed
    except ImportError as error:
        raise refuse("engine-missing", "The pinned clang-tidy package is not installed; choose Install programs on the plugin page.") from error
    path = Path(str(clang_tidy.__file__ or ".")).parent / "data" / "bin" / ("clang-tidy.exe" if os.name == "nt" else "clang-tidy")
    if not path.is_file():
        raise refuse("engine-missing", "The clang-tidy package holds no clang-tidy executable for this platform.")
    return [str(path)]


def _run(argv: list[str], timeout: float, cwd: str | None = None) -> tuple[int, str]:
    done = subprocess.run(argv, capture_output=True, timeout=timeout, cwd=cwd, check=False, stdin=subprocess.DEVNULL)
    return done.returncode, (done.stdout + done.stderr).decode("utf-8", errors="replace")


def version(engine: list[str]) -> str:
    try:
        code, text = _run([*engine, "--version"], 60)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise refuse("engine-missing", f"clang-tidy did not start: {type(error).__name__}.") from error
    found = re.search(r"LLVM version (\d+\.\d+\.\d+)", text)
    if code != 0 or not found:
        raise refuse("engine-missing", "clang-tidy --version gave no LLVM version.")
    return found.group(1)


def list_checks(engine: list[str], config: Path) -> list[str]:
    code, text = _run([*engine, "--list-checks", f"--config-file={config}"], 120, cwd=str(config.parent))
    if code != 0:
        raise refuse("checks", f"clang-tidy could not list the checks: {text.strip()[:300]}")
    lines = text.split("Enabled checks:", 1)[-1].splitlines()
    return sorted({line.strip() for line in lines if line.strip() and not line.strip().startswith("No checks")})


def yaml_text(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def config_text(checks: str, header_filter: str, options: list[tuple[str, str]]) -> str:
    lines = [f"Checks: {yaml_text(checks)}", "WarningsAsErrors: ''", f"HeaderFilterRegex: {yaml_text(header_filter)}",
             "SystemHeaders: false"]
    if options:
        lines.append("CheckOptions:")
        lines += [f"  {yaml_text(k)}: {yaml_text(v)}" for k, v in options]
    return "\n".join(lines) + "\n"


def header_filter(project: Path) -> str:
    """A regex for files in the project folder, whatever separator clang reports (and any letter case on Windows)."""
    out: list[str] = []
    for c in project.as_posix().rstrip("/"):
        if c == "/":
            out.append(r"[/\\]")
        elif os.name == "nt" and c.isalpha():
            out.append(f"[{c.lower()}{c.upper()}]")
        else:
            out.append(re.escape(c))
    return "^" + "".join(out) + r"[/\\]"


@dataclass
class UnitResult:
    status: str
    reason: str = ""
    duration_ms: int = 0
    diagnostics: list[dict[str, Any]] = field(default_factory=list)
    errors: list[dict[str, Any]] = field(default_factory=list)
    nolint: int = 0


_SUPPRESSED = re.compile(r"Suppressed \d+ warnings \(([^)]*)\)")
_ERROR_LINE = re.compile(r"^(.*?):(\d+):(\d+): (?:fatal )?error: (.*)$", re.M)


def _tail(path: Path) -> str:
    try:
        with path.open("rb") as handle:
            handle.seek(max(0, path.stat().st_size - OUTPUT_TAIL))
            return handle.read().decode("utf-8", errors="replace")
    except OSError:
        return ""


def run_unit(engine: list[str], config: Path, export: Path, log: Path, source: Path, directory: str, arguments: list[str], timeout: float) -> UnitResult:
    """One unit. clang-tidy's output goes to `log` (memory stays bounded); a malformed export fails this unit only."""
    started = time.monotonic()
    argv = [*engine, f"--config-file={config}", f"--export-fixes={export}", str(source), "--", *arguments]
    try:
        with log.open("wb") as out:
            code = subprocess.run(argv, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, timeout=timeout, cwd=directory, check=False).returncode
    except subprocess.TimeoutExpired:
        return UnitResult("timeout", "unit-timeout", int((time.monotonic() - started) * 1000))
    except OSError as error:
        return UnitResult("failed", "engine-error", errors=[{"message": f"clang-tidy did not start: {error.strerror or error}."}])
    elapsed = int((time.monotonic() - started) * 1000)
    text = _tail(log)
    nolint = 0
    for match in _SUPPRESSED.finditer(text):
        found = re.search(r"(\d+) NOLINT", match.group(1))
        nolint += int(found.group(1)) if found else 0
    try:
        diagnostics: list[dict[str, Any]] = []
        if export.is_file():
            document = exportyaml.load(export.read_text(encoding="utf-8", errors="replace"))
            if document is not None and not isinstance(document, dict):
                raise ValueError("the export is not a mapping")
            raw = (document or {}).get("Diagnostics") or []
            if not isinstance(raw, list):
                raise ValueError("Diagnostics is not a list")
            diagnostics = [d for d in raw if isinstance(d, dict) and isinstance(d.get("DiagnosticMessage") or {}, dict)]
    except (ValueError, OSError) as error:
        return UnitResult("failed", "engine-output", elapsed, errors=[{"message": f"The engine's export could not be read: {error}."}], nolint=nolint)
    errors = [d for d in diagnostics if d.get("DiagnosticName") == "clang-diagnostic-error" or (d.get("Level") == "Error" and str(d.get("DiagnosticName", "")).startswith("clang-diagnostic"))]
    findings = [d for d in diagnostics if d not in errors]
    if errors or code != 0:
        listed = [{"message": str((e.get("DiagnosticMessage") or {}).get("Message") or "")[:500], "path": (e.get("DiagnosticMessage") or {}).get("FilePath"),
                   "offset": (e.get("DiagnosticMessage") or {}).get("FileOffset")} for e in errors]
        if not listed:
            listed = [{"message": m.group(4)[:500], "file": m.group(1), "line": int(m.group(2)), "column": int(m.group(3))} for m in _ERROR_LINE.finditer(text)]
        if not listed:
            listed = [{"message": f"clang-tidy exited with {code}: {text.strip()[-400:]}"}]
        return UnitResult("failed", "parse-error" if errors or _ERROR_LINE.search(text) else "engine-error", elapsed, [], listed[:20], nolint)
    return UnitResult("analyzed", "", elapsed, findings, [], nolint)


def platform_text() -> str:
    return f"{sys.platform}-{platform.machine().lower()}"
