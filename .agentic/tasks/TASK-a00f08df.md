# TASK-a00f08df - MEC-02 PCB-enclosure fit: KiCad board in a FreeCAD enclosure (#160)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-e160bb28, REQ-FUNC-d5586f67, REQ-FUNC-909dccb4, REQ-FUNC-2e4ca772, REQ-FUNC-4e26e49d, REQ-FUNC-223a2de8, REQ-FUNC-69195bee, REQ-FUNC-72257a27, REQ-FUNC-3772a50c, REQ-SEC-969792a9
parent:
branch: feature/147-mechanical-integration
base: 1229f8b3e070a93eb23a79919572cb506c70586e
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: after MEC-01 an engineer can generate an enclosure, but VERA cannot tell whether the real KiCad board fits in it: components hitting walls or the lid, mounting holes off the standoffs, connectors blocked by a wall, components without a 3D model (STATED: ticket MEC-02 #160 and plan 02-MEC.md; OBSERVED: freecad-tool has no board input, kicad-tool exports STEP and board facts).
Desired outcome: `freecad-tool fit` places the board from a kicad-tool STEP export in a FreeCAD enclosure by declared datums, proves the placement (same board revision in both kicad-tool runs, board size and thickness in mm, no flipped board) and reports per component collisions, clearances, mounting-hole offsets, connector access and unmodelled zones with pass, fail or unknown, plus an assembly FCStd/STEP and drawing for a visual check; `freecad-tool freshness` tells whether any input of an earlier run changed.
Actors: the engineer, the agent (runs kicad-tool inspect and export, then freecad-tool fit), kicad-tool (KiCad 10 facts and STEP), FreeCAD 1.1.
Primary scenario: board fit-board (60 x 40, four M3 holes, USB-C J1 at the front edge, 8 mm capacitor C1, resistor R1 without model) and the MEC-01 enclosure fixture: fit passes collisions, holes and J1 access, and reports R1 unknown; the enclosure with components only 8 mm high fails C1 against the lid; a hole moved 1 mm fails that hole with its offset; no USB cutout fails J1 access.
Examples: see the scenario; counterexample: moving components in KiCad to clear a conflict (STATED out of scope: no automatic repair of the KiCad source).
In scope: fit and freshness operations of the freecad plugin, the template datum (Parameters boardX/boardY/boardZ) and a declared origin/rotation, fixtures from a real KiCad 10.0.8 export, skill/help/README updates, Windows and Ubuntu proof.
Out of scope: changing KiCad files (STATED), a second KiCad parser (STATED: consume the kicad-tool contract), electrical checks, tolerance stack-up analysis beyond one declared tolerance band (INFERRED: plan asks for unknown on insufficient tolerance only).
Constraints: kicad-tool result.json (format 1) gives project.files with the board sha256 and summary.board.footprints/dimensions; its STEP uses KiCad x, -y, z from the board bottom, names component instances after the footprint and the body `<board>_PCB` (OBSERVED with KiCad 10.0.8, /tmp probe); MEC-01 contracts (run folder, safe mode, staging) apply.
Success signals: MEC-02-A..E reframed: real pair placed with verified size/orientation; planted collision, displaced hole and blocked connector detected with objects and distances; unmodelled component and tolerance band give unknown; changed board or enclosure makes freshness stale and no KiCad file is written; Windows and Ubuntu runs.
Evidence: OBSERVED kicad-tool inspect/export on fit-board with KiCad 10.0.8 (Windows), FreeCAD import of the STEP (instances at footprint positions, z 1.595).
Assumptions: the KiCad board is flat and rectangular enough that its body bounding box defines the datum (INFERRED from kicad-tool outline facts; non-rectangular boards still align by bbox).
Unknowns: KiCad 9 STEP naming (UNKNOWN; KiCad 10 is the plugin's supported version).
Decision-blocking questions: none (autopilot, user delegated decisions).
Proposed behaviors: accepted by autopilot, see Rulings.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| The freecad plugin's fit and freshness operations shall follow the inputs, request, checks... | REQ-DATA-e160bb28 | see Design |
| When the agent runs `freecad-tool fit` with an enclosure, a kicad-tool inspect run and a k... | REQ-FUNC-d5586f67 | see Design |
| Before judging the fit, the helper shall check that the STEP board body matches the inspec... | REQ-FUNC-909dccb4 | see Design |
| When a board component, its copper or the board body overlaps an enclosure solid, the help... | REQ-FUNC-2e4ca772 | see Design |
| For each mounting-hole footprint, the helper shall report the offset between the hole axis... | REQ-FUNC-4e26e49d | see Design |
| For each declared connector, the helper shall sweep the connector's cross-section in its d... | REQ-FUNC-223a2de8 | see Design |
| If a board footprint in the BOM has no 3D model in the STEP export, or a component's clear... | REQ-FUNC-69195bee | see Design |
| When the agent runs `freecad-tool freshness` on an earlier run folder, the helper shall re... | REQ-FUNC-72257a27 | see Design |
| When a fit completes, the helper shall write fit/assembly.FCStd and fit/assembly.step with... | REQ-FUNC-3772a50c | see Design |
| The fit operation shall read the KiCad files and the enclosure only through copies and sha... | REQ-SEC-969792a9 | see Design |

## Design

**Approach.** Two new operations in the existing freecad plugin (RULING-001 of MEC-01: one FreeCAD adaptor).
`fit.py` (helper, stdlib) reads both kicad-tool result.json files, refuses mismatched board hashes
(REQ-FUNC-d5586f67), copies the STEP and the enclosure into the staging folder and passes the footprints, board
dimensions and the request to the worker. `worker/vera_fit.py` imports the STEP, finds the `<board>_PCB` body and the
instances, matches them to footprints by position (spec §3), builds the transform and runs the checks of spec §4 with
OCC booleans and `distToShape` on the placed shapes, then saves the assembly and drawing (REQ-FUNC-3772a50c).
`freshness` lives in the helper only: it rehashes the run's recorded sources (REQ-FUNC-72257a27). Rejected:
parsing the .kicad_pcb again (plan forbids a second parser), matching instances by name (KiCad names them after the
footprint, OBSERVED), sweeping connectors with full component shapes (bounding-box cross-section is enough for an
access path and cheap).

**Interfaces and data.** CLI and request: spec §1-§2. Worker request `{operation: "fit", enclosure, step,
footprints, dimensions, datum?, origin?, rotation, clearance, tolerance, holeTolerance, connectors, out}`; response
adds `fit` and `checks`. `sources` gains roles `enclosure`, `board-step`, `kicad-inspect`, `kicad-export`,
`kicad-board`. Verdict order fail > unknown > pass (`cli._verdict` gains unknown).

**Files and test seams.** `freecad_support/fit.py` (new), `cli.py` (fit, freshness), `worker/vera_fit.py` (new),
`vera_ops.dispatch`; fixtures `tests/fixtures/freecad/fit-board/` (board, project, `inspect/result.json`,
`export/result.json`, `export/exports/fit-board.step` from kicad-tool with KiCad 10.0.8) and
`tests/support/make-freecad-fit-board.py`; tests in `tests/plugins/freecad.test.ts` (fit against the committed runs on
every platform with FreeCAD; a live kicad-tool pass when KiCad 10 is installed). Docs: README, help x4, skill.

**Risks and open decisions.** STEP assemblies with many solids make booleans slower (fixture ~74 solids, seconds).
Bounding-box cross-sections over-approximate a connector's mouth, so a tight cutout may read as blocked; the result
names the volume. KiCad 9 naming unproven.

**Requirement map.** REQ-DATA-e160bb28 spec + cli; REQ-FUNC-d5586f67 fit.py hash check + vera_fit transform;
REQ-FUNC-909dccb4, REQ-FUNC-2e4ca772, REQ-FUNC-4e26e49d, REQ-FUNC-223a2de8, REQ-FUNC-69195bee vera_fit checks;
REQ-FUNC-72257a27 cli freshness; REQ-FUNC-3772a50c vera_fit outputs; REQ-SEC-969792a9 copies in staging + hash
recheck.

Diagrams: [diagram_TASK-a00f08df.md](diagram_TASK-a00f08df.md)

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-01 build: DEVIATION build: fit and freshness were implemented before their tests (prototype-driven against the real KiCad 10 STEP), so no red run was observed; the tests then ran green and cover every requirement
- 2026-12-01 build: green: VERA_TEST_FREECAD=FreeCAD 1.1.4 npx vitest run --project plugins tests/plugins/freecad.test.ts exit 0, 23 passed on Windows 11 (incl. live kicad-tool inspect + STEP export with KiCad 10.0.8 then fit)
- 2026-12-01 build: green: Ubuntu 24.04 WSL2 ~/vera-mec, FreeCAD 1.1.4 AppImage: freecad.test.ts exit 0, 22 passed, 1 skipped (live KiCad test; no KiCad in WSL)
- 2026-12-01 build: manual: REQ-FUNC-3772a50c - rendered the fit drawing.svg: base without the lid, board on four standoffs, USB-C in its cutout, C1 visible in iso and top views
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 1: spec changes_required (missing position/inputs, missing-board-file silence, height check, wording, verification gaps) and quality changes_required (board edited after both kicad-tool runs accepted as current; matching by rounded keys). All fixed; Windows 23/23, Ubuntu 22+1 skipped
- 2026-12-01 validate: returned to build - review round 1 findings
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: final: aegis check --task TASK-a00f08df --strict --run exit 1; typecheck ok, help ok; lint and i18n fail only on the pre-existing base findings (profile JSON format in gdb-debug/ble-tools/bus-tools, unused key errors.providerOffline), none in this task's files
- 2026-12-01 validate: DEVIATION validate: strict proof exit 1 from pre-existing lint/i18n failures on master outside this task - kept out of scope
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=fit consumes two kicad-tool run folders (inspect for facts, export --kind step for geometry) and refuses when their board sha256 differ | reason=delegated: plan says consume the KiCad contract, no second parser; the board hash is the revision identity | source=user | supersedes=none
- RULING-002 | date=2026-12-01 | decision=Datum: the enclosure template's boardX/boardY/boardZ, or a declared origin and a rotation of 0/90/180/270 deg; the board body's lower-left-bottom corner goes to the datum | reason=delegated: align-by-datums with the transform visible; approximate alignment is not offered | source=user | supersedes=none
- RULING-003 | date=2026-12-01 | decision=Verdicts per check pass/fail/unknown; clearance d < c fails, c <= d < c + tolerance is unknown; footprints in BOM without a STEP instance are unknown zones; the run verdict is fail > unknown > pass | reason=delegated: MEC-02-C | source=user | supersedes=none
- RULING-004 | date=2026-12-01 | decision=freshness is a generic operation that rehashes the sources a run recorded (for fit also the KiCad board file) and reports current or stale | reason=delegated: MEC-02-D invalidation without a second store | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-a00f08df.md
changed: fit + freshness operations (freecad 0.2.0), fit-board fixture with kicad-tool runs, 10 requirements active
evidence: freecad.test.ts 23/23 Windows (live KiCad 10.0.8), 22+1 skipped Ubuntu; reviews approved round 2
issues: pre-existing lint/i18n on master; KiCad 9 STEP naming unproven; no fixture with two instances at one position
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/147-mechanical-integration
- requirements:
  - REQ-DATA-e160bb28 - Define the fit request, inputs, checks and assembly outputs of freecad-tool
  - REQ-FUNC-d5586f67 - Place a KiCad board in an enclosure by a declared datum from two kicad-tool runs of one board revision
  - REQ-FUNC-909dccb4 - Verify board size, thickness and side before judging the fit
  - REQ-FUNC-2e4ca772 - Report collisions between board components and the enclosure
  - REQ-FUNC-4e26e49d - Report mounting holes that miss the enclosure's standoffs
  - REQ-FUNC-223a2de8 - Report connectors whose access path the enclosure blocks
  - REQ-FUNC-69195bee - Report unknown where a component has no 3D model or a clearance lies within the tolerance band
  - REQ-FUNC-72257a27 - Report whether the inputs of an earlier run changed
  - REQ-FUNC-3772a50c - Write an assembly of board and enclosure for a visual check
  - REQ-SEC-969792a9 - Never change the KiCad project or the enclosure during a fit
- deviations: 2 recorded
  - build: fit and freshness were implemented before their tests (prototype-driven against the real KiCad 10 STEP), so no red run was observed; the tests then ran green and cover every requirement
  - validate: strict proof exit 1 from pre-existing lint/i18n failures on master outside this task - kept out of scope
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 1229f8b: 38 file(s) changed, 4463 line(s) added; 1 file(s) not content-scanned
- checks: errors=0 warnings=61 notes=45
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
