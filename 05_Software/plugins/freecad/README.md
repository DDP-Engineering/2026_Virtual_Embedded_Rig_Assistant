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
   and the request, and reads every FCStd with the standard library (`document.py`): a `<!DOCTYPE>` or entity is refused
   (exit 2) before FreeCAD starts. So is a pickled Python value or a Python object whose module is not part of the FreeCAD
   installation, except for the operations that recompute nothing (inspect, export, compare, clearance): they empty
   that value in their copy and use the saved shape.
2. It creates `<results>/.staging-<hex>/`, copies the model, the documents that it links (`models.py`, same relative places) and the worker into it and
   runs `freecadcmd --safe-mode worker/worker_main.py` there. `--safe-mode` gives FreeCAD temporary user folders:
   no user addon, macro or preference takes part. FreeCAD 1.1.4 ignores `FREECAD_USER_HOME`, `FREECAD_USER_DATA`
   and `-u` for this (observed), so safe mode is the isolation. The time limit (`--time-limit`, 5..1800 s, default
   300) kills FreeCAD's process tree.
3. script and modify save the candidate (`candidate/<name>.FCStd`, `candidate/<name>.step`), write `drawing.svg`
   and `views/` (SVG views and PNG pictures for the agent), then a second FreeCAD process reopens both files; a candidate whose solids, volume or bounding box
   differ is a failed run (exit 3); STEP approximates the curve in which two round faces meet, so with the same number of faces its volume may differ by 0.001 mm times the area. `window.py` writes the candidate's `GuiDocument.xml`, which
   FreeCAD's console does not: a changed model keeps the source's colours and visibility, a new one shows its results.
   Without that file FreeCAD 1.1 opens a document with every object hidden.
4. The source hashes are checked again; the staging folder becomes `<results>/<run-id>/` by one rename. A failure,
   a time limit or a Stop publishes nothing; a staging folder a killed run leaves is removed by a later run after
   six hours.

`state.json` (kind `freecad-state`) is written only for a passing script or modify run; the core `apply_candidate` tool
writes the candidate of a changed model over its source, or a new model to a new `.FCStd` path, after approval.

## Scripts

`freecad-tool script` executes one approved Python file in the worker (`worker/vera_script.py`) with `doc` and `parameters`. The
rule is `device-write`, because the script has the user's rights; nothing tries to restrict it. The request can declare
size, volume, solids and round holes; each becomes a check against FreeCAD's geometry, and `notChecked` names the rest. All
sizes come from FreeCAD's exact bounding box (`facts.exact_box`), since the plain `BoundBox` is only an estimate: 82.3 mm for a ring of 76 mm. Only a selection in the open window gets the estimate, when over 200 curved faces reach out of the rest.
The examples in `skills/mechanical-cad/references/scripts.md` teach techniques, not products; the test suite runs each
one against volumes calculated by hand.

## Pictures

`worker/vera_pictures.py` draws the PNG files that `view_image` can open: it triangulates each shape where the document
places it, projects the triangles and edges and fills them into a depth buffer with FreeCAD's own numpy. FreeCAD's renderer is not used: in
the console, 1.1 crashes without a Qt application and 26.3 has no function that gives an object's scene. A picture
takes about half a second. Pictures may use 60 s and at most half of what is left of the time limit; work that would
not fit is not started. Too many triangles, too little time or any other failure gives the warning `pictures` and
leaves the verdict as it is. A picture shows form and placement; dimensions come from the checks.

## The open window: VERA Link

`freecad-tool link install` copies the add-on `scripts/freecad_support/addon/VERALink/` and the four worker files that it uses to `Mod/VERALink` in the user folder
of each FreeCAD version that is running, or else of the FreeCAD that the tool uses (`installation.py`; `freecadcmd --get-config UserAppData` names the folder). `link remove` deletes these files, the switch file `off`
and their compiled copies, and nothing else; FreeCAD keeps no other trace. FreeCAD loads the add-on when it starts.

The add-on (`vera_link.py`) runs in FreeCAD's main thread and does nothing until a request arrives. It opens a pipe that only the same
user can use: `\\.\pipe\vera-freecad-<pid>` on Windows, the socket `vera-freecad-<uid>-<pid>` in `/run/user/<uid>` or the temporary folder on Linux. It opens no
network port. `freecad-tool live` (`live.py`) lists the pipes, so that each FreeCAD window is found by its process. A switch in FreeCAD's toolbar
closes the pipe and keeps it closed until the user switches it on again.

`vera_link_answers.py` answers `status`, `selection`, `picture` and `snapshot`, which change nothing. `vera_link_apply.py` answers `apply`: it repeats a change that a run proved on a snapshot, with the
same worker code, as one Undo step, and takes it back when the result differs. A script is the only code that it runs, and only after the user approved `live apply`. It also answers
`reload`, with which `apply_candidate` (`src/window.ts`) lets FreeCAD load a file that it wrote. A snapshot uses `saveCopy`, which leaves the
document's name, path, unsaved mark and Undo list as they are; linked documents are copied beside it at the same relative places. The message format is in section 7 of the spec.

## Clearance

`freecad-tool clearance` (`clearance.py`, `worker/vera_clearance.py`) places up to 16 models and judges every pair of their
parts. Pairs whose bounding boxes are farther apart than distance plus tolerance are counted, not measured. The others get the volume
that both share, and without one the exact distance. An overlap is believed only when the shared volume and the rest of the first
part add up to that part. FreeCAD's boolean operations can fail without an error, so parts that share nothing but touch are also tested
with points of one inside the other. An invalid shape, an open surface, a link whose object is missing, a shape older than its linked file and a pair for which no time was left are unknown. The tolerance is
compared with the gap, or for an overlap with its mean thickness (2 V / A).

## Freshness

`freecad-tool freshness --run DIR` rehashes the sources that a run recorded (models, script, request file) and prints current or
stale.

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

- FreeCAD 1.1.4 (Python 3.11.14) on Windows 11: `tests/plugins/freecad.test.ts` and `freecad-clearance.test.ts` with `VERA_TEST_FREECAD` naming
  `freecadcmd.exe` - script, inspect, validate, modify, export, compare, clearance, freshness, fea, time limit and reopen failure.
- FreeCAD 26.3.0 on Windows 11: the same suite. It renamed the initial temperature and heat flux properties of a heat analysis.
- FreeCAD 1.1.4 AppImage extracted on Ubuntu 24.04 (WSL2): the same suite, last run with plugin 0.3.2.
- Hand values of the fixtures: `tests/fixtures/freecad/README.md`.
- FEM: `tests/fixtures/freecad/beam.FCStd` - cantilever within 1 % of F L^3 / (3 E I), reactions 100 N, the clamped corner
  reported as a singularity; steady bar conduction 5 W and 50 degC mid-length - on Windows and Ubuntu.

- VERA Link: `tests/plugins/freecad-live.test.ts` with `VERA_TEST_FREECAD_WINDOW=1` opens the real window of FreeCAD 1.1.4 and 26.3.0 on Windows 11:
  selection, picture, snapshot, a sketch being edited, a busy window, the switch, and a parameter and a script change that are put into the open document,
  undone, refused after a change by the user and taken back when the result differs. Two windows at once were tried with a script.

Not proven: VERA Link on Ubuntu, a VERA session with a real AI model since plugin 0.5.0, the script operation on Ubuntu, FreeCAD 26.3 on Ubuntu, distribution packages other than the AppImage, documents saved by the FreeCAD GUI with
Draft or BIM view providers (accepted by the document rules; only their `Document.xml` is checked).
