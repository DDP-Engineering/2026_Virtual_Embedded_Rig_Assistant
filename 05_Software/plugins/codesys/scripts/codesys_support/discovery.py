"""Discovery of CODESYS Development System installs and the workbench pin (spec REQ-DATA-8443e166 section 2).

Only the file system is read; CODESYS is never started here. The standard distribution installs into
`%ProgramFiles%/CODESYS <a.b.c.d>/` with `CODESYS/Common/CODESYS.exe`, `CODESYS/Profiles/<name>.profile.xml` and the
scripting stubs in `CODESYS/ScriptLib` (an inferred layout, unproven until a real install is seen). Other folders and
OEM distributions are not searched.
"""

from __future__ import annotations

import json
import os
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import SUPPORTED
from .report import refused, sha256_file

FOLDER = re.compile(r"CODESYS (\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,4})")
VERSION = re.compile(r"\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,4}")
PROFILE = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,127}")
PIN_LIMIT = 4096
MAX_INSTALLS = 32


@dataclass
class Install:
    root: Path
    version: str
    numbers: tuple[int, ...]
    executable: Path
    has_executable: bool
    profiles: list[str] = field(default_factory=list)
    scripting: bool = False
    deferred: bool = False

    @property
    def supported(self) -> bool:
        low, high = SUPPORTED
        return low <= self.numbers < high

    def summary(self) -> dict[str, Any]:
        return {
            "root": str(self.root),
            "version": self.version,
            "executable": str(self.executable),
            "executablePresent": self.has_executable,
            "profiles": self.profiles,
            "scripting": self.scripting,
            "supported": self.supported,
            "deferredInstallation": self.deferred,
        }


@dataclass
class Environment:
    install: Install
    profile: str
    executable_sha256: str

    def summary(self, script_sha256: str) -> dict[str, Any]:
        return {
            "version": self.install.version,
            "profile": self.profile,
            "executable": str(self.install.executable),
            "executableSha256": self.executable_sha256,
            "scriptSha256": script_sha256,
        }


def supported_text() -> str:
    low, high = SUPPORTED
    return f">={'.'.join(map(str, low))},<{'.'.join(map(str, high[:2]))}"


# Known folders (FOLDERID_*): VERA's runner passes no ProgramFiles or ProgramData to a program, so they are asked from
# Windows itself, as the kicad plugin does.
KNOWN = {
    "ProgramFiles": (0x905E63B6, 0xC1BF, 0x494E, (0xB2, 0x9C, 0x65, 0xB7, 0x32, 0xD3, 0xD2, 0x1A)),
    "ProgramData": (0x62AB5D82, 0xFDC1, 0x4DC3, (0xA9, 0xDD, 0x07, 0x0D, 0x1D, 0x49, 0x5D, 0x97)),
    "CommonProgramFiles": (0xF7F1ED05, 0x9F6D, 0x47A2, (0xAA, 0xAE, 0x29, 0xD3, 0x17, 0xC6, 0xF0, 0x66)),
    "windir": (0xF38BF404, 0x1D43, 0x42F2, (0x93, 0x05, 0x67, 0xDE, 0x0B, 0x28, 0xFC, 0x23)),
}


def known_folder(name: str) -> str | None:
    """A Windows known folder by the environment name it usually has; None elsewhere or on failure."""
    if sys.platform != "win32" or name not in KNOWN:
        return None
    try:
        import ctypes  # noqa: PLC0415
        from ctypes import wintypes  # noqa: PLC0415

        class GUID(ctypes.Structure):
            _fields_ = [("a", wintypes.DWORD), ("b", wintypes.WORD), ("c", wintypes.WORD), ("d", ctypes.c_ubyte * 8)]

        a, b, c, d = KNOWN[name]
        folder = GUID(a, b, c, (ctypes.c_ubyte * 8)(*d))
        buffer = ctypes.c_wchar_p()
        if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(folder), 0, None, ctypes.byref(buffer)) != 0:  # type: ignore[attr-defined]
            return None
        try:
            return buffer.value or None
        finally:
            ctypes.windll.ole32.CoTaskMemFree(buffer)  # type: ignore[attr-defined]
    except (OSError, AttributeError, ImportError):
        return None


def folder_environment() -> dict[str, str]:
    """The folder variables CODESYS needs to find its repositories, for a launch from VERA's reduced environment."""
    found: dict[str, str] = {}
    for name in KNOWN:
        value = known_folder(name)
        if value:
            found[name] = value
    if "ProgramFiles" in found:
        found["ProgramW6432"] = found["ProgramFiles"]
    if "CommonProgramFiles" in found:
        found["CommonProgramW6432"] = found["CommonProgramFiles"]
    if "ProgramData" in found:
        found["ALLUSERSPROFILE"] = found["ProgramData"]
    return found


def _has_entries(folder: Path) -> bool:
    try:
        return any(True for _ in os.scandir(folder))
    except OSError:
        return False


