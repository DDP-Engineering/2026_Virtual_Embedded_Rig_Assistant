# kicad-tool export: `hardware/royalblue54L_feather/RoyalBlue54L-Feather`

KiCad 10.0.8, run `20261201T234754Z-d3294bf3`, 2026-12-01T23:47:54.951Z to 2026-12-01T23:47:57.733Z. The complete result is in result.json; `kicad-tool query --run 20261201T234754Z-d3294bf3` pages through it.

## Summary

Counts: `{'plated': 269, 'nonPlated': 9, 'boardPlated': 269, 'boardNonPlated': 9, 'posRows': 48, 'posFootprints': 48, 'posDnp': 2}`

| Check | Status | Detail |
|---|---|---|
| copper | pass | every copper layer of the board (8) exported |
| outline | pass | Edge.Cuts exported |
| holes | pass | drill files 269 plated and 9 non-plated holes; the board has 269 and 9 |
| rows | pass | 48 rows for 48 footprints not excluded from position files or marked DNP |

| File | Check |
|---|---|
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-F_Cu.gtl` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-In1_Cu.g1` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-In2_Cu.g2` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-In3_Cu.g3` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-In4_Cu.g4` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-In5_Cu.g5` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-In6_Cu.g6` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-B_Cu.gbl` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-F_Mask.gts` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-B_Mask.gbs` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-F_Silkscreen.gto` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-B_Silkscreen.gbo` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-F_Paste.gtp` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-B_Paste.gbp` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-Edge_Cuts.gm1` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-job.gbrjob` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/drill-report.txt` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-NPTH.drl` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/gerbers/RoyalBlue54L-Feather-PTH.drl` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/RoyalBlue54L-Feather-jlcpcb-gerbers.zip` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/RoyalBlue54L-Feather-jlcpcb-cpl.csv` | pass |
| `electronics-results/20261201T234754Z-d3294bf3/exports/fab/RoyalBlue54L-Feather-jlcpcb-bom.csv` | pass |

## Warnings

- 6 file(s) are in an earlier KiCad's format (hardware/royalblue54L_feather/RoyalBlue54L-Feather.kicad_sch (20250114), hardware/royalblue54L_feather/sch/Connectors.kicad_sch (20250114), hardware/royalblue54L_feather/sch/nPM1300.kicad_sch (20250114), hardware/royalblue54L_feather/sch/nRF54L15.kicad_sch (20250114), ...); KiCad 10 converts them in memory for this run and the files stay unchanged.

## Assumptions

- No --layers: kicad-tool plotted its default set for fab: F.Cu, In1.Cu, In2.Cu, In3.Cu, In4.Cu, In5.Cu, In6.Cu, B.Cu, F.Mask, B.Mask, F.SilkS, B.SilkS, F.Paste, B.Paste, Edge.Cuts.
- The fabrication package leaves DNP parts out of the placement file and the preset BOM.

## Limits

- Placement rotations are KiCad's: kicad-tool applies no rotation offsets, so check the assembly preview of the board house; the BOM and placement columns follow the house's public assembly guide and may change there.

## Project files

| File | Role | SHA-256 |
|---|---|---|
| `hardware/royalblue54L_feather/RoyalBlue54L-Feather.kicad_pro` | project | `c020f9d88d9329c87dd58f892613446ae4a83cb5239ba29b4e5590a7cc438531` |
| `hardware/royalblue54L_feather/RoyalBlue54L-Feather.kicad_sch` | schematic | `fe785525a29c33f4fef33d3390c3f7429f54d00ec73b06e109833ca52f108d64` |
| `hardware/royalblue54L_feather/sch/Connectors.kicad_sch` | sheet | `6a6b97e970b4df51d5ed9a4660bf66d61cf8458eb87b7a839436a596c568f2cd` |
| `hardware/royalblue54L_feather/sch/nPM1300.kicad_sch` | sheet | `6d144bcad9b53905cee00e1050ca30daf9a885424d2138e035a024e10f64c431` |
| `hardware/royalblue54L_feather/sch/nRF54L15.kicad_sch` | sheet | `316a61587fb67cb53e8ee429674d67f768fe5caa3d5809da6cafc319c9c5042a` |
| `hardware/royalblue54L_feather/sch/Debugger.kicad_sch` | sheet | `351e33924f85b493b29bd5fb10e7650e6a0e17944195c05d9bc6dd823a708da0` |
| `hardware/royalblue54L_feather/RoyalBlue54L-Feather.kicad_pcb` | board | `5f54a63b4640f7d88a1019a0974ff16a775d282e0e141e3ea19d79895452f6f1` |

