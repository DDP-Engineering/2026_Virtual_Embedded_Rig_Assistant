# FreeCAD scripts by technique

Read the part you need; do not copy a shape that the user did not ask for. Each example ran with every supported
FreeCAD version, and its request declares dimensions that were calculated by hand.

Every script gets `doc`, `parameters`, `App` (also as `FreeCAD`), `Part` and `Vector`; import any other FreeCAD module
yourself. It is one file: it cannot import a file beside it. Lengths are in mm, angles in degrees.

- `parameters.length("width")` and `parameters.angle("tilt")` insist on a unit in the request ("40 mm", "15 deg");
  `parameters["count"]` returns a number, text or boolean as it is, `parameters.get("name", default)` an optional one.
- Give every object a short name that says what it is. The names appear in checks, pictures and differences.
- Keep dimensions changeable: put them into a sheet named `Parameters` and bind properties to it with expressions, or
  name the constraints of a sketch. `modify` and the user can then change one number later.
- `Part::Fillet` and `Part::Chamfer` keep their sizes as numbers that no expression can drive. Set them from `parameters`, leave them
  out of the sheet, and use the script again for another size; or use a PartDesign chamfer or fillet, whose size follows an expression.
- Another file that links an object keeps its old shape when the script makes a new object from it. Ask before you change a model that other files link,
  and tell the user which object is the finished part now.
- Move an object with `doc.Hole2.Placement.Base.x = 72`; set the parameter instead when an expression drives its place. A cross hole is a
  cylinder turned with `App.Placement(Vector(0, 20, 10), App.Rotation(Vector(1, 0, 0), 90))`, longer than the part and cut from it.
- Choose faces and edges by position, direction or size, never by a remembered number such as `Edge7`: numbers move when
  the shape changes. Look for them after `doc.recompute()`.
- Use FreeCAD's own object types. An object with a class of the script is refused, because it cannot be opened again.

## Plate with a slot and countersunk holes: solids, cuts, a sheet with expressions

```python
sheet = doc.addObject("Spreadsheet::Sheet", "Parameters")
for row, name in enumerate(("length", "width", "thickness", "hole", "head", "inset", "slotLength", "slotWidth"), 1):
    sheet.set(f"A{row}", name)
    sheet.set(f"B{row}", f"={parameters.length(name)} mm")
    sheet.setAlias(f"B{row}", name)
doc.recompute()


def solid(kind, name, **expressions):
    obj = doc.addObject(kind, name)
    for path, expression in expressions.items():
        obj.setExpression(path.replace("_", "."), expression)
    return obj


plate = solid("Part::Box", "Plate", Length="Parameters.length", Width="Parameters.width", Height="Parameters.thickness")
tools = []
for index, (x, y) in enumerate((("inset", "inset"), ("length - Parameters.inset", "inset"), ("inset", "width - Parameters.inset"),
                                ("length - Parameters.inset", "width - Parameters.inset")), 1):
    place = {"Placement_Base_x": f"Parameters.{x}", "Placement_Base_y": f"Parameters.{y}"}
    tools.append(solid("Part::Cylinder", f"Hole{index}", Radius="Parameters.hole / 2", Height="Parameters.thickness", **place))
    # A 90 degree countersink that ends in the top face
    tools.append(solid("Part::Cone", f"Sink{index}", Radius1="Parameters.hole / 2", Radius2="Parameters.head / 2",
                       Height="(Parameters.head - Parameters.hole) / 2",
                       Placement_Base_z="Parameters.thickness - (Parameters.head - Parameters.hole) / 2", **place))
middle = "Parameters.length / 2 {} (Parameters.slotLength - Parameters.slotWidth) / 2"
for name, sign in (("SlotLeft", "-"), ("SlotRight", "+")):
    tools.append(solid("Part::Cylinder", name, Radius="Parameters.slotWidth / 2", Height="Parameters.thickness",
                       Placement_Base_x=middle.format(sign), Placement_Base_y="Parameters.width / 2"))
tools.append(solid("Part::Box", "SlotMiddle", Length="Parameters.slotLength - Parameters.slotWidth", Width="Parameters.slotWidth",
                   Height="Parameters.thickness", Placement_Base_x=middle.format("-"),
                   Placement_Base_y="(Parameters.width - Parameters.slotWidth) / 2"))
cuts = doc.addObject("Part::MultiFuse", "Openings")
cuts.Shapes = tools
result = doc.addObject("Part::Cut", "MountingPlate")
result.Base, result.Tool = plate, cuts
```

