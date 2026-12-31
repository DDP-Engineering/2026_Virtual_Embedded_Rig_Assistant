"""What VERA Link answers. It reads the documents and writes copies and pictures where VERA asks for them; vera_link_apply.py changes a document."""
import math
import os
import shutil

import FreeCAD
import FreeCADGui
import Part
from PySide import QtWidgets

import vera_facts as facts


class Refusal(Exception):
    def __init__(self, code, message, printed=""):
        super().__init__(message)
        self.code, self.printed = code, printed


def _number(value):
    value = round(float(value), 6)
    return 0.0 if value == 0 else value


def _vector(value):
    return [_number(value.x), _number(value.y), _number(value.z)]


def _box(shape):
    box = facts.exact_box(shape, most=200)  # the user waits
    return [_number(v) for v in (box.XMin, box.YMin, box.ZMin, box.XMax, box.YMax, box.ZMax)] if box.isValid() else None


def _open_documents():
    return [doc for doc in FreeCAD.listDocuments().values() if not getattr(doc, "Temporary", False)]


def _path(doc):
    return os.path.abspath(doc.FileName) if doc.FileName else None


def unsaved(doc):
    gui = FreeCADGui.getDocument(doc.Name)
    return not doc.FileName or bool(gui is not None and gui.Modified)


def _wanted(request):
    if request.get("document") is not None:
        return find(request["document"])
    if FreeCAD.ActiveDocument is None:
        raise Refusal("no-document", "no document is open")
    return FreeCAD.ActiveDocument


def find(wanted):
    """The open document with this path, or else this name or label."""
    docs = _open_documents()
    same = [doc for doc in docs if doc.FileName and os.path.normcase(os.path.realpath(doc.FileName)) == os.path.normcase(os.path.realpath(wanted))]
    same = same or [doc for doc in docs if doc.Name == wanted] or [doc for doc in docs if doc.Label == wanted]
    if len(same) != 1:
        raise Refusal("no-document", f"{'several documents are' if same else 'no document is'} open as {wanted}")
    return same[0]


def idle():
    for doc in FreeCAD.listDocuments().values():
        if getattr(doc, "Recomputing", False) or getattr(doc, "Restoring", False):
            raise Refusal("busy", f"FreeCAD is computing or opening {doc.Label}")


def editing():
    for doc in _open_documents():
        gui = FreeCADGui.getDocument(doc.Name)
        view = gui.getInEdit() if gui is not None else None
        if view is not None:
            obj = getattr(view, "Object", None)
            return {"document": doc.Name, "object": getattr(obj, "Name", None), "label": getattr(obj, "Label", None)}
    return None


def describe(doc):
    return {"name": doc.Name, "label": doc.Label, "path": _path(doc), "unsaved": unsaved(doc), "active": doc == FreeCAD.ActiveDocument, "objects": len(doc.Objects)}


def dialog():
    """A task panel, or a window that must be closed first."""
    return bool(FreeCADGui.Control.activeDialog()) or QtWidgets.QApplication.activeModalWidget() is not None


def status(_request):
    return {"freecad": ".".join(FreeCAD.Version()[:3]), "documents": [describe(doc) for doc in _open_documents()], "editing": editing(),
            "dialog": dialog()}


def _face(face):
    surface, (u0, u1, v0, v1) = face.Surface, face.ParameterRange
    out = {"kind": "face", "surface": type(surface).__name__, "area": _number(face.Area), "center": _vector(face.CenterOfMass)}
    point, normal = face.valueAt((u0 + u1) / 2, (v0 + v1) / 2), face.normalAt((u0 + u1) / 2, (v0 + v1) / 2)
    if isinstance(surface, Part.Plane):
        out["normal"] = _vector(normal)
    elif isinstance(surface, Part.Cylinder):
        foot = surface.Center + surface.Axis * (point - surface.Center).dot(surface.Axis)
        half = surface.Axis * ((v1 - v0) / 2)
        out.update(diameter=_number(2 * surface.Radius), direction=_vector(surface.Axis), length=_number(v1 - v0), angle=_number(math.degrees(u1 - u0)),
                   axisFrom=_vector(foot - half), axisTo=_vector(foot + half), hole=(foot - point).dot(normal) > 0)
    elif isinstance(surface, Part.Sphere):
        out.update(diameter=_number(2 * surface.Radius), middle=_vector(surface.Center))
    return out


