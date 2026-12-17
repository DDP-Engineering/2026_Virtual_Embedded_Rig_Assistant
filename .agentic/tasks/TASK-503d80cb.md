# TASK-503d80cb - Distinguish local Git changes and inline comparisons

stage: done
type: change
interaction: autopilot
requirements: REQ-UX-a60c458a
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

Problem: STATED: A comparison opens a popup and its result is hard to distinguish from the default Git diff.
Desired outcome: STATED: Configure a comparison without a popup and clearly distinguish its result from the default changes.
Actors: A desktop user reviewing Git changes.
Primary scenario: Open Changes and artifacts, compare two refs, select a file, and return to local changes.
Examples: OBSERVED: The screenshot shows the branch comparison dialog overlaying the workbench.
Counterexamples: A pinned diff is a document explicitly kept by the user.
In scope: Inline comparison, visible active mode, comparison result labels, and switching previews.
Out of scope: Git comparison algorithms and persisted settings, which the request leaves in place.
Constraints: Local master using AEGIS. Existing background requests, refresh, and Display masking apply.
Success signals: Local changes open by default. Switching mode is visible. Compare configuration and results occupy the right panel while Chat remains available.
Evidence: User screenshot, React Git review and chooser, and prior local and comparison preview tests.
Assumptions: INFERRED: Keep the last applied comparison for the duration of a panel visit.
Unknowns: No user preference for styling beyond making the two modes distinguishable.
Decision-blocking questions: None.
Proposed behaviors: Two explicit modes with the comparison form and its result in the same inline position.

## Requirement coverage

| Behavior | Requirement | Design | Evidence |
| --- | --- | --- | --- |
| Enter the panel in Local changes, switch to a labeled inline branch or commit comparison, and return to the local list | REQ-UX-a60c458a | Panel-scoped mode, inline form, selected result summary | Renderer and native Git review tests |

## Design

**Approach:** REQ-UX-a60c458a uses two labeled, mutually exclusive modes. Compare shows the inline form, then shows the resulting branch or commit range with an edit action.

**Interfaces and data:** Keep the existing Git reads and comparison selection handles. The panel owns the active mode and last applied comparison. Returning to local changes closes an active comparison preview while leaving pinned documents available.

**Files and test seams:** Git review, inline Git comparison form, localized labels, and panel styles. Extend the renderer and native scenarios through both modes and failure recovery.

**Risks and open decisions:** An asynchronous comparison must not focus Chat or reopen an incompatible preview. Existing generation, lease and masking boundaries still apply.

**Requirement map:** REQ-UX-a60c458a maps to mode controls, inline form and labeled result.

Diagrams: [diagram_TASK-503d80cb.md](diagram_TASK-503d80cb.md)

## Log

- 2026-12-17 frame: journal opened
- 2026-12-17 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-17 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-17 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-17 build: red: focused git-review.test.ts exit 1 - previous panel has no selected Local changes mode (REQ-UX-a60c458a)
- 2026-12-17 build: Build check: Biome passed on edited sources. AEGIS check reported zero errors and advisory legacy requirement links and context size warnings.
- 2026-12-17 build: Green increment: focused git-review.test.ts exit 0. First native smoke reached both modes and exposed a test assumption about the default Chat selection after closing a comparison; the oracle now checks removal of the comparison tab.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: Independent specification and quality reviewers approved the inline modes, focus restoration, mode-scoped preview behavior, and test coverage.
- 2026-12-17 validate: Windows native Git spec passed after verifying removal of the comparison tab. Final focused renderer and document tab tests passed 53/53. Localization, help and release-note checks passed.
- 2026-12-17 validate: final: check --task TASK-503d80cb --strict --run exit 0. Static checks passed. Remaining advisory findings concern repository-wide legacy paths, oversized context pages and coverage of the shared uncommitted candidate; none blocks the verified Git panel. Focused renderer 53/53 and native Windows 1/1 passed.
- 2026-12-17 validate: completed; next done
- 2026-12-17 done: The user tested the inline workflow and authorized committing it with the Git review implementation on local master.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-503d80cb.md
changed: 1 revised
evidence: Strict AEGIS exit 0; focused renderer 53/53; native Windows 1/1; both independent reviews approved
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-17)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-UX-a60c458a - Distinguish local Git changes from inline comparisons
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base e58f2df: 143 file(s) changed, 6442 line(s) added
- checks: errors=0 warnings=761 notes=44
- checklist: 9/9 done
