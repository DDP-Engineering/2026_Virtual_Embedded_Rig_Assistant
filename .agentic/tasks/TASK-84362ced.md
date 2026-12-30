# TASK-84362ced - Support exactly the FreeCAD versions that are proven (#466)

stage: done
type: change
interaction: autopilot
requirements: REQ-PLAT-3bdd7944, REQ-FUNC-c9dde429, REQ-FUNC-20b10001
parent:
branch: master
base: a52d858f2c3351903373d13cc085856a79a9f5d1
opened: 2026-12-30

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

Problem: OBSERVED: `plugin.yaml` and `engine.py` accept `>=1.1,<27` although the plugin's tests ran only on 1.1.4; with 26.3
a heat analysis fails (`initialTemperature` was renamed). An unsupported FreeCAD that is found first hides a supported one,
in `engine.locate` and in VERA's program search. `engine.candidates` sorts folder names as text.
Desired outcome: STATED (#466): the plugin accepts the versions its tests passed on and says why it refuses another one.
Actors: an engineer with one or several FreeCAD installations.
Primary scenario: FreeCAD 27 and 1.1.4 are installed; the plugin uses 1.1.4.
Examples: `FreeCAD 26.3` and `FreeCAD 26.3.0` are both read as 26.3. Only 27.0: the message names 27.0, 1.1 and 26.3.
Counterexamples: a found program whose version cannot be read still stops the search, as before.
In scope: 1.1 and 26.3 with their patch releases, the version search, the heat analysis on 26.3, texts in four languages.
Out of scope: `generate` and `fit` (removed by #470); downloading without the user's action.
Constraints: STATED by the user on 2026-12-30: implement the tickets on autopilot on the same branch, one commit per ticket,
close each ticket, targeted tests only; the full suites run at the next release. Local commits on `master` are authorized.
Success signals: the plugin's test file passes with 1.1.4 and 26.3.0.
Evidence: OBSERVED in the spike (#465) on Windows 11.
Assumptions: ACCEPTED: no FreeCAD release exists between 1.1 and 26.3, so the manifest's range may be one interval.
Unknowns: Ubuntu. No FreeCAD is available there; the runs stay open until #475.
Decision-blocking questions: none.
Proposed behaviors: recorded as requirements.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Accepted versions, refusal text | REQ-PLAT-3bdd7944 (revised) | `engine.SUPPORTED` |
| A found version out of range does not hide a later match | REQ-FUNC-c9dde429 (revised) | `search` yields every match |
| It does not hide VERA's own download either | REQ-FUNC-20b10001 (revised) | `examine` after the search |

## Design

**Approach**: `engine.SUPPORTED` lists the proven series; `locate` probes the candidates in order and takes the first one of
a supported series. The provisioner's `search` becomes a generator; `examine` probes its matches until one is not out of range.
**Interfaces and data**: no new field or format. When every match is out of range, the first one is reported, as before.
**Files and test seams**: engine.py, plugin.yaml, vera_fea.py, provisioning.ts; `freecad.test.ts`, `provisioning.test.ts`.
**Risks and open decisions**: more probes on a machine with several versions; probes are cached per file. The change applies
to every plugin with a version range.
**Requirement map**: see the table.

## Log

- 2026-12-30 frame: journal opened
- 2026-12-30 frame: completed; next specify - scope from the ticket and the user's order (7 Done checklist item(s) left unticked)
- 2026-12-30 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-30 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-30 build: red: vitest run provisioning.test.ts, freecad.test.ts (version tests) exit 1 - an unsupported found version hides a supported one, folders sorted as text, no list of series (REQ-PLAT-3bdd7944, REQ-FUNC-c9dde429); with FreeCAD 26.3.0 the heat analysis fails on initialTemperature
- 2026-12-30 build: green: tests/plugins/freecad.test.ts (all sections) with FreeCAD 1.1.4 and with 26.3.0 on Windows 11: 38 passed, 0 failed on each; provisioning.test.ts 76 passed, 1 skipped (REQ-PLAT-3bdd7944, REQ-FUNC-c9dde429, REQ-FUNC-20b10001)
- 2026-12-30 build: DEVIATION build: 26.3 is accepted on Ubuntu without a run there, and VERA's search takes the highest version within a folder, not across the machine and the user folder - no FreeCAD for Ubuntu is available until #475; the order of a find list is a rule of all plugins
- 2026-12-30 build: completed; next validate
- 2026-12-30 validate: skipped in both runs: the live KiCad fit test (needs a KiCad program; the operation fit is removed by #470)
- 2026-12-30 validate: python .agentic/aegis.py check --task TASK-84362ced --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-30 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-84362ced.md
changed: 0 created, 2 revised
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-30)

- stage: done; type: change; branch: master
- requirements:
  - REQ-PLAT-3bdd7944 - Install FreeCAD 1.1.4 on Windows from the pinned archive and find it on Linux
  - REQ-FUNC-c9dde429 - Locate a find program on the machine
  - REQ-FUNC-20b10001 - Prefer discovered tools before downloads
- deviations: 1 recorded
  - build: 26.3 is accepted on Ubuntu without a run there, and VERA's search takes the highest version within a folder, not across the machine and the user folder - no FreeCAD for Ubuntu is available until #475; the order of a find list is a rule of all plugins
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base a52d858: 22 file(s) changed, 356 line(s) added
- checks: errors=0 warnings=49 notes=39
- checklist: 9/9 done
