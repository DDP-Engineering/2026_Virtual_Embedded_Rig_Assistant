"""Battery items of an industrial catalog (spec REQ-DATA-d7e27def; mapping in REQ-DATA-1f9962ef "size-candidates").
Only items whose family category is `battery` are read; a capacitor bank or any other category is never a candidate.
VERA's catalog check validates the file; this reader takes what it needs and reports what it set aside."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass, field
from itertools import pairwise
from pathlib import Path
from typing import Any

from .errors import Refused
from .project import CHEMISTRIES, ID, Battery, Table
from .units import DIMENSIONS, convert, number
from .workspace import PathRefused, regular_file, relative

FOLDER = "electrical-automation-catalogs"
MAX_CATALOG = 32 * 1024 * 1024
# name: (dimension, lowest, lowest excluded, highest) - the bounds of the project reader.
SCALARS: dict[str, tuple[str, float, bool, float | None]] = {
    "nominalVoltage": ("voltage", 0, True, None), "ratedEnergy": ("energy", 0, True, None),
    "averageVoltagePerCell": ("voltage", 0, True, 5), "endVoltagePerCellMin": ("voltage", 0, True, 5),
    "floatVoltagePerCell": ("voltage", 0, True, 5), "maxDischargeCurrent": ("current", 0, True, None),
    "maxChargeCurrent": ("current", 0, True, None), "dischargeTemperatureMin": ("temperature", -80, False, 100),
    "dischargeTemperatureMax": ("temperature", -80, False, 100), "peukertExponent": ("ratio", 1, True, 2),
    "cellsPerBlock": ("ratio", 1, False, 64),
}
# Spellings VERA's catalog reader accepts with a warning (core units.ts unitWords), for the dimensions read here.
SPELLINGS = {"degc": "°C", "°c": "°C", "ºc": "°C", "celsius": "°C", "kelvin": "K", "volt": "V", "volts": "V",
             "amp": "A", "amps": "A", "ampere": "A", "amperes": "A", "watt": "W", "watts": "W", "minute": "min",
             "minutes": "min", "hour": "h", "hours": "h", "sec": "s", "secs": "s", "second": "s", "seconds": "s",
             "percent": "%", "pct": "%", "pu": "1", "-": "1", "": "1", "ah": "Ah", "mah": "mAh", "wh": "Wh",
             "kwh": "kWh"}


@dataclass
class Catalog:
    id: str
    version: str
    path: str
    sha256: str
    batteries: list[Battery] = field(default_factory=list)
    messages: list[str] = field(default_factory=list)


def _key(text: str) -> str:
    return re.sub(r"[\s_\-./]+", "", text.casefold()).removesuffix("s")


def _unit(unit: Any, dimension: str) -> str | None:
    if not isinstance(unit, str):
        return None
    if unit in DIMENSIONS[dimension]:
        return unit
    spelled = SPELLINGS.get(unit.replace(" ", "").casefold())
    return spelled if spelled in DIMENSIONS[dimension] else None


def _value(parameter: Any, dimension: str, low: float | None = None, low_open: bool = False,
           high: float | None = None) -> float | None:
    """The value in the engine unit when it is a finite number in a unit of the dimension and within the bounds."""
    if not isinstance(parameter, dict):
        return None
    value, unit = number(parameter.get("value")), _unit(parameter.get("unit"), dimension)
    if value is None or unit is None:
        return None
    result = convert(value, unit, dimension)
    if low is not None and (result <= low if low_open else result < low):
        return None
    if high is not None and result > high:
        return None
    return result


def _condition(parameter: dict[str, Any], name: str, dimension: str, **bounds: Any) -> float | None:
    conditions = parameter.get("conditions")
    return _value(conditions.get(name), dimension, **bounds) if isinstance(conditions, dict) else None


def _source(parameter: dict[str, Any]) -> str | None:
    source = parameter.get("source")
    ident = source.get("id") if isinstance(source, dict) else None
    return ident if isinstance(ident, str) else None


def _battery(item: dict[str, Any], sources: dict[str, str], catalog_id: str, messages: list[str]) -> Battery | None:
    ident, code = item["id"], str(item.get("orderCode"))[:64]
    raw = item.get("parameters")
    used: dict[str, list[dict[str, Any]]] = {}
    unsourced = 0
    for entry in raw if isinstance(raw, list) else []:
        if isinstance(entry, dict) and _source(entry) not in sources:
            unsourced += 1  # VERA's catalog reader discards a parameter without a known source
            continue
        # A missing status reads as extracted, as in VERA's catalog reader.
        if isinstance(entry, dict) and isinstance(entry.get("name"), str) and number(entry.get("value")) is not None \
                and entry.get("status", "extracted") in ("confirmed", "extracted"):
            used.setdefault(entry["name"], []).append(entry)
    scalars: dict[str, float] = {}
    extracted: list[str] = []
    cited: set[str] = set()
    set_aside: list[str] = [f"{unsourced} parameter(s) without a source of the catalog"] if unsourced else []

    def take(entry: dict[str, Any], label: str) -> None:
        if (source := _source(entry)) is not None:
            cited.add(source)
        if entry.get("status", "extracted") == "extracted" and label not in extracted:
            extracted.append(label)

    for name, (dimension, low, low_open, high) in SCALARS.items():
        entries = used.get(name, [])
        for entry in entries:
            value = _value(entry, dimension, low, low_open, high)
            if value is not None:
                scalars[name] = value
                take(entry, name)
                break
        else:
            if entries:
                set_aside.append(name)
    attributes = item.get("attributes")
    if not isinstance(attributes, dict):
        attributes = {}
    cells = scalars.get("cellsPerBlock") or number(_number_text(attributes.get("cellsPerBlock")))
    voltage = scalars.get("nominalVoltage")
    if voltage is None:
        messages.append(f"Catalog item {ident} ({code}) has no usable nominalVoltage; not a candidate.")
        return None
    if cells is None or not 1 <= cells <= 64 or cells != int(cells):
        messages.append(f"Catalog item {ident} ({code}) states no whole cellsPerBlock from 1 to 64; not a candidate.")
        return None
    chemistry = str(attributes.get("chemistry", "other"))
    battery = Battery(id=ident, name=code, chemistry=chemistry if chemistry in CHEMISTRIES else "other",
                      cells_per_block=int(cells), nominal_voltage=voltage, origin="catalog")
    for name, attribute in (("averageVoltagePerCell", "average_voltage_per_cell"),
                            ("endVoltagePerCellMin", "end_voltage_min"), ("floatVoltagePerCell", "float_voltage"),
                            ("maxDischargeCurrent", "max_discharge_current"),
                            ("maxChargeCurrent", "max_charge_current"),
                            ("dischargeTemperatureMin", "discharge_temperature_min"),
                            ("dischargeTemperatureMax", "discharge_temperature_max"), ("ratedEnergy", "rated_energy")):
        if name in scalars:
            setattr(battery, attribute, scalars[name])
    for entry in used.get("ratedCapacity", []):
        capacity = _value(entry, "charge", 0, True)
        if capacity is not None:
            hours = _condition(entry, "duration", "time", low=0, low_open=True)
            battery.rated_capacity = capacity
            battery.rated_hours = hours / 60 if hours is not None else None
            take(entry, "ratedCapacity")
            break
    if "peukertExponent" in scalars:
        if battery.chemistry in ("lead-acid", "nickel-cadmium") and battery.rated_capacity is not None \
                and battery.rated_hours is not None:
            battery.peukert = scalars["peukertExponent"]
        else:
            set_aside.append("peukertExponent (needs a lead-acid or nickel-cadmium chemistry, ratedCapacity and its "
                             "duration)")
    for name, basis, dimension in (("dischargePower", "power", "power"), ("dischargeCurrent", "current", "current")):
        groups: dict[tuple[float, float], list[tuple[float, float, dict[str, Any]]]] = {}
        unusable = 0
        for entry in used.get(name, []):
            value = _value(entry, dimension, 0, True)
            duration = _condition(entry, "duration", "time", low=0, low_open=True)
            end = _condition(entry, "endVoltagePerCell", "voltage", low=0, low_open=True, high=5)
            temperature = _condition(entry, "temperature", "temperature", low=-60, high=80)
            if value is None or duration is None or end is None or temperature is None:
                unusable += 1
                continue
            groups.setdefault((end, temperature), []).append((duration, value, entry))
        if unusable:
            set_aside.append(f"{unusable} {name} value(s) without a positive value, duration, endVoltagePerCell and "
                             "temperature")
        for (end, temperature), rows in sorted(groups.items()):
            rows.sort(key=lambda row: row[0])
            if len(rows) < 2 or any(b[0] <= a[0] or b[1] >= a[1] for a, b in pairwise(rows)):
                set_aside.append(f"the {name} table at {end:g} V/cell and {temperature:g} °C (it needs 2 or more "
                                 "points falling as the duration grows)")
                continue
            for row in rows:
                take(row[2], f"{name} {end:g} V/cell")
            battery.tables.append(Table(basis, end, temperature, [row[0] for row in rows], [row[1] for row in rows],
                                        _source(rows[0][2]) or ""))
    factors: dict[float, list[tuple[float, float, dict[str, Any]]]] = {}
    for entry in used.get("capacityFactor", []):
        value = _value(entry, "ratio", 0, True)
        temperature = _condition(entry, "temperature", "temperature", low=-60, high=80)
        reference = _condition(entry, "referenceTemperature", "temperature", low=-60, high=80)
        if value is not None and temperature is not None and reference is not None:
            factors.setdefault(reference, []).append((temperature, value, entry))
    for reference, rows in factors.items():
        rows.sort(key=lambda row: row[0])
        if len(rows) >= 2 and all(b[0] > a[0] for a, b in pairwise(rows)):
            battery.temperature_factors = (reference, [(row[0], row[1]) for row in rows])
            for row in rows:
                take(row[2], "capacityFactor")
            break
    if set_aside:
        messages.append(f"Catalog item {ident} ({code}): set aside {'; '.join(set_aside)}.")
    battery.extracted = extracted
    battery.sources = [f"Battery {ident} ({code}): {sources.get(ref, ref)} (catalog {catalog_id}, {ref})"
                       for ref in sorted(cited)]
    return battery


def _number_text(value: Any) -> Any:
    if isinstance(value, str):
        match = re.match(r"^\s*(\d+)\s*$", value)
        return int(match.group(1)) if match else None
    return value


def _list(doc: dict[str, Any], key: str) -> list[dict[str, Any]]:
    value = doc.get(key)
    return [entry for entry in value if isinstance(entry, dict)] if isinstance(value, list) else []


def load(cwd: Path, spelled: Path, ident: str) -> Catalog:
    if not isinstance(ident, str) or not ID.match(ident):
        raise Refused(f"The catalog ID {str(ident)[:64]!r} is not an electrical ID such as cat-batteries.")
    raw = f"{FOLDER}/{ident}.json"
    try:
        path = regular_file(cwd, raw, "--catalog", spelled)
    except PathRefused as error:
        raise Refused(f"The catalog {ident} is not available: {error}") from error
    data = path.read_bytes()
    if len(data) > MAX_CATALOG:
        raise Refused(f"The catalog {raw} is larger than 32 MiB.")
    try:
        doc = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise Refused(f"The catalog {raw} is not UTF-8 JSON.") from error
    if not isinstance(doc, dict) or doc.get("kind") != "vera-industrial-catalog" or doc.get("format") != 1:
        raise Refused(f"{raw} is not a format 1 VERA industrial catalog.")
    sources = {entry["id"]: str(entry.get("title", entry["id"]))[:200] for entry in _list(doc, "sources")
               if isinstance(entry.get("id"), str)}
    families = {entry["id"] for entry in _list(doc, "families") if isinstance(entry.get("id"), str)
                and isinstance(entry.get("category"), str) and _key(entry["category"]) == "battery"}
    catalog = Catalog(ident if not isinstance(doc.get("id"), str) else doc["id"][:64], str(doc.get("version", ""))[:64],
                      relative(cwd, path), hashlib.sha256(data).hexdigest())
    for item in _list(doc, "items"):
        if isinstance(item.get("family"), str) and item["family"] in families and isinstance(item.get("id"), str) \
                and ID.match(item["id"]):
            battery = _battery(item, sources, catalog.id, catalog.messages)
            if battery:
                catalog.batteries.append(battery)
    return catalog
