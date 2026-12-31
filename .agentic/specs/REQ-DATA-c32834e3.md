# REQ-DATA-c32834e3 — kicad-tool 0.4.1: command line, work copy, result documents and operations

Programs of the official plugin `kicad` (`05_Software/plugins/kicad/`): `kicad-cli`, a find for the
user's KiCad, and `kicad-tool`, a standard-library PEP 723 script (`scripts/kicad_tool.py` with the
support package `scripts/kicad_support/`) that runs KiCad's command-line interface on a copy of a
project and returns structured results. Every requirement of the plugin refers to this file for exact
names. KiCad 10 is the supported binary and files from KiCad 8 on are read; the observations below were made with
KiCad 10.0.8. Reading is tolerant: what is missing or oddly spelled gets a default (listed under `assumptions`) or a
`warnings` entry and the run goes on; only what cannot run at all is refused (§7).

## 1 Programs and KiCad discovery

- `kicad-cli` (manifest find): Windows `%PATH%`, then `%ProgramFiles%/KiCad/*/bin/kicad-cli.exe`;
  Linux `$PATH`, then `/usr/bin/kicad-cli`. Version probe `kicad-cli version`, match
  `^(\d+\.\d+\.\d+)`, range `>=10.0,<11`; the hint names https://www.kicad.org/download/.
  Rules: `kicad-cli {version,--version,-v,--help,-h} *` is `safe`; `kicad-cli {sch,pcb,fp,sym,jobset} *` (every
  other subcommand kicad-cli 10 has) is `blocked` with a note that `kicad-tool` runs KiCad on a copy of the
  project; any other text keeps VERA's default `device-write`. `kicad-tool {inspect,erc,drc,bom,netlist,export,
  review-report,pinmap,diff,jobset} *` and `kicad-tool query *` are `safe`.
- `kicad-tool` declares no `uses`, so VERA runs it also when it found no kicad-cli. A kicad-cli named by
  `VERA_PROGRAM_KICAD_CLI` in the environment is used when it reports KiCad 10. Otherwise kicad-tool searches: each absolute PATH entry in order (a relative entry
  would name a workbench folder), then on Windows `<root>\<folder>\bin\kicad-cli.exe` for the roots
  `<Program Files>\KiCad` (known-folder API) and `%LOCALAPPDATA%\Programs\KiCad`, folders in descending numeric-aware
  name order; on Linux `/usr/bin` and `/usr/local/bin`, then a Flatpak KiCad (`flatpak run --command=kicad-cli
  org.kicad.KiCad`, with its work copy under `~/.cache/kicad-tool` because a Flatpak has its own `/tmp`). Each
  candidate runs `kicad-cli version` (60 s); the highest version with major 10 is taken. None: `inspect` runs from
  the files alone (§6.1) with a warning naming what was searched, `query` needs no KiCad, and every other operation is
  refused (`kicad`, §7) naming what was searched and found.

## 2 Command line

```text
kicad-tool --version                     prints "kicad-tool <version>"
kicad-tool --help | -h
kicad-tool <operation> --help
kicad-tool <operation> --project PATH [--results-dir DIR] [--run-id ID] [operation options]
kicad-tool query --run RUN [--results-dir DIR] [--section NAME] [--filter TEXT] [--ref R] [--net N] [--match V] [--offset N] [--limit N]
```

- `<operation>`: `inspect`, `erc`, `drc`, `bom`, `netlist`, `export`, `review-report`, `pinmap`, `diff`, `jobset`,
  `query`, the first argument. Options follow argparse: unambiguous abbreviations are accepted and a repeated
  option takes its last value.
- `--project PATH`: a `.kicad_pro`, `.kicad_sch` or `.kicad_pcb` file, or a folder (its `.kicad_pro`, else
  `.kicad_sch`, else `.kicad_pcb`; one named like the folder first, the choice an assumption), or a path without
  suffix whose sibling has one. Its text follows the rules of `elec-calc --input` (spec REQ-DATA-3d15fdfc §1): at
  most 1024 UTF-16 units of valid Unicode without control characters, inside the working directory (anywhere in
  Bypass mode, `VERA_PATH_SCOPE=filesystem`), links resolved and still inside. The project folder is the file's
  folder and its name the file's stem.
- `--results-dir DIR`, `--run-id ID`: as for `elec-calc report` (default `electronics-results`, run id
  `<UTC yyyymmddThhmmssZ>-<8 random hex>`, never inside `.vera`, never a link out, created exclusively, never
  overwritten).
- `drc`, `review-report`: zones are refilled on the work copy by default (`--refill-zones`, the default, or
  `--no-refill-zones`); the summary and an assumption say which.
- `inspect`, `bom`, `netlist`, `export`, `pinmap`: `--variant NAME`, a KiCad 10 design variant; a name the project
  does not define is a warning and the default variant is used.
- `bom`: `--fields LIST`, extra fields as columns and grouping keys.
- `export`: `--kind KIND` (required) with KIND one of `sch-pdf`, `sch-svg`, `pcb-pdf`, `pcb-svg`, `gerbers`, `drill`,
  `pos`, `fab`, `step`, `glb`, `ipc2581`, `odb`, `dxf`; `--layers L1,L2,...` for `pcb-pdf`, `pcb-svg`, `gerbers`,
  `dxf`, `fab`; `--include-dnp` for `pos` and `fab`; `--per-sheet` for `sch-pdf`; `--preset generic|jlcpcb|pcbway`
  for `fab`. An option given for a kind that does not use it is ignored with a warning.
- `pinmap`: `--ref LIST` (any letter case; default the IC with the most pins, an assumption), `--no-header`.
- `diff`: `--against PATH` (a project file or folder, as `--project`) or `--against-rev REV` (a git revision of the
  repository holding the project folder, read with `git archive`); without either it is a `usage` refusal.
- `jobset`: `--jobset FILE` (default the first `.kicad_jobset` of the project folder, an assumption), `--output ID`.
- Only the ID of `jobset --output` reaches kicad-cli as given: the helper builds every kicad-cli argument itself, never uses
  `--save-board`, `upgrade`, `--define-var` or `--drawing-sheet`, uses `--variant` only with a variant the project
  defines and `jobset run` only on its rewritten copy (§6.10), and writes outputs only into the work folder.

## 3 Project files and the work copy

Each operation reads and copies only what it needs:

| Role | File | Read by |
|---|---|---|
| `project` | `<stem>.kicad_pro` | every operation |
| `schematic`, `sheet` | the named or `<stem>.kicad_sch` and every sheet file reached from it | all but board exports other than `fab` |
| `board` | the named or `<stem>.kicad_pcb` | inspect, drc, review-report, diff, jobset and board exports |
| `rules` | `<stem>.kicad_dru` | drc, review-report, jobset |
| `library-table`, `library` | `sym-lib-table`, `fp-lib-table` and the project libraries they name | erc, drc, review-report, jobset |
| `drawing-sheet` | a `.kicad_wks` the `.kicad_pro` names | plots (sch and pcb PDF/SVG, DXF), ipc2581, jobset |
| `model` | the 3D models footprints name | step, glb, jobset |

- Sheet files: a sheet's file is its first property named `Sheetfile` or `Sheet file` in any ASCII letter case
  (observed), with `\` read as `/`, KIPRJMOD, the project's text variables and the environment filled in, `~` as the
  home folder, relative to the folder of the schematic that contains the sheet. A sheet file that names no file,
  does not exist, includes itself, lies outside the workbench (outside Bypass mode), lies on a network path or names
  a variable kicad-tool cannot fill in is a `missingSheets` finding (`{sheet, file, in, reason}`) with a warning;
  the run goes on without it, as KiCad's own netlist and ERC do. A sheet named by an absolute path is read in place
  (not copied). A repeated sheet is one file with several instances; past 20000 sheet instances or 64 levels the walk
  stops with a warning.
- Libraries and drawing sheets: a path relative to the project (a leading KIPRJMOD in any of its four spellings, or
  no variable and not absolute) that lies inside the workbench (anywhere in Bypass mode) is copied, also with `../`
  (a `.kicad_mod`/`.kicad_sym` folder file by file); KiCad's own `KICAD<n>_...`/`KISYS...` variables, absolute paths,
  network paths (with a warning) and library types other than `KiCad` are left to KiCad, which reads them in place; a
  drawing sheet on a network path likewise gets a warning and is read by KiCad; a drawing sheet named through a
  variable, by an absolute path or outside the workbench is left to KiCad uncopied, without a warning; a user variable
  kicad-tool cannot fill in marks the library `unresolved`, one outside the workbench `outside`, each with a
  warning. `result.json` lists every library (not drawing sheets) with its table, name, type, uri and status.
- Project file: invalid JSON gives a warning, KiCad's defaults and no copy of the file; any text variable and any
  value is accepted. When ERC runs and `erc.rule_severities.simulation_model_issue` is not `ignore`, the copy of
  the project file sets it to `ignore` and an assumption says so (the check would open every model file).
- Hashing: every file is hashed (SHA-256) when read; past 2048 files library files are copied without a hash and a
  warning gives their number. kicad-cli runs only on the work copy, a folder made by `tempfile.mkdtemp(prefix=
  "kicad-tool-")` that reproduces the nearest common folder of the copied files under that folder's own name, so a
  `../` path reaches the copy. kicad-cli creates or rewrites `<stem>.kicad_prl` in the folder of the file it reads
  (observed). The work copy is removed when the run ends; only a stop that kills the process leaves it behind.
- After the last kicad-cli call every hashed source is hashed again; a changed or missing source ends the run with
  `source` (exit 3).

## 4 Native files and the S-expression parser

- Tokens: `(`, `)`, double-quoted strings and atoms, split at space, tab, CR and LF (schematics, boards and netlists
  also at NUL); an atom runs to the next split or parenthesis, quotes and any other character included. In
  schematics, boards and netlists a line whose first character after blanks (NUL included) is `#` is a comment, a
  string ends on its own line, and strings undo the escapes `\\`, `\"`, `\a`, `\b`, `\f`, `\n`, `\r`, `\t`, `\v`,
  `\x` with one or two hex digits and one to three octal digits (low 8 bits); library tables have no comments and no
  escapes. A file is one top-level list, nesting at most 256. An unterminated string, an unbalanced parenthesis or
  trailing content is a `project` problem naming the file and the 1-based line and column.
