# TASK-1d3e4b5c - Pictures of the model for the agent (#467)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-fbbad301
parent:
branch: master
base: 7ca66fa90342a160339782d7b50d7cfb9678e068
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

Problem: OBSERVED: a run writes only SVG views and `view_image` refuses SVG, so the agent reports on a shape it never saw.
Desired outcome: STATED (#467): the agent sees what it made and compares it with the request before it reports.
Actors: the agent; an engineer reading its report.
Primary scenario: a candidate is written; the agent opens `views/iso.png`, sees a hole on the wrong side and corrects it.
Examples: `modify` also draws the source at the same scale. Two parts: each has its own picture.
Counterexamples: a model with more than half a million triangles gets a warning and keeps its verdict.
In scope: PNG pictures for candidates and `inspect --views`, the printed list, the skill.
Out of scope: `export --format svg`, special views for `generate` and `fit` (removed by #470).
Constraints: STATED by the user on 2026-12-30: autopilot on the same branch, one commit per ticket, targeted tests only.
Local commits on `master` are authorized.
Success signals: the picture tests pass with 1.1.4 and 26.3.0.
Evidence: OBSERVED in the spike (#465): FreeCAD's renderer is unusable in one or the other version; numpy ships with both.
Assumptions: none.
Unknowns: Ubuntu, and whether a real model follows the skill; both belong to #475.
Decision-blocking questions: none.
Proposed behaviors: recorded as a requirement.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Pictures, their list, warning on failure | REQ-FUNC-fbbad301 (new) | `vera_pictures.write`, `vera_ops._pictures` |
| Drawing sheet | REQ-FUNC-6b5ff17a (unchanged) | `vera_drawing` |

## Design

**Approach**: triangulate each placed shape with MeshPart, project orthographically, fill triangles row by row into a depth buffer with
twice the resolution, draw edges that are not hidden, average down, write the PNG with zlib.
**Interfaces and data**: `result.json` and stdout get `pictures` [{path, shows}]; format stays 1.
**Files and test seams**: `vera_pictures.py`, `_outputs` and `inspect` in `vera_ops.py`; `VERA_FREECAD_TEST_PICTURES` forces a failure.
**Risks and open decisions**: time grows with triangles, measured at 0.7 s for 180 000; limited to half a million triangles and 60 s.
**Requirement map**: see the table.

## Log

- 2026-12-30 frame: journal opened
- 2026-12-30 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-30 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-30 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-30 build: red: picture tests and the modify test with 1.1.4 and 26.3.0 exit 1 - no pictures in the result; green after: 4 passed on each version (REQ-FUNC-fbbad301)
- 2026-12-30 build: review round 1 (quality): 5 findings (placed containers, fineness per shape, time budget, weak picture tests, hidden edges) fixed; tests/plugins/freecad.test.ts 41 passed, 0 failed on 1.1.4 and on 26.3.0; tsc exit 0
- 2026-12-30 build: DEVIATION specify: REQ-FUNC-6b5ff17a (drawing) and REQ-FUNC-d89c5ca7 (parameter change) stay as they are - REQ-FUNC-fbbad301 states the pictures of every candidate and of the changed source, and the drawing sheet did not change
- 2026-12-30 build: DEVIATION validate: not run on Ubuntu, no FreeCAD there - open condition of #475
- 2026-12-30 build: review round 2: spec approved; quality found that modify fails for a moved Body (expected box global, STEP local); fixed by writing STEP from placed copies, also for plain placed boxes and App::Part, red by the reviewer's probe, green: new test, 42 passed, 0 failed on 1.1.4 and on 26.3.0
- 2026-12-30 build: review round 3: compare still read local shapes and reported a moved part as different from its own STEP; compare and the object facts now use the placed shape, the edge lift is capped; tests/plugins/freecad.test.ts 42 passed, 0 failed on 1.1.4 and on 26.3.0
- 2026-12-30 build: review round 4: fit and fea still used local shapes, so a moved enclosure passed a collision and fea refused the coordinates that inspect reports; both now use the placed shape; two tests failed before (red) and pass after on 1.1.4 and 26.3.0
- 2026-12-31 build: review round 5: a generated enclosure in a moved container kept its own board datum; fit now refuses with code datum and asks for origin (test red before, green after). Proof of the candidate: tests/plugins/freecad.test.ts, all sections 44 passed, 0 failed on 1.1.4 and on 26.3.0; after the datum change the fit section again, 8 passed on each
- 2026-12-31 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-31 validate: python .agentic/aegis.py check --task TASK-1d3e4b5c --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-31 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-1d3e4b5c.md
changed:
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 6

## Delivery report (2026-12-31)

- stage: done; type: feature; branch: master
- requirements:
  - REQ-FUNC-fbbad301 - Draw raster pictures of a model that the agent can look at
- deviations: 2 recorded
  - specify: REQ-FUNC-6b5ff17a (drawing) and REQ-FUNC-d89c5ca7 (parameter change) stay as they are - REQ-FUNC-fbbad301 states the pictures of every candidate and of the changed source, and the drawing sheet did not change
  - validate: not run on Ubuntu, no FreeCAD there - open condition of #475
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=6
- diff vs task base 7ca66fa: 141 file(s) changed, 11608 line(s) added
- checks: errors=0 warnings=118 notes=40
- checklist: 9/9 done
