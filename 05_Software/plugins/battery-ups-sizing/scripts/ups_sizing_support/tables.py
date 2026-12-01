"""Manufacturer data lookups (spec REQ-DATA-1f9962ef "Engine" steps 1-4): the discharge table that applies, its
log-log interpolation, the UPS efficiency in battery mode and the temperature capacity factor. Each optimistic bound
returns a cause; the caller records it and treats the estimate as conditional."""

from __future__ import annotations

import math

from .project import Battery, Table, Ups


def choose(battery: Battery, vcut: float | None, ambient: float) -> tuple[Table | None, list[str]]:
    """The table of the preferred basis (power, else current) for the cut-off and ambient; None without tables."""
    tables = [table for table in battery.tables if table.basis == "power"] or \
        [table for table in battery.tables if table.basis == "current"]
    if not tables:
        return None, []
    causes: list[str] = []
    ends = sorted({table.end_voltage for table in tables})
    if vcut is None:
        end = ends[0]
        causes.append(f"the UPS cut-off voltage is unknown, so the deepest table ({end:g} V/cell) is used")
    else:
        above = [value for value in ends if value >= vcut - 1e-9]
        if above:
            end = above[0]
        else:
            end = ends[-1]
            causes.append(f"the UPS stops at {vcut:.3g} V/cell, above every tabulated end voltage; the {end:g} V/cell "
                          "table overstates what is delivered")
    at_end = [table for table in tables if abs(table.end_voltage - end) < 1e-9]
    colder = [table for table in at_end if table.temperature <= ambient + 1e-9]
    chosen = max(colder, key=lambda table: table.temperature) if colder else \
        min(at_end, key=lambda table: table.temperature)
    return chosen, causes


def capability(table: Table, minutes: float) -> float | None:
    """W (or A) per block sustained for `minutes`, log-log between points; the first point below the table (a
    conservative hold); None beyond the longest duration."""
    durations, values = table.durations, table.values
    if minutes <= durations[0]:
        return values[0]
    if minutes > durations[-1] * (1 + 1e-12):
        return None
    for index in range(1, len(durations)):
        if minutes <= durations[index]:
            t0, t1, v0, v1 = durations[index - 1], durations[index], values[index - 1], values[index]
            share = (math.log(minutes) - math.log(t0)) / (math.log(t1) - math.log(t0))
            return math.exp(math.log(v0) + share * (math.log(v1) - math.log(v0)))
    return values[-1]


def efficiency(ups: Ups, watts: float) -> tuple[float, str | None]:
    """Battery-mode efficiency at an output power; linear between points, the nearest point outside them."""
    if not ups.efficiency:
        return 1.0, "no UPS efficiency is given, so the battery is taken to deliver the load power alone (100 %)"
    load = 100 * watts / ups.rated_power
    points = ups.efficiency
    if len(points) == 1 or load < points[0][0] - 1e-9 or load > points[-1][0] + 1e-9:
        nearest = min(points, key=lambda point: abs(point[0] - load))
        if len(points) > 1 or abs(nearest[0] - load) > 1e-9:
            return nearest[1], (f"the UPS efficiency at {load:.0f} % load lies outside its curve; "
                                f"{100 * nearest[1]:g} % at {nearest[0]:g} % load is used")
        return nearest[1], None
    for index in range(1, len(points)):
        if load <= points[index][0] + 1e-9:
            (l0, e0), (l1, e1) = points[index - 1], points[index]
            return e0 + (e1 - e0) * (load - l0) / (l1 - l0), None
    return points[-1][1], None


def _factor(points: list[tuple[float, float]], temperature: float) -> float | None:
    if temperature < points[0][0] - 1e-9 or temperature > points[-1][0] + 1e-9:
        return None
    for index in range(1, len(points)):
        if temperature <= points[index][0] + 1e-9:
            (t0, f0), (t1, f1) = points[index - 1], points[index]
            return f0 + (f1 - f0) * (temperature - t0) / (t1 - t0)
    return points[-1][1]


def temperature_factor(battery: Battery, ambient: float, table_temperature: float) -> tuple[float, str | None]:
    """Capacity at the ambient relative to the table's temperature."""
    if battery.temperature_factors is not None:
        _, points = battery.temperature_factors
        at_ambient, at_table = _factor(points, ambient), _factor(points, table_temperature)
        if at_ambient is not None and at_table is not None:
            return at_ambient / at_table, None
        low, high = points[0][0], points[-1][0]
        near_ambient = _factor(points, min(max(ambient, low), high)) or 1.0
        near_table = _factor(points, min(max(table_temperature, low), high)) or 1.0
        return near_ambient / near_table, (f"the temperature factors ({low:g} to {high:g} °C) do not cover "
                                           f"{ambient:g} °C and {table_temperature:g} °C; the nearest factors are used")
    if ambient < table_temperature - 1e-9:
        return 1.0, (f"the ambient {ambient:g} °C lies below the table temperature {table_temperature:g} °C and no "
                     "temperature factors are given; the capacity at the table temperature is used")
    return 1.0, None


def chart_runtime(loads: list[float], runtimes: list[float], watts: float) -> float | None:
    """A manufacturer runtime chart read log-log at a load; None outside the chart."""
    if watts < loads[0] - 1e-9 or watts > loads[-1] + 1e-9 or watts <= 0:
        return None
    for index in range(1, len(loads)):
        if watts <= loads[index] + 1e-9:
            share = (math.log(watts) - math.log(loads[index - 1])) / (math.log(loads[index]) - math.log(loads[index - 1]))
            return math.exp(math.log(runtimes[index - 1]) + share * (math.log(runtimes[index])
                                                                      - math.log(runtimes[index - 1])))
    return runtimes[-1]
