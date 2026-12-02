"""PyBaMM runs of one cell (spec REQ-DATA-d91d48ca "Domain", "Engine"). PyBaMM is imported only here and only when a
run needs it; the entry script has already set PYBAMM_DISABLE_TELEMETRY."""

from __future__ import annotations

import math
import time
from itertools import pairwise
from dataclasses import dataclass, field
from typing import Any

from .errors import Refused
from .profile import Profile
from .project import Project

EVENTS = {"soc-min": "soc-min", "temperature-max": "temperature-max", "Voltage <": "voltage-min",
          "Voltage >": "voltage-max"}


def pybamm():
    import pybamm as module

    module.set_logging_level("CRITICAL")
    return module


def version() -> str:
    return pybamm().__version__


@dataclass
class Outcome:
    status: str  # completed | error
    event: str
    diagnostic: str
    rows: list[dict[str, float]] = field(default_factory=list)
    figures: dict[str, tuple[float | None, str]] = field(default_factory=dict)
    lumped: bool = False


def parameter_values(project: Project, ambient: float, extra: dict[str, float] | None = None):
    values = pybamm().ParameterValues(project.set["id"])
    # SOC 0..100 % spans the cell's rated window, not the set's own (ORegan2022 puts 100 % at 4.4 V).
    window = project.set["voltage"]
    values.update({"Open-circuit voltage at 0% SOC [V]": window["min"], "Lower voltage cut-off [V]": window["min"],
                   "Open-circuit voltage at 100% SOC [V]": window["max"], "Upper voltage cut-off [V]": window["max"]})
    values.update({entry["name"]: entry["value"] for entry in project.overrides})
    if extra:
        values.update(extra)
    kelvin = ambient + 273.15
    values.update({"Ambient temperature [K]": kelvin, "Initial temperature [K]": kelvin})
    return values


PROTECTED = ("Nominal cell capacity [A.h]", "Ambient temperature [K]", "Initial temperature [K]",
             "Open-circuit voltage at 0% SOC [V]", "Open-circuit voltage at 100% SOC [V]", "Lower voltage cut-off [V]",
             "Upper voltage cut-off [V]")


def check_overrides(project: Project, names: list[str] | None = None, values_swept: list[float] | None = None) -> None:
    """Every override (and swept parameter) names a numeric parameter of the set that the domain, the SOC window and
    the conditions do not own; overrides and swept values keep the set's sign."""
    values = pybamm().ParameterValues(project.set["id"])
    known = set(values.keys())
    problems: list[dict[str, str]] = []
    for entry in project.overrides:
        name = entry["name"]
        if name in PROTECTED:
            problems.append({"path": f"{entry['path']}.name",
                             "message": f"{name} is set by the matrix or the conditions (domain, SOC window, ambient) "
                                        "and cannot be overridden."})
            continue
        if name not in known:
            problems.append({"path": f"{entry['path']}.name",
                             "message": f"{name[:120]} is not a parameter of {project.set['id']}."})
            continue
        current = values[name]
        if isinstance(current, bool) or not isinstance(current, (int, float)):
            problems.append({"path": f"{entry['path']}.name",
                             "message": f"{name[:120]} is a function or data table in {project.set['id']}, not a "
                                        "number that can be overridden."})
        elif current * entry["value"] < 0 or (current != 0 and entry["value"] == 0):
            problems.append({"path": f"{entry['path']}.value",
                             "message": f"{entry['value']:g} has another sign than the set's {current:g}."})
    for name in names or []:
        if name in PROTECTED:
            problems.append({"path": "sweep.variable",
                             "message": f"{name} is set by the matrix or the conditions and cannot be swept."})
        elif name not in known or isinstance(values[name], bool) \
                or not isinstance(values[name], (int, float)):
            problems.append({"path": "sweep.variable",
                             "message": f"{name[:120]} is not a numeric parameter of {project.set['id']}."})
        else:
            current = values[name]
            for value in values_swept or []:
                if current * value < 0 or (current != 0 and value == 0):
                    problems.append({"path": "sweep.values",
                                     "message": f"{value:g} has another sign than the set's {current:g}."})
                    break
    if problems:
        raise Refused(f"The project's parameters do not fit {project.set['id']}.", problems=problems[:20])


