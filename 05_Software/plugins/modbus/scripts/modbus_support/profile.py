"""Device profiles of modbus-tool: a workbench JSON file of named points (spec REQ-DATA-50e0a9b5 section 4).

A point has a table and an address given separately, read with the profile's explicit `addressBase`: no 4xxxx
notation is ever interpreted. Every rule is checked before a connection is opened (REQ-REL-121dadfd).
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .report import Refused, problem, refused

LIMIT_BYTES = 64 * 1024
MAX_POINTS = 256
NAME = re.compile(r"[a-z][a-z0-9_]{0,47}")
PRINTABLE = re.compile(r"[\x20-\x7e]{1,64}")
# table -> (read function, writable)
TABLES = {"coil": (1, True), "discrete-input": (2, False), "holding-register": (3, True), "input-register": (4, False)}
# type -> registers (0 for a bit)
TYPES = {"bool": 0, "int16": 1, "uint16": 1, "int32": 2, "uint32": 2, "float32": 2, "int64": 4, "uint64": 4, "float64": 4}
TOP_KEYS = {"format", "name", "addressBase", "byteOrder", "wordOrder", "points", "note"}
POINT_KEYS = {
    "name", "table", "address", "type", "byteOrder", "wordOrder", "scale", "offset", "unit", "tolerance", "readClears",
    "tag", "note", "writable", "min", "max", "effect", "readback", "writeFunction",
}
WRITE_KEYS = ("min", "max", "effect", "readback", "writeFunction")


@dataclass(frozen=True)
class Point:
    name: str
    table: str
    address: int
    pdu: int
    type: str
    byte_order: str
    word_order: str
    scale: float
    offset: float
    unit: str
    tolerance: float
    read_clears: bool
    tag: str
    note: str
    writable: bool
    minimum: float | None
    maximum: float | None
    effect: str
    readback: bool
    write_function: int

    @property
    def count(self) -> int:
        return max(1, TYPES[self.type])

    @property
    def bit(self) -> bool:
        return self.type == "bool"

    @property
    def read_function(self) -> int:
        return TABLES[self.table][0]

    @property
    def scaled(self) -> bool:
        return self.scale != 1 or self.offset != 0

    def meta(self) -> dict[str, Any]:
        """The point's identity as every result repeats it."""
        shown: dict[str, Any] = {"name": self.name, "table": self.table, "address": self.address, "pdu": self.pdu, "function": self.read_function, "type": self.type}
        if self.unit:
            shown["unit"] = self.unit
        if self.tag:
            shown["tag"] = self.tag
        shown["tolerance"] = self.tolerance
        return shown

    def summary(self) -> dict[str, Any]:
        shown = self.meta()
        shown.update({"writable": self.writable, "readClears": self.read_clears})
        if self.bit is False:
            shown.update({"byteOrder": self.byte_order, "wordOrder": self.word_order, "scale": self.scale, "offset": self.offset})
        if self.writable:
            if not self.bit:
                shown.update({"min": self.minimum, "max": self.maximum, "writeFunction": self.write_function})
            shown["readback"] = self.readback
            if self.effect:
                shown["effect"] = self.effect
        return shown


@dataclass(frozen=True)
class Profile:
    path: str
    sha256: str
    name: str
    base: int
    points: dict[str, Point]
    warnings: tuple[dict[str, Any], ...]

    def identity(self) -> dict[str, Any]:
        return {"path": self.path, "sha256": self.sha256, "name": self.name}

    def summary(self) -> dict[str, Any]:
        return {**self.identity(), "addressBase": self.base, "points": [point.summary() for point in self.points.values()]}

    def select(self, names: list[str] | None, clears: bool) -> list[Point]:
        """The points a read or capture takes: the named ones, or all; a read-to-clear point only with --clears."""
        if names:
            chosen = []
            for name in names:
                if name not in self.points:
                    raise refused("point-unknown", f"The profile declares no point {name}.")
                if name not in [point.name for point in chosen]:
                    chosen.append(self.points[name])
        else:
            chosen = [point for point in self.points.values() if clears or not point.read_clears]
        clearing = [point.name for point in chosen if point.read_clears]
        if clearing and not clears:
            raise refused("read-clears", f"Reading {', '.join(clearing)} changes the device (the profile declares readClears); name --clears to read it.")
        if not chosen:
            raise refused("point-unknown", "No point is left to read; every declared point clears when read, so name --clears.")
        return chosen


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _reject_constant(name: str) -> Any:
    raise ValueError(f"{name} is not JSON")


