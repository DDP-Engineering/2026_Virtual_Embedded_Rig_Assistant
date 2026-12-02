"""The PV project file, format 1 (spec REQ-DATA-0bd14a9e "PV project file"), read strictly: an unknown key, a wrong
type or a value out of range is a problem; at most 20 problems are reported with their JSON paths."""

from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from .errors import Refused
from .workspace import PathRefused, regular_file, relative

ID = re.compile(r"^[a-z][a-z0-9]*(-[a-z0-9]+)+$")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
MAX_BYTES = 1024 * 1024
MAX_PROBLEMS = 20
MOUNTINGS = ("open_rack_glass_glass", "close_mount_glass_glass", "open_rack_glass_polymer",
             "insulated_back_glass_polymer")
LOSSES = ("soiling", "shading", "snow", "mismatch", "wiring", "connections", "lid", "nameplate", "age",
          "availability")
FORMATS = ("epw", "pvgis-tmy", "csv")
LABELS = ("start", "center", "end")


@dataclass
class Project:
    path: str  # workbench-relative, as a result names it
    absolute: Path
    sha256: str
    data: dict[str, Any]

    @property
    def id(self) -> str:
        return self.data["id"]

    def module(self, ident: str) -> dict[str, Any]:
        return next(module for module in self.data["modules"] if module["id"] == ident)

    def inverter(self, ident: str) -> dict[str, Any]:
        return next(inverter for inverter in self.data["inverters"] if inverter["id"] == ident)


class _Check:
    def __init__(self) -> None:
        self.problems: list[dict[str, str]] = []

    def add(self, path: str, message: str) -> None:
        if len(self.problems) < MAX_PROBLEMS:
            self.problems.append({"path": path or "(document)", "message": message})

    def object(self, value: Any, path: str, required: tuple[str, ...], optional: tuple[str, ...] = ()) -> bool:
        if not isinstance(value, dict):
            self.add(path, "must be an object")
            return False
        for key in value:
            if key not in required and key not in optional:
                self.add(_join(path, key), "is not a known key")
        for key in required:
            if key not in value:
                self.add(_join(path, key), "is required")
        return True

    def number(self, obj: dict[str, Any], key: str, path: str, low: float, high: float, *, nullable: bool = False,
               above: bool = False, integer: bool = False) -> None:
        if key not in obj:
            return
        value, at = obj[key], _join(path, key)
        if value is None and nullable:
            return
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            self.add(at, "must be a number" + (" or null" if nullable else ""))
        elif integer and int(value) != value:
            self.add(at, "must be a whole number")
        elif value < low or value > high or (above and value <= low):
            self.add(at, f"must be above {low:g} and at most {high:g}" if above else f"must lie from {low:g} to {high:g}")

    def text(self, obj: dict[str, Any], key: str, path: str) -> None:
        if key not in obj:
            return
        value = obj[key]
        if not isinstance(value, str) or not 1 <= len(value) <= 200 or CONTROL.search(value):
            self.add(_join(path, key), "must be a text of 1 to 200 characters without control characters")

    def ident(self, obj: dict[str, Any], key: str, path: str) -> None:
        if key in obj and (not isinstance(obj[key], str) or len(obj[key]) > 64 or not ID.match(obj[key])):
            self.add(_join(path, key), "must be an ID of lowercase words joined by '-' (at least two words)")

    def choice(self, obj: dict[str, Any], key: str, path: str, options: tuple[str, ...]) -> None:
        if key in obj and obj[key] not in options:
            self.add(_join(path, key), "must be one of " + ", ".join(options))

    def array(self, obj: dict[str, Any], key: str, path: str, low: int, high: int) -> list[Any]:
        value = obj.get(key)
        if key not in obj:
            return []
        if not isinstance(value, list) or not low <= len(value) <= high:
            self.add(_join(path, key), f"must be a list of {low} to {high} entries")
            return []
        return value


def _join(path: str, key: str) -> str:
    return f"{path}.{key}" if path else key


