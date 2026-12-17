# TASK-2219f7dc - Keep Git comparisons in Changes and artifacts and open only file diffs beside Chat

stage: done
type: change
interaction: autopilot
requirements: REQ-UX-a60c458a, REQ-UX-8ef037df, REQ-UX-f3baa0e6
parent:
branch: master
base: e58f2dfa184e776a40cf6a19b52ee0ca2999a6ba
opened: 2026-12-17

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

Problem: STATED: The branch comparison form in the central tab is not the requested layout. OBSERVED: App renders a Git menu in Changes and artifacts, and the menu opens central review forms.
Desired outcome: STATED: Show three direct Git buttons (not a menu) in the right-hand Changes and artifacts tab, with comparison setup and changed-file lists there; clicking a file opens its diff beside Chat.
Actors: STATED: Desktop user reviewing Git changes.
Primary scenario: Select Compare branches, choose a base and Compare in the right panel, then click a listed file to open its diff beside Chat.
Examples: The attached screenshot shows the branch form that should move; Local changes and Compare commits use the same layout.
Counterexamples: A launch button that opens a central form; a patch embedded in the sidebar.
In scope: Three buttons; the corresponding forms and results; existing file diff tabs; tests and affected help.
Out of scope: Git read contracts, normal Files actions/tree, session edit history and artifacts, persisted viewer format.
Constraints: OBSERVED: master is the default branch and the starting checkout already contains prior uncommitted changes. Preserve unrelated edits. Existing Git opt-in, no-session access, masking and workbench lease boundaries remain.
Success signals: Each action is visible without a menu and leaves the center unchanged until a file is selected; the selected patch opens centrally and the active right-hand comparison and its page remain available.
Evidence: User screenshot and follow-up; App.tsx, git-review.tsx, document-tabs.tsx; REQ-UX-a60c458a, REQ-UX-8ef037df and REQ-UX-f3baa0e6.
Assumptions: None needed; existing Git behaviors are retained outside the requested placement change.
Unknowns: None blocking.
Decision-blocking questions: None.
Proposed behaviors: None beyond the requested change.

## Requirement coverage

| Behavior | Requirement | Design |
| --- | --- | --- |
| Three direct buttons keep forms and results in Changes and artifacts | REQ-UX-a60c458a | Right-panel GitReview; remove central form target |
| Local rows open the staged or unstaged patch | REQ-UX-8ef037df | Existing gitDiff viewer target |
| Committed rows open exact pinned patches; keep saved tabs intact | REQ-UX-f3baa0e6 | Existing gitBranchPatch viewer target |

## Design

**Approach:** App mounts GitReview in Changes and artifacts. Three direct buttons control the active review in place. Remove GitReviewMenu and the central gitReview target, not the existing patch targets.

**Interfaces and data:** Scope the panel to workbench ID and lease. The selected mode mounts only its own form and list. Keep it mounted while a file patch opens. On Display changes invalidate the selected body (drop catalogue, results and in-flight mutation state without changing the buttons). Existing Git status provider and committed Git IPC are reused. Existing unavailable, empty and limited states stay in the panel.

**Files and test seams:** App.tsx, git-review.tsx and scoped CSS place the controls; document-tabs.tsx and viewer-context.tsx remove the previous target. Component tests assert all three flows, masking, pagination and pinned patches; the Windows native scenario checks actual placement without a session and preserves Files.

**Risks and open decisions:** Do not accidentally keep unmasked catalogues or cross-lease results. Patch selection uses existing reveal, transient-tab and Display contracts. No open product decisions or storage changes.

**Requirement map:** REQ-UX-a60c458a owns the sidebar controls and result placement; REQ-UX-8ef037df uses gitDiff unchanged; REQ-UX-f3baa0e6 uses gitBranchPatch unchanged and retains persistence protection.

Diagrams: [diagram_TASK-2219f7dc.md](diagram_TASK-2219f7dc.md)

## Log

- 2026-12-17 frame: journal opened
- 2026-12-17 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-17 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-17 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-17 build: red: focused git-review.test.ts exit 1; direct Local changes button missing in the right panel (REQ-UX-a60c458a)
- 2026-12-17 build: green: focused Vitest git-review/document-tabs exit 0 (53 passed); serial Windows Electron git-diff-tabs.spec.ts exit 0 (1 passed), including three direct buttons, branch and local file patches, selected-file results stay in right panel, unchanged Files tree and no-chat access.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: Round 1 approved by both reviewers. Strict exit 1: i18n rejects the dynamic translation lookup for the three Git button labels; lint, typecheck and help passed.
- 2026-12-17 validate: returned to build - Replace dynamic Git button label lookups with statically recognized i18n keys
- 2026-12-17 build: Fixed the label translation scanner failure without changing the translated content or UI behavior. check:i18n and focused git-review.test.ts exit 0; existing native placement and patch proof reused for this label-only correction.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: Final strict --run exit 0: lint, typecheck, i18n and help passed; 746 advisory warnings cover legacy records, global traceability and layout heuristics, including help and release notes. Release notes check and git diff --check pass. Both round 2 reviews approved; verified checkout VERA window activated with renderer HTTP 200. No Linux or full milestone suite; no commit to avoid mixing unrelated uncommitted changes.
- 2026-12-17 validate: completed; next done

## Rulings

- RULING-001 | date=2026-12-17 | decision=Use three direct buttons and render the Git options and changed-file lists in the right Changes and artifacts tab; open only the selected file patch beside Chat | reason=User corrected the layout shown in their screenshot and rejected a selection menu | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-2219f7dc.md
changed: Three Git buttons and comparison results on the right; only file diffs beside Chat
evidence: Focused Windows Electron and renderer tests pass; both reviews approved; strict exit 0
issues: Linux not run; advisory repository warnings logged
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-17)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-UX-a60c458a - Show three direct Git review buttons and their results in Changes and artifacts
  - REQ-UX-8ef037df - Reach local file patches from the right Git review
  - REQ-UX-f3baa0e6 - Open a pinned commit patch beside Chat
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base e58f2df: 131 file(s) changed, 5544 line(s) added
- checks: errors=0 warnings=746 notes=44
- checklist: 9/9 done
