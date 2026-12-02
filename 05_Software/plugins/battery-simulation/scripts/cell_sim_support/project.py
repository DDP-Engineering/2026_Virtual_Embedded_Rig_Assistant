"""The simulation project file (kind `vera-cell-simulation`, format 1, spec REQ-DATA-d91d48ca "Simulation project
file"), read strictly without importing PyBaMM: every problem is listed with its JSON path (at most 20). Parameter
names and signs are checked against the set later, in engine.check_overrides."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .errors import Refused
from .matrix import matrix, parameter_set
from .units import convert, number, unit_problem
from .workspace import PathRefused, regular_file, relative

MAX_PROJECT = 4 * 1024 * 1024
MAX_PROBLEMS = 20
ID = re.compile(r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$")
SOURCE_KINDS = ("datasheet", "standard", "drawing", "measurement", "user", "calculation", "other")
MODES = {"current": "current", "power": "power", "c-rate": "ratio", "rest": None}
SWEEP = ("ambientTemperature", "initialSoc", "profileScale")
MAX_STEPS = 2000  # steps run in all, repeats included


@dataclass
class Step:
    mode: str
    value: float  # A, W or C-rate; 0 for rest
    seconds: float


@dataclass
class Project:
    path: str
    absolute: Path
    sha256: str
    id: str
    title: str
    sources: dict[str, dict[str, Any]]
    model: str
    thermal: str
    set: dict[str, Any]
    overrides: list[dict[str, Any]]  # {name, value, source, path}
    soc: float  # 0..1
    ambient: float | None  # °C; None: from a sizing export
    voltage_min: float
    voltage_max: float
    soc_min: float | None
    temperature_max: float | None
    profile: dict[str, Any]  # {"steps": [Step]} | {"csv": {...}} | {"sizingExport": run}
    extrapolate: bool
    sweep: dict[str, Any] | None
    measured: dict[str, Any] | None
    raw: dict[str, Any] = field(default_factory=dict)


class _Reader:
    def __init__(self, sources: set[str]) -> None:
        self.problems: list[dict[str, str]] = []
        self.sources = sources

    def problem(self, path: str, message: str) -> None:
        if len(self.problems) < MAX_PROBLEMS:
            self.problems.append({"path": path, "message": message})

    def obj(self, value: Any, path: str, required: tuple[str, ...], optional: tuple[str, ...] = ()) -> dict | None:
        if not isinstance(value, dict):
            self.problem(path, "must be an object.")
            return None
        for key in value:
            if key not in required and key not in optional:
                self.problem(f"{path}.{key}", "is not a known field.")
        for key in required:
            if key not in value:
                self.problem(f"{path}.{key}", "is required.")
        return value

    def array(self, value: Any, path: str, low: int, high: int) -> list:
        if not isinstance(value, list):
            self.problem(path, "must be an array.")
            return []
        if not low <= len(value) <= high:
            self.problem(path, f"must hold {low} to {high} entries.")
        return value[:high]

    def text(self, value: Any, path: str, limit: int = 200) -> str | None:
        if not isinstance(value, str) or not value.strip() or len(value) > limit \
                or re.search(r"[\x00-\x1f\x7f]", value):
            self.problem(path, f"must be a text of 1 to {limit} characters without control characters.")
            return None
        return value

    def ident(self, value: Any, path: str) -> str | None:
        if not isinstance(value, str) or len(value) > 64 or not ID.match(value):
            self.problem(path, "must be an ID of lowercase words joined by '-', e.g. sim-m50.")
            return None
        return value

    def choice(self, value: Any, path: str, options: tuple[str, ...] | list[str]) -> str | None:
        if not isinstance(value, str) or value not in options:
            self.problem(path, f"must be one of {', '.join(options)}.")
            return None
        return value

    def integer(self, value: Any, path: str, low: int, high: int) -> int | None:
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            self.problem(path, f"must be a whole number from {low} to {high}.")
            return None
        return value

    def source_ref(self, value: Any, path: str) -> str | None:
        ref = self.obj(value, path, ("id",), ("page", "table"))
        if ref is None:
            return None
        if not isinstance(ref.get("id"), str) or ref["id"] not in self.sources:
            self.problem(f"{path}.id", "must name an entry of sources.")
            return None
        return ref["id"]

    def quantity(self, value: Any, path: str, dimension: str, *, low: float | None = None, high: float | None = None,
                 low_open: bool = False) -> float | None:
        entry = self.obj(value, path, ("value", "unit"))
        if entry is None:
            return None
        message = unit_problem(entry.get("unit"), dimension)
        if message:
            self.problem(f"{path}.unit", message)
            return None
        raw = number(entry.get("value"))
        if raw is None:
            self.problem(f"{path}.value", "must be a finite number.")
            return None
        result = convert(raw, entry["unit"], dimension)
        if (low is not None and (result <= low if low_open else result < low)) or (high is not None and result > high):
            bounds = f"{'above' if low_open else 'at least'} {low:g}" if low is not None else ""
            if high is not None:
                bounds += f"{' and ' if bounds else ''}at most {high:g}"
            self.problem(f"{path}.value", f"must be {bounds} ({dimension}).")
            return None
        return result


def _steps(reader: _Reader, value: Any, where: str = "profile.steps", nested: bool = False) -> list[Step]:
    """The steps of the profile, a group {repeat, steps} expanded in place (one level): a duty cycle repeated, after
    any lead-in steps. At most MAX_STEPS steps run in all, which bounds PyBaMM's memory (it keeps every step)."""
    steps: list[Step] = []
    for index, entry in enumerate(reader.array(value, where, 1, 100)):
        path = f"{where}[{index}]"
        if isinstance(entry, dict) and "repeat" in entry and not nested:
            group = reader.obj(entry, path, ("repeat", "steps"))
            count = reader.integer(group.get("repeat"), f"{path}.repeat", 1, MAX_STEPS) if group else None
            inner = _steps(reader, group.get("steps"), f"{path}.steps", nested=True) if group else []
            steps += inner * (count or 1)
            continue
        item = reader.obj(entry, path, ("mode", "duration"), ("value",))
        if item is None:
            continue
        mode = reader.choice(item.get("mode"), f"{path}.mode", tuple(MODES))
        seconds = reader.quantity(item.get("duration"), f"{path}.duration", "time", low=0, low_open=True)
        amount = 0.0
        if mode == "rest":
            if "value" in item:
                reader.problem(f"{path}.value", "a rest step has no value.")
        elif mode is not None:
            if "value" not in item:
                reader.problem(f"{path}.value", "is required.")
            else:
                amount = reader.quantity(item["value"], f"{path}.value", MODES[mode] or "ratio") or 0.0
        if mode is not None and seconds is not None:
            steps.append(Step(mode, amount, seconds * 60))
    if not nested and len(steps) > MAX_STEPS:
        reader.problem(where, f"runs {len(steps)} steps with its repeats; at most {MAX_STEPS} (PyBaMM keeps every step "
                              "in memory): run the quiet part as one step at its average current and repeat only the "
                              "cycles near the end.")
    return steps


