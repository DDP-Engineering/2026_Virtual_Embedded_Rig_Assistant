"""Checks before any compiler runs (spec REQ-DATA-19157fe0 section 3): the harness entry point, no `main`, and no
MCU dependence (device headers, register addresses, inline assembly). Text only; nothing runs."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from . import workspace
from .errors import Refused, Problem, refuse

SOURCE_BYTES = 2 * 1024 * 1024
C_SUFFIXES = {".c"}
CXX_SUFFIXES = {".cc", ".cpp", ".cxx"}
DEFINE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*(=[ -~]{0,200})?")
STANDARDS = {"c99", "c11", "c17", "gnu11", "gnu17", "c++14", "c++17", "c++20"}
# One pass in source order, so a "/*" inside a string is a string and a quote inside a comment is a comment.
_TOKENS = re.compile(r'"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'|//[^\n]*|/\*.*?\*/', re.S)
_INCLUDE = re.compile(r'^[ \t]*#[ \t]*include[ \t]*[<"]([^>"\n]+)[>"]', re.M)
_DEVICE_NAMES = re.compile(r"(?:^|/)(?:stm32\w*|esp_\w*|FreeRTOS|nrf\w*|Arduino|core_cm\w*|cmsis\w*)(?:\.h)?$", re.I)
_DEVICE_DIRS = ("freertos/", "driver/", "hal/", "avr/", "zephyr/", "pico/", "hardware/")
_REGISTER = re.compile(r"\(\s*(?:const\s+)?(?:volatile\s+)?[A-Za-z_][\w\s]*\*\s*\)\s*\(?\s*0[xX][0-9A-Fa-f]+")
_ASM = re.compile(r"\b(?:__asm__|__asm|asm)\b")
_ENTRY = re.compile(r"\bLLVMFuzzerTestOneInput\s*\([^)]*\)\s*\{")
_MAIN = re.compile(r"\b(?:int|void)\s+main\s*\([^)]*\)\s*\{")


def _blank(match: re.Match[str]) -> str:
    """Replace a comment or string by spaces, keeping its newlines so line numbers stay true."""
    return re.sub(r"[^\n]", " ", match.group(0))


def _line(text: str, offset: int) -> int:
    return text.count("\n", 0, offset) + 1


def read(cwd: Path, spelled: Path, raw: str, option: str) -> tuple[Path, str]:
    path = workspace.regular_file(cwd, raw, option, spelled)
    if path.suffix.lower() not in C_SUFFIXES | CXX_SUFFIXES:
        raise refuse("source", f"{option} '{raw[:120]}' is not a C or C++ source (.c .cc .cpp .cxx).")
    if path.stat().st_size > SOURCE_BYTES:
        raise refuse("source", f"{option} '{raw[:120]}' is larger than 2 MiB.")
    return path, path.read_text(encoding="utf-8", errors="replace")


def _strip(text: str, keep_strings: bool) -> str:
    def replace(match: re.Match[str]) -> str:
        token = match.group(0)
        if keep_strings and token[0] in "\"'":
            return token
        return _blank(match)
    return _TOKENS.sub(replace, text)


def mcu_reasons(shown: str, text: str) -> list[dict[str, Any]]:
    reasons = []
    no_comments = _strip(text, keep_strings=True)
    for match in _INCLUDE.finditer(no_comments):
        name = match.group(1).strip().replace("\\", "/")
        if _DEVICE_NAMES.search(name) or name.lower().startswith(_DEVICE_DIRS):
            reasons.append({"file": shown, "line": _line(text, match.start()), "reason": "device-header", "detail": name})
    code = _strip(text, keep_strings=False)
    for match in _REGISTER.finditer(code):
        reasons.append({"file": shown, "line": _line(text, match.start()), "reason": "register-address", "detail": " ".join(match.group(0).split())[:80]})
    for match in _ASM.finditer(code):
        reasons.append({"file": shown, "line": _line(text, match.start()), "reason": "inline-assembly", "detail": match.group(0)})
    return sorted(reasons, key=lambda r: (r["file"], r["line"]))


def code_of(text: str) -> str:
    return _strip(text, keep_strings=False)


def inspect(cwd: Path, spelled: Path, harness_raw: str, sources_raw: list[str]) -> dict[str, Any]:
    harness, harness_text = read(cwd, spelled, harness_raw, "--harness")
    files = [(harness, harness_text, workspace.relative(cwd, harness))]
    for raw in sources_raw:
        path, text = read(cwd, spelled, raw, "--source")
        files.append((path, text, workspace.relative(cwd, path)))
    entry = len(_ENTRY.findall(code_of(harness_text)))
    mains = [shown for _, text, shown in files if _MAIN.search(code_of(text))]
    reasons = [r for _, text, shown in files for r in mcu_reasons(shown, text)]
    problems = []
    if entry != 1:
        problems.append(f"the harness defines LLVMFuzzerTestOneInput {entry} times; it must define it exactly once")
    if mains:
        problems.append(f"{', '.join(mains)} define main; libFuzzer provides it")
    return {"harness": files[0][2], "sources": [shown for _, _, shown in files[1:]], "entryPoints": entry, "mains": mains,
            "mcuDependent": reasons, "harnessProblems": problems, "supported": not problems and not reasons,
            "files": files}


def ensure_supported(result: dict[str, Any]) -> None:
    if result["harnessProblems"]:
        raise Refused([Problem("harness-invalid", "; ".join(result["harnessProblems"]))])
    if result["mcuDependent"]:
        listed = ", ".join(f"{r['file']}:{r['line']} {r['reason']}" for r in result["mcuDependent"][:10])
        raise Refused([Problem("mcu-dependent", f"The module depends on an MCU and does not run on this computer: {listed}. "
                                                 "Fuzz the portable part behind an interface instead.")])


def defines(values: list[str]) -> list[str]:
    for value in values:
        if not DEFINE.fullmatch(value):
            raise refuse("define", f"--define takes NAME or NAME=VALUE with printable text; '{value[:60]}' is not.")
    return values
