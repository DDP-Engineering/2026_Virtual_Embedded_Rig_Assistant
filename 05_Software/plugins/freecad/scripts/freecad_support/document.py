from __future__ import annotations

import base64
import binascii
import os
import re
import zipfile
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from xml.etree import ElementTree

from .request import Problem, Refused

MAX_ENTRIES = 20_000
MAX_UNCOMPRESSED = 2 * 1024 ** 3
MAX_DOCUMENT_XML = 128 * 1024 * 1024
_DECLARATION = re.compile(rb"<!(DOCTYPE|ENTITY)", re.I)
_PICKLE_HEADER = re.compile(r"\s*\(i")
_MODULE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*")


def freecad_modules(executable: str) -> frozenset[str]:
    root = Path(executable).resolve().parent.parent
    names: set[str] = set()
    folders = []
    mod = root / "Mod"
    if mod.is_dir():
        for workbench in mod.iterdir():
            if workbench.is_dir():
                folders.append(workbench)
                folders += [child for child in workbench.iterdir() if child.is_dir() and not (child / "__init__.py").exists()]
    for folder in (*folders, root / "Ext" / "freecad", root / "lib" / "freecad"):
        if not folder.is_dir():
            continue
        for entry in folder.iterdir():
            if entry.suffix == ".py":
                names.add(entry.stem)
            elif entry.is_dir() and ((entry / "__init__.py").exists() or any(entry.glob("*.py"))):
                names.add(entry.name)
    for share in (root / "share" / "freecad" / "Mod",):
        if share.is_dir() and share != mod:
            for workbench in share.iterdir():
                if workbench.is_dir():
                    for entry in workbench.iterdir():
                        if entry.suffix == ".py" or (entry.is_dir() and (entry / "__init__.py").exists()):
                            names.add(entry.stem if entry.suffix == ".py" else entry.name)
    return frozenset(names)


def _decoded(element: ElementTree.Element) -> str:
    raw = element.get("value", "")
    if element.get("encoded") == "yes":
        try:
            return base64.b64decode(raw, validate=False).decode("utf-8", "replace")
        except (ValueError, binascii.Error):
            return "\x00undecodable"
    return raw


def python_value(element: ElementTree.Element, modules: frozenset[str]) -> tuple[str, str] | None:
    module, cls = element.get("module"), element.get("class")
    value = _decoded(element)
    if element.get("pickle") is not None or _PICKLE_HEADER.match(value):
        return "pickle", "holds a pickled Python value; loading it would import a module and call it."
    if (module is None) != (cls is None):
        return "python-module", "names a Python module without a class (or a class without a module); FreeCAD would treat its value as code."
    if module is not None:
        if not _MODULE.fullmatch(module) or module.split(".")[0] not in modules:
            return "python-module", f"uses Python module '{module[:80]}', which is not part of the FreeCAD installation; its code is not run."
        return None
    if element.get("json") != "yes" and value:
        return "pickle", "holds a Python value that is not JSON."
    return None


@dataclass(frozen=True)
class Foreign:
    """A Python value that FreeCAD must not load: it names code from outside FreeCAD, or is pickled."""
    object: str
    code: str
    text: str
    module: str | None

    def problem(self, more: str = "") -> Problem:
        return Problem(self.code, self.object, f"Object {self.object} {self.text}{more}")


@dataclass(frozen=True)
class Link:
    object: str
    property: str
    file: str  # as it is written in the document
    target: str  # the object in that file
    stamp: str  # when that file had been saved, as the document knows it


@dataclass(frozen=True)
class Scan:
    info: dict[str, object]
    foreign: list[Foreign]
    links: list[Link]
    objects: frozenset[str]
    waiting: frozenset[str]  # the objects that FreeCAD had still to recompute when the document was saved
    saved: str


def _elements(root: ElementTree.Element) -> Iterator[tuple[ElementTree.Element, str, str]]:
    stack = [(root, "Document", "?")]
    while stack:
        element, owner, prop = stack.pop()
        if element.tag == "Object" and element.get("name"):
            owner = element.get("name", owner)
        if element.tag == "Property" and element.get("name"):
            prop = element.get("name", prop)
        yield element, owner, prop
        stack.extend((child, owner, prop) for child in reversed(list(element)))


