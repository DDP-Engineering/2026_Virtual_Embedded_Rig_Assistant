# TASK-0e283cb6 - Restore tool-issued Markdown heading citations in assistant replies

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-5410f307, REQ-FUNC-51165496
parent:
branch: ddp/help-tab
base: 09233e3930546e7c828da01a8d4972647f9080c0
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

Problem: OBSERVED Two Qwen replies inserted the basename between duplicated heading markers in an otherwise issued Markdown citation.
Desired outcome: STATED Correct the two citation failures and verify again on Qwen3.8-27B.
Actors: VERA assistant, document tools, citation validator and document viewer.
Primary scenario: A completed reply cites an indexed Markdown source returned by search_docs or read_doc.
Examples: OBSERVED docs/copperleaf-procedure.md#h=copperleaf-procedure.md#h=copperleaf-k4-reset-pulse-width and docs/juniper-drive-test-plan.md#h=juniper-drive-test-plan.md#h=juniper-j2-current-limit.
Counterexamples: A different basename, an unissued heading, a failed tool result or an exact issued reference to a path containing anchor-like text.
In scope: A bounded correction of the recognized duplicate in completed replies, with deterministic replay and targeted live verification.
Out of scope: Other malformed formats, prompt wording, stored history migration and source precedence.
Constraints: STATED Branch ddp/help-tab, Qwen3.8-27B with 64K context and 16K output, no push. REQ-FUNC-51165496 continues to govern validity.
Success signals: Replay opens both repaired citations from current indexed sources. Unsupported refs stay invalid. A live evaluation measures both source citations on the same fixtures.
Evidence: OBSERVED Search and read issued the exact complete refs in both retained runs. message.done records the altered refs as invalid.
Assumptions: INFERRED The exact inserted basename is a formatting error when the full altered ref was never issued and its one exact reduction was issued by a successful document tool.
Unknowns: Whether the live model will emit the malformed format again on the next run.
Decision-blocking questions: None.
Proposed behaviors: Normalize only the observed form at reply completion, then run ordinary validation.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
|---|---|---|---|
| Repair the repeated basename in a completed Markdown citation | REQ-FUNC-5410f307 | Exact issued ref match before validation | Session replay with search, read and negative cases |
| Validate and open the current source | REQ-FUNC-51165496 | Reuse current citation and viewer checks | Valid opened headings and rejected stale source |

## Design

**Approach.** Match a Markdown citation containing its exact basename between two heading markers.
Derive exact candidate markers from successful document search or read refs, retaining punctuation
in filenames. Replace only when current agent masking leaves the corrected marker unchanged.
An exact originally issued ref takes precedence.

**Interfaces and data.** SessionService projects one corrected completed reply using the preceding
tool transcript. The normal validator and reopening path still require the current indexed source.
Streaming deltas and the provider transcript preserve what the model emitted. No schema changes.

**Files and test seams.** Agent citation helper, completion projection, an indexed session replay
and focused unit tests. Re-run the two saved conflict cases through the existing grounding evaluator.

**Risks and open decisions.** Exact same-file identity and issued heading match prevent redirecting
a real reference or inventing a source. The live model is stochastic, so replay guarantees coverage
of the malformed branches independently of the live replies.

**Requirement map.** REQ-FUNC-5410f307 owns formatting correction. REQ-FUNC-51165496 owns source
validation before publication and at opening.

Diagrams: [diagram_TASK-0e283cb6.md](diagram_TASK-0e283cb6.md)

## Log

- 2026-12-08 frame: journal opened
- 2026-12-08 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-08 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-08 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-08 build: red: focused search.test.ts exited 1; both reconstructed model citations remained invalid before the repair.
- 2026-12-08 build: green: citations.test.ts, service.test.ts and search.test.ts exited 0 (92 tests); both corrected sources open through the real index, a changed source is refused, and failed or unrelated evidence cannot issue a repair. Release-notes check exited 0. Reviewed evolution.
- 2026-12-08 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-08 validate: returned to build - Correct the same repeated-basename form for any representable Markdown basename, including #, without changing provenance or exact-ref precedence.
- 2026-12-08 build: red in review: citations.test.ts exited 1 for two valid punctuation/leading-section cases. Green: 94 focused citation/search/session tests plus 17 import-boundary tests passed. Repair now derives exact malformed markers from issued refs, preserves exact issued originals and checks current agent masking on each candidate.
- 2026-12-08 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-08 validate: final: strict check exit 0. Lint, typecheck, i18n and help passed with zero errors and 701 advisory warnings. Separate focused and import-boundary tests passed (111 tests total).
- 2026-12-08 validate: Final live recheck exit 0 on Qwen3.8-27B at 65536/16384. Both sources cited validly in 6/6 previous-rule replies and 5/6 current-rule replies using fixed VERA. Current raw Copperleaf reply reproduced the repeated basename and the completed reply repaired it. One unissued slug was correctly refused. Saved citation-recheck.md in the local evaluation run.
- 2026-12-08 validate: completed; next done
- 2026-12-08 done: The user authorized the local commit on ddp/help-tab for the Markdown citation fix and its regression tests.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-0e283cb6.md
changed: One correction requirement and existing validation invariant
evidence: Strict validation exit 0; 111 targeted tests passed; Qwen live recheck exit 0 with observed repair in the completed reply.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-08)

- stage: validate; type: fix; branch: ddp/help-tab
- requirements:
  - REQ-FUNC-5410f307 - Repair unambiguous repeated Markdown heading locators in completed replies
  - REQ-FUNC-51165496 - Validate issued document citation bounds
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 09233e3: 10 file(s) changed, 323 line(s) added
- checks: errors=0 warnings=701 notes=44
- checklist: 9/9 done
