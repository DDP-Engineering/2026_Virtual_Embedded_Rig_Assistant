"""Operation `converter`: buck and boost stages in continuous conduction (spec REQ-DATA-3d15fdfc §5.7).

Every current is returned as a scalar and as a current descriptor in `details.descriptors`, so that the losses
models can take it unchanged.
"""

from __future__ import annotations

import math

from .contract import Reader, Result, refuse
from .quantities import round_significant

CCM = "Continuous conduction: the inductor current never reaches zero within a period."
IDEAL = "Ideal switch and diode timing: no dead time, no ringing; constant input and output voltages over a period."


def _amps(value: float) -> str:
    return f"{round_significant(value)} A"


def _read(reader: Reader) -> tuple[float, float, float, float, float, float | None, float | None, float, bool]:
    vin = reader.value("vin", "voltage", sign="positive")
    vout = reader.value("vout", "voltage", sign="positive")
    iout = reader.value("iout", "current")
    frequency = reader.value("frequency", "frequency", sign="positive")
    inductance = reader.value("inductance", "inductance", sign="positive")
    capacitance = reader.value("outputCapacitance", "capacitance", required=False, sign="positive")
    esr = reader.value("esr", "resistance", required=False)
    efficiency = reader.ratio("efficiency", required=False, low_open=True)
    reader.done()
    assert vin is not None and vout is not None and iout is not None and frequency is not None
    assert inductance is not None
    return (
        vin,
        vout,
        iout,
        frequency,
        inductance,
        capacitance,
        esr,
        1.0 if efficiency is None else efficiency,
        efficiency is None,
    )


def _common(result: Result, defaulted: bool, efficiency: float, capacitance: float | None, esr: float | None) -> None:
    if defaulted:
        result.assumptions.append(
            "No efficiency was given: the stage is ideal (efficiency 1), so the duty cycle is the lossless one."
        )
    else:
        result.assumptions.append(
            f"The efficiency {efficiency:g} sets the duty cycle and the input current at this load."
        )
    if capacitance is not None and esr is None:
        result.assumptions.append("No esr was given for the output capacitor: its ripple term is 0.")
    if capacitance is None and esr is not None:
        result.warn("esr was given without outputCapacitance and is not used.")
    result.limits += [CCM, IDEAL, "The inductance is taken at the operating current: no saturation or tolerance."]


def _conduction(result: Result, valley: float) -> None:
    if valley > 0:
        result.check("continuous-conduction", "pass", "The inductor current stays above zero: the CCM results apply.")
    else:
        result.check(
            "continuous-conduction",
            "fail",
            "The ripple takes the inductor current to zero: the stage runs in discontinuous mode.",
        )
        result.warn(
            "The inductor current reaches zero (discontinuous conduction): the duty cycle, currents and ripple of "
            "this continuous-conduction model do not apply; raise the inductance or the load to stay in CCM."
        )


def buck(reader: Reader, result: Result) -> None:
    vin, vout, iout, frequency, inductance, capacitance, esr, efficiency, defaulted = _read(reader)
    duty = vout / (vin * efficiency)
    if not duty < 1:
        raise refuse(
            "domain", "vout", "A buck stage needs an output below its input (duty cycle below 1); use model boost."
        )
    ripple = vout * (1 - duty) / (inductance * frequency)
    inductor_rms = math.sqrt(iout * iout + ripple * ripple / 12)
    switch_rms = math.sqrt(duty) * inductor_rms
    diode_rms = math.sqrt(1 - duty) * inductor_rms
    input_average = duty * iout
    cin_rms = math.sqrt(max(duty * inductor_rms * inductor_rms - input_average * input_average, 0.0))
    cout_rms = ripple / math.sqrt(12)
    result.add("duty", duty, "ratio")
    result.add("inductorRipple", ripple, "current")
    result.add("inductorCurrentAverage", iout, "current")
    result.add("inductorCurrentRms", inductor_rms, "current")
    result.add("inductorCurrentPeak", iout + ripple / 2, "current")
    result.add("switchCurrentRms", switch_rms, "current")
    result.add("switchCurrentAverage", input_average, "current")
    result.add("diodeCurrentRms", diode_rms, "current")
    result.add("diodeCurrentAverage", (1 - duty) * iout, "current")
    result.add("inputCurrentAverage", input_average, "current")
    result.add("inputCapacitorCurrentRms", cin_rms, "current")
    result.add("outputCapacitorCurrentRms", cout_rms, "current")
    result.formulas += [
        "D = V_out / (efficiency * V_in)",
        "dI = V_out * (1 - D) / (L * f)",
        "I_L,rms = sqrt(I_out^2 + dI^2 / 12), I_L,peak = I_out + dI / 2",
        "I_sw,rms = sqrt(D) * I_L,rms, I_sw,avg = D * I_out",
        "I_D,rms = sqrt(1 - D) * I_L,rms, I_D,avg = (1 - D) * I_out",
        "I_Cin,rms = sqrt(D * I_L,rms^2 - (D * I_out)^2) (= I_out * sqrt(D * (1 - D)) for a small ripple)",
        "I_Cout,rms = dI / sqrt(12)",
    ]
    if capacitance is not None:
        esr_term = ripple * (esr or 0.0)
        result.add("outputRipple", ripple / (8 * frequency * capacitance) + esr_term, "voltage")
        result.formulas.append("dV_out = dI / (8 * f * C_out) + dI * ESR")
    result.details["descriptors"] = {
        "inductor": {"dc": _amps(iout), "ripplePeakToPeak": _amps(ripple)},
        "switch": {"rms": _amps(switch_rms), "average": _amps(input_average)},
        "diode": {"rms": _amps(diode_rms), "average": _amps((1 - duty) * iout)},
        "inputCapacitor": {"rms": _amps(cin_rms)},
        "outputCapacitor": {"rms": _amps(cout_rms)},
    }
    result.assumptions.append(
        "The diode position is the freewheeling diode or the low-side switch of a synchronous stage."
    )
    _common(result, defaulted, efficiency, capacitance, esr)
    _conduction(result, iout - ripple / 2)


