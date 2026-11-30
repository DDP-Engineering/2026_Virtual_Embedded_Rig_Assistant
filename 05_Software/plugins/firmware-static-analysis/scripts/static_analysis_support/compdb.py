"""Compile database rules (spec REQ-DATA-4dccfd8a section 3): entries, scope, compiler families and the argument
allow-list. Nothing here runs a program: a recorded command is only split into words and judged.
"""

from __future__ import annotations

import json
import os
import re
import shlex
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import workspace
from .errors import refuse

DB_BYTES = 256 * 1024 * 1024
DB_ENTRIES = 100_000
RSP_BYTES = 1024 * 1024
RSP_DEPTH = 3
ARGUMENTS = 20_000
C_FAMILY = {".c", ".cc", ".cpp", ".cxx", ".c++", ".C", ".h", ".hpp"}
CXX_SOURCE = {".cc", ".cpp", ".cxx", ".c++", ".C", ".hpp"}
DRIVERS = ("gcc", "cc", "g++", "c++", "clang", "clang++")
CXX_DRIVERS = ("g++", "c++", "clang++")
WRAPPERS = ("ccache", "sccache")
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")

# Forms that take a value, joined (-Ifoo) or as the next word (-I foo).
_VALUE_KEPT = ("-D", "-U", "-I", "-isystem", "-iquote", "-idirafter", "-include", "-imacros", "-isysroot")
# Joined spellings (-Ifoo, -isystemfoo) are accepted only for these; -include-pch and friends are other options.
_JOINED = ("-D", "-U", "-I", "-isystem", "-iquote", "-idirafter")
_PATH_OPTIONS = ("-I", "-isystem", "-iquote", "-idirafter", "-isysroot")
_EXACT_KEPT = {"-ansi", "-pthread", "-nostdinc", "-nostdinc++", "-ffreestanding", "-fno-builtin", "-fsigned-char",
               "-fno-signed-char", "-funsigned-char", "-fno-unsigned-char", "-fshort-enums", "-fshort-wchar",
               "-fexceptions", "-fno-exceptions", "-frtti", "-fno-rtti", "-fms-extensions", "-fcommon", "-fno-common",
               "-fgnu89-inline"}
_PREFIX_KEPT = ("-std=", "-fno-builtin-", "--sysroot=", "--target=")
_LANGUAGES = {"c", "c++", "c-header", "c++-header"}
_FAMILY_FLAGS = {
    "arm": (("-mcpu=", "-march=", "-mtune=", "-mfloat-abi=", "-mfpu="), {"-mthumb", "-marm", "-mlittle-endian", "-mbig-endian"}),
    "riscv": (("-march=", "-mabi=", "-mcmodel="), set()),
    "avr": (("-mmcu=",), set()),
    "host": (("-march=",), {"-m32", "-m64"}),
}
_REFUSED_PREFIX = ("-fplugin", "-fpass-plugin", "-Wl,", "-Wp,", "-Wa,", "--config", "-B", "-specs", "--specs", "-fprofile-use")
_REFUSED_EXACT = {"-Xclang", "-Xpreprocessor", "-Xassembler", "-Xlinker", "-load", "-wrapper"}
_DROPPED_WITH_VALUE = {"-o", "-MF", "-MT", "-MQ", "-arch", "-aux-info"}


@dataclass
class Unit:
    id: str
    entry: int
    directory: str
    file: str  # as the entry names it
    source: Path | None  # absolute, normalised
    shown: str  # project-relative with '/', or absolute
    compiler: str = ""
    resolved_compiler: Path | None = None
    family: str = ""
    kind: str = ""  # arm | riscv | avr | xtensa | host | other
    triple: str = ""
    target: str = ""
    cxx: bool = False
    in_scope: bool = False
    status: str = ""
    reason: str = ""
    kept: list[str] = field(default_factory=list)
    dropped: list[str] = field(default_factory=list)
    refused: list[str] = field(default_factory=list)
    query_flags: list[str] = field(default_factory=list)
    defines: list[str] = field(default_factory=list)
    include_dirs: list[str] = field(default_factory=list)
    errors: list[dict[str, Any]] = field(default_factory=list)


