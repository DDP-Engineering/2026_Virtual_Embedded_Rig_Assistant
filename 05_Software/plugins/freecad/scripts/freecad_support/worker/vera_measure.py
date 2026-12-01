"""Checks of a template-made candidate (runs inside FreeCAD). Each check measures the geometry FreeCAD computed -
ray sections, cylindrical faces, volumes - and compares it with the value vera_templates.expected() derived from the
request alone, so a wrong expression or boolean shows as a failed check."""
import math

import Part
from FreeCAD import Vector

LENGTH_TOL = 1e-3
VOLUME_TOL = 1e-6  # relative


def _check(cid, ok, expected=None, measured=None, tolerance=None, detail=""):
    item = {"id": cid, "status": "pass" if ok else "fail", "detail": detail}
    if expected is not None:
        item["expected"] = expected
    if measured is not None:
        item["measured"] = measured
    if tolerance is not None:
        item["tolerance"] = tolerance
    return item


def _r(value):
    return round(float(value), 6)


def segments(shape, start, end):
    """Intervals (distance from start) where the segment start..end runs inside `shape`, sorted."""
    p0, p1 = Vector(*start), Vector(*end)
    direction = p1 - p0
    length = direction.Length
    direction.normalize()
    common = shape.common(Part.LineSegment(p0, p1).toShape())
    out = []
    for edge in common.Edges:
        a = (edge.Vertexes[0].Point - p0).dot(direction)
        b = (edge.Vertexes[-1].Point - p0).dot(direction)
        out.append((min(a, b), max(a, b)))
    out.sort()
    merged = []
    for a, b in out:
        if merged and a <= merged[-1][1] + 1e-7:
            merged[-1] = (merged[-1][0], max(merged[-1][1], b))
        else:
            merged.append((a, b))
    return [(a, b) for a, b in merged if b - a > 1e-7 and b <= length + 1e-6]


def gap_around(shape, start, end, at):
    """Length and centre (distance from start) of the empty interval containing `at` on the ray, or None."""
    inside = segments(shape, start, end)
    total = math.dist(start, end)
    edges = [0.0] + [v for seg in inside for v in seg] + [total]
    for i in range(0, len(edges) - 1, 2):
        lo, hi = edges[i], edges[i + 1]
        if lo - 1e-7 <= at <= hi + 1e-7:
            return hi - lo, (lo + hi) / 2
    return None


def cylinders(shape, radius, axis):
    """Centres of the cylindrical faces of `radius` whose axis is parallel to `axis` (0 x, 1 y, 2 z)."""
    out = []
    for face in shape.Faces:
        surface = face.Surface
        if not isinstance(surface, Part.Cylinder) or abs(surface.Radius - radius) > LENGTH_TOL:
            continue
        direction = [abs(surface.Axis.x), abs(surface.Axis.y), abs(surface.Axis.z)]
        if direction[axis] < 1 - 1e-6:
            continue
        centre = [surface.Center.x, surface.Center.y, surface.Center.z]
        out.append([c for i, c in enumerate(centre) if i != axis])
    return out


def _nearest(found, target):
    if not found:
        return None, math.inf
    best = min(found, key=lambda c: math.dist(c, target))
    return best, math.dist(best, target)


def validity(obj, single=True):
    shape = obj.Shape
    problems = []
    if not shape.isValid():
        problems.append("the shape is not valid")
    try:
        shape.check(True)
    except Exception as error:  # noqa: BLE001 - OCC reports its findings as an exception
        problems.append(str(error).strip()[:300] or "the boolean check failed")
    if single and len(shape.Solids) != 1:
        problems.append(f"{len(shape.Solids)} solids instead of 1")
    open_solids = [i for i, solid in enumerate(shape.Solids, 1) if not solid.isClosed()]
    if open_solids:
        problems.append(f"solids {open_solids} are not closed")
    return _check(f"valid-{obj.Name}", not problems, detail="; ".join(problems) or f"{len(shape.Solids)} closed, valid solid(s)")


def _volume(obj, expected):
    measured = obj.Shape.Volume
    ok = abs(measured - expected) <= VOLUME_TOL * max(abs(expected), 1.0)
    return _check(f"volume-{obj.Name}", ok, _r(expected), _r(measured), "1e-6 relative", "mm^3, from the request's dimensions")