def check(doc: Any) -> list[dict[str, str]]:
    """Every problem of a project document (at most 20), in document order."""
    c = _Check()
    if not c.object(doc, "", ("kind", "format", "id", "name", "site", "weather", "modules", "inverters", "arrays"),
                    ("design", "method", "losses", "electricalModel", "loads")):
        return c.problems
    if doc.get("kind") != "vera-pv-project":
        c.add("kind", "must be vera-pv-project")
    if doc.get("format") != 1 or isinstance(doc.get("format"), bool):
        c.add("format", "must be 1")
    c.ident(doc, "id", "")
    c.text(doc, "name", "")
    site = doc.get("site")
    if "site" in doc and c.object(site, "site", ("latitude", "longitude", "timeZone"), ("altitude",)):
        c.number(site, "latitude", "site", -90, 90)
        c.number(site, "longitude", "site", -180, 180)
        c.number(site, "altitude", "site", -500, 9000)
        zone = site.get("timeZone")
        if "timeZone" in site and not _zone(zone):
            c.add("site.timeZone", "must be an IANA time zone name such as Europe/Bucharest")
    weather = doc.get("weather")
    if "weather" in doc and c.object(weather, "weather", ("path", "format"), ("label", "scenario")):
        if not isinstance(weather.get("path"), str) or not weather.get("path"):
            c.add("weather.path", "must be a workbench path")
        c.choice(weather, "format", "weather", FORMATS)
        c.choice(weather, "label", "weather", LABELS)
        c.text(weather, "scenario", "weather")
        if weather.get("format") == "epw" and weather.get("label", "start") != "start":
            c.add("weather.label", "must be start for EPW: pvlib stamps each EPW hour at its beginning")
        if weather.get("format") in ("pvgis-tmy", "csv") and "label" not in weather:
            c.add("weather.label", "is required for pvgis-tmy and csv: say whether a time stamp is the start, "
                                   "center or end of its interval")
    design = doc.get("design")
    if "design" in doc and c.object(design, "design", (), ("minimumTemperature", "albedo")):
        c.number(design, "minimumTemperature", "design", -60, 40)
        c.number(design, "albedo", "design", 0, 1)
    method = doc.get("method")
    if "method" in doc and c.object(method, "method", (), ("transposition", "iam")):
        c.choice(method, "transposition", "method", ("perez", "haydavies", "isotropic"))
        c.choice(method, "iam", "method", ("ashrae", "none"))
    losses = doc.get("losses")
    if "losses" in doc and c.object(losses, "losses", (), LOSSES):
        for key in LOSSES:
            c.number(losses, key, "losses", 0, 50)
    seen: set[str] = set()

    def unique(entry: dict[str, Any], path: str) -> None:
        ident = entry.get("id")
        if isinstance(ident, str):
            if ident in seen:
                c.add(_join(path, "id"), f"repeats the ID {ident}")
            seen.add(ident)

    if isinstance(doc.get("id"), str):
        seen.add(doc["id"])
    module_ids: set[str] = set()
    for index, module in enumerate(c.array(doc, "modules", "", 1, 20)):
        path = f"modules[{index}]"
        if not c.object(module, path, ("id", "name", "source", "pmax", "voc", "isc", "vmp", "imp", "gammaPmax"),
                        ("betaVoc", "alphaIsc")):
            continue
        c.ident(module, "id", path)
        unique(module, path)
        module_ids.add(module.get("id"))
        c.text(module, "name", path)
        c.text(module, "source", path)
        for key, high in (("pmax", 2000), ("voc", 200), ("isc", 50), ("vmp", 200), ("imp", 50)):
            c.number(module, key, path, 0, high, above=True)
        c.number(module, "gammaPmax", path, -2, 0)
        c.number(module, "betaVoc", path, -2, 0, nullable=True)
        c.number(module, "alphaIsc", path, 0, 1, nullable=True)
        if _numbers(module, "vmp", "voc") and module["vmp"] >= module["voc"]:
            c.add(_join(path, "vmp"), "must be below voc")
        if _numbers(module, "imp", "isc") and module["imp"] > module["isc"]:
            c.add(_join(path, "imp"), "must not exceed isc")
    inverters: dict[str, int] = {}
    for index, inverter in enumerate(c.array(doc, "inverters", "", 1, 20)):
        path = f"inverters[{index}]"
        if not c.object(inverter, path, ("id", "name", "source", "acPower", "efficiency"),
                        ("maxDcVoltage", "mpptMin", "mpptMax", "maxDcCurrent", "inputs")):
            continue
        c.ident(inverter, "id", path)
        unique(inverter, path)
        c.text(inverter, "name", path)
        c.text(inverter, "source", path)
        c.number(inverter, "acPower", path, 0, 10_000_000, above=True)
        c.number(inverter, "efficiency", path, 50, 100)
        for key in ("maxDcVoltage", "mpptMin", "mpptMax"):
            c.number(inverter, key, path, 0, 2000, above=True, nullable=True)
        c.number(inverter, "maxDcCurrent", path, 0, 10000, above=True, nullable=True)
        c.number(inverter, "inputs", path, 1, 12, integer=True)
        if _numbers(inverter, "mpptMin", "mpptMax") and inverter["mpptMin"] >= inverter["mpptMax"]:
            c.add(_join(path, "mpptMax"), "must be above mpptMin")
        if isinstance(inverter.get("id"), str):
            inputs = inverter.get("inputs", 1)
            inverters[inverter["id"]] = inputs if isinstance(inputs, int) and not isinstance(inputs, bool) else 1
    for index, array in enumerate(c.array(doc, "arrays", "", 1, 50)):
        path = f"arrays[{index}]"
        if not c.object(array, path, ("id", "name", "module", "inverter", "modulesPerString", "strings", "tilt",
                                      "azimuth", "mounting"), ("input",)):
            continue
        c.ident(array, "id", path)
        unique(array, path)
        c.text(array, "name", path)
        if "module" in array and array["module"] not in module_ids:
            c.add(_join(path, "module"), "must name a module of the project")
        if "inverter" in array and array["inverter"] not in inverters:
            c.add(_join(path, "inverter"), "must name an inverter of the project")
        c.number(array, "modulesPerString", path, 1, 100, integer=True)
        c.number(array, "strings", path, 1, 500, integer=True)
        c.number(array, "tilt", path, 0, 90)
        c.number(array, "azimuth", path, 0, 360)
        c.choice(array, "mounting", path, MOUNTINGS)
        c.number(array, "input", path, 1, inverters.get(array.get("inverter"), 1), integer=True)
    if "electricalModel" in doc and (not isinstance(doc["electricalModel"], str) or not doc["electricalModel"]):
        c.add("electricalModel", "must be a workbench path")
    named: set[str] = set()
    for index, load in enumerate(c.array(doc, "loads", "", 0, 200)):
        path = f"loads[{index}]"
        if not c.object(load, path, ("object", "profile")):
            continue
        c.ident(load, "object", path)
        if load.get("object") in named:
            c.add(_join(path, "object"), "names a model object a second time")
        named.add(load.get("object"))
        profile = load.get("profile")
        if isinstance(profile, dict):
            if c.object(profile, _join(path, "profile"), ("weekday", "weekend")):
                for key in ("weekday", "weekend"):
                    if key in profile:
                        _hours(c, profile[key], _join(_join(path, "profile"), key))
        elif "profile" in load:
            _hours(c, profile, _join(path, "profile"))
    return c.problems


