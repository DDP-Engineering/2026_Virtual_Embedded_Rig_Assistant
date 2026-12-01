"""Autonomy and required strings of one UPS with one battery configuration (spec REQ-DATA-1f9962ef "Engine").

Table basis: the sectional method on the manufacturer's constant-power (or constant-current) table - section s of the
profile needs sum_j (L_j - L_j-1) / c(T_js) <= 1 per block (or string) and capacity factor k. The loads scale with
1/strings, so the strings a requirement needs follow from one evaluation. Peukert and energy bases are preliminary
fallbacks; every optimistic bound adds a cause and makes the estimate conditional."""

from __future__ import annotations

import bisect
import math
from collections.abc import Callable
from dataclasses import dataclass, field

from . import tables
from .profile import Resolved, energy, known
from .project import Battery, Project, Table, Ups

SCAN_POINTS = 64
RESOLUTION = 0.01  # min


@dataclass
class Estimate:
    subject: str
    basis: str  # table | peukert | energy | none | unknown-load
    strings: int
    blocks_per_string: int
    autonomy: float | None = None  # min
    lower_bound: bool = False
    causes: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    use: float | None = None  # capacity use at the requirement, fraction
    strings_required: int | None = None
    sized_to_horizon: bool = False  # strings for the longest tabulated duration, the requirement lies beyond
    k: float = 1.0
    table: Table | None = None
    vcut: float | None = None
    load_energy: float | None = None
    battery_energy: float | None = None
    peak_load: float | None = None
    peak_battery: float | None = None
    peak_capability: float | None = None
    installed_energy: float | None = None
    usable_energy: float | None = None
    manufacturer_runtime: float | None = None
    deviation: float | None = None
    battery_watts: Callable[[float], float] | None = None

    @property
    def conditional(self) -> bool:
        return bool(self.causes) or self.basis in ("energy", "peukert")


class Sections:
    """The sectional sums of one profile for one string and k = 1: sections that end at a step boundary are computed
    once, so a time `tau` costs only its open section (spec "Engine" step 5)."""

    def __init__(self, steps: list[Resolved], per_unit: Callable[[float], float],
                 cap: Callable[[float], float | None]) -> None:
        self.cap = cap
        self.starts = [step.start for step in steps]
        self.ends = [step.start + step.duration for step in steps[:-1]]
        loads = [per_unit(step.watts or 0.0) for step in steps]
        self.deltas = [load - (loads[index - 1] if index else 0.0) for index, load in enumerate(loads)]
        self.closed: list[float | None] = []  # running maximum over sections ending at step s, s < len(steps) - 1
        best: float | None = 0.0
        for s, end in enumerate(self.ends):
            value = self._open(end, s) if best is not None else None
            best = None if value is None or best is None else max(best, value)
            self.closed.append(best)

    def _open(self, tau: float, last: int) -> float | None:
        total = 0.0
        for j in range(last + 1):
            if self.deltas[j]:
                capacity = self.cap(tau - self.starts[j])
                if capacity is None:
                    return None
                total += self.deltas[j] / capacity
        return total

    def value(self, tau: float) -> float | None:
        """Largest section sum of the profile cut at `tau` (the last step extended); None beyond the data."""
        m = bisect.bisect_left(self.ends, tau)  # the step containing tau
        before = self.closed[m - 1] if m > 0 else 0.0
        if before is None:
            return None
        current = self._open(tau, m)
        return None if current is None else max(before, current)


def _first_exceed(g: Callable[[float], float | None], boundaries: list[float], horizon: float) -> float | None:
    """The first time g exceeds 1 within the horizon (scan, then bisection), or None when it never does."""
    taus = {horizon, *(value for value in boundaries if 0 < value < horizon)}
    # The grid catches a crossing inside a step that falls back below 1 by the step's end.
    taus |= {RESOLUTION * (horizon / RESOLUTION) ** (index / SCAN_POINTS) for index in range(SCAN_POINTS)}
    previous = 0.0
    for tau in sorted(value for value in taus if value > 0):
        value = g(tau)
        if value is None:
            return None
        if value > 1 + 1e-12:
            low, high = previous, tau
            while high - low > RESOLUTION / 2:
                middle = (low + high) / 2
                inner = g(middle)
                if inner is not None and inner > 1 + 1e-12:
                    high = middle
                else:
                    low = middle
            return (low + high) / 2
        previous = tau
    return None


