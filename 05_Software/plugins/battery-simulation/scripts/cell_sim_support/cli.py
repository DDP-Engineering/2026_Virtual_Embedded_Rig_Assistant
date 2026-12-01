"""cell-sim: the operations of the battery-simulation plugin (spec REQ-DATA-d91d48ca)."""

from __future__ import annotations

import argparse
import hashlib
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import VERSION
from .errors import Refused
from .result import emit, refusal
from .workspace import entered_directory

USAGE = """cell-sim <operation> [options]

  inspect-model [--project <file>]          the proven models, thermal options and parameter sets; with a project
                                             its model and its model, parameter and profile hashes; writes nothing
  validate-parameters --project <file>      parameter origins, the initial state and the declared domain; writes
                                             nothing
  simulate-profile --project <file>         voltage, current, SOC, temperature, events and solver diagnostics
  sweep-bounded --project <file>            one case per value of the project's sweep, within its budgets
  compare-measured --project <file>         the simulation against the project's measured discharge
  report --run <run folder>                 the Markdown report of a stored run
  common: [--results-dir <dir>] [--run-id <id>] for operations that write (default electrical-automation-results)

Offline: PyBaMM telemetry is off and no data is downloaded; reads the project and the files it names, never writes
them, commands no device, creates a new run folder (result.json, series.csv or case-<n>.csv, report.md). Exit codes:
0 completed (validate-parameters: pass), 1 validate-parameters fail, 2 refused, 3 incomplete (a sweep budget ended
it), 4 error (the solver failed; its diagnostic is in the run folder)."""

OPERATIONS = ("inspect-model", "validate-parameters", "simulate-profile", "sweep-bounded", "compare-measured", "report")
WRITING = ("simulate-profile", "sweep-bounded", "compare-measured")
TIME = {"s": 1.0, "min": 60.0, "h": 3600.0}


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused(message)


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="cell-sim", allow_abbrev=False, add_help=False)
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=_Parser)
    ops = {name: sub.add_parser(name, allow_abbrev=False, add_help=False) for name in OPERATIONS}
    ops["inspect-model"].add_argument("--project")
    for name in ("validate-parameters", *WRITING):
        ops[name].add_argument("--project", required=True)
    for name in WRITING:
        ops[name].add_argument("--results-dir")
        ops[name].add_argument("--run-id")
    ops["report"].add_argument("--run", required=True)
    return parser


@dataclass
class Prepared:
    project: Any
    profile: Any
    ambient: float


def _prepare(cwd: Path, spelled: Path, raw: str) -> Prepared:
    from . import engine
    from . import profile as profiles
    from . import project as projects

    project = projects.load(cwd, spelled, raw)
    profile = profiles.resolve(project, cwd, spelled)
    ambient = project.ambient if project.ambient is not None else profile.ambient
    if ambient is None:
        raise Refused("The project needs conditions.ambientTemperature (or a sizing export that states it).",
                      path="conditions.ambientTemperature")
    swept, values = [], []
    if project.sweep and isinstance(project.sweep["variable"], str) and project.sweep["variable"].startswith(
            "parameter:"):
        swept.append(project.sweep["variable"][len("parameter:"):])
        values = [value for value in project.sweep["values"] if value is not None]
    engine.check_overrides(project, swept, values)
    if not -40 <= ambient <= 80:
        raise Refused(f"The ambient {ambient:g} °C lies outside -40 to 80 °C.", path="conditions.ambientTemperature")
    if project.soc_min is not None and project.soc <= project.soc_min:
        raise Refused(f"initialSoc {100 * project.soc:g} % is not above socMin {100 * project.soc_min:g} %: the run "
                      "would stop before it starts.", path="initialSoc")
    return Prepared(project, profile, ambient)


def _r(value: float | None, digits: int = 4) -> float | None:
    from .result import rounded

    return rounded(value, digits)


def _matrix_listing() -> dict[str, Any]:
    from .matrix import matrix

    grid = matrix()
    return {"models": grid["models"], "thermal": grid["thermal"],
            "sets": [{key: entry[key] for key in ("id", "cell", "citation", "voltage", "domain")}
                     for entry in grid["sets"]]}


def _hashes(prepared: Prepared) -> dict[str, str]:
    from . import engine
    from .hashes import model_hash, parameter_hash

    project = prepared.project
    return {"model": model_hash(project.model, project.thermal, engine.version()),
            "parameters": parameter_hash(engine.parameter_values(project, prepared.ambient)),
            "profile": prepared.profile.hash}


