"""The limit criteria of one UPS with one battery configuration (spec REQ-DATA-1f9962ef "Criteria"); a criterion
whose data are missing is not evaluated, never passed."""

from __future__ import annotations

from typing import Any

from .engine import Estimate
from .profile import Resolved
from .project import Battery, Project, Ups

ORDER = ("autonomy", "series-voltage", "end-voltage-min", "float-voltage-max", "peak-power", "peak-apparent-power",
         "peak-discharge-current", "charger-current", "battery-temperature", "ups-temperature", "strings-max")
TITLES = {
    "autonomy": "Autonomy against the requirement",
    "series-voltage": "String nominal voltage against the UPS DC nominal voltage",
    "end-voltage-min": "UPS cut-off per cell against the battery's minimum end voltage",
    "float-voltage-max": "String float voltage against the UPS maximum DC voltage",
    "peak-power": "Peak load power against the UPS rated power",
    "peak-apparent-power": "Peak apparent power against the UPS rated apparent power",
    "peak-discharge-current": "Peak discharge current per string against the battery maximum",
    "charger-current": "Charger current per string against the battery's maximum charge current",
    "battery-temperature": "Ambient against the battery's discharge temperature range",
    "ups-temperature": "Ambient against the UPS operating temperature range",
    "strings-max": "Parallel strings against the maximum",
}


def _criterion(ident: str, subject: str, verdict: str, measured: float | None, unit: str, limit: float | None,
               note: str) -> dict[str, Any]:
    entry: dict[str, Any] = {"id": ident, "title": TITLES[ident], "subject": subject, "verdict": verdict,
                             "note": note}
    if measured is not None or limit is not None:
        entry["measured"] = {"value": None if measured is None else round(measured, 4), "unit": unit}
        entry["limit"] = {"value": None if limit is None else round(limit, 4), "unit": unit}
    return entry


def _bound(ident: str, subject: str, measured: float | None, limit: float | None, unit: str, *, upper: bool,
           missing: str, conditional: str | None = None) -> dict[str, Any]:
    if measured is None or limit is None:
        return _criterion(ident, subject, "not-evaluated", measured, unit, limit, f"Not evaluated: {missing}.")
    ok = measured <= limit * (1 + 1e-9) if upper else measured >= limit * (1 - 1e-9)
    if not ok:
        return _criterion(ident, subject, "fail", measured, unit, limit,
                          f"{'Above' if upper else 'Below'} the limit.")
    if conditional:
        return _criterion(ident, subject, "unknown", measured, unit, limit,
                          f"Within the limit only under an optimistic assumption: {conditional}.")
    return _criterion(ident, subject, "pass", measured, unit, limit, "Within the limit.")


def _range(ident: str, subject: str, ambient: float, low: float | None, high: float | None,
           missing: str) -> dict[str, Any]:
    if low is None and high is None:
        return _criterion(ident, subject, "not-evaluated", ambient, "°C", None, f"Not evaluated: {missing}.")
    if high is not None and ambient > high + 1e-9:
        return _criterion(ident, subject, "fail", ambient, "°C", high, "Above the range.")
    if low is not None and ambient < low - 1e-9:
        return _criterion(ident, subject, "fail", ambient, "°C", low, "Below the range.")
    shown = high if high is not None else low
    span = f"{low if low is not None else '-'} to {high if high is not None else '-'} °C"
    return _criterion(ident, subject, "pass", ambient, "°C", shown, f"Within {span}.")


def series_count(ups: Ups, battery: Battery) -> tuple[int | None, float | None]:
    """Blocks per string a UPS DC bus takes, or None when the bus voltage is not a whole number of blocks."""
    if ups.dc_nominal is None:
        return None, None
    ratio = ups.dc_nominal / battery.nominal_voltage
    whole = round(ratio)
    return (whole if whole >= 1 and abs(ratio - whole) <= 1e-6 * max(1.0, ratio) else None), ratio


def evaluate(project: Project, ups: Ups, battery: Battery, estimate: Estimate, steps: list[Resolved], *,
             max_strings: int | None, include_autonomy: bool, autonomy: tuple[str, str] | None = None
             ) -> list[dict[str, Any]]:
    subject, ns, np = estimate.subject, estimate.blocks_per_string, estimate.strings
    cells = ns * battery.cells_per_block
    out: list[dict[str, Any]] = []
    if include_autonomy and autonomy is not None:
        verdict, note = autonomy
        out.append(_criterion("autonomy", subject, verdict, estimate.autonomy, "min", project.required, note))
    string_voltage = ns * battery.nominal_voltage
    if ups.dc_nominal is None:
        out.append(_criterion("series-voltage", subject, "not-evaluated", string_voltage, "V", None,
                              "Not evaluated: the UPS DC nominal voltage is not given."))
    else:
        ok = abs(string_voltage - ups.dc_nominal) <= 0.001 * ups.dc_nominal
        note = "Matches." if ok else (f"{ns} x {battery.nominal_voltage:g} V does not match the DC bus; "
                                      f"{ups.dc_nominal / battery.nominal_voltage:.4g} blocks would be needed.")
        out.append(_criterion("series-voltage", subject, "pass" if ok else "fail", string_voltage, "V",
                              ups.dc_nominal, note))
    out.append(_bound("end-voltage-min", subject, estimate.vcut, battery.end_voltage_min, "V", upper=False,
                      missing="the UPS cut-off voltage or the battery's minimum end voltage is not given"))
    out.append(_bound("float-voltage-max", subject, battery.float_voltage * cells if battery.float_voltage else None,
                      ups.dc_max, "V", upper=True,
                      missing="the battery float voltage or the UPS maximum DC voltage is not given"))
    known = all(step.watts is not None for step in steps)
    peak = max((step.watts or 0.0) for step in steps) if known else None
    out.append(_bound("peak-power", subject, peak, ups.rated_power, "W", upper=True,
                      missing="a load power is unknown"))
    peak_va = max((step.va or 0.0) for step in steps) if all(step.va is not None for step in steps) else None
    out.append(_bound("peak-apparent-power", subject, peak_va, ups.rated_apparent_power, "VA", upper=True,
                      missing="an apparent power or the UPS rated apparent power is unknown"))
    current = None
    if estimate.peak_battery is not None and estimate.vcut is not None:
        current = estimate.peak_battery / np / (cells * estimate.vcut)
    efficiency_cause = next((cause for cause in estimate.causes if "efficiency" in cause), None)
    out.append(_bound("peak-discharge-current", subject, current, battery.max_discharge_current, "A", upper=True,
                      missing="a load power, the UPS cut-off voltage or the battery's maximum discharge current is "
                      "unknown", conditional=efficiency_cause))
    out.append(_bound("charger-current", subject, ups.charger_current / np if ups.charger_current else None,
                      battery.max_charge_current, "A", upper=True,
                      missing="the UPS charger current or the battery's maximum charge current is not given"))
    out.append(_range("battery-temperature", subject, project.ambient, battery.discharge_temperature_min,
                      battery.discharge_temperature_max, "the battery's discharge temperature range is not given"))
    out.append(_range("ups-temperature", subject, project.ambient, ups.temperature_min, ups.temperature_max,
                      "the UPS operating temperature range is not given"))
    out.append(_bound("strings-max", subject, float(np), float(max_strings) if max_strings else None, "1", upper=True,
                      missing="no maximum number of strings is given"))
    return out
