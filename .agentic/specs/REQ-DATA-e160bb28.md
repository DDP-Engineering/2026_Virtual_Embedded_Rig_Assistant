# REQ-DATA-e160bb28 — freecad plugin: fit (PCB in an enclosure) and freshness

Extends the freecad plugin (spec REQ-DATA-10208140; run folders, staging, safe mode, exit codes and result header
unchanged). Observations: KiCad 10.0.8 through kicad-tool 0.4.0 and FreeCAD 1.1.4 on Windows 11, 2026-12-01.

## 1 Command line

```text
freecad-tool fit --enclosure FILE.FCStd --board-run DIR --step-run DIR [--json TEXT | --input FILE]
freecad-tool freshness --run DIR
fit also takes [--run-id ID] [--results-dir DIR] [--time-limit SECONDS]
```

`--board-run` is a kicad-tool `inspect` run folder, `--step-run` a kicad-tool `export --kind step` run folder (their
`result.json` has `tool: "kicad-tool"`, `format: 1` and that `operation`; the STEP is the export's
`artifacts[kind=export-step]` path). Both folders, the STEP and the enclosure follow the path rules of `workspace.py`.
Refusals (exit 2): `kicad-run` (not such a run, missing STEP, board facts without width, height, thickness or with a
footprint without reference or numeric position), `revision` (the two runs' board files,
`project.files[role=board].sha256`, differ, or the board file found there now has another hash), `enclosure` (not an
FCStd), the document rules of the base spec. When the board file is not where kicad-tool read it, the run warns
(`board-file`) and freshness cannot watch it.

## 2 Request

`{"origin"?: [x, y, z], "rotation"?: 0|90|180|270, "clearance"?: 0.5, "tolerance"?: 0.2, "holeTolerance"?: 0.1,
"connectors"?: [{"ref", "direction": "+x"|"-x"|"+y"|"-y"|"+z"|"-z", "depth"?: number}]}`, lengths in mm.
Without `origin` the enclosure must be a template document with Parameters `boardX`, `boardY`, `boardZ`, else
`datum` refusal. Defaults are shown; `clearance` and `tolerance` >= 0, `holeTolerance` > 0, at most 32 connectors with
references that the inspected board has (`connector` refusal otherwise).

## 3 Placement

The STEP's board body is the solid labelled `<board>_PCB`; the components are the top-level instances (KiCad names
them after the footprint) at their footprint position `(x, -y)` on the board top; copper (tracks, pads, zones) is
part of the board. An instance is matched to the inspected footprint whose `(x, -y)` lies within 0.01 mm of its
placement (both coordinates); several footprints there are told apart by the instance name, which starts with the
footprint name, and each footprint matches one instance. The transform rotates the board by `rotation` about Z around the body's lower-left corner, then moves the
rotated body's lower-left-bottom bounding-box corner to the datum; result `placement` {`origin`, `rotation`,
`source`: template|declared, `bodyBox` before and after}.

## 4 Checks (each pass, fail or unknown)

- `board-size` the body's x/y size equals the inspected width/height (0.01 mm) and, for a template enclosure,
  `boardLength`/`boardWidth` (0.01 mm, after rotation); `board-thickness` the body is not thicker than the inspected
  thickness and at least 80 % of it; `board-side` every front-side (F.Cu) instance reaches above the body top and
  every back-side one below its bottom.
- `collision-<ref>` per component (and `collision-board` for body and copper): the common volume with each enclosure
  result solid; fail above 1e-6 mm^3, naming the object and volume.
- `clearance-<ref>` per component without a collision: the minimum distance d to the enclosure solids; fail when
  d < clearance, unknown when clearance <= d < clearance + tolerance, else pass.
- `hole-<ref>` per mounting-hole footprint (lib id containing `MountingHole`, or a reference `H<n>` or `MH<n>`; a part
  left out of the BOM is not one): the distance between its placed axis and the nearest vertical cylindrical enclosure face's axis; fail
  above `holeTolerance`.
- `access-<ref>` per declared connector: a box with the connector's cross-section normal to `direction`, from its
  face in that direction to `depth` (default: past the enclosure's bounding box by 1 mm); fail when it meets an
  enclosure solid (above 1e-6 mm^3), naming the object and volume.
- `unmodelled-<ref>` per footprint in the BOM, not DNP, without an instance: unknown, with its placed position.

Run verdict: fail if a check fails, else unknown if a check is unknown, else pass.

## 5 Outputs

`fit/assembly.FCStd` (enclosure result solids, the placed board as `Board` and per component an object `C_<ref>`
labelled `<ref>`) and
`fit/assembly.step`, `drawing.svg` and `views/` of the assembly without the enclosure solids that lie wholly above the
board (a lid would hide it); result `fit` {`placement`, `components` [{`ref`, `libId`, `side`, `position` (the placed footprint origin on the
board's bottom plane), `modelled`, `bbox` (modelled only)}], `assembly` {`solids`, `enclosureSolids`, `boardSolids`,
`stepSolids` (reread from assembly.step)}};
`sources` lists the enclosure, the STEP, both kicad-tool result.json files and the KiCad board file
(`project.files[role=board].path`, relative to the working directory kicad-tool ran in, the workbench) with their sha256.

## 6 freshness

`freshness --run DIR` reads the run's `result.json` (kind `freecad-result`), rehashes every entry of `sources` and
of `request` when it came from a file, and prints `{status: current|stale, changed: [{path, role, reason:
changed|missing}]}`; it writes no run folder. A folder without a freecad-tool result is refused (`run`).
