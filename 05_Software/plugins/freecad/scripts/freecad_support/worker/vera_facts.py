import html
import math
import os
import re

import FreeCAD
import Part

LENGTH_TYPES = ("App::PropertyLength", "App::PropertyDistance", "App::PropertyAngle", "App::PropertyFloat",
                "App::PropertyFloatConstraint", "App::PropertyInteger", "App::PropertyIntegerConstraint",
                "App::PropertyPercent", "App::PropertyQuantity", "App::PropertyQuantityConstraint")
SKIPPED_GROUPS = ("Attachment", "Base")
SIMPLE_SURFACES = (Part.Plane, Part.Cylinder, Part.Cone, Part.Sphere)
CONTAINERS = ("App::DocumentObjectGroup", "App::Origin", "PartDesign::Body")
MAX_OBJECTS = 2000
BOOLEANS = ("Part::Cut", "Part::Common", "Part::MultiCommon", "Part::Fuse", "Part::MultiFuse")
BINDERS = ("PartDesign::ShapeBinder", "PartDesign::SubShapeBinder")
OPERANDS = ("Base", "Tool", "Tools", "Shapes", "Links", "Source", "Sections", "Faces", "Objects", "Originals", "Group", "BaseFeature")


def rnd(value, digits=9):
    value = float(value)
    return 0.0 if abs(value) < 10 ** -digits else round(value, digits)


def _reaches_out(face, box):
    """Whether a face can lie outside of box. A torus is judged as a whole: fillets are cut from one that ends in the faces beside it."""
    surface = face.Surface
    if not isinstance(surface, Part.Toroid):
        return True
    reach = [surface.MajorRadius * math.sqrt(max(1 - a * a, 0)) + surface.MinorRadius - 1e-7 for a in surface.Axis]
    return not all(box.isInside(surface.Center + sign * FreeCAD.Vector(*reach)) for sign in (1, -1))


def _loose(shape):
    """Wires, edges and vertices that belong to no face."""
    for child in shape.SubShapes:
        if child.ShapeType in ("Compound", "CompSolid"):
            yield from _loose(child)
        elif child.ShapeType in ("Wire", "Edge", "Vertex"):
            yield child


def exact_box(shape, most=None):
    """FreeCAD's BoundBox is a quick estimate: it can be larger or smaller than a curved face, and it changes in a STEP file.
    The exact box of a torus or free-form face takes about 10 ms; with more than `most` of them the estimate is returned."""
    quick = shape.BoundBox
    if not quick.isValid():
        return quick
    slow = [face for face in shape.Faces if not isinstance(face.Surface, SIMPLE_SURFACES)]
    if len(slow) < 20:
        return shape.optimalBoundingBox(False, False)
    loose = list(_loose(shape))
    simple = [face for face in shape.Faces if isinstance(face.Surface, SIMPLE_SURFACES)]
    box = Part.makeCompound([*simple, *loose]).optimalBoundingBox(False, False) if simple or loose else slow.pop().optimalBoundingBox(False, False)
    slow = [face for face in slow if _reaches_out(face, box)]
    if most is not None and len(slow) > most:
        return quick
    for face in slow:
        box.add(face.optimalBoundingBox(False, False))
    return box


def bbox(shape):
    b = exact_box(shape)
    return [rnd(v, 6) for v in (b.XMin, b.YMin, b.ZMin, b.XMax, b.YMax, b.ZMax)]


def shape_facts(shape):
    facts = {"solids": len(shape.Solids), "faces": len(shape.Faces), "edges": len(shape.Edges), "vertices": len(shape.Vertexes)}
    if shape.isNull():
        return {**facts, "null": True}
    facts.update(bbox=bbox(shape), volume=rnd(shape.Volume, 6) if shape.Solids else 0.0, area=rnd(shape.Area, 6),
                 valid=bool(shape.isValid()))
    return facts


def placement(obj):
    p = getattr(obj, "Placement", None)
    if p is None:
        return None
    axis = p.Rotation.Axis
    return {"base": [rnd(p.Base.x), rnd(p.Base.y), rnd(p.Base.z)],
            "axis": [rnd(axis.x), rnd(axis.y), rnd(axis.z)], "angle": rnd(math.degrees(p.Rotation.Angle), 6)}


