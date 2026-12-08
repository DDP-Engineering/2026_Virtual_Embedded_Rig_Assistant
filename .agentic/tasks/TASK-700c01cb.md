# TASK-700c01cb - Prefer complete tool-provided citations in the canonical prompt

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-405b0fc3, REQ-FUNC-51165496
parent:
branch: ddp/help-tab
base: dc4f8525e606b9baadd308eeaa613821ad7c7afe
opened: 2026-12-08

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

Problem: OBSERVED Qwen wrote an unissued Markdown heading slug in its Copperleaf reply after two tools issued the exact complete citation.
Desired outcome: STATED Investigate and address the invented anchor, and repeat the Qwen test.
Actors: VERA assistant, document tools and citation validator.
Primary scenario: A reply needs to cite two disagreeing workbench sources.
Examples: OBSERVED copperleaf-procedure-procedure was first present in assistant content. Both tools returned copperleaf-k4-reset-pulse-width as the heading slug.
Counterexamples: A tool that returns only a local ref still permits a literal citation. An invented or stale ref still fails validation.
In scope: The shared citation instruction, tests and a live paired comparison on the prior conflict cases.
Out of scope: Changing document tool payloads, treating an unissued anchor as valid, changing the uncertainty rule or rewriting stored replies.
Constraints: STATED ddp/help-tab, Qwen3.8-27B at 65536/16384, no push.
Success signals: Prompt tests prove direct copy and final verification guidance; paired requests isolate the citation rule and the report counts invalid and on-target citations.
Evidence: OBSERVED Search and read responses included a valid citation field. The system prompt described constructing the full local marker from ref without mentioning that field.
Assumptions: INFERRED The malformed slug resembles the file basename. The content proves a generation error and does not establish the model's internal reason for it.
Unknowns: Whether the new instruction reduces bad citations across the small live sample.
Decision-blocking questions: None.
Proposed behaviors: Prefer literal citation copies, retain the exact-ref fallback and ask the model to verify each marker before finalizing.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
|---|---|---|---|
| Prefer exact complete tool citation and verify before sending | REQ-FUNC-405b0fc3 | One canonical prompt rule | Exact prompt test and paired live run |
| Reject unissued or stale anchors | REQ-FUNC-51165496 | Reuse current validation | Existing focused citation tests and live results |

## Design

**Approach.** Replace the existing citation rule with a compact instruction to copy the full
document-tool citation, fall back to the exact local ref and verify every local marker.

**Interfaces and data.** The text retains web URLs as Markdown links and depends on the existing
structured tool results. The validator and navigation continue to require issued current sources.

**Files and test seams.** Canonical prompt, snapshots and paired grounding command. The experiment
reuses the existing conflict fixtures and wire checks, replacing only the citation rule.

**Risks and open decisions.** Text guidance can reduce model errors. A narrow live test estimates
whether it helped under these conditions. It cannot certify every future response.

**Requirement map.** REQ-FUNC-405b0fc3 defines the prompt rule. REQ-FUNC-51165496 continues to govern
document citation validity.

Diagrams: [diagram_TASK-700c01cb.md](diagram_TASK-700c01cb.md)

## Log

- 2026-12-08 frame: journal opened
- 2026-12-08 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-08 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-08 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-08 build: red: focused canonical prompt test exited 1; VERA still lacked complete citation copy and heading validation guidance.
- 2026-12-08 build: green: 72 focused prompt, citation, evaluator and boundary tests passed. Release-notes check exit 0. Evolution matches the single production prompt change and paired evaluator mode. Advisory check found zero errors.
- 2026-12-08 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-08 validate: final: strict check exit 0. Lint, typecheck, i18n and help passed; 705 remaining advisory warnings, zero errors. Separate focused and boundary tests passed (72 total).
- 2026-12-08 validate: Live paired run exit 0, Qwen3.8-27B Q4_K_M at 65536/16384. Both sources cited validly in 6/6 replies per arm. Raw replies contained no unissued target headings, and final replies contained zero invalid citations. The sample did not reproduce the original failure in either arm. Saved citation-rule-review.md and comparison.html.
- 2026-12-08 validate: completed; next done
- 2026-12-08 done: The user authorized the local commit on ddp/help-tab for the citation copy and verification rule and its paired evaluation tests.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-700c01cb.md
changed: One prompt requirement with existing validation invariant
evidence: Strict validation exit 0, 72 focused tests passed, live paired model run exit 0 and all 12 citation outcomes audited.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-08)

- stage: validate; type: fix; branch: ddp/help-tab
- requirements:
  - REQ-FUNC-405b0fc3 - Copy complete issued citation markers in the canonical prompt
  - REQ-FUNC-51165496 - Validate issued document citation bounds
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base dc4f852: 12 file(s) changed, 243 line(s) added
- checks: errors=0 warnings=705 notes=44
- checklist: 9/9 done
