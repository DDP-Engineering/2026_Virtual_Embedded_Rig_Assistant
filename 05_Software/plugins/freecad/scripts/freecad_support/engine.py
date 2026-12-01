"""FreeCAD's console program (spec REQ-DATA-10208140 §1, §3): locate it, and run the adaptor's worker in safe mode in a
staging folder with a time limit. FreeCAD never sees the source file: the worker opens a copy."""

from __future__ import annotations

import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .request import Problem, Refused

_VERSION = re.compile(r"FreeCAD (\d+)\.(\d+)\.(\d+)")
MINIMUM = (1, 1)
BELOW = (27, 0)
LOG_LIMIT = 1024 * 1024
WORKER = Path(__file__).resolve().parent / "worker"
TEMPLATES = Path(__file__).resolve().parent / "templates.py"
# The Python environment of VERA's runtime must not reach FreeCAD's own interpreter.
_SCRUBBED = ("PYTHONPATH", "PYTHONHOME", "PYTHONSTARTUP", "PYTHONUSERBASE", "PYTHONSAFEPATH", "PYTHONNOUSERSITE",
             "VIRTUAL_ENV", "CONDA_PREFIX", "UV", "UV_INTERNAL__PARENT_INTERPRETER")


@dataclass(frozen=True)
class Engine:
    executable: str
    version: str


