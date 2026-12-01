"""Findings from libFuzzer and sanitizer output (spec REQ-DATA-19157fe0 section 5)."""

from __future__ import annotations

import re
from typing import Any

_FRAME = re.compile(r"^\s*#(\d+) 0x[0-9a-fA-F]+ in (\S+?)(?:\(.*?\))? (.+?):(\d+)(?::(\d+))?\s*$")
_ARTIFACT = re.compile(r"Test unit written to (\S+)")
_ASAN = re.compile(r"ERROR: (AddressSanitizer|LeakSanitizer|MemorySanitizer|ThreadSanitizer): ([\w-]+)")
_UBSAN = re.compile(r"^(.+?):(\d+):(\d+): runtime error: (.*)$", re.M)
_OOM = re.compile(r"ERROR: libFuzzer: (out-of-memory[^\n]*?)\s*$", re.M)
_STAT = re.compile(r"stat::(\w+):\s+(\d+)")
_COVERAGE = re.compile(r"cov: (\d+) ft: (\d+)")
_DONE = re.compile(r"Done (\d+) runs in (\d+) second")


def _norm(path: str) -> str:
    return path.replace("\\", "/")


def _project(file: str, harness: str, sources: list[str]) -> tuple[str | None, str | None]:
    """(class, project-relative path) of a frame's file when it is one of the project's files."""
    path = _norm(file).lower()
    for rel in sources:
        if path.endswith("/" + _norm(rel).lower()) or path == _norm(rel).lower():
            return "application", rel
    if path.endswith("/" + _norm(harness).lower()) or path == _norm(harness).lower():
        return "harness", harness
    return None, None


def frames(text: str, start: int) -> list[dict[str, Any]]:
    """The first stack after `start`."""
    out: list[dict[str, Any]] = []
    seen = False
    for line in text[start:].splitlines():
        if not re.match(r"^\s*#\d+ ", line):
            if seen:
                break  # the first line after the stack ends it
            continue
        seen = True
        match = _FRAME.match(line)
        if match:  # a frame without file:line (a system library) is skipped, not the end of the stack
            out.append({"function": match.group(2), "file": match.group(3).strip(), "line": int(match.group(4))})
        if len(out) >= 32:
            break
    return out


def parse(text: str, harness: str, sources: list[str]) -> dict[str, Any]:
    finding: dict[str, Any] | None = None
    start = 0
    if "ERROR: libFuzzer: timeout" in text:
        start = text.index("ERROR: libFuzzer: timeout")
        finding = {"type": "timeout", "sanitizer": None, "summary": "timeout"}
    elif _OOM.search(text):
        match = _OOM.search(text)
        assert match is not None
        start = match.start()
        finding = {"type": "oom", "sanitizer": None, "summary": match.group(1)}
    elif _ASAN.search(text):
        match = _ASAN.search(text)
        assert match is not None
        start = match.start()
        kind = "leak" if match.group(1) == "LeakSanitizer" else "crash"
        finding = {"type": kind, "sanitizer": match.group(1), "summary": "memory leak" if kind == "leak" else match.group(2)}
    elif _UBSAN.search(text):
        match = _UBSAN.search(text)
        assert match is not None
        start = match.start()
        finding = {"type": "crash", "sanitizer": "UndefinedBehaviorSanitizer", "summary": match.group(4)[:200],
                   "_location": {"function": None, "file": match.group(1), "line": int(match.group(2))}}
    elif "ERROR: libFuzzer: deadly signal" in text:
        start = text.index("ERROR: libFuzzer: deadly signal")
        finding = {"type": "crash", "sanitizer": None, "summary": "deadly signal"}
    elif "ERROR: libFuzzer: fuzz target exited" in text:
        start = text.index("ERROR: libFuzzer: fuzz target exited")
        finding = {"type": "crash", "sanitizer": None, "summary": "fuzz target exited"}
    findings = []
    if finding is not None:
        stack = frames(text, start)
        location = finding.pop("_location", None)
        if not stack and location:
            stack = [location]
        top = None
        cls = None
        for frame in stack:
            cls, rel = _project(frame["file"], harness, sources)
            if cls:
                top = {"function": frame["function"], "file": rel, "line": frame["line"]}
                break
        if finding["type"] in ("timeout", "oom"):
            finding["class"] = "resource"
        elif finding["summary"] == "fuzz target exited":
            finding["class"] = cls or "harness"  # exit() called by the module is the module's; with no project frame, the harness's
        else:
            finding["class"] = cls or "unknown"
        finding["frames"] = stack
        finding["topProjectFrame"] = top
        findings.append(finding)
    artifacts = _ARTIFACT.findall(text)
    stats: dict[str, Any] = {}
    for name, value in _STAT.findall(text):
        if name == "number_of_executed_units":
            stats["executions"] = int(value)
        elif name == "peak_rss_mb":
            stats["peakRssMb"] = int(value)
    done = _DONE.findall(text)
    if done and "executions" not in stats:
        stats["executions"] = int(done[-1][0])
    coverage = _COVERAGE.findall(text)
    if coverage:
        stats["coverage"], stats["features"] = int(coverage[-1][0]), int(coverage[-1][1])
    return {"findings": findings, "artifact": artifacts[-1] if artifacts else None, "stats": stats}