- Boards are read one top-level item at a time (`sexpr.iterate`), so a board of any size is read with bounded
  memory (88 MB in about 11 s, observed); board exports and DRC that need only the format read the header.
- Format version: the top-level `(version N)`. A file whose first bytes are KiCad 5's (`EESchema`, `PCBNEW`) is
  refused with a message that KiCad 10 must open and save it first. A version above KiCad 10's (schematic 20260306,
  board 20260206) is refused as saved by a newer KiCad, one below KiCad 8's (schematic 20231120, board 20240108) as
  saved by an older KiCad. KiCad 8 and 9 versions run; one warning lists those files.
- Fields read: schematic `version`, `uuid`, sheets (`Sheetname`, `Sheetfile`, `uuid`, page), placed symbols'
  instance entries (reference, unit, `(variant (name N) (dnp ..) (in_bom ..) (on_board ..) (field (name F)
  (value V)))`); board `version`, `general.thickness`, `layers` (ordinal, canonical name, type, user name),
  `setup/stackup`, the net table `(net N "name")` (KiCad 8 and 9 name nets by number on items), footprints
  (reference, value, library id, layer, position, rotation, `attr` flags, pads with nets, 3D models), segments and
  arcs, vias (size, drill, type, net), zones (net, `net_name`, layers); project `net_settings`, `text_variables`,
  `schematic.variants`, `erc.rule_severities`, drawing sheets. Connectivity comes from KiCad's netlist (§6.2).