def database_path(cwd: Path, spelled: Path, raw: str) -> Path:
    resolved = workspace.confined(cwd, raw, "--compile-db", spelled)
    if resolved.is_dir():
        resolved = resolved / "compile_commands.json"
    if not resolved.is_file():
        raise refuse("compile-db", f"--compile-db '{raw[:120]}' is not a compile_commands.json file or a folder holding one.")
    return resolved


def load(path: Path) -> tuple[list[Any], bytes]:
    try:
        if path.stat().st_size > DB_BYTES:
            raise refuse("compile-db", f"The compile database is larger than {DB_BYTES // (1024 * 1024)} MiB.")
        data = path.read_bytes()
        entries = json.loads(data.decode("utf-8-sig"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refuse("compile-db", f"The compile database cannot be read as JSON: {type(error).__name__}.") from error
    if not isinstance(entries, list):
        raise refuse("compile-db", "A compile database is a JSON array of entries.")
    if len(entries) > DB_ENTRIES:
        raise refuse("compile-db", f"The compile database holds more than {DB_ENTRIES} entries.")
    return entries, data


def split_windows(text: str) -> list[str]:
    """Words of a command line by the Windows rules clang applies on Windows (backslashes are literal unless they
    precede a quote; "" inside quotes is a quote)."""
    words: list[str] = []
    current: list[str] = []
    quoted = False
    started = False
    i = 0
    while i < len(text):
        c = text[i]
        if c == "\\":
            n = 0
            while i < len(text) and text[i] == "\\":
                n += 1
                i += 1
            if i < len(text) and text[i] == '"':
                current.append("\\" * (n // 2))
                if n % 2:
                    current.append('"')
                    i += 1
                started = True
                continue
            current.append("\\" * n)
            started = True
            continue
        if c == '"':
            if quoted and text[i + 1:i + 2] == '"':
                current.append('"')
                i += 2
                continue
            quoted = not quoted
            started = True
            i += 1
            continue
        if c in " \t\r\n" and not quoted:
            if started:
                words.append("".join(current))
                current, started = [], False
            i += 1
            continue
        current.append(c)
        started = True
        i += 1
    if quoted:
        raise ValueError("unbalanced quote")
    if started:
        words.append("".join(current))
    return words


def split_command(text: str) -> list[str]:
    return split_windows(text) if os.name == "nt" else shlex.split(text, posix=True)


def classify(compiler: str) -> tuple[str, str, bool]:
    """(kind, triple, C++ driver) from the compiler's name; kind 'msvc' or 'unknown' is unsupported."""
    name = re.split(r"[\\/]", compiler)[-1].lower()
    if name.endswith(".exe"):
        name = name[:-4]
    name = re.sub(r"-\d+(\.\d+)*$", "", name)
    if name in ("cl", "clang-cl"):
        return "msvc", "", False
    for driver in sorted(DRIVERS, key=len, reverse=True):
        if name == driver:
            return "host", "", driver in CXX_DRIVERS
        if name.endswith("-" + driver):
            triple = name[: -len(driver) - 1]
            if not re.fullmatch(r"[a-z0-9_]+(-[a-z0-9_.]+){1,3}", triple):
                return "unknown", "", False
            return kind_of(triple), triple, driver in CXX_DRIVERS
    return "unknown", "", False


def kind_of(triple: str) -> str:
    arch = triple.split("-")[0]
    if arch.startswith(("arm", "thumb", "aarch64")):
        return "arm"
    if arch.startswith("riscv"):
        return "riscv"
    if arch.startswith("xtensa"):
        return "xtensa"
    if arch == "avr":
        return "avr"
    return "other"


def clang_target(triple: str) -> str:
    if triple in ("riscv-none-elf", "riscv-none-embed"):
        return "riscv32-unknown-elf"
    return triple


def _inside_any(path: Path, roots: list[Path]) -> bool:
    try:
        resolved = Path(os.path.realpath(path))
    except (OSError, ValueError):
        return False
    return any(workspace.inside(root, resolved) for root in roots)


def _expand(words: list[str], directory: Path, roots: list[Path], unit: Unit, depth: int = 0) -> list[str]:
    out: list[str] = []
    for word in words:
        if word.startswith("@") and len(word) > 1:
            path = Path(word[1:])
            path = path if path.is_absolute() else directory / path
            if depth >= RSP_DEPTH or not _inside_any(path, roots) or not path.is_file():
                unit.refused.append(word)
                continue
            try:
                if path.stat().st_size > RSP_BYTES:
                    unit.refused.append(word)
                    continue
                text = path.read_text(encoding="utf-8", errors="replace")
                inner = shlex.split(text, posix=True)
            except (OSError, ValueError):
                unit.refused.append(word)
                continue
            out += _expand(inner, directory, roots, unit, depth + 1)
            continue
        out.append(word)
        if len(out) > ARGUMENTS:
            raise ValueError("too many arguments")
    return out


def _value(words: list[str], i: int, option: str) -> tuple[str | None, int]:
    word = words[i]
    if word == option:
        return (words[i + 1], i + 2) if i + 1 < len(words) else (None, i + 1)
    return word[len(option):], i + 1


def rebuild(unit: Unit, words: list[str]) -> None:
    """Fill unit.kept/dropped/refused/query_flags from the compiler's arguments (after the compiler word)."""
    flags = _FAMILY_FLAGS.get(unit.kind, ((), set()))
    i = 0
    while i < len(words):
        word = words[i]
        if _CONTROL.search(word):
            unit.refused.append(word.encode("unicode_escape").decode("ascii")[:120])
            i += 1
            continue
        option = word if word in _VALUE_KEPT else next((o for o in sorted(_JOINED, key=len, reverse=True) if word.startswith(o)), None)
        if option is not None:
            value, i = _value(words, i, option)
            # A value that starts with @ would be read by clang as a response file the confinement never saw.
            if value is None or _CONTROL.search(value) or value.startswith("@"):
                unit.refused.append(word)
                continue
            unit.kept += [option, value] if option.startswith("-i") else [option + value]
            if option == "-D":
                unit.defines.append(value)
            if option in _PATH_OPTIONS:
                unit.include_dirs.append(value)
            continue
        if word == "-x":
            value, i = _value(words, i, "-x")
            if value in _LANGUAGES:
                unit.kept += ["-x", value]
            else:
                unit.dropped += ["-x", value or ""]
            continue
        if word in ("-target", "--sysroot"):
            value, i = _value(words, i, word)
            if value is None:
                unit.dropped.append(word)
                continue
            if value.startswith("@"):
                unit.refused += [word, value]
                continue
            unit.kept += [word, value]
            if word == "--sysroot":
                unit.query_flags.append(f"--sysroot={value}")
            continue
        if word in _REFUSED_EXACT:
            unit.refused.append(word)
            # The value of -Xclang and friends goes with it, never on its own to clang.
            if i + 1 < len(words):
                unit.refused.append(words[i + 1])
            i += 2
            continue
        if word.startswith(_REFUSED_PREFIX):
            unit.refused.append(word)
            if word.startswith(("-specs=", "--specs=")):
                unit.query_flags.append("-specs=" + word.split("=", 1)[1])
            i += 1
            continue
        if word in _EXACT_KEPT or word.startswith(_PREFIX_KEPT) or re.fullmatch(r"-O([0-3sgz]|fast)?", word):
            unit.kept.append(word)
            if word.startswith("--sysroot="):
                unit.query_flags.append(word)
            i += 1
            continue
        if word.startswith("-m") and (word in flags[1] or word.startswith(flags[0])):
            unit.kept.append(word)
            unit.query_flags.append(word)
            i += 1
            continue
        if word in _DROPPED_WITH_VALUE:
            unit.dropped += [word] + ([words[i + 1]] if i + 1 < len(words) else [])
            i += 2
            continue
        unit.dropped.append(word)
        i += 1


_GLOB_CACHE: dict[str, re.Pattern[str]] = {}


def glob_match(pattern: str, path: str) -> bool:
    regex = _GLOB_CACHE.get(pattern)
    if regex is None:
        out, i = [], 0
        while i < len(pattern):
            if pattern.startswith("**/", i):
                out.append("(?:.*/)?")
                i += 3
            elif pattern.startswith("**", i):
                out.append(".*")
                i += 2
            elif pattern[i] == "*":
                out.append("[^/]*")
                i += 1
            elif pattern[i] == "?":
                out.append("[^/]")
                i += 1
            else:
                out.append(re.escape(pattern[i]))
                i += 1
        regex = _GLOB_CACHE[pattern] = re.compile("".join(out) + r"\Z", re.I if os.name == "nt" else 0)
    return regex.match(path) is not None


def units(entries: list[Any], project: Path, build: Path, includes: list[str], excludes: list[str]) -> list[Unit]:
    out: list[Unit] = []
    for index, entry in enumerate(entries):
        unit = Unit(id=f"u{index + 1:04d}", entry=index, directory="", file="", source=None, shown="")
        out.append(unit)
        try:
            if not isinstance(entry, dict) or not isinstance(entry.get("directory"), str) or not isinstance(entry.get("file"), str):
                raise ValueError("an entry needs the strings directory and file")
            unit.directory, unit.file = entry["directory"], entry["file"]
            if _CONTROL.search(unit.directory) or _CONTROL.search(unit.file):
                raise ValueError("control characters in a path")
            if isinstance(entry.get("arguments"), list) and all(isinstance(a, str) for a in entry["arguments"]):
                words = list(entry["arguments"])
            elif isinstance(entry.get("command"), str):
                words = split_command(entry["command"])
            else:
                raise ValueError("an entry needs arguments or command")
            directory = Path(unit.directory)
            if not directory.is_absolute():
                raise ValueError("directory must be absolute")
            source = Path(unit.file)
            unit.source = Path(os.path.normpath(source if source.is_absolute() else directory / source))
            unit.shown = workspace.relative(project, unit.source)
            while words and re.split(r"[\\/]", words[0])[-1].lower().removesuffix(".exe") in WRAPPERS:
                words = words[1:]
            if not words:
                raise ValueError("no compiler")
            unit.compiler = words[0]
            roots = [Path(os.path.realpath(directory)), build, project]
            words = _expand(words[1:], directory, roots, unit)
        except (ValueError, OSError) as error:
            unit.status, unit.reason = "failed", "entry-invalid"
            unit.errors.append({"message": f"The entry is not usable: {error}."[:300]})
            unit.in_scope = True
            continue
        kind, triple, cxx = classify(unit.compiler)
        unit.kind, unit.triple = kind, triple
        unit.family = triple or ("msvc" if kind == "msvc" else "host" if kind == "host" else "unknown")
        unit.target = clang_target(triple) if triple else ""
        unit.cxx = cxx
        inside = _inside_any(unit.source, [project]) if unit.source else False
        rel = unit.shown
        if not inside:
            unit.status, unit.reason = "skipped", "outside-project"
        elif (includes and not any(glob_match(p, rel) for p in includes)) or any(glob_match(p, rel) for p in excludes):
            unit.status, unit.reason = "skipped", "excluded"
        elif unit.source.suffix not in C_FAMILY:
            unit.status, unit.reason = "skipped", "not-c-family"
        else:
            unit.in_scope = True
            if kind == "msvc":
                unit.status, unit.reason = "unsupported", "msvc-driver"
            elif kind == "unknown":
                unit.status, unit.reason = "unsupported", "unknown-compiler"
        if kind not in ("msvc", "unknown"):
            rebuild(unit, words)
            if unit.target:
                unit.kept.insert(0, f"--target={unit.target}")
            if cxx and unit.source.suffix == ".c" and "-x" not in unit.kept:
                unit.kept[0:0] = ["-x", "c++"]
        else:
            unit.dropped = list(words)
    return out


def external_roots(units_: list[Unit], project: Path) -> list[str]:
    roots: list[str] = []
    for unit in units_:
        if not unit.in_scope:
            continue
        for value in unit.include_dirs:
            path = Path(value)
            path = Path(os.path.normpath(path if path.is_absolute() else Path(unit.directory) / path))
            if not workspace.inside(project, path) and path.as_posix() not in roots:
                roots.append(path.as_posix())
                if len(roots) >= 50:
                    return roots
    return roots