def _point(raw: Any, index: int, base: int, byte_order: str, word_order: str) -> Point:
    where = f"points[{index}]"

    def bad(rule: str) -> Refused:
        return refused("profile", f"The profile's {where} {rule}.")

    if not isinstance(raw, dict):
        raise bad("must be an object")
    unknown = set(raw) - POINT_KEYS
    if unknown:
        raise bad(f"has unknown fields: {', '.join(sorted(unknown))}")
    name = raw.get("name")
    if not isinstance(name, str) or not NAME.fullmatch(name):
        raise bad("needs a name of a lower-case letter followed by up to 47 lower-case letters, digits or _")
    where = f"point {name}"
    table, kind = raw.get("table"), raw.get("type")
    if table not in TABLES:
        raise bad("needs a table: coil, discrete-input, holding-register or input-register")
    if kind not in TYPES:
        raise bad("needs a type: bool, int16, uint16, int32, uint32, float32, int64, uint64 or float64")
    if (kind == "bool") != (table in ("coil", "discrete-input")):
        raise bad("must be bool exactly when its table is coil or discrete-input")
    address = raw.get("address")
    if not isinstance(address, int) or isinstance(address, bool):
        raise bad("needs an integer address")
    pdu = address - base
    count = max(1, TYPES[kind])
    if pdu < 0 or pdu + count - 1 > 65535:
        raise bad(f"lies outside the 65536 addresses of its table with addressBase {base}")
    orders = {"byteOrder": raw.get("byteOrder", byte_order), "wordOrder": raw.get("wordOrder", word_order)}
    if orders["byteOrder"] not in ("big", "little") or orders["wordOrder"] not in ("high-first", "low-first"):
        raise bad("takes byteOrder big or little and wordOrder high-first or low-first")
    if kind == "bool" and any(key in raw for key in ("scale", "offset", "byteOrder", "wordOrder")):
        raise bad("is a bit and takes no scale, offset or byte and word order")
    scale, offset = raw.get("scale", 1), raw.get("offset", 0)
    if not _number(scale) or scale == 0 or not _number(offset):
        raise bad("takes a finite non-zero scale and a finite offset")
    tolerance = raw.get("tolerance", 0)
    if not _number(tolerance) or tolerance < 0:
        raise bad("takes a finite tolerance of 0 or more")
    unit, tag, note = raw.get("unit", ""), raw.get("tag", ""), raw.get("note", "")
    if not isinstance(unit, str) or len(unit) > 16:
        raise bad("takes a unit of at most 16 characters")
    if not isinstance(tag, str) or (tag and not PRINTABLE.fullmatch(tag)):
        raise bad("takes a tag of 1 to 64 printable ASCII characters")
    if not isinstance(note, str) or len(note) > 256:
        raise bad("takes a note of at most 256 characters")
    read_clears, writable = raw.get("readClears", False), raw.get("writable", False)
    if not isinstance(read_clears, bool) or not isinstance(writable, bool):
        raise bad("takes readClears and writable as true or false")
    minimum = maximum = None
    effect, readback, write_function = "", True, 16 if count > 1 else 6
    if writable:
        if not TABLES[table][1]:
            raise bad(f"cannot be writable: the {table} table is read-only in Modbus")
        if kind != "bool":
            minimum, maximum = raw.get("min"), raw.get("max")
            if not _number(minimum) or not _number(maximum) or float(minimum) > float(maximum):  # type: ignore[arg-type]
                raise bad("is writable and needs finite min and max in engineering units, min not above max")
        elif "min" in raw or "max" in raw:
            raise bad("is a coil and takes no min or max")
        effect = raw.get("effect", "")
        if not isinstance(effect, str) or ("effect" in raw and not 1 <= len(effect) <= 200):
            raise bad("takes an effect of 1 to 200 characters")
        readback = raw.get("readback", True)
        if not isinstance(readback, bool):
            raise bad("takes readback as true or false")
        write_function = raw.get("writeFunction", write_function)
        if kind == "bool":
            if "writeFunction" in raw:
                raise bad("is a coil and is written with function 5")
            write_function = 5
        elif write_function not in (6, 16) or isinstance(write_function, bool) or (count > 1 and write_function != 16):
            raise bad("takes writeFunction 6 or 16, and 16 for a value of several registers")
    else:
        declared = [key for key in WRITE_KEYS if key in raw]
        if declared:
            raise bad(f"declares {', '.join(declared)} but is not writable")
    return Point(
        name, table, address, pdu, kind, orders["byteOrder"], orders["wordOrder"], scale, offset, unit, tolerance,
        read_clears, tag, note, writable, minimum, maximum, effect, readback, write_function,
    )