## 5 Result document, brief and run folder

Each operation but `query` creates `<results-dir>/<run-id>/` exclusively and writes there the KiCad outputs it
asked for, `result.json` and `report.md`.

`result.json` (UTF-8, indented): `format 1, tool, version, operation, status "completed", runId, started, finished,
kicad {executable, version}, project {folder, name, files: [{path, role, bytes, sha256 (null when not hashed),
format?, inPlace?}]}, summary {...§6...}, warnings [text], assumptions [text], limits [text], artifacts [{path,
kind, bytes}], result, report, libraries? [{table, name, type, uri, status}]`. Paths are relative to the
working directory with `/`; coordinates are in mm as KiCad reports them.

The printed document is a brief of at most 8 000 UTF-16 units: `format, tool, version, operation, status, runId,
summary` (counts first, then the top items: up to 12 violations, severest first and at most three of a type before
other types, grouped library issues, the BOM's first rows, the largest nets, export checks and failed files first),
`warnings` and `assumptions` (each cut to 400 units, at most 12), `limits`, `project {folder, name}`, `kicad`,
`result`, `report`, `sections` (each list of the summary and `project.files` with its length), `artifacts` (paths, at
most 20), `artifactCount`, `truncated`, and `query` (how to page). When the brief exceeds the bound its longest lists
are halved until it fits and `truncated` is true. The brief holds no file hashes. `report.md` starts with
the summary and the findings by type and ends with the project files and their hashes.

## 6 Operations

### 6.1 inspect

Needs a schematic or a board. Calls `sch export netlist --format kicadsexpr` (schematic) and `pcb export stats
--format json` (board). Without KiCad 10 it runs from the files alone, with a warning: the instances come from the
schematics' placed symbols (reference, unit, value, footprint, fields, flags, variant changes), `nets` is empty, and the
board facts come from the board file with KiCad's dimensions and counts null; `kicad` is null in the document. Summary: `counts {sheets, instances, parts, nets, footprints}`, `variants`,
`missingSheets`, `hierarchy` (`path`, `uuidPath`, `file`, `sheetName`, `page`), `instances` (`uuidPath` - the
identity -, `reference`, `unit`, `value`, `footprint`, `libId`, `sheetPath`, `fields`, `mpn`, `manufacturer`,
`datasheet`, `description`, `dnp`, `excludeFromBom`, `excludeFromBoard`, with a variant's changes applied), `nets`
(code, name, class, nodes with reference, pin, `pinFunction` as KiCad writes it, `pinName` without KiCad's `_<pin>`
suffix, pin type) and `board`: layers, stackup, dimensions and counts from KiCad's statistics (KiCad's "none",
INT_MAX nm, reads as null), footprints, per-net tracks, vias (with `type` for blind, buried and micro), zones, net
classes and patterns, `statistics` (copper layers, the narrowest track, per net class the rule's and the narrowest
drawn track width with `narrowerThanRule`, via kinds and sizes, `impedanceInputs`: per copper layer and adjacent
dielectric the copper thickness, dielectric thickness and εr) and `unconnected: not-evaluated`. MPN and
manufacturer are the first non-empty field among the names parts-search reads, compared without case, spaces or
punctuation (MPN `mpn`, `manufacturerpartnumber`, `mfrpartnumber`, `mfrno`, `mfrpn`, `partnumber`, `manufacturerpn`,
`pn`; manufacturer `manufacturer`, `mfr`, `mfg`, `maker`, `manufacturername`).

### 6.2 netlist

Needs a schematic. Writes KiCad's `netlist.net` (kicadsexpr, with `--variant`) and `nets.json` (nets and components
by reference with their instances).