def _profile(reader: _Reader, value: Any) -> dict[str, Any]:
    entry = reader.obj(value, "profile", (), ("steps", "csv", "sizingExport"))
    if entry is None:
        return {}
    kinds = [key for key in ("steps", "csv", "sizingExport") if key in entry]
    if len(kinds) != 1:
        reader.problem("profile", "needs exactly one of steps, csv or sizingExport.")
        return {}
    if kinds[0] == "steps":
        return {"steps": _steps(reader, entry["steps"])}
    if kinds[0] == "csv":
        csv = reader.obj(entry["csv"], "profile.csv", ("path", "quantity", "timeUnit"))
        if csv is None:
            return {}
        reader.text(csv.get("path"), "profile.csv.path", 1024)
        reader.choice(csv.get("quantity"), "profile.csv.quantity", ("current", "power"))
        reader.choice(csv.get("timeUnit"), "profile.csv.timeUnit", ("s", "min", "h"))
        return {"csv": csv}
    export = reader.obj(entry["sizingExport"], "profile.sizingExport", ("run",), ("parallelCells",))
    if export is None:
        return {}
    reader.text(export.get("run"), "profile.sizingExport.run", 1024)
    parallel = reader.integer(export["parallelCells"], "profile.sizingExport.parallelCells", 1, 1000) \
        if "parallelCells" in export else 1
    return {"sizingExport": export.get("run"), "parallelCells": parallel or 1}


