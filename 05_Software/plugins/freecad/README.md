# freecad - mechanical models with FreeCAD

Technical reference of the `freecad` plugin; user help is in `help/`. Contract: spec REQ-DATA-10208140 of the VERA
repository (`.agentic/specs/`).

## Programs

- `freecadcmd` - FreeCAD's console program, FreeCAD 1.1 or 26.3 with any patch release (`engine.SUPPORTED`; `plugin.yaml` declares
  their span). The first supported one is used; another version found before it is passed over. Found on `PATH`,
  `%ProgramFiles%/FreeCAD */bin/freecadcmd.exe`, `%LOCALAPPDATA%/Programs/FreeCAD */bin/freecadcmd.exe`,
  `/usr/bin/freecadcmd` and `/usr/local/bin/freecadcmd`. On Windows x64 VERA can install the official
  **FreeCAD 1.1.4** portable archive `FreeCAD_1.1.4-Windows-x86_64-py311.7z` (418 088 341 bytes, SHA-256
  `4828741fc91ee37fafcdb97a1abacb18b04ba451ac4372d9ff7a7349b36f4d6d`) from the FreeCAD GitHub release. On Ubuntu
  install FreeCAD 1.1 or 26.3 from the FreeCAD PPA, or extract the official AppImage (`--appimage-extract`) and put its
  `squashfs-root/usr/bin` on `PATH`. Every direct `freecadcmd` command is blocked: it runs any script it is given.
- `freecad-tool` - `scripts/freecad_tool.py`, a standard-library PEP 723 script; support package
  `scripts/freecad_support/`, FreeCAD-side worker in `scripts/freecad_support/worker/`.

FreeCAD is free software under the LGPL (version 2 or later). VERA downloads it from the official release at the
user's action and never redistributes it.

## How a run works

1. freecad-tool checks the command line, paths (`workspace.py`, byte-identical in the electronics and lab plugins),
   the request and the template rules, and reads every FCStd with the standard library: a `<!DOCTYPE>` or entity, a
   pickled Python value, a Python object whose module is not part of the FreeCAD installation and a link to another
   file are refused (exit 2) before FreeCAD starts.
2. It creates `<results>/.staging-<run-id>-<hex>/`, copies the model, the worker and the template rules into it and
   runs `freecadcmd --safe-mode worker/worker_main.py` there. `--safe-mode` gives FreeCAD temporary user folders:
   no user addon, macro or preference takes part. FreeCAD 1.1.4 ignores `FREECAD_USER_HOME`, `FREECAD_USER_DATA`
   and `-u` for this (observed), so safe mode is the isolation. The time limit (`--time-limit`, 5..1800 s, default
   300) kills FreeCAD's process tree.
3. script, generate and modify save the candidate (`candidate/<name>.FCStd`, `candidate/<name>.step`), write `drawing.svg`
   and `views/` (SVG views and PNG pictures for the agent), then a second FreeCAD process reopens both files; a candidate whose solids, volume or bounding box
   differ is a failed run (exit 3). `window.py` writes the candidate's `GuiDocument.xml`, which
   FreeCAD's console does not: a changed model keeps the source's colours and visibility, a new one shows its results.
   Without that file FreeCAD 1.1 opens a document with every object hidden.
4. The source hashes are checked again; the staging folder becomes `<results>/<run-id>/` by one rename. A failure,
   a time limit or a Stop publishes nothing; a staging folder a killed run leaves is removed by a later run after
   six hours.

`state.json` (kind `freecad-state`) is written only for a passing script, generate or modify; the core `apply_candidate` tool
writes the candidate of a changed model over its source, or a new model to a new `.FCStd` path, after approval.

## Scripts

`freecad-tool script` executes one approved Python file in the worker (`worker/vera_script.py`) with `doc` and `parameters`. The
rule is `device-write`, because the script has the user's rights; nothing tries to restrict it. The request can declare
size, volume, solids and round holes; each becomes a check against FreeCAD's geometry, and `notChecked` names the rest. The
size check falls back to FreeCAD's exact bounding box, since the plain one is too large for swept and other free-form faces.
The examples in `skills/mechanical-cad/references/scripts.md` teach techniques, not products; the test suite runs each
one against volumes calculated by hand.

## Pictures

`worker/vera_pictures.py` draws the PNG files that `view_image` can open: it triangulates each shape where the document
places it, projects the triangles and edges and fills them into a depth buffer with FreeCAD's own numpy. FreeCAD's renderer is not used: in
the console, 1.1 crashes without a Qt application and 26.3 has no function that gives an object's scene. A picture
takes about half a second. Pictures may use 60 s and at most half of what is left of the time limit; work that would
not fit is not started. Too many triangles, too little time or any other failure gives the warning `pictures` and
leaves the verdict as it is. A picture shows form and placement; dimensions come from the checks.

## Templates