def inspect_model(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    out: dict[str, Any] = {"format": 1, "kind": "sim-matrix", **_matrix_listing(), "problems": []}
    if args.project:
        prepared = _prepare(cwd, spelled, args.project)
        project = prepared.project
        out["project"] = {"id": project.id, "path": project.path, "model": project.model, "thermal": project.thermal,
                          "set": project.set["id"], "ambient": prepared.ambient}
        out["hashes"] = _hashes(prepared)
    emit(out)
    return 0


def validate_parameters(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import engine
    from .matrix import citation_text

    prepared = _prepare(cwd, spelled, args.project)
    project = prepared.project
    findings = engine.domain_findings(project, prepared.profile, prepared.ambient)
    voltage, reason = engine.initial_state(project, prepared.ambient)
    initial_ok = voltage is not None and project.voltage_min < voltage <= project.voltage_max + 1e-3
    values = engine.parameter_values(project, prepared.ambient)
    numeric = sum(1 for name in list(values.keys()) if isinstance(values[name], (int, float)))
    parameters = [{"name": entry["name"], "value": entry["value"], "origin": "override", "source": entry["source"]}
                  for entry in project.overrides]
    parameters += [{"name": name, "value": round(prepared.ambient + 273.15, 4), "origin": "condition"}
                   for name in ("Ambient temperature [K]", "Initial temperature [K]")]
    window = project.set["voltage"]
    parameters += [{"name": name, "value": value, "origin": "matrix",
                    "note": f"the cell's rated window ({project.set['cell']['model']})"}
                   for name, value in (("Open-circuit voltage at 0% SOC [V]", window["min"]),
                                       ("Lower voltage cut-off [V]", window["min"]),
                                       ("Open-circuit voltage at 100% SOC [V]", window["max"]),
                                       ("Upper voltage cut-off [V]", window["max"]))]
    parameters.append({"origin": "set", "set": project.set["id"], "count": numeric - len(project.overrides) - 6,
                       "citation": citation_text(project.set)})
    checks = [
        {"id": "initial-state", "verdict": "pass" if initial_ok else "fail",
         "note": reason or f"{voltage:.4f} V at {100 * project.soc:g} % SOC, limits {project.voltage_min:g} to "
                           f"{project.voltage_max:g} V"},
        {"id": "parameter-domain", "verdict": "fail" if findings else "pass",
         "note": "; ".join(f["text"] for f in findings) or f"inside the declared domain ({project.set['domain']['basis']})"},
    ]
    emit({"format": 1, "kind": "sim-parameters", "verdict": "fail" if any(c["verdict"] == "fail" for c in checks)
          else "pass", "project": {"id": project.id, "path": project.path, "sha256": project.sha256},
          "initial": {"soc": round(100 * project.soc, 4), "voltage": _r(voltage), "voltageMin": project.voltage_min,
                      "voltageMax": project.voltage_max},
          "parameters": parameters, "checks": checks, "hashes": _hashes(prepared), "problems": []})
    return 1 if any(c["verdict"] == "fail" for c in checks) else 0


def _conditions(prepared: Prepared, hashes: dict[str, str]) -> dict[str, Any]:
    from . import engine

    project, profile = prepared.project, prepared.profile
    out: dict[str, Any] = {
        "model": {"text": project.model}, "thermal": {"text": project.thermal},
        "parameterSet": {"text": project.set["id"]},
        "ambientTemperature": {"value": prepared.ambient, "unit": "°C"},
        "initialSoc": {"value": round(100 * project.soc, 4), "unit": "%"},
        "voltageMin": {"value": project.voltage_min, "unit": "V"},
        "modelHash": {"text": hashes["model"]}, "parameterHash": {"text": hashes["parameters"]},
        "profileHash": {"text": hashes["profile"]}, "pybamm": {"text": engine.version()}}
    if profile.identity:
        for key in ("battery", "chemistry", "cellsPerString", "strings", "parallelCells"):
            if key in profile.identity:
                out[f"sizing{key[0].upper()}{key[1:]}"] = profile.identity[key]
    return out


def _criteria(outcome, prepared: Prepared, findings: list[dict[str, Any]], subject: str) -> list[dict[str, Any]]:
    project = prepared.project

    def entry(ident: str, title: str, verdict: str, note: str, measured: tuple[float | None, str] | None = None,
              limit: float | None = None) -> dict[str, Any]:
        item: dict[str, Any] = {"id": ident, "title": title, "subject": subject, "verdict": verdict, "note": note}
        if measured is not None:
            item["measured"] = {"value": _r(measured[0]), "unit": measured[1]}
            item["limit"] = {"value": _r(limit), "unit": measured[1]}
        return item

    domain = findings[0] if findings else None
    out = [entry("parameter-domain", "Run inside the parameter set's declared domain",
                 "fail" if domain else "pass",
                 f"Extrapolated: {'; '.join(f['text'] for f in findings)}." if domain
                 else f"Inside the declared domain of {project.set['id']}.",
                 (domain["measured"], domain["unit"]) if domain else None, domain["limit"] if domain else None)]
    if outcome.status == "error":
        out.append(entry("solver", "PyBaMM solved the profile", "fail", outcome.diagnostic))
        return out
    figures = outcome.figures
    out.append(entry("solver", "PyBaMM solved the profile", "pass", outcome.diagnostic))
    out.append(entry("profile-completed", "Whole profile carried before any limit",
                     "pass" if outcome.event == "profile-end" else "fail",
                     "Every step ran." if outcome.event == "profile-end" else f"Stopped by {outcome.event}."))
    minimum = figures["Minimum voltage"]
    out.append(entry("voltage-min", "Minimum voltage against the lower limit",
                     "pass" if minimum[0] is not None and minimum[0] >= project.voltage_min - 0.01 else "fail",
                     "The lower voltage limit ends a discharge step.", minimum, project.voltage_min))
    if project.soc_min is not None:
        end = figures["End SOC"]
        out.append(entry("soc-min", "End SOC against the lower limit",
                         "pass" if end[0] is not None and end[0] >= 100 * project.soc_min - 0.5 else "fail",
                         "The SOC limit ends a discharge step.", end, 100 * project.soc_min))
    else:
        out.append(entry("soc-min", "End SOC against the lower limit", "not-evaluated", "No socMin limit is set."))
    if project.temperature_max is not None and outcome.lumped:
        hottest = figures["Maximum cell temperature"]
        out.append(entry("temperature-max", "Cell temperature against the limit",
                         "pass" if hottest[0] is not None and hottest[0] <= project.temperature_max + 0.5 else "fail",
                         "The temperature limit ends a step.", hottest, project.temperature_max))
    else:
        out.append(entry("temperature-max", "Cell temperature against the limit", "not-evaluated",
                         "No temperature limit, or an isothermal model computes no cell temperature."))
    return out


def _figures(outcome, subject: str) -> list[dict[str, Any]]:
    return [{"name": name, "subject": subject, "value": _r(value), "unit": unit}
            for name, (value, unit) in outcome.figures.items()]


def _series(rows: list[dict[str, float]], lumped: bool, extra: list[str] | None = None) -> str:
    columns = ["time_s", "current_a", "voltage_v", "power_w", "soc_pct", "discharged_ah"]
    if lumped:
        columns.append("temperature_c")
    columns += extra or []
    lines = [",".join(columns)]
    for row in rows:
        lines.append(",".join("" if row.get(name) is None else f"{row[name]:.6g}" for name in columns))
    return "\n".join(lines) + "\n"


def _sources(prepared: Prepared, extra: list[str] | None = None) -> list[str]:
    from .matrix import citation_text

    project = prepared.project
    lines = [f"Parameter set {project.set['id']}: {citation_text(project.set)}"]
    for entry in project.overrides:
        source = project.sources[entry["source"]]
        lines.append(f"Override {entry['name']}: {source['title']} ({entry['source']})")
    return lines + (extra or [])


def _assumptions(prepared: Prepared, findings: list[dict[str, Any]]) -> list[str]:
    from .matrix import scope_statement

    project = prepared.project
    out = [scope_statement(project.set),
           "Values are per cell; a string is taken as identical, balanced cells carrying the same current or power.",
           (f"The initial state is {100 * project.soc:g} % SOC at rest and at the ambient temperature; SOC 0-100 % "
            f"spans the cell's rated {project.set['voltage']['min']:g}-{project.set['voltage']['max']:g} V window.")]
    identity = prepared.profile.identity
    if identity:
        text = lambda key: (identity.get(key) or {}).get("text") or (identity.get(key) or {}).get("value")  # noqa: E731
        out.append(f"Each cell of the sized battery {text('battery')} ({text('cellsPerString')} cells in series x "
                   f"{text('strings')} strings x {text('parallelCells')} in parallel) is simulated as the "
                   f"{project.set['cell']['model']} cell of {project.set['id']}.")
    out += prepared.profile.notes
    if findings:
        out.append("Extrapolated outside the declared domain: " + "; ".join(f["text"] for f in findings) + ".")
    return out


def _write(folder, prepared: Prepared, operation: str, *, status: str, started: str, findings, criteria, figures,
           messages, files_extra: dict[str, str], summary=None, extra_files=None, sources=None) -> dict[str, Any]:
    from . import engine
    from .matrix import citation_text
    from .report import render
    from .result import document

    project, profile = prepared.project, prepared.profile
    hashes = _hashes(prepared)
    files = [{"path": project.path, "sha256": project.sha256}, *profile.files, *(extra_files or [])]
    doc = document(
        run_id=folder.run_id, operation=operation, status=status, started=started,
        preliminary=bool(findings) or profile.preliminary,
        engine_version=engine.version(),
        method_title=f"{project.model}, {project.thermal} thermal, parameter set {project.set['id']}",
        reference=citation_text(project.set), model=None, inputs=[], catalog=None, files=files,
        assumptions=_assumptions(prepared, findings), sources=_sources(prepared, sources),
        conditions=_conditions(prepared, hashes), intermediate=figures, criteria=criteria, messages=messages,
        summary=summary)
    path = folder.write(doc, render(doc), files_extra)
    return {"path": path, "doc": doc}


def _counts(criteria: list[dict[str, Any]]) -> dict[str, int]:
    from .result import criteria_counts

    return criteria_counts(criteria)


def simulate_profile(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import engine
    from .result import EXIT, RunFolder, now

    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    prepared = _prepare(cwd, spelled, args.project)
    project = prepared.project
    findings = engine.domain_findings(project, prepared.profile, prepared.ambient)
    engine.enforce_domain(project, findings)
    outcome = engine.simulate(project, prepared.profile, prepared.ambient)
    status = "completed" if outcome.status == "completed" else "error"
    criteria = _criteria(outcome, prepared, findings, project.id)
    messages = [f"Event: {outcome.event}.", outcome.diagnostic]
    extra = {"series.csv": _series(outcome.rows, outcome.lumped)} if status == "completed" else {}
    written = _write(folder, prepared, "simulate-profile", status=status, started=started, findings=findings,
                     criteria=criteria, figures=_figures(outcome, project.id), messages=messages, files_extra=extra)
    emit({"format": 1, "kind": "sim-run", "operation": "simulate-profile", "status": status, "runId": folder.run_id,
          "folder": written["path"], "event": outcome.event, "preliminary": bool(findings),
          "figures": {name: _r(value) for name, (value, _) in outcome.figures.items()}, "criteria": _counts(criteria),
          "problems": []})
    return EXIT[status]


def sweep_bounded(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import engine
    from .result import EXIT, RunFolder, now

    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    prepared = _prepare(cwd, spelled, args.project)
    project, profile = prepared.project, prepared.profile
    sweep = project.sweep
    if sweep is None:
        raise Refused("sweep-bounded needs a sweep in the project.", path="sweep")
    variable = sweep["variable"]
    cases: list[dict[str, Any]] = []
    for index, value in enumerate(sweep["values"], start=1):
        case: dict[str, Any] = {"id": f"case-{index}", "value": value, "ambient": prepared.ambient, "scale": 1.0,
                                "soc": None, "extra": None}
        if variable == "ambientTemperature":
            if not -40 <= value <= 80:
                raise Refused(f"sweep value {value:g} °C lies outside -40 to 80 °C.", path="sweep.values")
            case["ambient"] = value
        elif variable == "initialSoc":
            if not 0 <= value <= 100:
                raise Refused(f"sweep value {value:g} % lies outside 0 to 100 %.", path="sweep.values")
            if project.soc_min is not None and value / 100 <= project.soc_min:
                raise Refused(f"sweep value {value:g} % is not above socMin {100 * project.soc_min:g} %.",
                              path="sweep.values")
            case["soc"] = value / 100
        elif variable == "profileScale":
            if value <= 0:
                raise Refused("a profile scale must be above 0.", path="sweep.values")
            case["scale"] = value
        else:
            case["extra"] = {variable[len("parameter:"):]: value}
        case["findings"] = engine.domain_findings(project, profile, case["ambient"], case["scale"])
        cases.append(case)
    outside = [case for case in cases if case["findings"]]
    if outside and not project.extrapolate:
        engine.enforce_domain(project, outside[0]["findings"])
    clock = time.perf_counter()
    criteria, figures, rows, messages, files = [], [], [], [], {}
    not_run: list[str] = []
    errors = 0
    for number, case in enumerate(cases):
        remaining = sweep["maxSeconds"] - (time.perf_counter() - clock)
        if number >= sweep["maxCases"] or remaining <= 0:
            budget = "maxCases" if number >= sweep["maxCases"] else "maxSeconds"
            not_run.append(f"{case['id']} ({variable} = {case['value']:g}) not run: the {budget} budget ended the "
                           "sweep.")
            continue
        outcome = engine.simulate_within(remaining, project, profile, case["ambient"], scale=case["scale"],
                                         soc=case["soc"], extra=case["extra"])
        if outcome is None:
            not_run.append(f"{case['id']} ({variable} = {case['value']:g}) not run: stopped when the maxSeconds budget "
                           "ran out during it.")
            continue
        criteria += _criteria(outcome, prepared, case["findings"], case["id"])
        figures += _figures(outcome, case["id"])
        messages += [f"{case['id']}: event {outcome.event}.", f"{case['id']}: {outcome.diagnostic}"]
        if outcome.status == "completed":
            files[f"{case['id']}.csv"] = _series(outcome.rows, outcome.lumped)
        else:
            errors += 1
        get = outcome.figures
        rows.append({"subject": case["id"], "cells": [
            case["id"], f"{case['value']:g}", *(f"{get[name][0]:.4g}" if name in get and get[name][0] is not None
                                               else "-" for name in ("End time", "Discharged capacity",
                                                                     "Minimum voltage", "Maximum cell temperature")),
            outcome.event]})
    status = "error" if rows and errors == len(rows) and not not_run else \
        "incomplete" if not_run or errors else "completed"
    findings = [finding for case in cases for finding in case["findings"]]
    summary = {"columns": ["Case", variable[:60], "End (min)", "Capacity (Ah)", "Min voltage (V)", "Max T (°C)",
                           "Event"], "rows": rows}
    written = _write(folder, prepared, "sweep-bounded", status=status, started=started, findings=findings,
                     criteria=criteria, figures=figures, messages=[*not_run, *messages], files_extra=files,
                     summary=summary)
    emit({"format": 1, "kind": "sim-run", "operation": "sweep-bounded", "status": status, "runId": folder.run_id,
          "folder": written["path"], "cases": len(rows), "notRun": len(not_run), "errors": errors,
          "criteria": _counts(criteria), "problems": []})
    return EXIT[status]


def compare_measured(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import engine
    from .profile import Profile, read_series
    from .result import EXIT, RunFolder, now
    from .workspace import PathRefused, regular_file, relative

    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    prepared = _prepare(cwd, spelled, args.project)
    project = prepared.project
    measured = project.measured
    if measured is None:
        raise Refused("compare-measured needs measured data in the project.", path="measured")
    try:
        path = regular_file(cwd, measured["path"], "measured.path", spelled)
    except PathRefused as error:
        raise Refused(str(error), path="measured.path") from error
    data = path.read_bytes()
    if len(data) > 16 * 1024 * 1024:
        raise Refused("measured.path is larger than 16 MiB.", path="measured.path")
    rows = read_series(data, measured["path"], "measured.path", ("time", "current", "voltage"))
    scale = TIME[measured["timeUnit"]]
    rows = [[row[0] * scale, row[1], row[2]] for row in rows]
    digest = hashlib.sha256(data).hexdigest()
    times, currents = [row[0] for row in rows], [row[1] for row in rows]
    # A measurement that ended at the cut-off is continued at its last current, so the simulated capacity to the
    # cut-off can come out above the measured one as well as below it.
    to_cutoff = rows[-1][2] <= project.voltage_min + 0.05 and currents[-1] > 0
    if to_cutoff:
        times.append(times[-1] * 1.5)
        currents.append(currents[-1])
    drive = Profile(drive=("current", times, currents),
                    files=[{"path": relative(cwd, path), "sha256": digest}], hash=digest)
    prepared = Prepared(project, drive, prepared.ambient)
    findings = engine.domain_findings(project, drive, prepared.ambient)
    engine.enforce_domain(project, findings)
    outcome = engine.simulate(project, drive, prepared.ambient)
    status = "completed" if outcome.status == "completed" else "error"
    criteria = _criteria(outcome, prepared, findings, project.id)
    if to_cutoff:
        for entry in criteria:
            if entry["id"] == "profile-completed":
                entry["verdict"] = "not-evaluated"
                entry["note"] = "The measurement ended at the cut-off; the run is taken to its own cut-off on purpose."
    extra: dict[str, str] = {}
    figures = _figures(outcome, project.id)
    messages = [f"Event: {outcome.event}.", outcome.diagnostic, f"Measured data: {measured['conditions']}"]
    if to_cutoff:
        messages.append("The measurement ended at the cut-off: the simulation continues at the last measured current "
                        "until its own cut-off, so the capacities to the cut-off are compared.")
    if status == "completed":
        import numpy as np

        metrics = engine.compare(outcome, rows)
        m_time = np.array([row[0] for row in rows])
        m_volt = np.array([row[2] for row in rows])
        for row in outcome.rows:
            row["measured_voltage_v"] = float(np.interp(row["time_s"], m_time, m_volt)) \
                if row["time_s"] <= m_time[-1] else None
        extra["series.csv"] = _series(outcome.rows, outcome.lumped, ["measured_voltage_v"])
        rmse_mv = None if metrics["rmse"] is None else 1000 * metrics["rmse"]
        tolerance_mv = 1000 * measured["rmse"]
        difference = None if metrics["capacity"] is None else 100 * metrics["capacity"]
        tolerance_pct = 100 * measured["capacity"]
        criteria += [
            {"id": "voltage-rmse", "title": "Voltage RMSE against the measured discharge", "subject": project.id,
             "verdict": "not-evaluated" if rmse_mv is None else "pass" if rmse_mv <= tolerance_mv else "fail",
             "measured": {"value": _r(rmse_mv, 2), "unit": "mV"}, "limit": {"value": _r(tolerance_mv), "unit": "mV"},
             "note": f"Over {metrics['points']} measured points inside the simulated time." if rmse_mv is not None
             else "Fewer than 2 measured points lie inside the simulated time."},
            {"id": "capacity-difference", "title": "Discharged capacity against the measured discharge",
             "subject": project.id,
             "verdict": "not-evaluated" if difference is None else "pass" if abs(difference) <= tolerance_pct
             else "fail",
             "measured": {"value": _r(difference, 3), "unit": "%"}, "limit": {"value": _r(tolerance_pct), "unit": "%"},
             "note": f"Measured {metrics['measured_capacity']:.4g} Ah." if metrics["measured_capacity"]
             else "The measured data discharge no capacity."}]
        figures += [{"name": "Voltage RMSE", "subject": project.id, "value": _r(rmse_mv, 2), "unit": "mV"},
                    {"name": "Measured capacity", "subject": project.id, "value": _r(metrics["measured_capacity"]),
                     "unit": "Ah"}]
    source = project.sources[measured["source"]["id"]]
    written = _write(folder, prepared, "compare-measured", status=status, started=started, findings=findings,
                     criteria=criteria, figures=figures, messages=messages, files_extra=extra,
                     sources=[f"Measured data: {source['title']} ({measured['source']['id']})"])
    emit({"format": 1, "kind": "sim-run", "operation": "compare-measured", "status": status, "runId": folder.run_id,
          "folder": written["path"], "criteria": _counts(criteria),
          "comparison": {entry["id"]: entry.get("measured") for entry in criteria
                         if entry["id"] in ("voltage-rmse", "capacity-difference")}, "problems": []})
    return EXIT[status]


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv in (["--version"], ["-V"]):
        print(f"battery-simulation {VERSION}")
        return 0
    if not argv or argv[0] in ("--help", "-h") or (len(argv) == 2 and argv[0] in OPERATIONS
                                                    and argv[1] in ("--help", "-h")):
        print(f"Usage: {USAGE}")
        return 0
    if argv[0] not in OPERATIONS:
        return refusal(Refused(f"{argv[0][:40]!r} is not an operation of cell-sim."))
    try:
        args = _parser().parse_args(argv)
        spelled = entered_directory()
        cwd = Path(spelled).resolve()
        if args.operation == "report":
            from .report import stored

            print(stored(cwd, spelled, args.run), flush=True)
            return 0
        return {"inspect-model": inspect_model, "validate-parameters": validate_parameters,
                "simulate-profile": simulate_profile, "sweep-bounded": sweep_bounded,
                "compare-measured": compare_measured}[args.operation](args, cwd, spelled)
    except Refused as error:
        return refusal(error)
    except Exception as error:  # noqa: BLE001 - never a traceback without a result: exit 4
        emit({"format": 1, "kind": "sim-run", "status": "error",
              "problems": [{"message": f"{type(error).__name__}: {str(error)[:400]}"}]})
        return 4