### 6.3 bom

Needs a schematic. `bom.json` (rows, excluded instances, every instance) and `bom.csv` (UTF-8, header
`Quantity,References,Value,Footprint,Manufacturer,MPN,Description,Datasheet,DNP` plus `--fields`), which
parts-search's `bom-import` reads unchanged. A row groups instances with equal value, footprint, manufacturer, MPN,
DNP flag and extra fields; references are sorted naturally and counted once per part (all units of a multi-unit
symbol are one part). Counts: `rows`, `parts`, `excluded`, `dnp`.

### 6.4 erc

Needs a schematic. Calls `sch erc --format json --severity-all --units mm`; keeps `erc.json`. A violation KiCad
marks `"excluded": true` has severity `exclusion` and keeps KiCad's in `kicadSeverity`; kicad-cli 10.0.8 reports an
excluded violation a second time unexcluded (observed), and that copy (same type, sheet and items) is dropped.
Summary: counts by severity (`error`, `warning`, `exclusion`) and by type; violations (type, severity, description,
sheet path and uuid path, items with description, uuid, x, y and the symbol's reference); `ignoredChecks`;
`libraryIssues` grouped as `{kind, library, count}`; `missingSheets`; `duplicateReferences` and `duplicateCount`,
kicad-tool's own check (each reference two placed instances carry for one unit; power symbols and unannotated ones
not counted; an instance without an entry for its path is left out with a warning).

