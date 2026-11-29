"""Operation `i2c`: the pull-up resistor range of an I2C bus (spec REQ-DATA-3d15fdfc §5.8, NXP UM10204)."""

from __future__ import annotations

import math

from . import eseries
from .contract import Reader, Result, shown

# Mode -> (rise time t_r max in s, sink current I_OL in A at V_OL = 0.4 V), UM10204 table 10.
MODES = {"standard": (1000e-9, 3e-3), "fast": (300e-9, 3e-3), "fast-plus": (120e-9, 20e-3)}
RISE = math.log(0.7 / 0.3)  # t_r from 30 % to 70 % of VDD is ln(7/3) * R * C = 0.8473 * R * C


def pull_up(reader: Reader, result: Result) -> None:
    vdd = reader.value("vdd", "voltage", sign="positive")
    capacitance = reader.value("busCapacitance", "capacitance", sign="positive")
    mode = reader.choice("mode", tuple(MODES), required=False)
    rise_max = reader.value("riseTime", "time", required=False, sign="positive")
    sink = reader.value("iol", "current", required=False, sign="positive")
    low = reader.value("vol", "voltage", required=False)
    resistance = reader.value("resistance", "resistance", required=False, sign="positive")
    series = eseries.read(reader)
    reader.done()
    assert vdd is not None and capacitance is not None
    if mode is None:
        mode = "fast"
        result.assumptions.append("No mode was given: fast mode (400 kHz).")
    spec_rise, spec_sink = MODES[mode]
    taken = []
    if rise_max is None:
        rise_max = spec_rise
        taken.append(f"t_r max {spec_rise * 1e9:g} ns")
    if sink is None:
        sink = spec_sink
        taken.append(f"I_OL {spec_sink * 1e3:g} mA")
    if low is None:
        low = 0.4
        taken.append("V_OL 0.4 V")
    if taken:
        result.assumptions.append(f"From the I2C specification (UM10204) for {mode} mode: {', '.join(taken)}.")
    minimum = max(vdd - low, 0.0) / sink
    maximum = rise_max / (RISE * capacitance)
    result.add("resistanceMin", minimum, "resistance")
    result.add("resistanceMax", maximum, "resistance")
    result.formulas += [
        "R_min = (V_DD - V_OL) / I_OL",
        "R_max = t_r / (0.8473 * C_b), 0.8473 = ln(0.7 / 0.3) for 30 % to 70 % of V_DD",
    ]
    feasible = minimum <= maximum
    result.check(
        "pull-up-range",
        "pass" if feasible else "fail",
        "A pull-up between resistanceMin and resistanceMax meets the sink current and the rise time."
        if feasible
        else "No resistor meets both: the bus capacitance is too high for this rise time; lower the capacitance, "
        "use a slower mode or an active pull-up.",
    )
    if not feasible:
        result.warn("resistanceMin is above resistanceMax: no passive pull-up meets this bus.")
    if resistance is not None:
        result.add("riseTime", RISE * resistance * capacitance, "time")
        result.add("sinkCurrent", max(vdd - low, 0.0) / resistance, "current")
        result.formulas += ["t_r = 0.8473 * R * C_b", "I_sink = (V_DD - V_OL) / R (the current with the line held low)"]
        inside = minimum <= resistance <= maximum
        result.check(
            "pull-up",
            "pass" if inside else "fail",
            "The resistor lies inside the range." if inside else "The resistor lies outside the range.",
        )
    if series is not None:
        decade = math.floor(math.log10(max(minimum, 1e-3)))
        values = []
        for exponent in range(decade, decade + 8):
            for mantissa in eseries.SERIES[series]:
                value = float(f"{mantissa * 10.0**exponent:.6g}")
                if minimum * (1 - 1e-9) <= value <= maximum * (1 + 1e-9):
                    values.append(value)
        result.details["standardValues"] = [shown(value, "resistance") for value in values]
        if values:
            result.add("standardMin", values[0], "resistance")
            result.add("standardMax", values[-1], "resistance")
            result.formulas.append(f"standard values: the {series} values from resistanceMin to resistanceMax")
        else:
            result.warn(f"No {series} value lies inside the range.")
        result.assumptions.append(f"Standard values from the IEC 60063 {series} series.")
    result.limits += [
        "Bus capacitance as given (traces, pins and devices together); the pull-up alone charges the bus.",
        "V_OL 0.4 V holds for V_DD above 2 V; below that the specification uses 0.2 * V_DD - give vol.",
    ]


MODELS = {"i2c": {"pull-up": pull_up}}
