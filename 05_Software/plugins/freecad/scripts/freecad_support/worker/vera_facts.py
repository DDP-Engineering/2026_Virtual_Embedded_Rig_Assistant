"""Facts of a FreeCAD document: objects, shapes, placements and parameters (runs inside FreeCAD)."""
import json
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


def has_shape(obj):
    shape = getattr(obj, "Shape", None)
    return isinstance(shape, Part.Shape) and obj.isDerivedFrom("Part::Feature")


def is_result(obj):
    """A solid nothing else in the document consumes: what an engineer exports or checks."""
    if not has_shape(obj) or obj.TypeId in CONTAINERS or obj.Shape.isNull() or not obj.Shape.Solids:
        return False
    return not any(has_shape(other) and other.TypeId not in CONTAINERS for other in obj.InList)


def results(doc):
    return [obj for obj in doc.Objects if is_result(obj)]


def objects(doc):
    out = []
    for obj in doc.Objects[:MAX_OBJECTS]:
        item = {"name": obj.Name, "label": obj.Label, "type": obj.TypeId, "state": [str(s) for s in obj.State],
                "placement": placement(obj), "result": is_result(obj)}
        if has_shape(obj):
            item.update(shape_facts(obj.Shape))
        out.append(item)
    return out


def quantity(value):
    """(number, unit) of a FreeCAD value: lengths in mm, angles in degrees."""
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
    """A cell content that computes from other cells; `=-5 mm` is how a negative input length is written."""
    return contents.startswith("=") and not _LITERAL.fullmatch(contents)


def sheet_cells(sheet):
    """{alias: (cell, contents, value, unit)} of a spreadsheet."""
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

# Properties whose value FreeCAD computes (recompute output) or that hold no user setting.
COMPUTED_TYPES = ("Part::PropertyPartShape", "Part::PropertyGeometryList", "App::PropertyPythonObject",
                  "App::PropertyExpressionEngine", "Materials::PropertyMaterial", "App::PropertyLinkList",
                  "Sketcher::PropertyConstraintList", "Spreadsheet::PropertySheet", "App::PropertyMap")
COMPUTED_NAMES = ("Label2", "Visibility", "_ElementMapVersion", "Shape", "InternalShape", "FullyConstrained")


def snapshot(doc):
    """{(object, property): text} of the settings a change could touch; spreadsheet cells by content."""
    out = {}
    for obj in doc.Objects:
        bound = expressions(obj)
        # A spreadsheet shows each cell as a property too; its inputs are compared by cell content below.
        names = ["Label"] if obj.TypeId == "Spreadsheet::Sheet" else obj.PropertiesList
        for prop in names:
            kind = obj.getTypeIdOfProperty(prop)
            if kind in COMPUTED_TYPES or prop in COMPUTED_NAMES:
                continue
            if "Output" in obj.getPropertyStatus(prop) or prop in bound or any(path.startswith(prop + ".") for path in bound):
                continue
            try:
                value = getattr(obj, prop)
            except Exception:  # noqa: BLE001 - an unreadable property is left out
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


def _repr(value):
    if isinstance(value, FreeCAD.Placement):
        return f"{value.Base} {value.Rotation.Q}"
    if hasattr(value, "Name") and hasattr(value, "TypeId"):
        return f"<{value.Name}>"
    if isinstance(value, (list, tuple)):
        return "[" + ", ".join(_repr(v) for v in value[:200]) + "]"
    return str(value)[:400]


def template_meta(doc):
    raw = (doc.Meta or {}).get("vera-template")
    if not raw:
        return None
    try:
        meta = json.loads(raw)
    except ValueError:
        return None
    return meta if isinstance(meta, dict) and meta.get("version") == 1 else None


def version():
    return ".".join(str(v) for v in FreeCAD.Version()[:3])
