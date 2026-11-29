"""Quantities and ranges of a comparison request (spec REQ-DATA-6b26f2a5 §2), read tolerantly.

A known unit is an SI prefix (also spelled as a word, such as milli) and a base, or a ratio of two such units
(V/µs, °C/W, ppm/°C); any other unit text is kept as written and compares only with the same text. Spellings
engineers use - "4k7", "3V3", "10K" for a resistance, "1,5 V", "±1 %", "kOhms", "150 C" for a temperature - are
read, and every reading that is not literal is reported back as a note.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

PREFIXES = {"p": 1e-12, "n": 1e-9, "u": 1e-6, "µ": 1e-6, "m": 1e-3, "k": 1e3, "K": 1e3, "M": 1e6, "G": 1e9}
WORD_PREFIXES = {"pico": 1e-12, "nano": 1e-9, "micro": 1e-6, "milli": 1e-3, "kilo": 1e3, "mega": 1e6, "giga": 1e9}
# spelling -> (base, scale)
BASES: dict[str, tuple[str, float]] = {
    "V": ("V", 1.0),
    "A": ("A", 1.0),
    "Ω": ("Ω", 1.0),
    "R": ("Ω", 1.0),
    "W": ("W", 1.0),
    "F": ("F", 1.0),
    "H": ("H", 1.0),
    "Hz": ("Hz", 1.0),
    "s": ("s", 1.0),
    "C": ("C", 1.0),  # charge (gate charge in nC); "150 C" against °C is read as a temperature, with a note
    "°C": ("°C", 1.0),
    "K": ("K", 1.0),
    "%": ("%", 1.0),
    "dB": ("dB", 1.0),
    "ppm": ("ppm", 1.0),
    "m": ("m", 1.0),
    "mil": ("m", 25.4e-6),
}
NO_PREFIX = frozenset({"°C", "%", "dB", "ppm", "mil", "R"})
_NUMBER = r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?"
_TEXT = re.compile(rf"\s*({_NUMBER})\s*(.*?)\s*")
_COMMA = re.compile(r"\s*([+-]?\d+),(\d+)(\s*\D.*)?")
_RKM = re.compile(r"\s*([+-]?\d+)([pnuµmkKMGRV])(\d+)\s*(.*?)\s*")
_TOLERANCE = re.compile(r"\s*(?:±|\+/-|\+-)\s*(.*)")
_RANGE = re.compile(r"(.+?)\s*(?:\.\.|…|~|\bto\b|–|—|\s-\s)\s*(.+)")
_DASH_RANGE = re.compile(rf"\s*({_NUMBER})\s*-\s*(\d+(?:\.\d*)?)\s*(.*?)\s*")
_WITH_TOLERANCE = re.compile(r"(.+?)\s*(?:±|\+/-|\+-)\s*(.+)")
_OHM = re.compile(r"(?i)ohms?$")


class UnitError(ValueError):
    """A quantity that cannot be read; the message is meant for the user."""


@dataclass(frozen=True)
class Quantity:
    """`si` is the value in the base unit; `base` is a known base, "" without a unit, or `?<unit text>`."""

    si: float
    base: str
    given: str
    note: str | None = None

    def json(self) -> dict[str, object]:
        return {"value": self.si, "unit": unit_name(self), "given": self.given}


@dataclass(frozen=True)
class Range:
    """A closed interval in one base: an operating range, a tolerance window or a stated spread."""

    lo: Quantity
    hi: Quantity
    given: str

    @property
    def base(self) -> str:
        return self.lo.base


def _normal(unit: str) -> str:
    unit = "".join(unit.split())
    # Greek mu and the ohm sign become the micro sign and Greek capital omega; ℃ and º become °C and °.
    unit = unit.replace("μ", "µ").replace("Ω", "Ω").replace("℃", "°C").replace("º", "°")
    unit = re.sub(r"(?i)deg\.?C$", "°C", unit)
    unit = re.sub(r"(?i)°c$", "°C", unit)
    return _OHM.sub("Ω", unit)


def _simple(unit: str, denominator: bool = False) -> tuple[str, float] | None:
    if unit in BASES:
        base, scale = BASES[unit]
        return ("K" if denominator and base == "°C" else base), scale
    for word, factor in WORD_PREFIXES.items():
        rest = unit[len(word):]
        if unit.lower().startswith(word) and rest in BASES and rest not in NO_PREFIX:
            return BASES[rest][0], factor * BASES[rest][1]
    if len(unit) > 1 and unit[0] in PREFIXES and unit[1:] in BASES and unit[1:] not in NO_PREFIX:
        base, scale = BASES[unit[1:]]
        return base, PREFIXES[unit[0]] * scale
    if unit in PREFIXES and not denominator:
        return "", PREFIXES[unit]  # "10k": a number with a prefix and no unit
    return None


def resolve(unit: str) -> tuple[str, float]:
    unit = _normal(unit)
    if not unit:
        return "", 1.0
    found = _simple(unit)
    if found:
        return found
    if unit.count("/") == 1:
        top, bottom = unit.split("/")
        upper, lower = _simple(top), _simple(bottom, denominator=True)
        if upper and lower and lower[0]:
            # A temperature in a ratio is a difference: °C/W and K/W, ppm/°C and ppm/K are the same units.
            base = "K" if upper[0] == "°C" else upper[0]
            return f"{base}/{lower[0]}", upper[1] / lower[1]
    return f"?{unit}", 1.0


def _finite(number: float, given: str) -> float:
    if not math.isfinite(number):
        raise UnitError(f"'{given[:60]}' is not a finite number.")
    return number


def quantity(raw: object) -> Quantity:
    """Reads "40 mΩ", {"value": 40, "unit": "mΩ"}, "4k7", "3V3", "1,5 V" or "±1 %"; a bare number has no unit."""
    if isinstance(raw, bool):
        raise UnitError("Give a number with a unit, such as '40 mΩ'; true and false are not quantities.")
    if isinstance(raw, (int, float)):
        return Quantity(_finite(float(raw), repr(raw)), "", repr(raw))
    if isinstance(raw, dict) and set(raw) == {"value", "unit"}:
        value, unit = raw["value"], raw["unit"]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not isinstance(unit, str):
            raise UnitError("A quantity object is {\"value\": number, \"unit\": text}.")
        base, scale = resolve(unit)
        given = f"{value} {unit}".strip()
        return Quantity(_finite(float(value) * scale, given), base, given)
    if not isinstance(raw, str):
        raise UnitError("Give a quantity as text such as '40 mΩ' or as {\"value\": 40, \"unit\": \"mΩ\"}.")
    if len(raw) > 100:
        raise UnitError("A quantity is at most 100 characters, such as '40 mΩ'.")
    given = raw.strip()
    text = given
    tolerance = _TOLERANCE.fullmatch(text)
    if tolerance:
        text = tolerance.group(1)
    rkm = _RKM.fullmatch(text)
    if rkm:
        whole, letter, fraction, unit = rkm.groups()
        number = float(f"{whole}.{fraction}")
        if letter in "RV":
            unit = unit or ("Ω" if letter == "R" else "V")
            base, scale = resolve(unit)
            note = f"read '{given}' as {number:g} {'Ω' if letter == 'R' else 'V'}"
            return Quantity(_finite(number * scale, given), base, given, note)
        base, scale = resolve(unit)
        if base == "" or not base.startswith("?"):
            note = f"read '{given}' as {number:g} {letter}{unit}".rstrip()
            return Quantity(_finite(number * PREFIXES[letter] * scale, given), base, given, note)
    note = None
    comma = _COMMA.fullmatch(text)
    if comma and "." not in text:
        # One comma: a decimal comma ("1,5 V"), except a group of three digits after a non-zero number ("4,700 pF").
        thousands = len(comma.group(2)) == 3 and comma.group(1).lstrip("+-") != "0"
        joined = f"{comma.group(1)}{'' if thousands else '.'}{comma.group(2)}{comma.group(3) or ''}"
        note = f"read '{given}' as {joined.strip()}"
        text = joined
    match = _TEXT.fullmatch(text)
    if not match:
        raise UnitError(f"'{given[:60]}' does not start with a number such as 40, 3.3 or 4.7e-6.")
    base, scale = resolve(match.group(2))
    return Quantity(_finite(float(match.group(1)) * scale, given), base, given, note)


def _range(text: str) -> Range | None:
    with_tolerance = _WITH_TOLERANCE.fullmatch(text)
    if with_tolerance:
        try:
            centre, spread = quantity(with_tolerance.group(1)), quantity(with_tolerance.group(2))
        except UnitError:
            return None
        if spread.base == "%":
            width = abs(centre.si) * spread.si / 100
        elif spread.base == centre.base:
            width = spread.si
        elif spread.base == "":
            written = _TEXT.fullmatch(with_tolerance.group(1))
            width = spread.si * (resolve(written.group(2))[1] if written else 1.0)
        else:
            return None
        lo = Quantity(centre.si - width, centre.base, f"{centre.given} - {spread.given}")
        hi = Quantity(centre.si + width, centre.base, f"{centre.given} + {spread.given}")
        return Range(lo, hi, text)
    parts = _RANGE.fullmatch(text) or _DASH_RANGE.fullmatch(text)
    if not parts:
        return None
    first, second = parts.group(1), parts.group(2)
    if parts.re is _DASH_RANGE and parts.group(3):
        first, second = f"{first} {parts.group(3)}", f"{second} {parts.group(3)}"
    try:
        hi = quantity(second)
        lo = quantity(first)
    except UnitError:
        return None
    if lo.base == "" and hi.base != "":
        _, scale = resolve(_TEXT.fullmatch(second).group(2))  # type: ignore[union-attr]
        lo = Quantity(lo.si * scale, hi.base, lo.given)
    if lo.base != hi.base:
        return None
    if lo.si > hi.si:
        lo, hi = hi, lo
    return Range(lo, hi, text)


def read_value(raw: object) -> Quantity | Range | str:
    """A quantity, a range ("-40..125 °C", "2.7 V to 5.5 V", "3.3 V ± 2 %") or, failing both, the text itself."""
    if isinstance(raw, str):
        text = raw.strip()
        if not re.match(r"[+\-±.\d]", text):
            return text
        found = _range(text) if not _TOLERANCE.fullmatch(text) else None
        if found:
            return found
        try:
            return quantity(text)
        except UnitError:
            return text
    try:
        return quantity(raw)
    except UnitError:
        return str(raw)


def same(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-15)


def coerce(value: Quantity, base: str) -> tuple[Quantity | None, str | None]:
    """`value` in `base` and a note when the reading is not literal; None when the units cannot be compared."""
    if value.base == base:
        return value, None
    if value.base == "" and base and not base.startswith("?"):
        return Quantity(value.si, base, value.given), f"read {value.given} as {_shown_si(value.si, base)}"
    if value.base == "K" and base == "°C":
        return Quantity(value.si - 273.15, base, value.given), f"read {value.given} as kelvin"
    if value.base == "°C" and base == "K":
        return Quantity(value.si + 273.15, base, value.given), None
    if value.base == "K" and base == "Ω":
        return Quantity(value.si * 1e3, base, value.given), f"read {value.given} as {_shown_si(value.si * 1e3, base)}"
    if value.base == "C" and base == "°C":
        return Quantity(value.si, base, value.given), f"read {value.given} as {value.si:g} °C"
    return None, None


def _shown_si(number: float, base: str) -> str:
    for prefix, factor in (("G", 1e9), ("M", 1e6), ("k", 1e3), ("", 1.0), ("m", 1e-3), ("µ", 1e-6), ("n", 1e-9), ("p", 1e-12)):
        if abs(number) >= factor * 0.999999 or prefix == "p":
            return f"{number / factor:g} {prefix}{base}"
    return f"{number:g} {base}"


def compare(value: Quantity, op: str, bound: Quantity) -> tuple[bool | None, str | None]:
    """Whether `value op bound` holds, with the note of a tolerant reading; None when the units differ."""
    read, note = coerce(value, bound.base)
    if read is None:
        return None, None
    if op == "<=":
        return read.si < bound.si or same(read.si, bound.si), note
    if op == ">=":
        return read.si > bound.si or same(read.si, bound.si), note
    return same(read.si, bound.si), note


def meets(value: Quantity, op: str, bound: Quantity) -> bool | None:
    return compare(value, op, bound)[0]


def inside(value: Quantity, window: Range) -> tuple[bool | None, str | None]:
    low, note = compare(value, ">=", window.lo)
    high, _ = compare(value, "<=", window.hi)
    if low is None or high is None:
        return None, None
    return low and high, note


def unit_name(item: Quantity | Range) -> str:
    base = item.base
    if base == "":
        return "(no unit)"
    return base.removeprefix("?")


def shown(value: Quantity | Range | str) -> str:
    return value if isinstance(value, str) else value.given
