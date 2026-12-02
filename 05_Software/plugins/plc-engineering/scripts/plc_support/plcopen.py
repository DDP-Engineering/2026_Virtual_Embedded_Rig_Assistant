"""PLCopen TC6 XML 2.01 in the mapped subset (spec REQ-DATA-24a47b35 section 6; REQ-FUNC-1329fe4f, REQ-DATA-9faf9540).

The mapper marks every element and attribute it maps; a sweep lists everything else as unmapped at the top of its
subtree, so nothing outside the subset is dropped silently. A DOCTYPE is refused before parsing (no entity
expansion, no external entities). The file is data: nothing in it is executed.
"""

from __future__ import annotations

import hashlib
import xml.etree.ElementTree as ET
from typing import Any
from xml.parsers import expat

from . import TOOL, VERSION
from .jsonfile import refused

TC6 = "http://www.plcopen.org/xml/tc6_0201"
XHTML = "http://www.w3.org/1999/xhtml"
XML_LIMIT = 8 * 1024 * 1024
ELEMENTARY = ("BOOL", "BYTE", "WORD", "DWORD", "LWORD", "SINT", "INT", "DINT", "LINT", "USINT", "UINT", "UDINT", "ULINT", "REAL", "LREAL", "TIME", "DATE", "DT", "TOD")
SECTIONS = {"inputVars": "input", "outputVars": "output", "inOutVars": "inOut", "localVars": "local", "tempVars": "temp"}
OWN_HEADER = {"companyName": "VERA", "productName": "plc-engineering", "productVersion": VERSION}


def q(name: str) -> str:
    return f"{{{TC6}}}{name}"


# ---------------------------------------------------------------- export


def _type(parent: ET.Element, kind: str | None) -> None:
    holder = ET.SubElement(parent, q("type"))
    if kind is None:
        return
    if kind.upper() in ELEMENTARY:
        ET.SubElement(holder, q(kind.upper()))
    else:
        ET.SubElement(holder, q("derived"), {"name": kind})


def _variable(parent: ET.Element, variable: dict[str, Any]) -> None:
    attributes = {"name": variable["name"]}
    if variable.get("address"):
        attributes["address"] = variable["address"]
    element = ET.SubElement(parent, q("variable"), attributes)
    _type(element, variable.get("type"))
    if variable.get("initial") is not None:
        initial = ET.SubElement(element, q("initialValue"))
        ET.SubElement(initial, q("simpleValue"), {"value": str(variable["initial"])})


def export(model: dict[str, Any], created: str) -> bytes:
    """The mapped model as PLCopen TC6 XML 2.01 bytes (UTF-8, LF)."""
    ET.register_namespace("", TC6)
    ET.register_namespace("xhtml", XHTML)
    project = ET.Element(q("project"))
    ET.SubElement(project, q("fileHeader"), {**OWN_HEADER, "creationDateTime": created})
    content = ET.SubElement(project, q("contentHeader"), {"name": model["name"]})
    coordinates = ET.SubElement(content, q("coordinateInfo"))
    for language in ("fbd", "ld", "sfc"):
        ET.SubElement(ET.SubElement(coordinates, q(language)), q("scaling"), {"x": "1", "y": "1"})
    types = ET.SubElement(project, q("types"))
    data_types = ET.SubElement(types, q("dataTypes"))
    for data_type in model["dataTypes"]:
        element = ET.SubElement(data_types, q("dataType"), {"name": data_type["name"]})
        struct = ET.SubElement(ET.SubElement(element, q("baseType")), q("struct"))
        for variable in data_type["fields"]:
            _variable(struct, variable)
    pous = ET.SubElement(types, q("pous"))
    for pou in model["pous"]:
        element = ET.SubElement(pous, q("pou"), {"name": pou["name"], "pouType": pou["type"]})
        if any(pou["variables"].get(section) for section in SECTIONS.values()):
            interface = ET.SubElement(element, q("interface"))
            for tag, section in SECTIONS.items():
                if pou["variables"].get(section):
                    holder = ET.SubElement(interface, q(tag))
                    for variable in pou["variables"][section]:
                        _variable(holder, variable)
        if pou.get("body") is not None:
            body = ET.SubElement(ET.SubElement(element, q("body")), q("ST"))
            text = ET.SubElement(body, f"{{{XHTML}}}xhtml")
            text.text = pou["body"]
    instances = ET.SubElement(project, q("instances"))
    configurations = ET.SubElement(instances, q("configurations"))
    for configuration in model["configurations"]:
        conf = ET.SubElement(configurations, q("configuration"), {"name": configuration["name"]})
        for resource in configuration["resources"]:
            res = ET.SubElement(conf, q("resource"), {"name": resource["name"]})
            for task in resource["tasks"]:
                attributes = {key: task[key] for key in ("name", "interval", "priority") if task.get(key) is not None}
                element = ET.SubElement(res, q("task"), attributes)
                for instance in task["instances"]:
                    ET.SubElement(element, q("pouInstance"), {"name": instance["name"], "typeName": instance["typeName"]})
            if resource["globalVars"]:
                holder = ET.SubElement(res, q("globalVars"))
                for variable in resource["globalVars"]:
                    _variable(holder, variable)
        if configuration["globalVars"]:
            holder = ET.SubElement(conf, q("globalVars"))
            for variable in configuration["globalVars"]:
                _variable(holder, variable)
    ET.indent(project, space="  ")
    return b'<?xml version="1.0" encoding="utf-8"?>\n' + ET.tostring(project, encoding="utf-8", xml_declaration=False) + b"\n"


