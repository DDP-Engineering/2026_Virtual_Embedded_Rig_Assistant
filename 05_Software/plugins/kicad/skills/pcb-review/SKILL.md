---
name: pcb-review
description: Review a KiCad board (files from KiCad 8 on) - layers, stackup, statistics, net classes, tracks, KiCad's DRC with exclusions, unconnected items and parity - and produce checked fabrication, assembly and 3D files. Use when asked to check a PCB layout or prepare Gerber, drill, position, BOM, STEP or a fabrication package.
---

Use `run_program` with program `kicad-tool`. It runs KiCad on a copy of the project and never changes it; do not
try to run `kicad-cli` directly (blocked). `--project` takes the `.kicad_pro`, `.kicad_pcb` or the project
folder. Do not ask the user for options: missing ones get defaults, listed under `assumptions`; report
those and anything under `warnings`.

## 1. Read the board

```text
kicad-tool inspect --project <folder>
```

The brief gives the copper layers, outline dimensions, counts, minimum track width, via sizes and net classes.
`result.json` holds the layers, stackup (or `available: false`), footprints, per-net tracks, vias, zones and
`board.statistics` (track widths per net class against their rule, via kinds, the stackup inputs an impedance
calculation needs). Page through a list with `kicad-tool query --run <runId> --section footprints` (or
`tracks`, `--net GND`).

## 2. Run DRC

```text
kicad-tool drc --project <folder>
```

DRC refills the zones of the copy first, as KiCad's DRC dialog does (`--no-refill-zones` runs on the saved fills;
say which was used). With a schematic DRC also compares the board with it (parity); the schematic's own ERC belongs
to the schematic-review skill. Report KiCad's violations, unconnected items and parity differences with their
types, severities, objects and positions (`kicad-tool query --run <runId> --section violations`). Exclusions set in
KiCad count as `exclusion`. Zero DRC violations does not validate the design: DRC checks the board against its
rules, not function, current capacity, impedance or return paths.

## 3. Review the layout, separately

For current capacity, impedance or return paths name the parameters you need (current, copper thickness,
allowed temperature rise, stackup, target impedance), take what `board.statistics.impedanceInputs` gives and use
the electronics-calc plugin (`elec-calc`) for the numbers; without them state that the point is not evaluated. A
decoupling capacitor that is close to a pin is not by itself good decoupling: the via and return path matter too.
For every observation give the footprint, pad or net, the condition, the source and whether it is a **fact** or a
**hypothesis**.

## 4. Fabrication and assembly files

```text
kicad-tool export --project <folder> --kind fab --preset jlcpcb
```

`--kind fab` writes the Gerbers (by default every copper layer, masks, silkscreens, pastes and the outline), the
drill files, the placement file without DNP parts and the BOM, and zips the Gerber and drill files; `--preset`
is `generic` (default), `jlcpcb` or `pcbway` for the board house's BOM and placement columns. Rotations are
KiCad's: no rotation offsets are applied, so tell the user to check the house's assembly preview. Single kinds:
`gerbers`, `drill`, `pos` (`--include-dnp` keeps DNP parts), `step` and `glb` (3D, with models), `ipc2581`, `odb`,
`dxf`, `pcb-pdf` and `pcb-svg`. `--layers` takes KiCad's names (`F.Cu`, `In1.Cu`, `F.Silkscreen`, user names);
an unknown name is left out with a warning. `--variant NAME` applies a KiCad 10 design variant.

Report each file's check and the `copper`, `outline`, `holes` and `rows` checks against the board. A failed check
stops the hand-off to a manufacturer. A project with its own `.kicad_jobset` runs it with
`kicad-tool jobset --project <folder>`; every output lands in the run folder. Cite the run folder
(`result.json`, `report.md`) of every run.
