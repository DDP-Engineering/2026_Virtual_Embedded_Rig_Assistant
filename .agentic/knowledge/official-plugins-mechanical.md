# Official plugins: mechanical design (FreeCAD)

## Routing

Select for the official `freecad` plugin: FreeCAD, FCStd, STEP/BREP/STL export, scripts that make
or change components, FEM (static and thermal with CalculiX), freshness, `freecad-tool`, `mechanical-results/`, `freecad-state`
candidates and the FreeCAD branch of `apply_candidate`. Start at `05_Software/plugins/freecad/plugin.yaml` and
`scripts/freecad_support/cli.py`; FreeCAD-side code is `scripts/freecad_support/worker/`. Focused tests:
`05_Software/tests/plugins/freecad.test.ts` (real FreeCAD when `VERA_TEST_FREECAD` names `freecadcmd`) and
`05_Software/plugins/freecad/src/candidate.test.ts`. The shared write flow belongs to [File tools](file-tools.md).

## Purpose and boundaries

`freecad` makes and changes any mechanical component with an approved FreeCAD script (`script`), and inspects, validates, modifies,
compares and exports models with the console program of FreeCAD 1.1 or 26.3 (`engine.SUPPORTED`), always on a copy, and publishes one
run folder per call. It knows no kind of product and no other plugin. `fea` runs linear static or steady thermal FEM of one solid with the
CalculiX and Gmsh FreeCAD ships, over a refinement study; `freshness` rehashes a run's sources. Contract of fea: spec
REQ-DATA-623a6410. The standard-library
helper owns arguments, paths, request rules and the document scan; the worker (FreeCAD's Python) owns
geometry, measurement and drawings. Writing a candidate into the workbench belongs to `apply_candidate`, which the plugin's tool module (`src/`)
provides while the official plugin is loaded. Contract: spec REQ-DATA-10208140.

## Public interface

- `freecad-tool clearance --model FILE...`: overlap, distance and aligned holes between the parts of 1 to 16 placed models.
- `freecad-tool freshness --run DIR`: whether the sources of an earlier run changed.
- `freecad-tool fea --model FILE (--json|--input)`: static or thermal; faces by plane, box or fingerprinted name.
- `freecad-tool script --script FILE.py (--new NAME | --model FILE) [--json|--input]`: parameters and declared dimensions.
- `freecad-tool {inspect,validate,modify,export,compare}` with `--model`, `--json|--input`, `--format`,
  `--object`, `--views`, `--run-id`, `--results-dir` (default `mechanical-results`), `--time-limit` (5..1800 s).
  Exit 0 completed (verdict pass, fail, unknown or not-evaluated), 2 refused, 3 failed.
- `freecad-tool live status|selection|picture|snapshot` reads the user's open FreeCAD window through the add-on VERA Link; `live apply` repeats a change proven on a snapshot in the open document, as one Undo step, unsaved; `link install|remove` puts it into FreeCAD's add-on folder.
- Run folder: `result.json` (kind `freecad-result`), `report.md`, `freecad.log`, `candidate/<name>.FCStd|.step`,
  `drawing.svg`, `views/*.svg`, `views/*.png` (listed in `pictures`), `export/*`, `state.json` (kind `freecad-state`, passing script/modify only), `script.py`.
- `apply_candidate {run, target?}`: a changed model replaces its source FCStd; a new one creates `target` (a new `.FCStd`).
- Programs: `freecadcmd` (find; Windows pinned FreeCAD 1.1.4 7z download), `freecad-tool` (`uses: [freecadcmd]`).

## Invariants

- Every direct `freecadcmd` command is blocked. `freecad-tool script` is `device-write`: the script runs with the user's rights and nothing
  tries to restrict it; the note, help and skill say so. `link` and `live apply` are `device-write` too, because they change the user's own FreeCAD or its open document. The other operations are safe because FreeCAD runs with
  `--safe-mode` (temporary user folders) on a staged copy with the adaptor's worker, never on the source.
- An FCStd with a DOCTYPE/entity is refused before FreeCAD starts. So is one with a pickled Python value or a Python object whose module is
  not in the FreeCAD installation's `Mod`/`Ext` folders, except for operations that recompute nothing: their copy has the value emptied.
- Linked documents are staged at the same relative places, checked by the same rules and recorded as sources; only the model itself is changed.
- VERA Link answers a fixed set of requests over a pipe of the same user, and changes a document only for `apply`: a plan with its hash, compared with the snapshot before and with the proven result after; else everything is taken back. A request carries the time until which it counts.
- A run publishes its folder by one rename at the end; a failure, time limit or Stop publishes nothing and the source
  hashes are rechecked before publication.
- A candidate is published only after a second FreeCAD process reopens its FCStd and STEP with the same solids,
  volume and bounding box (always `facts.exact_box`; FreeCAD's `BoundBox` is an estimate that changes in a STEP file); only a passing run keeps a candidate and writes `state.json`.
- The verdict is fail before unknown before pass; what could not be judged is unknown, never pass.
- fea refuses missing material values or source, free bodies and moved faces before CalculiX; force and energy
  balances come from CalculiX's own totals; non-converged results and stress singularities are unknown, never pass;
  forces are quantities (FreeCAD's force unit is mN), temperatures degC/K (FreeCAD has no Celsius), force directions use a
  helper line (FreeCAD ignores DirectionVector as input).
- `apply_candidate` checks verdict, candidate and source hashes, `.FCStd` paths and the loaded official plugin;
  `commitChange` rechecks the base hash before writing. FreeCAD writes no lock file.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Scripts, parameters, declared dimensions | `freecad_support/request.py` `script`, `worker/vera_script.py`, `skills/mechanical-cad/references/scripts.md` | "scripts with FreeCAD" (runs every example of the skill) |
| Command line, help text | `freecad_support/arguments.py` | refusals and the package test |
| Overlap, distance, holes between parts | `freecad_support/clearance.py`, `worker/vera_clearance.py` | `freecad-clearance.test.ts` |
| Parameter changes | `worker/vera_modify.py`, `freecad_support/request.py` `changes` | modify tests |
| Inspect, validate, export, compare | `worker/vera_ops.py`, `worker/vera_facts.py` | the matching `freecad.test.ts` case |
| Drawing sheet | `worker/vera_drawing.py` | drawing test |
| PNG pictures for the agent | `worker/vera_pictures.py` | picture tests |
| Document rules, linked files, add-on objects | `freecad_support/document.py`, `models.py` | hostile-document test, `freecad-links.test.ts` |
| Open FreeCAD window, add-on | `freecad_support/live.py`, `installation.py`, `addon/VERALink/` | `freecad-live.test.ts` (`VERA_TEST_FREECAD_WINDOW=1` for the real window) |
| Process, staging, time limit | `freecad_support/engine.py`, `cli.py` | time-limit and reopen tests |
| FEM | `freecad_support/fea.py`, `worker/vera_fea.py` | `freecad.test.ts` "fea with FreeCAD" (fixture `beam.FCStd`) |
| Applying candidates | `plugins/freecad/src/candidate.ts`, `fcstd.ts`, `window.ts`, shared `core/src/tools/candidate-run.ts` | `plugins/freecad/src/candidate.test.ts` |

## Key behaviors

- `REQ-DATA-10208140` — programs, rules, command line, document rules, requests, run folder and formats.
- `REQ-FUNC-fd678c98` inspect; `REQ-FUNC-810a736e` validate; `REQ-FUNC-681d8093` export; `REQ-FUNC-b2efac82` compare.
- `REQ-FUNC-09b29ea3` overlap and distance, `REQ-FUNC-4aa4859a` aligned holes (clearance); `REQ-FUNC-56fc3e02` linked files, `REQ-FUNC-2b6b5a43` add-on objects.
- `REQ-FUNC-46cad73a` reading the open window; `REQ-SEC-b23e2213` the add-on and its installation; `REQ-FUNC-f2f027bc` changing the open document, `REQ-SEC-02535efa` only what was approved.
- `REQ-FUNC-801c0cc9` reopen; `REQ-FUNC-72257a27` freshness;
  `REQ-FUNC-6b5ff17a` drawing; `REQ-FUNC-fbbad301` pictures, a failure is only a warning.
- `REQ-FUNC-38d73ee1` script runs; `REQ-FUNC-f35aa280` declared dimensions.
- `REQ-FUNC-d89c5ca7` modify with diffs; `REQ-FUNC-dc95c47e` unmapped and
  expression-bound targets.
- `REQ-SEC-4d378493` document rules; `REQ-SEC-b0a5fc73` safe mode on a copy, direct commands blocked;
  `REQ-REL-15dd76f9` time limit and Stop; `REQ-PLAT-3bdd7944` install and find.
- `REQ-FUNC-b93a399c` a model opens in the window program of the FreeCAD that the plugin found, from Files and chat
  links (`05_Software/src/apps/desktop/src/main/freecad-window.ts`); the skill names a candidate as a file link.
- `REQ-FUNC-a18d892b`, `REQ-SEC-73d13b5d` — apply_candidate for FreeCAD candidates.
- `REQ-DATA-623a6410` fea contract; `REQ-FUNC-425e7067` static; `REQ-FUNC-40861e96` thermal; `REQ-FUNC-71bc1f46` balances;
  `REQ-FUNC-e494fe88` convergence, singularity, limits; `REQ-FUNC-793a40cb` refusals; `REQ-FUNC-dddb0e60` binding.

## Files

- `05_Software/plugins/freecad/plugin.yaml`, `README.md`, `help/{en,ro,de,fr}.md`, `skills/mechanical-cad/SKILL.md`.
- `scripts/freecad_tool.py` — entry point; `freecad_support/cli.py` — operations, staging, reopen, state, publication.
- `freecad_support/window.py` — `GuiDocument.xml` of a candidate: what FreeCAD's window shows.
- `freecad_support/engine.py` — locate FreeCAD, run the worker with a time limit and tree kill.
- `freecad_support/fea.py` — fea request checks, CalculiX/Gmsh versions; `worker/vera_fea.py` — faces, levels, balances,
  convergence.
- `freecad_support/arguments.py` — command line and help; `freshness.py` — hashes and freshness.
- `freecad_support/document.py` — FCStd zip and Document.xml rules; `models.py` — linked documents and staging; `request.py` — JSON and modify changes.
- `freecad_support/live.py` — live; `installation.py` — link, the folder of the running FreeCAD, why no window answers; `addon/VERALink/` — the add-on: `vera_link.py` (pipe, switch), `vera_link_answers.py` (requests), `vera_link_apply.py` (change, reload).
- `freecad_support/report.py` — result.json, report.md, printed summary; `workspace.py` — shared path rules (copy).
- `freecad_support/worker/worker_main.py`, `vera_ops.py`, `vera_facts.py`, `vera_modify.py`, `vera_clearance.py`,
  `vera_script.py`, `vera_drawing.py`, `vera_pictures.py` (triangles and edges drawn with numpy) — FreeCAD-side operations.
- `05_Software/plugins/freecad/src/candidate.ts`, `fcstd.ts`, `window.ts` — FreeCAD candidate apply, Document.xml read, the open windows;
  `05_Software/src/libraries/core/src/tools/candidate-run.ts` — run folder, text diff, shared with `kicad-layout`.
- `05_Software/tests/plugins/freecad.test.ts`, `freecad-clearance.test.ts`, `freecad-links.test.ts`, `freecad-live.test.ts`, `tests/support/freecad.ts` (shared helpers), `freecad-window-stub.mjs`, `freecad-window.py`, `tests/fixtures/freecad/`, `tests/support/make-freecad-fixtures.py`.