```json
{"parameters": {"length": "80 mm", "width": "50 mm", "thickness": "6 mm", "hole": "4.5 mm", "head": "9 mm", "inset": "8 mm", "slotLength": "30 mm", "slotWidth": "8 mm"},
 "expect": {"size": [80, 50, 6], "volume": 22069.9, "solids": 1, "holes": [
  {"id": "front-left", "diameter": 4.5, "axis": "z", "position": [8, 8, 0]},
  {"id": "back-right", "diameter": 4.5, "axis": "z", "position": [72, 42, 0]},
  {"id": "slot-left", "diameter": 8, "axis": "z", "position": [29, 25, 0]}]}}
```

## Milled block: sketches with a pad, a pocket and a chamfer

```python
import Sketcher

sheet = doc.addObject("Spreadsheet::Sheet", "Parameters")
for row, name in enumerate(("length", "width", "height", "pocketLength", "pocketWidth", "pocketDepth", "chamfer"), 1):
    sheet.set(f"A{row}", name)
    sheet.set(f"B{row}", f"={parameters.length(name)} mm")
    sheet.setAlias(f"B{row}", name)
doc.recompute()
body = doc.addObject("PartDesign::Body", "Block")


def rectangle(name, length, width, height):
    """A rectangle around the z axis at a height, sized by two named constraints."""
    sketch = body.newObject("Sketcher::SketchObject", name)
    sketch.AttachmentSupport = [(body.Origin.OriginFeatures[3], "")]  # XY_Plane
    sketch.MapMode = "FlatFace"
    if height:
        sketch.setExpression("AttachmentOffset.Base.z", height)
    corners = [Vector(-5, -5, 0), Vector(5, -5, 0), Vector(5, 5, 0), Vector(-5, 5, 0)]
    for start, end in zip(corners, corners[1:] + corners[:1]):
        sketch.addGeometry(Part.LineSegment(start, end), False)
    for line in range(4):
        sketch.addConstraint(Sketcher.Constraint("Coincident", line, 2, (line + 1) % 4, 1))
        sketch.addConstraint(Sketcher.Constraint("Horizontal" if line % 2 == 0 else "Vertical", line))
    sketch.addConstraint(Sketcher.Constraint("Symmetric", 0, 1, 2, 1, -1, 1))  # opposite corners around the origin
    for label, kind, line, expression in (("length", "DistanceX", 0, length), ("width", "DistanceY", 1, width)):
        sketch.renameConstraint(sketch.addConstraint(Sketcher.Constraint(kind, line, 1, line, 2, 10)), label)
        sketch.setExpression(f"Constraints.{label}", expression)
    return sketch


pad = body.newObject("PartDesign::Pad", "Pad")
pad.Profile = rectangle("Outline", "Parameters.length", "Parameters.width", None)
pad.setExpression("Length", "Parameters.height")
doc.recompute()
pocket = body.newObject("PartDesign::Pocket", "Pocket")
pocket.Profile = rectangle("PocketOutline", "Parameters.pocketLength", "Parameters.pocketWidth", "Parameters.height")
pocket.setExpression("Length", "Parameters.pocketDepth")
doc.recompute()
shape, box = pocket.Shape, pocket.Shape.BoundBox
rim = [index for index, edge in enumerate(shape.Edges, 1)  # the four outer edges of the top face
       if edge.BoundBox.ZMin > box.ZMax - 0.001 and (max(abs(edge.CenterOfMass.x) - box.XMax, abs(edge.CenterOfMass.y) - box.YMax) > -0.001)]
chamfer = body.newObject("PartDesign::Chamfer", "Chamfer")
chamfer.Base = (pocket, [f"Edge{index}" for index in rim])
chamfer.setExpression("Size", "Parameters.chamfer")
```

```json
{"parameters": {"length": "50 mm", "width": "30 mm", "height": "12 mm", "pocketLength": "20 mm", "pocketWidth": "10 mm", "pocketDepth": "5 mm", "chamfer": "1 mm"},
 "expect": {"size": [50, 30, 12], "volume": 16921.3, "solids": 1}}
```

## Turned part: a sketch with named dimensions, revolved