def enclosure(doc, exp):
    base, lid = doc.getObject("Base"), doc.getObject("Lid")
    checks = [validity(base), validity(lid)]
    f = exp["frame"]
    lo, wo, hb = exp["outer"]
    bb = base.Shape.BoundBox
    size = [bb.XLength, bb.YLength, bb.ZLength]
    checks.append(_check("outer-size", all(abs(a - b) <= LENGTH_TOL for a, b in zip(size, exp["outer"])) and abs(bb.XMin) + abs(bb.YMin) + abs(bb.ZMin) <= LENGTH_TOL,
                         [_r(v) for v in exp["outer"]], [_r(v) for v in size], LENGTH_TOL, "outer length, width and base height in mm"))
    lb = lid.Shape.BoundBox
    checks.append(_check("lid-position", abs(lb.ZMin - exp["lidZ"][0]) <= LENGTH_TOL and abs(lb.ZMax - exp["lidZ"][1]) <= LENGTH_TOL,
                         [_r(v) for v in exp["lidZ"]], [_r(lb.ZMin), _r(lb.ZMax)], LENGTH_TOL, "lid bottom and top in mm"))
    checks += [_volume(base, exp["volumes"]["Base"]), _volume(lid, exp["volumes"]["Lid"])]
    cuts = [c for c in exp["cutouts"] if c["wall"] != "lid"]

    def free(axis_value, wall, z):
        """Whether a ray at `axis_value` along the wall, height z, misses every cutout of that wall."""
        for c in cuts:
            if c["wall"] != wall:
                continue
            along = c["centre"][0] if wall in ("front", "back") else c["centre"][1]
            if abs(axis_value - along) <= c["span"] / 2 + 0.5 and abs(z - c["centre"][2]) <= c["height"] / 2 + 0.5:
                return False
        return True

    # Walls: rays above the standoffs, at the first position along each wall that misses the cutouts.
    z = (f["boardTop"] if "boardTop" in f else f["boardZ"]) + (hb - f["boardZ"]) / 2
    walls, clearances = {}, {}
    zb = f["boardZ"] + exp["board"]["size"][2] / 2
    for wall, axis in (("left", 0), ("right", 0), ("front", 1), ("back", 1)):
        span = wo if axis == 0 else lo
        for fraction in (0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9):
            position = span * fraction
            if free(position, wall, z) and free(position, wall, zb):
                break
        else:
            walls[wall] = clearances[wall] = None
            continue
        if axis == 0:
            ray = ((-1, position, z), (lo + 1, position, z))
            ray_b = ((-1, position, zb), (lo + 1, position, zb))
        else:
            ray = ((position, -1, z), (position, wo + 1, z))
            ray_b = ((position, -1, zb), (position, wo + 1, zb))
        inside = segments(base.Shape, *ray)
        inside_b = segments(base.Shape, *ray_b)
        if not inside or not inside_b:
            walls[wall] = clearances[wall] = None
            continue
        first, last = (inside[0], inside[-1])
        seg = first if wall in ("left", "front") else last
        walls[wall] = seg[1] - seg[0]
        # Board clearance: the inner face at board height against the board's edge.
        seg_b = inside_b[0] if wall in ("left", "front") else inside_b[-1]
        origin = exp["board"]["origin"]
        board_lo = origin[0] if axis == 0 else origin[1]
        board_hi = board_lo + (exp["board"]["size"][0] if axis == 0 else exp["board"]["size"][1])
        inner_face = seg_b[1] - 1 if wall in ("left", "front") else seg_b[0] - 1
        clearances[wall] = board_lo - inner_face if wall in ("left", "front") else inner_face - board_hi
    measured = {k: (None if v is None else _r(v)) for k, v in walls.items()}
    checks.append(_check("wall-thickness", all(v is not None and abs(v - exp["wall"]) <= LENGTH_TOL for v in walls.values()),
                         exp["wall"], measured, LENGTH_TOL, "ray sections through the four walls above the board"))
    measured = {k: (None if v is None else _r(v)) for k, v in clearances.items()}
    checks.append(_check("board-clearance", all(v is not None and abs(v - exp["clearance"]) <= LENGTH_TOL for v in clearances.values()),
                         exp["clearance"], measured, LENGTH_TOL, "board edge to inner wall at board height"))
    origin, sz = exp["board"]["origin"], exp["board"]["size"]
    board = Part.makeBox(sz[0], sz[1], sz[2], Vector(*origin))
    overlap = board.common(base.Shape).Volume + board.common(lid.Shape).Volume
    checks.append(_check("board-collision", overlap <= 1e-6, 0, _r(overlap), 1e-6, "board volume inside the enclosure's material, mm^3"))
    # Floor: a vertical ray through the cavity away from the standoffs.
    spot = None
    for fx in (0.5, 0.3, 0.7, 0.4, 0.6):
        for fy in (0.5, 0.3, 0.7):
            x, y = lo * fx, wo * fy
            if all(math.dist((x, y), s) > exp["standoffDiameter"] / 2 + 0.5 for s in exp["standoffs"]):
                spot = (x, y)
                break
        if spot:
            break
    if spot:
        inside = segments(base.Shape, (spot[0], spot[1], -1), (spot[0], spot[1], hb + 1))
        floor = inside[0][1] - inside[0][0] if inside else None
        checks.append(_check("floor-thickness", floor is not None and abs(floor - exp["floor"]) <= LENGTH_TOL, exp["floor"],
                             None if floor is None else _r(floor), LENGTH_TOL, f"vertical ray at ({_r(spot[0])}, {_r(spot[1])})"))
    pilots = cylinders(base.Shape, exp["screwHole"] / 2, 2)
    posts = cylinders(base.Shape, exp["standoffDiameter"] / 2, 2)
    for index, target in enumerate(exp["standoffs"], 1):
        hole, d_hole = _nearest(pilots, target)
        post, d_post = _nearest(posts, target)
        checks.append(_check(f"standoff-{index}", d_hole <= LENGTH_TOL and d_post <= LENGTH_TOL, [_r(v) for v in target],
                             None if hole is None else [_r(v) for v in hole], LENGTH_TOL,
                             f"pilot hole {exp['screwHole']} mm and standoff {exp['standoffDiameter']} mm axes (x, y)"))
    for cut in exp["cutouts"]:
        checks.append(_cutout(base if cut["wall"] != "lid" else lid, cut, lo, wo, exp))
    return checks