def global_shape(obj):
    """The shape where the document shows it: obj.Shape leaves out the containers that the object is in."""
    if obj.Shape.isNull():
        return obj.Shape
    shape, holder = obj.Shape.copy(), _around(obj)
    while holder is not None:
        shape.Placement = holder.Placement.multiply(shape.Placement)
        holder = _around(holder)
    return shape


def _around(obj):
    """The container that places obj. A plain group has no place itself, but can lie in one that has."""
    for other in obj.InList:
        if other.isDerivedFrom("App::LinkGroup") and obj in other.ElementList:
            return other
    plain = (other for other in obj.InList if other.isDerivedFrom("App::DocumentObjectGroup") and obj in other.Group)
    return next(filter(None, map(_around, plain)), None) or obj.getParentGeoFeatureGroup()


def is_link(obj):
    return obj.isDerivedFrom("App::Link") or obj.isDerivedFrom("App::LinkGroup")


def targets(obj):
    """What a link shows, with None for what is missing. A link to parts of a container is a pair of the container and the ways in it."""
    linked = getattr(obj, "LinkedObject", None)
    if not isinstance(linked, tuple):
        return [linked]
    ways = [linked[1]] if isinstance(linked[1], str) else linked[1]
    return [_inside(linked[0], way) for way in ways] or [linked[0]]


def _inside(obj, way):
    try:
        return obj.getSubObject(way, retType=1)
    except Exception:  # noqa: BLE001 - FreeCAD has no such part
        return None


def target(obj):
    return targets(obj)[0]


def meshes(obj):
    """The meshes that a link shows, also through groups and other links."""
    shown = [other for other in targets(obj) if other is not None]
    for each in shown:
        inside = [*getattr(each, "Group", []), *getattr(each, "ElementList", []), *(targets(each) if is_link(each) else [])]
        shown += [other for other in inside if other is not None and other not in shown]
    return [each for each in shown if each.isDerivedFrom("Mesh::Feature")]


def has_shape(obj):
    shape = getattr(obj, "Shape", None)
    return isinstance(shape, Part.Shape) and (obj.isDerivedFrom("Part::Feature") or is_link(obj))


def is_container(obj):
    return obj.TypeId in CONTAINERS or obj.isDerivedFrom("App::Part")


def linked_documents(doc):
    return [other for other in doc.getDependentDocuments() if other != doc]


OLD = set()  # (document file, object name): the objects that FreeCAD has to recompute, for themselves or because a linked file is newer
MISSING = {}  # (document file, object name): the references to an object of another file that is not there
EXPRESSIONS = ("ExpressionEngine", "cells")
_XLINK = re.compile(r'<XLink file="([^"]+)"[^>]*? name="([^"]*)"')


def _file(path):
    return os.path.normcase(os.path.abspath(path)) if path else ""


def found_in_files(missing, old):
    """Keeps what the host found in the files. FreeCAD forgets some of it on opening, such as the expression that named a missing object, and does not
    mark every object that a newer file concerns."""
    OLD.update((_file(entry["document"]), entry["object"]) for entry in old)
    for entry in missing:
        MISSING.setdefault((_file(entry["document"]), entry["object"]), []).append(entry)


def _refers(obj, entry):
    """Whether obj still has the reference. A dropped expression leaves no trace, so it counts until the object is gone."""
    if entry["property"] in EXPRESSIONS:
        return True
    there = {(os.path.basename(html.unescape(file)).lower(), name) for file, name in _XLINK.findall(obj.Content)}
    return (os.path.basename(entry["file"]).lower(), entry["target"]) in there


def broken_links(doc):
    """The references of doc and of the documents that it links to a missing object: the object, its property and what is missing, if that is known."""
    out = []
    for each in (doc, *linked_documents(doc)):
        for obj in each.Objects:
            known = {entry["property"]: f"{entry['target']} in {entry['shown']}" for entry in MISSING.get((_file(each.FileName), obj.Name), []) if _refers(obj, entry)}
            if hasattr(obj, "LinkedObject") and None in targets(obj):
                linked = obj.LinkedObject
                known.setdefault("LinkedObject", f"{linked[1]} of {linked[0].Name}" if linked else None)
            out += [(obj, prop, text) for prop, text in known.items()]
    return out


def broken_keys(doc):
    return {(obj.Document.Name, obj.Name, prop) for obj, prop, _text in broken_links(doc)}


def _waiting(doc):
    return [obj for each in (doc, *linked_documents(doc)) for obj in each.Objects if (_file(each.FileName), obj.Name) in OLD]


