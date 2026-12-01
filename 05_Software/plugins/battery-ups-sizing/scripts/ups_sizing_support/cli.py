"""ups-sizing: the operations of the battery-ups-sizing plugin (spec REQ-DATA-1f9962ef)."""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import VERSION
from .errors import Refused
from .result import emit, refusal
from .workspace import entered_directory

USAGE = """ups-sizing <operation> [options]

  validate-profile --project <file>          the load profile per step (power, apparent power, energy); writes
                                             nothing
  estimate-autonomy --project <file> [--system <id> ...]
                                             autonomy, energy balance, peak and limit checks per system
                                             (default: every system of the project)
  check-constraints --project <file> [--system <id> ...]
                                             voltage window, series count, peak power and current, charger and
                                             temperature limits per system
  size-candidates --project <file> [--catalog <id>]
                                             required strings, elimination reasons and ranking of the candidate
                                             batteries (project and catalog items of category battery)
  export-cell-profile --project <file> --system <id>
                                             the per-cell battery power of one system per step up to the
                                             required autonomy (profile.csv), for battery-simulation
  compare --project <file> --system <id> --system <id> [...]
                                             2 to 10 systems side by side
  report --run <run folder>                  the Markdown report of a stored run
  common: [--results-dir <dir>] [--run-id <id>] for operations that write (default electrical-automation-results)

Offline: reads the project, the electrical model and a catalog, never writes them, commands no device, creates a
new run folder (result.json, report.md). Exit codes: 0 completed, 2 refused, 3 incomplete (a load power unknown or
the profile not reconciled with the model), 4 error."""

STEPS_SHOWN = 40  # validate-profile prints the first steps; the totals cover all of them
OPERATIONS = ("validate-profile", "estimate-autonomy", "check-constraints", "size-candidates", "compare",
              "export-cell-profile", "report")
WRITING = ("estimate-autonomy", "check-constraints", "size-candidates", "compare", "export-cell-profile")


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused(message)


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="ups-sizing", allow_abbrev=False, add_help=False)
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=_Parser)
    ops = {name: sub.add_parser(name, allow_abbrev=False, add_help=False) for name in OPERATIONS}
    for name in ("validate-profile", *WRITING):
        ops[name].add_argument("--project", required=True)
    for name in ("estimate-autonomy", "check-constraints", "compare"):
        ops[name].add_argument("--system", action="append", default=[])
    ops["size-candidates"].add_argument("--catalog")
    ops["export-cell-profile"].add_argument("--system", required=True)
    for name in WRITING:
        ops[name].add_argument("--results-dir")
        ops[name].add_argument("--run-id")
    ops["report"].add_argument("--run", required=True)
    return parser


@dataclass
class Prepared:
    project: Any
    reading: Any
    steps: list[Any]

    @property
    def incomplete(self) -> bool:
        return any(step.watts is None for step in self.steps) or bool(self.reading.messages)

    def unknown_loads(self) -> list[str]:
        return [load.note for load in self.reading.loads.values() if load.watts is None]


def _prepare(cwd: Path, spelled: Path, raw: str) -> Prepared:
    from . import loads, profile
    from . import project as projects

    project = projects.load(cwd, spelled, raw)
    model = loads.read_model(project, cwd, spelled) if project.uses_model() else None
    reading = loads.resolve(project, model)
    return Prepared(project, reading, profile.resolve(project, reading.loads))


def _r(value: float | None, digits: int = 3) -> float | None:
    from .result import rounded

    return rounded(value, digits)


