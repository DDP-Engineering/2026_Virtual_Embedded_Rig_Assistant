"""Running a fuzz target within its budget (spec REQ-DATA-19157fe0 sections 5 and 6): libFuzzer's own limits, a wall
deadline and a corpus-file limit, each enforced by stopping the target's whole process tree."""

from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path
from typing import Callable

WINDOWS = os.name == "nt"


def environment(symbolizer: Path | None) -> dict[str, str]:
    env = dict(os.environ)
    options = "symbolize=1:abort_on_error=0" + (":detect_leaks=0" if WINDOWS else "")
    env["ASAN_OPTIONS"] = options
    env["UBSAN_OPTIONS"] = "print_stacktrace=1:halt_on_error=1"
    if symbolizer is not None:
        env["ASAN_SYMBOLIZER_PATH"] = str(symbolizer)
        env["LLVM_SYMBOLIZER_PATH"] = str(symbolizer)
    return env


def _kill(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    if WINDOWS:
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, check=False)
    else:
        process.kill()  # libFuzzer without -fork has no children
    try:
        process.wait(timeout=20)
    except subprocess.TimeoutExpired:
        pass


def _count(folder: Path | None) -> int:
    if folder is None:
        return 0
    try:
        with os.scandir(folder) as entries:
            return sum(1 for entry in entries if entry.is_file())
    except OSError:
        return 0


LOG_BYTES = 256 * 1024 * 1024


def _bytes(folder: Path | None) -> int:
    if folder is None:
        return 0
    try:
        with os.scandir(folder) as entries:
            return sum(entry.stat().st_size for entry in entries if entry.is_file())
    except OSError:
        return 0


def run(argv: list[str], cwd: Path, env: dict[str, str], wall: float, log: Path, corpus: Path | None = None,
        max_files: int | None = None, started: Callable[[int], None] | None = None,
        max_bytes: int | None = None) -> tuple[int | None, str]:
    """(exit code or None, how it ended: exited | wall | limit | log-limit)."""
    options: dict[str, object] = {"cwd": cwd, "env": env, "stdin": subprocess.DEVNULL, "stderr": subprocess.STDOUT}
    # The target stays in the helper's process group (Linux) and process tree (Windows): VERA's Stop, which kills the
    # helper's group or tree, also ends the target.
    with log.open("wb") as out:
        process = subprocess.Popen(argv, stdout=out, **options)  # type: ignore[call-overload]
        if started is not None:
            started(process.pid)
        deadline = time.monotonic() + wall
        try:
            while True:
                try:
                    code = process.wait(timeout=0.5)
                    return code, "exited"
                except subprocess.TimeoutExpired:
                    pass
                if time.monotonic() > deadline:
                    _kill(process)
                    return None, "wall"
                if (max_files is not None and _count(corpus) > max_files) or (max_bytes is not None and _bytes(corpus) > max_bytes):
                    _kill(process)
                    return None, "limit"
                try:
                    if log.stat().st_size > LOG_BYTES:
                        _kill(process)
                        return None, "log-limit"
                except OSError:
                    pass
        except BaseException:
            _kill(process)
            raise


def tail(log: Path, size: int = 512 * 1024) -> str:
    try:
        with log.open("rb") as handle:
            handle.seek(max(0, log.stat().st_size - size))
            return handle.read().decode("utf-8", errors="replace")
    except OSError:
        return ""