def load(file: Path, shown: str) -> Profile:
    try:
        size = file.stat().st_size
        if size > LIMIT_BYTES:
            raise refused("profile", f"The profile {shown} is larger than 64 KiB.")
        data = file.read_bytes()
    except OSError as error:
        raise refused("profile", f"The profile {shown} cannot be read: {error.strerror or error}.") from error
    try:
        document = json.loads(data.decode("utf-8"), parse_constant=_reject_constant)
    except (UnicodeDecodeError, ValueError) as error:
        raise refused("profile", f"The profile {shown} is not valid UTF-8 JSON.") from error

    def bad(rule: str) -> Refused:
        return refused("profile", f"The profile {shown} {rule}.")

    if not isinstance(document, dict):
        raise bad("must be a JSON object")
    unknown = set(document) - TOP_KEYS
    if unknown:
        raise bad(f"has unknown fields: {', '.join(sorted(unknown))}")
    if document.get("format") != 1 or isinstance(document.get("format"), bool):
        raise bad("must declare format 1")
    note = document.get("note", "")
    if not isinstance(note, str) or len(note) > 256:
        raise bad("takes a note of at most 256 characters")
    name = document.get("name")
    if not isinstance(name, str) or not 1 <= len(name) <= 128:
        raise bad("needs a name of 1 to 128 characters")
    base = document.get("addressBase")
    if base not in (0, 1) or isinstance(base, bool):
        raise bad("needs addressBase 0 or 1: the convention of the device's documentation")
    byte_order, word_order = document.get("byteOrder", "big"), document.get("wordOrder", "high-first")
    if byte_order not in ("big", "little") or word_order not in ("high-first", "low-first"):
        raise bad("takes byteOrder big or little and wordOrder high-first or low-first")
    raw_points = document.get("points")
    if not isinstance(raw_points, list) or not 1 <= len(raw_points) <= MAX_POINTS:
        raise bad(f"needs 1 to {MAX_POINTS} points")
    points: dict[str, Point] = {}
    warnings = []
    for index, raw in enumerate(raw_points):
        point = _point(raw, index, base, byte_order, word_order)
        if point.name in points:
            raise bad(f"declares the point {point.name} twice")
        points[point.name] = point
        if base == 1 and point.table in ("holding-register", "input-register") and 30001 <= point.address <= 49999:
            warnings.append(problem("register-notation", f"Point {point.name} has address {point.address} with addressBase 1: if the documentation writes registers as 3xxxx/4xxxx, the address is that number without its table digit."))
    return Profile(shown, hashlib.sha256(data).hexdigest(), name, base, points, tuple(warnings))