def domain_findings(project: Project, profile: Profile, ambient: float, scale: float = 1.0) -> list[dict[str, Any]]:
    """Each bound of the set's declared domain that the run leaves: ambient and the highest discharge rate."""
    domain, capacity = project.set["domain"], project.set["cell"]["capacityAh"]
    found: list[dict[str, Any]] = []
    if ambient < domain["temperatureMin"] - 1e-9:
        found.append({"measured": ambient, "limit": domain["temperatureMin"], "unit": "°C",
                      "text": f"ambient {ambient:g} °C below the set's declared {domain['temperatureMin']:g} °C"})
    if ambient > domain["temperatureMax"] + 1e-9:
        found.append({"measured": ambient, "limit": domain["temperatureMax"], "unit": "°C",
                      "text": f"ambient {ambient:g} °C above the set's declared {domain['temperatureMax']:g} °C"})
    rate = max(profile.peak("current") / capacity, profile.peak("c-rate"),
               profile.peak("power") / (capacity * project.set["voltage"]["min"])) * scale
    combination = f"{project.model}/{project.thermal}"
    limit = domain["cRateByModel"].get(combination, 0.0)
    if rate > limit * 1.01:  # 1 % for measured or rounded currents
        found.append({"measured": round(rate, 4), "limit": limit, "unit": "1",
                      "text": f"discharge rate {rate:.3g}C above the {limit:g}C declared for {combination}"})
    if profile.charges():
        found.append({"measured": 1, "limit": 0, "unit": "1",
                      "text": "charging, while the set is proven on constant-current discharges only"})
    return found


def enforce_domain(project: Project, findings: list[dict[str, Any]]) -> None:
    if findings and not project.extrapolate:
        raise Refused(f"Outside the declared domain of {project.set['id']}: {'; '.join(f['text'] for f in findings)}"
                      f" ({project.set['domain']['basis']}). Set extrapolate to true to run it as a preliminary "
                      "extrapolation.", path="extrapolate")


def _terminations(project: Project, discharging: bool, charging: bool, soc: float):
    module = pybamm()
    terms: list[Any] = []
    if discharging:
        terms.append(f"< {project.voltage_min} V")
    if charging:
        terms.append(f"> {project.voltage_max} V")
    if project.soc_min is not None and discharging:
        capacity = project.set["cell"]["capacityAh"]
        limit = (soc - project.soc_min) * capacity
        terms.append(module.step.CustomTermination(
            name="soc-min", event_function=lambda variables, limit=limit: limit
            - variables["Discharge capacity [A.h]"]))
    if project.temperature_max is not None:
        kelvin = project.temperature_max + 273.15
        terms.append(module.step.CustomTermination(
            name="temperature-max", event_function=lambda variables, kelvin=kelvin: kelvin
            - variables["X-averaged cell temperature [K]"]))
    return terms or None


def experiment(project: Project, profile: Profile, scale: float = 1.0, soc: float | None = None):
    module = pybamm()
    import numpy as np

    start = project.soc if soc is None else soc
    steps = []
    if profile.drive is not None:
        quantity, seconds, values = profile.drive
        data = np.column_stack([seconds, [value * scale for value in values]])
        terms = _terminations(project, max(values) > 0, min(values) < 0, start)
        steps.append(getattr(module.step, quantity)(data, termination=terms))
    else:
        for step in profile.steps or []:
            value = step.value * scale
            terms = _terminations(project, value >= 0, value < 0, start)
            if step.mode == "rest":
                steps.append(module.step.rest(duration=step.seconds, termination=terms))
            else:
                maker = {"current": module.step.current, "power": module.step.power,
                         "c-rate": module.step.c_rate}[step.mode]
                steps.append(maker(value, duration=step.seconds, termination=terms))
    period = min(60.0, max(1.0, profile.duration() / 2000))
    return module.Experiment(steps, period=f"{period:g} seconds"), len(steps)


def _event(termination: str) -> str | None:
    for key, event in EVENTS.items():
        if key in termination:
            return event
    if termination.startswith("event:"):
        return "model-event"
    return None


