from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .jsonfile import Loaded, load, refused

CATALOG_LIMIT = 32 * 1024 * 1024
CATEGORIES = ("plc-cpu", "plc-io-module", "plc-power-supply")
UNITS = {
    "V": ("voltage", 1.0), "kV": ("voltage", 1e3), "mV": ("voltage", 1e-3),
    "A": ("current", 1.0), "kA": ("current", 1e3), "mA": ("current", 1e-3),
    "ms": ("time", 1e-3), "s": ("time", 1.0), "min": ("time", 60.0), "h": ("time", 3600.0),
    "B": ("memory", 1.0), "kB": ("memory", 1e3), "MB": ("memory", 1e6),
    "1": ("ratio", 1.0), "%": ("ratio", 1e-2),
}


@dataclass
class Value:
    value: float | None
    reason: str | None
    evidence: dict[str, Any] | None


def to_base(value: float, unit: str) -> float:
    return value * UNITS[unit][1]


def normalised(text: str) -> str:
    return "".join(text.split()).casefold()


class Catalog:
    def __init__(self, loaded: Loaded) -> None:
        self.loaded = loaded
        data = loaded.data
        for key in ("id", "version"):
            if not isinstance(data.get(key), str) or not data[key]:
                raise refused("catalog-format", f"{loaded.path} needs {key}.")
        families = data.get("families")
        items = data.get("items")
        if not isinstance(families, list) or not isinstance(items, list):
            raise refused("catalog-format", f"{loaded.path} needs families and items lists.")
        self.id: str = data["id"]
        self.version: str = data["version"]
        self.categories: dict[str, str] = {}
        for family in families:
            if not isinstance(family, dict) or not isinstance(family.get("id"), str):
                continue
            if not isinstance(family.get("category", ""), str):
                raise refused("catalog-format", f"{loaded.path}: family {family['id'][:64]} needs a text category.")
            self.categories[family["id"]] = family.get("category", "")
        self.warnings: list[str] = []
        self.items: list[dict[str, Any]] = []
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not isinstance(item.get("orderCode"), str):
                self.warnings.append("An item without id or order code was set aside.")
                continue
            if not isinstance(item.get("attributes", {}), dict):
                self.warnings.append(f"Item {item['id']} has attributes that are not an object and was set aside.")
                continue
            if not isinstance(item.get("parameters", []), list):
                self.warnings.append(f"Item {item['id']} has no parameter list and was set aside.")
                continue
            self.items.append(item)

    def of(self, category: str) -> list[dict[str, Any]]:
        return sorted(
            (item for item in self.items if normalised(self.categories.get(str(item.get("family")), "")) == category),
            key=lambda item: item["orderCode"],
        )

    def stamp(self) -> dict[str, str]:
        return {"id": self.id, "version": self.version, "path": self.loaded.path, "sha256": self.loaded.sha256}


def values(item: dict[str, Any], name: str, dimension: str) -> list[Value]:
    found: list[Value] = []
    for parameter in item.get("parameters", []):
        if not isinstance(parameter, dict) or parameter.get("name") != name:
            continue
        unit = parameter.get("unit")
        value = parameter.get("value")
        if parameter.get("status") != "confirmed":
            found.append(Value(None, "extracted", None))
        elif value is None:
            found.append(Value(None, "unknown-value", None))
        elif isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or unit not in UNITS or UNITS[unit][0] != dimension:
            found.append(Value(None, "unit", None))
        else:
            source = parameter.get("source") if isinstance(parameter.get("source"), dict) else {}
            evidence = {"item": item["id"], "orderCode": item["orderCode"], "parameter": name, "value": value, "unit": unit, "source": source.get("id")}
            for key in ("page", "table"):
                if source.get(key):
                    evidence[key] = source[key]
            found.append(Value(to_base(value, unit), None, evidence))
    return found or [Value(None, "absent", None)]


def confirmed(item: dict[str, Any], name: str, dimension: str, conservative: str) -> Value:
    found = values(item, name, dimension)
    known = [value for value in found if value.value is not None]
    if not known:
        return found[0]
    return min(known, key=lambda v: v.value) if conservative == "min" else max(known, key=lambda v: v.value)  # type: ignore[arg-type, return-value]


def attribute(item: dict[str, Any], name: str) -> list[str] | None:
    value = (item.get("attributes") or {}).get(name)
    if not isinstance(value, str):
        return None
    return [normalised(part) for part in value.split(",") if part.strip()]


def open_catalog(cwd: Path, file: Path, shown: str) -> Catalog:
    return Catalog(load(file, shown, CATALOG_LIMIT, "catalog-format", "vera-industrial-catalog"))
