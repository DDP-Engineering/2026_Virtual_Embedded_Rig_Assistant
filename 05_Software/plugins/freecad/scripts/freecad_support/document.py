"""Document rules (spec REQ-DATA-10208140 §3): what freecad-tool checks in an FCStd with the standard library before
FreeCAD opens it. A document can name Python modules whose classes FreeCAD imports while it loads the document, carry
pickled values that Python would execute, and link other files; only modules of the FreeCAD installation, JSON values
and self-contained documents pass."""

from __future__ import annotations

import base64
import binascii
import os
import re
import zipfile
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
    """Top-level Python module names that ship with the FreeCAD installation of `executable` (…/bin/freecadcmd):
    the files and packages directly under Mod/<workbench>/, Mod/<workbench>/<folder>/ and Ext/freecad/."""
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
    # Linux distribution packages keep the workbenches in <prefix>/share/freecad/Mod of the same installation.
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
    """Why FreeCAD would run code while restoring this <Python> value, or None. FreeCAD's PropertyPythonObject imports
    `module` and takes `class` when both are present; otherwise a value starting with the pickle header
    `(i<module>\\n<name>\\n` makes it import that module and call that name, before any JSON handling."""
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


def check(path: Path, shown: str, modules: frozenset[str]) -> dict[str, object]:
    """Checks an FCStd and returns its facts (entries, Document.xml size, Python objects); refuses with every problem."""
    problems: list[Problem] = []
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
    python_objects = 0
    # Depth first without recursion (a hostile document may nest deeply); the owner is the nearest Object, else the
    # document itself, whose own properties count too.
    stack: list[tuple[ElementTree.Element, str, str]] = [(root, "Document", "?")]
    while stack:
        element, owner, prop = stack.pop()
        if element.tag == "Object" and element.get("name"):
            owner = element.get("name", owner)
        if element.tag == "Property" and element.get("name"):
            prop = element.get("name", prop)
        if element.tag == "Python":
            python_objects += 1
            problem = python_value(element, modules)
            if problem:
                problems.append(Problem(problem[0], owner, f"Object {owner} ({prop}) {problem[1]}"))
        elif element.tag.startswith("XLink") and element.get("file"):
            problems.append(Problem("external-link", owner, f"Object {owner} ({prop}) links the file '{element.get('file', '')[:120]}'; documents that link other files are not supported."))
        stack.extend((child, owner, prop) for child in reversed(list(element)))
    if problems:
        raise Refused(problems[:40])
    return {"entries": len(infos), "documentXmlBytes": len(data), "pythonObjects": python_objects,
            "schemaVersion": root.get("SchemaVersion"), "programVersion": root.get("ProgramVersion")}


def is_fcstd(path: str) -> bool:
    return os.path.splitext(path)[1].lower() == ".fcstd"
