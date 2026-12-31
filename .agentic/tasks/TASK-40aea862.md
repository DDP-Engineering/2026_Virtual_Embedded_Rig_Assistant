# TASK-40aea862 - Put a proven change into the open document

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-f2f027bc, REQ-SEC-02535efa, REQ-FUNC-a18d892b, REQ-SEC-73d13b5d, REQ-DATA-10208140
parent:
branch: master
base: 1bf87f4af88440f80f930aa97c6bc19fd47f2a42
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

Problem: OBSERVED: a proven change reaches only the file. A document that is open in FreeCAD does not show it, and a later save there overwrites it.
Desired outcome: STATED (#474): a proven change appears in the open document as one Undo step, and VERA and FreeCAD no longer overwrite each other.
Actors: the user with an open FreeCAD window; the agent.
Primary scenario: "Make this hole 4.3 mm" on a selected hole; one approval, one Undo step.
Examples: a parameter change; a script; an Undo by the user after the snapshot; a file that is open without changes.
Counterexamples: changed since the snapshot, being edited, another result than proven: the document stays as it is.
In scope: `live apply`, the reload after `apply_candidate`, its check for unsaved work, skill, help.
Out of scope: saving for the user; changing linked documents.
Constraints: autopilot on `master`, one commit per ticket, targeted tests only. Local commits on `master` are authorized.
Success signals: the real window on 1.1.4 and 26.3.0; after a failed change the document equals the snapshot and the Undo list is unchanged.
Evidence: OBSERVED in the lab: an aborted transaction restores the values but leaves marks, which are reset; 26.3 writes cell colours after an Undo; `restore` keeps name and path but not the view.
Assumptions: none. Unknowns: Ubuntu (#475). Decision-blocking questions: none.
Proposed behaviors: two new requirements; REQ-FUNC-a18d892b, REQ-SEC-73d13b5d and REQ-DATA-10208140 revised.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| A proven change as one Undo step, or none | REQ-FUNC-f2f027bc (new) | `vera_link_apply.apply`, `live._applied` |
| Only the approved change, bound by hashes | REQ-SEC-02535efa (new) | `live._proven`, `plan.json`, rule `live apply` |
| Applying a candidate to an open file | REQ-FUNC-a18d892b (revised) | `src/window.ts`, `vera_link_apply.reload` |
| Never below unsaved work | REQ-SEC-73d13b5d (revised) | `windowsWith` before the approval and before writing |
| Contract of messages and `state.live` | REQ-DATA-10208140 (revised) | spec sections 6 and 7 |

## Design

**Approach**: the run on a snapshot keeps what it changed and what came out. The add-on compares the open document with the snapshot, repeats the change with the same worker code in one
transaction, compares the result with the proven one, and takes it back on any difference.
**Interfaces and data**: `freecad-tool live apply --run DIR --state HASH`; `state.json` key `live`; messages `apply` and `reload`. Formats stay 1.
**Files and test seams**: `vera_link_apply.py`, `live.py`, `src/window.ts`; stand-in server and real window in `freecad-live.test.ts`, `candidate.test.ts`.
**Risks and open decisions**: a lost connection leaves the result unknown, which the message says; changes outside the Undo list cannot be taken back, so scripts that handle transactions are refused and
the document is compared once more; FreeCAD cannot be interrupted, so the run says how long the change took.
**Requirement map**: see the table.

## Log

- 2026-12-31 frame: journal opened
- 2026-12-31 frame: completed; next specify
- 2026-12-31 specify: completed; next design
- 2026-12-31 design: completed; next build
- 2026-12-31 build: red: at base 1bf87f4a 'freecad-tool live apply' is an invalid choice, and apply_candidate writes a file that is open with unsaved changes without asking
- 2026-12-31 build: green before review: freecad-live.test.ts 20 with real windows, candidate.test.ts 9, freecad.test.ts model 16, scripts 10, others 10, links 18, clearance 15; FreeCAD 1.1.4 and 26.3.0
- 2026-12-31 build: review round 1: both changes_required; a script that saves, undoes or changes another document, an open transaction after an early error, linked files of another FreeCAD version, wires, documents left open, modal dialogs, wrong seconds, folder with a space; all corrected with tests
- 2026-12-31 build: review round 2: both changes_required (an open assembly lost its recompute marks; a moved file gave a false message); corrected with tests
- 2026-12-31 build: round 3: an open link cycle could leave a change half done; corrected with tests; spec review approved in round 3, quality review in round 4
- 2026-12-31 build: green: freecad-live.test.ts 20 with real windows, candidate.test.ts 9 on the final files; model 16, scripts 10 after round 1; others 10, links 18, clearance 15 before review; biome, tsc, typecheck, help, catalogue; FreeCAD 1.1.4 and 26.3.0
- 2026-12-31 build: completed; next validate
- 2026-12-31 validate: python .agentic/aegis.py check --task TASK-40aea862 --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-31 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-40aea862.md
changed:
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 4

## Delivery report (2026-12-31)

- stage: done; type: feature; branch: master
- requirements:
  - REQ-FUNC-f2f027bc - Put a proven change into the open FreeCAD document
  - REQ-SEC-02535efa - Change the open document only as approved
  - REQ-FUNC-a18d892b - Apply a passing FreeCAD candidate through apply_candidate after approval
  - REQ-SEC-73d13b5d - Refuse to apply a FreeCAD candidate whose source, candidate, verdict or target does not match
  - REQ-DATA-10208140 - Define the freecad plugin programs, rules, command line, run folder and result contract
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=4
- diff vs task base 1bf87f4: 33 file(s) changed, 1381 line(s) added
- checks: errors=0 warnings=60 notes=39
- checklist: 9/9 done
