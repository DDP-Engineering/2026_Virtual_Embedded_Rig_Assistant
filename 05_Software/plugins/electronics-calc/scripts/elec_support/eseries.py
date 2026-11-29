"""IEC 60063 preferred values (E series) and the rounding of a computed part value to them."""

from __future__ import annotations

import math

from .contract import Reader, Result
from .quantities import round_significant

_E24 = (10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91)
_E96 = (
    100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165,
    169, 174, 178, 182, 187, 191, 196, 200, 205, 210, 215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280,
    287, 294, 301, 309, 316, 324, 332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475,
    487, 499, 511, 523, 536, 549, 562, 576, 590, 604, 619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806,
    825, 845, 866, 887, 909, 931, 953, 976,
)  # fmt: skip
# Mantissas from 1 up to (not including) 10 of each series.
SERIES: dict[str, tuple[float, ...]] = {
    "E6": tuple(value / 10 for value in _E24[::4]),
    "E12": tuple(value / 10 for value in _E24[::2]),
    "E24": tuple(value / 10 for value in _E24),
    "E48": tuple(value / 100 for value in _E96[::2]),
    "E96": tuple(value / 100 for value in _E96),
}
NAMES = tuple(SERIES)


def neighbours(value: float, series: str) -> tuple[float, float, float]:
    """The standard values at or below and at or above `value`, and the nearer of the two on a logarithmic scale.
    Any positive value is scaled by decades; a value on a standard value is all three."""
    decade = math.floor(math.log10(value))
    mantissa = value / 10.0**decade
    table = SERIES[series]
    below = max((item for item in table if item <= mantissa * (1 + 1e-9)), default=table[0])
    above = min((item for item in table if item >= mantissa * (1 - 1e-9)), default=10.0)
    low = round_significant(below * 10.0**decade)
    high = round_significant(above * 10.0**decade)
    nearest = low if math.log(value / low) <= math.log(high / value) else high
    return low, high, nearest


def read(reader: Reader) -> str | None:
    """The optional `eSeries` of a request."""
    return reader.choice("eSeries", NAMES, required=False)


def add(result: Result, name: str, value: float, series: str, kind: str = "resistance") -> float:
    """Adds `<name>StandardBelow`, `<name>StandardAbove` and `<name>Standard` (the nearest) and returns the nearest."""
    low, high, nearest = neighbours(value, series)
    result.add(f"{name}StandardBelow", low, kind)
    result.add(f"{name}StandardAbove", high, kind)
    result.add(f"{name}Standard", nearest, kind)
    result.formulas.append(
        f"{name}Standard = the {series} value nearest to {name} on a logarithmic scale (values scaled by decades)"
    )
    result.assumptions.append(
        f"Standard values from the IEC 60063 {series} series; tolerance and stock are not considered."
    )
    return nearest
