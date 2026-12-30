sheet = doc.addObject("Spreadsheet::Sheet", "Parameters")
for row, name in enumerate(("length", "width", "thickness", "bossDiameter", "bossHeight", "hole", "capThickness"), 1):
    sheet.set(f"A{row}", name)
    sheet.set(f"B{row}", f"={parameters.length(name)} mm")
    sheet.setAlias(f"B{row}", name)
sheet.set("B8", "=thickness + bossHeight")
sheet.setAlias("B8", "seat")
doc.recompute()


def solid(kind, name, **expressions):
    obj = doc.addObject(kind, name)
    for path, expression in expressions.items():
        obj.setExpression(path.replace("_", "."), expression)
    return obj


middle = {"Placement_Base_x": "Parameters.length / 2", "Placement_Base_y": "Parameters.width / 2"}
plate = solid("Part::Box", "Plate", Length="Parameters.length", Width="Parameters.width", Height="Parameters.thickness")
boss = solid("Part::Cylinder", "Boss", Radius="Parameters.bossDiameter / 2", Height="Parameters.seat", **middle)
bore = solid("Part::Cylinder", "Bore", Radius="Parameters.hole / 2", Height="Parameters.seat", **middle)
body = doc.addObject("Part::MultiFuse", "PlateWithBoss")
body.Shapes = [plate, boss]
holder = doc.addObject("Part::Cut", "Holder")
holder.Base, holder.Tool = body, bore

cover = solid("Part::Box", "Cover", Length="Parameters.length", Width="Parameters.width", Height="Parameters.capThickness", Placement_Base_z="Parameters.seat")
opening = solid("Part::Cylinder", "Opening", Radius="Parameters.hole / 2", Height="Parameters.capThickness", Placement_Base_z="Parameters.seat", **middle)
cap = doc.addObject("Part::Cut", "Cap")
cap.Base, cap.Tool = cover, opening
