import math
import re

import FreeCAD
import Part

LENGTH_TYPES = ("App::PropertyLength", "App::PropertyDistance", "App::PropertyAngle", "App::PropertyFloat",
                "App::PropertyFloatConstraint", "App::PropertyInteger", "App::PropertyIntegerConstraint",
                "App::PropertyPercent", "App::PropertyQuantity", "App::PropertyQuantityConstraint")
SKIPPED_GROUPS = ("Attachment", "Base")
CONTAINERS = ("App::Part", "App::DocumentObjectGroup", "App::Origin", "App::Link", "App::LinkGroup", "PartDesign::Body")
MAX_OBJECTS = 2000
BOOLEANS = ("Part::Cut", "Part::Common", "Part::MultiCommon", "Part::Fuse", "Part::MultiFuse")
BINDERS = ("PartDesign::ShapeBinder", "PartDesign::SubShapeBinder")
OPERANDS = ("Base", "Tool", "Tools", "Shapes", "Links", "Source", "Sections", "Faces", "Objects", "Originals", "Group", "BaseFeature")


def rnd(value, digits=9):
    value = float(value)
    return 0.0 if abs(value) < 10 ** -digits else round(value, digits)


def bbox(shape):
    b = shape.BoundBox
    return [rnd(b.XMin), rnd(b.YMin), rnd(b.ZMin), rnd(b.XMax), rnd(b.YMax), rnd(b.ZMax)]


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
    shape = obj.Shape.copy()
    shape.Placement = obj.getGlobalPlacement().multiply(obj.Placement.inverse()).multiply(shape.Placement)
    return shape


def has_shape(obj):
    shape = getattr(obj, "Shape", None)
    return isinstance(shape, Part.Shape) and obj.isDerivedFrom("Part::Feature")


def body_of(obj):
    return next((other for other in obj.InList if other.TypeId == "PartDesign::Body" and obj in other.Group), None)


def _made_from(other, obj):
    """Whether `other` is made from obj. A reference, such as an attachment, an expression or a clone, does not use obj up, and neither does a mirror image."""
    if not has_shape(other) or other.TypeId in CONTAINERS or other.TypeId == "Part::Mirroring" or getattr(getattr(other, "Proxy", None), "Type", "") == "Clone":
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


def users(obj):
    """What obj was used up for: the objects made from it, from its body or from a group that holds it."""
    holders, found = [obj], []
    for holder in holders:
        for other in holder.InList:
            if other.TypeId in ("PartDesign::Body", "App::Part") and holder in other.Group:
                holders.append(other)
            elif other not in found and _made_from(other, holder) and not any(other in group.Group for group in holders[1:] if group.TypeId == "PartDesign::Body"):
                found.append(other)
    return found


def _is_part(obj):
    if not has_shape(obj) or obj.TypeId in CONTAINERS or obj.TypeId in BINDERS:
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


def objects(doc):
    out = []
    for obj in doc.Objects[:MAX_OBJECTS]:
        item = {"name": obj.Name, "label": obj.Label, "type": obj.TypeId, "state": [str(s) for s in obj.State],
                "placement": placement(obj), "result": is_result(obj)}
        if has_shape(obj):
            item.update(shape_facts(global_shape(obj)))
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
