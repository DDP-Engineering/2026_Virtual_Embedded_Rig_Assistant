# TASK-ade27900 - Simplify Git review with live nonblocking previews

stage: done
type: change
interaction: autopilot
requirements: REQ-UX-a60c458a, REQ-UX-8ef037df, REQ-REL-78538fb0, REQ-FUNC-a5da3f15
parent:
branch: master
base: e58f2dfa184e776a40cf6a19b52ee0ca2999a6ba
opened: 2026-12-17

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: OBSERVED The Windows audit found an empty initial review, nested controls, duplicate tab labels and a stale open local patch while status changed.
Desired outcome: STATED Show the file list directly, use one Compare dialog and a reusable Git preview, run diffs in the background, and support automatic and manual refresh.
Actors: A user reviewing a Git-enabled workbench with or without a Chat session.
Primary scenario: Open Changes and artifacts and select a staged or unstaged file. Read its patch beside Chat while the repository continues changing.
Examples: Clicking A then B keeps B selected even if A finishes later. An edit that leaves the same Git status updates the open local preview.
Counterexamples: A comparison between exact commits stays pinned to its chosen revisions. A pinned preview is not reused for a different file.
In scope: Local groups, one branch/commit dialog, reusable and pinnable preview, refresh and focused Windows proof.
Out of scope: STATED Changes are local on master. The accepted UX leaves Git operations read-only and keeps Files actions and session history available.
Constraints: OBSERVED The checkout already contains prior uncommitted changes. Preserve them, use current master as base, and keep scoped masked Git read limits and handles.
Success signals: Local rows appear immediately; the chooser closes during comparison; switching files or using Chat works during reads; the latest valid patch wins; local watch and manual refresh work without resetting unrelated view state.
Evidence: OBSERVED Native audit with a real test repository and the status, review and viewer code.
Assumptions: INFERRED The requested preview is independent of the Files preview, following the user's accepted Git-specific proposal.
Unknowns: Performance on large repositories will be checked with deferred-request assertions and the native test.
Decision-blocking questions: None.
Proposed behaviors: Implement the user-approved audit follow-up with a status-triggered local preview and explicit branch recalculation.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
| --- | --- | --- | --- |
| Direct review and one comparison dialog | REQ-UX-a60c458a | Local groups visible by default; compact comparison result; dialog for branch/commit switches | Component and native Windows tests |
| Local staged and unstaged | REQ-UX-8ef037df | Independent grouped rows reuse one Git preview | Both patch kinds on the same path |
| Nonblocking preview and comparison | REQ-REL-78538fb0 | Bounded concurrent preview reads and attempt guards; selection dialog closes before work | Deferred reads settle out of order; Chat and navigation remain usable |
| Manual and automatic refresh | REQ-FUNC-a5da3f15 | Reuse Git watcher; refresh local preview even on an equivalent status; recalculate branch choice via opaque handle | Watch without status change, manual refresh, and pinned commit result |

## Design

**Approach.** Lead with paged Unstaged and Staged groups. Compare opens one accessible dialog; the selected comparison closes it and loads a compact result beside the local groups. One refresh action covers the Git view.

**Interfaces and data.** Snapshot refresh and unchanged-watch notifications share the current status view/lease. Review rows and branch refs have opaque stable identities so an explicit branch refresh follows the same raw names without relying on Display-masked labels. Catalogue selection handles still name the pinned snapshot and are replaced on reload. Commit choices use bounded summaries and dates with masking.

**Files and test seams.** GitReview and the comparison dialog compose the status watcher and viewer context. Viewer attempts preserve scroll and focus on background updates, and keep only the latest pending preview selection. Main Git readers retain scoped process and output limits. Focused UI, watcher/service and native tests cover publication and use.

**Risks and open decisions.** Display or workbench changes still invalidate in-flight results. Local pins retain their last displayed patch unless manually refreshed or reopened. Exact committed comparisons are stable through auto-refresh. A removed branch/file produces a bounded empty or retry state.

**Requirement map.** REQ-UX-a60c458a and REQ-UX-8ef037df own panel and layout. REQ-REL-78538fb0 owns asynchronous selection. REQ-FUNC-a5da3f15 owns refresh and snapshot identity.

## Log

- 2026-12-17 frame: journal opened
- 2026-12-17 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-17 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-17 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-17 build: red: focused Git review Vitest exit 1; initial panel contains only three buttons, with no Unstaged list.
- 2026-12-17 build: green: six focused Vitest files passed, 79 tests exit 0. Production gates cover stale patch results, ownership and Display masking. Native test launched but could not index the PDF because the isolated build was one folder above the source-model resolution depth; retry uses the corrected root.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: Windows native: corrected isolated build root resolved the existing PDF/embedding fixture. npm run test:e2e -- --serial-only git-diff-tabs.spec.ts exit 0, one real Electron scenario passed including offline comparison, preview reuse, watched same-status patch updates, manual refresh and stale copied-workbench lease rejection. Release notes check and git diff --check exit 0.
- 2026-12-17 validate: Strict round 2 found unused old-mode translation keys and dynamic calls. Replaced with equivalent literal calls and removed obsolete keys in all four locales. check:i18n and git diff --check exit 0. Both reviewers reconfirmed.
- 2026-12-17 validate: Final proof: strict check exit 0 with lint, TypeScript, four locales and help passing; zero errors and advisory traceability/history warnings in the shared checkout. The renderer regression rerun after the i18n cleanup passed. The validator reused the native check for identical Git and preview behavior.
- 2026-12-17 validate: completed; next done (9 Done checklist item(s) left unticked)
- 2026-12-17 done: The user tested the Git workflow and authorized a scoped local master commit including the follow-up inline comparison.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-ade27900.md
changed: Simplified Git review and live preview
evidence: 79 focused tests, native Windows Git E2E and final strict checks passed
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-17)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-UX-a60c458a - Show Git changes directly with one comparison chooser
  - REQ-UX-8ef037df - Reach local file patches from the right Git review
  - REQ-REL-78538fb0 - Keep Git previews responsive and ignore superseded reads
  - REQ-FUNC-a5da3f15 - Refresh live Git review without disturbing pinned snapshots
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base e58f2df: 141 file(s) changed, 6186 line(s) added
- checks: errors=0 warnings=755 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
