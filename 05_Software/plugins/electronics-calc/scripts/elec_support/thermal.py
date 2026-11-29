"""Operation `thermal` (spec REQ-DATA-3d15fdfc §5.5).

thetaJA describes the whole junction-to-ambient path on the board of its characterization. It is never added to a
junction-to-case path: the two are different descriptions of the same heat flow, not resistances in series.
"""

from __future__ import annotations

import math

from .contract import Reader, Result, shown

CASE_PATH_KEYS = ("thetaJC", "thetaCS", "thetaSA", "thetaCA")
STEADY = "Steady state with one heat source; no heat spreading to or from neighbouring parts."
SLACK = 1e-12  # Relative rounding allowance of the limit checks, as in the other models.


def _junction_limit(result: Result, junction: float, maximum: float | None) -> None:
    if maximum is None:
        result.check("junction-limit", "not-evaluated", "No maximum junction temperature was given.")
        return
    margin = maximum - junction
    if abs(margin) <= SLACK * max(abs(maximum), abs(junction)):
        margin = 0.0  # Rounding noise of a junction exactly at its limit.
    result.add("junctionMargin", margin, "temperature-difference")
    passed = margin >= 0
    result.check(
        "junction-limit",
        "pass" if passed else "fail",
        f"The junction temperature is {'at or below' if passed else 'above'} the given maximum.",
    )


def _solve_limit(
    result: Result, mode: str, power: float | None, ambient: float | None, theta: float, maximum: float, symbol: str
) -> None:
    """solveFor power: the largest power that keeps the junction at tJunctionMax; solveFor tAmbient: the
    highest ambient temperature at the given power."""
    if mode == "power":
        assert ambient is not None
        budget = maximum - ambient
        if abs(budget) <= SLACK * max(abs(maximum), abs(ambient)):
            budget = 0.0
        result.add("powerMax", max(budget, 0.0) / theta, "power")
        result.formulas.append(f"P_max = (T_J,max - T_A) / {symbol}")
        passed = budget > 0
        result.check(
            "power-feasible",
            "pass" if passed else "fail",
            "Below powerMax the junction stays under its maximum."
            if passed
            else "The ambient is at or above the junction maximum: no power is allowed.",
        )
    else:
        assert power is not None
        rise = power * theta
        result.add("tAmbientMax", maximum - rise, "temperature")
        result.add("temperatureRise", rise, "temperature-difference")
        result.formulas.append(f"T_A,max = T_J,max - P * {symbol}")


def _unused_for_mode(reader: Reader, result: Result, mode: str | None) -> None:
    """The value a solve mode computes is ignored when the request gives it too."""
    if mode in ("power", "tAmbient") and mode in reader.data:
        result.warn(f"{mode} is the result of solveFor {mode}; the given value is not used.")


def junction_ambient(reader: Reader, result: Result) -> None:
    for key in CASE_PATH_KEYS:
        if reader.has(key):
            reader.fail(
                "contradiction",
                key,
                "thetaJA already contains the junction-to-case path and the board; do not add case or heatsink "
                "resistances to it. Use model junction-case-sink for a case path.",
            )
    mode = reader.choice("solveFor", ("power", "tAmbient"), required=False)
    power = reader.value("power", "power", required=mode != "power")
    ambient = reader.value("tAmbient", "temperature", role="absolute", required=mode != "tAmbient")
    theta = reader.quantity("thetaJA", "thermal-resistance", sign="positive")
    maximum = reader.value("tJunctionMax", "temperature", required=mode is not None, role="absolute")
    reader.done()
    assert theta is not None
    if mode is not None:
        assert maximum is not None
        _unused_for_mode(reader, result, mode)
        _solve_limit(result, mode, power, ambient, theta.si, maximum, "theta_JA")
        _theta_conditions(result, theta)
        result.assumptions.append("The whole power leaves through the path that thetaJA describes, into ambient air at T_A.")
        result.limits += [STEADY, THETA_JA_LIMIT]
        return
    assert power is not None and ambient is not None
    rise = power * theta.si
    junction = ambient + rise
    result.add("tJunction", junction, "temperature")
    result.add("temperatureRise", rise, "temperature-difference")
    result.formulas.append("T_J = T_A + P * theta_JA")
    _theta_conditions(result, theta)
    _junction_limit(result, junction, maximum)
    result.assumptions.append("The whole power leaves through the path that thetaJA describes, into ambient air at T_A.")
    result.limits += [STEADY, THETA_JA_LIMIT]


THETA_JA_LIMIT = (
    "thetaJA holds only for the board, copper area and airflow of its characterization; it is a comparison "
    "metric, not a property of the package alone."
)


def _theta_conditions(result: Result, theta) -> None:  # type: ignore[no-untyped-def]
    if theta.conditions is None:
        result.check("thetaja-conditions", "unknown", "thetaJA was given without its characterization conditions.")
        result.warn(
            "thetaJA was given without conditions (board, copper area, airflow); it depends on them and may not "
            "describe this design."
        )
    else:
        result.check("thetaja-conditions", "pass", f"thetaJA conditions declared: {theta.conditions}")