def _check(data: Any) -> tuple[_Reader, dict[str, Any]]:
    probe = data if isinstance(data, dict) else {}
    listed = probe.get("sources")
    if not isinstance(listed, list):
        listed = []
    reader = _Reader({entry["id"] for entry in listed if isinstance(entry, dict) and isinstance(entry.get("id"), str)})
    top = reader.obj(data, "$", ("kind", "format", "id", "model", "parameters", "initialSoc", "profile"),
                     ("title", "sources", "conditions", "limits", "extrapolate", "sweep", "measured"))
    if top is None:
        return reader, {}
    if top.get("kind") != "vera-cell-simulation":
        reader.problem("kind", "must be vera-cell-simulation.")
    if top.get("format") != 1 or isinstance(top.get("format"), bool):
        reader.problem("format", "must be 1.")
    out: dict[str, Any] = {"id": reader.ident(top.get("id"), "id") or "", "title": ""}
    if "title" in top:
        out["title"] = reader.text(top["title"], "title") or ""
    sources: dict[str, dict[str, Any]] = {}
    for index, entry in enumerate(reader.array(top["sources"], "sources", 0, 50) if "sources" in top else []):
        source = reader.obj(entry, f"sources[{index}]", ("id", "kind", "title"), ("publisher", "revision", "date", "uri"))
        if source is None:
            continue
        ident = reader.ident(source.get("id"), f"sources[{index}].id")
        reader.choice(source.get("kind"), f"sources[{index}].kind", SOURCE_KINDS)
        reader.text(source.get("title"), f"sources[{index}].title")
        if ident in sources:
            reader.problem(f"sources[{index}].id", f"repeats the source ID {ident}.")
        elif ident:
            sources[ident] = source
    out["sources"] = sources
    grid = matrix()
    model = reader.obj(top.get("model"), "model", ("type", "thermal"))
    out["model"] = reader.choice((model or {}).get("type"), "model.type", grid["models"]) or "DFN"
    out["thermal"] = reader.choice((model or {}).get("thermal"), "model.thermal", grid["thermal"]) or "isothermal"
    parameters = reader.obj(top.get("parameters"), "parameters", ("set",), ("overrides",)) or {}
    chosen = reader.choice(parameters.get("set"), "parameters.set", [entry["id"] for entry in grid["sets"]])
    out["set"] = (parameter_set(chosen) if chosen else None) or grid["sets"][0]
    overrides: list[dict[str, Any]] = []
    for index, entry in enumerate(reader.array(parameters["overrides"], "parameters.overrides", 0, 50)
                                  if "overrides" in parameters else []):
        path = f"parameters.overrides[{index}]"
        item = reader.obj(entry, path, ("name", "value", "source"))
        if item is None:
            continue
        name = reader.text(item.get("name"), f"{path}.name")
        amount = number(item.get("value"))
        if amount is None:
            reader.problem(f"{path}.value", "must be a finite number.")
        source = reader.source_ref(item.get("source"), f"{path}.source")
        if name and amount is not None and source:
            overrides.append({"name": name, "value": amount, "source": source, "path": path})
    if len({entry["name"] for entry in overrides}) != len(overrides):
        reader.problem("parameters.overrides", "names a parameter twice.")
    out["overrides"] = overrides
    out["soc"] = (reader.quantity(top.get("initialSoc"), "initialSoc", "ratio", low=0, high=1) or 0.0)
    conditions = reader.obj(top["conditions"], "conditions", (), ("ambientTemperature",)) if "conditions" in top \
        else {}
    out["ambient"] = reader.quantity(conditions["ambientTemperature"], "conditions.ambientTemperature",
                                     "temperature", low=-40, high=80) if conditions and "ambientTemperature" in \
        conditions else None
    voltage = out["set"]["voltage"]
    limits = reader.obj(top["limits"], "limits", (), ("voltageMin", "voltageMax", "socMin", "temperatureMax")) \
        if "limits" in top else {}
    limits = limits or {}
    out["voltage_min"] = reader.quantity(limits["voltageMin"], "limits.voltageMin", "voltage", low=voltage["min"],
                                         high=voltage["max"]) if "voltageMin" in limits else voltage["min"]
    out["voltage_max"] = reader.quantity(limits["voltageMax"], "limits.voltageMax", "voltage", low=voltage["min"],
                                         high=voltage["max"]) if "voltageMax" in limits else voltage["max"]
    out["soc_min"] = reader.quantity(limits["socMin"], "limits.socMin", "ratio", low=0, high=1) \
        if "socMin" in limits else None
    out["temperature_max"] = None
    if "temperatureMax" in limits:
        if out["thermal"] != "lumped":
            reader.problem("limits.temperatureMax", "needs the lumped thermal model; an isothermal cell has no "
                                                    "temperature to limit.")
        else:
            out["temperature_max"] = reader.quantity(limits["temperatureMax"], "limits.temperatureMax", "temperature",
                                                     low=-40, high=120)
    out["profile"] = _profile(reader, top.get("profile"))
    extrapolate = top.get("extrapolate", False)
    if not isinstance(extrapolate, bool):
        reader.problem("extrapolate", "must be true or false.")
    out["extrapolate"] = extrapolate is True
    out["sweep"] = None
    if "sweep" in top:
        sweep = reader.obj(top["sweep"], "sweep", ("variable", "values", "maxCases", "maxSeconds"))
        if sweep is not None:
            variable = sweep.get("variable")
            if not isinstance(variable, str) or not (variable in SWEEP or variable.startswith("parameter:")
                                                     and len(variable) > 10):
                reader.problem("sweep.variable", f"must be one of {', '.join(SWEEP)} or parameter:<name>.")
            values = [number(item) for item in reader.array(sweep.get("values"), "sweep.values", 1, 20)]
            if any(item is None for item in values):
                reader.problem("sweep.values", "must be finite numbers.")
            out["sweep"] = {"variable": variable, "values": values,
                            "maxCases": reader.integer(sweep.get("maxCases"), "sweep.maxCases", 1, 50) or 1,
                            "maxSeconds": reader.integer(sweep.get("maxSeconds"), "sweep.maxSeconds", 1, 3600) or 1}
    out["measured"] = None
    if "measured" in top:
        measured = reader.obj(top["measured"], "measured", ("path", "timeUnit", "source", "conditions", "tolerance"))
        if measured is not None:
            reader.text(measured.get("path"), "measured.path", 1024)
            reader.choice(measured.get("timeUnit"), "measured.timeUnit", ("s", "min", "h"))
            reader.source_ref(measured.get("source"), "measured.source")
            reader.text(measured.get("conditions"), "measured.conditions", 1000)
            tolerance = reader.obj(measured.get("tolerance"), "measured.tolerance", ("voltageRmse", "capacity")) or {}
            out["measured"] = {
                **measured,
                "rmse": reader.quantity(tolerance.get("voltageRmse"), "measured.tolerance.voltageRmse", "voltage",
                                        low=0, low_open=True),
                "capacity": reader.quantity(tolerance.get("capacity"), "measured.tolerance.capacity", "ratio", low=0,
                                            low_open=True)}
    return reader, out


