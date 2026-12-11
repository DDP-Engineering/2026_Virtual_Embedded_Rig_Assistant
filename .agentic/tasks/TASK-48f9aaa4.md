# TASK-48f9aaa4 - Edit VERA terminal settings by scope and select session permissions

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-6920bbfe, REQ-FUNC-f8ec64a0, REQ-FUNC-35046443, REQ-FUNC-37c120c5, REQ-UX-5049afee, REQ-SEC-1dbfc91e, REQ-REL-d5d83d58
parent:
branch: master
base: 195508cda7036f26827a715c2cfcc952e9a3186a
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

STATED: Package 1 in 00_Planning/plan/terminal-settings.md and vera-terminal-commands.md. Engineers in a profile terminal need to inspect and change settings with the same persistence and validation as Desktop. The coordinator is authorized to commit locally on master by AGENTS.md.
OBSERVED: terminal-controls.ts has model and reasoning selectors. advanced-settings.ts already owns supported scopes, values, timing and inheritance.
INFERRED: Filter and select keyboard rows in /settings (workbench by default), change scope explicitly, show origin, timing and limits and clear an override. Check toolCallsPerTurn across profile, workbench and session including resume and reset. Reject unsupported scopes. Include defaults and /permissions with confirmations, leave explicit session choices intact on default change.
STATED: Targeted Windows and Linux tests only. Coordinator handles PTYs and Linux. Preserve automation. Layout picker, plugin configuration and provider changes outside scope. No blocking unknowns.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Browse effective settings in a profile terminal | REQ-UX-6920bbfe | Keyboard browser and typed host |
| Apply scoped advanced edits in the terminal | REQ-FUNC-f8ec64a0 | Scoped Desktop service |
| Reject invalid terminal settings | REQ-FUNC-35046443 | Scoped Desktop service |
| Change terminal defaults separately from active sessions | REQ-FUNC-37c120c5 | Scoped Desktop service |
| Choose session permission mode in the terminal | REQ-UX-5049afee | Keyboard browser and typed host |
| Require explicit terminal Bypass confirmation | REQ-SEC-1dbfc91e | Keyboard browser and typed host |
| Reject stale terminal setting changes | REQ-REL-d5d83d58 | Scoped Desktop service |


## Design

Approach and requirement map: the coverage table links the modal /settings editor and /permissions picker to the existing keyboard dispatcher. Preserve explicit non-profile behavior and pending decisions.
Interfaces and data: a strict settings projection returns only known Advanced values, model defaults and permission modes. Compare observed values on save and use narrow validated patches on the bound host. Confirmation reads scrubbed irreversible rules on demand.
Files and test seams: terminal-session.ts protocol, terminal-settings.ts in shared, Desktop main and CLI, profile-terminal.ts and terminal-controls.ts. Test with synthetic settings and keyboard inputs plus host round trips.
Risks and open decisions: avoid secret-bearing configuration, out-of-scope writes and stale state. Reuse normal Desktop validation and native storage. No schema migration.


## Log

- 2026-12-12 frame: journal opened
- 2026-12-12 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-12 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-12 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts exit 1 - missing settings and permissions commands and host calls (REQ-UX-6920bbfe, REQ-FUNC-f8ec64a0, REQ-FUNC-35046443, REQ-FUNC-37c120c5, REQ-UX-5049afee, REQ-SEC-1dbfc91e, REQ-REL-d5d83d58)
- 2026-12-12 build: Use optional workbench precondition within serialized config writes, because snapshot-only conflict checks can race queued Desktop edits.
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/apps/cli/src/terminal-preview.test.ts src/libraries/core/src/workbench/service.test.ts src/apps/cli/src/run-args.test.ts exit 0 Windows 96 passed 2 skipped (REQ-UX-6920bbfe, REQ-FUNC-f8ec64a0, REQ-FUNC-35046443, REQ-FUNC-37c120c5, REQ-UX-5049afee, REQ-SEC-1dbfc91e, REQ-REL-d5d83d58)
- 2026-12-12 build: Coordinator: Ubuntu 24.04 WSL2 22/22 terminal-controls, terminal-preview and both profile-terminal files plus three workbench config tests. Windows ConPTY and WSL2 PTY isolated Desktop profiles: 211 profile, 222 workbench, 233 session, 244 workbench, resume retained 233, reset inherited 244/211/200. Read-only persisted. Xvfb Desktop session.get confirmed and concurrent edit to 232 raised conflict with no overwrite. Zero provider requests.
- 2026-12-12 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-12 validate: final: python .agentic/aegis.py check --task TASK-48f9aaa4 --strict --run exit 0; lint, typecheck, i18n and help passed. check:release-notes and git diff --check passed separately. 707 advisory warnings include existing oversized pages, historical links, journal metadata, standard help/release locations and copy, wiring, barrel exports and tests outside primary affected_paths. Reviewed these paths with the linked focused tests. No full test suite per user.
- 2026-12-12 validate: Coordinator final native build: Windows and Ubuntu both passed model default save/reset, unchanged current model, Bypass cancellation at workbench and session and isolated workbench permission change. No provider requests.
- 2026-12-12 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-48f9aaa4.md
changed: Scoped terminal settings, permissions, host guards, tests and docs
evidence: Strict static checks passed, focused Windows and Ubuntu tests and interactive PTYs passed as logged.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-12)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-6920bbfe - Browse effective settings in a profile terminal
  - REQ-FUNC-f8ec64a0 - Apply scoped advanced edits in the terminal
  - REQ-FUNC-35046443 - Reject invalid terminal settings
  - REQ-FUNC-37c120c5 - Change terminal defaults separately from active sessions
  - REQ-UX-5049afee - Choose session permission mode in the terminal
  - REQ-SEC-1dbfc91e - Require explicit terminal Bypass confirmation
  - REQ-REL-d5d83d58 - Reject stale terminal setting changes
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 195508c: 34 file(s) changed, 1612 line(s) added
- checks: errors=0 warnings=707 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended

## Delivery report (2026-12-12)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-6920bbfe - Browse effective settings in a profile terminal
  - REQ-FUNC-f8ec64a0 - Apply scoped advanced edits in the terminal
  - REQ-FUNC-35046443 - Reject invalid terminal settings
  - REQ-FUNC-37c120c5 - Change terminal defaults separately from active sessions
  - REQ-UX-5049afee - Choose session permission mode in the terminal
  - REQ-SEC-1dbfc91e - Require explicit terminal Bypass confirmation
  - REQ-REL-d5d83d58 - Reject stale terminal setting changes
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 195508c: 34 file(s) changed, 1630 line(s) added
- checks: errors=0 warnings=707 notes=44
- checklist: 9/9 done
