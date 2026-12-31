# TASK-6bceb0eb - Accept the FreeCAD integration and correct what the trial found

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-801c0cc9, REQ-FUNC-d89c5ca7, REQ-FUNC-fd678c98, REQ-FUNC-425e7067, REQ-FUNC-71bc1f46, REQ-FUNC-e494fe88, REQ-DATA-10208140, REQ-DATA-623a6410
parent:
branch: master
base: dbdbf3bf4d993f08eddb20bf90117cec76a48a6e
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

Problem: OBSERVED in a trial with ten ordinary requests, worked by an agent that knew only the skill: a shaft with a 4 mm cross hole was refused; `inspect` and `fea` did not print the sizes and results the user asks for; a change without effect passed silently; five texts misled it.
Desired outcome: STATED (#475): defects found in the acceptance are fixed with tests, and the texts tell what the application does.
Actors: the user; the agent.
Primary scenario: "The same shaft, but with a 4 mm cross hole" gives a candidate at the first run.
Examples: a ring, a hole of almost the shaft's diameter, a sheet value that nothing uses, "how large is it?", a force on the end of a roller.
Counterexamples: a STEP file without a small pocket and a truncated candidate are still refused; a hole that moves without changing volume and box is an effect.
In scope: exact bounding boxes, the STEP tolerance, printed sizes, mesh levels and reasons, the warning `no-effect`, names of bodies, two FEM defects, skill and messages.
Out of scope: the complete suites (the user moved them to the next release); sessions with models of the user's choice, because they cost tokens; Ubuntu, where no FreeCAD is installed.
Constraints: autopilot on `master`, one commit per ticket, targeted tests only. Local commits on `master` are authorized.
Success signals: the new tests on 1.1.4 and 26.3.0; the requests that failed work in a second trial.
Evidence: OBSERVED: over 100 of 221 generated shapes differ after STEP by more than the old limits, up to 1.05 mm in FreeCAD's `BoundBox` and 0 in `optimalBoundingBox`; in 960 shapes the number of faces never changed.
Assumptions: none. Unknowns: Ubuntu, real sessions. Decision-blocking questions: none.
Proposed behaviors: the listed requirements revised, none new.

Scenarios of #475, on Windows 11 with FreeCAD 1.1.4. They were worked by a coding agent that read only the skill, not in a VERA session; trial 1 ran before the corrections, trial 2 (without images) after the first of them.

| Scenario | Result |
|---|---|
| A1 three components | done: shaft, plate and U clamp (trial 1), shaft, ring and pulley (trial 2); volumes equal the hand calculation |
| A2 planted mistake | done: trial 1 saw in the picture that a hole breaks through the edge, named it and moved it |
| A3 variant with the same script | trial 1 failed four times (the STEP check), trial 2 passed at once |
| A4 two holes in a drawn plate | done (trial 1) |
| A5 assembly with linked files | done: contents, overall size and STEP file |
| A6 the selected hole in the open window | done twice, one approval each; one Undo gave 4.0 mm back |
| A7 a candidate while the window has unsaved changes | not with an agent: covered by `freecad-live.test.ts` and `candidate.test.ts` |
| A8 strength analysis | done: 0.0105 mm and 18 MPa, hand estimate without the hole 0.008 mm |
| A9 without images | done: all nine requests of trial 2 correct; it said that nobody looked |
| A10 parts that should fit | done: 6 mm bore refused, 12.3 mm bore passed |
| the same with models of the user's choice, in VERA | open: the user chooses the models |
| all scenarios on Ubuntu | open: no FreeCAD there |

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| The STEP file is compared with exact boxes and a tolerance only for equal faces | REQ-FUNC-801c0cc9 (revised) | `vera_ops._same_geometry`, `facts.exact_box` |
| A change that has no visible effect is a warning | REQ-FUNC-d89c5ca7 (revised) | `vera_modify._without_effect` |
| Exact sizes, printed | REQ-FUNC-fd678c98 (revised) | `report.sizes` |
| FEM results printed and in the report; elements at sharp round edges | REQ-FUNC-425e7067 (revised) | `cli`, `report.markdown`, `vera_fea._setup` |
| Each force acts in full, on round faces and around holes, too | REQ-FUNC-71bc1f46 (revised) | `vera_fea._whole_forces`, check `force-balance` |
| Two equal meshes are no refinement | REQ-FUNC-e494fe88 (revised) | `vera_fea.fea`, check `convergence` |
| Contracts | REQ-DATA-10208140, REQ-DATA-623a6410 (revised) | specs |

## Design

**Approach**: one function, `facts.exact_box`, gives every box that a result, a check, a selector or a selection uses. It measures only curved faces that can reach out of the rest, because each takes about 10 ms. The tolerance of the STEP check is a mean displacement of the surface, so it fits thin and thick parts alike, and applies only when every face is there.
**Interfaces and data**: stdout gains `size`, `results`, `levels`, `changes`, `geometry`, `comparison` and `reasons`; the diagnostic `no-effect` is new. Formats stay 1.
**Files and test seams**: `vera_facts.py`, `vera_ops.py`, `vera_modify.py`, `vera_fea.py`, `vera_clearance.py`, `report.py`, `cli.py`; `freecad.test.ts` and `freecad-clearance.test.ts` with FreeCAD.
**Failure and edge cases**: a void shape keeps the plain box, because the exact one raises; after an error there is no `no-effect`, because FreeCAD keeps the old shape; a solver that stops is a failed level with CalculiX's own reason.

## Log

- 2026-12-31 frame: journal opened
- 2026-12-31 frame: red: the shaft with a 4 mm cross hole, the ring and the unused sheet value fail or pass silently with commit dbdbf3bf (run with its copy); the roller of the FEM test fails there with a float error and a false force balance
- 2026-12-31 frame: review round 1: spec and quality changes_required (no-effect for several changes, after errors and for surfaces; a STEP file without a pocket passed; clearance lost its pairs; exact box slow for many fillets); corrected with tests
- 2026-12-31 frame: review round 2, quality: changes_required (a force-balance limit of 1 % hid a small round load beside a large flat one, and its text was wrong around holes; two equal meshes passed as converged; nested loose edges); node loads are scaled to the requested force and the limit is 0.1 % again; STEP tolerance with equal face counts kept: no natural wrong file known
- 2026-12-31 frame: green: freecad.test.ts 52, clearance 16, links 18 and live 20 with a real window pass on FreeCAD 1.1.4 and 26.3 (Windows); typecheck, biome, plugin catalogue, release notes and help checks pass
- 2026-12-31 frame: review: spec approved in round 2, quality approved in round 4 (a negative force was reversed by the scaling, corrected with a test); open as known: a force more than 25 % off beside a much larger one is not named, no natural case known
- 2026-12-31 frame: completed; next specify
- 2026-12-31 specify: completed; next design
- 2026-12-31 design: completed; next build
- 2026-12-31 build: completed; next validate
- 2026-12-31 validate: evolution: no anchor was made at the start, a recorded limitation
- 2026-12-31 validate: python .agentic/aegis.py check --task TASK-6bceb0eb --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-31 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-6bceb0eb.md
changed:
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 4

## Delivery report (2026-12-31)

- stage: done; type: fix; branch: master
- requirements:
  - REQ-FUNC-801c0cc9 - Prove that a candidate's FCStd and STEP files reopen with the same geometry
  - REQ-FUNC-d89c5ca7 - Modify a model's parameters on a copy and report the parameter and geometry diff
  - REQ-FUNC-fd678c98 - Inspect a FreeCAD or STEP model without changing it
  - REQ-FUNC-425e7067 - Solve a linear static analysis and report displacement, stress and reactions per mesh level
  - REQ-FUNC-71bc1f46 - Check force equilibrium and energy balance of a solved analysis
  - REQ-FUNC-e494fe88 - Report a refinement study that is not converged or a stress singularity as unknown
  - REQ-DATA-10208140 - Define the freecad plugin programs, rules, command line, run folder and result contract
  - REQ-DATA-623a6410 - Define the fea request, refinement study, checks and outputs of freecad-tool
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=4
- diff vs task base dbdbf3b: 30 file(s) changed, 654 line(s) added
- checks: errors=0 warnings=58 notes=40
- checklist: 9/9 done
