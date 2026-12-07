# TASK-1f0137dd - Read Git status in worktrees with per-worktree configuration

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-238c4375, REQ-FUNC-1883b36f, REQ-SEC-1b68aa62, REQ-SEC-b24a8722, REQ-REL-92f883f5
parent:
branch: ddp/help-tab
base: 63e88362ec515789eebfbef55daebc2f2a2409d7
opened: 2026-12-07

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

Problem: OBSERVED the Git status reader rejects every extensions.* key, including worktreeConfig, before returning changes (repository.ts and status.ts).
Desired outcome: STATED show Git changes for linked worktrees with extensions.worktreeConfig=true in VERA 0.8.0.
Actors: Desktop Files and the bounded local Git reader.
Primary scenario: STATED ai-sdlc-greenfield is a linked Windows worktree that uses shared metadata with extensions.worktreeConfig=true.
Examples: A changed tracked file in a linked worktree appears in Files, with separate staged and unstaged status.
Counterexamples: A configuration with includes, filters or an unsupported layout still reports unsupported.
In scope: Git status and its existing shared repository preparation for read-only Git views, including safe per-worktree config and changes to its file.
Out of scope: Repository configuration writes, new metadata formats, releases and remote publication.
Constraints: STATED implement on ddp/help-tab, keep VERA 0.8.0 local. OBSERVED REQ-SEC-1b68aa62 and REQ-SEC-b24a8722 require bounded read-only isolation and workbench confinement.
Success signals: Local Windows Git fixtures reflect linked-worktree changes and safe overrides, preserve input metadata, and still reject unsupported config.
Evidence: User-provided git rev-parse and config results, repository.ts, watch.ts, safe-status.test.ts and the Git worktree configuration documentation.
Assumptions: INFERRED enabled worktrees can have an optional per-worktree file, so safe settings in it should take precedence as Git documents.
Unknowns: The other computer's config.worktree contents were not supplied. Its repository is represented by local fixtures.
Decision-blocking questions: None.
Proposed behaviors: None.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
| --- | --- | --- | --- |
| Read changes with per-worktree config enabled, with optional local overrides. | REQ-FUNC-238c4375 | Project the shared and per-worktree options through the safe config reader. | Real linked worktree fixtures with and without a local override. |
| Keep reporting scoped staged and unstaged paths. | REQ-FUNC-1883b36f | Use the same Git status path after repository preparation. | Compare linked and main worktree state. |
| Keep repository-controlled command execution, transports and writes disabled. | REQ-SEC-1b68aa62 | Parse each bounded config through the existing no-includes reader and project the same allowlist. | Unsupported config fixture and unchanged worktree metadata. |
| Keep Git status confined to verified workbench paths. | REQ-SEC-b24a8722 | Preserve repository discovery, verification and path admission. | Existing linked, scoped and submodule fixtures. |
| Refresh when supported per-worktree configuration changes. | REQ-REL-92f883f5 | Watch config.worktree in the verified metadata directory. | Extend the linked worktree fixture with a config change. |


## Design

**Approach.** Consume the shared worktreeConfig flag before projecting Git config, and read bounded local config only for enabled worktrees (REQ-FUNC-238c4375).
**Interfaces and data.** The same status IPC and watcher apply. Parse both config files in the existing isolated Git config reader and project the allowlisted options in shared-then-local order.
**Files and test seams.** Change repository.ts and watch.ts. Extend safe-status.test.ts to exercise the existing real Git reader.
**Risks and open decisions.** Keep general extension rejection, existing metadata confinement, local sparse-checkout rejection and no-includes parsing. Keep all source Git configuration and indexes read-only.
**Requirement map.** REQ-SEC-1b68aa62 protects configuration reads, REQ-SEC-b24a8722 protects scoping, REQ-FUNC-1883b36f covers unchanged status formatting, and REQ-REL-92f883f5 applies to watching config.worktree.


## Log

- 2026-12-07 frame: journal opened
- 2026-12-07 frame: completed; next specify
- 2026-12-07 specify: completed; next design
- 2026-12-07 design: completed; next build
- 2026-12-07 build: red: focused Vitest worktreeConfig cases exit 1 because both linked worktrees report unsupported (REQ-FUNC-238c4375)
- 2026-12-07 build: DEVIATION build: recorded the fix directly in the pending 0.8.0 release notes and changelog because this branch has already stamped that unpublished version
- 2026-12-07 build: green: focused Vitest safe-status exit 0 with 19 tests. The immediately preceding four-suite run also passed all 24 diff, history and service tests. The status fixture checks the safe override in the isolated Git config after Windows Git confirmed CRLF-only status was not a reliable oracle.
- 2026-12-07 build: completed; next validate
- 2026-12-07 validate: final: python .agentic/aegis.py check --task TASK-1f0137dd --strict --run exit 0. Lint, typecheck, i18n and help passed. No errors. Existing repository warnings remain. The scoped uncovered-source warning classifies safe-status.test.ts under the desktop source prefix, although the fixture is linked in the new requirement and passed.
- 2026-12-07 validate: completed; next done
- 2026-12-07 done: The user explicitly authorized a local commit and a push of ddp/help-tab to origin.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-1f0137dd.md
changed: VERA 0.8.0 reads Git changes for enabled per-worktree configuration
evidence: Strict AEGIS check exit 0. Git tests: 43 passed. Release notes check passed.
issues: Existing repository warnings and a source-glob warning for the linked regression test.
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-07)

- stage: validate; type: fix; branch: ddp/help-tab
- requirements:
  - REQ-FUNC-238c4375 - Read Git changes with per-worktree configuration
  - REQ-FUNC-1883b36f - Report scoped branch and path status
  - REQ-SEC-1b68aa62 - Isolate unattended Git execution
  - REQ-SEC-b24a8722 - Limit Git status to active workbench paths
  - REQ-REL-92f883f5 - Refresh only the current Files Git view
- deviations: 1 recorded
  - build: recorded the fix directly in the pending 0.8.0 release notes and changelog because this branch has already stamped that unpublished version
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 63e8836: 8 file(s) changed, 202 line(s) added
- checks: errors=0 warnings=702 notes=44
- checklist: 9/9 done
