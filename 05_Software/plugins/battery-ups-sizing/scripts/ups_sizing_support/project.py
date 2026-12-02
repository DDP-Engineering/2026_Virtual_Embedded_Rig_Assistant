"""The sizing project file (kind `vera-ups-project`, format 1, spec REQ-DATA-1f9962ef "Sizing project file"), read
strictly: every problem is listed with its JSON path (at most 20) and nothing is guessed. The battery and UPS data are
normalised into the engine's units (W or A per block, min, V, °C) so that project and catalog batteries look alike."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .errors import Refused
from .units import convert, number, unit_problem
from .workspace import PathRefused, regular_file, relative

MAX_PROJECT = 4 * 1024 * 1024
MAX_PROBLEMS = 20
ID = re.compile(r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$")
CHEMISTRIES = ("lead-acid", "lithium-ion", "nickel-cadmium", "other")
PEUKERT_CHEMISTRIES = ("lead-acid", "nickel-cadmium")
SOURCE_KINDS = ("datasheet", "standard", "drawing", "measurement", "user", "calculation", "other")


@dataclass
class Table:
    """What one block delivers at constant power (W) or current (A) for each duration (min) to an end voltage."""

    basis: str
    end_voltage: float
    temperature: float
    durations: list[float]
    values: list[float]
    source: str


@dataclass
class Battery:
    id: str
    name: str
    chemistry: str
    cells_per_block: int
    nominal_voltage: float
    rated_capacity: float | None = None  # Ah per block
    rated_hours: float | None = None  # h
    rated_energy: float | None = None  # Wh per block
    tables: list[Table] = field(default_factory=list)
    average_voltage_per_cell: float | None = None
    temperature_factors: tuple[float, list[tuple[float, float]]] | None = None  # (reference °C, [(°C, factor)])
    end_voltage_min: float | None = None
    float_voltage: float | None = None
    max_discharge_current: float | None = None
    max_charge_current: float | None = None
    discharge_temperature_min: float | None = None
    discharge_temperature_max: float | None = None
    peukert: float | None = None
    sources: list[str] = field(default_factory=list)  # source lines for the result
    extracted: list[str] = field(default_factory=list)  # catalog parameters only extracted, not confirmed
    origin: str = "project"


@dataclass
class Runtime:
    battery: str
    blocks_per_string: int
    strings: int
    loads: list[float]  # W
    runtimes: list[float]  # min


@dataclass
class Ups:
    id: str
    name: str
    rated_power: float
    rated_apparent_power: float | None = None
    dc_nominal: float | None = None
    dc_min: float | None = None
    dc_max: float | None = None
    efficiency: list[tuple[float, float]] | None = None  # (output load %, efficiency as ratio)
    charger_current: float | None = None
    max_strings: int | None = None
    temperature_min: float | None = None
    temperature_max: float | None = None
    runtimes: list[Runtime] = field(default_factory=list)
    sources: list[str] = field(default_factory=list)


@dataclass
class Step:
    duration: float  # min
    loads: list[str]
    power: float | None  # W, explicit addition
    apparent_power: float | None  # VA, explicit addition
    label: str


@dataclass
class System:
    id: str
    ups: str
    battery: str
    blocks_per_string: int
    strings: int


@dataclass
class Project:
    path: str
    absolute: Path
    sha256: str
    id: str
    title: str
    model_path: str | None
    sources: dict[str, dict[str, Any]]
    steps: list[Step]
    supply: str | None
    shed: list[str]
    required: float  # min
    ambient: float  # °C
    state_of_health: float
    design_margin: float
    depth_of_discharge: float | None
    batteries: dict[str, Battery]
    ups: dict[str, Ups]
    systems: dict[str, System]
    candidates: dict[str, Any] | None

    def uses_model(self) -> bool:
        return self.supply is not None or any(step.loads for step in self.steps)


class _Reader:
    """Collects problems with their JSON paths; every reader returns None for a value it could not accept."""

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
        if not isinstance(value, str) or not value.strip() or len(value) > limit or re.search(r"[\x00-\x1f\x7f]",
                                                                                            value):
            self.problem(path, f"must be a text of 1 to {limit} characters without control characters.")
            return None
        return value

    def ident(self, value: Any, path: str) -> str | None:
        if not isinstance(value, str) or len(value) > 64 or not ID.match(value):
            self.problem(path, "must be an ID of lowercase words joined by '-', e.g. bat-np100.")
            return None
        return value

    def integer(self, value: Any, path: str, low: int, high: int) -> int | None:
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            self.problem(path, f"must be a whole number from {low} to {high}.")
            return None
        return value

    def choice(self, value: Any, path: str, options: tuple[str, ...]) -> str | None:
        if value not in options:
            self.problem(path, f"must be one of {', '.join(options)}.")
            return None
        return value

    def source_ref(self, value: Any, path: str) -> str | None:
        ref = self.obj(value, path, ("id",), ("page", "table"))
        if ref is None:
            return None
        for key in ("page", "table"):
            if key in ref:
                self.text(ref[key], f"{path}.{key}", 64)
        if not isinstance(ref.get("id"), str) or ref["id"] not in self.sources:
            self.problem(f"{path}.id", "must name an entry of sources.")
            return None
        return ref["id"]

    def quantity(self, value: Any, path: str, dimension: str, *, sourced: bool, low: float | None = None,
                 high: float | None = None, low_open: bool = False) -> float | None:
        """The value in the engine unit of its dimension; `low`/`high` bound that converted value."""
        entry = self.obj(value, path, ("value", "unit", *(("source",) if sourced else ())),
                         () if sourced else ("source",))
        if entry is None:
            return None
        if "source" in entry:
            self.source_ref(entry["source"], f"{path}.source")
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

    def points(self, value: Any, path: str, low: int, high: int) -> list[tuple[float, float]] | None:
        rows = self.array(value, path, low, high)
        out: list[tuple[float, float]] = []
        for index, row in enumerate(rows):
            pair = [number(item) for item in row] if isinstance(row, list) and len(row) == 2 else None
            if pair is None or pair[0] is None or pair[1] is None:
                self.problem(f"{path}[{index}]", "must be a pair of finite numbers.")
                return None
            out.append((pair[0], pair[1]))
        return out if low <= len(out) <= high else None


def _monotonic(reader: _Reader, rows: list[tuple[float, float]], path: str, first: str, second: str | None) -> bool:
    for index in range(1, len(rows)):
        if rows[index][0] <= rows[index - 1][0]:
            reader.problem(f"{path}[{index}]", f"{first} must increase strictly from point to point.")
            return False
        if second == "decreasing" and rows[index][1] >= rows[index - 1][1]:
            reader.problem(f"{path}[{index}]", "values must decrease strictly as the duration grows.")
            return False
    return True


def _sources(reader: _Reader, value: Any) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for index, entry in enumerate(reader.array(value, "sources", 1, 50)):
        path = f"sources[{index}]"
        source = reader.obj(entry, path, ("id", "kind", "title"), ("publisher", "revision", "date", "uri"))
        if source is None:
            continue
        ident = reader.ident(source.get("id"), f"{path}.id")
        reader.choice(source.get("kind"), f"{path}.kind", SOURCE_KINDS)
        reader.text(source.get("title"), f"{path}.title")
        for key in ("publisher", "revision", "date"):
            if key in source:
                reader.text(source[key], f"{path}.{key}")
        if "uri" in source and (not isinstance(source["uri"], str) or len(source["uri"]) > 2000
                                or not re.match(r"^https?://[^\s@]+$", source["uri"])):
            reader.problem(f"{path}.uri", "must be an http or https address without user information.")
        if ident in out:
            reader.problem(f"{path}.id", f"repeats the source ID {ident}.")
        elif ident:
            out[ident] = source
    return out


def _table(reader: _Reader, value: Any, path: str, cells: int | None) -> Table | None:
    entry = reader.obj(value, path, ("basis", "per", "endVoltagePerCell", "temperature", "durationUnit", "valueUnit",
                                     "source", "points"))
    if entry is None:
        return None
    basis = reader.choice(entry.get("basis"), f"{path}.basis", ("power", "current"))
    per = reader.choice(entry.get("per"), f"{path}.per", ("block", "cell"))
    end = reader.quantity(entry.get("endVoltagePerCell"), f"{path}.endVoltagePerCell", "voltage", sourced=False,
                          low=0, low_open=True, high=5)
    temperature = reader.quantity(entry.get("temperature"), f"{path}.temperature", "temperature", sourced=False,
                                  low=-60, high=80)
    duration_problem = unit_problem(entry.get("durationUnit"), "time")
    if duration_problem:
        reader.problem(f"{path}.durationUnit", duration_problem)
    value_problem = unit_problem(entry.get("valueUnit"), "power" if basis != "current" else "current")
    if value_problem:
        reader.problem(f"{path}.valueUnit", value_problem)
    source = reader.source_ref(entry.get("source"), f"{path}.source")
    rows = reader.points(entry.get("points"), f"{path}.points", 2, 64)
    if rows is None or not _monotonic(reader, rows, f"{path}.points", "durations", "decreasing"):
        return None
    if any(a <= 0 or b <= 0 for a, b in rows):
        reader.problem(f"{path}.points", "durations and values must be above 0.")
        return None
    if basis is None or per is None or end is None or temperature is None or source is None or cells is None \
            or duration_problem or value_problem:
        return None
    dimension = "power" if basis == "power" else "current"
    scale = cells if basis == "power" and per == "cell" else 1  # the current through a cell is the block's
    return Table(basis, end, temperature, [convert(a, entry["durationUnit"], "time") for a, _ in rows],
                 [convert(b, entry["valueUnit"], dimension) * scale for _, b in rows], source)


def _source_line(sources: dict[str, dict[str, Any]], ident: str, subject: str) -> str:
    source = sources.get(ident, {})
    revision = f", {source['revision']}" if source.get("revision") else ""
    return f"{subject}: {source.get('title', ident)}{revision} ({ident})"


def _battery(reader: _Reader, value: Any, path: str, sources: dict[str, dict[str, Any]]) -> Battery | None:
    optional = ("name", "manufacturer", "model", "ratedCapacity", "ratedHours", "ratedEnergy", "discharge",
                "averageVoltagePerCell", "temperatureFactors", "endVoltagePerCellMin", "floatVoltagePerCell",
                "maxDischargeCurrent", "maxChargeCurrent", "dischargeTemperatureMin", "dischargeTemperatureMax",
                "peukertExponent")
    entry = reader.obj(value, path, ("id", "chemistry", "cellsPerBlock", "nominalVoltage"), optional)
    if entry is None:
        return None
    ident = reader.ident(entry.get("id"), f"{path}.id")
    for key in ("name", "manufacturer", "model"):
        if key in entry:
            reader.text(entry[key], f"{path}.{key}")
    chemistry = reader.choice(entry.get("chemistry"), f"{path}.chemistry", CHEMISTRIES)
    cells = reader.integer(entry.get("cellsPerBlock"), f"{path}.cellsPerBlock", 1, 64)

    def q(key: str, dimension: str, **bounds: Any) -> float | None:
        return reader.quantity(entry[key], f"{path}.{key}", dimension, sourced=True, **bounds) if key in entry \
            else None

    voltage = q("nominalVoltage", "voltage", low=0, low_open=True)
    battery = Battery(
        id=ident or "", name=" ".join(str(entry[key]) for key in ("manufacturer", "model", "name") if key in entry)
        or (ident or ""), chemistry=chemistry or "other", cells_per_block=cells or 1, nominal_voltage=voltage or 0.0,
        rated_capacity=q("ratedCapacity", "charge", low=0, low_open=True),
        rated_hours=None if (hours := q("ratedHours", "time", low=0, low_open=True)) is None else hours / 60,
        rated_energy=q("ratedEnergy", "energy", low=0, low_open=True),
        average_voltage_per_cell=q("averageVoltagePerCell", "voltage", low=0, low_open=True),
        end_voltage_min=q("endVoltagePerCellMin", "voltage", low=0, low_open=True),
        float_voltage=q("floatVoltagePerCell", "voltage", low=0, low_open=True),
        max_discharge_current=q("maxDischargeCurrent", "current", low=0, low_open=True),
        max_charge_current=q("maxChargeCurrent", "current", low=0, low_open=True),
        discharge_temperature_min=q("dischargeTemperatureMin", "temperature", low=-80, high=100),
        discharge_temperature_max=q("dischargeTemperatureMax", "temperature", low=-80, high=100),
        peukert=q("peukertExponent", "ratio", low=1, low_open=True, high=2))
    for index, table in enumerate(reader.array(entry["discharge"], f"{path}.discharge", 0, 16)
                                  if "discharge" in entry else []):
        read = _table(reader, table, f"{path}.discharge[{index}]", cells)
        if read:
            battery.tables.append(read)
    if "temperatureFactors" in entry:
        factors = reader.obj(entry["temperatureFactors"], f"{path}.temperatureFactors",
                             ("source", "referenceTemperature", "points"))
        if factors is not None:
            reader.source_ref(factors.get("source"), f"{path}.temperatureFactors.source")
            reference = reader.quantity(factors.get("referenceTemperature"),
                                        f"{path}.temperatureFactors.referenceTemperature", "temperature", sourced=False,
                                        low=-60, high=80)
            rows = reader.points(factors.get("points"), f"{path}.temperatureFactors.points", 2, 32)
            if rows is not None and _monotonic(reader, rows, f"{path}.temperatureFactors.points", "temperatures",
                                               None):
                if any(factor <= 0 for _, factor in rows):
                    reader.problem(f"{path}.temperatureFactors.points", "factors must be above 0.")
                elif reference is not None:
                    battery.temperature_factors = (reference, rows)
    if battery.peukert is not None:
        if chemistry not in PEUKERT_CHEMISTRIES:
            reader.problem(f"{path}.peukertExponent", f"a Peukert exponent applies only to "
                           f"{' or '.join(PEUKERT_CHEMISTRIES)} batteries, not {chemistry}.")
        elif battery.rated_capacity is None or battery.rated_hours is None:
            reader.problem(f"{path}.peukertExponent", "a Peukert exponent needs ratedCapacity and ratedHours.")
    if "ratedHours" in entry and "ratedCapacity" not in entry:
        reader.problem(f"{path}.ratedHours", "applies to ratedCapacity, which is missing.")
    cited = {table.source for table in battery.tables}
    cited |= {entry[key]["source"]["id"] for key in entry if isinstance(entry[key], dict)
              and isinstance(entry[key].get("source"), dict) and str(entry[key]["source"].get("id")) in sources}
    battery.sources = [_source_line(sources, ref, f"Battery {ident}") for ref in sorted(cited)]
    return battery


def _ups(reader: _Reader, value: Any, path: str, sources: dict[str, dict[str, Any]]) -> Ups | None:
    optional = ("name", "manufacturer", "model", "ratedApparentPower", "dcNominalVoltage", "dcVoltageMin",
                "dcVoltageMax", "efficiency", "chargerCurrentMax", "maxStrings", "operatingTemperatureMin",
                "operatingTemperatureMax", "runtimes")
    entry = reader.obj(value, path, ("id", "ratedPower"), optional)
    if entry is None:
        return None
    ident = reader.ident(entry.get("id"), f"{path}.id")
    for key in ("name", "manufacturer", "model"):
        if key in entry:
            reader.text(entry[key], f"{path}.{key}")

    def q(key: str, dimension: str, **bounds: Any) -> float | None:
        return reader.quantity(entry[key], f"{path}.{key}", dimension, sourced=True, **bounds) if key in entry \
            else None

    ups = Ups(
        id=ident or "", name=" ".join(str(entry[key]) for key in ("manufacturer", "model", "name") if key in entry)
        or (ident or ""), rated_power=q("ratedPower", "power", low=0, low_open=True) or 0.0,
        rated_apparent_power=q("ratedApparentPower", "apparent-power", low=0, low_open=True),
        dc_nominal=q("dcNominalVoltage", "voltage", low=0, low_open=True),
        dc_min=q("dcVoltageMin", "voltage", low=0, low_open=True),
        dc_max=q("dcVoltageMax", "voltage", low=0, low_open=True),
        charger_current=q("chargerCurrentMax", "current", low=0, low_open=True),
        max_strings=reader.integer(entry["maxStrings"], f"{path}.maxStrings", 1, 64) if "maxStrings" in entry
        else None,
        temperature_min=q("operatingTemperatureMin", "temperature", low=-80, high=100),
        temperature_max=q("operatingTemperatureMax", "temperature", low=-80, high=100))
    cited: set[str] = set()
    if "efficiency" in entry:
        curve = reader.obj(entry["efficiency"], f"{path}.efficiency", ("source", "points"))
        if curve is not None:
            cited.add(reader.source_ref(curve.get("source"), f"{path}.efficiency.source") or "")
            rows = reader.points(curve.get("points"), f"{path}.efficiency.points", 1, 32)
            if rows is not None and _monotonic(reader, rows, f"{path}.efficiency.points", "loads", None):
                if any(load < 0 or not 0 < eta <= 100 for load, eta in rows):
                    reader.problem(f"{path}.efficiency.points", "loads must be >= 0 % and efficiencies in (0, 100] %.")
                else:
                    ups.efficiency = [(load, eta / 100) for load, eta in rows]
    for index, chart in enumerate(reader.array(entry["runtimes"], f"{path}.runtimes", 0, 8)
                                  if "runtimes" in entry else []):
        at = f"{path}.runtimes[{index}]"
        item = reader.obj(chart, at, ("battery", "blocksPerString", "strings", "loadUnit", "runtimeUnit", "source",
                                      "points"))
        if item is None:
            continue
        battery = reader.ident(item.get("battery"), f"{at}.battery")
        blocks = reader.integer(item.get("blocksPerString"), f"{at}.blocksPerString", 1, 1000)
        strings = reader.integer(item.get("strings"), f"{at}.strings", 1, 64)
        load_problem, time_problem = unit_problem(item.get("loadUnit"), "power"), unit_problem(item.get("runtimeUnit"),
                                                                                              "time")
        for key, message in (("loadUnit", load_problem), ("runtimeUnit", time_problem)):
            if message:
                reader.problem(f"{at}.{key}", message)
        cited.add(reader.source_ref(item.get("source"), f"{at}.source") or "")
        rows = reader.points(item.get("points"), f"{at}.points", 2, 64)
        if rows is None or not _monotonic(reader, rows, f"{at}.points", "loads", "decreasing"):
            continue
        if any(a <= 0 or b <= 0 for a, b in rows):
            reader.problem(f"{at}.points", "loads and runtimes must be above 0.")
            continue
        if None not in (battery, blocks, strings) and not load_problem and not time_problem:
            ups.runtimes.append(Runtime(battery or "", blocks or 1, strings or 1,
                                        [convert(a, item["loadUnit"], "power") for a, _ in rows],
                                        [convert(b, item["runtimeUnit"], "time") for _, b in rows]))
    cited |= {entry[key]["source"]["id"] for key in entry if isinstance(entry[key], dict)
              and isinstance(entry[key].get("source"), dict) and str(entry[key]["source"].get("id")) in sources}
    ups.sources = [_source_line(sources, ref, f"UPS {ident}") for ref in sorted(cited - {""})]
    return ups


def _steps(reader: _Reader, value: Any) -> tuple[list[Step], str | None, list[str]]:
    profile = reader.obj(value, "profile", ("steps",), ("supply", "shed"))
    if profile is None:
        return [], None, []
    steps: list[Step] = []
    for index, entry in enumerate(reader.array(profile.get("steps"), "profile.steps", 1, 100)):
        path = f"profile.steps[{index}]"
        step = reader.obj(entry, path, ("duration",), ("loads", "power", "apparentPower", "label"))
        if step is None:
            continue
        duration = reader.quantity(step.get("duration"), f"{path}.duration", "time", sourced=False, low=0,
                                   low_open=True)
        loads = [reader.ident(item, f"{path}.loads[{at}]") or "" for at, item in
                 enumerate(reader.array(step["loads"], f"{path}.loads", 0, 200) if "loads" in step else [])]
        if len(set(loads)) != len(loads):
            reader.problem(f"{path}.loads", "names a load twice.")
        power = reader.quantity(step["power"], f"{path}.power", "power", sourced=False, low=0) if "power" in step \
            else None
        apparent = reader.quantity(step["apparentPower"], f"{path}.apparentPower", "apparent-power", sourced=False,
                                   low=0) if "apparentPower" in step else None
        if not loads and "power" not in step:
            reader.problem(path, "needs loads, power or both.")
        label = reader.text(step["label"], f"{path}.label") if "label" in step else None
        steps.append(Step(duration or 0.0, loads, power, apparent, label or f"Step {index + 1}"))
    supply = reader.ident(profile["supply"], "profile.supply") if "supply" in profile else None
    shed = [reader.ident(item, f"profile.shed[{at}]") or "" for at, item in
            enumerate(reader.array(profile["shed"], "profile.shed", 0, 200) if "shed" in profile else [])]
    if shed and supply is None:
        reader.problem("profile.shed", "applies only with a supply.")
    return steps, supply, shed


def _conditions(reader: _Reader, value: Any) -> tuple[float, float, float, float | None]:
    entry = reader.obj(value, "conditions", ("ambientTemperature", "stateOfHealth", "designMargin"),
                       ("depthOfDischarge",)) or {}
    ambient = reader.quantity(entry.get("ambientTemperature"), "conditions.ambientTemperature", "temperature",
                              sourced=False, low=-60, high=80) if "ambientTemperature" in entry else None
    health = reader.quantity(entry.get("stateOfHealth"), "conditions.stateOfHealth", "ratio", sourced=False, low=0,
                             low_open=True, high=1) if "stateOfHealth" in entry else None
    margin = reader.quantity(entry.get("designMargin"), "conditions.designMargin", "ratio", sourced=False, low=1,
                             high=10) if "designMargin" in entry else None
    depth = reader.quantity(entry["depthOfDischarge"], "conditions.depthOfDischarge", "ratio", sourced=False, low=0,
                            low_open=True, high=1) if "depthOfDischarge" in entry else None
    return ambient or 0.0, health or 1.0, margin or 1.0, depth


def _check(data: Any) -> tuple[_Reader, dict[str, Any]]:
    """Reads the whole document; the second value holds what later stages need when there are no problems."""
    probe = data if isinstance(data, dict) else {}
    listed = probe.get("sources")
    if not isinstance(listed, list):
        listed = []
    reader = _Reader({entry["id"] for entry in listed if isinstance(entry, dict) and isinstance(entry.get("id"), str)})
    top = reader.obj(data, "$", ("kind", "format", "id", "sources", "profile", "requiredAutonomy", "conditions",
                                 "ups"), ("title", "electricalModel", "batteries", "systems", "candidates"))
    if top is None:
        return reader, {}
    if top.get("kind") != "vera-ups-project":
        reader.problem("kind", "must be vera-ups-project.")
    if top.get("format") != 1 or isinstance(top.get("format"), bool):
        reader.problem("format", "must be 1.")
    out: dict[str, Any] = {"id": reader.ident(top.get("id"), "id") or "", "title": ""}
    if "title" in top:
        out["title"] = reader.text(top["title"], "title") or ""
    if "electricalModel" in top:
        reader.text(top["electricalModel"], "electricalModel", 1024)
    out["sources"] = _sources(reader, top.get("sources"))
    out["steps"], out["supply"], out["shed"] = _steps(reader, top.get("profile"))
    out["required"] = reader.quantity(top.get("requiredAutonomy"), "requiredAutonomy", "time", sourced=False, low=0,
                                      low_open=True) or 0.0
    out["conditions"] = _conditions(reader, top.get("conditions"))
    batteries: dict[str, Battery] = {}
    for index, entry in enumerate(reader.array(top["batteries"], "batteries", 0, 50) if "batteries" in top else []):
        battery = _battery(reader, entry, f"batteries[{index}]", out["sources"])
        if battery and battery.id in batteries:
            reader.problem(f"batteries[{index}].id", f"repeats the battery ID {battery.id}.")
        elif battery and battery.id:
            batteries[battery.id] = battery
    units: dict[str, Ups] = {}
    for index, entry in enumerate(reader.array(top.get("ups"), "ups", 1, 20)):
        ups = _ups(reader, entry, f"ups[{index}]", out["sources"])
        if ups and (ups.id in units or ups.id in batteries):
            reader.problem(f"ups[{index}].id", f"repeats the ID {ups.id}.")
        elif ups and ups.id:
            units[ups.id] = ups
    systems: dict[str, System] = {}
    for index, entry in enumerate(reader.array(top["systems"], "systems", 0, 20) if "systems" in top else []):
        path = f"systems[{index}]"
        item = reader.obj(entry, path, ("id", "ups", "battery", "blocksPerString", "strings"))
        if item is None:
            continue
        system = System(reader.ident(item.get("id"), f"{path}.id") or "", str(item.get("ups")), str(item.get("battery")),
                        reader.integer(item.get("blocksPerString"), f"{path}.blocksPerString", 1, 1000) or 1,
                        reader.integer(item.get("strings"), f"{path}.strings", 1, 64) or 1)
        if system.ups not in units:
            reader.problem(f"{path}.ups", "must name an entry of ups.")
        if system.battery not in batteries:
            reader.problem(f"{path}.battery", "must name an entry of batteries.")
        if system.id in systems:
            reader.problem(f"{path}.id", f"repeats the system ID {system.id}.")
        elif system.id:
            systems[system.id] = system
    out["candidates"] = None
    if "candidates" in top:
        item = reader.obj(top["candidates"], "candidates", ("ups", "maxStrings"), ("batteries", "catalog"))
        if item is not None:
            if not isinstance(item.get("ups"), str) or item["ups"] not in units:
                reader.problem("candidates.ups", "must name an entry of ups.")
            listed = [entry for entry in reader.array(item["batteries"], "candidates.batteries", 0, 50)]\
                if "batteries" in item else list(batteries)
            for at, ident in enumerate(listed):
                if not isinstance(ident, str) or ident not in batteries:
                    reader.problem(f"candidates.batteries[{at}]", "must name an entry of batteries.")
            catalog = reader.ident(item["catalog"], "candidates.catalog") if "catalog" in item else None
            out["candidates"] = {"ups": item.get("ups"), "batteries": listed, "catalog": catalog,
                                 "maxStrings": reader.integer(item.get("maxStrings"), "candidates.maxStrings", 1, 64)}
    out["batteries"], out["ups"], out["systems"] = batteries, units, systems
    out["model"] = top.get("electricalModel")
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
        raise Refused(f"--project {raw[:120]} is not a valid sizing project ({len(reader.problems)} problem"
                      f"{'s' if len(reader.problems) != 1 else ''}).", problems=reader.problems)
    ambient, health, margin, depth = out["conditions"]
    return Project(
        path=relative(cwd, path), absolute=path, sha256=hashlib.sha256(data).hexdigest(), id=out["id"],
        title=out["title"], model_path=out["model"], sources=out["sources"], steps=out["steps"], supply=out["supply"],
        shed=out["shed"], required=out["required"], ambient=ambient, state_of_health=health, design_margin=margin,
        depth_of_discharge=depth, batteries=out["batteries"], ups=out["ups"], systems=out["systems"],
        candidates=out["candidates"])