class Failed(Exception):
    """FreeCAD failed, crashed or ran past the time limit; `code` is timeout, engine or output."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _probe(candidate: str) -> str | None:
    try:
        flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0  # type: ignore[attr-defined]
        done = subprocess.run([candidate, "--version"], capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL,
                              encoding="utf-8", errors="replace", creationflags=flags)
    except (OSError, subprocess.SubprocessError):
        return None
    match = _VERSION.search(done.stdout + done.stderr)
    return ".".join(match.groups()) if match else None


def candidates() -> list[str]:
    given = os.environ.get("VERA_PROGRAM_FREECADCMD")
    if given:
        return [given]
    windows = sys.platform == "win32"
    out: list[str] = []
    for folder in os.environ.get("PATH", "").split(os.pathsep):
        if folder and os.path.isabs(folder):
            out.append(os.path.join(folder, "freecadcmd.exe" if windows else "freecadcmd"))
    if windows:
        for base in (os.environ.get("ProgramFiles"), os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs")):
            if base and os.path.isdir(base):
                for entry in sorted(os.listdir(base), reverse=True):
                    if entry.lower().startswith("freecad "):
                        out.append(os.path.join(base, entry, "bin", "freecadcmd.exe"))
    else:
        out += ["/usr/bin/freecadcmd", "/usr/local/bin/freecadcmd"]
    return out


def locate() -> Engine:
    """The FreeCAD VERA resolved (VERA_PROGRAM_FREECADCMD), else the usual places; 1.1 or newer, below 27."""
    given = os.environ.get("VERA_PROGRAM_FREECADCMD")
    for candidate in candidates():
        if not os.path.isfile(candidate):
            continue
        version = _probe(candidate)
        if version is None:
            continue
        numbers = tuple(int(n) for n in version.split("."))
        if not MINIMUM <= numbers[:2] < BELOW:
            raise Refused([Problem("engine", "", f"{candidate} is FreeCAD {version}; freecad-tool needs FreeCAD 1.1 or newer below 27.")])
        return Engine(os.path.realpath(candidate), version)
    searched = "VERA_PROGRAM_FREECADCMD" if given else "PATH and the usual install folders"
    raise Refused([Problem("engine", "", f"No FreeCAD console program (freecadcmd) was found ({searched}). In VERA choose Install programs for the freecad plugin on Windows; on Ubuntu install FreeCAD 1.1 (PPA, or the AppImage extracted with its usr/bin on PATH).")])


def install_root(executable: str) -> Path:
    return Path(executable).resolve().parent.parent


def prepare(work: Path) -> None:
    """Copies the worker and the template rules into the staging folder: FreeCAD imports only these copies."""
    shutil.copytree(WORKER, work / "worker", ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    shutil.copy2(TEMPLATES, work / "worker" / "vera_templates.py")
    (work / "tmp").mkdir()


def _kill(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    if sys.platform == "win32":
        taskkill = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "taskkill.exe")
        try:
            subprocess.run([taskkill, "/T", "/F", "/PID", str(process.pid)], capture_output=True, timeout=30,
                           creationflags=subprocess.CREATE_NO_WINDOW)  # type: ignore[attr-defined]
        except (OSError, subprocess.SubprocessError):
            pass
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except OSError:
            pass
    try:
        process.kill()
    except OSError:
        pass
    try:
        process.wait(timeout=30)
    except subprocess.TimeoutExpired:
        pass


def run(engine: Engine, work: Path, request: dict[str, Any], log: Path, time_limit: float) -> dict[str, Any]:
    """One FreeCAD process: writes request.json, runs `freecadcmd --safe-mode worker/worker_main.py` in `work` and
    returns response.json. Appends the command line and FreeCAD's output (bounded) to `log`."""
    (work / "request.json").write_text(json.dumps(request), encoding="utf-8")
    response = work / "response.json"
    response.unlink(missing_ok=True)
    env = {k: v for k, v in os.environ.items() if k.upper() not in _SCRUBBED and not k.upper().startswith("VERA_PROGRAM_")}
    tmp = str(work / "tmp")
    env.update({"VERA_FREECAD_REQUEST": str(work / "request.json"), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONNOUSERSITE": "1",
                "TMP": tmp, "TEMP": tmp, "TMPDIR": tmp})
    command = [engine.executable, "--safe-mode", os.path.join("worker", "worker_main.py")]
    started = time.monotonic()
    output = work / f"freecad-{request['operation']}.out"
    with open(output, "wb") as handle:
        handle.write(("$ freecadcmd --safe-mode worker/worker_main.py   # operation " + request["operation"] + "\n").encode("utf-8"))
        handle.flush()
        if sys.platform == "win32":
            process = subprocess.Popen(command, cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=handle, stderr=subprocess.STDOUT,
                                       creationflags=subprocess.CREATE_NO_WINDOW)  # type: ignore[attr-defined]
        else:
            process = subprocess.Popen(command, cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=handle, stderr=subprocess.STDOUT,
                                       start_new_session=True)
        failure: Failed | None = None
        try:
            while process.poll() is None:
                time.sleep(0.1)
                if time.monotonic() - started > time_limit:
                    failure = Failed("timeout", f"FreeCAD ran longer than the time limit of {time_limit:g} s and was stopped.")
                    break
                if output.stat().st_size > 8 * LOG_LIMIT:
                    failure = Failed("engine", "FreeCAD was stopped: its output grew beyond 8 MiB.")
                    break
        finally:
            _kill(process)
    _append_log(log, output)
    if failure:
        raise failure
    try:
        document = json.loads(response.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise Failed("engine", f"FreeCAD ended (exit {process.returncode}) without the worker's response; see freecad.log.") from error
    if not isinstance(document, dict):
        raise Failed("engine", "The worker's response is not a JSON object.")
    document["seconds"] = round(time.monotonic() - started, 3)
    return document


def _append_log(log: Path, output: Path) -> None:
    data = output.read_bytes() if output.exists() else b""
    # FreeCAD's progress bar writes carriage returns and tabs; keep the log readable.
    data = re.sub(rb"[\t ]*\r[\t ]*", b"\n", data)
    data = re.sub(rb"\n{3,}", b"\n\n", data)
    if len(data) > LOG_LIMIT:
        data = data[:LOG_LIMIT] + b"\n[... FreeCAD output cut at 1 MiB]\n"
    with open(log, "ab") as handle:
        handle.write(data)
        if not data.endswith(b"\n"):
            handle.write(b"\n")
