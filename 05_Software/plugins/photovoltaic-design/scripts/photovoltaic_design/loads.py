"""Loads of the electrical model (spec REQ-DATA-06c0bd54) with the daily profiles of the PV project. The model is
only read; each object the run reads is copied into the result's inputs so that a later change makes it stale."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from .errors import Refused
from .project import Project
from .workspace import PathRefused, regular_file, relative

DEFAULT_MODEL = "electrical-automation-model.json"
MAX_MODEL = 8 * 1024 * 1024
POWER = {"W": 1.0, "kW": 1000.0, "MW": 1_000_000.0}
RATIO = {"1": 1.0, "%": 0.01}


@dataclass
class Model:
    path: str
    sha256: str
    objects: dict[str, dict[str, Any]]


@dataclass
class Load:
    id: str
    snapshot: dict[str, Any]
    watts: float | None  # None: unknown, the load is not evaluated
    note: str
    assumption: str | None = None


def read_model(project: Project, cwd: Path, spelled: Path) -> Model:
    raw = project.data.get("electricalModel", DEFAULT_MODEL)
    try:
        path = regular_file(cwd, raw, "electricalModel", spelled)
    except PathRefused as error:
        raise Refused(str(error), path="electricalModel") from error
    data = path.read_bytes()
    if len(data) > MAX_MODEL:
        raise Refused("The electrical model is larger than 8 MiB.", path="electricalModel")
    try:
        doc = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise Refused(f"The electrical model {raw[:120]} is not UTF-8 JSON.", path="electricalModel") from error
    if not isinstance(doc, dict) or doc.get("kind") != "vera-electrical-model" or doc.get("format") != 1 \
            or not isinstance(doc.get("objects"), list):
        raise Refused(f"{raw[:120]} is not a format 1 VERA electrical model.", path="electricalModel")
    objects = {entry["id"]: entry for entry in doc["objects"] if isinstance(entry, dict) and "id" in entry}
    return Model(relative(cwd, path), hashlib.sha256(data).hexdigest(), objects)


def _quantity(entity: dict[str, Any], name: str, units: dict[str, float]) -> tuple[bool, float | None]:
    """(present, value in base units or None when unknown)."""
    quantity = (entity.get("properties") or {}).get(name)
    if not isinstance(quantity, dict):
        return False, None
    value, unit = quantity.get("value"), quantity.get("unit")
    if value is None or unit not in units or isinstance(value, bool) or not isinstance(value, (int, float)):
        return True, None
    return True, float(value) * units[unit]


def resolve(project: Project, model: Model) -> list[Load]:
    loads: list[Load] = []
    for index, entry in enumerate(project.data.get("loads", [])):
        ident = entry["object"]
        entity = model.objects.get(ident)
        if entity is None:
            raise Refused(f"loads[{index}].object {ident} is not an object of the electrical model.",
                          path=f"loads[{index}].object")
        if entity.get("type") not in ("load", "motor"):
            raise Refused(f"loads[{index}].object {ident} is a {entity.get('type')}, not a load or motor.",
                          path=f"loads[{index}].object")
        assumption = None
        has_active, active = _quantity(entity, "activePower", POWER)
        if has_active:
            watts, source = active, "activePower"
        else:
            _, watts = _quantity(entity, "ratedPower", POWER)
            source = "ratedPower"
            if entity["type"] == "motor" and watts is not None:
                _, efficiency = _quantity(entity, "efficiency", RATIO)
                if efficiency:
                    watts, source = watts / efficiency, "ratedPower / efficiency"
                else:
                    assumption = f"{ident}: the motor's rated (shaft) power is taken as its electrical demand."
        has_factor, factor = _quantity(entity, "demandFactor", RATIO)
        if has_factor and factor is None:
            watts = None
        note = source if not has_factor else f"{source} x demandFactor"
        if watts is not None and has_factor and factor is not None:
            watts *= factor
        if watts is None:
            note = f"Load {ident}: power unknown ({note} has no value); not evaluated."
        loads.append(Load(ident, entity, watts, note, assumption))
    return loads


def profile_watts(project: Project, loads: list[Load], centers: pd.DatetimeIndex) -> dict[str, np.ndarray]:
    """Per evaluated load: its demand per interval from the profile of the site's local hour and weekday."""
    local = centers.tz_convert(project.data["site"]["timeZone"])
    hours = local.hour.to_numpy()
    weekday = local.weekday.to_numpy() < 5
    out: dict[str, np.ndarray] = {}
    for entry, load in zip(project.data.get("loads", []), loads):
        if load.watts is None:
            continue
        profile = entry["profile"]
        if isinstance(profile, dict):
            fractions = np.where(weekday, np.asarray(profile["weekday"], dtype=float)[hours],
                                 np.asarray(profile["weekend"], dtype=float)[hours])
        else:
            fractions = np.asarray(profile, dtype=float)[hours]
        out[load.id] = load.watts * fractions
    return out
