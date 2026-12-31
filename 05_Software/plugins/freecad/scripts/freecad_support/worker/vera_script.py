import contextlib
import io
import math
import re
import traceback
from collections.abc import Mapping

import FreeCAD
import Part
from FreeCAD import Vector

import vera_facts as facts

PRINT_LIMIT = 20_000
QUANTITY = re.compile(r"\s*[-+]?(?:\d+\.?\d*|\.\d+)\s*[A-Za-zµ°\"']+\s*")
LENGTH_TOL = 0.01
VOLUME_TOL = 1e-3
ANGLE_TOL = 1e-3  # sine of the angle between two axes, 0.06 degrees


class ScriptError(Exception):
    def __init__(self, message, printed=""):
        super().__init__(message)
        self.printed = printed


class Parameters(Mapping):
    """The request's values. A text with a unit is a length in mm or an angle in degrees; `length` and `angle` insist on one."""

    def __init__(self, given):
        self.values_given, self.units, self.read = dict(given), {}, set()
        for name, value in given.items():
            if isinstance(value, str) and QUANTITY.fullmatch(value):
                try:
                    number, unit = facts.quantity(FreeCAD.Units.Quantity(value))
                except Exception:  # noqa: BLE001 - "3 pcs" is a text
                    continue
                if unit in ("mm", "deg"):
                    self.values_given[name], self.units[name] = number, unit

    def __getitem__(self, name):
        if name not in self.values_given:
            raise ScriptError(f"the script reads the parameter '{name}', which the request does not give")
        self.read.add(name)
        return self.values_given[name]

    def __iter__(self):
        return iter(self.values_given)

    def __len__(self):
        return len(self.values_given)

    def __contains__(self, name):
        return name in self.values_given

    def get(self, name, default=None):
        return self[name] if name in self else default

    def _with_unit(self, name, unit, kind):
        value = self[name]
        if self.units.get(name) != unit:
            raise ScriptError(f"the parameter '{name}' is {value!r}, but the script needs {kind} with its unit, such as \"40 {unit}\"")
        return value

    def length(self, name):
        return self._with_unit(name, "mm", "a length")

    def angle(self, name):
        return self._with_unit(name, "deg", "an angle")


class _Printed(io.StringIO):
    def write(self, text):
        room = PRINT_LIMIT - self.tell()
        if room > 0:
            super().write(text[:room].encode("utf-8", "replace").decode("utf-8"))
        return len(text)


def _line(error, name):
    if isinstance(error, SyntaxError) and error.filename == name:
        return error.lineno
    lines = [frame.lineno for frame in traceback.extract_tb(error.__traceback__) if frame.filename == name]
    return lines[-1] if lines else None


def run(path, name, doc, parameters):
    """Runs the script file with `doc` and `parameters` and returns the text it printed."""
    printed = _Printed()
    scope = {"__name__": "__main__", "__file__": path, "doc": doc, "parameters": parameters, "FreeCAD": FreeCAD, "App": FreeCAD,
             "Part": Part, "Vector": Vector}
    document = doc.Name
    try:
        with open(path, encoding="utf-8-sig") as handle, contextlib.redirect_stdout(printed), contextlib.redirect_stderr(printed):
            exec(compile(handle.read(), name, "exec"), scope)  # noqa: S102 - the approved script itself
    except SystemExit as error:
        raise ScriptError(f"{name}, line {_line(error, name)}: the script ended itself with sys.exit; let it run to its last line", printed.getvalue()) from error
    except BaseException as error:  # noqa: BLE001 - whatever the script raises is reported with its line
        line = _line(error, name)
        kind = "" if isinstance(error, ScriptError) else f"{type(error).__name__}: "
        raise ScriptError(f"{name}{f', line {line}' if line else ''}: {kind}{getattr(error, 'msg', None) or error}", printed.getvalue()) from error
    if document not in FreeCAD.listDocuments():
        raise ScriptError(f"{name} closed the document that it was given", printed.getvalue())
    return printed.getvalue()


def own_classes(doc):
    """A class that exists only in the script cannot be loaded when the document is opened again."""
    out = []
    for obj in doc.Objects:
        proxy = getattr(obj, "Proxy", None)
        if proxy is not None and type(proxy).__module__ == "__main__":
            out.append({"code": "script-class", "severity": "error", "object": obj.Name,
                        "message": f"{obj.Name} uses the class {type(proxy).__name__} of the script, which FreeCAD cannot find when it opens the document again. Build the object from FreeCAD's own types."})
    return out