def validate_profile(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from .profile import energy

    prepared = _prepare(cwd, spelled, args.project)
    project, steps = prepared.project, prepared.steps
    known = all(step.watts is not None for step in steps)
    load_energy = energy(steps, project.required, lambda value: value) if known else None
    emit({"format": 1, "kind": "ups-profile", "status": "incomplete" if prepared.incomplete else "completed",
          "project": {"id": project.id, "path": project.path, "sha256": project.sha256},
          "requiredAutonomy": {"value": _r(project.required), "unit": "min"},
          "stepCount": len(steps), "steps": [{"label": step.label[:60], "start": _r(step.start), "duration": _r(step.duration),
                     "power": _r(step.watts), "apparentPower": _r(step.va),
                     "energy": _r(step.watts * step.duration / 60) if step.watts is not None else None,
                     "required": step.start < project.required} for step in steps[:STEPS_SHOWN]],
          "peakPower": _r(max(step.watts or 0.0 for step in steps)) if known else None,
          "averagePower": _r(load_energy * 60 / project.required) if load_energy is not None else None,
          "loadEnergy": _r(load_energy), "unknownLoads": prepared.unknown_loads(),
          "messages": prepared.reading.messages, "assumptions": prepared.reading.assumptions, "problems": []})
    return 3 if prepared.incomplete else 0


def _systems(project, names: list[str], low: int, high: int, operation: str) -> list[Any]:
    if not project.systems:
        raise Refused(f"{operation} needs systems in the project (UPS, battery, blocks per string, strings).",
                      path="systems")
    if not names and operation == "compare":
        raise Refused("compare needs 2 to 10 --system options.")
    chosen = names or list(project.systems)
    if len(set(chosen)) != len(chosen):
        raise Refused(f"{operation} names a system twice.")
    for name in chosen:
        if name not in project.systems:
            raise Refused(f"--system {name[:64]} is not a system of the project ({', '.join(project.systems)}).")
    if not low <= len(chosen) <= high:
        raise Refused(f"{operation} takes {low} to {high} systems; {len(chosen)} given.")
    return [project.systems[name] for name in chosen]


def _conditions(project) -> dict[str, Any]:
    depth = {"value": round(100 * project.depth_of_discharge, 3), "unit": "%"} \
        if project.depth_of_discharge is not None else {"text": "limited by the table end voltage"}
    return {"ambientTemperature": {"value": project.ambient, "unit": "°C"},
            "stateOfHealth": {"value": round(100 * project.state_of_health, 3), "unit": "%"},
            "designMargin": {"value": project.design_margin, "unit": "1"}, "depthOfDischarge": depth,
            "requiredAutonomy": {"value": round(project.required, 4), "unit": "min"}}


def _figures(estimate, steps, *, size: bool = False, full: bool = True) -> list[dict[str, Any]]:
    subject = estimate.subject
    peak_va = max((step.va or 0.0) for step in steps) if all(step.va is not None for step in steps) else None
    rows: list[tuple[str, float | None, str]] = [("Peak load power", estimate.peak_load, "W"),
                                                 ("Peak apparent power", peak_va, "VA"),
                                                 ("Peak battery power", estimate.peak_battery, "W")]
    if full:
        losses = None if estimate.battery_energy is None or estimate.load_energy is None else \
            estimate.battery_energy - estimate.load_energy
        use = None if estimate.use is None else 100 * estimate.use
        rows += [("Load energy", estimate.load_energy, "Wh"), ("Battery energy", estimate.battery_energy, "Wh"),
                 ("Conversion losses", losses, "Wh"), ("Installed nominal energy", estimate.installed_energy, "Wh"),
                 ("Usable energy to cut-off", estimate.usable_energy, "Wh"),
                 ("Peak battery capability", estimate.peak_capability, "W"), ("Autonomy", estimate.autonomy, "min"),
                 ("Capacity use at the requirement", use, "%")]
        if size:
            rows.append(("Strings required", estimate.strings_required, "1"))
        if estimate.manufacturer_runtime is not None:
            rows.append(("Manufacturer runtime", estimate.manufacturer_runtime, "min"))
            if estimate.deviation is not None:
                rows.append(("Deviation from manufacturer runtime", 100 * estimate.deviation, "%"))
    return [{"name": name, "subject": subject, "value": _r(value), "unit": unit} for name, value, unit in rows]


def _autonomy_text(estimate) -> str:
    if estimate.autonomy is None:
        return "not evaluated"
    return f"{'>= ' if estimate.lower_bound else ''}{estimate.autonomy:.1f}"


def _sources(prepared, batteries, units) -> list[str]:
    lines: list[str] = []
    for item in [*units, *batteries]:
        lines += item.sources
    return lines


def _beyond(project, steps) -> list[str]:
    return [f"{step.label} starts at {step.start:g} min, at or after the required {project.required:g} min: it counts "
            "for the autonomy, not for the requirement." for step in steps if step.start >= project.required - 1e-9]


def _finish(folder, prepared: Prepared, operation: str, *, estimates: list[Any], criteria: list[dict[str, Any]],
            intermediate: list[dict[str, Any]], summary: dict[str, Any], sources: list[str],
            catalog=None, extra_messages: list[str] | None = None, subjects: list[dict[str, Any]],
            started: str) -> int:
    from .report import render
    from .result import EXIT, criteria_counts, document

    project, reading = prepared.project, prepared.reading
    status = "incomplete" if prepared.incomplete else "completed"
    assumptions = list(reading.assumptions)
    if project.depth_of_discharge is None:
        assumptions.append("No depth of discharge is given: the table end voltage (the UPS cut-off) alone limits the "
                           "discharge.")
    for estimate in estimates:
        assumptions += [f"{estimate.subject}: {cause}" for cause in estimate.causes] + estimate.notes
    files = [{"path": project.path, "sha256": project.sha256}]
    if catalog is not None:
        files.append({"path": catalog.path, "sha256": catalog.sha256})
    model = reading.model
    doc = document(
        run_id=folder.run_id, operation=operation, status=status, started=started,
        preliminary=any(estimate.conditional for estimate in estimates),
        model={"path": model.path, "sha256": model.sha256} if model else None,
        inputs=reading.inputs if model else [], catalog={"id": catalog.id, "version": catalog.version}
        if catalog is not None else None, files=files, assumptions=assumptions, sources=sources,
        conditions=_conditions(project), intermediate=intermediate, criteria=criteria,
        messages=[*reading.messages, *prepared.unknown_loads(), *_beyond(project, prepared.steps),
                  *(extra_messages or [])], summary=summary)
    path = folder.write(doc, render(doc))
    emit({"format": 1, "kind": "ups-run", "operation": operation, "status": status, "runId": folder.run_id,
          "folder": path, "preliminary": doc["preliminary"], "subjects": subjects[:50],
          "criteria": criteria_counts(doc["criteria"]), "problems": []})
    return EXIT[status]


def _evaluate_systems(args: argparse.Namespace, cwd: Path, spelled: Path, operation: str, low: int,
                      high: int) -> int:
    from . import constraints, engine
    from .result import RunFolder, now

    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    prepared = _prepare(cwd, spelled, args.project)
    project, steps = prepared.project, prepared.steps
    chosen = _systems(project, args.system, low, high, operation)
    autonomy = operation != "check-constraints"
    estimates, criteria, figures, rows, subjects = [], [], [], [], []
    for system in chosen:
        ups, battery = project.ups[system.ups], project.batteries[system.battery]
        estimate = engine.estimate(project, ups, battery, system.blocks_per_string, system.strings, steps,
                                   subject=system.id, autonomy=autonomy)
        verdict = engine.autonomy_verdict(estimate, project.required)
        found = constraints.evaluate(project, ups, battery, estimate, steps, max_strings=ups.max_strings,
                                     include_autonomy=autonomy, autonomy=verdict)
        estimates.append(estimate)
        criteria += found
        figures += _figures(estimate, steps, full=autonomy)
        failed = [entry["id"] for entry in found if entry["verdict"] == "fail"]
        outcome = f"fail: {', '.join(failed)}" if failed else verdict[0] if autonomy else "no failure"
        rows.append({"subject": system.id, "cells": [
            f"{system.id} ({ups.id}, {battery.id})"[:200], _autonomy_text(estimate) if autonomy else "-",
            f"{project.required:g}", str(system.strings), str(system.blocks_per_string * system.strings),
            "unknown" if estimate.peak_load is None else f"{estimate.peak_load:.0f}", estimate.basis, outcome]})
        subjects.append({"id": system.id, "autonomy": _r(estimate.autonomy, 2) if autonomy else None,
                         "lowerBound": estimate.lower_bound, "basis": estimate.basis,
                         "autonomyVerdict": verdict[0] if autonomy else None, "failed": failed})
    units = list({system.ups: project.ups[system.ups] for system in chosen}.values())
    batteries = list({system.battery: project.batteries[system.battery] for system in chosen}.values())
    summary = {"columns": ["System", "Autonomy (min)", "Required (min)", "Strings", "Blocks", "Peak (W)", "Basis",
                           "Outcome"], "rows": rows}
    return _finish(folder, prepared, operation, estimates=estimates, criteria=criteria, intermediate=figures,
                   summary=summary, sources=_sources(prepared, batteries, units), subjects=subjects, started=started)


def export_cell_profile(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    """The battery power per cell of one system, step by step up to the required autonomy (spec REQ-DATA-d91d48ca
    "battery-ups-sizing export"): the profile battery-simulation reads."""
    from .engine import _battery_watts
    from .report import render
    from .result import EXIT, RunFolder, document, now

    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    prepared = _prepare(cwd, spelled, args.project)
    project, steps, reading = prepared.project, prepared.steps, prepared.reading
    system = _systems(project, [args.system], 1, 1, "export-cell-profile")[0]
    if prepared.incomplete:
        raise Refused("export-cell-profile needs every step's power and a reconciled profile; a load power is unknown "
                      "or the profile does not match the supply: " + "; ".join(
                          [*prepared.unknown_loads(), *reading.messages])[:400])
    ups, battery = project.ups[system.ups], project.batteries[system.battery]
    causes: list[str] = []
    watts = _battery_watts(ups, steps, causes)
    cells = system.blocks_per_string * battery.cells_per_block
    total_cells = cells * system.strings
    lines = ["duration_min,power_w,label"]
    energy = peak = 0.0
    for index, step in enumerate(steps):
        if step.start >= project.required - 1e-12:
            break
        end = project.required if index == len(steps) - 1 else min(step.start + step.duration, project.required)
        per_cell = watts(step.watts or 0.0) / total_cells
        label = " ".join(step.label.replace(",", " ").replace('"', " ").split())[:60] or f"Step {index + 1}"
        lines.append(f"{end - step.start:.6g},{per_cell:.9g},{label}")
        energy += per_cell * (end - step.start) / 60
        peak = max(peak, per_cell)
    conditions = {"battery": {"text": battery.id}, "chemistry": {"text": battery.chemistry},
                  "cellsPerBlock": {"value": battery.cells_per_block, "unit": "1"},
                  "blocksPerString": {"value": system.blocks_per_string, "unit": "1"},
                  "cellsPerString": {"value": cells, "unit": "1"}, "strings": {"value": system.strings, "unit": "1"},
                  "ambientTemperature": {"value": project.ambient, "unit": "°C"},
                  "requiredAutonomy": {"value": round(project.required, 4), "unit": "min"}}
    model = reading.model
    doc = document(
        run_id=folder.run_id, operation="export-cell-profile", status="completed", started=started,
        preliminary=bool(causes), model={"path": model.path, "sha256": model.sha256} if model else None,
        inputs=reading.inputs if model else [], catalog=None,
        files=[{"path": project.path, "sha256": project.sha256}],
        assumptions=[*reading.assumptions, *(f"{system.id}: {cause}" for cause in causes),
                     ("Every cell of the string carries the same power: cells are taken as identical and balanced.")],
        sources=_sources(prepared, [battery], [ups]), conditions=conditions,
        intermediate=[{"name": "Cell energy over the requirement", "subject": system.id, "value": _r(energy),
                       "unit": "Wh"},
                      {"name": "Peak cell power", "subject": system.id, "value": _r(peak), "unit": "W"}],
        criteria=[], messages=[f"{len(lines) - 1} steps per cell written to profile.csv for battery-simulation."],
        summary=None)
    path = folder.write(doc, render(doc), {"profile.csv": "\n".join(lines) + "\n"})
    emit({"format": 1, "kind": "ups-run", "operation": "export-cell-profile", "status": "completed",
          "runId": folder.run_id, "folder": path, "preliminary": doc["preliminary"], "cells": total_cells,
          "steps": len(lines) - 1, "problems": []})
    return EXIT["completed"]


def size_candidates(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import candidates as sizing
    from . import catalog as catalogs
    from .result import RunFolder, now

    folder = RunFolder(cwd, spelled, args.results_dir, args.run_id)
    started = now()
    prepared = _prepare(cwd, spelled, args.project)
    project, steps = prepared.project, prepared.steps
    if project.candidates is None:
        raise Refused("size-candidates needs candidates in the project (ups, maxStrings, batteries or a catalog).",
                      path="candidates")
    ups = project.ups[project.candidates["ups"]]
    if ups.dc_nominal is None:
        raise Refused(f"size-candidates needs the DC nominal voltage of {ups.id} to set the blocks per string.",
                      path="ups")
    batteries = [project.batteries[ident] for ident in project.candidates["batteries"]]
    catalog_id = args.catalog or project.candidates["catalog"]
    catalog = catalogs.load(cwd, spelled, catalog_id) if catalog_id else None
    if catalog is not None:
        taken = {battery.id for battery in batteries}
        clashing = [battery.id for battery in catalog.batteries if battery.id in taken]
        if clashing:
            raise Refused(f"Catalog items share IDs with project batteries: {', '.join(clashing[:5])}.")
        batteries += catalog.batteries
    if not batteries:
        raise Refused("size-candidates found no candidate battery in the project or the catalog.")
    limit = min(project.candidates["maxStrings"], ups.max_strings or 64)
    found = sizing.size(project, ups, batteries, steps, limit)
    criteria, figures, rows, subjects = [], [], [], []
    for candidate in found:
        estimate = candidate.estimate
        criteria += candidate.criteria
        figures += _figures(estimate, steps, size=True)
        strings = str(estimate.strings) if candidate.strings_known else "unknown"
        rows.append({"subject": candidate.battery.id, "cells": [
            f"{candidate.battery.id} ({candidate.battery.name})"[:200], _autonomy_text(estimate),
            f"{project.required:g}", strings, str(candidate.blocks) if candidate.strings_known else "unknown",
            "unknown" if estimate.peak_load is None else f"{estimate.peak_load:.0f}", estimate.basis,
            f"{candidate.outcome}: {candidate.reason}"[:200]]})
        subjects.append({"id": candidate.battery.id, "outcome": candidate.outcome, "reason": candidate.reason[:200],
                         "blocksPerString": estimate.blocks_per_string,
                         "strings": estimate.strings if candidate.strings_known else None,
                         "autonomy": _r(estimate.autonomy, 2), "basis": estimate.basis})
    summary = {"columns": ["Battery", "Autonomy (min)", "Required (min)", "Strings", "Blocks", "Peak (W)", "Basis",
                           "Outcome"], "rows": rows}
    return _finish(folder, prepared, "size-candidates", estimates=[candidate.estimate for candidate in found],
                   criteria=criteria, intermediate=figures, summary=summary,
                   sources=_sources(prepared, batteries, [ups]), catalog=catalog,
                   extra_messages=catalog.messages if catalog else None, subjects=subjects, started=started)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv in (["--version"], ["-V"]):
        print(f"battery-ups-sizing {VERSION}")
        return 0
    if not argv or argv[0] in ("--help", "-h") or (len(argv) == 2 and argv[0] in OPERATIONS
                                                    and argv[1] in ("--help", "-h")):
        print(f"Usage: {USAGE}")
        return 0
    if argv[0] not in OPERATIONS:
        return refusal(Refused(f"{argv[0][:40]!r} is not an operation of ups-sizing."))
    try:
        args = _parser().parse_args(argv)
        spelled = entered_directory()
        cwd = Path(spelled).resolve()
        if args.operation == "report":
            from .report import stored

            print(stored(cwd, spelled, args.run), flush=True)
            return 0
        if args.operation == "validate-profile":
            return validate_profile(args, cwd, spelled)
        if args.operation == "export-cell-profile":
            return export_cell_profile(args, cwd, spelled)
        if args.operation == "size-candidates":
            return size_candidates(args, cwd, spelled)
        low, high = (2, 10) if args.operation == "compare" else (1, 20)
        return _evaluate_systems(args, cwd, spelled, args.operation, low, high)
    except Refused as error:
        return refusal(error)
    except Exception as error:  # noqa: BLE001 - never a traceback without a result: exit 4
        emit({"format": 1, "kind": "ups-run", "status": "error",
              "problems": [{"message": f"{type(error).__name__}: {str(error)[:400]}"}]})
        return 4
