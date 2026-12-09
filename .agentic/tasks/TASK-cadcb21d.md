# TASK-cadcb21d - Require focused verification after agent edits

stage: done
type: change
interaction: autopilot
requirements: REQ-FUNC-9441c5d6
parent:
branch: ddp/help-tab
base: 01ec6dfaac9c5c12edbb898b079c34460df2d6d5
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

Problem: OBSERVED The canonical VERA prompt asks the model to announce edits but does not ask it to verify the result after editing.
Desired outcome: STATED Implement proposal 1: retain the factual evidence workflow, and make the edit workflow ask for focused verification and reporting.
Actors: Desktop and CLI prompt builder, agent and user.
Primary scenario: An authorized change is prepared from the relevant project files and instructions, then checked after the final edit.
Examples: A code change gets a focused project check; a documentation edit gets a diff and reference review; a check failure introduced by the edit gets a fix and rerun.
Counterexamples: A factual answer still uses the existing document-first and citation rules; a blocked check is reported as unverified.
In scope: A compact expansion of the existing canonical editing rule and its prompt contract.
Out of scope: INFERRED The requested step is prompt guidance; runtime enforcement, tool or context reduction, citation-format changes and live model comparison were separate proposals.
Constraints: STATED Work on ddp/help-tab for VERA 0.8.0. OBSERVED Existing permissions, scope and prompt composition are authoritative.
Success signals: The generated prompt requests the smallest relevant check after the last edit, a fix and rerun for introduced failures, and reporting of verified and unverified outcomes.
Evidence: core agent/prompt.ts and prompt.test.ts, Desktop sessions.ts and CLI run.ts, and the existing canonical prompt specification.
Assumptions: INFERRED An edit-scoped instruction avoids triggering execution for factual questions; the canonical builder reaches both front ends.
Unknowns: Model compliance and performance on live Sol and Qwen runs.
Decision-blocking questions: None.
Proposed behaviors: None.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
| --- | --- | --- | --- |
| Guide verification after edits while preserving evidence, approval and prompt assembly. | REQ-FUNC-9441c5d6 | Expand the existing editing bullet in the shared builder. | The exact canonical rule assertion and permission-mode snapshots verify the generated prompt. |


## Design

Expand the existing editing bullet with the local project check, explicit after-last-edit timing, diff/reference review, a fix and rerun for failures introduced by the edit, and final verification status. Keep the existing action scope and approval requirement. The builder remains pure and shared by Desktop and CLI.


## Log

- 2026-12-08 frame: journal opened
- 2026-12-08 frame: completed; next specify
- 2026-12-08 specify: skipped; next design - Revise the existing canonical prompt requirement and spec; one existing editing rule.
- 2026-12-08 design: skipped; next build - One prompt builder change with no new interface, storage or dependency.
- 2026-12-08 build: red: focused prompt snapshot and canonical text test exit 1 because the production rule only announced edits and lacked the expected verification guidance (REQ-FUNC-9441c5d6).
- 2026-12-08 build: green: the canonical prompt suite passed all 24 cases with seven existing snapshots updated. The final targeted Vitest run passed 29 tests across prompt and diagnostic capture. Both browser layout changes were requested separately and use the direct lane. Local static checks and release notes passed.
- 2026-12-08 build: completed; next validate
- 2026-12-08 validate: final: python .agentic/aegis.py check --task TASK-cadcb21d --strict --run exit 0. Lint, typecheck, i18n and help passed. No errors or promoted warnings. The uncovered-source warnings concern the two separately requested direct layout fixes; other advisory findings concern repository metadata and release paths. Four focused browser tests passed across the direct settings and diagnostic layout changes.
- 2026-12-08 validate: completed; next done
- 2026-12-08 done: The user authorized one local VERA 0.8.0 commit containing the prompt, interface and workbench instruction-limit changes on ddp/help-tab. Push is withheld.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-cadcb21d.md
changed: Expanded the canonical editing rule with focused verification and reporting
evidence: Strict validation, 29 focused unit and component tests, and four browser tests passed.
issues: Advisory warnings about repository metadata, release paths and separately requested direct layout changes.
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-08)

- stage: validate; type: change; branch: ddp/help-tab
- requirements:
  - REQ-FUNC-9441c5d6 - Compose the canonical engineering system prompt
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 01ec6df: 13 file(s) changed, 239 line(s) added
- checks: errors=0 warnings=703 notes=44
- checklist: 9/9 done