def renew(doc):
    """Lets the next recompute reach every object that waits for one."""
    for obj in _waiting(doc):
        obj.touch()


def outdated(doc):
    """The shapes of doc and of the documents that it links that can be older than their parameters or a linked file. A link itself shows the file as it is now, but what is
    made from it does not."""
    documents = (doc, *linked_documents(doc))
    old = {other for obj in _waiting(doc) for other in (obj, *obj.InListRecursive)}
    return [obj for each in documents for obj in each.Objects if obj in old and has_shape(obj) and not is_link(obj) and not is_container(obj)]


def body_of(obj):
    return next((other for other in obj.InList if other.TypeId == "PartDesign::Body" and obj in other.Group), None)


def _made_from(other, obj):
    """Whether `other` is made from obj. A reference, such as an attachment, an expression or a clone, does not use obj up, and neither does a mirror image."""
    if other.isDerivedFrom("App::LinkGroup"):
        return obj in other.ElementList
    if not has_shape(other) or is_container(other) or other.TypeId == "Part::Mirroring" or getattr(getattr(other, "Proxy", None), "Type", "") == "Clone":
        return False
    if not other.Shape.Solids and other.TypeId not in BOOLEANS:
        return False
    for prop in OPERANDS:
        if prop not in other.PropertiesList or "PropertyLink" not in other.getTypeIdOfProperty(prop):
            continue
        links = getattr(other, prop)
        for link in links if isinstance(links, (list, tuple)) else [links]:
            if obj in (link if isinstance(link, (list, tuple)) else [link]):
                return True
    return False


def _holders(obj):
    """obj, its body and the groups around it."""
    out = [obj]
    for holder in out:
        out += [other for other in holder.InList if other not in out and holder in getattr(other, "Group", [])
                and (other.TypeId == "PartDesign::Body" or other.isDerivedFrom("App::Part") or other.isDerivedFrom("App::DocumentObjectGroup"))]
    return out


def _shown_by_links(obj):
    """Whether obj is a hidden original of which the document shows only links."""
    return any(not holder.Visibility and any(o.isDerivedFrom("App::Link") and holder in targets(o) for o in holder.InList) for holder in _holders(obj))


def users(obj):
    """What obj was used up for: the objects made from it, from its body or from a group that holds it."""
    holders, found = _holders(obj), []
    for holder in holders:
        for other in holder.InList:
            if other in holders:
                continue
            if other not in found and _made_from(other, holder) and not any(other in group.Group for group in holders[1:] if group.TypeId == "PartDesign::Body"):
                found.append(other)
    return found


def _is_part(obj):
    if not has_shape(obj) or is_container(obj) or obj.TypeId in BINDERS or _shown_by_links(obj):
        return False
    body = body_of(obj)
    return (body is None or body.Tip is None or body.Tip == obj) and not users(obj)


def is_result(obj):
    return _is_part(obj) and not obj.Shape.isNull() and bool(obj.Shape.Solids)


def surfaces(doc):
    """Parts that are faces without a solid, such as an open or badly imported shape."""
    return [obj for obj in doc.Objects if _is_part(obj) and not obj.isDerivedFrom("Part::Datum") and obj.Shape.Faces and not obj.Shape.Solids]


def _lost(obj):
    """Whether obj leaves nothing of the solids it is made from: a boolean operation, or the last feature of a body."""
    if obj.TypeId in BOOLEANS:
        return _is_part(obj) and any(has_shape(o) and o.Shape.Solids for o in obj.OutListRecursive)
    body = body_of(obj)
    return body is not None and body.Tip == obj and any(has_shape(o) and o.TypeId not in BINDERS and o.Shape.Solids for o in body.Group)


def emptied(doc, results=()):
    """Parts without a solid: a former result, or what `_lost` finds."""
    return [obj.Name for obj in doc.Objects if has_shape(obj) and not obj.Shape.Solids and (obj.Name in results or _lost(obj))]


def results(doc):
    return [obj for obj in doc.Objects if is_result(obj)]


def placed_copy(obj, doc):
    """A plain object in doc whose own geometry stands where the source's document shows it."""
    shape = global_shape(obj)
    matrix = shape.Placement.toMatrix()
    shape.Placement = FreeCAD.Placement()
    copy = doc.addObject("Part::Feature", "Placed")
    copy.Label, copy.Shape = obj.Label, shape.transformed(matrix, copy=True)
    return copy


