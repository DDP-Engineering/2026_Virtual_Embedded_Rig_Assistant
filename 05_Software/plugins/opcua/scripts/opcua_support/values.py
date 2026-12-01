"""OPC UA built-in types, value conversion both ways and status codes (spec REQ-DATA-cc17ab09 sections 4-5).

Pure functions without asyncua: `parse` turns the text of --value or --arg into a value of the declared type before any
connection (REQ-SEC-f07302f8, REQ-SEC-899627bb); `show` turns a received value into JSON; `status` names a status code
and its severity (REQ-FUNC-0495ebfe).
"""

from __future__ import annotations

import base64
import math
import re
import struct
import uuid
from datetime import datetime, timezone
from typing import Any

# Built-in type name -> its id, which is both the Variant type and the DataType node id i=<id> of namespace 0.
TYPES = {
    "Boolean": 1,
    "SByte": 2,
    "Byte": 3,
    "Int16": 4,
    "UInt16": 5,
    "Int32": 6,
    "UInt32": 7,
    "Int64": 8,
    "UInt64": 9,
    "Float": 10,
    "Double": 11,
    "String": 12,
    "DateTime": 13,
    "ByteString": 15,
}
NAMES = {number: name for name, number in TYPES.items()}
INTEGERS = {
    "SByte": (-(2**7), 2**7 - 1),
    "Byte": (0, 2**8 - 1),
    "Int16": (-(2**15), 2**15 - 1),
    "UInt16": (0, 2**16 - 1),
    "Int32": (-(2**31), 2**31 - 1),
    "UInt32": (0, 2**32 - 1),
    "Int64": (-(2**63), 2**63 - 1),
    "UInt64": (0, 2**64 - 1),
}
FLOAT_MAX = 3.4028234663852886e38
NUMERIC = (*INTEGERS, "Float", "Double")
WRITABLE = ("Boolean", *NUMERIC, "String")
INTEGER_TEXT = re.compile(r"[+-]?\d{1,20}")
FLOAT_TEXT = re.compile(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d{1,3})?")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
TEXT_LIMIT = 1024
BYTES_LIMIT = 256
SEVERITY = {0: "good", 1: "uncertain", 2: "bad", 3: "bad"}
OVERFLOW_BIT = 0x0080
DATA_VALUE_INFO = 0x0400


class Invalid(ValueError):
    """Text that is no value of the type, or a value outside the declared limits (`code` names which)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def in_range(kind: str, value: float) -> bool:
    if kind in INTEGERS:
        low, high = INTEGERS[kind]
        return low <= value <= high
    if kind == "Float":
        return -FLOAT_MAX <= value <= FLOAT_MAX
    return math.isfinite(value)


def parse(kind: str, text: str, minimum: float | None, maximum: float | None, max_length: int | None, what: str) -> Any:
    """The value of `text` for a declared writable type within its limits; raises Invalid."""
    if kind == "Boolean":
        lowered = text.strip().lower()
        if lowered in ("true", "1"):
            return True
        if lowered in ("false", "0"):
            return False
        raise Invalid("invalid-value", f"{what} takes true, false, 1 or 0, not '{text[:40]}'.")
    if kind == "String":
        if CONTROL.search(text):
            raise Invalid("invalid-value", f"{what} takes text without control characters.")
        if max_length is not None and len(text) > max_length:
            raise Invalid("invalid-value", f"{what} takes at most {max_length} characters, not {len(text)}.")
        return text
    if kind in INTEGERS:
        if not INTEGER_TEXT.fullmatch(text.strip()):
            raise Invalid("invalid-value", f"{what} takes a whole number for {kind}, not '{text[:40]}'.")
        value: Any = int(text.strip())
    elif kind in ("Float", "Double"):
        if not FLOAT_TEXT.fullmatch(text.strip()):
            raise Invalid("invalid-value", f"{what} takes a finite decimal number for {kind}, not '{text[:40]}'.")
        value = float(text.strip())
        if not math.isfinite(value):
            raise Invalid("invalid-value", f"{what} takes a finite number.")
    else:
        raise Invalid("invalid-value", f"{what} has the type {kind}, which opcua-tool does not write.")
    if not in_range(kind, value):
        raise Invalid("invalid-value", f"{what}: {text[:40]} lies outside the range of {kind}.")
    if minimum is not None and maximum is not None and not minimum <= value <= maximum:
        raise Invalid("out-of-range", f"{what}: {text[:40]} lies outside {minimum}..{maximum} declared in the profile.")
    return value


def single(value: float) -> float:
    """A double rounded to single precision, as a Float node keeps it."""
    return struct.unpack("<f", struct.pack("<f", value))[0]


def same(kind: str, written: Any, read: Any, tolerance: float) -> bool:
    """Whether a readback equals the written value: Float/Double within the tolerance, a Float after rounding."""
    if kind in ("Float", "Double"):
        if isinstance(read, bool) or not isinstance(read, (int, float)) or not math.isfinite(read):
            return False
        expected = single(float(written)) if kind == "Float" else float(written)
        return abs(float(read) - expected) <= tolerance
    if kind in INTEGERS:
        return isinstance(read, int) and not isinstance(read, bool) and read == written
    return type(read) is type(written) and read == written


def show(value: Any) -> tuple[Any, dict[str, Any]]:
    """A received scalar as JSON, and extra fields (`nonFinite`, `truncated`)."""
    extra: dict[str, Any] = {}
    if isinstance(value, float) and not math.isfinite(value):
        extra["nonFinite"] = "nan" if math.isnan(value) else ("inf" if value > 0 else "-inf")
        return None, extra
    if isinstance(value, datetime):
        moment = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"), extra
    if isinstance(value, (bytes, bytearray)):
        if len(value) > BYTES_LIMIT:
            extra["truncated"] = True
        return bytes(value[:BYTES_LIMIT]).hex(), extra
    if isinstance(value, str):
        if len(value) > TEXT_LIMIT:
            extra["truncated"] = True
        return value[:TEXT_LIMIT], extra
    if isinstance(value, uuid.UUID):
        return str(value), extra
    if value is None or isinstance(value, (bool, int, float)):
        return value, extra
    if isinstance(value, (list, tuple)):
        extra["array"] = True
        return None, extra
    return str(value)[:TEXT_LIMIT], extra


def timestamp(value: datetime | None) -> str | None:
    if value is None:
        return None
    moment = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def status(code: int) -> dict[str, Any]:
    """`{code, name, severity}` of a status code; severity from its top two bits."""
    from asyncua.ua.status_codes import get_name_and_doc  # noqa: PLC0415 - names only

    base = code & 0xFFFF0000
    try:
        name = get_name_and_doc(base)[0]
    except Exception:  # noqa: BLE001 - an unknown code keeps its number
        name = f"0x{base:08X}"
    shown: dict[str, Any] = {"code": code, "name": name, "severity": SEVERITY[(code >> 30) & 3]}
    if code & DATA_VALUE_INFO and code & OVERFLOW_BIT:
        shown["overflow"] = True
    return shown


def node_text(namespace_uri: str, kind: str, identifier: Any) -> str:
    """A node id as `nsu=<uri>;<kind>=<identifier>`, or `<kind>=<identifier>` in namespace 0."""
    if kind == "b":
        identifier = base64.b64encode(identifier).decode("ascii")
    prefix = f"nsu={namespace_uri};" if namespace_uri and namespace_uri != "http://opcfoundation.org/UA/" else ""
    return f"{prefix}{kind}={identifier}"