def simulate(project: Project, profile: Profile, ambient: float, *, scale: float = 1.0, soc: float | None = None,
             extra: dict[str, float] | None = None) -> Outcome:
    module = pybamm()
    lumped = project.thermal == "lumped"
    started = time.perf_counter()
    try:
        model = getattr(module.lithium_ion, project.model)(options={"thermal": project.thermal})
        values = parameter_values(project, ambient, extra)
        plan, count = experiment(project, profile, scale, soc)
        simulation = module.Simulation(model, parameter_values=values, experiment=plan)
        solution = simulation.solve(initial_soc=project.soc if soc is None else soc)
    except Exception as error:  # noqa: BLE001 - PyBaMM raises many kinds; each becomes a diagnostic
        return Outcome("error", "solver-error", f"{type(error).__name__}: {str(error)[:600]}", lumped=lumped)
    elapsed = time.perf_counter() - started
    if solution is None or not getattr(solution, "cycles", None):
        reason = getattr(solution, "termination", None) or "no step could start"
        return Outcome("error", "solver-error", f"PyBaMM could not start the profile from the initial state: {reason}.",
                       lumped=lumped)
    kept, event, ran = [], "profile-end", 0
    for cycle in solution.cycles:
        for step in cycle.steps:
            kept.append(step)
            ran += 1
            found = _event(str(step.termination))
            if found:
                event = found
                break
        if event != "profile-end":
            break
    note = ""
    if event == "profile-end" and ran < count:
        skipped = _skipped(project, profile, kept, scale)
        if skipped is not None:
            # PyBaMM skips a step whose limit is already reached at its start (a burst whose instant voltage drop
            # crosses voltageMin) and goes on with the next one: the cell could not carry the profile from here.
            index, before = skipped
            kept = kept[:before]
            event = _limit_at_start(project, profile, index, kept, soc)
            note = (f" Step {index + 1} of the profile could not start: the {event} limit was already reached at its "
                    "start, so the run ends before it.")
        else:
            event = _event(str(solution.termination)) or "solver-error"
    if not kept:
        return Outcome("error", "solver-error", f"PyBaMM stopped before any step: {solution.termination}",
                       lumped=lumped)
    capacity = project.set["cell"]["capacityAh"]
    initial = project.soc if soc is None else soc
    rows: list[dict[str, float]] = []
    for step in kept:
        columns = {"time_s": step["Time [s]"].entries, "current_a": step["Current [A]"].entries,
                   "voltage_v": step["Voltage [V]"].entries, "power_w": step["Power [W]"].entries,
                   "discharged_ah": step["Discharge capacity [A.h]"].entries}
        if lumped:
            columns["temperature_c"] = step["X-averaged cell temperature [K]"].entries - 273.15
        for at in range(len(columns["time_s"])):
            if rows and columns["time_s"][at] <= rows[-1]["time_s"]:
                continue
            row = {name: float(values[at]) for name, values in columns.items()}
            row["soc_pct"] = 100 * (initial - row["discharged_ah"] / capacity)
            rows.append(row)
    energy = sum((a["power_w"] + b["power_w"]) / 2 * (b["time_s"] - a["time_s"]) for a, b in pairwise(rows)) / 3600
    figures: dict[str, tuple[float | None, str]] = {
        "End time": (rows[-1]["time_s"] / 60, "min"),
        "Discharged capacity": (rows[-1]["discharged_ah"], "Ah"),
        "Delivered energy": (energy, "Wh"),
        "Minimum voltage": (min(row["voltage_v"] for row in rows), "V"),
        "End SOC": (rows[-1]["soc_pct"], "%"),
        "Solve time": (elapsed, "s"),
    }
    if lumped:
        figures["Maximum cell temperature"] = (max(row["temperature_c"] for row in rows), "°C")
    diagnostic = (f"Solver {type(simulation.solver).__name__}: {len(kept)} of {count} steps, {len(rows)} output "
                  f"points, {elapsed:.2f} s; PyBaMM termination: {solution.termination}.{note}")
    return Outcome("completed", event, diagnostic, rows, figures, lumped)


def _planned(profile: Profile, scale: float) -> list[tuple[str, float]]:
    return [(step.mode, step.value * scale) for step in profile.steps or []]


def _matches(project: Project, planned: tuple[str, float], step) -> bool:
    """Whether a solved PyBaMM step is the planned one (its mean current, power or C-rate)."""
    mode, value = planned
    if mode == "power":
        actual = float(step["Power [W]"].entries.mean())
    else:
        actual = float(step["Current [A]"].entries.mean())
        value = 0.0 if mode == "rest" else value * (project.set["cell"]["capacityAh"] if mode == "c-rate" else 1.0)
    return abs(actual - value) <= max(1e-6, 1e-3 * abs(value))


