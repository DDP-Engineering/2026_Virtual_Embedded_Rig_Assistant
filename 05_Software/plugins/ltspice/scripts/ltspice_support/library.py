"""A part of LTspice's own library (spec REQ-DATA-0f9e36a3 §10): its symbol's model file, prefix and pins in netlist
order, and the component values and directives of LTspice's example schematic for it. Read-only; paths are given
relative to the LTspice folder (`lib/...`, `examples/...`)."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from .netlist import library_root

NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.+-]{0,63}")
EXAMPLES_SHOWN = 8
SUGGESTIONS = 12


def _text(path: Path) -> str:
    """LTspice writes symbols and schematics as UTF-16 (with or without a BOM), UTF-8 or Latin-1 (`µ` as 0xB5)."""
    data = path.read_bytes()[: 2 * 1024 * 1024]
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16", errors="replace")
    if b"\x00" in data[:200]:
        return data[: len(data) - len(data) % 2].decode("utf-16-le", errors="replace")
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return data.decode("latin-1")


def _find(folder: Path, file_name: str) -> list[Path]:
    wanted = file_name.casefold()
    return sorted((p for p in folder.rglob("*") if p.is_file() and p.name.casefold() == wanted), key=lambda p: str(p).casefold()) if folder.is_dir() else []


def _symbol(text: str) -> dict[str, Any]:
    attributes: dict[str, str] = {}
    pins: list[dict[str, Any]] = []
    for line in text.splitlines():
        parts = line.strip().split(None, 2)
        if len(parts) < 2:
            continue
        if parts[0] == "SYMATTR" and len(parts) == 3:
            attributes[parts[1]] = parts[2].strip()
        elif parts[0] == "PIN":
            pins.append({})
        elif parts[0] == "PINATTR" and pins and len(parts) == 3:
            if parts[1] == "PinName":
                pins[-1]["name"] = parts[2].strip()
            elif parts[1] == "SpiceOrder" and parts[2].strip().isdigit():
                pins[-1]["order"] = int(parts[2].strip())
    ordered = sorted((p for p in pins if "order" in p), key=lambda p: p["order"])
    return {"attributes": attributes, "pins": [{"order": p["order"], "name": p.get("name", "")} for p in ordered]}


def _example(text: str) -> dict[str, Any]:
    components: list[dict[str, str]] = []
    directives: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("SYMBOL "):
            fields = stripped.split()
            components.append({"symbol": fields[1] if len(fields) > 1 else ""})
        elif stripped.startswith("SYMATTR ") and components:
            parts = stripped.split(None, 2)
            if len(parts) == 3 and parts[1] in ("InstName", "Value", "Value2", "SpiceLine"):
                key = {"InstName": "inst", "Value": "value", "Value2": "value2", "SpiceLine": "spiceLine"}[parts[1]]
                components[-1][key] = parts[2].strip()
        elif stripped.startswith("TEXT "):
            # TEXT x y align size !directive (a leading ';' marks a comment, not a directive)
            fields = stripped.split(None, 5)
            if len(fields) == 6 and fields[5].startswith("!"):
                directives.extend(d.strip() for d in fields[5][1:].split("\\n") if d.strip())
    return {"components": components[:200], "directives": directives[:50]}


def part(name: str) -> dict[str, Any]:
    if not NAME.fullmatch(name):
        return {"status": "error", "errors": [{"code": "schema", "path": "--name", "message": "Name a part such as LT8609: letters, digits, '.', '_', '+' or '-'."}]}
    lib = library_root()
    if lib is None or not (lib / "sym").is_dir():
        return {"status": "error", "errors": [{"code": "library", "path": "", "message": "LTspice's library is not unpacked under %LOCALAPPDATA%\\LTspice\\lib: start LTspice once so it unpacks lib.zip."}]}
    top = lib.parent
    symbols = _find(lib / "sym", f"{name}.asy")
    if not symbols:
        stem = name.casefold()
        near = sorted({p.stem for p in (lib / "sym").rglob("*.asy") if p.stem.casefold().startswith(stem[: max(3, len(stem) - 1)])}, key=str.casefold)
        return {"status": "error", "errors": [{"code": "part", "path": "--name", "message": f"LTspice's library has no symbol named {name}."}],
                "suggestions": near[:SUGGESTIONS]}
    symbol_path = symbols[0]
    symbol = _symbol(_text(symbol_path))
    attributes = symbol["attributes"]
    model_name = attributes.get("SpiceModel", "")
    model_files = _find(lib / "sub", model_name) + _find(lib / "cmp", model_name) if model_name else []
    prefix = attributes.get("Prefix", "")
    value = attributes.get("Value", name)
    pins = symbol["pins"]
    result: dict[str, Any] = {
        "status": "ok", "part": name, "symbol": symbol_path.relative_to(top).as_posix(),
        "description": attributes.get("Description", ""), "prefix": prefix, "value": value,
        "model": {"file": model_name, "found": [p.relative_to(top).as_posix() for p in model_files],
                  "include": f".lib {model_name}" if model_name else None},
        "pins": pins,
        # The instance line with each pin's name where its node goes; the user's circuit names the nodes.
        "instance": f"{prefix or 'X'}U1 {' '.join('<' + (p['name'] or str(p['order'])) + '>' for p in pins)} {value}" if pins else None,
    }
    examples = sorted(_find(top / "examples", f"{name}.asc") + [p for p in (top / "examples").rglob(f"{name}*.asc") if p.stem.casefold() != name.casefold()],
                      key=lambda p: (p.stem.casefold() != name.casefold(), str(p).casefold())) if (top / "examples").is_dir() else []
    result["examples"] = [p.relative_to(top).as_posix() for p in examples[:EXAMPLES_SHOWN]]
    if examples and examples[0].stem.casefold() == name.casefold():
        result["example"] = {"file": examples[0].relative_to(top).as_posix(), **_example(_text(examples[0]))}
    return result
