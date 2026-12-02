# freecad-tool fit - fit-20261202T003743Z-dda3

Status **completed**, verdict **fail**. FreeCAD 1.1.4, freecad-tool 0.3.0, units mm.

## Sources

| Role | Path | SHA-256 |
|---|---|---|
| enclosure | mechanical-results/generate-20261202T003731Z-9e62/candidate/RoyalBlue54L-Feather-Enclosure.FCStd | `4c20961332fd9207` |
| board-step | electronics-results/20261202T002827Z-c2b0d0aa/exports/RoyalBlue54L-Feather.step | `712059388cc9a7ad` |
| kicad-inspect | electronics-results/20261202T002824Z-05604dd4/result.json | `31e866a3675ef79e` |
| kicad-export | electronics-results/20261202T002827Z-c2b0d0aa/result.json | `68fb05f136e10d66` |
| kicad-board | hardware/royalblue54L_feather/RoyalBlue54L-Feather.kicad_pcb | `5f54a63b4640f7d8` |

## Checks

| Check | Status | Expected | Measured | Detail |
|---|---|---|---|---|
| board-size | pass | [58.42, 22.86] | [58.42, 22.86] | board body 58.42 x 22.86 mm against the inspected 58.42 x 22.86 mm; the enclosure was made for 58.42 x 22.86 mm |
| board-thickness | pass | 1.6 | 1.51 | STEP board body 1.51 mm, inspected stackup 1.6 mm |
| board-side | pass |  |  | front-side components above the board top, back-side ones below its bottom |
| collision-board | pass |  | [] | board body and copper clear of the enclosure |
| collision-U1 | pass |  |  | U1 clear of the enclosure |
| clearance-U1 | pass | 0.5 | 1.9 | U1 is 1.9 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-D3 | pass |  |  | D3 clear of the enclosure |
| clearance-D3 | pass | 0.5 | 5.795 | D3 is 5.795 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-J3 | pass |  |  | J3 clear of the enclosure |
| clearance-J3 | pass | 0.5 | 1.645 | J3 is 1.645 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-U4 | pass |  |  | U4 clear of the enclosure |
| clearance-U4 | pass | 0.5 | 5.795 | U4 is 5.795 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-Y2 | pass |  |  | Y2 clear of the enclosure |
| clearance-Y2 | pass | 0.5 | 5.795 | Y2 is 5.795 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-SW1 | pass |  |  | SW1 clear of the enclosure |
| clearance-SW1 | pass | 0.5 | 5.305 | SW1 is 5.305 mm from Lid; required 0.5 mm, tolerance band 0.2 mm |
| collision-U6 | pass |  |  | U6 clear of the enclosure |
| clearance-U6 | pass | 0.5 | 5.795 | U6 is 5.795 mm from Base; required 0.5 mm, tolerance band 0.2 mm |
| collision-SW2 | pass |  |  | SW2 clear of the enclosure |
| clearance-SW2 | pass | 0.5 | 5.305 | SW2 is 5.305 mm from Lid; required 0.5 mm, tolerance band 0.2 mm |
| hole-H4 | pass | 0.1 | 0.0 | hole H4 at (58.88, 5.54); nearest enclosure axis (58.88, 5.54), radius 2.25 mm |
| hole-LOGO1 | fail | 0.1 | 10.31928 | hole LOGO1 at (14.123897, 17.5925); nearest enclosure axis (5.54, 23.32), radius 2.25 mm |
| hole-R2 | fail | 0.1 | 7.242892 | hole R2 at (11.003416, 18.564942); nearest enclosure axis (5.54, 23.32), radius 2.25 mm |
| hole-H2 | pass | 0.1 | 0.0 | hole H2 at (58.88, 23.32); nearest enclosure axis (58.88, 23.32), radius 2.25 mm |
| hole-H3 | pass | 0.1 | 0.0 | hole H3 at (5.54, 5.54); nearest enclosure axis (5.54, 5.54), radius 2.25 mm |
| hole-H1 | pass | 0.1 | 0.0 | hole H1 at (5.54, 23.32); nearest enclosure axis (5.54, 23.32), radius 2.25 mm |
| hole-J2 | fail | 0.1 | 21.627321 | hole J2 at (27.13, 24.59); nearest enclosure axis (5.54, 23.32), radius 2.25 mm |
| hole-R3 | fail | 0.1 | 7.975858 | hole R3 at (11.943416, 18.564942); nearest enclosure axis (5.54, 23.32), radius 2.25 mm |
| hole-JP1 | fail | 0.1 | 23.369767 | hole JP1 at (36.76, 13.08); nearest enclosure axis (58.88, 5.54), radius 2.25 mm |
| hole-J1 | fail | 0.1 | 11.500339 | hole J1 at (16.97, 4.27); nearest enclosure axis (5.54, 5.54), radius 2.25 mm |
| hole-TP4 | fail | 0.1 | 11.424229 | hole TP4 at (49.41, 11.93); nearest enclosure axis (58.88, 5.54), radius 2.25 mm |
| hole-J8 | fail | 0.1 | 11.290691 | hole J8 at (12.51, 14.4375); nearest enclosure axis (5.54, 23.32), radius 2.25 mm |
| access-J3 | pass |  | [] | J3's -x path (2.585 x 8.94 x 3.395 mm) is open |
| unmodelled-C25 | unknown |  | [37.61, 17.6, 13.91] | C25 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (37.61, 17.6) are unknown |
| unmodelled-R5 | unknown |  | [53.6, 7.34, 13.91] | R5 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (53.6, 7.34) are unknown |
| unmodelled-J4 | unknown |  | [20.78, 20.952, 13.91] | J4 (Connector_JST:JST_PH_S2B-PH-SM4-TB_1x02-1MP_P2.00mm_Horizontal) has no 3D model in the STEP: collisions and clearance around (20.78, 20.952) are unknown |
| unmodelled-R6 | unknown |  | [51.35, 7.76, 13.91] | R6 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (51.35, 7.76) are unknown |
| unmodelled-C10 | unknown |  | [24.34, 11.65, 13.91] | C10 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (24.34, 11.65) are unknown |
| unmodelled-R7 | unknown |  | [53.6, 8.28, 13.91] | R7 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (53.6, 8.28) are unknown |
| unmodelled-U2 | unknown |  | [31.48, 14.95, 13.91] | U2 (Package_DFN_QFN:QFN-32-1EP_5x5mm_P0.5mm_EP3.6x3.6mm_ThermalVias) has no 3D model in the STEP: collisions and clearance around (31.48, 14.95) are unknown |
| unmodelled-C23 | unknown |  | [23.3, 14.84, 13.91] | C23 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (23.3, 14.84) are unknown |
| unmodelled-C24 | unknown |  | [41.96, 16.47, 13.91] | C24 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (41.96, 16.47) are unknown |
| unmodelled-C19 | unknown |  | [24.34, 8.88, 13.91] | C19 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (24.34, 8.88) are unknown |
| unmodelled-C1 | unknown |  | [35.04, 13.72, 13.91] | C1 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (35.04, 13.72) are unknown |
| unmodelled-C18 | unknown |  | [13.83, 10.11, 13.91] | C18 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (13.83, 10.11) are unknown |
| unmodelled-C4 | unknown |  | [32.48, 20.59, 13.91] | C4 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (32.48, 20.59) are unknown |
| unmodelled-C16 | unknown |  | [17.86, 7.7, 13.91] | C16 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (17.86, 7.7) are unknown |
| unmodelled-C22 | unknown |  | [16.68, 12.63, 13.91] | C22 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (16.68, 12.63) are unknown |
| unmodelled-C9 | unknown |  | [44.16, 19.02, 13.91] | C9 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (44.16, 19.02) are unknown |
| unmodelled-C6 | unknown |  | [28.78, 20.59, 13.91] | C6 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (28.78, 20.59) are unknown |
| unmodelled-R8 | unknown |  | [27.01, 11.89, 13.91] | R8 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (27.01, 11.89) are unknown |
| unmodelled-D1 | unknown |  | [48.75, 7.76, 13.91] | D1 (LED_SMD:LED_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (48.75, 7.76) are unknown |
| unmodelled-C13 | unknown |  | [12.69, 7.555, 13.91] | C13 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (12.69, 7.555) are unknown |
| unmodelled-R4 | unknown |  | [35.1, 17.12, 13.91] | R4 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (35.1, 17.12) are unknown |
| unmodelled-C11 | unknown |  | [34.72, 18.82, 13.91] | C11 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (34.72, 18.82) are unknown |
| unmodelled-Y1 | unknown |  | [44.99, 21.18, 13.91] | Y1 (Crystal:Crystal_SMD_3215-2Pin_3.2x1.5mm) has no 3D model in the STEP: collisions and clearance around (44.99, 21.18) are unknown |
| unmodelled-J6 | unknown |  | [11.71, 4.88, 13.91] | J6 (RoyalBlue54L-Feather-Connector_FFC-FPC:CONN-SMD_5P-P0.50_HCTL_HC-FPC-05-09-5RLTAG) has no 3D model in the STEP: collisions and clearance around (11.71, 4.88 |
| unmodelled-C8 | unknown |  | [34.27, 8.48, 13.91] | C8 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (34.27, 8.48) are unknown |
| unmodelled-C2 | unknown |  | [32.76, 10.74, 13.91] | C2 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (32.76, 10.74) are unknown |
| unmodelled-C15 | unknown |  | [22.97, 7.72, 13.91] | C15 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (22.97, 7.72) are unknown |
| unmodelled-U3 | unknown |  | [12.51, 14.4375, 13.91] | U3 (Package_TO_SOT_SMD:SOT-553) has no 3D model in the STEP: collisions and clearance around (12.51, 14.4375) are unknown |
| unmodelled-L1 | unknown |  | [32.76, 8.48, 13.91] | L1 (Inductor_SMD:L_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (32.76, 8.48) are unknown |
| unmodelled-C14 | unknown |  | [10.73, 7.555, 13.91] | C14 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (10.73, 7.555) are unknown |
| unmodelled-C5 | unknown |  | [30.91, 20.59, 13.91] | C5 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (30.91, 20.59) are unknown |
| unmodelled-C7 | unknown |  | [24.34, 13.47, 13.91] | C7 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (24.34, 13.47) are unknown |
| unmodelled-R1 | unknown |  | [39.66, 11.37, 13.91] | R1 (Resistor_SMD:R_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (39.66, 11.37) are unknown |
| unmodelled-C21 | unknown |  | [16.2, 11.67, 13.91] | C21 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (16.2, 11.67) are unknown |
| unmodelled-J5 | unknown |  | [11.89, 22.777, 13.91] | J5 (Connector_JST:JST_SH_SM04B-SRSS-TB_1x04-1MP_P1.00mm_Horizontal) has no 3D model in the STEP: collisions and clearance around (11.89, 22.777) are unknown |
| unmodelled-C3 | unknown |  | [29.74, 10.74, 13.91] | C3 (Capacitor_SMD:C_0603_1608Metric) has no 3D model in the STEP: collisions and clearance around (29.74, 10.74) are unknown |
| unmodelled-C17 | unknown |  | [19.29, 15.01, 13.91] | C17 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (19.29, 15.01) are unknown |
| unmodelled-U5 | unknown |  | [20.78, 11.28, 13.91] | U5 (Package_DFN_QFN:QFN-40-1EP_5x5mm_P0.4mm_EP3.6x3.6mm_ThermalVias) has no 3D model in the STEP: collisions and clearance around (20.78, 11.28) are unknown |
| unmodelled-C12 | unknown |  | [44.11, 9.79, 13.91] | C12 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (44.11, 9.79) are unknown |
| unmodelled-C20 | unknown |  | [15.59, 7.35, 13.91] | C20 (Capacitor_SMD:C_0402_1005Metric) has no 3D model in the STEP: collisions and clearance around (15.59, 7.35) are unknown |

## Result solids

| Object | Label | Volume mm^3 | Bounding box | Valid |
|---|---|---|---|---|
| Base | Base | 7543.894131 | [0.0, 0.0, 0.0, 64.42, 28.86, 15.6] | True |
| Lid | Lid | 3690.853365 | [0.0, 0.0, 15.6, 64.42, 28.86, 17.6] | True |

## Files

- `drawing.svg` (1033985 bytes)
- `fit/assembly.FCStd` (2885198 bytes)
- `fit/assembly.step` (22436713 bytes)
- `freecad.log` (1508 bytes)
- `views/front.svg` (2266 bytes)
- `views/iso.svg` (634639 bytes)
- `views/right.svg` (2267 bytes)
- `views/top.svg` (393126 bytes)

## Limits

- Results hold for the model and FreeCAD version named; geometry checks compare FreeCAD's own geometry with values derived from the request, they are not a measurement of a part.
- FreeCAD ran in safe mode on a copy with the adaptor's own scripts; no macro, addon or Python object of the model was run.
- No mechanical certification: tolerances, fits and materials of a real part are outside these checks.