def from_program(program: Any, name: str, cycle_ms: float) -> dict[str, Any]:
    """The design's program as a mapped model (the same shape `read` produces)."""

    def variables(items: list[Any]) -> list[dict[str, Any]]:
        return [{"name": n, "type": t, "address": None, "initial": i} for n, t, i in items]

    seconds = cycle_ms / 1000
    return {
        "name": name,
        "dataTypes": [{"name": n, "fields": variables(fields)} for n, fields in program.data_types],
        "pous": [
            {
                "name": pou.name,
                "type": pou.kind,
                "variables": {
                    section: variables(items)
                    for section, items in (("input", pou.inputs), ("output", pou.outputs), ("local", pou.locals))
                    if items
                },
                "body": pou.body.rstrip("\n"),
            }
            for pou in program.pous
        ],
        "configurations": [
            {
                "name": "Config",
                "resources": [
                    {
                        "name": "Resource",
                        "tasks": [{"name": "MainTask", "interval": f"PT{seconds:g}S", "priority": "1", "instances": [{"name": "Main", "typeName": "PRG_Main"}]}],
                        "globalVars": [{"name": g["name"], "type": g["type"], "address": g["address"], "initial": None} for g in program.globals],
                    }
                ],
                "globalVars": [],
            }
        ],
    }


# ---------------------------------------------------------------- import