def _cutout(obj, cut, lo, wo, exp):
    cx, cy, cz = cut["centre"]
    wall = cut["wall"]
    if wall in ("front", "back"):
        along = ((-1, cy, cz), (lo + 1, cy, cz), cx + 1)
        across = ((cx, cy, -1), (cx, cy, exp["outer"][2] + 1), cz + 1)
    elif wall in ("left", "right"):
        along = ((cx, -1, cz), (cx, wo + 1, cz), cy + 1)
        across = ((cx, cy, -1), (cx, cy, exp["outer"][2] + 1), cz + 1)
    else:
        along = ((-1, cy, cz), (lo + 1, cy, cz), cx + 1)
        across = ((cx, -1, cz), (cx, wo + 1, cz), cy + 1)
    first = gap_around(obj.Shape, along[0], along[1], along[2])
    second = gap_around(obj.Shape, across[0], across[1], across[2])
    expected = [_r(cut["span"]), _r(cut["height"])]
    measured = [None if first is None else _r(first[0]), None if second is None else _r(second[0])]
    centred = first is not None and second is not None and abs(first[1] - along[2]) <= LENGTH_TOL and abs(second[1] - across[2]) <= LENGTH_TOL
    ok = centred and all(m is not None and abs(m - e) <= LENGTH_TOL for m, e in zip(measured, expected))
    return _check(f"cutout-{cut['id']}", ok, expected, measured, LENGTH_TOL,
                  f"opening ({'width x height' if cut['shape'] == 'rect' else 'diameter, two directions'}) through the {wall}, centred at {[_r(v) for v in cut['centre']]}")


def bracket(doc, exp):
    body = doc.getObject("Bracket")
    checks = [validity(body)]
    bb = body.Shape.BoundBox
    measured = [bb.XMin, bb.YMin, bb.ZMin, bb.XMax, bb.YMax, bb.ZMax]
    checks.append(_check("bbox", all(abs(a - b) <= LENGTH_TOL for a, b in zip(measured, exp["bbox"])), [_r(v) for v in exp["bbox"]],
                         [_r(v) for v in measured], LENGTH_TOL, "bounding box in mm"))
    checks.append(_volume(body, exp["volume"]))
    for hole in exp["holes"]:
        found = cylinders(body.Shape, hole["diameter"] / 2, 2 if hole["leg"] == "A" else 0)
        best, distance = _nearest(found, hole["axis"])
        checks.append(_check(f"hole-{hole['id']}", distance <= LENGTH_TOL, [_r(v) for v in hole["axis"]],
                             None if best is None else [_r(v) for v in best], LENGTH_TOL,
                             f"{hole['diameter']} mm hole axis on leg {hole['leg']} ({'x, y' if hole['leg'] == 'A' else 'y, z'})"))
    bend = exp["bend"]
    if bend["inner"] > 0:
        for cid, radius in (("bend-inner", bend["inner"]), ("bend-outer", bend["outer"])):
            best, distance = _nearest(cylinders(body.Shape, radius, 1), bend["outerCentre"])
            checks.append(_check(cid, distance <= LENGTH_TOL, [_r(v) for v in bend["outerCentre"]],
                                 None if best is None else [_r(v) for v in best], LENGTH_TOL, f"{radius} mm bend axis (x, z)"))
    return checks