### 6.5 drc

Needs a board. Calls `pcb drc --format json --severity-all --units mm`, with `--schematic-parity` when the project
has a schematic and `--refill-zones` unless `--no-refill-zones`; keeps `drc.json`. Summary: `counts` (violations by
severity with exclusions as in 6.4, unconnected and parity as totals), `types`, the entries (footprint items carry
the reference KiCad names), `ignoredChecks`, `libraryIssues`, `zonesRefilled`, `parityChecked`. `limits` always
states that zero violations does not validate function, current capacity, impedance or return paths.

### 6.6 export

| Kind | kicad-cli | Output in the run folder | Check |
|---|---|---|---|
| `sch-pdf` | `sch export pdf` (and `--pages N` per sheet with `--per-sheet`) | `exports/<stem>.pdf`, `exports/sheets/<stem>-p<page>-<path>.pdf` | `%PDF-` … `%%EOF`; pages against sheet instances |
| `sch-svg` | `sch export svg` | `exports/sch-svg/*.svg` | root `svg`; one per sheet instance |
| `pcb-pdf` | `pcb export pdf --mode-multipage` | `exports/<stem>-pcb.pdf` | as PDF; pages against layers |
| `pcb-svg` | `pcb export svg --mode-multi` | `exports/pcb-svg/*.svg` | root `svg`; one per layer |
| `gerbers` | `pcb export gerbers` (X2, netlist attributes, precision 6) | `exports/gerbers/` | `%TF.FileFunction` per layer matching it, `M02*`, the job file; every copper layer of the board and Edge.Cuts exported |
| `drill` | `pcb export drill --format excellon --excellon-units mm --excellon-separate-th --generate-report` | `exports/drill/` | `M48`, `M30`, hole counts against the board |
| `pos` | `pcb export pos --format csv --units mm --side both` and `--exclude-dnp` unless `--include-dnp` | `exports/<stem>-pos.csv` | header; rows against footprints not excluded (nor DNP) |
| `fab` | gerbers, drill and pos as above | `exports/fab/`, the position file as `exports/pos.csv` | the checks above; a zip of the Gerber and drill files; the preset's BOM and placement |
| `step`, `glb` | `pcb export step|glb --force --include-tracks --include-pads --include-zones --subst-models` | `exports/<stem>.step|glb` | `ISO-10303-21;` / `glTF` |
| `ipc2581` | `pcb export ipc2581 --units mm` | `exports/<stem>.xml` | root `IPC-2581` |
| `odb` | `pcb export odb --units mm --compression zip` | `exports/<stem>.zip` | a zip archive |
| `dxf` | `pcb export dxf --output-units mm --mode-multi` | `exports/dxf/*.dxf` | `SECTION` … `EOF`; one per layer |

