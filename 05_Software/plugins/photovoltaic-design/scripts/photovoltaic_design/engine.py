"""The pvlib chain per array and inverter (spec REQ-DATA-0bd14a9e "Engine"): solar position, transposition, IAM on
the beam, SAPM cell temperature, PVWatts DC with losses and the PVWatts inverter with clipping. Gap intervals stay
NaN and are left out of every total."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from .project import LOSSES, Project
from .weather import Weather

ETA_REF = 0.9637  # PVWatts reference inverter efficiency (pvlib.inverter.pvwatts)
HOT_POA = 200.0  # W/m²: the hottest cell temperature counts only intervals with this much irradiance


@dataclass
class ArraySeries:
    id: str
    kwp: float
    poa: np.ndarray  # W/m², plane-of-array global
    tcell: np.ndarray  # °C
    dc: np.ndarray  # W


@dataclass
class InverterSeries:
    id: str
    dc: np.ndarray
    ac: np.ndarray
    clipped: np.ndarray
    dc_kwp: float


@dataclass
class Simulation:
    project: Project
    weather: Weather
    arrays: dict[str, ArraySeries]
    inverters: dict[str, InverterSeries]
    loss_percent: float
    assumptions: list[str] = field(default_factory=list)

    @property
    def ac(self) -> np.ndarray:
        return np.sum([inverter.ac for inverter in self.inverters.values()], axis=0)

    def energy(self, power: np.ndarray) -> float:
        """kWh over the intervals with data."""
        return float(np.nansum(power) * self.weather.step_hours / 1000)

    def tcell_max(self, array: str) -> float | None:
        series = self.arrays[array]
        hot = series.poa > HOT_POA
        return float(np.nanmax(series.tcell[hot])) if np.any(hot) else None


def pvlib_version() -> str:
    import pvlib

    return pvlib.__version__


def unclipped_ac(pdc: np.ndarray, pdc0: float, eta_nom: float) -> np.ndarray:
    """The PVWatts inverter efficiency curve without its AC limit (the curve of pvlib.inverter.pvwatts)."""
    with np.errstate(divide="ignore", invalid="ignore"):
        zeta = pdc / pdc0
        eta = eta_nom / ETA_REF * (-0.0162 * zeta - 0.0059 / zeta + 0.9858)
        return np.where(pdc > 0, eta * pdc, np.where(np.isnan(pdc), np.nan, 0.0))


def simulate(project: Project, weather: Weather) -> Simulation:
    from pvlib import atmosphere, iam, inverter, irradiance, pvsystem, solarposition, temperature

    data = project.data
    site = data["site"]
    method = data.get("method", {})
    transposition = method.get("transposition", "perez")
    use_iam = method.get("iam", "ashrae") == "ashrae"
    design = data.get("design", {})
    albedo = design.get("albedo", 0.2)
    assumptions = list(weather.assumptions)
    if "albedo" not in design:
        assumptions.append("Ground albedo 0.2 (the project gives none).")
    losses = data.get("losses", {})
    missing = [key for key in LOSSES if key not in losses]
    if missing:
        assumptions.append("Loss components not given count as 0 %: " + ", ".join(missing) + ".")
    loss_percent = float(pvsystem.pvwatts_losses(**{("nameplate_rating" if key == "nameplate" else key):
                                                    losses.get(key, 0) for key in LOSSES}))

    centers = weather.centers()
    frame = weather.frame.copy()
    frame.index = centers
    sun = solarposition.get_solarposition(centers, site["latitude"], site["longitude"], site.get("altitude"))
    extra = irradiance.get_extra_radiation(centers)
    airmass = atmosphere.get_relative_airmass(sun["apparent_zenith"])
    temps = temperature.TEMPERATURE_MODEL_PARAMETERS["sapm"]

    arrays: dict[str, ArraySeries] = {}
    for array in data["arrays"]:
        module = project.module(array["module"])
        modules = array["modulesPerString"] * array["strings"]
        pdc0 = module["pmax"] * modules
        total = irradiance.get_total_irradiance(
            array["tilt"], array["azimuth"], sun["apparent_zenith"], sun["azimuth"], frame["dni"], frame["ghi"],
            frame["dhi"], dni_extra=extra, airmass=airmass, albedo=albedo, model=transposition)
        if use_iam:
            angle = irradiance.aoi(array["tilt"], array["azimuth"], sun["apparent_zenith"], sun["azimuth"])
            modifier = pd.Series(iam.ashrae(angle), index=centers).fillna(0.0)
        else:
            modifier = 1.0
        # Below the horizon some models return NaN for no light; gap rows are masked again below.
        effective = total["poa_direct"].fillna(0.0) * modifier + total["poa_diffuse"].fillna(0.0)
        poa = total["poa_global"].fillna(0.0)
        tcell = temperature.sapm_cell(poa, frame["temp_air"], frame["wind_speed"], **temps[array["mounting"]])
        dc = pvsystem.pvwatts_dc(effective, tcell, pdc0, module["gammaPmax"] / 100) * (1 - loss_percent / 100)
        gap = weather.gap_mask
        arrays[array["id"]] = ArraySeries(
            array["id"], pdc0 / 1000,
            np.where(gap, np.nan, poa.to_numpy(dtype=float)),
            np.where(gap, np.nan, tcell.to_numpy(dtype=float)),
            np.where(gap, np.nan, np.clip(dc.to_numpy(dtype=float), 0, None)))

    inverters: dict[str, InverterSeries] = {}
    for unit in data["inverters"]:
        members = [series for array, series in zip(data["arrays"], arrays.values()) if array["inverter"] == unit["id"]]
        if not members:
            continue
        dc = np.sum([series.dc for series in members], axis=0)
        eta = unit["efficiency"] / 100
        pdc0 = unit["acPower"] / eta
        ac = np.asarray(inverter.pvwatts(dc, pdc0, eta_inv_nom=eta), dtype=float)
        ac = np.where(np.isnan(dc), np.nan, ac)
        clipped = np.clip(unclipped_ac(dc, pdc0, eta) - ac, 0, None)
        inverters[unit["id"]] = InverterSeries(unit["id"], dc, ac, clipped, sum(series.kwp for series in members))
    return Simulation(project, weather, arrays, inverters, loss_percent, assumptions)


MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December")


def monthly(sim: Simulation) -> list[dict[str, Any]]:
    """AC energy and the arrays' DC energy per calendar month of the site's local time, with their means per day of
    data (kWh); gap intervals count in neither, months without data are left out."""
    local = sim.weather.centers().tz_convert(sim.project.data["site"]["timeZone"])
    ac = sim.ac
    dc = np.sum([array.dc for array in sim.arrays.values()], axis=0)
    out = []
    for number, name in enumerate(MONTHS, start=1):
        inside = np.asarray(local.month == number)
        if not inside.any() or np.isnan(ac[inside]).all():
            continue
        days = int(np.sum(inside & ~np.isnan(ac))) * sim.weather.step_hours / 24
        ac_kwh = sim.energy(np.where(inside, ac, np.nan))
        dc_kwh = sim.energy(np.where(inside, dc, np.nan))
        out.append({"month": name, "acKwh": ac_kwh, "acKwhPerDay": ac_kwh / days, "dcKwh": dc_kwh,
                    "dcKwhPerDay": dc_kwh / days})
    return out


def intermediate(sim: Simulation) -> list[dict[str, Any]]:
    """Per array, inverter and project: the figures a result lists, units from the electrical unit table."""
    values: list[dict[str, Any]] = []

    def add(name: str, subject: str, value: float | None, unit: str, digits: int = 3) -> None:
        values.append({"name": name, "subject": subject,
                       "value": None if value is None or not np.isfinite(value) else round(float(value), digits),
                       "unit": unit})

    step = sim.weather.step_hours
    reference = 0.0
    for array in sim.arrays.values():
        insolation = float(np.nansum(array.poa) * step / 1000)
        reference += insolation * array.kwp
        add("POA insolation", array.id, insolation, "kWh/m²")
        add("Max cell temperature", array.id, sim.tcell_max(array.id), "°C", 2)
        add("DC energy", array.id, sim.energy(array.dc), "kWh")
    for unit in sim.inverters.values():
        rated = sim.project.inverter(unit.id)["acPower"]
        add("DC energy", unit.id, sim.energy(unit.dc), "kWh")
        add("AC energy", unit.id, sim.energy(unit.ac), "kWh")
        add("Clipped energy", unit.id, sim.energy(unit.clipped), "kWh")
        add("Peak AC power", unit.id, float(np.nanmax(unit.ac)) / 1000 if np.any(~np.isnan(unit.ac)) else None, "kW")
        add("DC/AC ratio", unit.id, unit.dc_kwp * 1000 / rated, "1")
    ac = sim.energy(sim.ac)
    kwp = sum(array.kwp for array in sim.arrays.values())
    add("AC energy", sim.project.id, ac, "kWh")
    add("Installed DC power", sim.project.id, kwp, "kW")
    add("Specific yield", sim.project.id, ac / kwp, "h", 2)
    add("Performance ratio", sim.project.id, 100 * ac / reference if reference > 0 else None, "%", 2)
    add("Total losses before the inverter", sim.project.id, sim.loss_percent, "%", 2)
    for month in monthly(sim):
        add(f"AC energy in {month['month']}", sim.project.id, month["acKwh"], "kWh")
        add(f"DC energy in {month['month']}", sim.project.id, month["dcKwh"], "kWh")
    return values