def junction_case_sink(reader: Reader, result: Result) -> None:
    if reader.has("thetaJA"):
        reader.fail(
            "contradiction",
            "thetaJA",
            "thetaJA already contains the junction-to-case path; do not combine it with thetaJC. Use model "
            "junction-ambient for a thetaJA estimate.",
        )
    mode = reader.choice("solveFor", ("thetaSA", "power", "tAmbient"), required=False)
    solving = mode == "thetaSA"
    power = reader.value("power", "power", sign="positive" if solving else "nonnegative", required=mode != "power")
    ambient = reader.value("tAmbient", "temperature", role="absolute", required=mode != "tAmbient")
    theta_jc = reader.value("thetaJC", "thermal-resistance", sign="positive")
    theta_cs = reader.value("thetaCS", "thermal-resistance", required=False)
    theta_sa = reader.value("thetaSA", "thermal-resistance", required=False, sign="positive")
    theta_ca = reader.value("thetaCA", "thermal-resistance", required=False, sign="positive")
    maximum = reader.value("tJunctionMax", "temperature", required=False, role="absolute")
    reader.close()
    has = lambda key: key in reader.data  # noqa: E731
    if not reader.problems:
        if solving:
            if has("thetaSA"):
                reader.fail("contradiction", "thetaSA", "thetaSA is the result of this mode; remove it or solveFor.")
            if has("thetaCA"):
                reader.fail("contradiction", "thetaCA", "A case-to-ambient resistance replaces the heatsink path; remove it.")
            if not has("thetaCS"):
                reader.fail("insufficient", "thetaCS", "Sizing a heatsink needs the case-to-sink (interface) resistance thetaCS.")
            if maximum is None:
                reader.fail("insufficient", "tJunctionMax", "Sizing a heatsink needs the maximum junction temperature.")
        else:
            if mode is not None and maximum is None:
                reader.fail("insufficient", "tJunctionMax", f"solveFor {mode} needs the maximum junction temperature.")
        if solving:
            pass
        elif has("thetaCA"):
            if has("thetaCS") or has("thetaSA"):
                reader.fail("contradiction", "thetaCA", "Give thetaCS with thetaSA (heatsink path) or thetaCA alone, not both.")
        elif not has("thetaSA") and not has("thetaCS"):
            reader.fail("insufficient", "thetaSA", "Give the path from case to ambient: thetaCS with thetaSA, or thetaCA.")
        elif not has("thetaCS"):
            reader.fail("insufficient", "thetaCS", "A heatsink path needs the case-to-sink (interface) resistance thetaCS.")
        elif not has("thetaSA"):
            reader.fail("insufficient", "thetaSA", "A heatsink path needs the sink-to-ambient resistance thetaSA.")
    reader.check()
    assert theta_jc is not None
    if mode in ("power", "tAmbient"):
        assert maximum is not None
        _unused_for_mode(reader, result, mode)
        path = theta_ca if theta_ca is not None else theta_cs + theta_sa  # type: ignore[operator]
        total = theta_jc + path
        result.add("thetaTotal", total, "thermal-resistance")
        result.formulas.append(
            "theta_total = theta_JC + theta_CA" if theta_ca is not None else "theta_total = theta_JC + theta_CS + theta_SA"
        )
        _solve_limit(result, mode, power, ambient, total, maximum, "theta_total")
    elif mode == "thetaSA":
        assert power is not None and ambient is not None
        assert maximum is not None and theta_cs is not None
        allowed = (maximum - ambient) / power
        largest = allowed - theta_jc - theta_cs
        if abs(largest) <= SLACK * max(abs(allowed), theta_jc + theta_cs):
            largest = 0.0
        result.add("thetaSAMax", largest, "thermal-resistance")
        result.formulas.append("theta_SA,max = (T_J,max - T_A) / P - theta_JC - theta_CS")
        passed = largest > 0
        result.check(
            "heatsink-feasible",
            "pass" if passed else "fail",
            "A heatsink at or below thetaSAMax keeps the junction at its maximum."
            if passed
            else "No heatsink can meet the limit: the junction-to-sink resistances alone exceed the allowed total.",
        )
    else:
        assert power is not None and ambient is not None
        if theta_ca is not None:
            case = ambient + power * theta_ca
            total = theta_jc + theta_ca
            result.formulas += ["T_C = T_A + P * theta_CA", "T_J = T_C + P * theta_JC"]
        else:
            assert theta_cs is not None and theta_sa is not None
            sink = ambient + power * theta_sa
            case = sink + power * theta_cs
            total = theta_jc + theta_cs + theta_sa
            result.add("tSink", sink, "temperature")
            result.formulas += ["T_S = T_A + P * theta_SA", "T_C = T_S + P * theta_CS", "T_J = T_C + P * theta_JC"]
        junction = case + power * theta_jc
        result.add("tCase", case, "temperature")
        result.add("tJunction", junction, "temperature")
        result.add("thetaTotal", total, "thermal-resistance")
        _junction_limit(result, junction, maximum)
    result.assumptions.append("The whole power flows through the case (and the heatsink) to ambient; no heat leaves through the leads or the board.")
    result.limits += [
        STEADY,
        "Simplified heatsink: one sink-to-ambient resistance at its rated airflow and orientation; thetaJC assumes "
        "an isothermal case surface.",
    ]