```python
import Sketcher

steps = [(parameters.length("flangeDiameter"), parameters.length("flangeWidth")), (parameters.length("shaftDiameter"), parameters.length("shaftLength"))]
bore = parameters.length("bore") / 2
body = doc.addObject("PartDesign::Body", "Spacer")
sketch = body.newObject("Sketcher::SketchObject", "Profile")
sketch.AttachmentSupport = [(body.Origin.OriginFeatures[4], "")]  # XZ_Plane: sketch x is the radius, sketch y the axis
sketch.MapMode = "FlatFace"
(flange, width), (shaft, length) = steps
corners = [(bore, 0), (flange / 2, 0), (flange / 2, width), (shaft / 2, width), (shaft / 2, width + length), (bore, width + length)]
for start, end in zip(corners, corners[1:] + corners[:1]):
    sketch.addGeometry(Part.LineSegment(Vector(*start, 0), Vector(*end, 0)), False)
count = len(corners)
for line in range(count):
    sketch.addConstraint(Sketcher.Constraint("Coincident", line, 2, (line + 1) % count, 1))
    sketch.addConstraint(Sketcher.Constraint("Horizontal" if line % 2 == 0 else "Vertical", line))
sketch.addConstraint(Sketcher.Constraint("PointOnObject", 0, 1, -1))  # the lower face lies on the x axis
for name, kind, line, point, value in (("boreRadius", "DistanceX", 0, 1, bore), ("flangeRadius", "DistanceX", 0, 2, flange / 2),
                                       ("shaftRadius", "DistanceX", 2, 2, shaft / 2)):
    sketch.renameConstraint(sketch.addConstraint(Sketcher.Constraint(kind, -1, 1, line, point, value)), name)
sketch.renameConstraint(sketch.addConstraint(Sketcher.Constraint("DistanceY", 1, 1, 1, 2, width)), "flangeWidth")
sketch.renameConstraint(sketch.addConstraint(Sketcher.Constraint("DistanceY", 3, 1, 3, 2, length)), "shaftLength")
turned = body.newObject("PartDesign::Revolution", "Turned")
turned.Profile = sketch
turned.ReferenceAxis = (sketch, ["V_Axis"])
turned.Angle = 360
```

```json
{"parameters": {"flangeDiameter": "30 mm", "flangeWidth": "4 mm", "shaftDiameter": "16 mm", "shaftLength": "20 mm", "bore": "8 mm"},
 "expect": {"size": [30, 30, 24], "volume": 5642.3, "solids": 1, "holes": [{"id": "bore", "diameter": 8, "axis": "z", "position": [0, 0, 0]}]}}
```

## Repeated feature: a hole on a circle, repeated by a pattern

```python
import Sketcher

body = doc.addObject("PartDesign::Body", "Ring")
disc = body.newObject("PartDesign::AdditiveCylinder", "Disc")
disc.Radius, disc.Height = parameters.length("diameter") / 2, parameters.length("thickness")
centre = body.newObject("PartDesign::SubtractiveCylinder", "Centre")
centre.Radius, centre.Height = parameters.length("bore") / 2, parameters.length("thickness")
hole = body.newObject("PartDesign::SubtractiveCylinder", "Hole")
hole.Radius, hole.Height = parameters.length("hole") / 2, parameters.length("thickness")
hole.AttachmentOffset.Base = Vector(parameters.length("circle") / 2, 0, 0)
hole.Placement.Base = Vector(parameters.length("circle") / 2, 0, 0)
pattern = body.newObject("PartDesign::PolarPattern", "Holes")
pattern.Originals = [hole]
pattern.Axis = (body.Origin.OriginFeatures[2], [""])  # Z_Axis
pattern.Angle, pattern.Occurrences = 360, parameters["count"]
body.Tip = pattern
```

```json
{"parameters": {"diameter": "60 mm", "thickness": "5 mm", "bore": "20 mm", "circle": "42 mm", "hole": "5 mm", "count": 6},
 "expect": {"size": [60, 60, 5], "volume": 11977.3, "solids": 1, "holes": [
  {"id": "first", "diameter": 5, "axis": "z", "position": [21, 0, 0]}, {"id": "third", "diameter": 5, "axis": "z", "position": [-10.5, 18.18653, 0]}]}}
```

## Bent tube: a section swept along a path

```python
import math

outer, wall = parameters.length("diameter") / 2, parameters.length("wall")
leg, bend = parameters.length("leg"), parameters.length("bendRadius")
corner = Vector(bend, 0, leg)  # centre of a 90 degree bend from +z to +x
middle = corner + Vector(-bend * math.cos(math.pi / 4), 0, bend * math.sin(math.pi / 4))
path = Part.Wire([Part.makeLine(Vector(0, 0, 0), Vector(0, 0, leg)),
                  Part.Arc(Vector(0, 0, leg), middle, Vector(bend, 0, leg + bend)).toShape(),
                  Part.makeLine(Vector(bend, 0, leg + bend), Vector(bend + leg, 0, leg + bend))])
line = doc.addObject("Part::Feature", "Path")
line.Shape = path
solids = []
for name, radius in (("Outside", outer), ("Inside", outer - wall)):
    section = doc.addObject("Part::Circle", f"{name}Section")
    section.Radius = radius
    sweep = doc.addObject("Part::Sweep", name)
    sweep.Sections, sweep.Spine, sweep.Solid, sweep.Frenet = [section], line, True, True
    solids.append(sweep)
tube = doc.addObject("Part::Cut", "Tube")
tube.Base, tube.Tool = solids
```

