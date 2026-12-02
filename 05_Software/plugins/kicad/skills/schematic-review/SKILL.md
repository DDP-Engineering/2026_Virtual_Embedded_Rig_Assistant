---
name: schematic-review
description: Review a KiCad schematic (files from KiCad 8 on) - hierarchy, symbol instances, nets, ERC, power tree, decoupling, pull-ups, pin maps and BOM - and report functional observations as facts or hypotheses. Use when asked to check, explain, compare or review a KiCad schematic.
---

Use `run_program` with program `kicad-tool`. It runs KiCad on a copy of the project and never changes it; do not
try to run `kicad-cli` directly (blocked). `--project` takes the `.kicad_pro`, `.kicad_sch` or `.kicad_pcb` file
or the project folder. Do not ask the user for options: missing ones get defaults, listed under
`assumptions`; report those and anything under `warnings` (a missing sheet, an unresolved library).

## 1. Run the review report once

```text
kicad-tool review-report --project <folder>
```

It holds the hierarchy, instances, nets, KiCad's ERC (and DRC when there is a board) and the review facts. Do not
run `kicad-tool erc` as well: the report already ran it. The printed document is a brief - counts, the top items
of each type, `sections` - and `result.json` holds everything. Page through a section instead of reading the
whole file:

```text
kicad-tool query --run <runId> --section violations --offset 0
kicad-tool query --run <runId> --section nets --net /I2C_SDA
kicad-tool query --run <runId> --section instances --ref U1
```

Identify an instance by its `uuidPath` and sheet path: in a sheet used several times the reference alone is not an
identity. Nets come from KiCad's netlist. `missingSheets` names sheets that could not be read (missing,
outside the workbench, through a variable it cannot resolve); say that the run went on without them.

## 2. Report KiCad's checks

Give ERC findings as KiCad's: type, severity, sheet path, objects and positions. Exclusions the user set in KiCad
count as `exclusion`, never as errors. `libraryIssues` groups missing libraries. `duplicateReferences` is
kicad-tool's own check (KiCad 10's ERC has none); unannotated symbols (`R?`) are KiCad's finding. Say which checks
KiCad ignored. Keep all of this apart from your own review.

## 3. Review the function, separately

Start from `summary.facts`: the power tree (regulators, their input and output rails and loads), IC power pins
and the capacitors from each rail to ground, I2C nets and their pull-ups, debug and programming nets with their
connectors, unconnected pins, single-node nets, parts without MPN or datasheet, DNP parts. Then go through
supplies, logic levels, reset, boot and debug, protection (ESD, reverse polarity, overcurrent) and component
stress. For every observation give:

- the component, pin or net it concerns (`R101 pin 2`, net `/EN_A`),
- the condition you see,
- the source (`result.json`, a datasheet page you read, the user's statement),
- whether it is a **fact** (read from the design or a document) or a **hypothesis** (an inference to confirm).

Never declare a net, a resistor or a supply adequately sized without the electrical requirements it serves
(current, voltage, timing, tolerances); say what is missing instead. Never invent a datasheet value. Use the
electronics-calc plugin (`elec-calc`) for any number a conclusion rests on.

## 4. Pinout against the datasheet

`kicad-tool pinmap --project <folder> --ref U1` writes the part's pin table (pin, name, type, net) and a C header
for firmware (`pinmap_u1.h`); without `--ref` it takes the IC with the most pins. To check a symbol, read the
pinout table of the part's datasheet (read_doc) and compare it pin by pin with the pin table: number, name and
type. Report each mismatch as a fact with the datasheet page.

## 5. Deliver

- `kicad-tool bom --project <folder>` gives `bom.csv` with Manufacturer and MPN columns that the parts-search
  plugin imports as it is; `--fields LCSC` adds a column; `--variant NAME` applies a KiCad 10 design variant.
- `kicad-tool diff --project <folder> --against <other folder>` (or `--against-rev HEAD~1` in a git repository)
  lists parts, values and nets that changed between revisions, the project files that differ (by SHA-256) and warns
  when the schematic changed but the board did not; do not compare the files with a shell command.
- `kicad-tool export --project <folder> --kind sch-pdf --per-sheet` gives one PDF per sheet for read_doc.

Cite the run folder (`result.json`, `report.md`) of every run you rely on.
