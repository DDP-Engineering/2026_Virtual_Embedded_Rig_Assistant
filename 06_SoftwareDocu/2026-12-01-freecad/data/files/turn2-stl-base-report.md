# freecad-tool export - royalblue54l-print-base

Status **completed**, verdict **pass**. FreeCAD 1.1.4, freecad-tool 0.3.1, units mm.

## Sources

| Role | Path | SHA-256 |
|---|---|---|
| model | mechanical-results/royalblue54l-enclosure-v1/candidate/RoyalBlue54L-Feather-Enclosure.FCStd | `dc3f71fe26622b35` |

## Checks

| Check | Status | Expected | Measured | Detail |
|---|---|---|---|---|
| stl-closed | pass |  |  | every edge of the mesh is shared by two facets |
| stl-manifold | pass |  |  | no edge is shared by more than two facets |
| stl-oriented | pass |  |  | all facets face outward consistently |
| stl-volume | pass | 8849.578 | 8847.153 | the mesh encloses the solid's volume within 1 % |

## Result solids

| Object | Label | Volume mm^3 | Bounding box | Valid |
|---|---|---|---|---|
| Base | Base | 8849.577597 | [0.0, 0.0, 0.0, 66.02, 30.46, 15.6] | True |
| Lid | Lid | 3999.688482 | [0.0, 0.0, 15.6, 66.02, 30.46, 17.6] | True |

## Parameters

