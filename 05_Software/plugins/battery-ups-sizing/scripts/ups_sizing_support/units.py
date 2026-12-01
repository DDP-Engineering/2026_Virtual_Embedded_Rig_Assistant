"""The units ups-sizing reads, a subset of VERA's electrical unit table (core/src/electrical/units.ts), each converted
to the engine's unit of its dimension: W, VA, min, V, A, Ah, Wh, °C and the ratio 1."""

from __future__ import annotations

import math
from typing import Any

# Every unit of VERA's table: a unit outside it is "unknown", one inside it of another dimension is "wrong".
TABLE = frozenset({
    "V", "kV", "mV", "A", "kA", "mA", "W", "kW", "MW", "VA", "kVA", "MVA", "var", "kvar", "Mvar", "J", "Wh", "kWh",
    "MWh", "Ah", "mAh", "Hz", "kHz", "Ω", "mΩ", "kΩ", "F", "mF", "µF", "H", "mH", "µH", "mm", "m", "km", "mm²", "m²",
    "ms", "s", "min", "h", "°C", "K", "1", "%", "rpm", "Nm", "lm", "lx", "lm/W", "W/m²", "cd/m²", "kWh/m²", "A²s",
    "kA²s", "kg·m²", "1/h",
})
DIMENSIONS: dict[str, dict[str, float]] = {
    "power": {"W": 1.0, "kW": 1e3, "MW": 1e6},
    "apparent-power": {"VA": 1.0, "kVA": 1e3, "MVA": 1e6},
    "time": {"ms": 1 / 60000, "s": 1 / 60, "min": 1.0, "h": 60.0},
    "voltage": {"V": 1.0, "kV": 1e3, "mV": 1e-3},
    "current": {"A": 1.0, "kA": 1e3, "mA": 1e-3},
    "charge": {"Ah": 1.0, "mAh": 1e-3},
    "energy": {"J": 1 / 3600, "Wh": 1.0, "kWh": 1e3, "MWh": 1e6},
    "ratio": {"1": 1.0, "%": 0.01},
    "temperature": {"°C": 1.0, "K": 1.0},
}
OFFSET = {"K": -273.15}


def convert(value: float, unit: str, dimension: str) -> float:
    return value * DIMENSIONS[dimension][unit] + OFFSET.get(unit, 0.0)


def unit_problem(unit: Any, dimension: str) -> str | None:
    if not isinstance(unit, str) or unit not in TABLE:
        shown = unit if isinstance(unit, str) else type(unit).__name__
        return f"{str(shown)[:20]!r} is not a unit of the electrical unit table."
    if unit not in DIMENSIONS[dimension]:
        return f"{unit} is not a unit of {dimension} ({', '.join(DIMENSIONS[dimension])})."
    return None


def number(value: Any) -> float | None:
    """A finite JSON number as float; booleans and everything else are None."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        result = float(value)
    except OverflowError:  # an integer too large for a float
        return None
    return result if math.isfinite(result) else None
