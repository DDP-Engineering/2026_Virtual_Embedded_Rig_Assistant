"""Toolchain headers for cross units (spec REQ-DATA-4dccfd8a section 3.4).

Without --query-driver the toolchain layout is read from the file system and the compiler never runs. With a
--query-driver glob that matches a gcc-like compiler's resolved path, that compiler runs once per distinct
(compiler, language, flags) as `-E -v -x <lang> -` on empty input, which prints its target and header search list.
"""

from __future__ import annotations

import fnmatch
import hashlib
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from . import workspace
from .compdb import Unit

QUERY_TIMEOUT = 30
_ENV_KEEP = ("PATH", "SYSTEMROOT", "SystemRoot", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE")


def resolve(unit: Unit) -> Path | None:
    name = unit.compiler
    path = Path(name)
    try:
        if path.is_absolute():
            candidate = path
        elif re.search(r"[\\/]", name):
            candidate = Path(unit.directory) / path
        else:
            found = shutil.which(name)
            if not found:
                return None
            candidate = Path(found)
        candidate = Path(os.path.realpath(candidate))
        return candidate if candidate.is_file() else None
    except (OSError, ValueError):
        return None


def _version_key(path: Path) -> tuple[int, ...]:
    return tuple(int(n) for n in re.findall(r"\d+", path.name)) or (0,)


def layout(compiler: Path, triple: str, cxx: bool) -> list[str]:
    """Header folders of a GCC cross toolchain, read from its layout next to bin/."""
    root = compiler.parent.parent
    gcc = root / "lib" / "gcc" / triple
    versions = sorted((p for p in gcc.glob("*") if p.is_dir()), key=_version_key) if gcc.is_dir() else []
    folders: list[Path] = []
    if cxx:
        cxx_root = root / triple / "include" / "c++"
        cxx_versions = sorted((p for p in cxx_root.glob("*") if p.is_dir()), key=_version_key) if cxx_root.is_dir() else []
        if cxx_versions:
            top = cxx_versions[-1]
            folders += [top, top / triple, top / "backward"]
    if versions:
        folders += [versions[-1] / "include", versions[-1] / "include-fixed"]
    folders.append(root / triple / "include")
    return [str(f) for f in folders if f.is_dir()]


def matches(globs: list[str], compiler: Path) -> bool:
    text = compiler.as_posix()
    if os.name == "nt":
        return any(fnmatch.fnmatchcase(text.casefold(), g.replace("\\", "/").casefold()) for g in globs)
    return any(fnmatch.fnmatchcase(text, g) for g in globs)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


class Drivers:
    """The include folders and target of each unit's toolchain, with one record per distinct driver."""

    def __init__(self, globs: list[str], allowed_roots: list[Path]):
        self.globs = globs
        self.roots = allowed_roots
        self.records: list[dict[str, Any]] = []
        self._cache: dict[tuple[str, ...], dict[str, Any]] = {}

    def _query_flags(self, unit: Unit) -> list[str]:
        flags: list[str] = []
        for flag in unit.query_flags:
            if flag.startswith("-specs="):
                path = Path(flag.split("=", 1)[1])
                path = path if path.is_absolute() else Path(unit.directory) / path
                try:
                    resolved = Path(os.path.realpath(path))
                except (OSError, ValueError):
                    continue
                if not any(workspace.inside(root, resolved) for root in self.roots):
                    continue
            flags.append(flag)
        return flags

    def apply(self, unit: Unit) -> None:
        """Add the toolchain's include folders (and a queried target) to unit.kept."""
        if unit.kind in ("msvc", "unknown"):
            return
        compiler = resolve(unit)
        unit.resolved_compiler = compiler
        language = "c++" if unit.cxx or (unit.source is not None and unit.source.suffix != ".c" and unit.source.suffix != ".h") else "c"
        flags = self._query_flags(unit)
        key = (str(compiler), language, *flags)
        record = self._cache.get(key)
        if record is None:
            record = {"compiler": unit.compiler, "path": compiler.as_posix() if compiler else None, "family": unit.family,
                      "language": language, "flags": flags, "target": unit.target or None, "includeDirs": [], "includeSource": "none"}
            if compiler is not None:
                try:
                    record["sha256"] = sha256(compiler)
                except OSError:
                    pass
                if self.globs and matches(self.globs, compiler):
                    self._query(record, compiler, language, flags)
                if record["includeSource"] == "none" and unit.triple:
                    found = layout(compiler, unit.triple, language == "c++")
                    if found:
                        record["includeDirs"], record["includeSource"] = found, "layout"
            self._cache[key] = record
            self.records.append(record)
        if record.get("queriedTarget"):
            unit.target = record["queriedTarget"]
            unit.kept = [a for a in unit.kept if not a.startswith("--target=")]
            unit.kept.insert(0, f"--target={unit.target}")
        if record["includeDirs"]:
            unit.kept.append("-nostdinc")
            for folder in record["includeDirs"]:
                unit.kept += ["-isystem", folder]

    def _query(self, record: dict[str, Any], compiler: Path, language: str, flags: list[str]) -> None:
        if os.name == "nt" and compiler.suffix.lower() != ".exe":
            record["queryError"] = "Only a .exe compiler is queried on Windows; a script would need a shell."
            return
        env = {k: v for k, v in os.environ.items() if k in _ENV_KEEP}
        env.update({"LANG": "C", "LC_ALL": "C"})
        argv = [str(compiler), "-E", "-v", "-x", language, "-", *flags]
        try:
            done = subprocess.run(argv, input=b"", capture_output=True, timeout=QUERY_TIMEOUT, env=env, check=False)
        except (OSError, subprocess.TimeoutExpired) as error:
            record["queryError"] = f"The driver query failed: {type(error).__name__}."
            return
        text = (done.stderr + done.stdout).decode("utf-8", errors="replace")
        target = re.search(r"^Target:\s*(\S+)", text, re.M)
        folders: list[str] = []
        inside = False
        for line in text.splitlines():
            if line.startswith("#include <...> search starts here"):
                inside = True
                continue
            if line.startswith("End of search list"):
                break
            if inside and line.strip():
                folders.append(os.path.normpath(line.strip().removesuffix(" (framework directory)")))
        record["queried"] = True
        if not folders:
            record["queryError"] = f"The driver printed no header search list (exit {done.returncode})."
            return
        record["includeDirs"], record["includeSource"] = folders, "query"
        if target:
            from .compdb import clang_target
            record["queriedTarget"] = clang_target(target.group(1))
            record["target"] = record["queriedTarget"]
