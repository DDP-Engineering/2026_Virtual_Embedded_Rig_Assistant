"""The workbench's electrical model (kind vera-electrical-model, format 1), read only (spec REQ-DATA-24a47b35 2, 3.1).

plc-tool reads the shape it needs - objects and relations by ID - and records which entities it read, so the result's
input snapshots let VERA mark it stale. The strict model rules (units, relation types, cycles) are VERA's own
electrical_model check; plc-tool never writes the model.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .jsonfile import Loaded, load, refused

MODEL_LIMIT = 8 * 1024 * 1024
FIELD_TYPES = ("sensor", "actuator", "device", "motor", "protection", "load")


class Model:
    def __init__(self, loaded: Loaded) -> None:
        self.loaded = loaded
        data = loaded.data
        objects = data.get("objects")
        relations = data.get("relations")
        project = data.get("project")
        if not isinstance(objects, list) or not isinstance(relations, list) or not isinstance(project, dict):
            raise refused("model-format", f"{loaded.path} needs project, objects and relations.")
        self.objects: dict[str, dict[str, Any]] = {}
        for entry in objects:
            if not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not isinstance(entry.get("type"), str):
                raise refused("model-format", f"{loaded.path} holds an object without id or type.")
            if not isinstance(entry.get("attributes", {}), dict):
                raise refused("model-format", f"{loaded.path}: object {entry['id'][:64]} has attributes that are not an object.")
            self.objects[entry["id"]] = entry
        self.relations: list[dict[str, Any]] = []
        for entry in relations:
            if not isinstance(entry, dict) or not all(isinstance(entry.get(key), str) for key in ("id", "type", "from", "to")):
                raise refused("model-format", f"{loaded.path} holds a relation without id, type, from or to.")
            self.relations.append(entry)
        self.read: dict[str, Any] = {}  # entity id -> snapshot, in reading order

    def use(self, entity: dict[str, Any]) -> dict[str, Any]:
        self.read.setdefault(entity["id"], entity)
        return entity

    def get(self, entity_id: str, used: bool = True) -> dict[str, Any] | None:
        entity = self.objects.get(entity_id)
        if entity is not None and used:
            self.use(entity)
        return entity

    def related(self, kind: str, *, source: str | None = None, target: str | None = None) -> list[dict[str, Any]]:
        """Relations of a type from and/or to an object; every relation returned counts as read."""
        found = [
            relation
            for relation in self.relations
            if relation["type"] == kind and (source is None or relation["from"] == source) and (target is None or relation["to"] == target)
        ]
        for relation in found:
            self.use(relation)
        return found

    def ref(self, entity_id: str) -> str:
        entity = self.objects.get(entity_id) or {}
        return str(entity.get("ref") or entity.get("name") or entity_id)

    def label(self, entity_id: str) -> dict[str, str]:
        return {"id": entity_id, "ref": self.ref(entity_id)}


def open_model(file: Path, shown: str) -> Model:
    return Model(load(file, shown, MODEL_LIMIT, "model-format", "vera-electrical-model"))


def check_references(model: Model, request: Any) -> None:
    """Model IDs the request names exist with the right type (unknown-entity)."""

    def need(entity_id: str, where: str, types: tuple[str, ...]) -> None:
        entity = model.objects.get(entity_id)
        if entity is None:
            raise refused("unknown-entity", f"{where} names {entity_id}, which the electrical model does not hold.")
        if entity["type"] not in types:
            raise refused("unknown-entity", f"{where} names {entity_id}, a {entity['type']}; it must be a {' or '.join(types)}.")

    need(request.plc, "plc", ("device",))
    seen_io: dict[str, str] = {}
    for sig in request.signals:
        where = f"signal {sig['tag']}"
        if "io" in sig:
            need(sig["io"], f"{where}.io", ("io",))
            if sig["io"] in seen_io:
                raise refused("unknown-entity", f"{where}.io names {sig['io']}, which signal {seen_io[sig['io']]} already uses.")
            seen_io[sig["io"]] = sig["tag"]
        if "device" in sig:
            need(sig["device"], f"{where}.device", FIELD_TYPES)
        if "terminal" in sig:
            need(sig["terminal"], f"{where}.terminal", ("terminal",))
