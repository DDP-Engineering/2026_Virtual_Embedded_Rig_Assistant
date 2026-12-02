"""Refusals, bounded JSON files and field checks shared by the plan, the contracts and the run (spec REQ-DATA-dbe88ed7
section 2.1)."""

from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

IDENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,31}")
SHA256 = re.compile(r"[0-9a-f]{64}")
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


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
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        raise refused(code, f"{shown} is not UTF-8 JSON: {str(error)[:200]}.") from error
    if not isinstance(data, dict):
        raise refused(code, f"{shown} must hold one JSON object.")
    if data.get("format") != 1 or isinstance(data.get("format"), bool):
        raise refused(code, f"{shown} must have format 1.")
    if kind is not None and data.get("kind") != kind:
        raise refused(code, f"{shown} must have kind {kind}, not {str(data.get('kind'))[:60]}.")
    return Loaded(shown, data, raw, hashlib.sha256(raw).hexdigest())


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

    def ident(self, key: str) -> str:
        value = self.data.get(key)
        if not isinstance(value, str) or not IDENT.fullmatch(value):
            raise self.bad(key, "must be 1-32 letters, digits, '.', '_' or '-', starting with a letter or digit")
        return value

    def choice(self, key: str, choices: tuple[str, ...], default: str | None = None) -> str:
        if key not in self.data and default is not None:
            return default
        value = self.data.get(key)
        if value not in choices:
            raise self.bad(key, f"must be one of {', '.join(choices)}")
        return value

    def number(self, key: str, low: float | None = None, high: float | None = None, default: float | None = None) -> float:
        if key not in self.data and default is not None:
            return default
        value = self.data.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise self.bad(key, "must be a finite number")
        if (low is not None and value < low) or (high is not None and value > high):
            raise self.bad(key, f"must lie in {low}..{high}")
        return value

    def boolean(self, key: str, default: bool = False) -> bool:
        if key not in self.data:
            return default
        value = self.data.get(key)
        if not isinstance(value, bool):
            raise self.bad(key, "must be true or false")
        return value

    def sha(self, key: str) -> str:
        value = self.data.get(key)
        if not isinstance(value, str) or not SHA256.fullmatch(value):
            raise self.bad(key, "must be 64 lowercase hexadecimal digits (SHA-256)")
        return value

    def items(self, key: str, low: int, high: int, required: bool = True) -> list[Any]:
        if key not in self.data and not required:
            return []
        value = self.data.get(key)
        if not isinstance(value, list) or not low <= len(value) <= high:
            raise self.bad(key, f"must be a list of {low}-{high} entries")
        return value

    def texts(self, key: str, low: int, high: int, length: int = 200) -> list[str]:
        values = self.items(key, low, high, required=low > 0)
        for index, value in enumerate(values):
            if not isinstance(value, str) or not 1 <= len(value) <= length or _CONTROL.search(value):
                raise refused(self.code, f"{self.where}.{key}[{index}] must be text of 1-{length} characters.")
        return values

    def child(self, key: str, allowed: tuple[str, ...] | None = None, required: bool = True) -> Fields | None:
        if key not in self.data and not required:
            return None
        return Fields(self.data.get(key), f"{self.where}.{key}", self.code, allowed)


def clean_text(value: str, option: str, high: int) -> str:
    """A text option: 1-`high` characters without control characters."""
    if not 1 <= len(value) <= high or _CONTROL.search(value):
        raise refused("arguments", f"{option} takes 1-{high} characters without control characters.")
    return value
