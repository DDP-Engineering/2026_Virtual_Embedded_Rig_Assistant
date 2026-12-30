# TASK-5c467a3a - Make any component with an approved script (#469)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-38d73ee1, REQ-FUNC-f35aa280, REQ-SEC-b0a5fc73, REQ-FUNC-a18d892b, REQ-DATA-10208140
parent:
branch: master
base: 6db4c143238bae32208e32dac41ca0ae5f724f42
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

Problem: OBSERVED: the plugin makes two templates and changes numbers; it cannot make any other part or add a feature.
Desired outcome: STATED (#469): the agent makes and changes any component by script, with the user's numbers as parameters.
Actors: the agent; the user, who approves the script.
Primary scenario: the agent writes `mech/spacer.py`, runs it with the user's dimensions, looks at the pictures and reports the checks.
Examples: the same script with another bore; two holes added to an existing plate.
Counterexamples: a declared size that does not match fails the run; an object with a class of the script is refused.
In scope: command, parameters, declared dimensions, difference, errors with lines, rule, skill with examples, apply_candidate.
Out of scope: removing the templates and the KiCad fit (#470); restricting Python inside the script (stated in the ticket).
Constraints: STATED by the user on 2026-12-30: autopilot on the same branch, one commit per ticket, targeted tests only.
Local commits on `master` are authorized.
Success signals: every example of the skill passes against volumes calculated by hand on 1.1.4 and 26.3.0.
Evidence: OBSERVED in the spike (#465): a script runs in the worker by `exec`; an ended process leaves no response.
Assumptions: none.
Unknowns: Ubuntu; whether a real model writes good scripts. Both belong to #475.
Decision-blocking questions: none. The rule's risk (`device-write`) is stated in the ticket.
Proposed behaviors: recorded as requirements.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Script run, parameters, errors, difference | REQ-FUNC-38d73ee1 (new) | `vera_script.run`, `vera_ops.script` |
| Declared dimensions | REQ-FUNC-f35aa280 (new) | `vera_script.declared` |
| Only the worker and an approved script run | REQ-SEC-b0a5fc73 (revised) | rule `freecad-tool script *` |
| Applying a script candidate | REQ-FUNC-a18d892b (revised) | `candidate.ts` |
| Formats | REQ-DATA-10208140 | sections 1, 2, 4, 5, 6 |

## Design

**Approach**: the host copies the script like a model and the worker executes it once between opening and recomputing the
document; everything after that is the path that `modify` uses (checks, reopening, pictures, publication by one rename).
**Interfaces and data**: `freecad-tool script`; request `parameters` and `expect`; result `difference`, `notChecked`, `printed`,
`script.py`; `state.json` operation `script`. Formats stay 1.
**Files and test seams**: `request.script` (host rules), `vera_script.py`, `vera_ops.script`; the examples file is the test input.
**Risks and open decisions**: the script is not confined; the approval, the note and the help say so.
**Requirement map**: see the table.

## Log

- 2026-12-30 frame: journal opened
- 2026-12-31 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-31 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-31 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-31 build: red: apply-candidate.test.ts 1 failed, 12 passed; freecad.test.ts script sections fail on 1.1.4 and 26.3.0 (unknown operation script)
- 2026-12-31 build: green after the quality reviews: suite.sh c4g (scripts with FreeCAD 10 passed, with FreeCAD 15 passed) and c4e (fit 8, fea 11) on 1.1.4 and 26.3.0; apply-candidate.test.ts 13 passed; tsc and biome clean
- 2026-12-31 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-31 validate: python .agentic/aegis.py check --task TASK-5c467a3a --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-31 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-5c467a3a.md
changed:
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 4

## Delivery report (2026-12-31)

- stage: done; type: feature; branch: master
- requirements:
  - REQ-FUNC-38d73ee1 - Run an approved FreeCAD script on a new model or a copy
  - REQ-FUNC-f35aa280 - Check the dimensions that a script request declares
  - REQ-SEC-b0a5fc73 - Run FreeCAD only in safe mode on a copy and never change the source model
  - REQ-FUNC-a18d892b - Apply a passing FreeCAD candidate through apply_candidate after approval
  - REQ-DATA-10208140 - Define the freecad plugin programs, rules, command line, run folder and result contract
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=4
- diff vs task base 6db4c14: 121 file(s) changed, 4262 line(s) added
- checks: errors=0 warnings=112 notes=39
- checklist: 9/9 done