def installs() -> list[Install]:
    """The installs under %ProgramFiles%, newest version first; empty on another operating system."""
    if os.name != "nt":
        return []
    # The Program Files known folder; VERA's runner passes no ProgramFiles variable. VERA_CODESYS_PROGRAM_FILES is the
    # tests' seam: the runner passes only its allow-listed variables and the manifest's env, so no call can set it.
    base = os.environ.get("VERA_CODESYS_PROGRAM_FILES") or known_folder("ProgramFiles") or os.environ.get("ProgramFiles", "")
    if not base or not os.path.isabs(base):
        return []
    found: list[Install] = []
    try:
        entries = sorted(os.scandir(base), key=lambda entry: entry.name)
    except OSError:
        return []
    for entry in entries:
        match = FOLDER.fullmatch(entry.name)
        if not match or not entry.is_dir(follow_symlinks=False):
            continue
        root = Path(entry.path)
        product = root / "CODESYS"
        executable = product / "Common" / "CODESYS.exe"
        profiles: list[str] = []
        try:
            profiles = sorted(item.name[: -len(".profile.xml")] for item in os.scandir(product / "Profiles") if item.is_file() and item.name.lower().endswith(".profile.xml"))
        except OSError:
            profiles = []
        found.append(
            Install(
                root=root,
                version=".".join(match.groups()),
                numbers=tuple(int(part) for part in match.groups()),
                executable=executable,
                has_executable=executable.is_file(),
                profiles=[name for name in profiles if PROFILE.fullmatch(name)],
                scripting=(product / "ScriptLib").is_dir(),
                deferred=_has_entries(product / "DeferredInstallation" / "PlugIns"),
            )
        )
        if len(found) >= MAX_INSTALLS:
            break
    return sorted(found, key=lambda item: item.numbers, reverse=True)


def pin() -> dict[str, str] | None:
    """The workbench pin codesys/environment.json ($CODESYS_ENVIRONMENT), or None when there is none."""
    raw = os.environ.get("CODESYS_ENVIRONMENT", "")
    if not raw:
        return None
    path = Path(raw)
    try:
        if not path.is_file():
            return None
        if path.stat().st_size > PIN_LIMIT:
            raise refused("environment-format", "codesys/environment.json is larger than 4 KiB.")
        document = json.loads(path.read_bytes().decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refused("environment-format", "codesys/environment.json is not readable UTF-8 JSON.") from error
    if (
        not isinstance(document, dict)
        or set(document) != {"format", "kind", "version", "profile"}
        or document.get("format") != 1
        or document.get("kind") != "vera-codesys-environment"
        or not isinstance(document.get("version"), str)
        or not VERSION.fullmatch(document["version"])
        or not isinstance(document.get("profile"), str)
        or not PROFILE.fullmatch(document["profile"])
    ):
        raise refused(
            "environment-format",
            'codesys/environment.json must be {"format": 1, "kind": "vera-codesys-environment", "version": "<a.b.c.d>", "profile": "<profile name>"}.',
        )
    return {"version": document["version"], "profile": document["profile"]}


def _check(install: Install, profile: str | None) -> str:
    """The profile to use, or a refusal naming the first missing part."""
    where = f"CODESYS {install.version} in {install.root}"
    if not install.supported:
        raise refused("version-unsupported", f"{where} is outside the supported range {supported_text()}.")
    if not install.has_executable:
        raise refused("executable-missing", f"{where} has no CODESYS/Common/CODESYS.exe.")
    if not install.scripting:
        raise refused("scripting-unavailable", f"{where} has no scripting (CODESYS/ScriptLib is missing).")
    if profile is not None:
        if profile not in install.profiles:
            raise refused("profile-missing", f"{where} has no profile '{profile}'.")
        return profile
    if not install.profiles:
        raise refused("profile-missing", f"{where} has no profile in CODESYS/Profiles.")
    if len(install.profiles) > 1:
        raise refused("environment-ambiguous", f"{where} has several profiles; name one in codesys/environment.json.")
    return install.profiles[0]


def select(found: list[Install] | None = None) -> Environment:
    """The environment every CODESYS operation uses; refused before any process starts."""
    if os.name != "nt":
        raise refused("codesys-absent", "The CODESYS Development System runs on Windows only; this is another operating system.")
    found = installs() if found is None else found
    pinned = pin()
    if not found:
        raise refused("codesys-absent", "No CODESYS Development System is installed under Program Files (folders named 'CODESYS <version>').")
    if pinned is not None:
        matches = [item for item in found if item.version == pinned["version"]]
        if not matches:
            raise refused("environment-not-found", f"codesys/environment.json pins CODESYS {pinned['version']}, which is not installed.")
        install, profile = matches[0], _check(matches[0], pinned["profile"])
    else:
        supported = [item for item in found if item.supported]
        if len(supported) > 1:
            raise refused("environment-ambiguous", "Several supported CODESYS versions are installed; pin one in codesys/environment.json.")
        install = supported[0] if supported else found[0]
        profile = _check(install, None)
    try:
        digest = sha256_file(install.executable)
    except OSError as error:
        raise refused("executable-missing", f"{install.executable} cannot be read: {error.strerror or error}.") from error
    return Environment(install, profile, digest)
