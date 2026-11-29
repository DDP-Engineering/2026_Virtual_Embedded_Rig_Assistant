"""battery: a battery-life estimate from a measured load (spec REQ-DATA-dd3e4fe1 section 7, REQ-FUNC-9d7b62ea,
REQ-REL-a2fa28e4).

Charge (mAh) and energy (Wh) are never mixed: `direct` and `linear` conversions work in charge (input current = rail
current + quiescent current), `switching` works in energy (input power = rail power / efficiency + battery voltage x
quiescent current); a conversion between the two needs the battery's own voltage. The estimate is the central value
with the range its inputs span beside it; every value taken by default is listed as an assumption.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from .errors import Refused
from .workspace import PathRefused, regular_file

MONTH_SECONDS = 30.44 * 86400
YEAR_SECONDS = 365.25 * 86400
CAPACITY_UNITS = {"mAh": 3.6, "Ah": 3600.0}  # -> C
ENERGY_UNITS = {"Wh": 3600.0, "mWh": 3.6, "J": 1.0}  # -> J
CURRENT_UNITS = {"A": 1.0, "mA": 1e-3, "uA": 1e-6}
FIELDS = {"format", "capacity", "energy", "voltage", "usable", "conversion", "selfDischarge", "note"}
SHAPE = """The battery file is JSON; every field but capacity (or energy) may be left out:
  {"capacity": {"min": 220, "max": 240, "unit": "mAh"},      mAh or Ah; or "energy" in Wh, mWh or J
   "voltage": {"min": 2.8, "max": 3.0, "unit": "V"},         the battery's own voltage, for mAh <-> Wh
   "usable": {"min": 0.8, "max": 0.9},                       fraction left after cut-off and derating; default 1
   "conversion": {"kind": "direct|linear|switching",         default direct
                  "efficiency": {"min": 0.85, "max": 0.9},   switching only
                  "quiescent": {"min": 1, "max": 2, "unit": "uA"}},
   "selfDischarge": {"min": 1, "max": 3, "unit": "%/month"}, "note": "..."}
A plain number stands for min = max: "capacity": 225 is 225 mAh, "usable": 0.85, "voltage": 3.0 (V)."""


def refuse(message: str) -> Refused:
    return Refused("battery", message)


def _range(document: dict[str, Any], key: str, units: dict[str, float] | None, default: str, assumptions: list[str],
           low: float = 0.0, high: float = math.inf, low_open: bool = True, scaled: bool = False) -> dict[str, Any] | None:
    """A quantity as `{min, max, unit}` in the unit it was given, with `base` = (min, max) in SI. A plain number is
    min = max; a missing unit is the default one, said in the assumptions."""
    item = document.get(key)
    if item is None:
        return None
    if isinstance(item, (int, float)) and not isinstance(item, bool):
        item = {"min": item, "max": item}
    allowed = {"min", "max", "unit"} if units is not None else {"min", "max"}
    if not isinstance(item, dict) or not {"min", "max"} <= set(item) <= allowed:
        raise refuse(f"{key} is a number or {{min, max{', unit' if units else ''}}}.")
    lo, hi = item["min"], item["max"]
    if not all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in (lo, hi)):
        raise refuse(f"{key}.min and {key}.max are numbers.")
    if lo > hi:
        raise refuse(f"{key}: min is larger than max.")
    factor, unit = 1.0, ""
    if units is not None:
        unit = item.get("unit")
        if unit is None:
            unit = default
            assumptions.append(f"{key} given without a unit: taken in {default}")
        if unit not in units:
            raise refuse(f"{key}.unit is one of {', '.join(units)}.")
        factor = units[unit]
    check_lo, check_hi = (lo * factor, hi * factor) if scaled else (lo, hi)
    if (check_lo <= low if low_open else check_lo < low) or check_hi > high:
        raise refuse(f"{key} must lie in {'(' if low_open else '['}{low:g}, {high:g}]{' (base unit)' if scaled else ''}.")
    return {"min": lo, "max": hi, "unit": unit, "base": (lo * factor, hi * factor)}


def _echo(quantity: dict[str, Any] | None, base: str | None = None) -> dict[str, Any] | None:
    """The quantity in the unit it was given; its SI value beside it under its own name (`minCoulombs`), never under
    the given unit's label."""
    if quantity is None:
        return None
    shown = {"min": quantity["min"], "max": quantity["max"], **({"unit": quantity["unit"]} if quantity["unit"] else {})}
    if base:
        shown[f"min{base}"], shown[f"max{base}"] = quantity["base"]
    return shown


