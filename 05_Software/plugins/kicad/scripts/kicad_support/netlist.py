"""KiCad's netlist (kicadsexpr) as instances, components and nets (spec REQ-DATA-c32834e3 §6.1, §6.2).

Connectivity comes from KiCad itself: the helper never derives a net from schematic geometry. A placed symbol unit
is identified by its sheet's UUID path followed by the symbol UUID; in a repeated sheet the reference alone does
not identify it. The field names that give a part's MPN and manufacturer are the parts-search plugin's
(`parts_support/kicad.py`, compared without case, spaces or punctuation), so its `bom-import` reads kicad-tool's
bom.csv as it is; a test keeps both lists equal.
"""

from __future__ import annotations

import re
from typing import Any

from . import sexpr

# Identical to parts-search's _COLUMNS["mpn"] and _COLUMNS["manufacturer"] (tests/plugins/kicad.test.ts pins both).
MPN_FIELDS = ("mpn", "manufacturerpartnumber", "mfrpartnumber", "mfrno", "mfrpn", "partnumber", "manufacturerpn", "pn")
MANUFACTURER_FIELDS = ("manufacturer", "mfr", "mfg", "maker", "manufacturername")


def key(name: str) -> str:
    """A field name as parts-search compares it: lower case, letters and digits only."""
    return re.sub(r"[^a-z0-9]", "", name.casefold())


def _flags(component: list[Any]) -> dict[str, bool]:
    names = {str(sexpr.value(prop, "name", "")) for prop in sexpr.children(component, "property")}
    return {"dnp": "dnp" in names, "excludeFromBom": "exclude_from_bom" in names, "excludeFromBoard": "exclude_from_board" in names}


def _fields(component: list[Any]) -> dict[str, str]:
    fields: dict[str, str] = {}
    for item in sexpr.children(sexpr.child(component, "fields"), "field"):
        name = str(sexpr.value(item, "name", ""))
        text = next((str(token) for token in item[1:] if not isinstance(token, list)), "")
        if name:
            fields[name] = text
    return fields


def _given(text: Any) -> str | None:
    """A field text, or None when empty or KiCad's `~` (no value)."""
    found = str(text).strip() if text is not None else ""
    return found if found and found != "~" else None


def pick(fields: dict[str, str], names: tuple[str, ...]) -> str | None:
    """The first non-empty field whose name is one of `names` (in the order of `names`)."""
    for wanted in names:
        for name, text in fields.items():
            if key(name) == wanted and text.strip():
                return text.strip()
    return None


def read(tree: list[Any]) -> dict[str, Any]:
    """`instances`, `components` (by reference) and `nets` of a parsed netlist."""
    instances: list[dict[str, Any]] = []
    components: list[dict[str, Any]] = []
    for component in sexpr.children(sexpr.child(tree, "components"), "comp"):
        reference = str(sexpr.value(component, "ref", ""))
        source = sexpr.child(component, "libsource")
        lib_id = f"{sexpr.value(source, 'lib', '')}:{sexpr.value(source, 'part', '')}" if source is not None else ""
        sheet = sexpr.child(component, "sheetpath")
        sheet_names = str(sexpr.value(sheet, "names", "/"))
        sheet_uuids = str(sexpr.value(sheet, "tstamps", "/"))
        stamps = sexpr.child(component, "tstamps")
        symbols = [str(token) for token in stamps[1:]] if stamps is not None else []
        fields = _fields(component)
        common = {
            "reference": reference,
            "value": str(sexpr.value(component, "value", "")),
            "footprint": str(sexpr.value(component, "footprint", "")),
            "libId": lib_id,
            "sheetPath": sheet_names,
            "fields": fields,
            "mpn": pick(fields, MPN_FIELDS),
            "manufacturer": pick(fields, MANUFACTURER_FIELDS),
            "datasheet": _given(fields.get("Datasheet") or sexpr.value(component, "datasheet")),
            "description": _given(fields.get("Description") or sexpr.value(component, "description")),
            **_flags(component),
        }
        own = [{"uuidPath": f"{sheet_uuids}{symbol}", **common} for symbol in symbols]
        instances += own
        components.append({**common, "instances": [item["uuidPath"] for item in own]})
    nets: list[dict[str, Any]] = []
    for net in sexpr.children(sexpr.child(tree, "nets"), "net"):
        nodes = []
        for node in sexpr.children(net, "node"):
            pin = str(sexpr.value(node, "pin", ""))
            item: dict[str, str | None] = {"reference": str(sexpr.value(node, "ref", "")), "pin": pin}
            function = sexpr.value(node, "pinfunction")
            item["pinFunction"] = str(function) if function is not None else None
            # KiCad 10 writes a pin's function as <name>_<number> (observed); the name alone is the pin's name.
            name = str(function) if function is not None else ""
            suffix = "_" + pin
            name = name[: -len(suffix)] if pin and name.endswith(suffix) else name
            item["pinName"] = "" if name == "~" else name
            kind = sexpr.value(node, "pintype")
            item["pinType"] = str(kind) if kind is not None else None
            nodes.append(item)
        nets.append(
            {
                "code": sexpr.integer(sexpr.value(net, "code")),
                "name": str(sexpr.value(net, "name", "")),
                "class": str(sexpr.value(net, "class", "")),
                "nodes": nodes,
            }
        )
    return {"instances": instances, "components": components, "nets": nets}


def apply(data: dict[str, Any], units: dict[str, int], overrides: dict[str, dict[str, dict[str, Any]]], variant: str | None) -> None:
    """Adds each instance's unit (from the schematic) and, for a variant, its DNP, BOM and field changes."""
    for instance in data["instances"]:
        instance["unit"] = units.get(instance["uuidPath"], 1)
        changes = overrides.get(instance["uuidPath"], {}).get(variant or "", {}) if variant else {}
        if not changes:
            continue
        if "dnp" in changes:
            instance["dnp"] = changes["dnp"]
        if "inBom" in changes:
            instance["excludeFromBom"] = not changes["inBom"]
        if "onBoard" in changes:
            instance["excludeFromBoard"] = not changes["onBoard"]
        fields = changes.get("fields", {})
        if fields:
            instance["fields"] = {**instance["fields"], **fields}
            for name, text in fields.items():
                if key(name) == "value":
                    instance["value"] = text
                elif key(name) == "footprint":
                    instance["footprint"] = text
            instance["mpn"] = pick(instance["fields"], MPN_FIELDS)
            instance["manufacturer"] = pick(instance["fields"], MANUFACTURER_FIELDS)
        instance["variant"] = variant


def single_node(net: dict[str, Any]) -> bool:
    """A net with one node that KiCad did not name itself after an unconnected pin (`unconnected-(...)`)."""
    return len(net["nodes"]) == 1 and not net["name"].startswith("unconnected-(")
