# freecad-tool fit - royalblue54l-fit-v1

Status **completed**, verdict **fail**. FreeCAD 1.1.4, freecad-tool 0.3.1, units mm.

## Sources

| Role | Path | SHA-256 |
|---|---|---|
| enclosure | mechanical-results/royalblue54l-enclosure-v1/candidate/RoyalBlue54L-Feather-Enclosure.FCStd | `dc3f71fe26622b35` |
| board-step | electronics-results/20261202T005504Z-233c6642/exports/RoyalBlue54L-Feather.step | `70a6ea5ac9c04493` |
| kicad-inspect | electronics-results/20261202T005502Z-a8a52bc4/result.json | `c6e92aba9022cbae` |
| kicad-export | electronics-results/20261202T005504Z-233c6642/result.json | `cc4c394daae7a7c3` |
| kicad-board | hardware/royalblue54L_feather/RoyalBlue54L-Feather.kicad_pcb | `5f54a63b4640f7d8` |

## Checks

| Check | Status | Expected | Measured | Detail |
|---|---|---|---|---|
| board-size | pass | [58.42, 22.86] | [58.42, 22.86] | board body 58.42 x 22.86 mm against the inspected 58.42 x 22.86 mm; the enclosure was made for 58.42 x 22.86 mm |
| board-thickness | pass | 1.6 | 1.51 | STEP board body 1.51 mm, inspected stackup 1.6 mm |
| board-side | pass |  |  | front-side components above the board top, back-side ones below its bottom |
| collision-board | fail |  | [{"object": "Base", "volume": 0.459778}] | overlaps Base by 0.459778 mm^3 |
| collision-U1 | pass |  |  | U1 clear of the enclosure |
| clearance-U1 | pass | 0.5 | 2.3 | U1 is 2.3 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-D3 | pass |  |  | D3 clear of the enclosure |
| clearance-D3 | pass | 0.5 | 6.095 | D3 is 6.095 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-J3 | pass |  |  | J3 clear of the enclosure |
| clearance-J3 | pass | 0.5 | 2.228508 | J3 is 2.228508 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-U4 | pass |  |  | U4 clear of the enclosure |
| clearance-U4 | pass | 0.5 | 6.095 | U4 is 6.095 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-Y2 | pass |  |  | Y2 clear of the enclosure |
| clearance-Y2 | pass | 0.5 | 6.095 | Y2 is 6.095 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-SW1 | pass |  |  | SW1 clear of the enclosure |
| clearance-SW1 | pass | 0.5 | 5.005 | SW1 is 5.005 mm from Lid; required 0.5 mm, tolerance band 0.2 mm |
| collision-U6 | pass |  |  | U6 clear of the enclosure |
| clearance-U6 | pass | 0.5 | 6.095 | U6 is 6.095 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-SW2 | pass |  |  | SW2 clear of the enclosure |
| clearance-SW2 | pass | 0.5 | 5.005 | SW2 is 5.005 mm from Lid; required 0.5 mm, tolerance band 0.2 mm |
| hole-H4 | pass | 0.1 | 0.0 | hole H4 at (59.68, 6.34); nearest enclosure axis (59.68, 6.34), radius 2.0 mm |
| hole-H2 | pass | 0.1 | 0.0 | hole H2 at (59.68, 24.12); nearest enclosure axis (59.68, 24.12), radius 2.0 mm |
| hole-H3 | pass | 0.1 | 0.0 | hole H3 at (6.34, 6.34); nearest enclosure axis (6.34, 6.34), radius 2.0 mm |
| hole-H1 | pass | 0.1 | 0.0 | hole H1 at (6.34, 24.12); nearest enclosure axis (6.34, 24.12), radius 2.0 mm |
| access-J3 | pass |  | [] | J3's -x path (3.385 x 8.94 x 3.395 mm) is open |
| unmodelled-C25 | unknown |  | [38.41, 18.4, 14.51] | C25 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (38.41, 18.4) are unknown |
| unmodelled-R5 | unknown |  | [54.4, 8.14, 14.51] | R5 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (54.4, 8.14) are unknown |
| unmodelled-J4 | unknown |  | [21.58, 21.752, 14.51] | J4 (Connector_JST:JST_PH_S2B-PH-SM4-TB_1x02-1MP_P2.00mm_Horizontal) has no 3D model in the STEP: collisions and clearance around (21.58, 21.752) are unknown |
| unmodelled-R6 | unknown |  | [52.15, 8.56, 14.51] | R6 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (52.15, 8.56) are unknown |
| unmodelled-C10 | unknown |  | [25.14, 12.45, 14.51] | C10 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (25.14, 12.45) are unknown |
| unmodelled-R7 | unknown |  | [54.4, 9.08, 14.51] | R7 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (54.4, 9.08) are unknown |
| unmodelled-U2 | unknown |  | [32.28, 15.75, 14.51] | U2 (Package_DFN_QFN:QFN-32-1EP_5x5mm_P0.5mm_EP3.6x3.6mm_ThermalVias) has no 3D model in the STEP: collisions and clearance around (32.28, 15.75) are unknown |
| unmodelled-C23 | unknown |  | [24.1, 15.64, 14.51] | C23 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (24.1, 15.64) are unknown |
| unmodelled-C24 | unknown |  | [42.76, 17.27, 14.51] | C24 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (42.76, 17.27) are unknown |
| unmodelled-C19 | unknown |  | [25.14, 9.68, 14.51] | C19 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (25.14, 9.68) are unknown |
| unmodelled-C1 | unknown |  | [35.84, 14.52, 14.51] | C1 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (35.84, 14.52) are unknown |
| unmodelled-C18 | unknown |  | [14.63, 10.91, 14.51] | C18 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (14.63, 10.91) are unknown |
| unmodelled-C4 | unknown |  | [33.28, 21.39, 14.51] | C4 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (33.28, 21.39) are unknown |
| unmodelled-C16 | unknown |  | [18.66, 8.5, 14.51] | C16 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (18.66, 8.5) are unknown |
| unmodelled-C22 | unknown |  | [17.48, 13.43, 14.51] | C22 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (17.48, 13.43) are unknown |
| unmodelled-C9 | unknown |  | [44.96, 19.82, 14.51] | C9 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (44.96, 19.82) are unknown |
| unmodelled-C6 | unknown |  | [29.58, 21.39, 14.51] | C6 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (29.58, 21.39) are unknown |
| unmodelled-R8 | unknown |  | [27.81, 12.69, 14.51] | R8 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (27.81, 12.69) are unknown |
| unmodelled-D1 | unknown |  | [49.55, 8.56, 14.51] | D1 (LED_SMD:LED_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (49.55, 8.56) are unknown |
| unmodelled-C13 | unknown |  | [13.49, 8.355, 14.51] | C13 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (13.49, 8.355) are unknown |
| unmodelled-R4 | unknown |  | [35.9, 17.92, 14.51] | R4 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (35.9, 17.92) are unknown |
| unmodelled-C11 | unknown |  | [35.52, 19.62, 14.51] | C11 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (35.52, 19.62) are unknown |
| unmodelled-Y1 | unknown |  | [45.79, 21.98, 14.51] | Y1 (Crystal:Crystal_SMD_3215-2Pin_3.2x1.5mm) has no 3D model in the STEP: collisions and clearance around (45.79, 21.98) are unknown |
| unmodelled-J6 | unknown |  | [12.51, 5.68, 14.51] | J6 (RoyalBlue54L-Feather-Connector_FFC-FPC:CONN-SMD_5P-P0.50_HCTL_HC-FPC-05-09-5RLTAG) has no 3D model in the STEP: collisions and clearance around (12.51, 5.68 |
| unmodelled-C8 | unknown |  | [35.07, 9.28, 14.51] | C8 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (35.07, 9.28) are unknown |
| unmodelled-C2 | unknown |  | [33.56, 11.54, 14.51] | C2 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (33.56, 11.54) are unknown |
| unmodelled-C15 | unknown |  | [23.77, 8.52, 14.51] | C15 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (23.77, 8.52) are unknown |
| unmodelled-U3 | unknown |  | [13.31, 15.2375, 14.51] | U3 (Package_TO_SOT_SMD:SOT-553) has no 3D model in the STEP: collisions and clearance around (13.31, 15.2375) are unknown |
| unmodelled-L1 | unknown |  | [33.56, 9.28, 14.51] | L1 (Inductor_SMD:L_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (33.56, 9.28) are unknown |
| unmodelled-C14 | unknown |  | [11.53, 8.355, 14.51] | C14 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (11.53, 8.355) are unknown |
| unmodelled-C5 | unknown |  | [31.71, 21.39, 14.51] | C5 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (31.71, 21.39) are unknown |
| unmodelled-C7 | unknown |  | [25.14, 14.27, 14.51] | C7 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (25.14, 14.27) are unknown |
| unmodelled-R1 | unknown |  | [40.46, 12.17, 14.51] | R1 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (40.46, 12.17) are unknown |
| unmodelled-C21 | unknown |  | [17.0, 12.47, 14.51] | C21 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (17.0, 12.47) are unknown |
| unmodelled-J5 | unknown |  | [12.69, 23.577, 14.51] | J5 (Connector_JST:JST_SH_SM04B-SRSS-TB_1x04-1MP_P1.00mm_Horizontal) has no 3D model in the STEP: collisions and clearance around (12.69, 23.577) are unknown |
| unmodelled-C3 | unknown |  | [30.54, 11.54, 14.51] | C3 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (30.54, 11.54) are unknown |
| unmodelled-C17 | unknown |  | [20.09, 15.81, 14.51] | C17 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (20.09, 15.81) are unknown |
| unmodelled-U5 | unknown |  | [21.58, 12.08, 14.51] | U5 (Package_DFN_QFN:QFN-40-1EP_5x5mm_P0.4mm_EP3.6x3.6mm_ThermalVias) has no 3D model in the STEP: collisions and clearance around (21.58, 12.08) are unknown |
| unmodelled-C12 | unknown |  | [44.91, 10.59, 14.51] | C12 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (44.91, 10.59) are unknown |
| unmodelled-C20 | unknown |  | [16.39, 8.15, 14.51] | C20 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (16.39, 8.15) are unknown |

## Result solids

| Object | Label | Volume mm^3 | Bounding box | Valid |
|---|---|---|---|---|
| Base | Base | 8849.577597 | [0.0, 0.0, 0.0, 66.02, 30.46, 15.6] | True |
| Lid | Lid | 3999.688482 | [0.0, 0.0, 15.6, 66.02, 30.46, 17.6] | True |

## Files

- `drawing.svg` (1079697 bytes)
- `fit/assembly.FCStd` (2885482 bytes)
- `fit/assembly.step` (22441990 bytes)
- `freecad.log` (1502 bytes)
- `views/front.svg` (2258 bytes)
- `views/iso.svg` (679482 bytes)
- `views/right.svg` (2259 bytes)
- `views/top.svg` (394016 bytes)

## Limits

- Results hold for the model and FreeCAD version named; geometry checks compare FreeCAD's own geometry with values derived from the request, they are not a measurement of a part.
- FreeCAD ran in safe mode on a copy with the adaptor's own scripts; no macro, addon or Python object of the model was run.
- No mechanical certification: tolerances, fits and materials of a real part are outside these checks.