def scan(path: Path, shown: str, modules: frozenset[str]) -> Scan:
    try:
        with zipfile.ZipFile(path) as archive:
            infos = archive.infolist()
            if len(infos) > MAX_ENTRIES or sum(i.file_size for i in infos) > MAX_UNCOMPRESSED:
                raise Refused([Problem("document", shown, f"{shown} holds more than {MAX_ENTRIES} entries or 2 GiB of data.")])
            try:
                info = archive.getinfo("Document.xml")
            except KeyError as error:
                raise Refused([Problem("document", shown, f"{shown} holds no Document.xml; it is not a FreeCAD document.")]) from error
            if info.file_size > MAX_DOCUMENT_XML:
                raise Refused([Problem("document", shown, f"{shown}'s Document.xml is larger than 128 MiB.")])
            data = archive.read(info)
    except zipfile.BadZipFile as error:
        raise Refused([Problem("document", shown, f"{shown} is not a FreeCAD document (not a zip archive).")]) from error
    except (OSError, RuntimeError, NotImplementedError) as error:
        raise Refused([Problem("document", shown, f"{shown} cannot be read: {error}.")]) from error
    if _DECLARATION.search(data):
        raise Refused([Problem("xml", shown, f"{shown}'s Document.xml declares a DOCTYPE or an entity; FreeCAD never writes one.")])
    try:
        root = ElementTree.fromstring(data)
    except ElementTree.ParseError as error:
        raise Refused([Problem("document", shown, f"{shown}'s Document.xml is not well-formed XML: {error}.")]) from error
    python_objects, foreign, objects, waiting, saved = 0, [], set(), set(), ""
    links: list[Link] = []
    for element, owner, prop in _elements(root):
        if element.tag == "Python":
            python_objects += 1
            problem = python_value(element, modules)
            if problem:
                foreign.append(Foreign(owner, problem[0], f"({prop}) {problem[1]}", (element.get("module") or "")[:80] or None))
        elif element.tag.startswith("XLink") and element.get("file"):
            links.append(Link(owner, prop, element.get("file", ""), element.get("name", ""), element.get("stamp", "")))
        elif element.tag == "Object":
            objects.add(owner)
            if element.get("Touched") == "1":
                waiting.add(owner)
        elif element.tag == "String" and prop == "LastModifiedDate" and owner == "Document" and not saved:
            saved = element.get("value", "")
    return Scan({"path": shown, "entries": len(infos), "documentXmlBytes": len(data), "pythonObjects": python_objects,
                 "schemaVersion": root.get("SchemaVersion"), "programVersion": root.get("ProgramVersion")}, foreign, links, frozenset(objects), frozenset(waiting), saved)


def check(path: Path, shown: str, modules: frozenset[str], checked: Callable[[str], bool] = lambda text: False) -> None:
    """Refuses a document that would run foreign code or links a file whose text in the document `checked` does not know."""
    found = scan(path, shown, modules)
    problems = [value.problem() for value in found.foreign]
    problems += [Problem("external-link", link.object, f"Object {link.object} links the file '{link.file[:120]}', which is not one of the files that were checked for this run.")
                 for link in found.links if not checked(link.file)]
    if problems:
        raise Refused(problems[:40])


def strip(path: Path, modules: frozenset[str]) -> None:
    """Empties the foreign Python values of a staged copy: FreeCAD then loads the saved shapes and none of the code."""
    with zipfile.ZipFile(path) as archive:
        entries = [(info, archive.read(info)) for info in archive.infolist()]
    temporary = path.with_suffix(".tmp")
    with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED) as out:
        for info, data in entries:
            if info.filename == "Document.xml":
                root = ElementTree.fromstring(data)
                for element, _owner, _prop in _elements(root):
                    if element.tag == "Python" and python_value(element, modules):
                        element.attrib.clear()
                        element.attrib.update(value="bnVsbA==", encoded="yes", json="yes")
                data = ElementTree.tostring(root, encoding="utf-8", xml_declaration=True)
            out.writestr(info, data)
    os.replace(temporary, path)


def is_fcstd(path: str) -> bool:
    return os.path.splitext(path)[1].lower() == ".fcstd"