class _Mapper:
    def __init__(self, root: ET.Element) -> None:
        self.root = root
        self.used: set[int] = set()
        self.used_attributes: dict[int, set[str]] = {}
        self.regenerated: list[str] = []

    def take(self, element: ET.Element, *attributes: str) -> ET.Element:
        self.used.add(id(element))
        self.used_attributes.setdefault(id(element), set()).update(attributes)
        return element

    def children(self, element: ET.Element, name: str) -> list[ET.Element]:
        return [child for child in element if child.tag == q(name)]

    def type_of(self, variable: ET.Element) -> str | None:
        holder = next(iter(self.children(variable, "type")), None)
        if holder is None:
            return None
        self.take(holder)
        inner = list(holder)
        if len(inner) != 1:
            return None
        kind = inner[0]
        local = kind.tag.split("}")[-1]
        if kind.tag.startswith(f"{{{TC6}}}") and local in ELEMENTARY and not list(kind):
            self.take(kind)
            return local
        if kind.tag == q("derived") and kind.get("name"):
            self.take(kind, "name")
            return kind.get("name")
        return None

    def variable(self, element: ET.Element) -> dict[str, Any]:
        self.take(element, "name", "address")
        found: dict[str, Any] = {"name": element.get("name", ""), "type": self.type_of(element), "address": element.get("address"), "initial": None}
        for initial in self.children(element, "initialValue"):
            simple = self.children(initial, "simpleValue")
            if len(list(initial)) == 1 and simple:
                self.take(initial)
                self.take(simple[0], "value")
                found["initial"] = simple[0].get("value")
        return found

    def variables(self, holder: ET.Element) -> list[dict[str, Any]]:
        self.take(holder)
        return [self.variable(element) for element in self.children(holder, "variable")]

    def map(self) -> dict[str, Any]:
        root = self.take(self.root)
        model: dict[str, Any] = {"name": "", "dataTypes": [], "pous": [], "configurations": []}
        for header in self.children(root, "fileHeader")[:1]:
            # Header attributes of the TC6 schema are written anew on export (listed as regenerated); an attribute in
            # another namespace stays unmapped.
            own = [name for name in header.attrib if not name.startswith("{")]
            self.take(header, *own)
            self.regenerated += [name for name in own if OWN_HEADER.get(name) != header.get(name)]
        for content in self.children(root, "contentHeader")[:1]:
            self.take(content, "name")
            model["name"] = content.get("name", "")
            for info in self.children(content, "coordinateInfo")[:1]:
                # Only the unit scalings the export writes are mapped; any other scaling or content is listed.
                self.take(info)
                for language in info:
                    if language.tag not in (q("fbd"), q("ld"), q("sfc")):
                        continue
                    self.take(language)
                    for scaling in self.children(language, "scaling"):
                        self.take(scaling, *[axis for axis in ("x", "y") if scaling.get(axis) == "1"])
        for types in self.children(root, "types"):
            self.take(types)
            for data_types in self.children(types, "dataTypes"):
                self.take(data_types)
                for data_type in self.children(data_types, "dataType"):
                    base = next(iter(self.children(data_type, "baseType")), None)
                    struct = next(iter(self.children(base, "struct")), None) if base is not None else None
                    if struct is None or len(list(base)) != 1:  # type: ignore[arg-type]
                        continue
                    self.take(data_type, "name")
                    self.take(base)  # type: ignore[arg-type]
                    model["dataTypes"].append({"name": data_type.get("name", ""), "fields": self.variables(struct)})
            for pous in self.children(types, "pous"):
                self.take(pous)
                for pou in self.children(pous, "pou"):
                    if pou.get("pouType") not in ("program", "functionBlock"):
                        continue
                    self.take(pou, "name", "pouType")
                    entry: dict[str, Any] = {"name": pou.get("name", ""), "type": pou.get("pouType"), "variables": {}, "body": None}
                    for interface in self.children(pou, "interface"):
                        self.take(interface)
                        for tag, section in SECTIONS.items():
                            for holder in self.children(interface, tag):
                                entry["variables"].setdefault(section, []).extend(self.variables(holder))
                    for body in self.children(pou, "body"):
                        # The body itself is mapped, so a graphical or IL language below it is listed as a body entry.
                        self.take(body)
                        st = self.children(body, "ST")
                        if len(list(body)) != 1 or not st:
                            continue
                        text = [child for child in st[0] if child.tag in (f"{{{XHTML}}}p", f"{{{XHTML}}}xhtml") and not list(child)]
                        if len(list(st[0])) != 1 or not text:
                            continue
                        self.take(st[0])
                        self.take(text[0])
                        entry["body"] = (text[0].text or "").strip("\n")
                    model["pous"].append(entry)
        for instances in self.children(root, "instances"):
            self.take(instances)
            for configurations in self.children(instances, "configurations"):
                self.take(configurations)
                for configuration in self.children(configurations, "configuration"):
                    self.take(configuration, "name")
                    conf: dict[str, Any] = {"name": configuration.get("name", ""), "resources": [], "globalVars": []}
                    for resource in self.children(configuration, "resource"):
                        self.take(resource, "name")
                        res: dict[str, Any] = {"name": resource.get("name", ""), "tasks": [], "globalVars": []}
                        for task in self.children(resource, "task"):
                            self.take(task, "name", "interval", "priority")
                            entry = {key: task.get(key) for key in ("name", "interval", "priority")}
                            entry["instances"] = []
                            for instance in self.children(task, "pouInstance"):
                                self.take(instance, "name", "typeName")
                                entry["instances"].append({"name": instance.get("name", ""), "typeName": instance.get("typeName", "")})
                            res["tasks"].append(entry)
                        for holder in self.children(resource, "globalVars"):
                            res["globalVars"] += self.variables(holder)
                        conf["resources"].append(res)
                    for holder in self.children(configuration, "globalVars"):
                        conf["globalVars"] += self.variables(holder)
                    model["configurations"].append(conf)
        return model

    def unmapped(self) -> list[dict[str, Any]]:
        found: list[dict[str, Any]] = []

        def label(element: ET.Element) -> str:
            name = element.tag.split("}")[-1] if element.tag.startswith(f"{{{TC6}}}") else element.tag
            return f"{name}[@name='{element.get('name')}']" if element.get("name") and element.tag.startswith(f"{{{TC6}}}") else name

        def visit(element: ET.Element, path: str) -> None:
            here = f"{path}/{label(element)}"
            taken = self.used_attributes.get(id(element), set())
            for attribute in element.attrib:
                if attribute not in taken:
                    found.append({"path": here, "kind": "attribute", "name": attribute, "reason": "attribute outside the mapped subset"})
            for child in element:
                if id(child) in self.used:
                    visit(child, here)
                    continue
                local = child.tag.split("}")[-1]
                if element.tag == q("body"):
                    kind, reason = "body", f"{local} body: only Structured Text is mapped"
                elif not child.tag.startswith(f"{{{TC6}}}"):
                    kind, reason, local = "element", "element in another namespace", child.tag
                else:
                    kind, reason = "element", f"{local} is outside the mapped subset"
                found.append({"path": f"{here}/{label(child)}", "kind": kind, "name": local, "reason": reason})

        visit(self.root, "")
        return found