Layers are taken as kicad-cli takes them: canonical (`F.SilkS`), KiCad's standard names (`F.Silkscreen`,
`F.Courtyard`, `User.Drawings`, …) or the board's user names, any letter case; an unknown name is left out with a
warning (kicad-cli would plot the others silently, observed); none left gives the default set. Default sets (each
an assumption): Gerbers and fab every copper layer top to bottom, `F.Mask`, `B.Mask`, `F.SilkS`, `B.SilkS`,
`F.Paste`, `B.Paste`, `Edge.Cuts`; PDF and SVG copper, silkscreens and fab layers with `Edge.Cuts` as a common
layer; DXF `Edge.Cuts`, `F.Fab`, `B.Fab`. Presets of `fab`: `generic` (kicad-tool's BOM and KiCad's position file),
`jlcpcb` (BOM `Comment,Designator,Footprint,LCSC Part #` with the LCSC number from a field named like `LCSC`, CPL
`Designator,Mid X,Mid Y,Layer,Rotation`), `pcbway` (BOM `Item #,Designator,Qty,Manufacturer,Mfg Part #,Description /
Value,Package/Footprint,Type`, the same CPL); the position file and CPL leave DNP parts out unless `--include-dnp`;
the `generic` BOM keeps DNP rows flagged, the `jlcpcb` and `pcbway` BOMs leave them out; rotations are KiCad's and,
for `jlcpcb` and `pcbway`, a limit says no rotation offsets were applied. A failed check is reported, not hidden; the run still completes.

### 6.7 review-report

