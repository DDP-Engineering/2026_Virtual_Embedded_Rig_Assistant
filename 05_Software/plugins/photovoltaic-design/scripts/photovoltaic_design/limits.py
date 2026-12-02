"""String and inverter limits from datasheet values (spec REQ-DATA-0bd14a9e "Engine", limit criteria). A criterion
whose datum is missing is not-evaluated and names that datum; it never passes."""

from __future__ import annotations

import math
from typing import Any

from .engine import Simulation


def design_minimum(sim: Simulation) -> tuple[float | None, str | None]:
    """The design minimum ambient temperature and, when taken from the weather, the assumption that says so."""
    given = sim.project.data.get("design", {}).get("minimumTemperature")
    if given is not None:
        return float(given), None
    lowest = float(sim.weather.frame["temp_air"].min())
    if math.isnan(lowest):
        return None, None
    return lowest, (f"Design minimum temperature {lowest:.1f} °C is the lowest ambient temperature of the weather "
                    "file; a site's record low may lie below it.")


def criteria(sim: Simulation) -> tuple[list[dict[str, Any]], list[str]]:
    project = sim.project
    tmin, assumption = design_minimum(sim)
    assumptions = [assumption] if assumption else []
    assumptions.append("The maximum-power voltage follows gammaPmax - alphaIsc (%/K), the usual estimate of its "
                       "coefficient when the datasheet gives none; it falls faster with temperature than Voc.")
    # Short-circuit current per inverter input: every array on the input with its own module and cell temperature.
    inputs: dict[tuple[str, int], list[dict[str, Any]]] = {}
    for array in project.data["arrays"]:
        inputs.setdefault((array["inverter"], array.get("input", 1)), []).append(array)

    def input_current(key: tuple[str, int]) -> tuple[float | None, dict[str, Any], str]:
        total, needs, parts = 0.0, {}, []
        for member in inputs[key]:
            module, hot = project.module(member["module"]), sim.tcell_max(member["id"])
            needs[f"alphaIsc of {module['id']}"] = module.get("alphaIsc")
            needs[f"hottest cell temperature of {member['id']}"] = hot
            parts.append(f"{member['strings']} x {module['isc']} A ({member['id']})")
            if module.get("alphaIsc") is not None and hot is not None:
                total += member["strings"] * module["isc"] * (1 + module["alphaIsc"] / 100 * (hot - 25))
        known = all(value is not None for value in needs.values())
        return (total if known else None), needs, f"Input {key[1]}: " + " + ".join(parts) + "."
    out: list[dict[str, Any]] = []
    for array in project.data["arrays"]:
        module = project.module(array["module"])
        inverter = project.inverter(array["inverter"])
        count = array["modulesPerString"]
        beta = module.get("betaVoc")
        # Vmp = Pmax / Imp: its coefficient is about gammaPmax - alphaImp, with alphaIsc standing in for alphaImp.
        beta_mp = module["gammaPmax"] - (module.get("alphaIsc") or 0.0)
        hot = sim.tcell_max(array["id"])
        current, current_needs, current_note = input_current((array["inverter"], array.get("input", 1)))
        cases = [
            ("string-voc-max", "String open-circuit voltage at the design minimum temperature",
             {"betaVoc": beta, "design minimum temperature": tmin}, (count * module["voc"], beta, tmin),
             "maxDcVoltage", "V", True, f"{count} modules x {module['voc']} V at {tmin} °C."),
            ("string-vmp-min", "String maximum-power voltage at the hottest cell temperature",
             {"hottest cell temperature": hot}, (count * module["vmp"], beta_mp, hot),
             "mpptMin", "V", False,
             f"{count} modules x {module['vmp']} V at {hot if hot is None else round(hot, 1)} °C cell temperature."),
            ("string-vmp-max", "String maximum-power voltage at the design minimum temperature",
             {"design minimum temperature": tmin}, (count * module["vmp"], beta_mp, tmin),
             "mpptMax", "V", True, f"{count} modules x {module['vmp']} V at {tmin} °C."),
            ("input-isc-max", "Short-circuit current of all strings on the inverter input",
             current_needs, (current or 0.0, 0.0 if current is not None else None, 25.0),
             "maxDcCurrent", "A", True, current_note),
        ]
        for ident, title, needs, (stc, coefficient, temperature), limit_key, unit, below, note in cases:
            out.append(_criterion(ident, title, array["id"], module["id"], inverter, needs, stc, coefficient,
                                  temperature, limit_key, unit, below, note))
    return out, assumptions


def _criterion(ident: str, title: str, subject: str, module: str, inverter: dict[str, Any], needs: dict[str, Any],
               stc: float, coefficient: float | None, temperature: float | None, limit_key: str, unit: str,
               below: bool, note: str) -> dict[str, Any]:
    """One limit check: the STC value corrected by its temperature coefficient (%/K) against the inverter limit."""
    limit = inverter.get(limit_key)
    missing = [name for name, value in {**needs, limit_key: limit}.items() if value is None]
    if missing or coefficient is None or temperature is None:
        named = ", ".join(f"inverter {inverter['id']} {name}" if name == limit_key
                          else f"module {module} {name}" if name == "betaVoc"
                          else f"the {name}" for name in missing)
        return {"id": ident, "title": title, "subject": subject, "verdict": "not-evaluated",
                "note": f"Not evaluated: no value for {named}."}
    value = stc * (1 + coefficient / 100 * (temperature - 25))
    passed = value <= limit if below else value >= limit
    return {"id": ident, "title": title, "subject": subject, "verdict": "pass" if passed else "fail",
            "measured": {"value": round(value, 2), "unit": unit}, "limit": {"value": limit, "unit": unit},
            "note": note}