class _Declared(Exception):
    """A DOCTYPE or entity declaration met by the pre-scan."""


def parse_bytes(raw: bytes, shown: str) -> ET.Element:
    if len(raw) > XML_LIMIT:
        raise refused("xml-format", f"{shown} has {len(raw)} bytes; at most {XML_LIMIT} are read.")
    # expat itself refuses a DOCTYPE or an entity declaration, whatever the file's encoding (UTF-16 included), before
    # ElementTree builds anything: no entity is ever expanded.
    scanner = expat.ParserCreate()

    def doctype(*_: Any) -> None:
        raise _Declared()

    scanner.StartDoctypeDeclHandler = doctype
    scanner.EntityDeclHandler = doctype
    try:
        scanner.Parse(raw, True)
    except _Declared as error:
        raise refused("xml-format", f"{shown} declares a DOCTYPE or entities; plc-tool does not read them.") from error
    except expat.ExpatError as error:
        raise refused("xml-format", f"{shown} is not well-formed XML: {str(error)[:200]}.") from error
    try:
        root = ET.fromstring(raw)
    except ET.ParseError as error:
        raise refused("xml-format", f"{shown} is not well-formed XML: {str(error)[:200]}.") from error
    if root.tag != q("project"):
        raise refused("xml-format", f"{shown} is not a PLCopen TC6 XML 2.01 project (root {root.tag[:120]}).")
    return root


def read(raw: bytes, shown: str) -> tuple[dict[str, Any], list[dict[str, Any]], list[str]]:
    mapper = _Mapper(parse_bytes(raw, shown))
    model = mapper.map()
    return model, mapper.unmapped(), mapper.regenerated


def round_trip(model: dict[str, Any]) -> str | list[str]:
    again, _, _ = read(export(model, "2000-01-01T00:00:00"), "round trip")
    differences = []
    for key in ("name", "dataTypes", "pous", "configurations"):
        if again[key] != model[key]:
            differences.append(key)
    return "equal" if not differences else differences


def summary(model: dict[str, Any]) -> dict[str, Any]:
    globals_ = [
        {"name": v["name"], "type": v["type"], "address": v["address"]}
        for conf in model["configurations"]
        for v in [*conf["globalVars"], *[g for res in conf["resources"] for g in res["globalVars"]]]
    ]
    return {
        "name": model["name"],
        "dataTypes": [data_type["name"] for data_type in model["dataTypes"]],
        "pous": [
            {
                "name": pou["name"],
                "type": pou["type"],
                "language": "ST" if pou["body"] is not None else None,
                "bodySha256": hashlib.sha256(pou["body"].encode("utf-8")).hexdigest() if pou["body"] is not None else None,
                "inputs": [v["name"] for v in pou["variables"].get("input", [])],
                "outputs": [v["name"] for v in pou["variables"].get("output", [])],
            }
            for pou in model["pous"]
        ],
        "globalVars": globals_,
        "tasks": [task for conf in model["configurations"] for res in conf["resources"] for task in res["tasks"]],
    }


def bodies(raw: bytes) -> dict[str, str]:
    """POU name -> ST body of a PLCopen file, for the exchange-stale check."""
    model, _, _ = read(raw, "plcopen.xml")
    return {pou["name"]: pou["body"] for pou in model["pous"] if pou["body"] is not None}


__all__ = ["TOOL", "export", "from_program", "read", "round_trip", "summary", "bodies"]
