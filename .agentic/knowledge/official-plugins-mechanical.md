# Official plugins: mechanical design (FreeCAD)

## Routing

Select for the official `freecad` plugin: FreeCAD, FCStd, STEP/BREP/STL export, enclosures, brackets, parametric
templates, board fit (KiCad board in an enclosure), FEM (static and thermal with CalculiX), freshness, `freecad-tool`, `mechanical-results/`, `freecad-state`
candidates and the FreeCAD branch of `apply_candidate`. Start at `05_Software/plugins/freecad/plugin.yaml` and
`scripts/freecad_support/cli.py`; FreeCAD-side code is `scripts/freecad_support/worker/`. Focused tests:
`05_Software/tests/plugins/freecad.test.ts` (real FreeCAD when `VERA_TEST_FREECAD` names `freecadcmd`) and
`src/libraries/core/src/tools/apply-candidate.test.ts`. KiCad boards and their STEP export belong to
[KiCad review, PCB layout and autorouting](official-plugins-pcb.md); the shared write flow to [File tools](file-tools.md).

## Purpose and boundaries

`freecad` inspects, validates, makes and changes any component with an approved FreeCAD script (`script`), generates (templates `enclosure`, `bracket`), modifies, exports and compares mechanical
models with the console program of FreeCAD 1.1 or 26.3 (`engine.SUPPORTED`), always on a copy, and publishes one run folder per call; `fit` places a
KiCad board from two kicad-tool runs (inspect and STEP export) in an enclosure and judges collisions, clearances,
holes, connector access and unmodelled parts; `fea` runs linear static or steady thermal FEM of one solid with the
CalculiX and Gmsh FreeCAD ships, over a refinement study; `freshness` rehashes a run's sources. Contracts: fit spec
REQ-DATA-e160bb28, fea spec REQ-DATA-623a6410. The standard-library
helper owns arguments, paths, request and template rules and the document scan; the worker (FreeCAD's Python) owns
geometry, measurement and drawings. Writing a candidate into the workbench belongs to core `apply_candidate`, offered
while the official plugin is loaded. Contract: spec REQ-DATA-10208140.

## Public interface

- `freecad-tool fit --enclosure --board-run --step-run [--json|--input]` and `freecad-tool freshness --run DIR`.
- `freecad-tool fea --model FILE (--json|--input)`: static or thermal; faces by plane, box or fingerprinted name.
- `freecad-tool script --script FILE.py (--new NAME | --model FILE) [--json|--input]`: parameters and declared dimensions.
- `freecad-tool {inspect,validate,generate,modify,export,compare}` with `--model`, `--json|--input`, `--format`,
  `--object`, `--views`, `--run-id`, `--results-dir` (default `mechanical-results`), `--time-limit` (5..1800 s).
  Exit 0 completed (verdict pass, fail, unknown or not-evaluated), 2 refused, 3 failed.
- Run folder: `result.json` (kind `freecad-result`), `report.md`, `freecad.log`, `candidate/<name>.FCStd|.step`,
  `drawing.svg`, `views/*.svg`, `views/*.png` (listed in `pictures`), `export/*`, `state.json` (kind `freecad-state`, passing script/generate/modify only), `script.py`.
- `apply_candidate {run, target?}`: a changed model replaces its source FCStd; a new one creates `target` (a new `.FCStd`).
- Programs: `freecadcmd` (find; Windows pinned FreeCAD 1.1.4 7z download), `freecad-tool` (`uses: [freecadcmd]`).

## Invariants

- Every direct `freecadcmd` command is blocked. `freecad-tool script` is `device-write`: the script runs with the user's rights and nothing
  tries to restrict it; the note, help and skill say so. The other operations are safe because FreeCAD runs with
  `--safe-mode` (temporary user folders) on a staged copy with the adaptor's worker, never on the source.
- An FCStd with a DOCTYPE/entity, a pickled Python value, a Python object whose module is not in the FreeCAD
  installation's `Mod`/`Ext` folders, or an XLink to another file is refused before FreeCAD starts.
- A run publishes its folder by one rename at the end; a failure, time limit or Stop publishes nothing and the source
  hashes are rechecked before publication.
- A candidate is published only after a second FreeCAD process reopens its FCStd and STEP with the same solids,
  volume and bounding box; only a passing run keeps a candidate and writes `state.json`.
- Template checks compare FreeCAD's measured geometry with values `templates.py` derives from the request alone.
- fit refuses kicad-tool runs of different board files, never writes KiCad files, and reports unknown (never pass) for
  footprints without a 3D model and for clearances inside the tolerance band; verdict order fail > unknown > pass.
- fea refuses missing material values or source, free bodies and moved faces before CalculiX; force and energy
  balances come from CalculiX's own totals; non-converged results and stress singularities are unknown, never pass;
  forces are quantities (FreeCAD's force unit is mN), temperatures degC/K (FreeCAD has no Celsius), force directions use a
  helper line (FreeCAD ignores DirectionVector as input).
- `apply_candidate` checks verdict, candidate and source hashes, `.FCStd` paths and the loaded official plugin;
  `commitChange` rechecks the base hash before writing. FreeCAD writes no lock file.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Request field, template rule or expected value | `freecad_support/templates.py` | `freecad.test.ts` refusals and generate tests |
| Template geometry | `worker/vera_build.py`, `worker/vera_measure.py` | `freecad.test.ts` generate tests (hand values in `tests/fixtures/freecad/README.md`) |
| Scripts, parameters, declared dimensions | `freecad_support/request.py` `script`, `worker/vera_script.py`, `skills/mechanical-cad/references/scripts.md` | "scripts with FreeCAD" (runs every example of the skill) |
| Modify, inspect, validate, export, compare | `worker/vera_ops.py`, `worker/vera_facts.py` | the matching `freecad.test.ts` case |
| Drawing sheet | `worker/vera_drawing.py` | drawing test |
| PNG pictures for the agent | `worker/vera_pictures.py` | picture tests |
| Document rules | `freecad_support/document.py` | hostile-document test |
| Process, staging, time limit | `freecad_support/engine.py`, `cli.py` | time-limit and reopen tests |
| Board fit checks | `freecad_support/fit.py`, `worker/vera_fit.py` | `freecad.test.ts` "fit with FreeCAD" (fixture `tests/fixtures/freecad/fit-board`) |
| FEM | `freecad_support/fea.py`, `worker/vera_fea.py` | `freecad.test.ts` "fea with FreeCAD" (fixture `beam.FCStd`) |
| Applying candidates | `core/src/tools/apply-candidate.ts`, `fcstd.ts` | `apply-candidate.test.ts` |

## Key behaviors

- `REQ-DATA-10208140` — programs, rules, command line, document rules, templates, run folder and formats.
- `REQ-FUNC-fd678c98` inspect; `REQ-FUNC-810a736e` validate; `REQ-FUNC-681d8093` export; `REQ-FUNC-b2efac82` compare.
- `REQ-FUNC-6bcfe1ea` enclosure and `REQ-FUNC-1a5dd00f` bracket with independent checks; `REQ-FUNC-801c0cc9` reopen;
  `REQ-FUNC-6b5ff17a` drawing; `REQ-FUNC-fbbad301` pictures, a failure is only a warning.
- `REQ-FUNC-38d73ee1` script runs; `REQ-FUNC-f35aa280` declared dimensions.
- `REQ-FUNC-d89c5ca7` modify with diffs; `REQ-FUNC-b76fb22a` template rules; `REQ-FUNC-dc95c47e` unmapped and
  expression-bound targets.
- `REQ-SEC-4d378493` document rules; `REQ-SEC-b0a5fc73` safe mode on a copy, direct commands blocked;
  `REQ-REL-15dd76f9` time limit and Stop; `REQ-PLAT-3bdd7944` install and find.
- `REQ-FUNC-b93a399c` a model opens in the window program of the FreeCAD that the plugin found, from Files and chat
  links (`05_Software/src/apps/desktop/src/main/freecad-window.ts`); the skill names a candidate as a file link.
- `REQ-FUNC-a18d892b`, `REQ-SEC-73d13b5d` — apply_candidate for FreeCAD candidates.
- `REQ-DATA-e160bb28` fit and freshness contract; `REQ-FUNC-d5586f67` placement and revision; `REQ-FUNC-909dccb4` size,
  thickness, side; `REQ-FUNC-2e4ca772` collisions; `REQ-FUNC-4e26e49d` holes; `REQ-FUNC-223a2de8` connector access;
  `REQ-FUNC-69195bee` unknown zones; `REQ-FUNC-72257a27` freshness; `REQ-FUNC-3772a50c` assembly; `REQ-SEC-969792a9`
  KiCad and enclosure unchanged.
- `REQ-DATA-623a6410` fea contract; `REQ-FUNC-425e7067` static; `REQ-FUNC-40861e96` thermal; `REQ-FUNC-71bc1f46` balances;
  `REQ-FUNC-e494fe88` convergence, singularity, limits; `REQ-FUNC-793a40cb` refusals; `REQ-FUNC-dddb0e60` binding.

## Files

- `05_Software/plugins/freecad/plugin.yaml`, `README.md`, `help/{en,ro,de,fr}.md`, `skills/mechanical-cad/SKILL.md`.
- `scripts/freecad_tool.py` — entry point; `freecad_support/cli.py` — operations, staging, reopen, state, publication.
- `freecad_support/window.py` — `GuiDocument.xml` of a candidate: what FreeCAD's window shows.
- `freecad_support/engine.py` — locate FreeCAD, run the worker with a time limit and tree kill.
- `freecad_support/fea.py` — fea request checks, CalculiX/Gmsh versions; `worker/vera_fea.py` — faces, levels, balances,
  convergence.
- `freecad_support/fit.py` — kicad-tool runs, fit request, freshness; `worker/vera_fit.py` — placement, fit checks,
  assembly.
- `freecad_support/document.py` — FCStd zip and Document.xml rules; `request.py` — JSON and modify changes.
- `freecad_support/templates.py` — template requests, rules, aliases, expected values (copied into the worker).
- `freecad_support/report.py` — result.json, report.md, printed summary; `workspace.py` — shared path rules (copy).
- `freecad_support/worker/worker_main.py`, `vera_ops.py`, `vera_facts.py`, `vera_build.py`, `vera_measure.py`,
  `vera_script.py`, `vera_drawing.py`, `vera_pictures.py` (triangles and edges drawn with numpy) — FreeCAD-side operations.
- `05_Software/src/libraries/core/src/tools/apply-candidate.ts`, `fcstd.ts` — FreeCAD candidate apply, Document.xml read.
- `05_Software/tests/plugins/freecad.test.ts`, `tests/fixtures/freecad/` (with `fit-board/`), `tests/support/make-freecad-fixtures.py`,
  `tests/support/make-freecad-fit-board.py`.
