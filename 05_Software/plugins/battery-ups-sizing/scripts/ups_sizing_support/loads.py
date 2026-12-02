"""Loads of the electrical model (spec REQ-DATA-06c0bd54) and their reconciliation with the UPS supply (spec
REQ-DATA-1f9962ef "Model loads and reconciliation"). The model is only read; every load, the supply and each `feeds`
relation followed is copied into the result's inputs so that a later change makes the result stale."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .errors import Refused
from .project import Project
from .units import DIMENSIONS, number
from .workspace import PathRefused, regular_file, relative

DEFAULT_MODEL = "electrical-automation-model.json"
MAX_MODEL = 8 * 1024 * 1024
MAX_INPUTS = 1000  # electricalLimits.resultInputs


@dataclass
class Model:
    path: str
    sha256: str
    objects: dict[str, dict[str, Any]]
    relations: list[dict[str, Any]]


@dataclass
class Load:
    id: str
    watts: float | None  # None: unknown
    va: float | None
    note: str
    assumption: str | None = None


@dataclass
class Reading:
    model: Model | None
    loads: dict[str, Load] = field(default_factory=dict)
    inputs: list[dict[str, Any]] = field(default_factory=list)
    messages: list[str] = field(default_factory=list)  # reconciliation findings: each makes the run incomplete
    assumptions: list[str] = field(default_factory=list)


def read_model(project: Project, cwd: Path, spelled: Path) -> Model:
    raw = project.model_path or DEFAULT_MODEL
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
            or not isinstance(doc.get("objects"), list) or not isinstance(doc.get("relations", []), list):
        raise Refused(f"{raw[:120]} is not a format 1 VERA electrical model.", path="electricalModel")
    objects = {entry["id"]: entry for entry in doc["objects"] if isinstance(entry, dict) and "id" in entry}
    relations = [entry for entry in doc.get("relations", []) if isinstance(entry, dict)]
    return Model(relative(cwd, path), hashlib.sha256(data).hexdigest(), objects, relations)


def _quantity(entity: dict[str, Any], name: str, dimension: str) -> tuple[bool, float | None]:
    """(present, value in the engine unit or None when unknown)."""
    quantity = (entity.get("properties") or {}).get(name)
    if not isinstance(quantity, dict):
        return False, None
    value, unit = number(quantity.get("value")), quantity.get("unit")
    if value is None or unit not in DIMENSIONS[dimension]:
        return True, None
    return True, value * DIMENSIONS[dimension][unit]


def _load(ident: str, entity: dict[str, Any]) -> Load:
    assumption = None
    has_active, active = _quantity(entity, "activePower", "power")
    if has_active:
        watts, basis = active, "activePower"
    else:
        _, watts = _quantity(entity, "ratedPower", "power")
        basis = "ratedPower"
        if entity["type"] == "motor" and watts is not None:
            _, efficiency = _quantity(entity, "efficiency", "ratio")
            if efficiency:
                watts, basis = watts / efficiency, "ratedPower / efficiency"
            else:
                assumption = f"{ident}: the motor's rated (shaft) power is taken as its electrical demand."
    has_factor, factor = _quantity(entity, "demandFactor", "ratio")
    if has_factor:
        watts = None if factor is None or watts is None else watts * factor
        basis += " x demandFactor"
    has_va, va = _quantity(entity, "apparentPower", "apparent-power")
    if not has_va and watts is not None:
        _, power_factor = _quantity(entity, "powerFactor", "ratio")
        va = watts / power_factor if power_factor else None
    if watts is None:
        return Load(ident, None, None, f"Load {ident}: power unknown ({basis} has no value); not evaluated.",
                    assumption)
    return Load(ident, watts, va, basis, assumption)


def _fed(model: Model, supply: str) -> tuple[set[str], list[dict[str, Any]]]:
    """Objects reached from the supply over feeds relations, and the relations followed."""
    reached, followed, frontier = {supply}, [], [supply]
    feeds = [entry for entry in model.relations if entry.get("type") == "feeds"]
    while frontier:
        current = frontier.pop()
        for relation in feeds:
            if relation.get("from") == current:
                followed.append(relation)
                target = relation.get("to")
                if isinstance(target, str) and target not in reached:
                    reached.add(target)
                    frontier.append(target)
    return reached, followed


def resolve(project: Project, model: Model | None) -> Reading:
    reading = Reading(model)
    if model is None:
        return reading
    named = list(dict.fromkeys(ident for step in project.steps for ident in step.loads))
    for index, step in enumerate(project.steps):
        for at, ident in enumerate(step.loads):
            entity = model.objects.get(ident)
            if entity is None:
                raise Refused(f"profile.steps[{index}].loads[{at}] {ident} is not an object of the electrical model.",
                              path=f"profile.steps[{index}].loads[{at}]")
            if entity.get("type") not in ("load", "motor"):
                raise Refused(f"profile.steps[{index}].loads[{at}] {ident} is a {entity.get('type')}, not a load or "
                              "motor.", path=f"profile.steps[{index}].loads[{at}]")
    for ident in named:
        load = _load(ident, model.objects[ident])
        reading.loads[ident] = load
        reading.inputs.append({"id": ident, "snapshot": model.objects[ident]})
        if load.assumption:
            reading.assumptions.append(load.assumption)
    if project.supply is not None:
        supply = model.objects.get(project.supply)
        if supply is None or supply.get("type") != "source":
            raise Refused(f"profile.supply {project.supply} is not a source object of the electrical model.",
                          path="profile.supply")
        for at, ident in enumerate(project.shed):
            if ident not in model.objects:
                raise Refused(f"profile.shed[{at}] {ident} is not an object of the electrical model.",
                              path=f"profile.shed[{at}]")
        reached, followed = _fed(model, project.supply)
        reading.inputs.append({"id": project.supply, "snapshot": supply})
        reading.inputs += [{"id": entry["id"], "snapshot": entry} for entry in followed if isinstance(entry.get("id"),
                                                                                                     str)]
        downstream = [ident for ident in reached
                      if model.objects.get(ident, {}).get("type") in ("load", "motor")]
        for ident in sorted(set(downstream) - set(named) - set(project.shed)):
            reading.messages.append(f"{ident} is fed from {project.supply} in the electrical model but no step lists "
                                    "it and shed does not name it.")
        for ident in named:
            if ident not in reached:
                reading.messages.append(f"{ident} is listed in the profile but is not fed from {project.supply} in "
                                        "the electrical model.")
    seen: set[str] = set()
    reading.inputs = [entry for entry in reading.inputs if not (entry["id"] in seen or seen.add(entry["id"]))]
    if len(reading.inputs) > MAX_INPUTS:
        raise Refused(f"The run would read {len(reading.inputs)} model entities (loads, the supply and its feeds "
                      f"relations); a result records at most {MAX_INPUTS}. Name a supply closer to the loads.",
                      path="profile.supply")
    return reading
