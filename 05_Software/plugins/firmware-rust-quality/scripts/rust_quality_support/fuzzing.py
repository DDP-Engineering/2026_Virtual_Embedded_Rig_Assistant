"""cargo-fuzz runs on Linux (spec REQ-DATA-47799708 section 6): argument lists and the reading of libFuzzer's output
with Rust panics."""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

from . import workspace

_PANIC = re.compile(r"panicked at (?P<file>[^\n']+?):(?P<line>\d+):(?P<column>\d+):[ \t]*\r?\n(?P<message>[^\n]*)")
_PANIC_OLD = re.compile(r"panicked at '(?P<message>[^\n]*)', (?P<file>[^\n]+?):(?P<line>\d+):(?P<column>\d+)")
_TIMEOUT = re.compile(r"ERROR: libFuzzer: timeout after (\d+) seconds")
_OOM = re.compile(r"ERROR: libFuzzer: (out-of-memory[^\n]*?)\s*$", re.MULTILINE)
_SANITIZER = re.compile(r"ERROR: (AddressSanitizer|MemorySanitizer|ThreadSanitizer|LeakSanitizer): ([\w-]+)")
_DEADLY = re.compile(r"ERROR: libFuzzer: (deadly signal|fuzz target exited|crash[^\n]*)")
_ARTIFACT = re.compile(r"Test unit written to (\S+)")
_EXECUTED = re.compile(r"stat::number_of_executed_units:\s*(\d+)")
_RSS = re.compile(r"stat::peak_rss_mb:\s*(\d+)")
_DONE = re.compile(r"Done (\d+) runs in (\d+) second")


def run_argv(cargo: list[str], target: str, fuzz_dir: Path, target_dir: Path, inputs: list[str], libfuzzer: list[str]) -> list[str]:
    return [*cargo, "+nightly", "fuzz", "run", "--fuzz-dir", str(fuzz_dir), "--target-dir", str(target_dir), target, *inputs, "--", *libfuzzer]


def _panic_file(raw: str, project: Path, fuzz_dir: Path) -> tuple[str, str]:
    """(project-relative file or the raw text, class): a panic in the fuzz folder is the harness's, one in the project
    the application's, anything else (the standard library, a dependency) unknown."""
    path = Path(raw)
    candidates = [path] if path.is_absolute() else [fuzz_dir / path, project / path]
    for candidate in candidates:
        resolved = Path(os.path.normpath(candidate))
        if resolved.is_file() and workspace.inside(project, resolved):
            shown = workspace.relative(project, resolved)
            return shown, "harness" if workspace.inside(fuzz_dir, resolved) else "application"
    return raw, "unknown"


def parse(log: str, project: Path, fuzz_dir: Path) -> dict[str, Any]:
    findings: list[dict[str, Any]] = []
    timeout = _TIMEOUT.search(log)
    oom = _OOM.search(log)
    panic = _PANIC.search(log)
    old = None if panic else _PANIC_OLD.search(log)
    sanitizer = _SANITIZER.search(log)
    if timeout:
        findings.append({"type": "timeout", "class": "resource", "summary": f"an input ran longer than {timeout.group(1)} s"})
    elif oom:
        findings.append({"type": "oom", "class": "resource", "summary": oom.group(1)})
    elif panic or old:
        found = panic or old
        assert found is not None
        file, klass = _panic_file(found.group("file"), project, fuzz_dir)
        message = found.group("message").strip()
        findings.append({"type": "crash", "class": klass, "summary": f"panic: {message}"[:500],
                         "panic": {"message": message[:1000], "file": file, "line": int(found.group("line")), "column": int(found.group("column"))}})
    elif sanitizer:
        findings.append({"type": "crash", "class": "unknown", "summary": f"{sanitizer.group(1)}: {sanitizer.group(2)}"})
    elif _DEADLY.search(log):
        deadly = _DEADLY.search(log)
        assert deadly is not None
        findings.append({"type": "crash", "class": "unknown", "summary": deadly.group(1)})
    stats: dict[str, Any] = {}
    executed = _EXECUTED.search(log)
    if executed:
        stats["executions"] = int(executed.group(1))
    rss = _RSS.search(log)
    if rss:
        stats["peakRssMb"] = int(rss.group(1))
    artifact = _ARTIFACT.search(log)
    return {"findings": findings, "stats": stats, "artifact": artifact.group(1) if artifact else None, "done": bool(_DONE.search(log))}