def _hours(c: _Check, value: Any, path: str) -> None:
    if (not isinstance(value, list) or len(value) != 24 or any(
            isinstance(item, bool) or not isinstance(item, (int, float)) or not 0 <= item <= 1 for item in value)):
        c.add(path, "must be 24 fractions from 0 to 1, one per local hour")


def _numbers(obj: dict[str, Any], *keys: str) -> bool:
    return all(isinstance(obj.get(key), (int, float)) and not isinstance(obj.get(key), bool) for key in keys)


def _zone(name: Any) -> bool:
    if not isinstance(name, str) or not name or name not in available_timezones():
        return False
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return False
    return True


def load(cwd: Path, spelled: Path, raw: str, option: str = "--project") -> Project:
    """Reads and checks a project file; refuses an unreadable or invalid one with its problems."""
    try:
        path = regular_file(cwd, raw, option, spelled)
    except PathRefused as error:
        raise Refused(str(error)) from error
    data = path.read_bytes()
    if len(data) > MAX_BYTES:
        raise Refused(f"{option} '{raw[:120]}' is larger than 1 MiB.")
    try:
        doc = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise Refused(f"{option} '{raw[:120]}' is not UTF-8 JSON: {error}.") from error
    problems = check(doc)
    if problems:
        first = problems[0]
        raise Refused(f"Invalid PV project {raw[:120]}: {first['path']} {first['message']}.", problems)
    return Project(relative(cwd, path), path, hashlib.sha256(data).hexdigest(), doc)