def solid_problem(solid):
    if not solid.isClosed():
        return "a solid is open"
    if solid.Volume <= 0:
        return "a solid is inside out"
    try:
        solid.check(True)
    except Exception as error:  # noqa: BLE001
        return f"a solid is not valid ({str(error).strip()[:200]})"
    return None if solid.isValid() else "a solid is not valid"


def validity(obj):
    shape = obj.Shape
    if is_link(obj):
        # A link can show many parts, which may touch each other.
        problem = next(filter(None, map(solid_problem, shape.Solids)), None)
        return {"id": f"valid-{obj.Name}", "status": "fail" if problem else "pass", "detail": problem or f"{len(shape.Solids)} closed, valid solid(s)"}
    problems = []
    if not shape.isValid():
        problems.append("the shape is not valid")
    try:
        shape.check(True)
    except Exception as error:  # noqa: BLE001
        problems.append(str(error).strip()[:300] or "the boolean check failed")
    open_solids = [i for i, solid in enumerate(shape.Solids, 1) if not solid.isClosed()]
    if open_solids:
        problems.append(f"solids {open_solids} are not closed")
    if any(solid.Volume <= 0 for solid in shape.Solids):
        problems.append("a solid is inside out")
    return {"id": f"valid-{obj.Name}", "status": "fail" if problems else "pass",
            "detail": "; ".join(problems) or f"{len(shape.Solids)} closed, valid solid(s)"}


def defects(doc):
    return {obj.Name for obj in results(doc) if validity(obj)["status"] == "fail"}


def visible(doc):
    """What FreeCAD's window is to show. An origin is hidden and its axes and planes are not, as in a body made in the window."""
    axes = {part.Name for obj in doc.Objects if obj.TypeId == "App::Origin" for part in obj.OriginFeatures}
    return {obj.Name: obj.Name in axes or (obj.TypeId != "App::Origin" and bool(obj.Visibility))
            for obj in doc.Objects if hasattr(obj, "Visibility")}


def objects(doc, documents=None):
    """The objects of doc. documents: the staged files with the paths that the user knows."""
    known = {os.path.normcase(os.path.abspath(path)): shown for path, shown in (documents or {}).items()}
    out = []
    for obj in doc.Objects[:MAX_OBJECTS]:
        item = {"name": obj.Name, "label": obj.Label, "type": obj.TypeId, "state": [str(s) for s in obj.State],
                "placement": placement(obj), "result": is_result(obj)}
        if has_shape(obj):
            item.update(shape_facts(global_shape(obj)))
        body = body_of(obj)
        if body is not None:
            item["body"] = body.Name
        linked = target(obj)
        if linked is not None:
            item["link"] = {"object": linked.Name, "file": None if linked.Document == doc else known.get(os.path.normcase(os.path.abspath(linked.Document.FileName)))}
        out.append(item)
    return out


def quantity(value):
    if isinstance(value, FreeCAD.Units.Quantity):
        kind = value.Unit.Type
        if kind == "Length":
            return rnd(value.getValueAs("mm"), 9), "mm"
        if kind == "Angle":
            return rnd(value.getValueAs("deg"), 9), "deg"
        if kind == "":
            return rnd(value.Value, 9), ""
        return rnd(value.Value, 9), kind
    if isinstance(value, bool):
        return value, ""
    if isinstance(value, (int, float)):
        return rnd(value, 9), ""
    return str(value)[:200], ""


def text(value, unit):
    if isinstance(value, float):
        return f"{value:.10g} {unit}".strip()
    return f"{value} {unit}".strip()


def expressions(obj):
    return {path.lstrip("."): expr for path, expr in getattr(obj, "ExpressionEngine", [])}


_LITERAL = re.compile(r"=?\s*-?[0-9.]+(?:[eE][+-]?[0-9]+)?\s*(?:mm|deg|°)?\s*")


def is_formula(contents):
    return contents.startswith("=") and not _LITERAL.fullmatch(contents)


def sheet_cells(sheet):
    out = {}
    for cell in sheet.getUsedCells():
        alias = sheet.getAlias(cell)
        if not alias:
            continue
        number, unit = quantity(sheet.get(cell))
        out[alias] = (cell, sheet.getContents(cell), number, unit)
    return out


