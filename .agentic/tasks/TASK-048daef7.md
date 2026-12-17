# TASK-048daef7 - Open workbench Git reviews beside Chat from Changes and artifacts

stage: done
type: change
interaction: autopilot
requirements: REQ-UX-a60c458a, REQ-UX-8ef037df, REQ-UX-f3baa0e6, REQ-FUNC-1038fc3b, REQ-FUNC-0fa72521, REQ-FUNC-7961af92, REQ-FUNC-c22f5248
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

Problem: STATED — the open comparison form still displaces the repository tree, even with a compact menu.
Desired outcome: STATED — launch Git review from Changes and artifacts and show the form and results in a tab beside Chat.
Actors: Desktop users browsing a local workbench, with or without a conversation open.
Primary scenario: Select a workbench Git action, compare, and open a listed file's patch without taking space from Files.
Examples: OBSERVED — the supplied screenshot shows Compare branches and two full IDs above the tree.
Counterexamples: Files-specific status, filter and per-file context actions stay in Files; session edits are not Git data.
In scope: Separate opt-in workbench Git menu, transient central review tabs, preserve existing comparisons and patch behavior.
Out of scope: STATED by prior proposal — no startup tuning, new Git operations, persistence or change to session history.
Constraints: Work directly on master per workbench instructions; no local commit requested for this follow-up. Keep existing workbench activation and Display boundaries.
Success signals: Git actions work without a session, Forms and results never push down the Files tree, and selecting a file opens the existing independent patch.
Evidence: App.tsx provides separate right-panel content, document-tabs.tsx owns the central strip, and GitStatusService supports one status owner.
Assumptions: The accepted proposal includes the same three options and leaves the existing workbench Git opt-in intact.
Unknowns: Startup responsiveness is neither measured nor part of this task.
Decision-blocking questions: None.
Proposed behaviors: None beyond the accepted request.

## Requirement coverage

| Behavior | Requirement | Design |
| --- | --- | --- |
| Open the workbench review in center from Changes and artifacts | REQ-UX-a60c458a | Transient viewer target and separate launcher |
| Keep both local comparisons reachable | REQ-UX-8ef037df | Shared status while Files or the active local review needs it |
| Open a commit patch with pinned IDs | REQ-UX-f3baa0e6 | Existing patch tab |
| Show pinned branch tips | REQ-FUNC-1038fc3b | Existing branch form |
| List scoped branch changes | REQ-FUNC-0fa72521 | Existing results and patch IPC |
| Offer recent local HEAD commits | REQ-FUNC-7961af92 | Existing commit catalogue |
| Keep the branch empty state | REQ-FUNC-c22f5248 | Existing localized result |


## Design

**Approach.** Split the launcher from the review contents. App exposes the compact launcher in Changes and artifacts above session-specific sections; Files keeps its filter, status, and contextual actions. Use the existing central strip rather than another narrow panel.

**Interfaces and data.** Add a lease-scoped renderer-only `gitReview` target discriminated by mode; opening uses the normal center reveal even with no session. Do not persist the target. Keep review panels mounted but hidden while switching to the patch so forms and results remain available. A shared status subscription admits Files and the active local review to one service owner. No change to Git IPC or to indexing.

**Files and test seams.** App.tsx and docs-tab.tsx place the launcher and tree; git-review.tsx, viewer-context.tsx and document-tabs.tsx route/open/render the tabs; git-status.tsx shares the opt-in subscription. Extend focused renderer tests and the native Git tabs scenario.

**Risks and open decisions.** Keep the status idle until a consumer exists; lease invalidation and Display changes must not expose stale results. Use the existing document reveal guard, no session creation, no Git mutation or fetch. No open product decisions.

**Requirement map.** See coverage: central launcher/targets (REQ-UX-a60c458a), shared local status (REQ-UX-8ef037df), reuse pinned patch (REQ-UX-f3baa0e6), keep branch and commit catalogues, results and empty states (REQ-FUNC-1038fc3b, REQ-FUNC-0fa72521, REQ-FUNC-7961af92, REQ-FUNC-c22f5248).

Diagrams: [diagram_TASK-048daef7.md](diagram_TASK-048daef7.md)


## Log

- 2026-12-17 frame: journal opened
- 2026-12-17 frame: completed; next specify - User accepted the menu move and central comparisons (7 Done checklist item(s) left unticked)
- 2026-12-17 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-17 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-17 build: red: focused git-review.test.ts exit 1 - selecting Compare commits leaves Chat selected rather than opening a central review (REQ-UX-a60c458a)
- 2026-12-17 build: green: focused renderer suites exit 0 (80 tests), native git-diff-tabs on Windows exit 0; typecheck/i18n/help/release notes pass
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: returned to build - Review: suppress stale status on workbench/lease switch; keep local pagination, fixed review labels, and focus restored to selected tab
- 2026-12-17 build: Round 1 corrections proved on Windows: git-review.test.ts exit 0 after correcting an async fixture; document-tabs.test.ts 52 pass (including selection, focus and persistence); native git-diff-tabs E2E exit 0; typecheck exit 0.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: final: check --task TASK-048daef7 --strict --run exit 0; lint, typecheck, i18n and help pass; 744 advisory warnings (repository-wide legacy requirements and layout/coverage heuristics, including help/styles); focused renderer/pager and native Git tests pass separately on Windows; no full suite or Linux run per change validation policy. Local checkout VERA window and renderer verified, no commit.
- 2026-12-17 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-048daef7.md
changed: Workbench Git menu moved; review forms and results open in central tabs
evidence: Windows focused and native tests passed; both reviews approved; AEGIS strict check exit 0
issues: Linux not run; advisory repository warnings logged
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-17)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-UX-a60c458a - Open workbench Git reviews in central tabs from Changes and artifacts
  - REQ-UX-8ef037df - Reach local comparisons in central Git review
  - REQ-UX-f3baa0e6 - Open a pinned commit patch beside Chat
  - REQ-FUNC-1038fc3b - Select an offline Git branch
  - REQ-FUNC-0fa72521 - Compare two committed Git tips
  - REQ-FUNC-7961af92 - Offer recent local HEAD commits
  - REQ-FUNC-c22f5248 - Distinguish empty branch review
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base e58f2df: 129 file(s) changed, 5504 line(s) added
- checks: errors=0 warnings=744 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
