import math
import os
import time

import FreeCAD
import Part
from FreeCAD import Vector

import vera_facts as facts
import vera_ops as ops
import vera_script

EPS = 1e-6
MAX_PARTS = 2000
TIME_SHARE = 0.6
ALONG = 0.01  # mm, how far beyond the end of a round face a position may lie
SHAFT_SHARE = 0.25  # a position means a shaft only when it lies this close to its axis, in shares of the radius
LEFT_OUT_SHOWN = 100
INSIDE = 1e-4
GRID = 6
NO_TIME = "the time limit left no time for this pair"


class _Doubt(Exception):
    """FreeCAD's results about two solids contradict each other."""


def _simple(shape):
    return all(isinstance(face.Surface, facts.SIMPLE_SURFACES) for face in shape.Faces)


def _box(shape):
    return shape.BoundBox if _simple(shape) else facts.exact_box(shape)


def _thickness(solids):
    """The mean thickness of the thickest of the solids."""
    return max((2 * solid.Volume / solid.Area for solid in solids if solid.Area > 0), default=0)


class _Part:
    def __init__(self, req, name, model, obj, shape):
        self.name, self.names, self.model, self.obj, self.shape, self.solids, self.box = name, {name}, model, obj, shape, shape.Solids, _box(shape)
        self.problem = None if self.solids else "it is an open surface, not a solid"
        for solid in self.solids:  # one by one: the solids of an imported assembly may touch each other
            self.problem = "the time limit left no time to check it" if _late(req) else facts.solid_problem(solid)
            if self.problem:
                break


class _Unjudged:
    """Something in a model that has no solid to judge; the request can leave it out by name."""

    def __init__(self, kind, name, model, obj, detail):
        self.name, self.names, self.model, self.obj = name, {name}, model, obj
        self.check = {"id": f"{kind}-{name}", "status": "unknown", "detail": f"{name} was not judged: {detail}"}


def _late(req):
    return time.monotonic() - ops.STARTED > TIME_SHARE * req["timeLimit"]


def _unjudged(doc):
    """Objects of a model that show something which is no solid: kind, object and reason."""
    out = [("link", obj, f"it refers to {text or 'an object'}, which is missing") for obj, _prop, text in facts.broken_links(doc)]
    out += [("outdated", obj, "it can have an old shape: the document was saved without a recompute, or a linked file changed after it") for obj in facts.outdated(doc)]
    out += [("mesh", obj, f"it shows the mesh {found[0].Name}, which is not a solid") for obj in doc.Objects if facts.is_link(obj) for found in [facts.meshes(obj)] if found]
    out += [("mesh", obj, "it is a mesh, not a solid") for obj in doc.Objects if obj.isDerivedFrom("Mesh::Feature")]
    for obj in facts.results(doc):
        loose = len(obj.Shape.Faces) - sum(len(solid.Faces) for solid in obj.Shape.Solids)
        if loose > 0:
            out.append(("faces", obj, f"{loose} face(s) of it belong to no solid"))
    return out


def _parts(req):
    out, others, bodies = [], [], []
    several = len(req["models"]) > 1
    for path, model in zip(req["models"], req["modelNames"]):
        doc = ops.open_model(path)
        for kind, obj, detail in _unjudged(doc):
            label = obj.Name if path.lower().endswith(".fcstd") else obj.Label
            others.append(_Unjudged(kind, f"{model}.{label}" if several else label, model, label, detail))
        results = facts.results(doc)
        if not results:
            raise ops.Refusal("model", f"{model} holds no solid.")
        place = req["place"].get(model)
        for obj in results + facts.surfaces(doc):
            label = obj.Name if path.lower().endswith(".fcstd") else obj.Label
            name, count = f"{model}.{label}" if several else label, 2
            while any(part.name == name for part in out):
                name, count = f"{model}.{label}-{count}" if several else f"{label}-{count}", count + 1
            shape = facts.global_shape(obj)
            if place:
                shape.Placement = FreeCAD.Placement(Vector(*place["position"]), FreeCAD.Rotation(Vector(*place["axis"]), place["angle"])).multiply(shape.Placement)
            out.append(_Part(req, name, model, label, shape))
            body = facts.body_of(obj)
            if body is not None:
                bodies.append((f"{model}.{body.Name}" if several else body.Name, out[-1]))
        FreeCAD.closeDocument(doc.Name)
    for name, part in bodies:  # the user knows a body by its name, not by the name of its last feature
        if not any(name in other.names for other in out):
            part.names.add(name)
    if len(out) < 2:
        raise ops.Refusal("model", "There is only one part; clearance needs at least two.")
    if len(out) > MAX_PARTS:
        raise ops.Refusal("model", f"There are {len(out)} parts; clearance judges at most {MAX_PARTS}.")
    return out, others


