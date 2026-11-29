"""Operation `battery`: battery life from an average current or a profile of states (spec REQ-DATA-3d15fdfc §5.9).

The field names and defaults follow the power-profiler plugin's battery (capacity, usable, selfDischarge), so a
design estimate here and a measured estimate there can be compared.
"""

from __future__ import annotations

from .contract import Reader, Result, shown

MONTH = 30.44 * 86400  # s, as power-profiler counts a month
YEAR = 365.25 * 86400
DAY = 86400.0


def life(reader: Reader, result: Result) -> None:
    capacity = reader.quantity("capacity", ("charge", "energy"), sign="positive")
    voltage = reader.value("voltage", "voltage", required=False, sign="positive")
    average = reader.value("current", "current", required=False)
    states = reader.objects("profile", low=1, high=64) if reader.has("profile") else None
    rows: list[tuple[str, float, float]] = []
    for state in states or []:
        name = state.text("name")
        flow = state.value("current", "current")
        duration = state.value("duration", "time", sign="positive")
        if name is not None and flow is not None and duration is not None:
            rows.append((name, flow, duration))
    usable = reader.ratio("usable", required=False, low_open=True)
    raw = reader.raw("selfDischarge")
    if isinstance(raw, str) and raw.rstrip().endswith("/month"):
        raw = raw.rstrip()[: -len("/month")]
    discharge = None
    if "selfDischarge" in reader.data:
        found = reader.quantity("selfDischarge", "ratio", sign="nonnegative", value=raw, path="selfDischarge")
        discharge = None if found is None else found.si
    reader.close()
    if not reader.problems:
        if "current" in reader.data and "profile" in reader.data:
            reader.fail("contradiction", "profile", "Give the average current or a profile, not both.")
        elif "current" not in reader.data and "profile" not in reader.data:
            reader.fail(
                "insufficient", "current", "Give the average current, or a profile of states with current and duration."
            )
        if capacity is not None and capacity.dimension == "energy" and voltage is None:
            reader.fail("insufficient", "voltage", "A capacity in Wh needs the battery voltage to become a charge.")
    reader.check()
    assert capacity is not None
    if capacity.dimension == "energy":
        assert voltage is not None
        charge = capacity.si / voltage
        result.add("capacityCharge", charge, "charge")
        result.formulas.append("Q = E / V_battery")
        result.assumptions.append("The energy capacity is converted to charge at the given battery voltage.")
    else:
        charge = capacity.si
        if voltage is not None:
            result.warn("voltage is used only with a capacity in Wh and is not used here.")
    if states is not None:
        period = sum(duration for _, _, duration in rows)
        drawn = sum(flow * duration for _, flow, duration in rows)
        average = drawn / period
        result.details["states"] = [
            {
                "name": name,
                "current": shown(flow, "current"),
                "duration": shown(duration, "time"),
                "chargeShare": shown(flow * duration / drawn if drawn > 0 else 0.0, "ratio"),
            }
            for name, flow, duration in rows
        ]
        result.add("profilePeriod", period, "time")
        result.formulas += ["I_avg = sum(I_k * t_k) / sum(t_k)", "share_k = I_k * t_k / sum(I_j * t_j)"]
        result.assumptions.append("The profile repeats unchanged for the whole battery life.")
    assert average is not None
    result.add("currentAverage", average, "current")
    if usable is None:
        usable = 1.0
        result.assumptions.append(
            "No usable fraction was given: taken as 100 % (no cut-off voltage or temperature derating)."
        )
    else:
        result.assumptions.append(
            f"Usable fraction of the battery {usable:g} (cut-off voltage and temperature derating)."
        )
    leak = 0.0
    if discharge is None:
        result.assumptions.append("No self-discharge was given: taken as 0.")
    else:
        leak = charge * discharge / MONTH
        result.add("selfDischargeCurrent", leak, "current")
        result.assumptions.append(
            "Self-discharge is a fraction of the full capacity per month (30.44 days), drawn as a constant current."
        )
    drain = average + leak
    if not drain > 0:
        result.warn("The load and self-discharge are zero: the battery life is unbounded and not reported.")
    else:
        seconds = usable * charge / drain
        result.add("life", seconds, "time")
        result.put("lifeHours", seconds / 3600, "h")
        result.put("lifeDays", seconds / DAY, "d")
        result.put("lifeYears", seconds / YEAR, "yr")
    result.formulas.append("life = usable * Q / (I_avg + Q * selfDischarge / month)")
    result.assumptions.append("The load does not change with the battery voltage during discharge.")
    result.limits += [
        "Constant capacity: no rate, temperature or ageing effects beyond the usable fraction.",
        "The load is the battery current; a converter between them is not modelled.",
    ]


MODELS = {"battery": {"life": life}}