def parameters(doc):
    out = []
    for obj in doc.Objects:
        if obj.TypeId == "Spreadsheet::Sheet":
            for alias, (cell, contents, number, unit) in sheet_cells(obj).items():
                item = {"target": f"{obj.Name}.{alias}", "kind": "alias", "cell": cell, "value": number, "unit": unit}
                if is_formula(contents):
                    item["expression"] = contents[1:]
                out.append(item)
        elif obj.TypeId == "Sketcher::SketchObject":
            bound = expressions(obj)
            for index, constraint in enumerate(obj.Constraints):
                if constraint.Name:
                    number, unit = quantity(obj.getDatum(constraint.Name)) if constraint.Type in DATUMS else (constraint.Value, "")
                    item = {"target": f"{obj.Name}.Constraints.{constraint.Name}", "kind": "constraint", "index": index,
                            "type": constraint.Type, "value": number, "unit": unit}
                    if f"Constraints.{constraint.Name}" in bound:
                        item["expression"] = bound[f"Constraints.{constraint.Name}"]
                    out.append(item)
        else:
            bound = expressions(obj)
            for prop in obj.PropertiesList:
                kind = obj.getTypeIdOfProperty(prop)
                if kind not in LENGTH_TYPES or obj.getGroupOfProperty(prop) in SKIPPED_GROUPS:
                    continue
                status = obj.getPropertyStatus(prop)
                if "Hidden" in status or "Output" in status:
                    continue
                number, unit = quantity(getattr(obj, prop))
                item = {"target": f"{obj.Name}.{prop}", "kind": "property", "type": kind, "value": number, "unit": unit}
                if prop in bound:
                    item["expression"] = bound[prop]
                out.append(item)
        if len(out) > 4000:
            break
    return out


DATUMS = ("Distance", "DistanceX", "DistanceY", "Radius", "Diameter", "Angle")

COMPUTED_TYPES = ("Part::PropertyPartShape", "Part::PropertyGeometryList", "App::PropertyPythonObject",
                  "App::PropertyExpressionEngine", "Materials::PropertyMaterial", "App::PropertyLinkList",
                  "Sketcher::PropertyConstraintList", "Spreadsheet::PropertySheet", "App::PropertyMap")
COMPUTED_NAMES = ("_Part_ShapeCache", "Label2", "Visibility", "_ElementMapVersion", "Shape", "InternalShape", "FullyConstrained")


def snapshot(doc):
    out = {}
    for obj in doc.Objects:
        bound = expressions(obj)
        names = ["Label"] if obj.TypeId == "Spreadsheet::Sheet" else obj.PropertiesList
        for prop in names:
            kind = obj.getTypeIdOfProperty(prop)
            if kind in COMPUTED_TYPES or prop in COMPUTED_NAMES:
                continue
            if "Output" in obj.getPropertyStatus(prop) or prop in bound or any(path.startswith(prop + ".") for path in bound):
                continue
            try:
                value = getattr(obj, prop)
            except Exception:  # noqa: BLE001
                continue
            out[(obj.Name, prop)] = _repr(value)
        if obj.TypeId == "Spreadsheet::Sheet":
            for cell in obj.getUsedCells():
                out[(obj.Name, "cell " + cell)] = obj.getContents(cell)
        if obj.TypeId == "Sketcher::SketchObject":
            for index, constraint in enumerate(obj.Constraints):
                key = f"Constraints.{constraint.Name}" if constraint.Name else None
                if key and key in bound:
                    continue
                out[(obj.Name, f"constraint {index}")] = f"{constraint.Type} {constraint.Value!r} {constraint.Name}"
    return out


def outline(obj):
    """Area and centre of every face: tells a moved hole from an unchanged part."""
    if not has_shape(obj) or obj.Shape.isNull():
        return []
    return sorted((rnd(face.Area, 6), *(rnd(v, 6) for v in face.CenterOfMass)) for face in obj.Shape.Faces)


def state(doc):
    """Every stored property with its value, or with its expression as "=expression"."""
    out = snapshot(doc)
    for obj in doc.Objects:
        out.update({(obj.Name, path): f"={expression}" for path, expression in expressions(obj).items()})
    return out


def _repr(value):
    if isinstance(value, FreeCAD.Placement):
        return f"{value.Base} {value.Rotation.Q}"
    if hasattr(value, "Name") and hasattr(value, "TypeId"):
        return f"<{value.Name}>"
    if isinstance(value, (list, tuple)):
        return "[" + ", ".join(_repr(v) for v in value[:200]) + "]"
    return str(value)[:400]


def version():
    return ".".join(str(v) for v in FreeCAD.Version()[:3])