def _name(parts, several):
    """Gives each part the names that mean it: a part's own name before an object's, and that before a model's. Returns those that mean both of the latter."""
    own, groups = {part.name for part in parts}, {"obj": {}, "model": {}} if several else {"obj": {}}
    for part in parts:
        for key, group in groups.items():
            group.setdefault(getattr(part, key), []).append(part)
    both = {name for name, group in groups.get("model", {}).items() if name in groups["obj"] and name not in own and groups["obj"][name] != group}
    for group in groups.values():
        for name, members in group.items():
            if name not in own and name not in both:
                for part in members:
                    part.names.add(name)
    return both


def _know(parts, both, names, path):
    shown = f"The parts are {', '.join(part.name for part in parts[:40])}{' and more' if len(parts) > 40 else ''}."
    for name in names:
        if name in both:
            raise ops.Refusal("part", f"{path} names {name}, which is a model and also an object of another set of parts; name the parts. {shown}")
        if not any(name in part.names for part in parts):
            raise ops.Refusal("part", f"{path} names {name}, which is no part. {shown}")
    if len(names) == 2 and not any(_listed([names], a, b) for index, a in enumerate(parts) for b in parts[index + 1:]):
        raise ops.Refusal("part", f"{path} names {names[0]} and {names[1]}, which are no pair of two parts. {shown}")


def _listed(entries, a, b):
    return any(entry[0] in a.names | b.names if len(entry) == 1 else
               entry[0] in a.names and entry[1] in b.names or entry[1] in a.names and entry[0] in b.names for entry in entries)


def _box_gap(a, b):
    gaps = [max(getattr(a, f"{axis}Min") - getattr(b, f"{axis}Max"), getattr(b, f"{axis}Min") - getattr(a, f"{axis}Max"), 0) for axis in "XYZ"]
    return math.sqrt(sum(gap * gap for gap in gaps))


def _point(point):
    return [facts.rnd(value, 6) for value in point]


def _deep(point, solid):
    """Whether the point lies inside the solid and not on its surface, where FreeCAD's isInside can be wrong."""
    return solid.isInside(point, INSIDE, False) and Part.Vertex(point).distToShape(Part.makeCompound(solid.Faces))[0] > INSIDE


def _entered(req, first, second):
    """Whether a point on or in the first solid lies inside the second: this proves an overlap also when FreeCAD's boolean operation finds none."""
    box = _box(second)
    points = [vertex.Point for vertex in first.Vertexes] + ([first.CenterOfMass] if _deep(first.CenterOfMass, first) else [])
    if any(box.isInside(point) and _deep(point, second) for point in points):
        return True
    for face in first.Faces:
        if _late(req):
            raise _Doubt(NO_TIME)
        if _box(face).intersect(box):
            u0, u1, v0, v1 = face.ParameterRange
            grid = [(u0 + (u1 - u0) * (i + 0.5) / GRID, v0 + (v1 - v0) * (j + 0.5) / GRID) for i in range(GRID) for j in range(GRID)]
            points = [face.valueAt(u, v) for u, v in grid if face.isPartOfDomain(u, v)]
            if any(box.isInside(point) and _deep(point, second) for point in points):
                return True
    return False