Runs `inspect`, then `erc` when there is a schematic and `drc` when there is a board, in one run folder. Summary:
`counts`, `missingSheets`, `erc`, `drc` (6.4, 6.5, or null), `facts`, `hierarchy`, `instances`, `nets`, `board`.
Facts from net names, reference prefixes and pin types: `powerNets` (a `power_in` or `power_out` pin), `powerTree`
(parts with a non-ground power input and a power output rail, with each rail's loads), `decoupling` (per part and
non-ground `power_in` rail the capacitors from that rail to a ground net), `i2c` (nets named SDA or SCL and the
resistors from them to a power net), `debugNets` (SWD, JTAG, reset, boot, UART, USB data nets and their
connectors), `unconnectedPins` (pins on KiCad's `unconnected-(...)` nets that are not no-connect pins),
`singleNodeNets` (KiCad's `unconnected-(...)` nets left out), `withoutFootprint`, `withoutMpn` (fitted parts but
test points, holes, fiducials, logos), `withoutDatasheet` (ICs), `dnp`. `report.md`: Summary, KiCad checks (counts,
findings by type, the first 50 violations), Facts for review, Warnings, Assumptions, Limits (the DRC limit; the facts
are not a functional review; a net is not sized without its electrical requirements; facts depend on names and pin
types), Project files.

### 6.8 pinmap

Needs a schematic. From the netlist, per part (`--ref`, else the IC with the most pins): every pin with `reference`,
`pin`, `name` (`pinName`), `type`, `net` (empty on KiCad's `unconnected-(...)` nets) and `unconnected`;
`pinmap.json`, `pinmap.csv` (`Reference,Pin,Name,Type,Net`) and, unless `--no-header`, `pinmap_<ref>.h` with one
`#define <NAME>_PORT <port>` and `#define <NAME>_PIN <pin>  /* <gpio>, pin <n>, net <net> */` per signal pin whose
name holds a GPIO among its `/`-separated functions - nRF `P<port>.<pin>`, STM32 or AVR `P<letter><pin>` (port A = 0),
RP2040 or ESP32 `GPIO<n>` or `IO<n>` (port 0) - and the other signal pins (reset, SWD) listed in a comment; no power,
ground or unconnected pins. `<NAME>` is the net's last label segment, for an unnamed net (`Net-(...)`) the pin's
function that is not the GPIO (`XL1`); a repeated name gets `_2`, …. An unknown reference is a warning.

### 6.9 diff

Reads the project and the other revision (`--against`, or `--against-rev` extracted with `git archive` into the work
folder; sheets outside the project folder are not in that archive), runs each netlist on its own copy and reads both
boards. Changes `{change, item, detail}`: parts added, removed or changed (value, footprint, MPN, DNP, BOM flag); nets
added, removed or whose pins changed (`connections`); footprints added, removed, moved, turned, flipped or changed;
`boardTotals` gives copper layers, footprints, track segments and length, vias and zones that differ. Items match by
reference and net name. `fileChanges` lists the project files added, removed or changed between the revisions by their
path in the project folder and SHA-256; when the schematic changed and every board file is the same, a warning says
the PCB does not have the changes yet.

### 6.10 jobset

Copies the jobset with every destination's `output_path` set to `kicad-tool-out/<n>/<name>` (archives end in `.zip`)
and every absolute, climbing or variable job output reduced to its last part (KiCad 10.0.8 writes an archive
destination's absolute path as given, observed), runs `jobset run --file <copy> [--output ID] <project>` in the work
copy (exit 0, or 6 when some jobs failed, observed), and keeps every new file of the work copy under
`exports/jobset/` with `jobset-log.txt`. Summary: `jobset`, `counts {files, failedJobs, jobs}`, `rewritten`, `files`.

### 6.11 query

Reads one run's `result.json` (`--run` a run id under `--results-dir`, a run folder or the file, paths as
`--project`); without `--section` lists every list with its length. A section is a dotted path or its last name (the
shortest match; others under `otherSections`). `--filter` keeps items holding the text anywhere (any case); `--ref`,
`--net`, `--match` keep items holding that exact value (or `REF.pin`). Prints `{section, total, offset, items,
returned, next}` within the brief's bound (`next` null on the last page). Writes nothing.

## 7 Problems and exit codes

| Exit | Status | When |
|---|---|---|
| 0 | `completed` | the operation ran; violations, findings and failed export checks are results |
| 2 | `refused` | `usage` (unknown operation, missing required option, diff without a revision), `path` (outside the working directory outside Bypass mode, except `--against`, an existing run folder, no run to query), `project` (no project file, a file KiCad could not read either: malformed, KiCad 5 or older than KiCad 8 or newer than KiCad 10; no schematic or board the operation needs; a project file resolving outside the workbench; git cannot give the revision; a refused `--against` path), `kicad` (no KiCad 10, for every operation but `inspect` and `query`) - before any kicad-cli run of the operation; nothing is left in the results directory |
| 3 | `failed` | `run` (kicad-cli could not start, exited with a code it does not allow, timed out - each call at most 1500 s and all calls of a run within 1700 s - or produced no expected output; the message quotes the last 2000 characters of its output; or any other unexpected error after the copy), `source` (a source changed during the run), `output` (the work folder or the run folder could not be created or written); for `run` and `source` failures no run folder is created, and an `output` failure removes a half-written one |

A refusal or failure prints `{format, tool, version, operation, status, runId?, errors: [{code, path, message}]}`.

## Acceptance

The fixtures under `05_Software/tests/fixtures/kicad/` (fictional projects made for these tests, see its README)
give: a hierarchical schematic with a sheet used twice whose instances keep distinct `uuidPath`s and references;
planted ERC defects reported with their types, severities and objects; a board with a short, a clearance violation
and an unrouted net reported by DRC; ERC and DRC exclusions counted as exclusions; a KiCad 9 board whose numbered
nets read as names; an MCU board with a multi-unit part, a variant, a DNP part, review facts, a pin map and
fabrication packages; a project read tolerantly (a `../` sheet, a missing sheet, a user-variable library, a text
variable chain, the model check); a jobset whose outputs stay in the run folder; exports whose checks pass; source
hashes equal before and after every operation, after a refusal, after a failure and after a stopped run; the
refusals of §7 with their messages.

## Assumptions

- KiCad 10.0.8 is the observed version; the format versions of §4 are those it writes. With it, the netlist marks
  DNP and exclusions with the properties `dnp`, `exclude_from_bom` and `exclude_from_board` and writes a pin's
  function as `<name>_<number>`, a sheet file resolves from the folder of the referencing schematic, `sch export
  svg` writes one file per sheet instance, `sch export pdf --pages N` prints the sheet with page number N, and
  kicad-cli started detached on Windows prints nothing.
- The board houses' column names are those of their public assembly guides at the time of writing.
- The path rules of `elec-calc` live in `workspace.py`, a byte-identical copy in `elec_support` and `kicad_support`.
