"""Building a libFuzzer target with sanitizers (spec REQ-DATA-19157fe0 section 4)."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from .errors import refuse

WINDOWS = os.name == "nt"
COVERAGE = "-fsanitize-coverage=inline-8bit-counters,indirect-calls,trace-cmp,pc-table"
DLLS = ("libc++.dll", "libunwind.dll", "libclang_rt.asan_dynamic-x86_64.dll")
BUILD_TIMEOUT = 600


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def compiler() -> Path:
    given = os.environ.get("VERA_PROGRAM_CLANG")
    if not given or not Path(given).is_file():
        raise refuse("compiler-missing", "No clang with libFuzzer is available (VERA_PROGRAM_CLANG); choose Install dependencies "
                                         "on the plugin page (Windows) or install clang (Ubuntu: sudo apt install clang).")
    return Path(given)


def version(clang: Path) -> str:
    try:
        done = subprocess.run([str(clang), "--version"], capture_output=True, timeout=60, check=False, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise refuse("compiler-missing", f"clang did not start: {type(error).__name__}.") from error
    found = re.search(r"clang version (\d+\.\d+\.\d+)", done.stdout.decode("utf-8", errors="replace"))
    if not found:
        raise refuse("compiler-missing", "clang --version gave no clang version.")
    return found.group(1)


def symbolizer(clang: Path) -> Path | None:
    for name in ("llvm-symbolizer.exe", "llvm-symbolizer"):
        candidate = clang.parent / name
        if candidate.is_file():
            return candidate
    return None


def flags(sanitizers: str, std: str | None, defines: list[str], includes: list[Path], cxx: bool) -> list[str]:
    out = ["-g", "-O1", "-fno-omit-frame-pointer", f"-fsanitize={sanitizers}", "-fno-sanitize-recover=all"]
    if cxx:
        out.insert(0, "--driver-mode=g++")
    if std:
        out.append(f"-std={std}")
    if WINDOWS:
        out.append(COVERAGE)
    else:
        out.append("-fsanitize=fuzzer")
    out += [f"-D{d}" for d in defines]
    for folder in includes:
        out += ["-I", str(folder)]
    return out


def windows_runtime(clang: Path) -> tuple[list[str], list[Path]]:
    """The libFuzzer archive to link whole and the runtime DLLs to copy next to the target (llvm-mingw)."""
    try:
        done = subprocess.run([str(clang), "-print-resource-dir"], capture_output=True, timeout=60, check=False, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise refuse("compiler-missing", f"clang did not start: {type(error).__name__}.") from error
    resource = Path(done.stdout.decode("utf-8", errors="replace").strip())
    archive = resource / "lib" / "windows" / "libclang_rt.fuzzer-x86_64.a"
    if not archive.is_file():
        raise refuse("compiler-missing", "This clang has no libFuzzer runtime for x86_64 Windows (libclang_rt.fuzzer-x86_64.a); use the pinned llvm-mingw.")
    dlls = []
    for name in DLLS:
        for folder in (clang.parent, clang.parent.parent / "x86_64-w64-mingw32" / "bin"):
            if (folder / name).is_file():
                dlls.append(folder / name)
                break
    return ["-Wl,--whole-archive", str(archive), "-Wl,--no-whole-archive", "-lc++"], dlls


def build(clang: Path, folder: Path, files: list[Path], compile_flags: list[str], log: Path) -> tuple[bool, Path, list[str], list[Path]]:
    target = folder / ("target.exe" if WINDOWS else "target")
    link: list[str] = []
    dlls: list[Path] = []
    if WINDOWS:
        link, dlls = windows_runtime(clang)
    argv = [str(clang), *compile_flags, *[str(f) for f in files], "-o", str(target), *link]
    with log.open("wb") as out:
        try:
            code = subprocess.run(argv, cwd=folder, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, timeout=BUILD_TIMEOUT, check=False).returncode
        except subprocess.TimeoutExpired:
            code = None
    for dll in dlls:
        shutil.copy2(dll, folder / dll.name)
    return code == 0 and target.is_file(), target, argv[1:], dlls


def stale(cwd: Path, record: dict[str, Any], folder: Path) -> list[str]:
    """Files of a build whose current hash differs from the recorded one."""
    changed = []
    for item in [record.get("harness") or {}, *(record.get("sources") or [])]:
        path = cwd / str(item.get("file"))
        try:
            if sha256(path) != item.get("sha256"):
                changed.append(str(item.get("file")))
        except OSError:
            changed.append(str(item.get("file")))
    target = record.get("target") or {}
    try:
        if sha256(folder / str(target.get("file"))) != target.get("sha256"):
            changed.append(str(target.get("file")))
    except OSError:
        changed.append(str(target.get("file")))
    return changed


def load(folder: Path) -> dict[str, Any]:
    try:
        record = json.loads((folder / "build.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise refuse("build", f"{folder.name} is not a fuzz build run (build.json missing or unreadable).") from error
    if record.get("kind") != "vera-fuzz-build" or record.get("format") != 1 or record.get("state") != "completed":
        raise refuse("build", f"{folder.name} is not a completed format-1 fuzz build.")
    # Only the target this helper builds can run: a bare name in the build folder, never a path build.json invents.
    target = (record.get("target") or {}).get("file")
    if target not in ("target", "target.exe") or not (folder / target).is_file() or (folder / target).is_symlink():
        raise refuse("build", f"{folder.name}/build.json does not name this build's own target.")
    return record


def current_compiler(record: dict[str, Any]) -> tuple[Path | None, list[str]]:
    """The compiler VERA resolved now, and why the build no longer matches it (a different compiler binary)."""
    given = os.environ.get("VERA_PROGRAM_CLANG")
    if not given or not Path(given).is_file():
        return None, []
    path = Path(given)
    recorded = (record.get("compiler") or {}).get("sha256")
    if recorded and sha256(path) != recorded:
        return path, ["the compiler"]
    return path, []