def show_results(doc, kept, before, results):
    """Shows the results and hides what they were made from, so that FreeCAD's window does not draw both on top of each other."""
    for obj in doc.Objects:
        shown = obj.Name in results
        if obj.TypeId == "PartDesign::Body" and obj.Tip is not None:
            shown = obj.Tip.Name in results
        elif obj.TypeId != "Sketcher::SketchObject" and (not facts.has_shape(obj) or obj.TypeId in facts.CONTAINERS):
            continue
        was = (obj.Tip.Name if obj.TypeId == "PartDesign::Body" else obj.Name) in before
        if hasattr(obj, "Visibility") and (obj.Name not in kept or was != shown):
            obj.Visibility = shown


def _check(cid, ok, expected, measured, tolerance, detail):
    return {"id": f"declared-{cid}", "status": "pass" if ok else "fail", "expected": expected, "measured": measured,
            "tolerance": tolerance, "detail": f"{detail}; declared by the agent, measured in FreeCAD"}


def _directions(face, axis):
    """The directions from the axis to a cylindrical face, in steps of at most 2.5 degrees, as numbers of 5 degree sectors."""
    across = axis.cross(Vector(1, 0, 0) if abs(axis.x) < 0.9 else Vector(0, 1, 0)).normalize()
    up = axis.cross(across)
    first, last, low, high = face.ParameterRange
    steps = max(1, math.ceil((last - first) / math.radians(2.5)))
    points = [face.valueAt(first + (last - first) * (n + 0.5) / steps, (low + high) / 2) - face.Surface.Center for n in range(steps)]
    return {int(math.degrees(math.atan2(p.dot(up), p.dot(across))) % 360 // 5) for p in points}


def round_faces(shape, outside=False):
    """The holes, or with `outside` the shafts: cylindrical faces with material on the other side, joined when they share the axis. Radius, a point on the axis,
    its direction, whether at least half a circle is there, and from where to where along the axis each face goes, counted from that point."""
    holes = {}
    for face in shape.Faces:
        surface = face.Surface
        if not isinstance(surface, Part.Cylinder):
            continue
        u, v = (sum(face.ParameterRange[:2]) / 2, sum(face.ParameterRange[2:]) / 2)
        point, axis = face.valueAt(u, v), surface.Axis
        if next(c for c in (axis.z, axis.y, axis.x) if abs(c) > 1e-9) < 0:
            axis = axis * -1
        towards = surface.Center + axis * (point - surface.Center).dot(axis) - point
        if (face.normalAt(u, v).dot(towards) > 0) != outside:
            foot = surface.Center - axis * surface.Center.dot(axis)
            key = tuple(facts.rnd(value, 4) for value in (surface.Radius, *foot, *axis))
            found = holes.setdefault(key, (surface.Radius, surface.Center, axis, set(), []))
            found[3].update(_directions(face, axis))
            middle, half = (surface.Center + surface.Axis * v - found[1]).dot(axis), (face.ParameterRange[3] - face.ParameterRange[2]) / 2
            found[4].append((middle - half, middle + half))
    return [(radius, centre, axis, len(sectors) >= 35, spans) for radius, centre, axis, sectors, spans in holes.values()]


def axis_distance(point, centre, axis):
    offset = Vector(*point) - centre
    return (offset - axis * offset.dot(axis)).Length


def _size(box):
    return [facts.rnd(v, 6) for v in (box.XLength, box.YLength, box.ZLength)]


def declared(expect, shapes):
    """Compares the declared dimensions with the result shapes. Returns the checks and what nobody declared."""
    tolerance = expect.get("tolerance", LENGTH_TOL)
    checks, missing = [], []
    compound = Part.makeCompound(shapes)
    size = _size(compound.BoundBox)
    if "size" in expect:
        if any(abs(a - b) > tolerance for a, b in zip(size, expect["size"])):
            size = _size(compound.optimalBoundingBox(False, False))  # exact and slow; the plain box of a curved face is too large
        checks.append(_check("size", all(abs(a - b) <= tolerance for a, b in zip(size, expect["size"])), expect["size"], size, tolerance,
                             "overall size along x, y and z in mm"))
    else:
        missing.append("overall size")
    volume = sum(shape.Volume for shape in shapes)
    if "volume" in expect:
        wanted = expect["volume"]
        checks.append(_check("volume", abs(volume - wanted) <= VOLUME_TOL * wanted, wanted, facts.rnd(volume, 3), "0.1 %", "volume of all solids in mm^3"))
    else:
        missing.append("volume")
    solids = sum(len(shape.Solids) for shape in shapes)
    if "solids" in expect:
        checks.append(_check("solids", solids == expect["solids"], expect["solids"], solids, 0, "number of solids"))
    else:
        missing.append("number of solids")
    holes = [hole for shape in shapes for hole in round_faces(shape)]
    seen = set()
    for hole in expect.get("holes", []):
        axis = Vector(*hole["axis"])
        axis.normalize()
        found = [(axis_distance(hole["position"], centre, direction), index) for index, (radius, centre, direction, half, _spans) in enumerate(holes)
                 if half and abs(radius * 2 - hole["diameter"]) <= tolerance and direction.cross(axis).Length <= ANGLE_TOL]
        distance, _ = min(found, default=(math.inf, None))
        ok = distance <= tolerance
        seen.update(index for d, index in found if d <= tolerance)
        checks.append(_check(f"hole-{hole['id']}", ok, {k: hole[k] for k in ("diameter", "axis", "position")},
                             None if not found else {"axisDistance": facts.rnd(distance, 6)}, f"{tolerance:g} mm, 0.06 deg",
                             "a round hole of this diameter and direction whose axis passes through the position" if ok or found
                             else "no round hole has this diameter and direction"))
    rest = {tuple(facts.rnd(v, 3) for v in (radius * 2, *centre, *(abs(c) for c in axis)))
            for index, (radius, centre, axis, _half, _spans) in enumerate(holes) if index not in seen}
    if rest:
        diameters = sorted({key[0] for key in rest})
        missing.append(f"round holes or inner roundings with diameters {', '.join(f'{d:g}' for d in diameters[:12])} mm")
    return checks, missing


def difference(before, after, kept):
    """What the script changed in the objects, parameters and stored properties. An object that was deleted and made again counts as both."""
    old, new = before["objects"], after["objects"]
    changed = []
    for name in sorted(kept & set(old) & set(new)):
        a, b = old[name], new[name]
        what = [key for key in ("volume", "bbox", "placement", "label") if a.get(key) != b.get(key)]
        if before["outlines"][name] != after["outlines"][name] and "volume" not in what:
            what.append("faces")
        if what:
            changed.append({"name": name, "what": what, "volumeBefore": a.get("volume"), "volumeAfter": b.get("volume"), "bboxBefore": a.get("bbox"), "bboxAfter": b.get("bbox")})
    values = [{p["target"]: facts.text(p["value"], p["unit"]) for p in side["parameters"]} for side in (before, after)]
    sheets = {name for side in (old, new) for name, obj in side.items() if obj["type"] == "Spreadsheet::Sheet"}
    parameters = {target: tuple(side.get(target) for side in values) for target in sorted({*values[0], *values[1]})
                  if target.split(".")[0] in kept | sheets and values[0].get(target) != values[1].get(target)}
    targets = {(p["target"].split(".")[0], f"cell {p['cell']}" if p["kind"] == "alias" else f"constraint {p['index']}"): p["target"]
               for p in (*before["parameters"], *after["parameters"]) if p["kind"] != "property"}
    properties = []
    for key in sorted(set(before["stored"]) | set(after["stored"])):
        a, b = before["stored"].get(key), after["stored"].get(key)
        target = targets.get(key, ".".join(key))
        listed = target in parameters and not any(str(value).startswith("=") for value in (a, b))
        if key[0] in kept and a != b and not listed:
            properties.append({"target": target, "before": a, "after": b})
    return {"added": [{"name": n, "type": new[n]["type"]} for n in new if n not in kept],
            "removed": [{"name": n, "type": old[n]["type"]} for n in old if n not in kept],
            "changed": changed, "parameters": [{"target": t, "before": a, "after": b} for t, (a, b) in parameters.items()], "properties": properties}
