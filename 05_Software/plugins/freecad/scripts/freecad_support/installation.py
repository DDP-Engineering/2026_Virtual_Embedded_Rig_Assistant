"""The VERA Link add-on in the user's FreeCAD: where it belongs, how it gets there, and why no window answers."""
from __future__ import annotations

import csv
import ctypes
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

from . import engine
from .request import Problem, Refused

ADDON = Path(__file__).resolve().parent / "addon" / "VERALink"
WORKER = Path(__file__).resolve().parent / "worker"
OWN = ("InitGui.py", "vera_link.py", "vera_link_answers.py", "vera_link_apply.py")
SHARED = ("vera_facts.py", "vera_modify.py", "vera_ops.py", "vera_script.py")  # what makes the same change on a copy
FILES = {**{name: ADDON / name for name in OWN}, **{name: WORKER / name for name in SHARED}}
RESTART = "Restart FreeCAD to load it."


def digest() -> str:
    """The version of the add-on; vera_link.py computes the same for its folder."""
    total = hashlib.sha256()
    for name, path in FILES.items():
        total.update(name.encode() + b"\0" + path.read_bytes() + b"\0")
    return total.hexdigest()[:12]


def _addon_folder(freecad: engine.Engine) -> Path:
    """Asks this FreeCAD for its user folder: it differs between versions and settings."""
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0  # type: ignore[attr-defined]
    try:
        done = subprocess.run([freecad.executable, "--get-config", "UserAppData"], capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL,
                              encoding="utf-8", errors="replace", creationflags=flags)
    except (OSError, subprocess.SubprocessError) as error:
        raise Refused([Problem("engine", "", f"FreeCAD did not name its user folder: {error}")]) from error
    lines = [line.strip() for line in done.stdout.splitlines() if line.strip()]
    if not lines or not os.path.isabs(lines[-1]):
        raise Refused([Problem("engine", "", "FreeCAD did not name its user folder.")])
    return Path(lines[-1]) / "Mod" / "VERALink"


def _program(pid: int) -> str | None:
    """The program file of a Windows process, or nothing when it belongs to another user."""
    kernel = ctypes.WinDLL("kernel32")  # type: ignore[attr-defined]
    kernel.OpenProcess.restype = ctypes.c_void_p
    handle = ctypes.c_void_p(kernel.OpenProcess(0x1000, False, pid))  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return None
    try:
        path, size = ctypes.create_unicode_buffer(32768), ctypes.c_uint32(32768)
        return path.value if kernel.QueryFullProcessImageNameW(handle, 0, path, ctypes.byref(size)) else None
    finally:
        kernel.CloseHandle(handle)


def running() -> dict[int, str]:
    """The FreeCAD windows that this user has open: process ID and program file."""
    if os.environ.get("VERA_TEST") == "1" and "VERA_FREECAD_TEST_RUNNING" in os.environ:
        return {int(pid): path for pid, path in json.loads(os.environ["VERA_FREECAD_TEST_RUNNING"]).items()}
    found: dict[int, str | None] = {}
    try:
        if sys.platform == "win32":
            tasklist = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "tasklist.exe")
            listed = subprocess.run([tasklist, "/FO", "CSV", "/NH", "/FI", "IMAGENAME eq freecad.exe"], capture_output=True, text=True, timeout=20,
                                    errors="replace", creationflags=subprocess.CREATE_NO_WINDOW).stdout  # type: ignore[attr-defined]
            found = {int(row[1]): _program(int(row[1])) for row in csv.reader(listed.splitlines()) if len(row) > 1 and row[1].isdigit()}
        else:
            for entry in Path("/proc").glob("[0-9]*/comm"):
                try:
                    if entry.read_text(errors="replace").strip().lower() == "freecad":
                        found[int(entry.parent.name)] = os.readlink(entry.with_name("exe"))
                except OSError:
                    pass  # it has ended, or it belongs to another user
    except (OSError, subprocess.SubprocessError):
        pass
    return {pid: path for pid, path in found.items() if path}


def _folders(programs: dict[int, str]) -> list[Path]:
    """The add-on folder of every FreeCAD version that is running, or of the FreeCAD that this tool uses."""
    engines, refused = [], []
    for program in dict.fromkeys(programs.values()):
        console = Path(program).with_name("freecadcmd.exe" if sys.platform == "win32" else "freecadcmd")
        version = engine.probe(str(console)) if console.is_file() else None
        if version and engine.supported(version):
            engines.append(engine.Engine(str(console), version))
        elif version:
            refused.append(Problem("engine", "", f"The FreeCAD that is running is {version}. freecad-tool needs FreeCAD {engine.SERIES}."))
    if refused and not engines:
        raise Refused(refused)
    return list(dict.fromkeys(_addon_folder(each) for each in engines or [engine.locate()]))


def install() -> dict[str, Any]:
    folders = _folders(running())
    for folder in folders:
        folder.mkdir(parents=True, exist_ok=True)
        for name, path in FILES.items():
            temporary = folder / f"{name}.new"
            shutil.copyfile(path, temporary)
            os.replace(temporary, folder / name)
    return {"folders": [str(folder) for folder in folders], "addon": digest(), "message": f"VERA Link is installed. {RESTART}"}


def _remove(folder: Path) -> list[str]:
    """Deletes only what `install` and the add-on wrote, and names what stays."""
    for name in (*FILES, "off"):
        (folder / name).unlink(missing_ok=True)
    cache = folder / "__pycache__"
    for compiled in cache.glob("*.pyc"):
        if f"{compiled.name.split('.')[0]}.py" in FILES:
            compiled.unlink()
    kept = []
    for each in (cache, folder):
        try:
            each.rmdir()
        except FileNotFoundError:
            pass
        except OSError:
            kept = [str(path) for path in sorted(each.iterdir())]
    return kept


def remove() -> dict[str, Any]:
    folders = _folders(running())
    installed = [folder for folder in folders if folder.is_dir()]
    kept = [path for folder in installed for path in _remove(folder)]
    text = ("VERA Link is removed. An open FreeCAD keeps it until it is closed." if installed else
            "VERA Link is not installed there. Each FreeCAD version has its own folder: for another version, open that FreeCAD first.")
    return {"folders": [str(folder) for folder in folders], "message": text, **({"kept": kept} if kept else {})}


def reason(programs: dict[int, str] | None = None) -> Problem:
    """Why the add-on of these windows, or of all that are open, does not answer."""
    programs = running() if programs is None else programs
    try:
        folders = _folders(programs)
    except Refused as error:
        return error.problems[0]
    if not all((folder / name).is_file() for folder in folders for name in FILES):
        return Problem("not-installed", "", f"The VERA Link add-on is not installed in FreeCAD{', which is running' if programs else ''}. When the user wants VERA to see the open document, "
                       "run freecad-tool link install.")
    if not programs:
        return Problem("not-running", "", "FreeCAD is not running.")
    if any((folder / "off").exists() for folder in folders):
        return Problem("switched-off", "", "The user switched VERA Link off in FreeCAD's toolbar.")
    return Problem("not-loaded", "", f"VERA Link is installed, but this FreeCAD window did not load it. {RESTART}")