| Target | Value | Expression |
|---|---|---|
| Parameters.boardLength | 58.42 mm |  |
| Parameters.boardWidth | 22.86 mm |  |
| Parameters.boardThickness | 1.6 mm |  |
| Parameters.clearance | 1.8 mm |  |
| Parameters.wall | 2.0 mm |  |
| Parameters.floorThickness | 2.0 mm |  |
| Parameters.lidThickness | 2.0 mm |  |
| Parameters.standoffHeight | 4.5 mm |  |
| Parameters.standoffDiameter | 4.0 mm |  |
| Parameters.screwHole | 1.8 mm |  |
| Parameters.componentHeight | 7.5 mm |  |
| Parameters.cornerRadius | 3.6 mm |  |
| Parameters.hole1X | 2.54 mm |  |
| Parameters.hole1Y | 2.54 mm |  |
| Parameters.hole2X | 2.54 mm |  |
| Parameters.hole2Y | 20.32 mm |  |
| Parameters.hole3X | 55.88 mm |  |
| Parameters.hole3Y | 2.54 mm |  |
| Parameters.hole4X | 55.88 mm |  |
| Parameters.hole4Y | 20.32 mm |  |
| Parameters.usbPosition | 11.43 mm |  |
| Parameters.usbElevation | 1.5 mm |  |
| Parameters.usbWidth | 15.0 mm |  |
| Parameters.usbHeight | 8.0 mm |  |
| Parameters.innerLength | 62.02 mm | boardLength + 2 * clearance |
| Parameters.innerWidth | 26.46 mm | boardWidth + 2 * clearance |
| Parameters.outerLength | 66.02 mm | innerLength + 2 * wall |
| Parameters.outerWidth | 30.46 mm | innerWidth + 2 * wall |
| Parameters.innerHeight | 13.6 mm | standoffHeight + boardThickness + componentHeight |
| Parameters.baseHeight | 15.6 mm | floorThickness + innerHeight |
| Parameters.boardX | 3.8 mm | wall + clearance |
| Parameters.boardY | 3.8 mm | wall + clearance |
| Parameters.boardZ | 6.5 mm | floorThickness + standoffHeight |
| Parameters.boardTop | 8.1 mm | boardZ + boardThickness |
| Parameters.innerRadius | 1.6 mm | cornerRadius - wall |
| BaseOuterX.Height | 15.6 mm | Parameters.baseHeight |
| BaseOuterX.Length | 66.02 mm | Parameters.outerLength |
| BaseOuterX.Width | 23.26 mm | Parameters.outerWidth - 2 * Parameters.cornerRadius |
| BaseOuterY.Height | 15.6 mm | Parameters.baseHeight |
| BaseOuterY.Length | 58.82 mm | Parameters.outerLength - 2 * Parameters.cornerRadius |
| BaseOuterY.Width | 30.46 mm | Parameters.outerWidth |
| BaseOuterC1.Angle | 360.0 deg |  |
| BaseOuterC1.FirstAngle | 0.0 deg |  |
| BaseOuterC1.Height | 15.6 mm | Parameters.baseHeight |
| BaseOuterC1.Radius | 3.6 mm | Parameters.cornerRadius |
| BaseOuterC1.SecondAngle | 0.0 deg |  |
| BaseOuterC2.Angle | 360.0 deg |  |
| BaseOuterC2.FirstAngle | 0.0 deg |  |
| BaseOuterC2.Height | 15.6 mm | Parameters.baseHeight |
| BaseOuterC2.Radius | 3.6 mm | Parameters.cornerRadius |
| BaseOuterC2.SecondAngle | 0.0 deg |  |
| BaseOuterC3.Angle | 360.0 deg |  |
| BaseOuterC3.FirstAngle | 0.0 deg |  |
| BaseOuterC3.Height | 15.6 mm | Parameters.baseHeight |
| BaseOuterC3.Radius | 3.6 mm | Parameters.cornerRadius |
| BaseOuterC3.SecondAngle | 0.0 deg |  |
| BaseOuterC4.Angle | 360.0 deg |  |
| BaseOuterC4.FirstAngle | 0.0 deg |  |
| BaseOuterC4.Height | 15.6 mm | Parameters.baseHeight |
| BaseOuterC4.Radius | 3.6 mm | Parameters.cornerRadius |
| BaseOuterC4.SecondAngle | 0.0 deg |  |
| CavityX.Height | 14.6 mm | Parameters.innerHeight + 1 mm |
| CavityX.Length | 62.02 mm | Parameters.innerLength |
| CavityX.Width | 23.26 mm | Parameters.innerWidth - 2 * Parameters.innerRadius |
| CavityY.Height | 14.6 mm | Parameters.innerHeight + 1 mm |
| CavityY.Length | 58.82 mm | Parameters.innerLength - 2 * Parameters.innerRadius |
| CavityY.Width | 26.46 mm | Parameters.innerWidth |
| CavityC1.Angle | 360.0 deg |  |
| CavityC1.FirstAngle | 0.0 deg |  |
| CavityC1.Height | 14.6 mm | Parameters.innerHeight + 1 mm |
| CavityC1.Radius | 1.6 mm | Parameters.innerRadius |
| CavityC1.SecondAngle | 0.0 deg |  |
| CavityC2.Angle | 360.0 deg |  |
| CavityC2.FirstAngle | 0.0 deg |  |
| CavityC2.Height | 14.6 mm | Parameters.innerHeight + 1 mm |
| CavityC2.Radius | 1.6 mm | Parameters.innerRadius |
| CavityC2.SecondAngle | 0.0 deg |  |
| CavityC3.Angle | 360.0 deg |  |
| CavityC3.FirstAngle | 0.0 deg |  |
| CavityC3.Height | 14.6 mm | Parameters.innerHeight + 1 mm |
| CavityC3.Radius | 1.6 mm | Parameters.innerRadius |
| CavityC3.SecondAngle | 0.0 deg |  |
| CavityC4.Angle | 360.0 deg |  |
| CavityC4.FirstAngle | 0.0 deg |  |
| CavityC4.Height | 14.6 mm | Parameters.innerHeight + 1 mm |
| CavityC4.Radius | 1.6 mm | Parameters.innerRadius |
| CavityC4.SecondAngle | 0.0 deg |  |
| Standoff1.Angle | 360.0 deg |  |
| Standoff1.FirstAngle | 0.0 deg |  |
| Standoff1.Height | 5.0 mm | Parameters.standoffHeight + 0.5 mm |
| Standoff1.Radius | 2.0 mm | Parameters.standoffDiameter / 2 |
| Standoff1.SecondAngle | 0.0 deg |  |
| Pilot1.Angle | 360.0 deg |  |
| Pilot1.FirstAngle | 0.0 deg |  |
| Pilot1.Height | 5.5 mm | Parameters.standoffHeight + 1 mm |
| Pilot1.Radius | 0.9 mm | Parameters.screwHole / 2 |
| Pilot1.SecondAngle | 0.0 deg |  |
| Standoff2.Angle | 360.0 deg |  |
| Standoff2.FirstAngle | 0.0 deg |  |
| Standoff2.Height | 5.0 mm | Parameters.standoffHeight + 0.5 mm |
| Standoff2.Radius | 2.0 mm | Parameters.standoffDiameter / 2 |
| Standoff2.SecondAngle | 0.0 deg |  |
| Pilot2.Angle | 360.0 deg |  |
| Pilot2.FirstAngle | 0.0 deg |  |
| Pilot2.Height | 5.5 mm | Parameters.standoffHeight + 1 mm |
| Pilot2.Radius | 0.9 mm | Parameters.screwHole / 2 |
| Pilot2.SecondAngle | 0.0 deg |  |
| Standoff3.Angle | 360.0 deg |  |
| Standoff3.FirstAngle | 0.0 deg |  |
| Standoff3.Height | 5.0 mm | Parameters.standoffHeight + 0.5 mm |
| Standoff3.Radius | 2.0 mm | Parameters.standoffDiameter / 2 |
| Standoff3.SecondAngle | 0.0 deg |  |
| Pilot3.Angle | 360.0 deg |  |
| Pilot3.FirstAngle | 0.0 deg |  |
| Pilot3.Height | 5.5 mm | Parameters.standoffHeight + 1 mm |
| Pilot3.Radius | 0.9 mm | Parameters.screwHole / 2 |
| Pilot3.SecondAngle | 0.0 deg |  |
| Standoff4.Angle | 360.0 deg |  |
| Standoff4.FirstAngle | 0.0 deg |  |
| Standoff4.Height | 5.0 mm | Parameters.standoffHeight + 0.5 mm |
| Standoff4.Radius | 2.0 mm | Parameters.standoffDiameter / 2 |
| Standoff4.SecondAngle | 0.0 deg |  |
| Pilot4.Angle | 360.0 deg |  |
| Pilot4.FirstAngle | 0.0 deg |  |
| Pilot4.Height | 5.5 mm | Parameters.standoffHeight + 1 mm |
| Pilot4.Radius | 0.9 mm | Parameters.screwHole / 2 |
| Pilot4.SecondAngle | 0.0 deg |  |
| Cut_usb.Height | 8.0 mm | Parameters.usbHeight |
| Cut_usb.Length | 3.1 mm | Parameters.wall + 1.1 mm |
| Cut_usb.Width | 15.0 mm | Parameters.usbWidth |
| LidX.Height | 2.0 mm | Parameters.lidThickness |
| LidX.Length | 66.02 mm | Parameters.outerLength |
| LidX.Width | 23.26 mm | Parameters.outerWidth - 2 * Parameters.cornerRadius |
| LidY.Height | 2.0 mm | Parameters.lidThickness |
| LidY.Length | 58.82 mm | Parameters.outerLength - 2 * Parameters.cornerRadius |
| LidY.Width | 30.46 mm | Parameters.outerWidth |
| LidC1.Angle | 360.0 deg |  |
| LidC1.FirstAngle | 0.0 deg |  |
| LidC1.Height | 2.0 mm | Parameters.lidThickness |
| LidC1.Radius | 3.6 mm | Parameters.cornerRadius |
| LidC1.SecondAngle | 0.0 deg |  |
| LidC2.Angle | 360.0 deg |  |
| LidC2.FirstAngle | 0.0 deg |  |
| LidC2.Height | 2.0 mm | Parameters.lidThickness |
| LidC2.Radius | 3.6 mm | Parameters.cornerRadius |
| LidC2.SecondAngle | 0.0 deg |  |
| LidC3.Angle | 360.0 deg |  |
| LidC3.FirstAngle | 0.0 deg |  |
| LidC3.Height | 2.0 mm | Parameters.lidThickness |
| LidC3.Radius | 3.6 mm | Parameters.cornerRadius |
| LidC3.SecondAngle | 0.0 deg |  |
| LidC4.Angle | 360.0 deg |  |
| LidC4.FirstAngle | 0.0 deg |  |
| LidC4.Height | 2.0 mm | Parameters.lidThickness |
| LidC4.Radius | 3.6 mm | Parameters.cornerRadius |
| LidC4.SecondAngle | 0.0 deg |  |

## Files

- `export/RoyalBlue54L-Feather-Enclosure-Base.stl` (87284 bytes)
- `freecad.log` (2184 bytes)

## Limits

- Results hold for the model and FreeCAD version named; geometry checks compare FreeCAD's own geometry with values derived from the request, they are not a measurement of a part.
- FreeCAD ran in safe mode on a copy with the adaptor's own scripts; no macro, addon or Python object of the model was run.
- No mechanical certification: tolerances, fits and materials of a real part are outside these checks.
