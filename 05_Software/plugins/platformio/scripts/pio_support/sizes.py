"""`platformio boards` and `platformio size`: offline reads of the core folder and of build run folders.

boards lists the boards of the platforms installed in the request's core folder from their JSON files, never their
Python code. size reads one or two passed build runs: PlatformIO's RAM/Flash summary and the ELF sections they
recorded, and from the run's copy of the GNU ld map (firmware.map) the bytes each library or object file contributes;
with --against, the differences.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

from . import elf, packages
from .errors import Refused
from .request import load
from .result import emit

BOARD_LIMIT = 200
OWNER_LIMIT = 30
MAP_LIMIT = 64 * 1024 * 1024
# An input section of a GNU ld map: optional section name, address, size, the object (wrapped names continue here).
ENTRY = re.compile(r"^\s+(?:(\.\S+)\s+)?0x([0-9a-fA-F]+)\s+0x([0-9a-fA-F]+)\s+(\S.*)$")
ARCHIVE = re.compile(r"([^/\\]+\.a)\((.+)\)$")


def _board(platform: packages.Package, path: Path, defaults: dict[str, str]) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    build: dict[str, Any] = data["build"] if isinstance(data.get("build"), dict) else {}
    upload: dict[str, Any] = data["upload"] if isinstance(data.get("upload"), dict) else {}
    return {
        "id": path.stem,
        "name": data.get("name"),
        "vendor": data.get("vendor"),
        "platform": platform.name,
        "mcu": build.get("mcu"),
        "cpuHz": build.get("f_cpu"),
        "flash": upload.get("maximum_size"),
        "ram": upload.get("maximum_ram_size"),
        "frameworks": data.get("frameworks") or [],
        "uploadProtocol": upload.get("protocol") or defaults.get(platform.name),
    }


def boards(cwd: Path, spelled: Path, raw: str, platform: str | None, text: str | None, defaults: dict[str, str]) -> int:
    request = load(cwd, spelled, raw)
    installed = packages.platforms(request.core)
    if platform:
        installed = [p for p in installed if p.name == platform]
    if not installed:
        raise Refused("core-empty", f"The core folder holds {'no platform ' + platform if platform else 'no platform'}; "
                      "write the project's platformio.ini and run platformio prepare-packages first.")
    needle = (text or "").casefold()
    found: list[dict[str, Any]] = []
    for item in installed:
        folder = item.path / "boards"
        for path in sorted(folder.glob("*.json")) if folder.is_dir() else []:
            entry = _board(item, path, defaults)
            if entry is None:
                continue
            haystack = " ".join(str(entry.get(k) or "") for k in ("id", "name", "vendor", "mcu")).casefold()
            if needle and needle not in haystack:
                continue
            found.append(entry)
    emit({"format": 1, "kind": "platformio-boards", "status": "pass",
          "platforms": [{"name": p.name, "version": p.version} for p in installed],
          "filter": text, "total": len(found), "boards": found[:BOARD_LIMIT], "omitted": max(0, len(found) - BOARD_LIMIT)})
    return 0


def _owner(source: str) -> str:
    source = source.strip().replace("\\", "/")
    archive = ARCHIVE.search(source)
    if archive:
        return archive.group(1)
    parts = [part for part in source.split("/") if part]
    return "/".join(parts[-2:]) if len(parts) > 1 else source


def loaded_sections(elf_path: Path) -> set[str] | None:
    """The output sections the image loads (SHF_ALLOC); None without a readable ELF."""
    try:
        image = elf.read(elf_path)
    except (elf.ElfError, OSError):
        return None
    return {section.name for section in image.sections if section.flags & elf.SHF_ALLOC and section.size}


def contributions(map_path: Path, loaded: set[str] | None) -> dict[str, int]:
    """Bytes per library (`libX.a`) or object file that the image loads, from a GNU ld map. Only input sections of
    output sections the ELF allocates count: debug and Xtensa property sections carry addresses in the map too."""
    sums: dict[str, int] = defaultdict(int)
    if loaded is None or not map_path.is_file() or map_path.stat().st_size > MAP_LIMIT:
        return {}
    started = False
    output = ""
    with map_path.open(encoding="utf-8", errors="replace") as handle:
        for line in handle:
            if not started:
                started = line.startswith("Linker script and memory map")
                continue
            # An output section starts at column 0; its input sections are indented below it.
            if line[:1] not in ("", " ", "\t", "\n", "\r"):
                output = line.split()[0]
            if output not in loaded:
                continue
            match = ENTRY.match(line.rstrip("\n"))
            if not match:
                continue
            address, size, source = int(match.group(2), 16), int(match.group(3), 16), match.group(4)
            # Discarded sections sit at address 0; fill and linker-generated entries name no object.
            if address == 0 or size == 0 or source.startswith(("*", "0x")):
                continue
            if not (ARCHIVE.search(source) or source.rstrip().endswith((".o", ".obj"))):
                continue
            sums[_owner(source)] += size
    return dict(sums)


def _run(cwd: Path, raw: str) -> tuple[Path, dict[str, Any]]:
    from .ops import evidence_run  # noqa: PLC0415 - ops imports this module

    folder, document = evidence_run(cwd, raw)
    if document.get("kind") != "platformio-result" or document.get("operation") != "build" or document.get("status") != "pass":
        raise Refused("evidence", f"{raw} is not a passed platformio build run.")
    return folder, document


def _summary(folder: Path, document: dict[str, Any]) -> dict[str, Any]:
    size = document.get("size") or {}
    elf = size.get("elf") or {}
    environment = document.get("environment") or {}
    return {"runId": document.get("runId"), "environment": environment.get("name"), "board": environment.get("board"),
            "usage": size.get("usage") or {}, "elf": {k: elf.get(k) for k in ("text", "data", "bss")} if elf else None,
            "owners": contributions(folder / "artifacts" / "firmware.map",
                                          loaded_sections(folder / "artifacts" / "firmware.elf"))}


def size(cwd: Path, raw: str, against: str | None) -> int:
    folder, document = _run(cwd, raw)
    this = _summary(folder, document)
    owners = this.pop("owners")
    result: dict[str, Any] = {"format": 1, "kind": "platformio-size", "status": "pass", "build": this,
                              "map": bool(owners)}
    if not against:
        ranked = sorted(owners.items(), key=lambda item: -item[1])
        result["owners"] = [{"owner": name, "bytes": value} for name, value in ranked[:OWNER_LIMIT]]
        result["ownersOmitted"] = max(0, len(ranked) - OWNER_LIMIT)
    else:
        other_folder, other_document = _run(cwd, against)
        other = _summary(other_folder, other_document)
        theirs = other.pop("owners")
        result["against"] = other
        delta: dict[str, Any] = {}
        for key in ("flash", "ram"):
            mine, base = (this["usage"].get(key) or {}).get("used"), (other["usage"].get(key) or {}).get("used")
            delta[key] = mine - base if isinstance(mine, int) and isinstance(base, int) else None
        if this["elf"] and other["elf"]:
            for key in ("text", "data", "bss"):
                mine, base = this["elf"].get(key), other["elf"].get(key)
                delta[key] = mine - base if isinstance(mine, int) and isinstance(base, int) else None
        result["delta"] = delta
        changes = [{"owner": name, "bytes": owners.get(name, 0), "against": theirs.get(name, 0),
                    "delta": owners.get(name, 0) - theirs.get(name, 0)}
                   for name in set(owners) | set(theirs) if owners.get(name, 0) != theirs.get(name, 0)]
        changes.sort(key=lambda item: (-abs(item["delta"]), item["owner"]))
        result["owners"] = changes[:OWNER_LIMIT]
        result["ownersOmitted"] = max(0, len(changes) - OWNER_LIMIT)
        result["map"] = bool(owners) and bool(theirs)
    if not result["map"]:
        result["note"] = "A build run without firmware.map has no per-library breakdown; the totals still compare."
    emit(result)
    return 0
