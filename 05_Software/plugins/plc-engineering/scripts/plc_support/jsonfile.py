"""Refusals, bounded JSON files, atomic writes and field checks shared by every operation (spec REQ-DATA-24a47b35)."""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
IEC_NAME = re.compile(r"[A-Za-z][A-Za-z0-9_]{0,31}")
REQ_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,31}")
# IEC 61131-3 keywords and the type names a tag may not take.
KEYWORDS = frozenset(
    word.upper()
    for word in """ABS AND ANY ARRAY AT BOOL BY BYTE CASE CONFIGURATION CONSTANT DATE DINT DO DT DWORD ELSE ELSIF END_CASE
    END_CONFIGURATION END_FOR END_FUNCTION END_FUNCTION_BLOCK END_IF END_PROGRAM END_REPEAT END_RESOURCE END_STRUCT
    END_TYPE END_VAR END_WHILE EXIT FALSE FOR FUNCTION FUNCTION_BLOCK IF INT LINT LREAL MOD NOT OF ON OR PROGRAM REAL
    REPEAT RESOURCE RETAIN RETURN SINT STRING STRUCT TASK THEN TIME TO TOD TRUE TYPE UDINT UINT ULINT UNTIL USINT VAR
    VAR_EXTERNAL VAR_GLOBAL VAR_INPUT VAR_IN_OUT VAR_OUTPUT VAR_TEMP WHILE WITH WORD XOR LWORD TON TOF""".split()
)


class Refused(Exception):
    """Refused before anything changed: `{code, message}` problems, exit 2."""

    def __init__(self, problems: list[dict[str, Any]]) -> None:
        super().__init__(problems[0]["message"] if problems else "refused")
        self.problems = problems


def problem(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def refused(code: str, message: str, **extra: Any) -> Refused:
    return Refused([problem(code, message, **extra)])


@dataclass(frozen=True)
class Loaded:
    path: str
    data: dict[str, Any]
    raw: bytes
    sha256: str


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load(file: Path, shown: str, limit: int, code: str, kind: str | None = None) -> Loaded:
    """A UTF-8 JSON object of at most `limit` bytes with `format` 1 (and `kind`, when given)."""
    try:
        size = file.stat().st_size
        if size > limit:
            raise refused(code, f"{shown} has {size} bytes; at most {limit} are read.")
        raw = file.read_bytes()
    except OSError as error:
        raise refused(code, f"{shown} cannot be read: {error.strerror or error}.") from error
    try:
        data = json.loads(raw.decode("utf-8"), parse_constant=_no_constant, parse_float=_finite, parse_int=_bounded)
    except (UnicodeDecodeError, ValueError) as error:
        raise refused(code, f"{shown} is not UTF-8 JSON: {str(error)[:200]}.") from error
    if not isinstance(data, dict):
        raise refused(code, f"{shown} must hold one JSON object.")
    if kind is not None and data.get("kind") != kind:
        raise refused(code, f"{shown} must have kind {kind}, not {str(data.get('kind'))[:60]}.")
    if data.get("format") != 1 or isinstance(data.get("format"), bool):
        raise refused(code, f"{shown} must have format 1.")
    return Loaded(shown, data, raw, sha256(raw))


def _no_constant(name: str) -> Any:
    raise ValueError(f"{name} is not a JSON number")


def _finite(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f"{text[:40]} does not fit a finite number")
    return value


def _bounded(text: str) -> int:
    value = int(text)
    try:
        float(value)
    except OverflowError as error:
        raise ValueError(f"{text[:40]}... does not fit a finite number") from error
    return value


def write_json(path: Path, document: Any, exclusive: bool = False) -> bytes:
    """Written aside and renamed (or created exclusively), so a killed helper never leaves half a document."""
    data = (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    write_bytes(path, data, exclusive)
    return data


def write_bytes(path: Path, data: bytes, exclusive: bool = False) -> None:
    if exclusive:
        with open(path, "xb") as handle:
            handle.write(data)
        return
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_bytes(data)
    os.replace(temporary, path)


class Fields:
    """Typed reads of one JSON object; every violation is refused with `code` and the field's path."""

    def __init__(self, data: Any, where: str, code: str, allowed: tuple[str, ...] | None = None) -> None:
        if not isinstance(data, dict):
            raise refused(code, f"{where} must be an object.")
        self.data = data
        self.where = where
        self.code = code
        if allowed is not None:
            unknown = sorted(set(data) - set(allowed))
            if unknown:
                raise refused(code, f"{where} has unknown field(s): {', '.join(unknown)[:200]}.")

    def bad(self, key: str, what: str) -> Refused:
        return refused(self.code, f"{self.where}.{key} {what}.")

    def has(self, key: str) -> bool:
        return key in self.data

    def text(self, key: str, low: int = 1, high: int = 200, default: str | None = None) -> str:
        if key not in self.data and default is not None:
            return default
        value = self.data.get(key)
        if not isinstance(value, str) or not low <= len(value) <= high or _CONTROL.search(value):
            raise self.bad(key, f"must be text of {low}-{high} characters without control characters")
        return value

    def name(self, key: str) -> str:
        value = self.data.get(key)
        if not isinstance(value, str) or not IEC_NAME.fullmatch(value) or "__" in value or value.upper() in KEYWORDS:
            raise self.bad(key, "must be an IEC identifier: a letter, then up to 31 letters, digits or '_', no '__', no keyword")
        return value

    def choice(self, key: str, choices: tuple[str, ...], default: str | None = None) -> str:
        if key not in self.data and default is not None:
            return default
        value = self.data.get(key)
        if value not in choices:
            raise self.bad(key, f"must be one of {', '.join(choices)}")
        return value

    def number(self, key: str, low: float | None = None, high: float | None = None, integer: bool = False) -> float:
        value = self.data.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise self.bad(key, "must be a finite number")
        if integer and value != int(value):
            raise self.bad(key, "must be an integer")
        if (low is not None and value < low) or (high is not None and value > high):
            raise self.bad(key, f"must lie in {low}..{high}")
        return int(value) if integer else value

    def optional_number(self, key: str, low: float | None = None, high: float | None = None) -> float | None:
        if key not in self.data:
            return None
        return self.number(key, low, high)

    def boolean(self, key: str) -> bool:
        value = self.data.get(key)
        if not isinstance(value, bool):
            raise self.bad(key, "must be true or false")
        return value

    def items(self, key: str, low: int, high: int, required: bool = True) -> list[Any]:
        if key not in self.data and not required:
            return []
        value = self.data.get(key)
        if not isinstance(value, list) or not low <= len(value) <= high:
            raise self.bad(key, f"must be a list of {low}-{high} entries")
        return value

    def texts(self, key: str, low: int, high: int, length: int = 200, required: bool = True) -> list[str]:
        values = self.items(key, low, high, required=required)
        for index, value in enumerate(values):
            if not isinstance(value, str) or not 1 <= len(value) <= length or _CONTROL.search(value):
                raise refused(self.code, f"{self.where}.{key}[{index}] must be text of 1-{length} characters.")
        return values

    def child(self, key: str, allowed: tuple[str, ...] | None = None) -> Fields:
        return Fields(self.data.get(key), f"{self.where}.{key}", self.code, allowed)


def clean_text(value: str, option: str, high: int) -> str:
    """A text option: 1-`high` characters without control characters."""
    if not 1 <= len(value) <= high or _CONTROL.search(value):
        raise refused("arguments", f"{option} takes 1-{high} characters without control characters.")
    return value
