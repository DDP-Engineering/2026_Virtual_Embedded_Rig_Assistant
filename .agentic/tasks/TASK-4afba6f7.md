# TASK-4afba6f7 - Measure clearance, overlap and aligned holes between parts (#471)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-09b29ea3, REQ-FUNC-4aa4859a, REQ-DATA-10208140, REQ-FUNC-72257a27, REQ-FUNC-810a736e
parent:
branch: master
base: 527248887d601362ba19fd75ebd4b2bb585da054
opened: 2026-12-31

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [x] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [x] knowledge pages of changed components current with the reviewed code
- [x] project and environment context reconciled with the candidate
- [x] requirements re-read: status, prose, verification, paths and links true
- [x] manual or inspection verification recorded where applicable
- [x] explicit review approved, when enabled
- [x] final `check --strict --run` result logged truthfully after the last edit
- [x] remaining warnings and pre-existing failures explained
- [x] `report` appended

## Frame

Problem: OBSERVED: `compare` finds differences between two versions; nothing tells whether two parts overlap, clear each other or share a hole axis.
Desired outcome: STATED (#471): the agent answers "does it fit" for any parts, with numbers and places, and never guesses a position.
Actors: the agent; the user, who states where each part sits.
Primary scenario: a shaft and a sleeve in one document: the gap, or the overlap when the shaft is too thick.
Examples: two plates with one shifted hole; one model twice at two places; a bought STEP part beside an FCStd.
Counterexamples: an open solid, a link and a distance inside the tolerance are unknown, not passed.
In scope: command, request, checks, assembly file, pictures, ordered list, freshness, skill, help.
Out of scope: documents that link other files (#472); words for kinds of products.
Constraints: autopilot on `master`, one commit per ticket, targeted tests only. Local commits on `master` are authorized.
Success signals: hand-calculated overlap, distance and offset on 1.1.4 and 26.3.0.
Evidence: OBSERVED in the lab: FreeCAD's shared solids and exact distance of placed shapes match hand values.
Assumptions: none. Unknowns: Ubuntu (#475). Decision-blocking questions: none.
Proposed behaviors: two new requirements; contract section 4.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Overlap, distance, declared contacts, order, unknown | REQ-FUNC-09b29ea3 (new) | `vera_clearance._pairs`, `_measure`, `_judge` |
| Offset and direction of two round faces | REQ-FUNC-4aa4859a (new) | `vera_clearance._holes`, `vera_script.round_faces` |
| Command, request, result, files | REQ-DATA-10208140 (revised) | `clearance.py`, `cli.py`, spec section 4 |
| Freshness of every model | REQ-FUNC-72257a27 (unchanged text) | `freshness.check` lists each source once |

## Design

**Approach**: the host checks names and values that need no FreeCAD; the worker opens each model, moves copies of its results and compares
pairs, nearest bounding boxes first. The pair list is the result; the assembly is a plain document of the placed shapes.
**Interfaces and data**: `freecad-tool clearance`; result key `clearance`; `assembly/assembly.FCStd` and `.step`. Formats stay 1.
**Files and test seams**: `clearance.py` (request), `worker/vera_clearance.py`; shared test helpers move to `tests/support/freecad.ts`.
**Risks and open decisions**: a boolean of FreeCAD can fail silently: shared volume and remainder must add up, else unknown. The tolerance
of an overlap uses its mean thickness 2 V / A, because FreeCAD gives no depth.
**Requirement map**: see the table.

## Log

- 2026-12-31 frame: journal opened
- 2026-12-31 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-31 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-31 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-31 build: red: at the base commit freecad-tool has no operation clearance (arguments.py), so every case of freecad-clearance.test.ts fails
- 2026-12-31 build: green: suite of freecad-clearance.test.ts (15) and freecad.test.ts sections model (16), scripts (10), others (10) on FreeCAD 1.1.4 and 26.3.0; biome, tsc tools, check:help, release notes, catalogue ok; fea not run, its code is unchanged
- 2026-12-31 build: completed; next validate
- 2026-12-31 validate: python .agentic/aegis.py check --task TASK-4afba6f7 --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-31 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-4afba6f7.md
changed:
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-31)

- stage: done; type: feature; branch: master
- requirements:
  - REQ-FUNC-09b29ea3 - Judge overlap and distance between the parts of one or several models
  - REQ-FUNC-4aa4859a - Compare the axes of holes between parts
  - REQ-DATA-10208140 - Define the freecad plugin programs, rules, command line, run folder and result contract
  - REQ-FUNC-72257a27 - Report whether the inputs of an earlier run changed
  - REQ-FUNC-810a736e - Validate a model's recompute, shapes and sketch constraints
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 5272488: 32 file(s) changed, 1510 line(s) added
- checks: errors=0 warnings=57 notes=39
- checklist: 9/9 done