def read(cwd: Path, spelled: Path, raw: str | None, flags: dict[str, float | None]) -> tuple[dict[str, Any], dict[str, Any]]:
    """The battery document: the file when one is named, with the command line's values over it."""
    document: dict[str, Any] = {}
    info: dict[str, Any] = {"path": raw}
    if raw is not None:
        try:
            path = regular_file(cwd, raw, "--battery", spelled)
        except PathRefused as error:
            raise Refused("path", str(error)) from error
        try:
            document = json.loads(path.read_text(encoding="utf-8-sig"))
        except (OSError, UnicodeDecodeError, ValueError) as error:
            raise refuse(f"--battery is not a JSON file: {error}") from error
        if not isinstance(document, dict) or not set(document) <= FIELDS:
            unknown = sorted(set(document) - FIELDS)[:4] if isinstance(document, dict) else []
            raise refuse(f"The battery file has the fields {', '.join(sorted(FIELDS))}"
                         f"{'; not ' + ', '.join(map(str, unknown)) if unknown else ''}.")
    given = {name: value for name, value in flags.items() if value is not None}
    for name, value in given.items():
        if not math.isfinite(value):
            raise Refused("request", f"--{name} is a number.")
        document = {**document, name: value}
        if name == "capacity":
            document.pop("energy", None)
    info["flags"] = given
    return document, info


