"""install-package: a micropython-lib package and its dependencies from the MicroPython package index.

The lookup is mip's (mpremote 1.29.0 `mip.py`): `<index>/package/<mpy>/<name>/<version>.json` lists the package's
files by short SHA-256 and its dependencies. Everything is downloaded on this computer first and each file is checked
against its index hash, so a download failure refuses before the board is touched; then every file goes to the board
through deploy-file's verified temporary copy, and a file the board already holds with the same bytes is left alone.
"""

from __future__ import annotations

import hashlib
import json
import re
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from . import deploy, remote, workspace
from .device import Session
from .report import Refused, problem

INDEX = "https://micropython.org/pi/v2"
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}")
VERSION = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.+-]{0,31}")
SHORT_HASH = re.compile(r"[0-9a-fA-F]{8,64}")
FILE_LIMIT = 64
SIZE_LIMIT = 1024 * 1024
TOTAL_LIMIT = 4 * 1024 * 1024
MPY = "import sys\nprint(repr(getattr(sys.implementation,'_mpy',0)&0xFF))"


def spec(value: str) -> tuple[str, str | None]:
    """`name` or `name@version`, as mip takes them; nothing else (no URL, no github: or local file)."""
    name, _, version = value.partition("@")
    if not NAME.fullmatch(name) or (version and not VERSION.fullmatch(version)):
        raise Refused([problem("arguments", f"--package takes a micropython-lib package name such as aioble or umqtt.simple, optionally with @version; '{value[:80]}' is not one.")])
    return name, version or None


def index_url(value: str) -> str:
    if not re.fullmatch(r"https?://[^\s\x00-\x1f]{1,400}", value):
        raise Refused([problem("arguments", "--index takes an http(s) URL of a mip package index.")])
    return value.rstrip("/")


def _fetch(url: str, limit: int) -> bytes:
    try:
        with urllib.request.urlopen(url, timeout=30) as response:  # noqa: S310 - http(s) only, checked above
            data = response.read(limit + 1)
    except urllib.error.HTTPError as error:
        code = "package-not-found" if error.code == 404 else "download-failed"
        raise Refused([problem(code, f"{url} answered HTTP {error.code}; nothing was written to the board.")]) from error
    except (urllib.error.URLError, OSError) as error:
        raise Refused([problem("download-failed", f"{url} could not be downloaded ({str(error)[:160]}); nothing was written to the board.")]) from error
    if len(data) > limit:
        raise Refused([problem("too-large", f"{url} is larger than {limit} bytes.")])
    return data


def _relative(path: Any) -> str:
    """A package file's path below the target folder, judged like a board path."""
    if not isinstance(path, str) or not path or path.startswith("/"):
        raise Refused([problem("package-invalid", f"The package index names an invalid file path {str(path)[:80]!r}.")])
    remote.path("/" + path, "a package file")
    return path


def resolve(index: str, mpy: str, name: str, version: str | None) -> tuple[dict[str, bytes], list[str]]:
    """Every file of the package and its dependencies (path below the target -> bytes) and the packages, in order."""
    files: dict[str, bytes] = {}
    packages: list[str] = []
    total = 0

    def visit(package: str, wanted: str | None) -> None:
        nonlocal total
        if package in packages:
            return
        packages.append(package)
        listing = _fetch(f"{index}/package/{mpy}/{package}/{wanted or 'latest'}.json", SIZE_LIMIT)
        try:
            document = json.loads(listing)
        except ValueError as error:
            raise Refused([problem("package-invalid", f"The index entry of {package} is not JSON.")]) from error
        if document.get("urls"):
            raise Refused([problem("package-unsupported", f"{package} loads files from outside the package index; install it from its own source with deploy-files.")])
        for path, short in document.get("hashes", ()):
            path = _relative(path)
            if not isinstance(short, str) or not SHORT_HASH.fullmatch(short):
                raise Refused([problem("package-invalid", f"The index gives {path} an invalid hash.")])
            data = _fetch(f"{index}/file/{short[:2]}/{short}", SIZE_LIMIT)
            if not hashlib.sha256(data).hexdigest().startswith(short.lower()):
                raise Refused([problem("hash-mismatch", f"The download of {path} does not match the index hash {short}; nothing was written to the board.")])
            total += len(data)
            files[path] = data
            if len(files) > FILE_LIMIT or total > TOTAL_LIMIT:
                raise Refused([problem("too-large", f"{name} needs more than {FILE_LIMIT} files or {TOTAL_LIMIT} bytes.")])
        for dependency, dependency_version in document.get("deps", ()):
            if not isinstance(dependency, str) or not NAME.fullmatch(dependency):
                raise Refused([problem("package-unsupported", f"{package} depends on {str(dependency)[:80]!r}, which is not a package of the index.")])
            visit(dependency, dependency_version or None)

    visit(name, version)
    return files, packages


def install(session: Session, cwd: Path, folder: Path, document: dict[str, Any], specs: list[str], target: str, index: str) -> None:
    mpy_version = session.value(MPY)
    mpy = str(mpy_version) if mpy_version else "py"
    document["index"] = index
    document["mpy"] = mpy
    files: dict[str, bytes] = {}
    installed: list[str] = []
    for value in specs:
        name, version = spec(value)
        found, packages = resolve(index, mpy, name, version)
        files.update(found)
        installed.extend(package for package in packages if package not in installed)
    document["packages"] = installed
    items = []
    for path, data in sorted(files.items()):
        local = folder / "files" / "package" / Path(*path.split("/"))
        local.parent.mkdir(parents=True, exist_ok=True)
        local.write_bytes(data)
        board = remote.path(target.rstrip("/") + "/" + path, "--target")
        items.append({"source": workspace.relative(cwd, local), "remote": board, "data": data})
    deploy.run_many(session, folder, document, items)