def boost(reader: Reader, result: Result) -> None:
    vin, vout, iout, frequency, inductance, capacitance, esr, efficiency, defaulted = _read(reader)
    duty = 1 - efficiency * vin / vout
    if not duty > 0:
        raise refuse(
            "domain", "vout", "A boost stage needs an output above its input (duty cycle above 0); use model buck."
        )
    inductor_average = iout / (1 - duty)
    ripple = vin * duty / (inductance * frequency)
    inductor_rms = math.sqrt(inductor_average * inductor_average + ripple * ripple / 12)
    peak = inductor_average + ripple / 2
    switch_rms = math.sqrt(duty) * inductor_rms
    diode_rms = math.sqrt(1 - duty) * inductor_rms
    cin_rms = ripple / math.sqrt(12)
    cout_rms = math.sqrt(max(diode_rms * diode_rms - iout * iout, 0.0))
    result.add("duty", duty, "ratio")
    result.add("inductorRipple", ripple, "current")
    result.add("inductorCurrentAverage", inductor_average, "current")
    result.add("inductorCurrentRms", inductor_rms, "current")
    result.add("inductorCurrentPeak", peak, "current")
    result.add("switchCurrentRms", switch_rms, "current")
    result.add("switchCurrentAverage", duty * inductor_average, "current")
    result.add("diodeCurrentRms", diode_rms, "current")
    result.add("diodeCurrentAverage", iout, "current")
    result.add("inputCurrentAverage", inductor_average, "current")
    result.add("inputCapacitorCurrentRms", cin_rms, "current")
    result.add("outputCapacitorCurrentRms", cout_rms, "current")
    result.formulas += [
        "D = 1 - efficiency * V_in / V_out",
        "I_L,avg = I_out / (1 - D), dI = V_in * D / (L * f)",
        "I_L,rms = sqrt(I_L,avg^2 + dI^2 / 12), I_L,peak = I_L,avg + dI / 2",
        "I_sw,rms = sqrt(D) * I_L,rms, I_sw,avg = D * I_L,avg",
        "I_D,rms = sqrt(1 - D) * I_L,rms, I_D,avg = I_out",
        "I_Cin,rms = dI / sqrt(12), I_Cout,rms = sqrt(I_D,rms^2 - I_out^2)",
    ]
    if capacitance is not None:
        esr_term = peak * (esr or 0.0)
        result.add("outputRipple", iout * duty / (frequency * capacitance) + esr_term, "voltage")
        result.formulas.append("dV_out = I_out * D / (f * C_out) + I_L,peak * ESR")
    result.details["descriptors"] = {
        "inductor": {"dc": _amps(inductor_average), "ripplePeakToPeak": _amps(ripple)},
        "switch": {"rms": _amps(switch_rms), "average": _amps(duty * inductor_average)},
        "diode": {"rms": _amps(diode_rms), "average": _amps(iout)},
        "inputCapacitor": {"rms": _amps(cin_rms)},
        "outputCapacitor": {"rms": _amps(cout_rms)},
    }
    result.assumptions.append("The diode position is the boost diode or the high-side switch of a synchronous stage.")
    _common(result, defaulted, efficiency, capacitance, esr)
    _conduction(result, inductor_average - ripple / 2)


MODELS = {"converter": {"buck": buck, "boost": boost}}
