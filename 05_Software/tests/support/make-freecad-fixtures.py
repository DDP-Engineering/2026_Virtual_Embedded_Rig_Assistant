# Writes the FCStd fixtures of tests/fixtures/freecad with FreeCAD 1.1:
#   VERA_FIXTURE_DIR=<folder> freecadcmd --safe-mode make-freecad-fixtures.py
import os

import FreeCAD
import Part
import Sketcher
import Draft

folder = os.environ["VERA_FIXTURE_DIR"]

doc = FreeCAD.newDocument("DraftWire")
sheet = doc.addObject("Spreadsheet::Sheet", "Parameters")
sheet.set("A1", "length")
sheet.set("B1", "25 mm")
sheet.setAlias("B1", "length")
wire = Draft.make_wire([FreeCAD.Vector(0, 0, 0), FreeCAD.Vector(25, 0, 0), FreeCAD.Vector(25, 10, 0)])
box = doc.addObject("Part::Box", "Block")
box.setExpression("Length", "Parameters.length")
box.Width = 10
box.Height = 5
doc.recompute()
doc.saveAs(os.path.join(folder, "draft-wire.FCStd"))
FreeCAD.closeDocument(doc.Name)

doc = FreeCAD.newDocument("Beam")
beam = doc.addObject("Part::Box", "Beam")
beam.Length = 100
beam.Width = 10
beam.Height = 10
doc.recompute()
doc.saveAs(os.path.join(folder, "beam.FCStd"))
FreeCAD.closeDocument(doc.Name)

doc = FreeCAD.newDocument("ConflictSketch")
sketch = doc.addObject("Sketcher::SketchObject", "Profile")
sketch.addGeometry(Part.LineSegment(FreeCAD.Vector(0, 0, 0), FreeCAD.Vector(10, 0, 0)))
sketch.addConstraint(Sketcher.Constraint("DistanceX", 0, 1, 0, 2, 10))
sketch.renameConstraint(0, "length")
sketch.addConstraint(Sketcher.Constraint("DistanceX", 0, 1, 0, 2, 12))
doc.recompute()
doc.saveAs(os.path.join(folder, "conflict-sketch.FCStd"))
FreeCAD.closeDocument(doc.Name)