def _shared(req, first, second):
    """The solids that two solids share."""
    common = first.common(second)
    volume = sum(solid.Volume for solid in common.Solids)
    if abs(volume + first.cut(second).Volume - first.Volume) > 1e-6 * first.Volume:
        raise _Doubt("the overlap and the rest of the first part do not add up to its volume")
    if volume <= EPS and not (_simple(first) and _simple(second)):
        # The boolean operation trusts BoundBox too and can pass over a shallow overlap; as NURBS the faces have safe boxes.
        found = first.toNurbs().common(second.toNurbs()).Solids
        if _thickness(found) > INSIDE:
            return found
    if volume <= EPS and (_entered(req, first, second) or _entered(req, second, first)):
        raise _Doubt("one part reaches into the other, but FreeCAD computed no shared volume")
    return common.Solids


def _measure(req, a, b):
    """The gap, negative for an overlap, and what was found; a reason instead when the two shapes cannot be judged."""
    for part in (a, b):
        if part.problem:
            return None, {"reason": f"{part.name}: {part.problem}"}
    shared, distance, nearest, partly = [], math.inf, None, {}
    try:
        pairs = sorted(((_box_gap(s, t), i, j) for i, s in enumerate(map(_box, a.solids)) for j, t in enumerate(map(_box, b.solids))))
        for gap, i, j in pairs:
            if gap > distance or shared and gap > EPS:
                break
            if _late(req):
                if not shared:
                    return None, {"reason": NO_TIME}
                partly = {"incomplete": True}
                break
            first, second = a.solids[i], b.solids[j]
            if gap <= EPS:
                shared += _shared(req, first, second)
            if not shared:
                found, points, _ = first.distToShape(second)
                if found < distance:
                    distance, nearest = found, points[0]
        thickness = _thickness(shared)
        if thickness > EPS:
            box = Part.makeCompound(shared).optimalBoundingBox(False, False)
            return -thickness, {"overlap": facts.rnd(sum(solid.Volume for solid in shared), 6), "meanThickness": facts.rnd(thickness, 6), **partly,
                                "where": [_point((box.XMin, box.YMin, box.ZMin)), _point((box.XMax, box.YMax, box.ZMax))]}
        if nearest is None:
            distance, points, _ = a.shape.distToShape(b.shape)
            nearest = points[0]
        return distance, {"distance": facts.rnd(distance, 6), "nearest": [_point(p) for p in nearest]}
    except _Doubt as doubt:
        return None, {"reason": str(doubt)}
    except Exception as error:  # noqa: BLE001
        return None, {"reason": f"FreeCAD could not compare the shapes ({type(error).__name__}: {str(error)[:200]})"}


def _judge(gap, intended, required, tolerance):
    if intended == "overlapping":
        return "pass" if gap < 0 else "fail"
    if intended == "touching":
        return "pass" if abs(gap) <= max(tolerance, EPS) else "fail"
    if gap >= required + tolerance - EPS:
        return "pass"
    return "fail" if gap < required - tolerance - EPS else "unknown"


def _detail(found, intended, status, required, tolerance):
    if "reason" in found:
        text = f"not judged: {found['reason']}"
    elif "overlap" in found:
        text = f"they overlap by {'at least ' if found.get('incomplete') else ''}{found['overlap']} mm^3"
    else:
        text = "they touch" if found["distance"] <= EPS else f"they are {found['distance']} mm apart"
    if intended:
        return f"{text}; declared as {intended}"
    if "reason" in found or not required and status != "unknown":
        return text
    return f"{text}; {required:g} mm required" + (f", tolerance {tolerance:g} mm" if tolerance else "")


