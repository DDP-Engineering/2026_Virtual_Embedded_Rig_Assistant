"""pv-design: the operations of the photovoltaic-design plugin (spec REQ-DATA-0bd14a9e)."""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np

from . import VERSION
from .errors import Refused
from .result import emit, refusal
from .workspace import entered_directory

USAGE = """pv-design <operation> [options]

  validate-site-data --project <file>        weather time step, gaps, value ranges and timing against the sun;
                                             writes nothing
  simulate-yield --project <file>            DC and AC power, clipping and energy per interval, string and
                                             inverter limits
  compare-configurations --project <f> --project <f> [...]
                                             2 to 10 projects on the same site and weather file
  match-load-profile --project <file>        PV production against the daily profiles of electrical model loads
  report --run <run folder>                  the Markdown report of a stored run
  common: [--results-dir <dir>] [--run-id <id>] for operations that write (default electrical-automation-results)

Offline: reads the project, its weather file and the electrical model, never writes them, creates a new run folder
(result.json, series.csv, report.md). Exit codes: 0 completed (validate-site-data: pass), 1 validate-site-data fail,
2 refused, 3 incomplete (validate-site-data: unknown, no daylight data to judge), 4 error."""

OPERATIONS = ("validate-site-data", "simulate-yield", "compare-configurations", "match-load-profile", "report")
WRITING = ("simulate-yield", "compare-configurations", "match-load-profile")
BLOCKING = ("sun-timing", "night-irradiance")


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused(message)


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="pv-design", allow_abbrev=False, add_help=False)
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=_Parser)
    ops = {name: sub.add_parser(name, allow_abbrev=False, add_help=False) for name in OPERATIONS}
    for name in ("validate-site-data", "simulate-yield", "match-load-profile"):
        ops[name].add_argument("--project", required=True)
    ops["compare-configurations"].add_argument("--project", required=True, action="append")
    for name in WRITING:
        ops[name].add_argument("--results-dir")
        ops[name].add_argument("--run-id")
    ops["report"].add_argument("--run", required=True)
    return parser


def _weather_criteria(project_id: str, checks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{"id": check["id"], "title": check["title"], "subject": project_id, "verdict": check["verdict"],
             "measured": {"value": check["value"], "unit": check["unit"]},
             "limit": {"value": check["limit"], "unit": check["unit"]}, "note": check["note"]} for check in checks]


def _prepare(cwd: Path, spelled: Path, raw: str, cache: dict[Any, Any] | None = None):
    """The project, its weather (read and checked once per file, label and site when a cache is given), the weather
    checks and those that block a writing operation."""
    from . import project as projects
    from . import weather as weathers

    project = projects.load(cwd, spelled, raw)
    key = (repr(project.data["weather"]), repr(project.data["site"]))
    if cache is not None and key in cache:
        weather, checks = cache[key]
    else:
        weather = weathers.load(project, cwd, spelled)
        checks = weathers.checks(weather, project.data["site"])
        if cache is not None:
            cache[key] = (weather, checks)
    failed = [check for check in checks if check["id"] in BLOCKING and check["verdict"] == "fail"]
    return project, weather, checks, failed