def _edge(edge):
    curve = edge.Curve
    out = {"kind": "edge", "curve": type(curve).__name__, "length": _number(edge.Length), "from": _vector(edge.valueAt(edge.FirstParameter)),
           "to": _vector(edge.valueAt(edge.LastParameter))}
    if isinstance(curve, Part.Circle):
        out.update(diameter=_number(2 * curve.Radius), middle=_vector(curve.Center), direction=_vector(curve.Axis))
    elif isinstance(curve, (Part.Line, Part.LineSegment)):
        out["direction"] = _vector(edge.tangentAt(edge.FirstParameter))
    return out


def _shape(shape):
    if isinstance(shape, Part.Face):
        out = _face(shape)
    elif isinstance(shape, Part.Edge):
        out = _edge(shape)
    elif isinstance(shape, Part.Vertex):
        return {"kind": "point", "position": _vector(shape.Point)}
    else:
        out = {"kind": "object", "solids": len(shape.Solids), "volume": _number(shape.Volume) if shape.Solids else 0.0}
    return {**out, "box": _box(shape)}


def selection(request):
    """Everything selected, where the window shows it: the containers around an object move it."""
    doc = _wanted(request)
    out = []
    for item in FreeCADGui.Selection.getSelectionEx(doc.Name, 0):
        top = item.Object
        for path in item.SubElementNames or ("",):
            leaf = top.getSubObject(path, retType=1) if path else top
            element = path.rsplit(".", 1)[-1]
            shape = top.getSubObject(path) if path else Part.getShape(top)
            found = {"object": (leaf or top).Name, "label": (leaf or top).Label, "type": (leaf or top).TypeId, **({"element": element} if element else {}),
                     **({"inside": top.Name} if leaf is not None and leaf != top else {})}
            if isinstance(shape, Part.Shape) and not shape.isNull():
                found.update(_shape(shape))
            out.append(found)
            if len(out) == 50:
                return {"document": describe(doc), "selection": out, "more": True}
    return {"document": describe(doc), "selection": out, "editing": editing()}


def picture(request):
    doc = _wanted(request)
    views = FreeCADGui.getDocument(doc.Name).mdiViewsOfType("Gui::View3DInventor")
    if not views:
        raise Refusal("no-view", f"{doc.Label} has no 3D view")
    active = FreeCADGui.getDocument(doc.Name).activeView()
    view = active if active is not None and hasattr(active, "saveImage") and hasattr(active, "getCameraNode") else views[0]
    view.saveImage(request["path"], request["width"], request["height"], "Current")
    return {"document": describe(doc)}


def linked_documents(doc):
    # Unsorted, because FreeCAD cannot sort documents that link each other.
    return [other for other in doc.getDependentDocuments(False) if other != doc]


def snapshot(request):
    """Copies the document as it is now, and what it links, so that the links keep working. Name, path, unsaved mark and Undo list stay."""
    idle()
    doc = _wanted(request)
    linked = linked_documents(doc)
    places = {each.Name: _path(each) for each in (doc, *linked)}
    if linked:
        try:
            common = os.path.commonpath([os.path.dirname(path) for path in places.values()])
        except ValueError:
            raise Refusal("linked-drive", f"{doc.Label} links files on another drive") from None
        names = {name: os.path.relpath(path, common) for name, path in places.items()}
    else:
        names = {doc.Name: os.path.basename(places[doc.Name]) if places[doc.Name] else "Unnamed.FCStd"}
    files = []
    for each in (doc, *linked):
        target = os.path.join(request["folder"], names[each.Name])
        os.makedirs(os.path.dirname(target), exist_ok=True)
        if each != doc and not unsaved(each):
            shutil.copyfile(places[each.Name], target)
        else:
            each.saveCopy(target)
        files.append({"path": names[each.Name].replace(os.sep, "/"), "document": places[each.Name], "name": each.Name, "unsaved": unsaved(each)})
    return {"document": describe(doc), "files": files, "editing": editing()}


def _apply(request):
    import vera_link_apply  # it loads FreeCAD's modeling modules, which a start of FreeCAD must not wait for

    return vera_link_apply.apply(request)


def _reload(request):
    import vera_link_apply

    return vera_link_apply.reload(request)


ANSWERS = {"status": status, "selection": selection, "picture": picture, "snapshot": snapshot, "apply": _apply, "reload": _reload}
# apply_candidate asks these of any version, to never write below a document with unsaved changes.
ANY_VERSION = ("status", "reload")


def answer(request):
    found = ANSWERS.get(request.get("request"))
    if found is None:
        raise Refusal("message", "the add-on does not know this request")
    return found(request)