def _battery_watts(ups: Ups, steps: list[Resolved], causes: list[str]) -> Callable[[float], float]:
    found: dict[float, float] = {}
    for step in steps:
        if step.watts is not None and step.watts > 0 and step.watts not in found:
            eta, cause = tables.efficiency(ups, step.watts)
            found[step.watts] = step.watts / eta
            if cause and cause not in causes:
                causes.append(cause)
    return lambda watts: found.get(watts, watts) if watts > 0 else 0.0


def capacity_factor(project: Project, battery: Battery, table_temperature: float | None,
                    causes: list[str]) -> float:
    if table_temperature is None:
        if battery.temperature_factors is None:
            causes.append(f"no temperature factors: the rated capacity is used as it is at {project.ambient:g} °C")
        reference = battery.temperature_factors[0] if battery.temperature_factors else project.ambient
        table_temperature = reference
    k_t, cause = tables.temperature_factor(battery, project.ambient, table_temperature)
    if cause:
        causes.append(cause)
    depth = project.depth_of_discharge if project.depth_of_discharge is not None else 1.0
    return k_t * project.state_of_health * depth / project.design_margin


def block_energy(battery: Battery) -> float | None:
    if battery.rated_energy is not None:
        return battery.rated_energy
    if battery.rated_capacity is not None:
        return battery.nominal_voltage * battery.rated_capacity
    return None


def estimate(project: Project, ups: Ups, battery: Battery, ns: int, np: int, steps: list[Resolved], *,
             subject: str, autonomy: bool = True) -> Estimate:
    """Everything the result reports for one configuration; `strings_required` is the count for the requirement."""
    required = project.required
    result = Estimate(subject, "unknown-load", np, ns)
    cells = ns * battery.cells_per_block
    result.vcut = ups.dc_min / cells if ups.dc_min is not None else None
    if battery.extracted:
        result.causes.append(f"catalog values only extracted, not confirmed: {', '.join(battery.extracted[:8])}")
    energy_block = block_energy(battery)
    result.installed_energy = ns * np * energy_block if energy_block is not None else None
    if not known(steps):
        return result
    watts = _battery_watts(ups, steps, result.causes)
    result.battery_watts = watts
    result.peak_load = max(step.watts or 0.0 for step in steps)
    result.peak_battery = watts(result.peak_load)
    result.load_energy = energy(steps, required, lambda value: value)
    result.battery_energy = energy(steps, required, watts)
    boundaries = [step.start + step.duration for step in steps]
    table, choice_causes = tables.choose(battery, result.vcut, project.ambient)
    if table is not None:
        result.basis, result.table = "table", table
        result.causes += choice_causes
        result.k = capacity_factor(project, battery, table.temperature, result.causes)
        voltage = battery.average_voltage_per_cell or result.vcut or table.end_voltage
        per_unit = (lambda value: watts(value) / ns) if table.basis == "power" else \
            (lambda value: watts(value) / (cells * voltage))

        def cap(minutes: float) -> float | None:
            return tables.capability(table, minutes)

        horizon = table.durations[-1]
        if any(step.duration < table.durations[0] for step in steps):
            result.notes.append(f"{subject}: below the shortest tabulated duration ({table.durations[0]:g} min) the "
                                "first table value is held, which understates a short peak's capability.")
        unit_scale = ns if table.basis == "power" else cells * voltage
        result.peak_capability = table.values[0] * unit_scale * np * result.k
    elif battery.peukert is not None and battery.rated_capacity is not None and battery.rated_hours is not None:
        result.basis = "peukert"
        result.k = capacity_factor(project, battery, None, result.causes)
        capacity, hours, exponent = battery.rated_capacity, battery.rated_hours, battery.peukert
        voltage = battery.average_voltage_per_cell or result.vcut or battery.nominal_voltage / battery.cells_per_block

        def per_unit(value: float) -> float:
            return watts(value) / (cells * voltage)

        def cap(minutes: float) -> float | None:
            return capacity / hours * (hours / (minutes / 60)) ** (1 / exponent)

        horizon = max(10 * required, sum(step.duration for step in steps))
    elif energy_block is not None:
        result.basis = "energy"
        result.k = capacity_factor(project, battery, None, result.causes)
        _energy_basis(result, steps, watts, ns, np, energy_block, required)
        _manufacturer(result, ups, battery, steps)
        return result
    else:
        result.basis = "none"
        return result

    sections = Sections(steps, per_unit, cap)

    def g(tau: float, strings: int = np) -> float | None:
        value = sections.value(tau)
        return None if value is None else value / (result.k * strings)

    within = required <= horizon * (1 + 1e-12)
    at_required = g(required, 1) if within else g(horizon, 1)
    if at_required is not None:
        result.use = at_required / np if within else None
        result.strings_required = max(1, math.ceil(at_required - 1e-9))
        result.sized_to_horizon = not within
    if autonomy:
        exceed = _first_exceed(g, boundaries, horizon)
        if exceed is None:
            result.autonomy, result.lower_bound = horizon, True
        else:
            result.autonomy = exceed
        result.usable_energy = energy(steps, result.autonomy, watts)
    _manufacturer(result, ups, battery, steps)
    return result


