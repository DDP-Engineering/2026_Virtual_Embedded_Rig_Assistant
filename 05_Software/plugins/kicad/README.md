# kicad

Analyse KiCad projects in VERA without changing them: files from KiCad 8 on, run by KiCad 10. The sheet hierarchy,
symbol instances, nets, design variants, board layers, statistics and net classes; KiCad's ERC and DRC with
exclusions, objects and positions; review facts; a BOM the parts-search plugin imports; pin maps with a C header;
diffs between revisions; inspection, fabrication and 3D exports, each checked; the project's jobsets. The exact
interface is the specification `.agentic/specs/REQ-DATA-c32834e3.md` of the VERA repository and
`kicad-tool <operation> --help`.

## Programs

- `kicad-cli` finds your KiCad: PATH first, then `%ProgramFiles%\KiCad\<newest>\bin\kicad-cli.exe` on Windows,
  `/usr/bin/kicad-cli` on Linux. VERA checks that it reports KiCad 10 (`kicad-cli version`) and never installs
  KiCad; install it from https://www.kicad.org/download/. Only `version` and `--help` may run directly: every
  other kicad-cli command is blocked, because kicad-cli writes into the folder of the files it reads (it creates
  or rewrites `<project>.kicad_prl`) and can save or upgrade a project.
- `kicad-tool` (a Python script on the standard library, run by VERA's uv offline) takes the highest KiCad 10
  among PATH, the Program Files and per-user (`%LOCALAPPDATA%\Programs\KiCad`) installs on Windows, `/usr/bin`,
  `/usr/local/bin` and a Flatpak KiCad on Linux (or one named by `VERA_PROGRAM_KICAD_CLI`). It copies what an
  operation needs into a temporary folder and runs kicad-cli only there. Without KiCad 10, `inspect` still runs from
  the files (hierarchy, instances, variants, board facts; no nets) and `query` needs no KiCad; the other operations
  answer with a `kicad` refusal naming what was searched.

## Operations

```text
kicad-tool inspect       --project P [--variant V]        hierarchy, instances, nets, variants, board facts and statistics
kicad-tool erc           --project P                      electrical rules check, every severity and exclusion
kicad-tool drc           --project P [--no-refill-zones]  design rules check (zones refilled on the copy), unconnected, parity
kicad-tool bom           --project P [--variant V] [--fields LCSC,...]   bom.csv and bom.json
kicad-tool netlist       --project P [--variant V]        KiCad's netlist and nets.json
kicad-tool export        --project P --kind KIND [--layers ...] [--variant V] [--include-dnp] [--per-sheet] [--preset ...]
kicad-tool review-report --project P [--no-refill-zones]  inspect, ERC, DRC and review facts with report.md
kicad-tool pinmap        --project P [--ref U1,U2] [--no-header]   pin tables and C headers
kicad-tool diff          --project P --against Q | --against-rev REV   what changed between revisions
kicad-tool jobset        --project P [--jobset FILE] [--output ID]     the project's KiCad jobset, on a copy
kicad-tool query         --run RUN [--section S] [--filter T] [--ref R] [--net N] [--offset N] [--limit N]
```

`P` is the `.kicad_pro`, `.kicad_sch` or `.kicad_pcb` of the project or its folder, inside the working directory.
Every operation but `query` also takes `--results-dir DIR` (default `electronics-results`) and `--run-id ID`. Export
kinds: `sch-pdf` (`--per-sheet` adds one PDF per sheet), `sch-svg`, `pcb-pdf`, `pcb-svg`, `gerbers`, `drill`, `pos`,
`fab` (`--preset generic|jlcpcb|pcbway`), `step`, `glb`, `ipc2581`, `odb`, `dxf`.

Defaults instead of questions: without `--layers` Gerbers and fab packages take every copper layer with masks,
silkscreens, pastes and the outline, PDF and SVG take copper, silkscreen and fab layers over the outline, DXF the
outline and fab layers; DRC refills zones on the copy; position files and fab packages leave DNP parts out; a
folder gives its project; pinmap takes the IC with the most pins. Each default is listed under `assumptions`.
`--layers` takes canonical (`F.SilkS`), standard (`F.Silkscreen`) and the board's own layer names; an unknown name
is left out with a warning. A `--layers`, `--include-dnp`, `--per-sheet` or `--preset` that does not apply to a kind
is ignored with a warning. An unknown `--variant` falls back to the default variant with a warning.

Each run creates `<results-dir>/<run-id>/` with `result.json` (everything), `report.md` (summary and findings
first, project files and hashes last) and KiCad's own files (`erc.json`, `drc.json`, `netlist.net`, `stats.json`,
`exports/...`), and prints a brief JSON document of at most 8 000 characters: counts and the top items of each type
first, then warnings, assumptions, limits, the result paths and `sections`, the lists `kicad-tool query` pages
through. File hashes appear only in `result.json`.

