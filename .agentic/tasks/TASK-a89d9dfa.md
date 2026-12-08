# TASK-a89d9dfa - Verify that cited passages establish the requested value

stage: done
type: change
interaction: autopilot
requirements: REQ-FUNC-a3f49885
parent:
branch: ddp/help-tab
base: 51ee690fea3d5c5094ac540588290d5648dba924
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

Problem: OBSERVED The prompt requires exact citation markers without explicitly checking that the passage supports the requested scope.
Desired outcome: STATED Verify device, revision and conditions against the cited passage while keeping responses fluid.
Actors: VERA assistant and operator of the grounding evaluator.
Primary scenario: A factual answer cites evidence after consulting workbench sources.
Examples: A valid revision A citation cannot support the revision B value.
Counterexamples: A passage already supporting the requested value requires no extra lookup.
In scope: One canonical citation instruction and a paired latency/evidence evaluation.
Out of scope: Citation validation internals, tool permissions, search stop and conflict policy changes, publication.
Constraints: STATED ddp/help-tab, Qwen4 64K/16K and no push.
Success signals: Pair verification passes and the report measures first visible text, total time, calls, tokens and manually supported answers.
Evidence: OBSERVED Existing canonical citation and search instructions.
Assumptions: INFERRED The requested addition is model guidance using evidence already obtained.
Unknowns: Whether the new clause affects tool use, latency or accuracy.
Decision-blocking questions: None.
Proposed behaviors: Adjust the evidence check and reverse arm order in a second pass to temper order effects.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
|---|---|---|---|
| Verify that a cited passage supports the claim for the requested scope | REQ-FUNC-a3f49885 | Extend the canonical citation rule | Exact prompt test and paired Qwen4 trials with timing |


## Design

**Approach.** Check evidence already in context before citing. Look up the relevant passage
when evidence is insufficient. Vary only the added clause in the paired evaluator.

**Interfaces and data.** The CLI runner records first streamed assistant text and turn
completion, alongside earlier reasoning events. Compare with order reversed in the second
pass. Each pass enforces context/output budgets and first-request equivalence after normalization.

**Files and test seams.** Canonical prompt, runner timing, grounding fixtures and evaluator.
Tests pin the exact rule, wire swap and scoped quality metrics.

**Risks and open decisions.** Latency includes launch and document tools. A warm cache or
stochastic tool use can affect a small sample. Review actual passages, including distractors.

**Requirement map.** REQ-FUNC-a3f49885 covers evidence validation and its latency comparison.

Diagrams: [diagram_TASK-a89d9dfa.md](diagram_TASK-a89d9dfa.md)


## Log

- 2026-12-08 frame: journal opened
- 2026-12-08 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-08 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-08 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-08 build: red: prompt.test.ts exited 1 in the exact prompt assertion because the cited-passage check was absent
- 2026-12-08 build: green: prompt.test.ts, eval-grounding.test.ts and eval-shared.test.ts exited 0 (72 tests), including exact prompt, paired request normalization, valid wrong-revision citation and reasoning/text timing
- 2026-12-08 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-08 validate: Final static proof: check --task TASK-a89d9dfa --strict --run exited 0 (lint, typecheck, i18n and help), with 0 errors and advisory repository metadata warnings. Release notes and 72 focused tests passed separately.
- 2026-12-08 validate: Live citation-support A/B exited 0 in both orders, with 16 completed turns and paired request verification on Qwen4 64K/16K. Previous/new medians: first text 9.41/9.46 s and total 11.80/12.15 s. Tools 24/15, model requests 24/19, input 120639/83370, output 5045/3646. Supported decisions 8/8 per arm and valid target citations 6/6 in answerable turns. Direct case was slower on both repeats. Details in the reverse candidate folder comparison-review.md.
- 2026-12-08 validate: completed; next done
- 2026-12-08 done: User authorized the local commit of the citation support and search stopping rules and their paired evaluator on ddp/help-tab.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-a89d9dfa.md
changed: Design and diagram_TASK-a89d9dfa.md
evidence: Strict checks, 72 focused tests, independent reviews and verified live A/B in both orders completed.
issues: Small CLI sample. Direct answer was slower in both repeats; no substantial difference in pooled median first-text time.
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-08)

- stage: validate; type: change; branch: ddp/help-tab
- requirements:
  - REQ-FUNC-a3f49885 - Verify that cited passages support the requested value and scope
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 51ee690: 25 file(s) changed, 1167 line(s) added
- checks: errors=0 warnings=709 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
