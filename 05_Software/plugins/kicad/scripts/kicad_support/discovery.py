"""Locating KiCad 10's kicad-cli (spec REQ-DATA-c32834e3 §1).

When the environment names a kicad-cli as VERA_PROGRAM_KICAD_CLI, that one is used when it reports KiCad 10. The
manifest declares no `uses`, so VERA runs kicad-tool also without a KiCad it found (inspect and query run without
KiCad; the rest answer with a `kicad` refusal). Otherwise kicad-tool searches itself and takes the highest KiCad 10 among: each
absolute PATH entry; on Windows `<Program Files>\\KiCad\\<folder>\\bin` and the per-user
`%LOCALAPPDATA%\\Programs\\KiCad\\<folder>\\bin`; on Linux `/usr/bin`, `/usr/local/bin` and a Flatpak KiCad
(`flatpak run --command=kicad-cli org.kicad.KiCad`). The program environment carries no `ProgramFiles`, so
Windows asks the known-folder API for it.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

DOWNLOAD = "https://www.kicad.org/download/"
SUPPORTED_MAJOR = "10"
FLATPAK_APP = "org.kicad.KiCad"
_VERSION = re.compile(r"^(\d+\.\d+\.\d+)")
_DIGITS = re.compile(r"(\d+)")


@dataclass(frozen=True)
class Kicad:
    executable: Path
    version: str
    prefix: tuple[str, ...] = field(default=())  # Arguments before kicad-cli's own (a Flatpak run).

    @property
    def flatpak(self) -> bool:
        return bool(self.prefix)

    def command(self) -> list[str]:
        return [str(self.executable), *self.prefix]


class KicadMissing(Exception):
    """No usable kicad-cli; the message names what was searched or found and where KiCad comes from."""


def program_files() -> Path | None:
    """Windows' Program Files folder from the known-folder API (FOLDERID_ProgramFiles)."""
    if sys.platform != "win32":
        return None
    try:
        import ctypes
        from ctypes import wintypes

        class GUID(ctypes.Structure):
            _fields_ = [("a", wintypes.DWORD), ("b", wintypes.WORD), ("c", wintypes.WORD), ("d", ctypes.c_ubyte * 8)]

        folder = GUID(0x905E63B6, 0xC1BF, 0x494E, (ctypes.c_ubyte * 8)(0xB2, 0x9C, 0x65, 0xB7, 0x32, 0xD3, 0xD2, 0x1A))
        buffer = ctypes.c_wchar_p()
        shell = ctypes.windll.shell32  # type: ignore[attr-defined]
        if shell.SHGetKnownFolderPath(ctypes.byref(folder), 0, None, ctypes.byref(buffer)) != 0:
            return None
        try:
            return Path(buffer.value) if buffer.value else None
        finally:
            ctypes.windll.ole32.CoTaskMemFree(buffer)  # type: ignore[attr-defined]
    except (OSError, AttributeError, ImportError):
        return None


def _newest_first(name: str) -> tuple:
    return tuple((0, int(part)) if part.isdigit() else (1, part.casefold()) for part in _DIGITS.split(name))


def candidates(path_entries: list[str], roots: list[Path], windows: bool) -> list[Path]:
    """Every kicad-cli in the search order: PATH entries, then each root's KiCad install folders (newest folder
    name first) on Windows, or /usr/bin and /usr/local/bin on Linux."""
    name = "kicad-cli.exe" if windows else "kicad-cli"
    found: list[Path] = []

    def take(candidate: Path) -> None:
        try:
            if candidate.is_file() and (windows or os.access(candidate, os.X_OK)) and candidate not in found:
                found.append(candidate)
        except OSError:
            pass

    for entry in path_entries:
        entry = entry.strip().strip('"')
        if entry and os.path.isabs(entry):  # A relative entry would name a folder of the workbench.
            take(Path(entry) / name)
    if windows:
        for root in roots:
            try:
                folders = sorted((item for item in root.iterdir() if item.is_dir()), key=lambda item: _newest_first(item.name), reverse=True) if root.is_dir() else []
            except OSError:
                folders = []
            for folder in folders:
                take(folder / "bin" / name)
    else:
        for folder in ("/usr/bin", "/usr/local/bin"):
            take(Path(folder) / name)
    return found


def roots() -> list[Path]:
    found = []
    files = program_files()
    if files is not None:
        found.append(files / "KiCad")
    local = os.environ.get("LOCALAPPDATA")
    if local:
        found.append(Path(local) / "Programs" / "KiCad")
    return found


def probe_version(executable: Path, prefix: tuple[str, ...] = ()) -> str | None:
    """The version `kicad-cli version` prints on its first matching line."""
    try:
        done = subprocess.run(
            [str(executable), *prefix, "version"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=60,
            check=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except (OSError, subprocess.SubprocessError):
        return None
    for line in done.stdout.decode("utf-8", "replace").splitlines():
        found = _VERSION.match(line.strip())
        if found:
            return found.group(1)
    return None


def _key(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split("."))


def search() -> tuple[list[tuple[Path, tuple[str, ...]]], list[str]]:
    """Every kicad-cli this host offers, in search order, and a description of the places searched."""
    windows = sys.platform == "win32"
    found_roots = roots() if windows else []
    places = ["PATH", *(str(root / "*" / "bin") for root in found_roots)] if windows else ["PATH", "/usr/bin", "/usr/local/bin", f"Flatpak {FLATPAK_APP}"]
    found: list[tuple[Path, tuple[str, ...]]] = [(path, ()) for path in candidates(os.environ.get("PATH", "").split(os.pathsep), found_roots, windows)]
    if not windows:
        flatpak = shutil.which("flatpak")
        installs = (Path("/var/lib/flatpak/app") / FLATPAK_APP, Path.home() / ".local/share/flatpak/app" / FLATPAK_APP)
        if flatpak and any(path.exists() for path in installs):
            found.append((Path(flatpak), ("run", "--command=kicad-cli", FLATPAK_APP)))
    return found, places


def find_kicad() -> Kicad:
    given = os.environ.get("VERA_PROGRAM_KICAD_CLI")
    if given and Path(given).is_file():
        version = probe_version(Path(given))
        if version is not None and version.split(".")[0] == SUPPORTED_MAJOR:
            return Kicad(Path(given), version)
    found, places = search()
    if not found:
        raise KicadMissing(f"kicad-cli of KiCad 10 was not found (searched {', '.join(places)}). Install KiCad 10 from {DOWNLOAD}; VERA never installs it.")
    seen: list[str] = []
    best: Kicad | None = None
    for executable, prefix in found:
        version = probe_version(executable, prefix)
        seen.append(f"{version or 'no version'} at '{executable}'")
        if version is not None and version.split(".")[0] == SUPPORTED_MAJOR and (best is None or _key(version) > _key(best.version)):
            best = Kicad(executable, version, prefix)
    if best is None:
        raise KicadMissing(f"No KiCad 10 kicad-cli was found ({'; '.join(seen)[:400]}): kicad-tool works with KiCad 10. Install KiCad 10 from {DOWNLOAD}.")
    return best