def _skipped(project: Project, profile: Profile, kept: list, scale: float) -> tuple[int, int] | None:
    """(index of the first planned step PyBaMM skipped, solved steps before it), or None when none was skipped or a
    drive cycle ran."""
    if profile.drive is not None:
        return None
    # Every planned step before the first skipped one was solved, so plan and solution align index for index.
    for index, (entry, step) in enumerate(zip(_planned(profile, scale), kept, strict=False)):
        if not _matches(project, entry, step):
            return index, index
    return None


def _limit_at_start(project: Project, profile: Profile, index: int, kept: list, soc: float | None) -> str:
    """The limit that kept a step from starting: a charge meets voltageMax; a discharge socMin, temperatureMax when the
    cell is at them, else voltageMin."""
    mode, value = _planned(profile, 1.0)[index]
    if mode != "rest" and value < 0:
        return "voltage-max"
    if kept:
        last = kept[-1]
        if project.soc_min is not None:
            start = project.soc if soc is None else soc
            used = float(last["Discharge capacity [A.h]"].entries[-1]) / project.set["cell"]["capacityAh"]
            if start - used <= project.soc_min + 0.005:
                return "soc-min"
        hot = (float(last["X-averaged cell temperature [K]"].entries[-1]) - 273.15
               if project.thermal == "lumped" else None)
        if project.temperature_max is not None and hot is not None and hot >= project.temperature_max - 0.5:
            return "temperature-max"
    return "voltage-min"


def _worker(queue, project: Project, profile: Profile, ambient: float, options: dict[str, Any]) -> None:
    try:
        queue.put(simulate(project, profile, ambient, **options))
    except Exception as error:  # noqa: BLE001 - reported as the case's diagnostic
        queue.put(Outcome("error", "solver-error", f"{type(error).__name__}: {str(error)[:600]}"))


def simulate_within(seconds: float, project: Project, profile: Profile, ambient: float,
                    **options: Any) -> Outcome | None:
    """One simulation in a child process that is stopped after `seconds`; None when the budget ran out."""
    import multiprocessing
    import queue as queues

    context = multiprocessing.get_context("spawn")
    channel = context.Queue()
    child = context.Process(target=_worker, args=(channel, project, profile, ambient, options), daemon=True)
    child.start()
    try:
        outcome = channel.get(timeout=max(seconds, 0.1))
    except queues.Empty:
        child.terminate()
        child.join(5)
        return None
    child.join(5)
    return outcome


def initial_state(project: Project, ambient: float) -> tuple[float | None, str]:
    """The cell voltage at the initial SOC after one second of rest, or the reason it cannot be set."""
    module = pybamm()
    try:
        model = getattr(module.lithium_ion, project.model)(options={"thermal": project.thermal})
        plan = module.Experiment([module.step.rest(duration=1)])
        solution = module.Simulation(model, parameter_values=parameter_values(project, ambient),
                                     experiment=plan).solve(initial_soc=project.soc)
        return float(solution["Voltage [V]"].entries[0]), ""
    except Exception as error:  # noqa: BLE001
        return None, f"{type(error).__name__}: {str(error)[:300]}"


def compare(outcome: Outcome, measured: list[list[float]]) -> dict[str, float | None]:
    """Voltage RMSE (V) over the common time span and the discharged-capacity difference (fraction)."""
    import numpy as np

    times = np.array([row["time_s"] for row in outcome.rows])
    simulated = np.array([row["voltage_v"] for row in outcome.rows])
    m_time = np.array([row[0] for row in measured])
    m_current = np.array([row[1] for row in measured])
    m_voltage = np.array([row[2] for row in measured])
    inside = m_time <= times[-1]
    rmse = None
    if inside.sum() >= 2:
        at = np.interp(m_time[inside], times, simulated)
        rmse = float(math.sqrt(float(np.mean((at - m_voltage[inside]) ** 2))))
    measured_capacity = float(np.sum((m_current[1:] + m_current[:-1]) / 2 * np.diff(m_time)) / 3600)
    simulated_capacity = outcome.rows[-1]["discharged_ah"]
    return {"rmse": rmse, "capacity": (simulated_capacity - measured_capacity) / measured_capacity
            if measured_capacity > 0 else None, "measured_capacity": measured_capacity,
            "points": int(inside.sum())}
