"""Tag types, value checks and the one comparison every backend and the evaluator use (spec REQ-DATA-1c345177
sections 2 and 7)."""

from __future__ import annotations

import math
from typing import Any

# Integer ranges of the elementary types a plan may set or expect.
RANGES = {"INT": (-32768, 32767), "DINT": (-(2**31), 2**31 - 1), "WORD": (0, 65535), "DWORD": (0, 2**32 - 1)}
TYPES = ("BOOL", "REAL", *RANGES)
REAL_TOLERANCE = 1e-6


def fits(type_: str, value: Any) -> bool:
    """Whether a JSON value is a value of the tag type."""
    if type_ == "BOOL":
        return isinstance(value, bool)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    if type_ == "REAL":
        return math.isfinite(value)
    low, high = RANGES[type_]
    return isinstance(value, int) and low <= value <= high


def expectation(type_: str, raw: Any) -> dict[str, Any] | None:
    """The normalised expectation {equals} or {min, max} of a plan entry, or None when it does not fit the type."""
    if isinstance(raw, dict):
        if type_ == "BOOL" or set(raw) != {"min", "max"}:
            return None
        low, high = raw["min"], raw["max"]
        if not fits(type_, low) or not fits(type_, high) or low > high:
            return None
        return {"min": low, "max": high}
    return {"equals": raw} if fits(type_, raw) else None


def matches(expected: dict[str, Any], observed: Any) -> bool:
    """One observed value against one normalised expectation; a missing or mistyped value never matches."""
    if observed is None:
        return False
    if "equals" in expected:
        want = expected["equals"]
        if isinstance(want, bool) or isinstance(observed, bool):
            return isinstance(want, bool) and isinstance(observed, bool) and want == observed
        if not isinstance(observed, (int, float)):
            return False
        if isinstance(want, float) or isinstance(observed, float):
            return abs(observed - want) <= REAL_TOLERANCE * max(1.0, abs(want))
        return observed == want
    if isinstance(observed, bool) or not isinstance(observed, (int, float)):
        return False
    return expected["min"] <= observed <= expected["max"]


def mismatch(expectations: dict[str, dict[str, Any]], values: dict[str, Any]) -> str | None:
    """The first tag whose observed value does not match, or None when all match."""
    for tag, expected in expectations.items():
        if not matches(expected, values.get(tag)):
            return tag
    return None
