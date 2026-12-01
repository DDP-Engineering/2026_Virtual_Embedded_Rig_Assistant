"""The PLCopen TC6 XML files codesys-tool reads itself (spec REQ-DATA-8443e166 section 5): 2.01 as plc-engineering
writes it, and 2.00, which CODESYS 3.5.22.50 writes on export.

Before an import: the names of the `pou` and `dataType` elements the file adds, and the `addData` entries VERA does not
map (left to CODESYS, never removed). After an export: the object names the exported file holds. A DOCTYPE or entity
declaration is refused before parsing, so no entity is ever expanded. The file is data; nothing in it is executed.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any
from xml.parsers import expat

from .report import refused

NAMESPACES = ("http://www.plcopen.org/xml/tc6_0201", "http://www.plcopen.org/xml/tc6_0200")
XML_LIMIT = 8 * 1024 * 1024
MAX_NAMES = 2000


class _Declared(Exception):
    """A DOCTYPE or entity declaration met by the pre-scan."""


def parse(raw: bytes, shown: str) -> ET.Element:
    if len(raw) > XML_LIMIT:
        raise refused("xml-format", f"{shown} has {len(raw)} bytes; at most {XML_LIMIT} are read.")
    scanner = expat.ParserCreate()

    def declared(*_: Any) -> None:
        raise _Declared()

    scanner.StartDoctypeDeclHandler = declared
    scanner.EntityDeclHandler = declared
    try:
        scanner.Parse(raw, True)
    except _Declared as error:
        raise refused("xml-format", f"{shown} declares a DOCTYPE or entities; codesys-tool does not read them.") from error
    except expat.ExpatError as error:
        raise refused("xml-format", f"{shown} is not well-formed XML: {str(error)[:200]}.") from error
    try:
        root = ET.fromstring(raw)
    except ET.ParseError as error:
        raise refused("xml-format", f"{shown} is not well-formed XML: {str(error)[:200]}.") from error
    if root.tag not in {f"{{{namespace}}}project" for namespace in NAMESPACES}:
        raise refused("xml-format", f"{shown} is not a PLCopen TC6 XML 2.00 or 2.01 project (root {root.tag[:120]}).")
    return root


def _local(element: ET.Element) -> str:
    return element.tag.rsplit("}", 1)[-1]


def _all(root: ET.Element, name: str) -> list[ET.Element]:
    namespace = root.tag[: -len("project")]
    return list(root.iter(f"{namespace}{name}"))


def import_names(root: ET.Element, shown: str) -> tuple[list[str], list[str]]:
    """The POU and data type names the file adds, and its unmapped addData entries by name."""
    names: list[str] = []
    for tag in ("pou", "dataType"):
        for element in _all(root, tag):
            name = element.get("name")
            if not name or len(name) > 128:
                raise refused("xml-format", f"{shown} has a {tag} without a usable name.")
            names.append(name)
    if not names:
        raise refused("xml-format", f"{shown} declares no pou or dataType to import.")
    if len(names) > MAX_NAMES or len(set(names)) != len(names):
        raise refused("xml-format", f"{shown} names an object twice or more than {MAX_NAMES} objects.")
    namespace = root.tag[: -len("project")]
    unmapped = sorted({str(data.get("name"))[:200] for add in _all(root, "addData") for data in add.findall(f"{namespace}data")})
    return names, unmapped


def exported_names(root: ET.Element) -> set[str]:
    """Every POU, data type and global variable list name in an exported file (GVLs sit in CODESYS's addData)."""
    found: set[str] = set()
    for element in root.iter():
        if _local(element) in ("pou", "dataType", "globalVars") and element.get("name"):
            found.add(str(element.get("name")))
    return found
