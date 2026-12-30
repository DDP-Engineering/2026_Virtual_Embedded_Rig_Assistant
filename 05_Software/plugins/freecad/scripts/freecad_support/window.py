"""What FreeCAD's window shows. The console writes no GuiDocument.xml, and FreeCAD 1.1 then opens a document with every object hidden."""
from __future__ import annotations

import os
import re
import zipfile
from pathlib import Path

NEW = b"""<?xml version='1.0' encoding='utf-8'?>
<Document SchemaVersion="1">
    <ViewProviderData Count="0">
    </ViewProviderData>
    <Camera settings=""/>
</Document>
"""
SHOWN = """        <ViewProvider name="{name}" expanded="0">
            <Properties Count="1" TransientCount="0">
                <Property name="Visibility" type="App::PropertyBool" status="1">
                    <Bool value="{shown}"/>
                </Property>
            </Properties>
        </ViewProvider>
"""


def edit(gui: bytes, visible: dict[str, bool], views: dict[str, list[str]]) -> bytes:
    """Hides what new objects were made from, shows new results, drops the views of deleted objects and adds the objects without a view."""
    for name in views.get("drop", []):
        pattern = rb'[ \t]*<ViewProvider name="' + re.escape(name.encode()) + rb'"(?:(?!</ViewProvider>).)*</ViewProvider>\r?\n?'
        gui = re.sub(pattern, b"", gui, count=1, flags=re.S)
    for names, value in ((views.get("hide", []), b"false"), (views.get("show", []), b"true")):
        for name in names:
            pattern = rb'(<ViewProvider name="' + re.escape(name.encode()) + rb'"(?:(?!</ViewProvider>).)*?<Property name="Visibility"[^>]*>\s*<Bool value=)"\w+"'
            gui = re.sub(pattern, rb'\1"' + value + b'"', gui, count=1, flags=re.S)
    added = [SHOWN.format(name=name, shown=str(shown).lower()) for name, shown in visible.items()
             if f'<ViewProvider name="{name}"'.encode() not in gui]
    gui = gui.replace(b"</ViewProviderData>", "".join(added).encode() + b"</ViewProviderData>", 1)
    return re.sub(rb'(<ViewProviderData Count=)"\d+"', rb'\1"%d"' % gui.count(b"<ViewProvider name="), gui, count=1)


def write(source: Path | None, candidate: Path, visible: dict[str, bool], views: dict[str, list[str]]) -> bool:
    """Gives the candidate a GuiDocument.xml. True when the source had one, whose colours and views were carried over."""
    gui, kept = NEW, []
    if source is not None:
        with zipfile.ZipFile(source) as old:
            names = set(old.namelist())
            if "GuiDocument.xml" in names:
                gui = old.read("GuiDocument.xml")
                referenced = set(re.findall(rb'file="([^"]+)"', gui))
                kept = [(name, old.read(name)) for name in sorted(names) if name.encode("utf-8") in referenced or name.startswith("thumbnails/")]
    with zipfile.ZipFile(candidate) as new:
        entries = [(info, new.read(info)) for info in new.infolist() if info.filename != "GuiDocument.xml"]
    present = {info.filename for info, _data in entries}
    temporary = candidate.with_suffix(".tmp")
    with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED) as out:
        for info, data in entries:
            out.writestr(info, data)
        out.writestr("GuiDocument.xml", edit(gui, visible, views))
        for name, data in kept:
            if name not in present:
                out.writestr(name, data)
    os.replace(temporary, candidate)
    return gui is not NEW