def estimate(load: dict[str, Any], battery: dict[str, Any]) -> dict[str, Any]:
    """`load` is `{source, current {min, mean, max}, power {min, mean, max} | None, railVoltage, text}`."""
    assumptions: list[str] = [load["text"]]
    capacity = _range(battery, "capacity", CAPACITY_UNITS, "mAh", assumptions)
    energy = _range(battery, "energy", ENERGY_UNITS, "Wh", assumptions)
    if capacity is None and energy is None:
        raise refuse("The battery is missing: give --capacity <mAh>, or --battery <file> with capacity or energy. " + SHAPE)
    voltage = _range(battery, "voltage", {"V": 1.0}, "V", assumptions)
    usable = _range(battery, "usable", None, "", assumptions, 0.0, 1.0)
    sd = _range(battery, "selfDischarge", {"%/month": 0.01 / MONTH_SECONDS}, "%/month", assumptions, 0.0, 100.0, low_open=False)
    conversion = battery.get("conversion")
    if conversion is None:
        conversion = {"kind": "direct"}
        assumptions.append("no conversion declared: taken as direct (the battery feeds the rail without a regulator)")
    elif isinstance(conversion, str):
        conversion = {"kind": conversion}
    if not isinstance(conversion, dict) or not set(conversion) <= {"kind", "efficiency", "quiescent"}:
        raise refuse("conversion is direct, linear or switching, or {kind, efficiency?, quiescent?}.")
    kind = conversion.get("kind")
    if kind not in ("direct", "linear", "switching"):
        raise refuse("conversion.kind is direct, linear or switching.")
    efficiency = _range(conversion, "efficiency", None, "", assumptions, 0.0, 1.0)
    if kind != "switching" and efficiency is not None:
        raise refuse("An efficiency applies to a switching converter only; a linear regulator passes its current through.")
    quiescent = _range(conversion, "quiescent", CURRENT_UNITS, "A", assumptions, 0.0, 1.0, low_open=False, scaled=True)
    if usable is None:
        usable = {"min": 1.0, "max": 1.0, "unit": "", "base": (1.0, 1.0)}
        assumptions.append("no usable fraction declared: taken as 100 % (no cut-off voltage or temperature derating)")
    else:
        assumptions.append(f"usable fraction of the battery {usable['min']:g}...{usable['max']:g} (cut-off voltage and "
                           "temperature derating)")
    assumptions.append("the load does not change with the battery voltage during discharge")
    if quiescent is None:
        assumptions.append("no quiescent current of the conversion was declared: taken as 0")
    if sd is None:
        assumptions.append("no self-discharge was declared: taken as 0")
    q_lo, q_hi = quiescent["base"] if quiescent else (0.0, 0.0)
    sd_lo, sd_hi = sd["base"] if sd else (0.0, 0.0)  # fraction of the full battery lost per second
    u_lo, u_hi = usable["base"]
    v_lo, v_hi = voltage["base"] if voltage else (0.0, 0.0)
    current, power = load["current"], load["power"]

    def life(store: tuple[float, float], drain: dict[str, float], extra: tuple[float, float]) -> tuple[float, float, float]:
        """(low, central, high): every input at its pessimistic end, at its middle, at its optimistic end."""
        lo, hi = store
        middle = (lo + hi) / 2
        if drain["min"] + extra[0] <= 0:
            raise refuse("The measured load is zero or reverse; no battery life follows from it.")
        return (u_lo * lo / (drain["max"] + extra[1] + lo * sd_hi),
                (u_lo + u_hi) / 2 * middle / (drain["mean"] + (extra[0] + extra[1]) / 2 + middle * (sd_lo + sd_hi) / 2),
                u_hi * hi / (drain["min"] + extra[0] + hi * sd_lo))

    if kind in ("direct", "linear"):
        # Charge domain: input current = rail current + quiescent current.
        if capacity is not None:
            store = capacity["base"]
        else:
            assert energy is not None
            if voltage is None:
                raise refuse("An energy battery with a direct or linear conversion needs the battery voltage to become charge; "
                             "it is not assumed. Give --voltage <V> or voltage in the file.")
            store = (energy["base"][0] / v_hi, energy["base"][1] / v_lo)
            assumptions.append(f"energy converted to charge at the battery voltage {voltage['min']:g}...{voltage['max']:g} V")
        low, central, high = life(store, current, (q_lo, q_hi))
        domain = "charge"
        assumptions.append(f"the {kind} conversion passes the rail current through (input current = rail current + quiescent)")
    else:
        if efficiency is None:
            raise refuse("A switching converter needs its efficiency range; it is not assumed.")
        if power is None:
            raise refuse("A switching converter works in energy, and the capture has no voltage: no rail power was "
                         "measured. Import the file with --voltage <V>.")
        if voltage is None and (energy is None or quiescent is not None):
            raise refuse("A switching converter with a capacity in mAh/Ah or a quiescent current needs the battery voltage; "
                         "charge at the rail voltage is never mixed with the battery's. Give --voltage <V> or voltage in the file.")
        if energy is not None:
            store = energy["base"]
        else:
            assert capacity is not None
            store = (capacity["base"][0] * v_lo, capacity["base"][1] * v_hi)
            assumptions.append(f"capacity converted to energy at the battery voltage {voltage['min']:g}...{voltage['max']:g} V")  # type: ignore[index]
        e_lo, e_hi = efficiency["base"]
        drain = {"min": power["min"] / e_hi, "mean": power["mean"] / ((e_lo + e_hi) / 2), "max": power["max"] / e_lo}
        low, central, high = life(store, drain, (v_lo * q_lo, v_hi * q_hi))
        domain = "energy"
        assumptions.append(f"converter efficiency {efficiency['min']:g}...{efficiency['max']:g} over the whole load profile")
    if capacity is not None and energy is not None:
        assumptions.append(f"both capacity and energy were declared: the {domain} estimate uses the "
                           f"{'capacity' if domain == 'charge' else 'energy'}")
    if not all(math.isfinite(x) and x > 0 for x in (low, central, high)):
        raise refuse("The measured load is zero or negative; no battery life follows from it.")
    shown = {"value": nearest(central), "min": nearest(low), "max": nearest(high), "unit": "s"}
    for name, seconds in (("Hours", 3600.0), ("Days", 86400.0), ("Years", YEAR_SECONDS)):
        shown[name.lower()] = nearest(central / seconds)
        shown[f"min{name}"], shown[f"max{name}"] = nearest(low / seconds), nearest(high / seconds)
    shown["rounding"] = "two significant figures, to nearest"
    return {"domain": domain, "conversion": kind, "life": shown, "assumptions": assumptions,
            "load": {"source": load["source"], "current": current, "power": power, "railVoltage": load["railVoltage"]},
            "inputs": {"capacity": _echo(capacity, "Coulombs"), "energy": _echo(energy, "Joules"), "voltage": _echo(voltage),
                       "usable": _echo(usable), "efficiency": _echo(efficiency), "quiescent": _echo(quiescent, "Amperes"),
                       "selfDischarge": _echo(sd)}}


def nearest(value: float, digits: int = 2) -> float:
    return float(f"{value:.{digits}g}") if value > 0 else 0.0
