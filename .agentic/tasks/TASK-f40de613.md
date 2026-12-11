# TASK-f40de613 - Add a configurable terminal status line with live usage

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-83fa3403, REQ-FUNC-6bcc22b5, REQ-REL-5a691b3a, REQ-UX-d99c0c74, REQ-DATA-20667a56
parent:
branch: master
base: 0296f560d0904667b399a8da855f053084dc3bed
opened: 2026-12-12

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

STATED: Package 1b in 00_Planning/vera-terminal-commands.md. Engineers need session state visible while composing in a shared-profile terminal. Show model, effective reasoning, context, mode and workbench as width permits. Support /statusline and /settings, preview and save, reorder, discard and restore per profile, workbench or session.
OBSERVED: terminal-preview.ts shows shortcut hints, a model heading and a separate decision panel. session-state.ts tracks request sizes, usage and mode. Desktop usage-meter.tsx distinguishes input budget and total context.
INFERRED: Keep the action panel independent, use local presentation settings only and avoid provider calls. For example, restore the session override to show the workbench layout. Do not write to workbench.yaml or reuse the last model's usage.
STATED: Targeted Windows and Linux tests only. Coordinator covers PTYs, Linux and local commit authorized by AGENTS.md on master. No release, no change to provider policy, compaction policy or headless behavior. No decision-blocking unknowns.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Keep terminal session state visible while composing | REQ-UX-83fa3403 | Adaptive rendering |
| Report current terminal usage without provider calls | REQ-FUNC-6bcc22b5 | Session projection |
| Invalidate obsolete terminal context measurements | REQ-REL-5a691b3a | Session projection |
| Preview and edit terminal status fields | REQ-UX-d99c0c74 | Keyboard editor |
| Save local terminal layouts by scope | REQ-DATA-20667a56 | Scoped layout projection |


## Design

OBSERVED: The profile owns settings via SettingsService.update and the authenticated terminal host owns the bound session. Desktop uses requestViewTokens before contextTokens and aggregates recorded turns plus standalone compaction. reasoningOptions prepares the provider, so inspection must use cached capabilities directly.
INFERRED: Map above. Project status through a narrow read-only call to the existing session, refresh on relevant events and use local state on paint. Validate explicit scoped layout edits and compare observed layouts before atomic settings writes. Limit the wire response to the active scopes and scrub labels. Preserve action and draft components. Reuse shared session usage and invalidate on model change during event folding. Test reducers, host and keyboard editor plus native PTYs.


## Log

- 2026-12-12 frame: journal opened
- 2026-12-12 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-12 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-12 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/libraries/shared/src/terminal-status.test.ts exit 1 - four failed, missing status projection, editor, pending and profile data (REQ-UX-83fa3403, REQ-FUNC-6bcc22b5, REQ-REL-5a691b3a, REQ-UX-d99c0c74, REQ-DATA-20667a56)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/libraries/shared/src/terminal-status.test.ts src/apps/cli/src/terminal-preview.test.ts src/libraries/shared/src/session-state.test.ts src/apps/cli/src/run-args.test.ts src/apps/cli/src/terminal-status.test.ts exit 0 - 53 Windows tests, including host and stale partial usage assertions (REQ-UX-83fa3403, REQ-FUNC-6bcc22b5, REQ-REL-5a691b3a, REQ-UX-d99c0c74, REQ-DATA-20667a56)
- 2026-12-12 build: Coordinator: Ubuntu 24.04 WSL2 52 tests passed before two final test edits. Windows ConPTY and Ubuntu PTYs 60/80/120 columns, 3 scopes, toggle, reorder, resume, restore, long suffix, unsupported reasoning, missing and estimated usage, stream resize, approval, draft and switch passed. Xvfb Desktop confirmed ~10%, ~11%, ~4% after compaction and unknown in terminal after switching. Display changes made zero provider requests.
- 2026-12-12 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-12 validate: Coordinator: reran changed Ubuntu tests src/apps/desktop/src/main/profile-terminal.test.ts and src/libraries/shared/src/terminal-status.test.ts, 9/9 passed. Windows npm run check:release-notes exit 0 after shortening French copy.
- 2026-12-12 validate: returned to build - Preserve context invalidation when a previous standalone compaction completes after a model switch.
- 2026-12-12 build: red: npx vitest run src/libraries/shared/src/terminal-status.test.ts exit 1 - previous model compaction claimed current context on completion (REQ-REL-5a691b3a).
- 2026-12-12 build: green: npx vitest run src/libraries/shared/src/terminal-status.test.ts src/libraries/shared/src/session-state.test.ts src/apps/desktop/src/main/profile-terminal.test.ts exit 0 - 30 passed, superseded compaction never reclaims current context in live or replay projections (REQ-REL-5a691b3a).
- 2026-12-12 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-12 validate: Coordinator: Ubuntu 24.04 WSL2 terminal-status.test.ts and session-state.test.ts 23/23 passed with the compaction race fix.
- 2026-12-12 validate: final: python .agentic/aegis.py check --task TASK-f40de613 --strict --run exit 0. lint, typecheck, i18n, help passed. No errors. Remaining warnings cover existing repository records and paths, required release notes/help/changelog outside generic globs and colocated tests linked under linked_tests rather than affected_paths. User requested focused tests only.
- 2026-12-12 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-f40de613.md
changed: Adaptive terminal footer, local scoped layouts, status details, usage projection, docs and tests
evidence: python .agentic/aegis.py check --task TASK-f40de613 --strict --run exit 0. Targeted Windows and Linux tests and native PTYs passed as logged.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-12)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-83fa3403 - Keep terminal session state visible while composing
  - REQ-FUNC-6bcc22b5 - Report current terminal usage without provider calls
  - REQ-REL-5a691b3a - Invalidate obsolete terminal context measurements
  - REQ-UX-d99c0c74 - Preview and edit terminal status fields
  - REQ-DATA-20667a56 - Save local terminal layouts by scope
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 0296f56: 38 file(s) changed, 1209 line(s) added
- checks: errors=0 warnings=707 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