def _pairs(req, parts):
    required, tolerance, limit = req["distance"], req["tolerance"], req["distance"] + req["tolerance"]
    near, far, left_out = [], 0, []
    for index, a in enumerate(parts):
        for b in parts[index + 1:]:
            if _listed(req["leaveOut"], a, b) or req["only"] and not _listed(req["only"], a, b):
                left_out.append(f"{a.name}~{b.name}")
                continue
            intended = next((key for key in ("touching", "overlapping") if _listed(req[key], a, b)), None)
            gap = _box_gap(a.box, b.box)
            if gap > limit and not intended:
                far += 1
                continue
            near.append((gap, a, b, intended))
    out = []
    for _gap, a, b, intended in sorted(near, key=lambda item: item[0]):
        if _late(req):
            gap, found = None, {"reason": NO_TIME}
        else:
            gap, found = _measure(req, a, b)
        status = "unknown" if gap is None else _judge(gap, intended, required, tolerance)
        if status == "pass" and found.get("incomplete") and intended != "overlapping":
            status = "unknown"  # what was not compared can overlap more
        out.append((("fail", "unknown", "pass").index(status), -math.inf if gap is None else gap,
                    {"first": a.name, "second": b.name, "status": status, **({"intended": intended} if intended else {}), **found,
                     "detail": _detail(found, intended, status, required, tolerance)}))
    return [pair for _rank, _gap, pair in sorted(out, key=lambda item: item[:2])], far, left_out


def _cylinder(parts, spec, path):
    """Radius, direction and a point on the axis of the named round face, or of the one at the position; a reason instead when none is there."""
    found = [part for part in parts if spec["part"] in part.names]
    if len(found) > 1:
        raise ops.Refusal("part", f"{path} names {spec['part']}, which is more than one part: {', '.join(p.name for p in found[:20])}.")
    shape = found[0].shape
    if "face" in spec:
        index = int(spec["face"][4:])
        surface = shape.Faces[index - 1].Surface if index <= len(shape.Faces) else None
        if not isinstance(surface, Part.Cylinder):
            raise ops.Refusal("face", f"{path}: {found[0].name} has no cylindrical face {spec['face']}.")
        middle = shape.Faces[index - 1].BoundBox.Center
        return surface.Radius, surface.Axis, surface.Center + surface.Axis * (middle - surface.Center).dot(surface.Axis)
    position, beside = Vector(*spec["position"]), []
    for outside in (False, True):
        near = []
        for radius, centre, axis, half, spans in vera_script.round_faces(shape, outside):
            along, distance = (position - centre).dot(axis), vera_script.axis_distance(position, centre, axis)
            at = centre + axis * along
            if distance <= radius * (SHAFT_SHARE if outside else 1) and half and any(low - ALONG <= along <= high + ALONG for low, high in spans):
                near.append((facts.rnd(distance, 6), radius, axis, at))
            elif half:
                beside.append((min((at + axis * (max(low - along, 0) + min(high - along, 0)) - position).Length for low, high in spans), radius, centre, axis, spans))
        if near:
            return min(near, key=lambda item: item[:2])[1:]
    if not beside:
        return f"{spec['part']} has no round face that is at least half a circle"
    _distance, radius, centre, axis, spans = min(beside, key=lambda item: item[0])
    low, high = spans[0]
    return (f"{spec['part']} has no round face around {spec['position']}; the nearest one has the diameter {facts.rnd(2 * radius, 4)} "
            f"and its axis goes from {_point(centre + axis * low)} to {_point(centre + axis * high)}")