def foster(reader: Reader, result: Result) -> None:
    power = reader.value("power", "power")
    reference = reader.value("tReference", "temperature", role="absolute")
    stages = reader.objects("stages", low=1, high=16)
    network: list[tuple[float, float]] = []
    for index, stage in enumerate(stages or []):
        resistance = stage.value("resistance", "thermal-resistance", sign="positive")
        tau = stage.value("tau", "time", required=False, sign="positive")
        capacitance = stage.value("capacitance", "thermal-capacitance", required=False, sign="positive")
        if "tau" in stage.data and "capacitance" in stage.data:
            reader.fail("contradiction", f"stages.{index}", "Give tau or capacitance for a stage, not both.")
        elif "tau" not in stage.data and "capacitance" not in stage.data:
            reader.fail("insufficient", f"stages.{index}", "A stage needs its time constant tau or its capacitance.")
        elif resistance is not None and (tau is not None or capacitance is not None):
            network.append((resistance, tau if tau is not None else resistance * capacitance))  # type: ignore[operator]
    pulse = reader.value("tp", "time", required=False, sign="positive")
    period = reader.value("period", "time", required=False, sign="positive")
    times = reader.quantities("times", "time", low=1, high=64) if "tp" not in reader.data or "times" in reader.data else []
    reader.close()
    if not reader.problems and period is not None and pulse is None:
        reader.fail("insufficient", "tp", "A pulse train needs the pulse length tp.")
    reader.check()
    assert power is not None and reference is not None and times is not None

    def step(moment: float) -> float:
        return sum(-resistance * math.expm1(-moment / tau) for resistance, tau in network) if moment > 0 else 0.0

    steady = sum(resistance for resistance, _ in network)
    result.add("zthSteady", steady, "thermal-resistance")
    result.add("tSteady", reference + power * steady, "temperature")
    if pulse is not None:
        result.add("zthPulse", step(pulse), "thermal-resistance")
        result.add("tPulsePeak", reference + power * step(pulse), "temperature")
        result.formulas.append("single pulse: T_peak = T_ref + P * Z_th(t_p)")
        result.assumptions.append("A rectangular power pulse of length t_p from thermal equilibrium at the reference temperature.")
    if pulse is not None and period is not None:
        on = pulse
        if pulse >= period:
            on = period
            result.warn("The pulse fills the whole period: the train is a constant power, and the result is the steady state.")
        # Each stage settles to a periodic state; its peak at the end of a pulse is exact for a Foster network.
        periodic = sum(
            resistance * math.expm1(-on / tau) / math.expm1(-period / tau) for resistance, tau in network
        )
        result.add("zthPeriodic", periodic, "thermal-resistance")
        result.add("tPeriodicPeak", reference + power * periodic, "temperature")
        result.add("tPeriodicAverage", reference + power * steady * on / period, "temperature")
        result.formulas += [
            "pulse train: Z_th,p = sum(R_i * (1 - exp(-t_p / tau_i)) / (1 - exp(-T / tau_i)))",
            "T_peak = T_ref + P * Z_th,p;  T_average = T_ref + P * (t_p / T) * sum(R_i)",
        ]
        result.assumptions.append("A periodic train of equal rectangular pulses in its settled state; the peak is at the end of a pulse.")
    response = []
    for moment in times:
        # A single pulse is a step up at 0 and a step down at t_p; a train's table shows its first pulse.
        impedance = step(moment.si) - (step(moment.si - pulse) if pulse is not None else 0.0)
        response.append(
            {
                "time": shown(moment.si, "time"),
                "zth": shown(impedance, "thermal-resistance"),
                "temperatureRise": shown(power * impedance, "temperature-difference"),
                "temperature": shown(reference + power * impedance, "temperature"),
            }
        )
        if len(times) == 1:
            result.add("zth", impedance, "thermal-resistance")
            result.add("temperatureAtTime", reference + power * impedance, "temperature")
    if response:
        result.details["response"] = response
    result.formulas += [
        "Z_th(t) = sum(R_i * (1 - exp(-t / tau_i))), tau_i = R_i * C_i",
        "T(t) = T_ref + P * Z_th(t)",
    ]
    if pulse is None:
        result.assumptions.append("A single power step applied at t = 0 from thermal equilibrium at the reference temperature.")
    elif times:
        result.formulas.append("Z(t) = Z_th(t) - Z_th(t - t_p) after the pulse")
    result.limits += [
        "A Foster network is a fitted behavioural model as supplied: only the junction temperature is meaningful, "
        "its internal nodes are not physical temperatures.",
        "One power level: a step, one rectangular pulse or a train of equal pulses; Cauer networks are not accepted.",
    ]


MODELS = {
    "thermal": {
        "junction-ambient": junction_ambient,
        "junction-case-sink": junction_case_sink,
        "foster": foster,
    }
}
