# TASK-c9e5eec9 - Read models with linked files and add-on objects (#472)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-56fc3e02, REQ-FUNC-2b6b5a43, REQ-SEC-4d378493, REQ-FUNC-72257a27, REQ-DATA-10208140, REQ-FUNC-09b29ea3
parent:
branch: master
base: 43f18551a2974700411a6e8624739fc961f63495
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

Problem: OBSERVED: every FCStd that links another file or holds an object of a FreeCAD add-on is refused, although assemblies and add-ons are usual.
Desired outcome: STATED (#472): the agent reads, measures and exports such models, and never runs the add-on's code.
Actors: the agent; the user, whose assembly is spread over several files.
Primary scenario: an assembly that links parts in subfolders: every part at its place.
Examples: links of links; two documents that link each other; names with spaces and non-ASCII letters; a gear of an add-on.
Counterexamples: a missing or outside file is refused with its name; validate, modify, script and fea refuse add-on objects.
In scope: staging, document rules, link facts in every operation, candidates with relative links, freshness, skill, help.
Out of scope: changing linked files together with the model; running add-ons.
Constraints: autopilot on `master`, one commit per ticket, targeted tests only. Local commits on `master` are authorized.
Success signals: hand-calculated places on 1.1.4 and 26.3.0; unchanged hashes; a planted module that never ran.
Evidence: OBSERVED in the lab: FreeCAD writes links relative to the file name with which a document is saved, and loads saved shapes when the Python value is null.
Assumptions: none. Unknowns: Ubuntu (#475). Decision-blocking questions: none.
Proposed behaviors: two new requirements; REQ-SEC-4d378493 and REQ-FUNC-72257a27 revised.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Linked files: find, check, stage, places, main document only | REQ-FUNC-56fc3e02 (new) | `models.gather`, `models.stage`, `vera_facts.linked_documents`, `vera_ops.outputs` |
| Add-on objects read by their saved shape | REQ-FUNC-2b6b5a43 (new) | `document.strip`, `models.READING` |
| Which documents FreeCAD may open | REQ-SEC-4d378493 (revised) | `document.scan`, `document.check` |
| Freshness of linked files | REQ-FUNC-72257a27 (revised) | each linked file is an entry of `sources` |
| Links in clearance | REQ-FUNC-09b29ea3 (verification text) | unknown: a missing object, a linked mesh, an old shape |
| Contract | REQ-DATA-10208140 (revised) | spec sections 3 to 5 |

## Design

**Approach**: the host follows the links in the zip before FreeCAD starts, checks each file with the same rules and stages all at the same relative places; FreeCAD
resolves them there. For operations that recompute nothing, refused Python values are replaced by null in the copy, which is then checked again.
**Interfaces and data**: `sources` role `linked`; `objects[].link`; diagnostics `add-on-object`, `broken-link`, `linked-files`, `linked-changed`. Formats stay 1.
**Files and test seams**: `document.Link` holds object, property, file, target and save time of a link; the host finds missing objects and old shapes from it, because FreeCAD
forgets or does not mark them. New `models.py`; `document.py` splits scan and check; `tests/plugins/freecad-links.test.ts`.
**Risks and open decisions**: FreeCAD writes links relative to the place where it saves, so a candidate is saved beside the staged model and then moved; it opens with
its parts only at the model's place, which a warning says. A saved shape can be older than the parameters; the diagnostic says so.
**Requirement map**: see the table.

## Log

- 2026-12-31 frame: journal opened
- 2026-12-31 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-31 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-31 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-31 build: red: at the base commit every document with a link or an add-on value exits 2 (document.py external-link, python-module), so every case of freecad-links.test.ts fails
- 2026-12-31 build: green: freecad.test.ts sections model 16, scripts 10, fea 11, others 10; freecad-links.test.ts 8; freecad-clearance.test.ts 15, on FreeCAD 1.1.4 and 26.3.0; biome, tsc tools, check:help, release notes, catalogue ok
- 2026-12-31 build: green after two review rounds: freecad.test.ts sections model 16, scripts 10, fea 11, others 10; freecad-links.test.ts 17; freecad-clearance.test.ts 15, on FreeCAD 1.1.4 and 26.3.0; biome, tsc tools, check:help ok
- 2026-12-31 build: green, final candidate: freecad.test.ts model 16, scripts 10, fea 11, others 10; freecad-links.test.ts 18; freecad-clearance.test.ts 15, on FreeCAD 1.1.4 and 26.3.0; biome, tsc tools ok
- 2026-12-31 build: reviews: four rounds; round 1 to 3 found unjudged linked meshes, silent changes of linked shapes, missing objects behind binders and expressions, deep paths, other spellings, old shapes and false linked-changed; all corrected with tests; round 4 approved by both reviewers
- 2026-12-31 build: completed; next validate
- 2026-12-31 validate: python .agentic/aegis.py check --task TASK-c9e5eec9 --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-31 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-c9e5eec9.md
changed:
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 4

## Delivery report (2026-12-31)

- stage: done; type: feature; branch: master
- requirements:
  - REQ-FUNC-56fc3e02 - Read the documents that a FreeCAD model links
  - REQ-FUNC-2b6b5a43 - Read add-on objects by their saved shape without running the add-on
  - REQ-SEC-4d378493 - Refuse documents that would run code from outside FreeCAD before FreeCAD opens them
  - REQ-FUNC-72257a27 - Report whether the inputs of an earlier run changed
  - REQ-DATA-10208140 - Define the freecad plugin programs, rules, command line, run folder and result contract
  - REQ-FUNC-09b29ea3 - Judge overlap and distance between the parts of one or several models
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=4
- diff vs task base 43f1855: 34 file(s) changed, 1495 line(s) added
- checks: errors=0 warnings=59 notes=39
- checklist: 9/9 done
