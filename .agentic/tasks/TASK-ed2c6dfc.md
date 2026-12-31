# TASK-ed2c6dfc - See the open FreeCAD document

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-46cad73a, REQ-SEC-b23e2213, REQ-DATA-10208140
parent:
branch: master
base: b449d87cc02bd72ffa3379c6edbc2bab6dbc8f75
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

Problem: OBSERVED: the agent works only with files. It does not know what the user has open, selected or changed without saving.
Desired outcome: STATED (#473): the agent sees the open document, the selection and the view, and copies the document as it is now.
Actors: the user with an open FreeCAD window; the agent.
Primary scenario: "Which diameter does this hole have?" with a selected hole.
Examples: a snapshot with unsaved changes works in every operation; a sketch is being edited; two windows.
Counterexamples: no window, no add-on or a switched-off add-on gives the reason, and the agent goes on with files.
In scope: the add-on VERA Link, its installation and removal, status, selection, picture, snapshot.
Out of scope: changing the open document (#474).
Constraints: autopilot on `master`, one commit per ticket, targeted tests only. Local commits on `master` are authorized.
Success signals: the real window on 1.1.4 and 26.3.0; path, unsaved mark and Undo list of the open document unchanged.
Evidence: OBSERVED in the lab: `saveCopy` leaves name, path, unsaved mark and Undo list as they are; the user folder differs between versions.
Assumptions: none. Unknowns: Ubuntu (#475). Decision-blocking questions: none.
Proposed behaviors: two new requirements; REQ-DATA-10208140 revised.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Status, selection, picture, snapshot | REQ-FUNC-46cad73a (new) | `live.py`, `vera_link_answers.py` |
| Add-on, pipe, installation, removal | REQ-SEC-b23e2213 (new) | `installation.py`, `vera_link.py` |
| Contract of commands and messages | REQ-DATA-10208140 (revised) | spec section 7 |

## Design

**Approach**: a small add-on in the user's FreeCAD opens a pipe of the same user and answers a fixed set of requests in FreeCAD's main thread; the helper connects, asks once and prints.
**Interfaces and data**: `freecad-tool live status|selection|picture|snapshot`, `freecad-tool link install|remove`; one JSON line per request and answer, `format` 1.
**Files and test seams**: `live.py`, `installation.py`, `addon/VERALink/`; `freecad-live.test.ts` with a stand-in server and, with `VERA_TEST_FREECAD_WINDOW=1`, the real window.
**Risks and open decisions**: a busy window cannot answer, so each request has a time until which it counts; a snapshot is a file copy and never saves the document.
**Requirement map**: see the table.

## Log

- 2026-12-31 frame: journal opened
- 2026-12-31 frame: completed; next specify
- 2026-12-31 specify: completed; next design
- 2026-12-31 design: completed; next build
- 2026-12-31 build: red: at base b449d87c freecad-tool has no 'live' and no 'link' command (usage error)
- 2026-12-31 build: green: freecad-live.test.ts 9 with real windows; freecad.test.ts sections model 16, scripts 10, others 10, on FreeCAD 1.1.4 and 26.3.0; biome, tsc tools, check:help, release notes and catalogue ok
- 2026-12-31 build: review round 1: both changes_required (running version's folder, silent windows, report text, missing protocol tests, output limit, switch after removal, approval note); all corrected with tests
- 2026-12-31 build: review round 2: quality approved; spec changes_required (a FreeCAD window without the add-on was not counted); corrected with a test, and pipes of other users are left out
- 2026-12-31 build: green, final candidate: VERA_TEST_FREECAD=<freecadcmd> VERA_TEST_FREECAD_WINDOW=1 vitest --project plugins freecad-live.test.ts 14 passed; freecad.test.ts model 16 and others 10; on FreeCAD 1.1.4 and 26.3.0; biome, tsc tools, check:help, release notes, catalogue ok
- 2026-12-31 build: review round 3: spec approved; quality approved in round 2
- 2026-12-31 build: completed; next validate
- 2026-12-31 validate: python .agentic/aegis.py check --task TASK-ed2c6dfc --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-31 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-ed2c6dfc.md
changed:
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-31)

- stage: done; type: feature; branch: master
- requirements:
  - REQ-FUNC-46cad73a - Read the open FreeCAD window through VERA Link
  - REQ-SEC-b23e2213 - Install and confine the add-on VERA Link
  - REQ-DATA-10208140 - Define the freecad plugin programs, rules, command line, run folder and result contract
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base b449d87: 32 file(s) changed, 1595 line(s) added
- checks: errors=0 warnings=58 notes=39
- checklist: 9/9 done
