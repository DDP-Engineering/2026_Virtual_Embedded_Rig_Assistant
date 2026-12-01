"""Words <-> engineering values of profile points (spec REQ-DATA-50e0a9b5 sections 4-5). Pure functions.

A register point's bytes come from its words in word order (high-first: the first register holds the most
significant word), each word's two bytes in byte order (big: the high byte first), then the type is read big-endian.
Engineering value = raw x scale + offset, rounded to 9 decimals when scaled so 250 x 0.1 reads 25.
"""

from __future__ import annotations

import math
import struct

from .profile import Point
from .report import refused

FORMATS = {"int16": "h", "uint16": "H", "int32": "i", "uint32": "I", "float32": "f", "int64": "q", "uint64": "Q", "float64": "d"}
BOOL_TEXT = {"true": True, "1": True, "on": True, "false": False, "0": False, "off": False}


def hex_words(words: list[int]) -> list[str]:
    return [f"{word:04x}" for word in words]


def _to_bytes(point: Point, words: list[int]) -> bytes:
    ordered = words if point.word_order == "high-first" else list(reversed(words))
    return b"".join(word.to_bytes(2, "big" if point.byte_order == "big" else "little") for word in ordered)


def _to_words(point: Point, data: bytes) -> list[int]:
    words = [int.from_bytes(data[index : index + 2], "big" if point.byte_order == "big" else "little") for index in range(0, len(data), 2)]
    return words if point.word_order == "high-first" else list(reversed(words))


def decode(point: Point, words: list[int]) -> int | float:
    """The engineering value of a register point; ValueError for a float that is not finite."""
    (raw,) = struct.unpack(">" + FORMATS[point.type], _to_bytes(point, words))
    if isinstance(raw, float) and not math.isfinite(raw):
        raise ValueError("not finite")
    if not point.scaled:
        return raw
    return round(raw * point.scale + point.offset, 9)


def parse(point: Point, text: str) -> bool | float:
    """The engineering value a write names, refused as `invalid-value` when it is not one."""
    if point.bit:
        value = BOOL_TEXT.get(text.strip().lower())
        if value is None:
            raise refused("invalid-value", f"A coil takes true, false, 1, 0, on or off; '{text[:40]}' is none of them.")
        return value
    try:
        number = float(text)
    except ValueError as error:
        raise refused("invalid-value", f"Point {point.name} takes a number; '{text[:40]}' is not one.") from error
    if not math.isfinite(number):
        raise refused("invalid-value", f"Point {point.name} takes a finite number.")
    return number


def encode(point: Point, value: float) -> list[int]:
    """The words a register point is written with; `not-representable` when its type cannot hold the value."""
    raw = (value - point.offset) / point.scale
    fmt = FORMATS[point.type]
    if point.type.startswith("float"):
        try:
            data = struct.pack(">" + fmt, raw)
        except (OverflowError, struct.error) as error:
            raise refused("not-representable", f"{value} does not fit point {point.name} ({point.type}).") from error
        if not math.isfinite(struct.unpack(">" + fmt, data)[0]):
            raise refused("not-representable", f"{value} does not fit point {point.name} ({point.type}).")
    else:
        whole = round(raw)
        if abs(raw - whole) > 1e-9 * max(1.0, abs(raw)):
            raise refused("not-representable", f"{value} is not a whole step of point {point.name} (scale {point.scale}, offset {point.offset}).")
        try:
            data = struct.pack(">" + fmt, whole)
        except struct.error as error:
            raise refused("not-representable", f"{value} is outside the range of point {point.name} ({point.type}).") from error
    return _to_words(point, data)
