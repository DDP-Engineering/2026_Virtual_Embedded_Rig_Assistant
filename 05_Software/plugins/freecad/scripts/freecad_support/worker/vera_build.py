"""Builds the adaptor's templates as parametric FreeCAD documents (runs inside FreeCAD).

Every dimension is an expression on the `Parameters` spreadsheet; the geometry is Part primitives and booleans, and
rounded corners are unions of boxes and cylinders, so no feature refers to an edge whose number could change on a
recompute."""
import json

from FreeCAD import Placement, Rotation, Vector

import vera_templates as templates

P = "Parameters."
TO_Y = Rotation(Vector(1, 0, 0), -90)  # cylinder axis Z -> +Y
TO_X = Rotation(Vector(0, 1, 0), 90)   # cylinder axis Z -> +X


class Builder:
    def __init__(self, doc):
        self.doc = doc

    def _expr(self, obj, prop, expression):
        obj.setExpression(prop, str(expression))

    def _place(self, obj, x, y, z, rotation=None):
        obj.Placement = Placement(Vector(0, 0, 0), rotation or Rotation())
        self._expr(obj, ".Placement.Base.x", x)
        self._expr(obj, ".Placement.Base.y", y)
        self._expr(obj, ".Placement.Base.z", z)

    def box(self, name, length, width, height, x, y, z):
        obj = self.doc.addObject("Part::Box", name)
        self._expr(obj, "Length", length)
        self._expr(obj, "Width", width)
        self._expr(obj, "Height", height)
        self._place(obj, x, y, z)
        return obj

    def cylinder(self, name, radius, height, x, y, z, rotation=None):
        obj = self.doc.addObject("Part::Cylinder", name)
        self._expr(obj, "Radius", radius)
        self._expr(obj, "Height", height)
        self._place(obj, x, y, z, rotation)
        return obj

    def fuse(self, name, shapes):
        if len(shapes) == 1:
            return shapes[0]
        obj = self.doc.addObject("Part::MultiFuse", name)
        obj.Shapes = shapes
        obj.Refine = True
        return obj

    def cut(self, name, base, tool):
        obj = self.doc.addObject("Part::Cut", name)
        obj.Base = base
        obj.Tool = tool
        obj.Refine = True
        return obj

    def refine(self, name, source):
        """A refined copy of `source` under the result name a template promises."""
        obj = self.doc.addObject("Part::Refine", name)
        obj.Source = source
        return obj

    def prism(self, name, length, width, height, x, y, z, radius):
        """A box whose vertical edges are rounded with `radius` (an expression), or a plain box for radius None."""
        if radius is None:
            return self.box(name, length, width, height, x, y, z)
        r = f"({radius})"
        bx = self.box(f"{name}X", length, f"({width}) - 2 * {r}", height, x, f"({y}) + {r}", z)
        by = self.box(f"{name}Y", f"({length}) - 2 * {r}", width, height, f"({x}) + {r}", y, z)
        corners = [(f"({x}) + {r}", f"({y}) + {r}"), (f"({x}) + ({length}) - {r}", f"({y}) + {r}"),
                   (f"({x}) + {r}", f"({y}) + ({width}) - {r}"), (f"({x}) + ({length}) - {r}", f"({y}) + ({width}) - {r}")]
        cylinders = [self.cylinder(f"{name}C{i}", radius, height, cx, cy, z) for i, (cx, cy) in enumerate(corners, 1)]
        return self.fuse(name, [bx, by, *cylinders])


def spreadsheet(doc, template, params, shape):
    sheet = doc.addObject("Spreadsheet::Sheet", "Parameters")
    row = 1
    for alias, value in templates.aliases(template, params):
        sheet.set(f"A{row}", alias)
        # A leading minus makes the spreadsheet read text; a numeric formula keeps it a length.
        sheet.set(f"B{row}", f"{value:.12g} mm" if value >= 0 else f"={value:.12g} mm")
        sheet.setAlias(f"B{row}", alias)
        row += 1
    for alias, formula in templates.derived(template, shape):
        sheet.set(f"A{row}", alias)
        sheet.set(f"B{row}", formula)
        sheet.setAlias(f"B{row}", alias)
        row += 1
    meta = dict(doc.Meta or {})
    meta["vera-template"] = json.dumps({"template": template, "version": 1, "structure": shape})
    doc.Meta = meta
    doc.recompute()
    return sheet


def build(doc, template, params):
    shape = templates.structure(template, params)
    spreadsheet(doc, template, params, shape)
    if template == "enclosure":
        _enclosure(Builder(doc), params, shape)
    else:
        _bracket(Builder(doc), params, shape)
    doc.recompute()
    return shape