`bom.csv` has the columns `Quantity,References,Value,Footprint,Manufacturer,MPN,Description,Datasheet,DNP` (plus
`--fields`); MPN and manufacturer come from the field names parts-search reads (`MPN`, `Manufacturer Part Number`,
`Mfr PN`, `Part Number`, ...; `Manufacturer`, `Mfr`, ...), so `parts-compare bom-import` takes the file as it is. A
cell that starts with `=` or `@`, or with `+` or `-` and holds `(`, `|` or `!`, gets a leading `'` so a spreadsheet
shows it as text; values such as `+3V3` stay as they are.

## What it guarantees

- The project is never changed. The files an operation needs are hashed and copied; kicad-cli works on the copy;
  after the last call the sources are hashed again and a run whose sources changed is discarded (exit 3). DRC's
  zone refill and the jobset's outputs stay in the copy; nothing is ever saved. A jobset runs from a rewritten
  copy whose outputs all land in the run folder.
- A symbol instance is identified by its sheet's UUID path and the symbol UUID; multi-unit parts keep their unit.
  Nets come from KiCad's netlist, never from drawing geometry. KiCad 8 and 9 boards name nets by number; they are
  read as names.
- ERC and DRC violations are results (exit 0) with every severity, the sheet, objects, positions and the checks
  KiCad ignored. A violation excluded in KiCad counts as `exclusion` (KiCad 10.0.8's ERC reports an excluded
  violation a second time; that copy is dropped). Missing libraries are grouped by library. `erc` also lists
  duplicate references, which KiCad 10's ERC does not report. DRC always carries the limit that zero violations
  does not validate function, current capacity, impedance or return paths.
- Read tolerantly, never refused: a missing sheet, one outside the workbench (read in Bypass mode) or named through
  a variable kicad-tool cannot resolve becomes a `missingSheets` finding and the run goes on; sheets shared with
  `../` inside the workbench are copied; libraries and drawing sheets named through user variables, on network paths
  or of other library types are left to KiCad, which reads them, with a warning; any project text variable is accepted; a project file
  that is no JSON gives KiCad's defaults; ERC's simulation model check is set to ignore on the copy (an
  assumption); a board of any size is read in one streamed pass; past 2048 files, library files are copied without
  a hash (a warning). Refused (exit 2): nothing to analyse (no schematic for ERC, no board for DRC), a file KiCad
  could not read either (malformed, KiCad 5 or older than KiCad 8, newer than KiCad 10), a missing or non-10 KiCad (except for `inspect` and `query`),
  paths outside the working directory outside Bypass mode.
- Exports are checked: PDF structure and page counts, SVG and DXF files per sheet or layer, one Gerber with
  `%TF.FileFunction` per layer plus every copper layer and the outline, drill and position counts against the
  board, 3D and IPC files by their headers. A failed check is reported, not hidden. Fab presets use the board
  houses' public column names and apply no rotation offsets.

## Paths and limits

Paths follow the rules of `elec-calc` (shared module `workspace.py`): at most 1024 UTF-16 units, no control
characters, no network or device path, inside the working directory (anywhere in Bypass mode), run folders never
inside `.vera` and never overwritten. The work copy keeps the files' places relative to their nearest common folder
and that folder's name, so `../` paths reach the copy. 3D models are copied only for `step` and `glb`. A run stopped
by killing it leaves its temporary copy behind; the project stays unchanged.

## What it does not do

It changes no schematic or board, reconstructs no connectivity from pictures, runs no OCR, judges no circuit by
itself (the skills guide that review) and runs no upgrade. Verified with KiCad 10.0.8 on Windows 11, also through
VERA's provisioner and runner with a real uv; the native Ubuntu x64 run and a Flatpak KiCad are not verified.