def _holes(req, parts):
    """The axis of the second round face against the axis of the first; the shift is the way from the first to the second."""
    checks = []
    for hole in req["holes"]:
        path = f"holes.{hole['id']}"
        ends = [_cylinder(parts, hole[key], f"{path}.{key}") for key in ("first", "second")]
        missing = [end for end in ends if isinstance(end, str)]
        if missing:
            checks.append({"id": f"hole-{hole['id']}", "status": "unknown", "detail": "; ".join(missing)})
            continue
        (r1, a1, point), (r2, a2, c2) = ends
        shift = c2 + a2 * (point - c2).dot(a2) - point
        sine = min(a1.cross(a2).Length, 1)
        ok = shift.Length <= hole["tolerance"] + EPS and sine <= vera_script.ANGLE_TOL
        checks.append({"id": f"hole-{hole['id']}", "status": "pass" if ok else "fail", "expected": {"offset": 0, "angle": 0},
                       "measured": {"offset": facts.rnd(shift.Length, 6), "shift": _point(shift), "angle": facts.rnd(math.degrees(math.asin(sine)), 4),
                                    "diameters": [facts.rnd(2 * r1, 6), facts.rnd(2 * r2, 6)]},
                       "tolerance": f"{hole['tolerance']:g} mm, 0.06 deg",
                       "detail": f"the axis in {hole['second']['part']} is {facts.rnd(shift.Length, 4)} mm and {facts.rnd(math.degrees(math.asin(sine)), 3)} degrees off the one in "
                                 f"{hole['first']['part']} (from the first to the second: {_point(shift)}); the diameters, not judged here, are {facts.rnd(2 * r1, 4)} and {facts.rnd(2 * r2, 4)} mm"})
    return checks


def clearance(req):
    diagnostics = []
    parts, others = _parts(req)
    both = _name(parts + others, len(req["models"]) > 1)
    for key in ("only", "leaveOut", "touching", "overlapping"):
        for entry in req[key]:
            _know(parts + others if len(entry) == 1 else parts, both, entry, key)
    for hole in req["holes"]:
        for key in ("first", "second"):
            _know(parts, both, [hole[key]["part"]], f"holes.{hole['id']}.{key}")
    pairs, far, left_out = _pairs(req, parts)
    limit = req["distance"] + req["tolerance"]
    checks = [{"id": f"pair-{p['first']}~{p['second']}", "status": p["status"], "detail": p["detail"],
               "measured": p.get("overlap") if "overlap" in p else p.get("distance")} for p in pairs]
    if far:
        checks.append({"id": "far-apart", "status": "pass", "measured": far,
                       "detail": f"{far} pair(s) whose bounding boxes are more than {limit:g} mm apart"})
    holes = _holes(req, parts)
    asked = [other for other in others if not any(entry[0] in other.names for entry in req["leaveOut"] if len(entry) == 1)
             and (not req["only"] or any(name in other.names for entry in req["only"] for name in entry))]
    checks += holes + [other.check for other in asked]
    more = f" and {len(left_out) - LEFT_OUT_SHOWN} more" if len(left_out) > LEFT_OUT_SHOWN else ""
    missing = [f"{len(left_out)} pair(s) that the request left out: {', '.join(left_out[:LEFT_OUT_SHOWN])}{more}"] if left_out else []
    missing += [f"{other.name}, which the request left out" for other in others if other not in asked]
    if len(req["models"]) > 1:
        unplaced = [name for name in req["modelNames"] if name not in req["place"]]
        missing += [f"whether {', '.join(unplaced)} stand(s) at the right place: judged where the file puts it"] if unplaced else []
    doc = FreeCAD.newDocument("Assembly")
    for part in parts:
        obj = doc.addObject("Part::Feature", "".join(c if c.isascii() and c.isalnum() else "_" for c in part.name))
        obj.Label, obj.Shape = part.name, part.shape
    doc.recompute()
    folder = os.path.join(req["out"], "assembly")
    os.makedirs(folder)
    doc.saveAs(os.path.join(folder, "assembly.FCStd"))
    ops.write_step(doc.Objects, os.path.join(folder, "assembly.step"))
    objects = [{**item, "name": item["label"]} for item in facts.objects(doc)]
    return {"freecad": facts.version(), "objects": objects, "checks": checks, "diagnostics": diagnostics, "notChecked": missing,
            "clearance": {"distance": req["distance"], "tolerance": req["tolerance"], "parts": len(parts), "pairs": pairs, "holes": holes, "farApart": far, "leftOut": len(left_out)},
            "files": [("assembly/assembly.FCStd", "assembly-fcstd"), ("assembly/assembly.step", "assembly-step")], "visible": facts.visible(doc),
            "pictures": ops.draw_pictures(req, doc.Objects, diagnostics)}