def _enclosure(b, p, shape):
    round_corners = shape["corners"] == "round"
    outer_r = P + "cornerRadius" if round_corners else None
    inner_r = P + "innerRadius" if round_corners else None
    outer = b.prism("BaseOuter", P + "outerLength", P + "outerWidth", P + "baseHeight", "0 mm", "0 mm", "0 mm", outer_r)
    cavity = b.prism("Cavity", P + "innerLength", P + "innerWidth", f"{P}innerHeight + 1 mm", P + "wall", P + "wall",
                     P + "floorThickness", inner_r)
    shell = b.cut("Shell", outer, cavity)
    standoffs, tools = [], []
    for i in range(1, shape["holes"] + 1):
        x, y = f"{P}boardX + {P}hole{i}X", f"{P}boardY + {P}hole{i}Y"
        standoffs.append(b.cylinder(f"Standoff{i}", f"{P}standoffDiameter / 2", f"{P}standoffHeight + 0.5 mm", x, y,
                                    f"{P}floorThickness - 0.5 mm"))
        tools.append(b.cylinder(f"Pilot{i}", f"{P}screwHole / 2", f"{P}standoffHeight + 1 mm", x, y, P + "floorThickness"))
    lid_tools = []
    for cut in shape["cutouts"]:
        i = cut["id"]
        rect = cut["shape"] == "rect"
        span = f"{P}{i}Width" if rect else f"{P}{i}Diameter"
        rise = f"{P}{i}Height" if rect else f"{P}{i}Diameter"
        if cut["wall"] == "lid":
            cx, cy = f"{P}boardX + {P}{i}Position", f"{P}boardY + {P}{i}Elevation"
            z = f"{P}baseHeight - 1 mm"
            depth = f"{P}lidThickness + 2 mm"
            if rect:
                lid_tools.append(b.box(f"Cut_{i}", span, rise, depth, f"{cx} - {span} / 2", f"{cy} - {rise} / 2", z))
            else:
                lid_tools.append(b.cylinder(f"Cut_{i}", f"{span} / 2", depth, cx, cy, z))
            continue
        along = (f"{P}boardX" if cut["wall"] in ("front", "back") else f"{P}boardY") + f" + {P}{i}Position"
        cz = f"{P}boardTop + {P}{i}Elevation"
        depth = f"{P}wall + 1.1 mm"
        start = {"front": "-1 mm", "back": f"{P}outerWidth - {P}wall - 0.1 mm",
                 "left": "-1 mm", "right": f"{P}outerLength - {P}wall - 0.1 mm"}[cut["wall"]]
        if cut["wall"] in ("front", "back"):
            if rect:
                tools.append(b.box(f"Cut_{i}", span, depth, rise, f"{along} - {span} / 2", start, f"{cz} - {rise} / 2"))
            else:
                tools.append(b.cylinder(f"Cut_{i}", f"{span} / 2", depth, along, start, cz, TO_Y))
        else:
            if rect:
                tools.append(b.box(f"Cut_{i}", depth, span, rise, start, f"{along} - {span} / 2", f"{cz} - {rise} / 2"))
            else:
                tools.append(b.cylinder(f"Cut_{i}", f"{span} / 2", depth, start, along, cz, TO_X))
    body_name = "Body" if tools else "Base"
    body = b.fuse(body_name, [shell, *standoffs]) if standoffs else shell
    if tools:
        b.cut("Base", body, b.fuse("BaseTools", tools))
    elif body.Name != "Base":
        b.refine("Base", body)
    plate_name = "LidPlate" if lid_tools else "Lid"
    plate = b.prism(plate_name, P + "outerLength", P + "outerWidth", P + "lidThickness", "0 mm", "0 mm", P + "baseHeight", outer_r)
    if lid_tools:
        b.cut("Lid", plate, b.fuse("LidTools", lid_tools))


def _bracket(b, p, shape):
    leg_a = b.box("LegA", P + "legA", P + "width", P + "thickness", "0 mm", "0 mm", "0 mm")
    leg_b = b.box("LegB", P + "thickness", P + "width", P + "legB", "0 mm", "0 mm", "0 mm")
    body = b.fuse("Legs", [leg_a, leg_b])
    if shape["bend"] == "round":
        block = b.box("CornerBlock", P + "outerRadius", P + "width", P + "outerRadius", "0 mm", "0 mm", "0 mm")
        round_ = b.cylinder("CornerRound", P + "outerRadius", f"{P}width + 2 mm", P + "outerRadius", "-1 mm", P + "outerRadius", TO_Y)
        rounded = b.cut("Rounded", body, b.cut("CornerWaste", block, round_))
        inner = b.box("BendBlock", P + "bendRadius", P + "width", P + "bendRadius", P + "thickness", "0 mm", P + "thickness")
        hollow = b.cylinder("BendRound", P + "bendRadius", f"{P}width + 2 mm", P + "outerRadius", "-1 mm", P + "outerRadius", TO_Y)
        body = b.fuse("Bent", [rounded, b.cut("BendFillet", inner, hollow)])
    holes = []
    for hole in shape["holes"]:
        i = hole["id"]
        across = f"{P}width / 2 + {P}{i}Offset"
        if hole["leg"] == "A":
            holes.append(b.cylinder(f"Hole_{i}", f"{P}{i}Diameter / 2", f"{P}thickness + 2 mm", f"{P}{i}Position", across, "-1 mm"))
        else:
            holes.append(b.cylinder(f"Hole_{i}", f"{P}{i}Diameter / 2", f"{P}thickness + 2 mm", "-1 mm", across, f"{P}{i}Position", TO_X))
    if holes:
        b.cut("Bracket", body, b.fuse("Holes", holes))
    else:
        b.refine("Bracket", body)

