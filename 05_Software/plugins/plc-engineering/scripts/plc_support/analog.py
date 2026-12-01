"""The scaling table of each analog input: what FB_AnalogIn yields at the range and threshold points (spec
REQ-DATA-24a47b35 section 4; REQ-FUNC-076f5347).

Raw < underRange or raw > overRange is invalid: the value holds (null here) or takes the substitute. Otherwise the
raw count maps linearly to the engineering range, limited to it. This module mirrors the generated ST exactly.
"""

from __future__ import annotations

from typing import Any


def value(sig: dict[str, Any], raw: int) -> tuple[float | None, bool]:
    if raw < sig["underRange"] or raw > sig["overRange"]:
        substitute = sig["substitute"]
        return (None if substitute == "hold" else float(substitute)), True
    low, high = sig["raw"]["min"], sig["raw"]["max"]
    eng_min, eng_max = sig["engineering"]["min"], sig["engineering"]["max"]
    scaled = eng_min + (raw - low) * (eng_max - eng_min) / (high - low)
    return min(eng_max, max(eng_min, scaled)), False


def table(sig: dict[str, Any]) -> dict[str, Any]:
    low, high = sig["raw"]["min"], sig["raw"]["max"]
    raws = [sig["underRange"] - 1, sig["underRange"], low, (low + high) // 2, high, sig["overRange"], sig["overRange"] + 1]
    points = []
    for raw in raws:
        scaled, invalid = value(sig, raw)
        points.append({"raw": raw, "value": None if scaled is None else round(scaled, 9), "invalid": invalid})
    return {
        "tag": sig["tag"],
        "range": sig["range"],
        "unit": sig["engineering"]["unit"],
        "raw": sig["raw"],
        "engineering": {"min": sig["engineering"]["min"], "max": sig["engineering"]["max"]},
        "underRange": sig["underRange"],
        "overRange": sig["overRange"],
        "substitute": sig["substitute"],
        "points": points,
    }