```json
{"parameters": {"diameter": "12 mm", "wall": "1.5 mm", "leg": "40 mm", "bendRadius": "25 mm"},
 "expect": {"size": [71, 12, 71], "volume": 5901.5, "solids": 1}}
```

## Tray with thin walls: hollowing, and rounding edges chosen by direction

```python
block = doc.addObject("Part::Box", "Block")
block.Length, block.Width, block.Height = (parameters.length(name) for name in ("length", "width", "height"))
doc.recompute()
upright = [index for index, edge in enumerate(block.Shape.Edges, 1)
           if isinstance(edge.Curve, Part.Line) and abs(edge.tangentAt(edge.FirstParameter).z) > 0.999]
rounded = doc.addObject("Part::Fillet", "Rounded")
rounded.Base = block
radius = parameters.length("corner")
rounded.Edges = [(index, radius, radius) for index in upright]
doc.recompute()
top = max(range(len(rounded.Shape.Faces)), key=lambda index: rounded.Shape.Faces[index].CenterOfMass.z) + 1
tray = doc.addObject("Part::Thickness", "Tray")
tray.Faces = (rounded, [f"Face{top}"])
tray.Value = -parameters.length("wall")  # negative: the wall grows inwards
tray.Join = 2  # sharp corners at the floor
```

```json
{"parameters": {"length": "70 mm", "width": "45 mm", "height": "20 mm", "corner": "6 mm", "wall": "2 mm"},
 "expect": {"size": [70, 45, 20], "volume": 13921.2, "solids": 1}}
```

## Several parts: a body cut by a solid, and a second body in its place

Every part that is not used by another one is a result of its own, with its own picture. Say how many you expect. A solid
that another one is made from is used up, also as the tool of a cut: to keep a key and cut its slot, cut with a copy
(`slot = doc.addObject("Part::Feature", "Slot")`, `slot.Shape = key.Shape`). An `App::Link` is left out of checks, pictures and STEP.

```python
block = doc.addObject("PartDesign::Body", "Block")
raw = block.newObject("PartDesign::AdditiveBox", "Raw")
raw.Length, raw.Width, raw.Height = parameters.length("side"), parameters.length("side"), parameters.length("height")
centre = Vector(parameters.length("side") / 2, parameters.length("side") / 2, 0)
bore = doc.addObject("Part::Cylinder", "Bore")
bore.Radius, bore.Height, bore.Placement.Base = parameters.length("bore") / 2, parameters.length("height"), centre
hub = doc.addObject("Part::Cut", "Hub")  # uses the body up: only Hub is a result
hub.Base, hub.Tool = block, bore
pin = doc.addObject("PartDesign::Body", "Pin")
rod = pin.newObject("PartDesign::AdditiveCylinder", "Rod")
rod.Radius, rod.Height = parameters.length("pin") / 2, parameters.length("pinLength")
pin.Placement.Base = centre - Vector(0, 0, (parameters.length("pinLength") - parameters.length("height")) / 2)
```

```json
{"parameters": {"side": "40 mm", "height": "20 mm", "bore": "10 mm", "pin": "9.8 mm", "pinLength": "30 mm"},
 "expect": {"size": [40, 40, 30], "volume": 32692.1, "solids": 2, "holes": [{"id": "bore", "diameter": 10, "axis": "z", "position": [20, 20, 0]}]}}
```

## Change an existing model: add holes and leave the rest

Run it with `--model`. The new cut takes the old result as its base; nothing else changes, and the difference shows it.

```python
target = doc.getObject(parameters["object"])
box = target.Shape.BoundBox
tools = []
for index, x in enumerate((parameters.length("firstX"), parameters.length("secondX")), 1):
    drill = doc.addObject("Part::Cylinder", f"Drill{index}")
    drill.Radius, drill.Height = parameters.length("hole") / 2, box.ZLength + 2
    drill.Placement.Base = Vector(x, parameters.length("y"), box.ZMin - 1)
    tools.append(drill)
drills = doc.addObject("Part::MultiFuse", "Drills")
drills.Shapes = tools
drilled = doc.addObject("Part::Cut", "Drilled")
drilled.Base, drilled.Tool = target, drills
```

```json
{"parameters": {"object": "MountingPlate", "hole": "3.2 mm", "firstX": "20 mm", "secondX": "60 mm", "y": "10 mm"},
 "expect": {"size": [80, 50, 6], "volume": 21973.3, "solids": 1, "holes": [
  {"id": "first", "diameter": 3.2, "axis": "z", "position": [20, 10, 0]}, {"id": "second", "diameter": 3.2, "axis": "z", "position": [60, 10, 0]}]}}
```