def load(cwd: Path, spelled: Path, raw: str) -> Project:
    try:
        path = regular_file(cwd, raw, "--project", spelled)
    except PathRefused as error:
        raise Refused(str(error)) from error
    data = path.read_bytes()
    if len(data) > MAX_PROJECT:
        raise Refused(f"--project {raw[:120]} is larger than 4 MiB.")
    try:
        doc = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise Refused(f"--project {raw[:120]} is not UTF-8 JSON: {error}.") from error
    reader, out = _check(doc)
    if reader.problems:
        raise Refused(f"--project {raw[:120]} is not a valid simulation project ({len(reader.problems)} problem"
                      f"{'s' if len(reader.problems) != 1 else ''}).", problems=reader.problems)
    return Project(
        path=relative(cwd, path), absolute=path, sha256=hashlib.sha256(data).hexdigest(), id=out["id"],
        title=out["title"], sources=out["sources"], model=out["model"], thermal=out["thermal"], set=out["set"],
        overrides=out["overrides"], soc=out["soc"], ambient=out["ambient"], voltage_min=out["voltage_min"],
        voltage_max=out["voltage_max"], soc_min=out["soc_min"], temperature_max=out["temperature_max"],
        profile=out["profile"], extrapolate=out["extrapolate"], sweep=out["sweep"], measured=out["measured"],
        raw=doc)
