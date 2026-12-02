"""Fit of a KiCad board in an enclosure (spec REQ-DATA-e160bb28; runs inside FreeCAD). The board comes from a kicad-tool
STEP export: the body `<board>_PCB`, component instances at their footprint positions (x, -y) and copper groups."""
import re
import os

import FreeCAD
import Import
import Part
from FreeCAD import Placement, Rotation, Vector

import vera_drawing
import vera_facts as facts

MATCH = 0.01  # mm between an instance's placement and its footprint position
VOLUME = 1e-6  # mm^3


class FitRefusal(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _r(value):
    return round(float(value), 6)


def _box(shape):
    b = shape.BoundBox
    return [_r(b.XMin), _r(b.YMin), _r(b.ZMin), _r(b.XMax), _r(b.YMax), _r(b.ZMax)]


def _check(cid, status, detail, expected=None, measured=None, **extra):
    item = {"id": cid, "status": status, "detail": detail, **extra}
    if expected is not None:
        item["expected"] = expected
    if measured is not None:
        item["measured"] = measured
    return item


def _shape(obj):
    return Part.getShape(obj, "", needSubElement=False, refine=False, transform=True)


def _datum(enc, req):
    if req.get("origin"):
        return Vector(*req["origin"]), "declared"
    sheet = enc.getObject("Parameters")
    if facts.template_meta(enc) and sheet is not None:
        try:
            values = [sheet.get(alias) for alias in ("boardX", "boardY", "boardZ")]
            return Vector(*[float(facts.quantity(v)[0]) for v in values]), "template"
        except Exception:  # noqa: BLE001 - a sheet without the aliases is no template datum
            pass
    raise FitRefusal("datum", "The enclosure has no board datum (Parameters boardX, boardY, boardZ of a generated enclosure); give origin [x, y, z].")


def _board(step_path, footprints):
    doc = FreeCAD.newDocument("Board")
    Import.insert(step_path, doc.Name)
    roots = [o for o in doc.Objects if o.TypeId == "App::Part" and not any(p.TypeId == "App::Part" for p in o.InList)]
    if len(roots) != 1:
        raise FitRefusal("kicad-run", f"The STEP holds {len(roots)} top-level assemblies; a kicad-tool board export has one.")
    children = list(roots[0].Group)
    bodies = [c for c in children if c.isDerivedFrom("Part::Feature") and c.Label.endswith("_PCB")]
    if len(bodies) != 1:
        raise FitRefusal("kicad-run", "The STEP has no single board body (<board>_PCB); export it with kicad-tool export --kind step.")
    body = bodies[0]
    instances, copper = [], []
    used = set()
    for child in children:
        if child is body:
            continue
        base = child.Placement.Base if hasattr(child, "Placement") else Vector()
        match = None
        if child.TypeId == "App::Part":
            # Instances are named after their footprint; at a shared position the name decides.
            near = [i for i, f in enumerate(footprints) if i not in used
                    and abs(base.x - f["x"]) <= MATCH and abs(base.y + f["y"]) <= MATCH]
            named = [i for i in near if child.Label.startswith(str(footprints[i].get("libId") or "").split(":")[-1])]
            pick = (named or near)[:1]
            if pick:
                used.add(pick[0])
                match = footprints[pick[0]]
        shape = _shape(child)
        if shape.isNull() or not (shape.Solids or shape.Faces):
            continue
        if match is not None:
            instances.append((match, shape))
        else:
            copper.append(shape)
    return doc, _shape(body), instances, copper


def _transform(body, datum, rotation):
    bb = body.BoundBox
    to_origin = Placement(Vector(-bb.XMin, -bb.YMin, -bb.ZMin), Rotation())
    turn = Placement(Vector(), Rotation(Vector(0, 0, 1), rotation))
    moved = body.copy()
    moved.transformShape(turn.multiply(to_origin).toMatrix())
    mb = moved.BoundBox
    shift = Placement(datum - Vector(mb.XMin, mb.YMin, mb.ZMin), Rotation())
    return shift.multiply(turn).multiply(to_origin)


def _placed(shape, placement):
    copy = shape.copy()
    copy.transformShape(placement.toMatrix())
    return copy


def _distance(a, b):
    try:
        return a.distToShape(b)[0]
    except Exception:  # noqa: BLE001 - OCC distance failures leave the value unknown
        return None


def _vertical_axes(shapes):
    out = []
    for shape in shapes:
        for face in shape.Faces:
            surface = face.Surface
            if isinstance(surface, Part.Cylinder) and abs(abs(surface.Axis.z) - 1) < 1e-6:
                out.append((surface.Center.x, surface.Center.y, surface.Radius))
    return out


def _component(footprint, placement, bb):
    point = placement.multVec(Vector(footprint["x"], -footprint["y"], bb.ZMin))
    return {"ref": footprint["reference"], "libId": footprint.get("libId"),
            "side": "back" if footprint.get("layer") == "B.Cu" else "front", "position": [_r(point.x), _r(point.y), _r(point.z)]}


def fit(req):
    enc = FreeCAD.openDocument(req["model"])
    enclosure = facts.results(enc)
    if not enclosure:
        raise FitRefusal("enclosure", "The enclosure holds no solid.")
    datum, source = _datum(enc, req)
    footprints, dims = req["footprints"], req["dimensions"]
    board_doc, body, instances, copper = _board(req["step"], footprints)
    placement = _transform(body, datum, req["rotation"])
    placed_body = _placed(body, placement)
    placed_copper = [_placed(s, placement) for s in copper]
    components = [(fp, _placed(s, placement)) for fp, s in instances]
    checks, diagnostics = [], []
    bb = body.BoundBox
    width, height, thickness = dims.get("width"), dims.get("height"), dims.get("thickness")
    size = [bb.XLength, bb.YLength]
    expected = [width, height]
    detail = f"board body {_r(size[0])} x {_r(size[1])} mm against the inspected {width} x {height} mm"
    ok = all(e is not None and abs(a - e) <= 0.01 for a, e in zip(size, expected))
    meta = facts.template_meta(enc)
    if meta and meta.get("template") == "enclosure" and enc.getObject("Parameters"):
        sheet = enc.getObject("Parameters")
        made = [float(facts.quantity(sheet.get(a))[0]) for a in ("boardLength", "boardWidth")]
        rotated = size if req["rotation"] in (0, 180) else size[::-1]
        detail += f"; the enclosure was made for {_r(made[0])} x {_r(made[1])} mm"
        ok = ok and all(abs(a - e) <= 0.01 for a, e in zip(rotated, made))
    checks.append(_check("board-size", "pass" if ok else "fail", detail, expected, [_r(v) for v in size]))
    body_t = bb.ZLength
    ok = thickness is not None and 0.8 * thickness - 1e-6 <= body_t <= thickness + 1e-6
    checks.append(_check("board-thickness", "pass" if ok else "fail", f"STEP board body {_r(body_t)} mm, inspected stackup {thickness} mm", thickness, _r(body_t)))
    top, bottom = placed_body.BoundBox.ZMax, placed_body.BoundBox.ZMin
    wrong = []
    for footprint, shape in components:
        sb = shape.BoundBox
        if footprint.get("layer") == "B.Cu" and not sb.ZMin < bottom - 1e-6:
            wrong.append(footprint["reference"])
        if footprint.get("layer") != "B.Cu" and not sb.ZMax > top + 1e-6:
            wrong.append(footprint["reference"])
    checks.append(_check("board-side", "fail" if wrong else "pass",
                         f"front-side components above the board top, back-side ones below its bottom{': not so for ' + ', '.join(wrong) if wrong else ''}"))
    shapes = [(o.Name, o.Shape) for o in enclosure]
    board_parts = Part.makeCompound([placed_body, *placed_copper])
    hits = [(name, board_parts.common(s).Volume) for name, s in shapes]
    hits = [(n, v) for n, v in hits if v > VOLUME]
    checks.append(_check("collision-board", "fail" if hits else "pass",
                         "; ".join(f"overlaps {n} by {_r(v)} mm^3" for n, v in hits) or "board body and copper clear of the enclosure",
                         measured=[{"object": n, "volume": _r(v)} for n, v in hits]))
    clearance, tolerance = req["clearance"], req["tolerance"]
    for footprint, shape in components:
        ref = footprint["reference"]
        hits = [(n, shape.common(s).Volume) for n, s in shapes]
        hits = [(n, v) for n, v in hits if v > VOLUME]
        if hits:
            checks.append(_check(f"collision-{ref}", "fail", "; ".join(f"{ref} overlaps {n} by {_r(v)} mm^3" for n, v in hits),
                                 measured=[{"object": n, "volume": _r(v)} for n, v in hits]))
            continue
        checks.append(_check(f"collision-{ref}", "pass", f"{ref} clear of the enclosure"))
        found = [(n, _distance(shape, s)) for n, s in shapes]
        known = [(n, d) for n, d in found if d is not None]
        if not known:
            checks.append(_check(f"clearance-{ref}", "unknown", "FreeCAD could not measure the distance"))
            continue
        nearest, d = min(known, key=lambda item: item[1])
        status = "fail" if d < clearance - 1e-9 else "unknown" if d < clearance + tolerance - 1e-9 else "pass"
        checks.append(_check(f"clearance-{ref}", status,
                             f"{ref} is {_r(d)} mm from {nearest}; required {clearance} mm{f', tolerance band {tolerance} mm' if tolerance else ''}",
                             clearance, _r(d), object=nearest))
    axes = _vertical_axes([s for _, s in shapes])
    modelled = {fp["reference"] for fp, _ in instances}
    for footprint in footprints:
        lib = str(footprint.get("libId") or "")
        ref = footprint.get("reference")
        # A mounting hole: KiCad's MountingHole library or a hole reference (H1, MH2). A part left out of the BOM (a DNP
        # resistor, a logo, a test point, a pin header) is not one, with or without a 3D model.
        hole = "MountingHole" in lib or bool(re.fullmatch(r"M?H\d+", str(ref or ""), re.IGNORECASE))
        if not hole:
            continue
        point = placement.multVec(Vector(footprint["x"], -footprint["y"], bb.ZMin))
        if not axes:
            checks.append(_check(f"hole-{ref}", "fail", "the enclosure has no vertical screw hole or standoff"))
            continue
        cx, cy, radius = min(axes, key=lambda a: (a[0] - point.x) ** 2 + (a[1] - point.y) ** 2)
        offset = ((cx - point.x) ** 2 + (cy - point.y) ** 2) ** 0.5
        checks.append(_check(f"hole-{ref}", "pass" if offset <= req["holeTolerance"] + 1e-9 else "fail",
                             f"hole {ref} at ({_r(point.x)}, {_r(point.y)}); nearest enclosure axis ({_r(cx)}, {_r(cy)}), radius {_r(radius)} mm",
                             req["holeTolerance"], _r(offset)))
    encl_box = Part.makeCompound([s for _, s in shapes]).BoundBox
    for connector in req["connectors"]:
        ref = connector["ref"]
        shape = next((s for fp, s in components if fp["reference"] == ref), None)
        if shape is None:
            checks.append(_check(f"access-{ref}", "unknown", f"{ref} has no 3D model; its access path is unknown"))
            continue
        sb = shape.BoundBox
        side_back = next(fp for fp, _ in components if fp["reference"] == ref).get("layer") == "B.Cu"
        zlo, zhi = (sb.ZMin, min(sb.ZMax, bottom)) if side_back else (max(sb.ZMin, top), sb.ZMax)
        lo, hi = [sb.XMin, sb.YMin, zlo], [sb.XMax, sb.YMax, zhi]
        axis = "xyz".index(connector["direction"][1])
        sign = connector["direction"][0]
        limits = ([encl_box.XMin, encl_box.YMin, encl_box.ZMin], [encl_box.XMax, encl_box.YMax, encl_box.ZMax])
        if sign == "-":
            start, end = (lo[axis] - connector["depth"]) if "depth" in connector else limits[0][axis] - 1, lo[axis]
        else:
            start, end = hi[axis], (hi[axis] + connector["depth"]) if "depth" in connector else limits[1][axis] + 1
        a, b = list(lo), list(hi)
        a[axis], b[axis] = min(start, end), max(start, end)
        path = Part.makeBox(b[0] - a[0], b[1] - a[1], b[2] - a[2], Vector(*a))
        hits = [(n, path.common(s).Volume) for n, s in shapes]
        hits = [(n, v) for n, v in hits if v > VOLUME]
        checks.append(_check(f"access-{ref}", "fail" if hits else "pass",
                             "; ".join(f"{n} blocks {ref}'s {connector['direction']} path by {_r(v)} mm^3" for n, v in hits)
                             or f"{ref}'s {connector['direction']} path ({_r(b[0] - a[0])} x {_r(b[1] - a[1])} x {_r(b[2] - a[2])} mm) is open",
                             measured=[{"object": n, "volume": _r(v)} for n, v in hits]))
    for footprint in footprints:
        ref = footprint.get("reference")
        if ref in modelled or footprint.get("excludeFromBom") or footprint.get("dnp") or "MountingHole" in str(footprint.get("libId") or ""):
            continue
        point = placement.multVec(Vector(footprint["x"], -footprint["y"], top))
        checks.append(_check(f"unmodelled-{ref}", "unknown",
                             f"{ref} ({footprint.get('libId')}) has no 3D model in the STEP: collisions and clearance around ({_r(point.x)}, {_r(point.y)}) are unknown",
                             measured=[_r(point.x), _r(point.y), _r(point.z)]))
    out = req["out"]
    os.makedirs(os.path.join(out, "fit"), exist_ok=True)
    assembly = FreeCAD.newDocument("Assembly")
    parts = []
    for obj in enclosure:
        item = assembly.addObject("Part::Feature", obj.Name)
        item.Shape = obj.Shape.copy()
        parts.append(item)
    board_obj = assembly.addObject("Part::Feature", "Board")
    board_obj.Shape = Part.makeCompound([placed_body, *placed_copper])
    parts.append(board_obj)
    for footprint, shape in components:
        item = assembly.addObject("Part::Feature", "C_" + "".join(ch if ch.isalnum() else "_" for ch in footprint["reference"]))
        item.Label = footprint["reference"]
        item.Shape = shape
        parts.append(item)
    assembly.recompute()
    fcstd = os.path.join(out, "fit", "assembly.FCStd")
    step = os.path.join(out, "fit", "assembly.step")
    assembly.saveAs(fcstd)
    Import.export(parts, step)
    # A lid would hide the board: the drawing leaves out enclosure solids that lie wholly above it.
    shown = [p for p in parts if not (p.Name in {o.Name for o in enclosure} and p.Shape.BoundBox.ZMin >= top - 1e-6)]
    drawn, scale = vera_drawing.write(assembly, shown, out, {"name": "board fit", "run": req["runId"], "freecad": facts.version(),
                                                            "tool": req["tool"], "template": "fit", "bbox": _box(Part.makeCompound([p.Shape for p in shown]))})
    solids = sum(len(p.Shape.Solids) for p in parts)
    reread = Part.Shape()
    reread.read(step)
    details = {"placement": {"origin": [_r(datum.x), _r(datum.y), _r(datum.z)], "rotation": req["rotation"], "source": source,
                             "bodyBox": {"step": _box(body), "placed": _box(placed_body)}},
               "components": [{**_component(fp, placement, bb), "modelled": True, "bbox": _box(s)} for fp, s in components]
               + [{**_component(fp, placement, bb), "modelled": False} for fp in footprints if fp["reference"] not in modelled],
               "assembly": {"solids": solids, "enclosureSolids": sum(len(p.Shape.Solids) for p in parts[:len(enclosure)]),
                            "boardSolids": solids - sum(len(p.Shape.Solids) for p in parts[:len(enclosure)]), "stepSolids": len(reread.Solids)}}
    FreeCAD.closeDocument(board_doc.Name)
    return {"freecad": facts.version(), "objects": facts.objects(enc), "checks": checks, "diagnostics": diagnostics, "fit": details,
            "files": [("fit/assembly.FCStd", "assembly-fcstd"), ("fit/assembly.step", "assembly-step"), *drawn], "scale": scale}
