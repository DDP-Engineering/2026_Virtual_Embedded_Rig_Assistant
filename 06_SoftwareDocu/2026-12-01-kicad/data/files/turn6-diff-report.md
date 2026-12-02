# kicad-tool diff: `hardware/royalblue54L_feather_rev2/RoyalBlue54L-Feather`

KiCad 10.0.8, run `20261202T000617Z-2b9958e6`, 2026-12-02T00:06:17.709Z to 2026-12-02T00:06:19.513Z. The complete result is in result.json; `kicad-tool query --run 20261202T000617Z-2b9958e6` pages through it.

## Summary

Counts: `{'changes': 2, 'changed': 2, 'filesChanged': 1}`

| File | Role | Change |
|---|---|---|
| `sch/nPM1300.kicad_sch` | sheet | changed |

| Change | Item | Detail |
|---|---|---|
| changed | part L1 | value '2.2uH' -> '4.7uH' |
| changed | part R4 | value '330kR' -> '270k' |

## Warnings

- 6 file(s) are in an earlier KiCad's format (hardware/royalblue54L_feather_rev2/RoyalBlue54L-Feather.kicad_sch (20250114), hardware/royalblue54L_feather_rev2/sch/Connectors.kicad_sch (20250114), hardware/royalblue54L_feather_rev2/sch/nPM1300.kicad_sch (20250114), hardware/royalblue54L_feather_rev2/sch/nRF54L15.kicad_sch (20250114), ...); KiCad 10 converts them in memory for this run and the files stay unchanged.
- The schematic changed but the board file is the same as in the other revision: the PCB does not have these changes yet (update the PCB from the schematic).

## Assumptions

- --project named a folder; kicad-tool uses 'hardware/royalblue54L_feather_rev2/RoyalBlue54L-Feather.kicad_pro'.

## Project files

| File | Role | SHA-256 |
|---|---|---|
| `hardware/royalblue54L_feather_rev2/RoyalBlue54L-Feather.kicad_pro` | project | `c020f9d88d9329c87dd58f892613446ae4a83cb5239ba29b4e5590a7cc438531` |
| `hardware/royalblue54L_feather_rev2/RoyalBlue54L-Feather.kicad_sch` | schematic | `fe785525a29c33f4fef33d3390c3f7429f54d00ec73b06e109833ca52f108d64` |
| `hardware/royalblue54L_feather_rev2/sch/Connectors.kicad_sch` | sheet | `6a6b97e970b4df51d5ed9a4660bf66d61cf8458eb87b7a839436a596c568f2cd` |
| `hardware/royalblue54L_feather_rev2/sch/nPM1300.kicad_sch` | sheet | `9e2ca9ae1d62f2ba4a2df37e6a24a7e78ad2dca74ed440ac8978d6e979848c2d` |
| `hardware/royalblue54L_feather_rev2/sch/nRF54L15.kicad_sch` | sheet | `316a61587fb67cb53e8ee429674d67f768fe5caa3d5809da6cafc319c9c5042a` |
| `hardware/royalblue54L_feather_rev2/sch/Debugger.kicad_sch` | sheet | `351e33924f85b493b29bd5fb10e7650e6a0e17944195c05d9bc6dd823a708da0` |
| `hardware/royalblue54L_feather_rev2/RoyalBlue54L-Feather.kicad_pcb` | board | `5f54a63b4640f7d88a1019a0974ff16a775d282e0e141e3ea19d79895452f6f1` |