def validate_site_data(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import weather as weathers

    project, weather, checks, _ = _prepare(cwd, spelled, args.project)
    verdicts = {check["verdict"] for check in checks}
    verdict = "fail" if "fail" in verdicts else "unknown" if "unknown" in verdicts else "pass"
    emit({"format": 1, "kind": "pv-site-check", "verdict": verdict,
          "project": {"id": project.id, "path": project.path, "sha256": project.sha256},
          "site": project.data["site"],
          "weather": weathers.summary(weather), "checks": checks, "assumptions": weather.assumptions, "problems": []})
    return {"pass": 0, "fail": 1, "unknown": 3}[verdict]


def _refuse_timing(raw: str, failed: list[dict[str, Any]]) -> None:
    if failed:
        check = failed[0]
        raise Refused(f"The weather of {raw[:120]} fails {check['id']} ({check['value']} {check['unit']}, limit "
                      f"{check['limit']}): {check['note']} Run validate-site-data and fix the time zone, offset or "
                      "label first.")


def _conditions(project, weather) -> dict[str, Any]:
    from .weather import stamp

    site = project.data["site"]
    text = (f"{abs(site['latitude']):g} {'N' if site['latitude'] >= 0 else 'S'}, {abs(site['longitude']):g} "
            f"{'E' if site['longitude'] >= 0 else 'W'}, {site.get('altitude', 0):g} m, {site['timeZone']}")
    index = weather.frame.index
    return {
        "site": {"text": text[:200]},
        "weather": {"text": f"{weather.format} {weather.path} (label {weather.label})"[:200]},
        "period": {"text": f"{stamp(index[0])} to {stamp(index[-1])}"},
        "step": {"value": weather.step_minutes, "unit": "min"},
        "albedo": {"value": project.data.get("design", {}).get("albedo", 0.2), "unit": "1"},
        "transposition": {"text": project.data.get("method", {}).get("transposition", "perez")},
    }


def _sources(project, weather) -> list[str]:
    sources = [f"Module {module['id']}: {module['source']}" for module in project.data["modules"]]
    sources += [f"Inverter {unit['id']}: {unit['source']}" for unit in project.data["inverters"]]
    sources.append(f"Weather {weather.path}" + (f": {weather.scenario}" if weather.scenario else ""))
    return sources


def _method_title(project) -> str:
    method = project.data.get("method", {})
    return (f"{method.get('transposition', 'perez')} transposition, IAM {method.get('iam', 'ashrae')}, SAPM cell "
            "temperature, PVWatts DC and inverter")


def _engine_columns(sim) -> dict[str, np.ndarray]:
    columns: dict[str, np.ndarray] = {}
    for unit in sim.inverters.values():
        columns[f"{unit.id}_dc_kw"] = unit.dc / 1000
        columns[f"{unit.id}_ac_kw"] = unit.ac / 1000
        columns[f"{unit.id}_clipped_kw"] = unit.clipped / 1000
    for array in sim.arrays.values():
        columns[f"{array.id}_poa_wm2"] = array.poa
        columns[f"{array.id}_tcell_c"] = array.tcell
    columns["ac_kw"] = sim.ac / 1000
    return columns


def _fmt(value: float | None, digits: int = 1) -> str:
    return "unknown" if value is None or not math.isfinite(value) else f"{value:,.{digits}f}"


def _finish(folder, operation: str, status: str, doc: dict[str, Any], columns: dict[str, np.ndarray], index,
            totals: dict[str, Any]) -> int:
    from .report import render
    from .result import EXIT, criteria_counts, series_csv

    path = folder.write(doc, series_csv(index, columns), render(doc))
    emit({"format": 1, "kind": "pv-run", "operation": operation, "status": status, "runId": folder.run_id,
          "folder": path, "totals": totals, "criteria": criteria_counts(doc["criteria"]), "problems": []})
    return EXIT[status]


def simulate_yield(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import engine, limits
    from .result import RunFolder, document, gap_messages, now
    from .weather import stamp

    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    project, weather, checks, failed = _prepare(cwd, spelled, args.project)
    _refuse_timing(args.project, failed)
    sim = engine.simulate(project, weather)
    limit_criteria, limit_assumptions = limits.criteria(sim)
    gaps = weather.gaps()
    status = "incomplete" if gaps else "completed"
    values = engine.intermediate(sim)
    rows = []
    for unit in sim.inverters.values():
        rated = project.inverter(unit.id)["acPower"]
        rows.append({"subject": unit.id, "cells": [
            unit.id, _fmt(unit.dc_kwp, 2), _fmt(unit.dc_kwp * 1000 / rated, 2), _fmt(sim.energy(unit.ac)),
            _fmt(sim.energy(unit.clipped)), _fmt(float(np.nanmax(unit.ac)) / 1000 if np.any(~np.isnan(unit.ac))
                                                 else None, 2)]})
    doc = document(
        run_id=folder.run_id, operation="simulate-yield", status=status, started=started,
        engine_version=engine.pvlib_version(), method_title=_method_title(project), model=None, inputs=[],
        files=[{"path": project.path, "sha256": project.sha256}, {"path": weather.path, "sha256": weather.sha256}],
        assumptions=sim.assumptions + limit_assumptions, sources=_sources(project, weather),
        conditions=_conditions(project, weather), intermediate=values,
        criteria=_weather_criteria(project.id, checks) + limit_criteria,
        messages=gap_messages(gaps, stamp, weather.step_minutes),
        summary={"columns": ["Inverter", "DC kWp", "DC/AC", "AC energy (kWh)", "Clipped (kWh)", "Peak AC (kW)"],
                 "rows": rows})
    totals = {"acKwh": round(sim.energy(sim.ac), 3), "gaps": len(gaps),
              "months": [{key: round(value, 4) if isinstance(value, float) else value for key, value in entry.items()}
                         for entry in engine.monthly(sim)]}
    return _finish(folder, "simulate-yield", status, doc, _engine_columns(sim), weather.frame.index, totals)


def compare_configurations(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import engine, limits
    from .result import RunFolder, criteria_counts, document, gap_messages, now
    from .weather import stamp

    raws: list[str] = args.project
    if not 2 <= len(raws) <= 10:
        raise Refused("compare-configurations takes 2 to 10 --project files.")
    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    cache: dict[Any, Any] = {}
    prepared = [_prepare(cwd, spelled, raw, cache) for raw in raws]
    first_project, first_weather = prepared[0][0], prepared[0][1]
    ids: set[str] = set()
    for raw, (project, weather, _, failed) in zip(raws, prepared):
        if project.id in ids:
            raise Refused(f"Two projects share the ID {project.id}; each configuration needs its own.")
        ids.add(project.id)
        if weather.sha256 != first_weather.sha256 or weather.label != first_weather.label:
            raise Refused(f"{raw[:120]} uses other weather data ({weather.path}) than {raws[0][:120]} "
                          f"({first_weather.path}): a comparison needs the same weather file.")
        if project.data["site"] != first_project.data["site"]:
            raise Refused(f"{raw[:120]} describes another site than {raws[0][:120]}: a comparison needs the same site.")
        _refuse_timing(raw, failed)
    values: list[dict[str, Any]] = []
    criteria: list[dict[str, Any]] = _weather_criteria(first_project.id, prepared[0][2])
    assumptions: list[str] = []
    sources: list[str] = []
    rows = []
    columns: dict[str, np.ndarray] = {}
    files = [{"path": project.path, "sha256": project.sha256} for project, *_ in prepared]
    files.append({"path": first_weather.path, "sha256": first_weather.sha256})
    for project, weather, _, _ in prepared:
        sim = engine.simulate(project, weather)
        figures = [entry for entry in engine.intermediate(sim) if entry["subject"] == project.id]
        values += figures
        found, extra = limits.criteria(sim)
        own = [{**entry, "subject": project.id, "title": f"{entry['subject']}: {entry['title']}"} for entry in found]
        criteria += own
        assumptions += sim.assumptions + extra
        sources += _sources(project, weather)
        counts = criteria_counts(own)
        get = {entry["name"]: entry["value"] for entry in figures}
        rows.append({"subject": project.id, "cells": [
            f"{project.id} ({project.data['name']})"[:200], _fmt(get.get("Installed DC power"), 2),
            _fmt(get.get("AC energy")), _fmt(get.get("Specific yield"), 0), _fmt(get.get("Performance ratio")),
            _fmt(sum(sim.energy(unit.clipped) for unit in sim.inverters.values())),
            ", ".join(f"{count} {verdict}" for verdict, count in sorted(counts.items()))]})
        columns[f"{project.id}_ac_kw"] = sim.ac / 1000
    gaps = first_weather.gaps()
    status = "incomplete" if gaps else "completed"
    doc = document(
        run_id=folder.run_id, operation="compare-configurations", status=status, started=started,
        engine_version=engine.pvlib_version(), method_title=_method_title(first_project), model=None, inputs=[],
        files=files, assumptions=assumptions, sources=sources, conditions=_conditions(first_project, first_weather),
        intermediate=values, criteria=criteria, messages=gap_messages(gaps, stamp, first_weather.step_minutes),
        summary={"columns": ["Configuration", "DC kWp", "AC energy (kWh)", "Specific yield (h)", "PR (%)",
                             "Clipped (kWh)", "Limit checks"], "rows": rows})
    totals = {"configurations": len(prepared), "gaps": len(gaps)}
    return _finish(folder, "compare-configurations", status, doc, columns, first_weather.frame.index, totals)


def match_load_profile(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import engine, limits, loads
    from .result import RunFolder, document, gap_messages, now
    from .weather import stamp

    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    project, weather, checks, failed = _prepare(cwd, spelled, args.project)
    if not project.data.get("loads"):
        raise Refused("match-load-profile needs loads in the project: each names an electrical model object and its "
                      "daily profile.", path="loads")
    _refuse_timing(args.project, failed)
    model = loads.read_model(project, cwd, spelled)
    entries = loads.resolve(project, model)
    sim = engine.simulate(project, weather)
    limit_criteria, limit_assumptions = limits.criteria(sim)
    demand = loads.profile_watts(project, entries, weather.centers())
    gap = weather.gap_mask
    load_w = np.sum(list(demand.values()), axis=0) if demand else np.zeros(len(gap))
    load_w = np.where(gap, np.nan, load_w)
    pv = sim.ac
    own = np.minimum(pv, load_w)
    exported, imported = pv - own, load_w - own
    values = engine.intermediate(sim)
    subject = project.id

    def add(name: str, who: str, value: float | None, unit: str) -> None:
        values.append({"name": name, "subject": who, "unit": unit,
                       "value": None if value is None or not math.isfinite(value) else round(value, 3)})

    load_kwh, pv_kwh, own_kwh = sim.energy(load_w), sim.energy(pv), sim.energy(own)
    add("Load energy", subject, load_kwh, "kWh")
    add("Self-consumed energy", subject, own_kwh, "kWh")
    add("Exported energy", subject, sim.energy(exported), "kWh")
    add("Imported energy", subject, sim.energy(imported), "kWh")
    add("Self-consumption", subject, 100 * own_kwh / pv_kwh if pv_kwh > 0 else None, "%")
    add("Self-sufficiency", subject, 100 * own_kwh / load_kwh if load_kwh > 0 else None, "%")
    rows = []
    for entry in entries:
        energy = sim.energy(np.where(gap, np.nan, demand[entry.id])) if entry.id in demand else None
        add("Load energy", entry.id, energy, "kWh")
        rows.append({"subject": entry.id, "cells": [
            entry.id, _fmt(entry.watts / 1000 if entry.watts is not None else None, 3), _fmt(energy),
            entry.note if entry.watts is None else f"{entry.note} from the electrical model"]})
    unknown = [entry.note for entry in entries if entry.watts is None]
    gaps = weather.gaps()
    status = "incomplete" if gaps or unknown else "completed"
    doc = document(
        run_id=folder.run_id, operation="match-load-profile", status=status, started=started,
        engine_version=engine.pvlib_version(), method_title=_method_title(project),
        model={"path": model.path, "sha256": model.sha256},
        inputs=[{"id": entry.id, "snapshot": entry.snapshot} for entry in entries],
        files=[{"path": project.path, "sha256": project.sha256}, {"path": weather.path, "sha256": weather.sha256}],
        assumptions=sim.assumptions + limit_assumptions + [entry.assumption for entry in entries if entry.assumption]
        + [("Each load follows its daily profile in the local time of the site; PV serves the loads first, the rest "
            "is exported (no storage).")],
        sources=_sources(project, weather), conditions=_conditions(project, weather), intermediate=values,
        criteria=_weather_criteria(project.id, checks) + limit_criteria,
        messages=unknown + gap_messages(gaps, stamp, weather.step_minutes),
        summary={"columns": ["Load", "Demand (kW)", "Energy (kWh)", "Basis"], "rows": rows})
    columns = _engine_columns(sim) | {"load_kw": load_w / 1000, "self_kw": own / 1000, "export_kw": exported / 1000,
                                      "import_kw": imported / 1000}
    totals = {"acKwh": round(pv_kwh, 3), "loadKwh": round(load_kwh, 3), "selfKwh": round(own_kwh, 3),
              "gaps": len(gaps), "unknownLoads": len(unknown)}
    return _finish(folder, "match-load-profile", status, doc, columns, weather.frame.index, totals)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv in (["--version"], ["-V"]):
        print(f"photovoltaic-design {VERSION}")
        return 0
    if not argv or argv[0] in ("--help", "-h") or (len(argv) == 2 and argv[0] in OPERATIONS
                                                    and argv[1] in ("--help", "-h")):
        print(f"Usage: {USAGE}")
        return 0
    if argv[0] not in OPERATIONS:
        return refusal(Refused(f"{argv[0][:40]!r} is not an operation of pv-design."))
    try:
        args = _parser().parse_args(argv)
        spelled = entered_directory()
        cwd = Path(spelled).resolve()
        if args.operation == "report":
            from .report import stored

            print(stored(cwd, spelled, args.run), flush=True)
            return 0
        return {"validate-site-data": validate_site_data, "simulate-yield": simulate_yield,
                "compare-configurations": compare_configurations,
                "match-load-profile": match_load_profile}[args.operation](args, cwd, spelled)
    except Refused as error:
        return refusal(error)
    except Exception as error:  # noqa: BLE001 - never a traceback without a result: exit 4
        emit({"format": 1, "kind": "pv-run", "status": "error",
              "problems": [{"message": f"{type(error).__name__}: {str(error)[:400]}"}]})
        return 4
