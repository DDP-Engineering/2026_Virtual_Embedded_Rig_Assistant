# TASK-e901a13f - Stop workbench searches when evidence is sufficient

stage: done
type: change
interaction: autopilot
requirements: REQ-FUNC-d42c1441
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

Problem: OBSERVED The prompt starts workbench searches but omits their stopping condition. Qwen4 sometimes searched unrelated files after obtaining the relevant values.
Desired outcome: STATED Stop when evidence answers the question, read the relevant source if search snippets are insufficient, and investigate conflicts only for applicability or precedence.
Actors: VERA assistant and operator of the grounding evaluator.
Primary scenario: A user asks a factual question grounded in the workbench.
Examples: Stop when the correct device and revision have a cited value.
Counterexamples: A truncated excerpt or a conflicting source still warrants targeted lookup.
In scope: One search instruction and a paired evaluation of workbench tools, token usage, factual answers and citations.
Out of scope: Citation syntax, editing guidance, provider settings and publication.
Constraints: STATED ddp/help-tab, Qwen4 at 64K context with 16K output, no push.
Success signals: Request isolation passes and both arms report tool use, token use and evidence quality on ordinary, incomplete and conflicting evidence.
Evidence: OBSERVED Canonical prompt and saved source-conflict replies.
Assumptions: INFERRED The requested rule guides the model without imposing a hard tool-call cap.
Unknowns: Whether the instruction reduces tool use or affects grounding quality.
Decision-blocking questions: None for the code change.
Proposed behaviors: Amend indexed search guidance and hold other instructions and tool schemas constant in the A/B.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
|---|---|---|---|
| Stop or continue workbench searches based on evidence sufficiency | REQ-FUNC-d42c1441 | Amend only the indexed document search rule | Exact prompt test and paired live evaluation |

## Design

**Approach.** Append a stopping condition, an incomplete-excerpt read path and a targeted
conflict follow-up to the existing indexed-search instruction (REQ-FUNC-d42c1441).

**Interfaces and data.** The current prompt builder owns the new clause. Reuse paired
request normalization and its 64K/16K preflight. Compare tool and model calls, session
tokens, expected values and final target citations. Review recorded answers for accuracy.

**Files and test seams.** Canonical prompt and snapshots, grounding A/B mode, frozen cases
and evaluator tests. The no-index branch retains its original instruction.

**Risks and open decisions.** A shorter search could miss needed evidence. Include
an incomplete excerpt and both resolved and unresolved conflicts to expose early stops.

**Requirement map.** REQ-FUNC-d42c1441 covers the search clause and the paired evidence.

Diagrams: [diagram_TASK-e901a13f.md](diagram_TASK-e901a13f.md)

## Log

- 2026-12-08 frame: journal opened
- 2026-12-08 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-08 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-08 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-08 build: red: prompt.test.ts exited 1 in two assertions because the canonical indexed search instruction does not yet include the stopping rule (REQ-FUNC-d42c1441)
- 2026-12-08 build: green: prompt.test.ts, eval-grounding.test.ts and eval-shared.test.ts exited 0 (69 tests); exact clause, zero-index boundary, paired wire swap and search metrics covered.
- 2026-12-08 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-08 validate: Final static proof: check --task TASK-e901a13f --strict --run exited 0 (lint, typecheck, i18n and help); 0 errors. Advisory repository metadata warnings remain, including release-note/changelog layout and tests/snapshot mapping. Release notes check and 69 focused tests passed separately.
- 2026-12-08 validate: Live search-stop A/B exited 0 with verified paired requests for 16 Qwen4 64K/16K turns. Old/new totals: 27/29 all tool calls, 14/9 indexed document calls, 25/24 model requests, 123301/111914 input tokens, 4394/4653 output tokens. Reviewed requested accuracy and valid target citations were 8/8 in both arms. Every incomplete excerpt prompted a plain file read. Evidence and lexical-score limitations recorded in comparison-review.md beside comparison.html.
- 2026-12-08 validate: completed; next done
- 2026-12-08 done: User authorized the local commit of the search stopping and citation support rules and their paired evaluator on ddp/help-tab.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-e901a13f.md
changed: Design and diagram_TASK-e901a13f.md
evidence: Strict checks, 69 focused tests, independent reviews and verified live A/B completed.
issues: Small sample, fewer indexed calls but more total tools. Automated lexical pass differs from manual requested-answer accuracy.
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-08)

- stage: validate; type: change; branch: ddp/help-tab
- requirements:
  - REQ-FUNC-d42c1441 - Stop searching when workbench evidence answers the question
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 51ee690: 20 file(s) changed, 828 line(s) added
- checks: errors=0 warnings=708 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