def _energy_basis(result: Estimate, steps: list[Resolved], watts: Callable[[float], float], ns: int, np: int,
                  energy_block: float, required: float) -> None:
    usable = ns * np * energy_block * result.k
    spent = 0.0
    for index, step in enumerate(steps):
        level = watts(step.watts or 0.0)
        last = index == len(steps) - 1
        need = level * step.duration / 60
        if level > 0 and (last or spent + need >= usable):
            result.autonomy = step.start + (usable - spent) / level * 60
            break
        spent += need
    else:
        result.autonomy = max(required, steps[-1].start + steps[-1].duration)
        result.lower_bound = True
    need_required = energy(steps, required, watts)
    result.use = need_required / usable
    result.strings_required = max(1, math.ceil(need_required / (ns * energy_block * result.k) - 1e-9))
    result.usable_energy = energy(steps, result.autonomy, watts) if not result.lower_bound else usable


def _manufacturer(result: Estimate, ups: Ups, battery: Battery, steps: list[Resolved]) -> None:
    if len(steps) != 1 or steps[0].watts is None:
        return
    for chart in ups.runtimes:
        if (chart.battery, chart.blocks_per_string, chart.strings) == (battery.id, result.blocks_per_string,
                                                                        result.strings):
            runtime = tables.chart_runtime(chart.loads, chart.runtimes, steps[0].watts)
            if runtime is not None:
                result.manufacturer_runtime = runtime
                if result.autonomy is not None and not result.lower_bound:
                    result.deviation = (result.autonomy - runtime) / runtime
            return


def autonomy_verdict(result: Estimate, required: float) -> tuple[str, str]:
    """(verdict, note) of the autonomy criterion (spec "Engine", verdict rules)."""
    if result.basis in ("none", "unknown-load") or result.autonomy is None:
        reason = "a load power is unknown" if result.basis == "unknown-load" else \
            "the battery has no discharge table, Peukert data or rated capacity"
        return "not-evaluated", f"Not evaluated: {reason}."
    if result.lower_bound and required > result.autonomy + 1e-9:
        return "unknown", (f"The data reach only {result.autonomy:.1f} min, and the battery still carries the profile "
                           "there: the requirement lies beyond the tabulated durations.")
    carried = result.lower_bound or result.autonomy >= required - 1e-9
    basis = {"table": "discharge table", "peukert": "Peukert estimate", "energy": "energy (Wh) estimate"}[result.basis]
    if result.basis == "peukert":
        return "unknown", "Peukert estimate: preliminary, not a verified autonomy."
    if not carried:
        return "fail", f"Autonomy below the requirement ({basis})."
    if result.conditional:
        return "unknown", (f"Would pass on the {basis}, but the estimate rests on optimistic assumptions: "
                           + "; ".join(result.causes[:4]) if result.causes else
                           f"Would pass on the {basis}, which is an optimistic bound.")
    return "pass", f"Carried by the {basis}."