`enclosure` - a base (floor, walls with optional rounded vertical corners, standoffs with pilot holes at the board's
mounting holes, wall cutouts placed by `position` along the wall and `elevation` above the board) and a flat lid
(lid cutouts placed by the centre's board `x` and `y`) for a rectangular board. `bracket` - an L bracket bent
with an inner radius (or sharp), holes on both legs. Every dimension is a `Parameters` spreadsheet alias that drives
Part primitives and booleans through expressions; rounded corners are box and cylinder unions, so no feature refers
to an edge number. Checks measure FreeCAD's geometry (ray sections through walls and floor, cylindrical faces of
standoffs, holes and bends, openings of cutouts, volumes) against values `templates.py` derives from the request.

## Board fit

`freecad-tool fit --enclosure E.FCStd --board-run <kicad-tool inspect run> --step-run <kicad-tool export --kind step
run>` reads both kicad-tool result.json files (no second KiCad parser) and refuses runs of different board files
(`project.files` board sha256). KiCad 10's STEP keeps KiCad's x and mirrors y, starts z at the board's bottom, names
the body `<board>_PCB` and each component instance after its footprint (observed with KiCad 10.0.8), so instances
are matched to footprints by position. The board's lower-left-bottom corner goes to the template's `boardX/Y/Z` or a
declared `origin` (rotation 0/90/180/270). Checks: board size, thickness and side; collisions per component and of
the board; clearance with a tolerance band (unknown inside it); mounting holes against the enclosure's vertical
axes; connector access paths; unmodelled footprints as unknown. The run writes `fit/assembly.FCStd|.step` and a
drawing without the lid. `freecad-tool freshness --run DIR` rehashes a run's sources (for a fit the KiCad board file
too) and prints current or stale.

## Finite element analysis

`freecad-tool fea --model M --json REQUEST` runs a linear static or steady thermal analysis of one solid with the
CalculiX and Gmsh that ship with FreeCAD (FreeCAD 1.1.4: CalculiX 2.22 on Windows, 2.23 in the AppImage; FreeCAD 26.3 on Windows: 2.23; Gmsh 4.15),
through FreeCAD's FEM objects. Faces are chosen by geometry (`plane`/`at`, `box`) or by name with the centre and area
they must still have, as an earlier fea run reports them (`remap` refusal otherwise). Material values and their source are required; a static analysis
without supports or a thermal one without a fixed temperature or convection is refused. Three meshes (size, size/1.5,
size/2.25) are solved; the result lists each level's maximum displacement and von Mises stress or temperatures and heat
flows with locations, checks force equilibrium or energy balance against CalculiX's totals, and reports non-converged
displacement or heat flow and stress singularities as unknown. Observed: FreeCAD's internal force unit is mN (forces are
always quantities), it has no Celsius unit (`degC` is converted to K), and a force direction needs a geometric
reference (a helper line). Each level keeps its .inp, .dat and .frd for FreeCAD or ParaView.

## Evidence

- FreeCAD 1.1.4 (Python 3.11.14) on Windows 11: `tests/plugins/freecad.test.ts` with `VERA_TEST_FREECAD` naming
  `freecadcmd.exe` - generate, inspect, validate, modify, export, compare, time limit and reopen failure.
- FreeCAD 26.3.0 on Windows 11: the same suite. It renamed the initial temperature and heat flux properties of a heat analysis.
- FreeCAD 1.1.4 AppImage extracted on Ubuntu 24.04 (WSL2): the same suite, last run with plugin 0.3.2.
- Hand values of the fixtures: `tests/fixtures/freecad/README.md`.
- Board fit: `tests/fixtures/freecad/fit-board/` (made by `tests/support/make-freecad-fit-board.py` from KiCad 10.0.8's
  libraries, kicad-tool runs committed) fitted on Windows and Ubuntu; on Windows also exported live by kicad-tool
  from KiCad 10.0.8.
- FEM: `tests/fixtures/freecad/beam.FCStd` - cantilever within 1 % of F L^3 / (3 E I), reactions 100 N, the clamped corner
  reported as a singularity; steady bar conduction 5 W and 50 degC mid-length - on Windows and Ubuntu.
- Real VERA session (desktop app, ChatGPT gpt-6.2-sol, Ask mode, FreeCAD 1.1.4 and KiCad 10.0.8 on Windows 11,
  2026-12-01), three prompts: an enclosure generated and written by `apply_candidate` after approval (the model's first
  request placed the lid cutout by `x`/`y`, which led to lid cutouts taking board `x`/`y`); the fit chain kicad-tool
  inspect, STEP export, `fit` first time (13 pass, R1 unknown); a bracket and a static `fea` with a valid first request
  (pass: reactions 50 N, deflection 0.27 % and peak stress 1.75 % apart on the two finest meshes).

Not proven: FreeCAD 26.3 on Ubuntu, distribution packages other than the AppImage, documents saved by the FreeCAD GUI with
Draft or BIM view providers (accepted by the document rules; only their `Document.xml` is checked).
