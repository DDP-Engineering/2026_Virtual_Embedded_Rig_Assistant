# TASK-cf89003d - Manage workbench capabilities from the VERA terminal

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-7616789d, REQ-FUNC-d2fc0f7c, REQ-FUNC-c2f1bd6c, REQ-SEC-b7c62a01, REQ-REL-c2f882f0
parent:
branch: master
base: 17c666319de019450372e546ee1c4594b74e50fd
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

STATED: Package 2 from 00_Planning/plan/terminal-settings.md and vera-terminal-commands.md. An engineer wants to enable a plugin in workbench A, inspect tools, load its skill, and disable it again while workbench B remains unchanged.
OBSERVED: profile-terminal.ts and terminal-controls.ts list capabilities only. The existing Desktop profile owner binds the open workbench and session.
INFERRED: Add eligible choices, origins, reasons, explicit skill reads and keyboard actions at that boundary. Keep trust, masking, permission and scope rules. Setup and installation belong to package 3.
STATED: AGENTS.md authorizes the coordinator's local commits on master. Targeted Windows and Linux tests, no full suite. Coordinator owns native fixture acceptance with Desktop and Linux. No unresolved scope decisions.

## Requirement coverage

| Behavior | Requirement | Test seam |
|---|---|---|
| Browse terminal capability catalogs | REQ-UX-7616789d | CLI keyboard and Desktop host |
| Toggle terminal workbench capabilities | REQ-FUNC-d2fc0f7c | CLI keyboard and Desktop host |
| View a skill explicitly in the terminal | REQ-FUNC-c2f1bd6c | CLI keyboard and Desktop host |
| Reject unavailable terminal capability writes | REQ-SEC-b7c62a01 | CLI keyboard and Desktop host |
| Reject stale terminal capability edits | REQ-REL-c2f882f0 | CLI keyboard and Desktop host |

## Design

### Approach
OBSERVED: terminalControl and BoundSession already route authenticated operations. Add openCapabilities and terminalCapabilities on that channel and extend terminalCallSchema. The catalog is searchable with a second view for actions.
### Interfaces and data
INFERRED: expose sanitized selection metadata in the terminal. Use WorkbenchService with guarded plugin and skill toggles, the existing configuration write queue for tools and SessionsHost for runtime availability.
### Files and test seams
INFERRED: exercise the command panel via terminal-controls.test.ts and bound service via profile-terminal.test.ts. Desktop index wires plugin statuses and settings metadata.
### Risks and open decisions
STATED: preserve plugin trust, active workbench identity and secret handling. Avoid automatic content reads for display. No new persistence format or open decisions.
### Requirement map
- REQ-UX-7616789d selects a filterable list and action view.
- REQ-FUNC-d2fc0f7c binds writes to the acquired workbench.
- REQ-FUNC-c2f1bd6c confines reads to an explicit selected skill.
- REQ-SEC-b7c62a01 checks catalog membership and plugin eligibility.
- REQ-REL-c2f882f0 checks stale selections before write.

## Log

- 2026-12-12 frame: journal opened
- 2026-12-12 frame: completed; next specify
- 2026-12-12 specify: completed; next design
- 2026-12-12 design: completed; next build
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts exit 1, missing capability picker and scoped operations (REQ-UX-7616789d, REQ-FUNC-d2fc0f7c, REQ-FUNC-c2f1bd6c, REQ-SEC-b7c62a01, REQ-REL-c2f882f0)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/apps/cli/src/terminal-preview.test.ts src/apps/cli/src/run-args.test.ts src/apps/desktop/src/main/sessions.test.ts exit 0, 41 passed Windows and Ubuntu (REQ-UX-7616789d, REQ-FUNC-d2fc0f7c, REQ-FUNC-c2f1bd6c, REQ-SEC-b7c62a01, REQ-REL-c2f882f0)
- 2026-12-12 build: red: npx vitest run src/apps/desktop/src/main/sessions.test.ts -t distinguishes exit 1, missing browser availability reason (REQ-UX-7616789d)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/apps/cli/src/terminal-preview.test.ts src/apps/cli/src/run-args.test.ts src/apps/desktop/src/main/sessions.test.ts exit 0 Windows 42 passed. Ubuntu sessions.test.ts and profile-terminal.test.ts 20 passed per coordinator (REQ-UX-7616789d). npm run check:release-notes exit 0.
- 2026-12-12 build: Coordinator native PTYs on Windows and Ubuntu 24.04 WSL2: filter lists, disable and enable grep and echo-guide, enable echo-tools, show skill and complete a real synthetic provider turn using discover_tools, load_skill echo-guide and run_program echo version. Desktop plugins.list confirmed A enabled, B unaffected even while B in foreground. After disabling A both skill and program unavailable on next turn. No provider requests for inspection.
- 2026-12-12 build: green: npx vitest run src/apps/desktop/src/main/profile-terminal.test.ts exit 0 Windows 9 passed including additional program and configuration state test.
- 2026-12-12 build: completed; next validate
- 2026-12-12 validate: Both reviewers: disabled provider of apply_candidate can shadow the active provider in a read-only session. Keep core tool identity authoritative and test both cases. Coordinator latest Ubuntu profile-terminal.test.ts 9/9 passed.
- 2026-12-12 validate: returned to build - Preserve core and active-provider ownership for shared names and add focused tests
- 2026-12-12 build: red: npx vitest run src/apps/desktop/src/main/profile-terminal.test.ts -t core exit 1 incorrect apply_candidate owner (REQ-UX-7616789d)
- 2026-12-12 build: green: npx vitest run src/apps/desktop/src/main/profile-terminal.test.ts exit 0 Windows 10 passed with overlapping plugin and reserved name assertions (REQ-UX-7616789d)
- 2026-12-12 build: completed; next validate
- 2026-12-12 validate: Coordinator Ubuntu 24.04 WSL2 profile-terminal.test.ts 10/10 passed with provider ownership correction.
- 2026-12-12 validate: final: python .agentic/aegis.py check --task TASK-cf89003d --strict --run exit 0. Lint, typecheck, i18n and help. 0 errors, 705 advisory warnings include existing journal/link warnings, docs layout and test or barrel classifications. Reviewed test links, shared exports and required docs.
- 2026-12-12 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-cf89003d.md
changed: Workbench capability commands, scoped host, tests and docs
evidence: python .agentic/aegis.py check --task TASK-cf89003d --strict --run exit 0, targeted Windows/Ubuntu and native PTYs passed as logged
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-12)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-7616789d - Browse terminal capability catalogs
  - REQ-FUNC-d2fc0f7c - Toggle terminal workbench capabilities
  - REQ-FUNC-c2f1bd6c - View a skill explicitly in the terminal
  - REQ-SEC-b7c62a01 - Reject unavailable terminal capability writes
  - REQ-REL-c2f882f0 - Reject stale terminal capability edits
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 17c6663: 32 file(s) changed, 1286 line(s) added
- checks: errors=0 warnings=705 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended

## Delivery report (2026-12-12)

- stage: done; type: feature; branch: master
- requirements:
  - REQ-UX-7616789d - Browse terminal capability catalogs
  - REQ-FUNC-d2fc0f7c - Toggle terminal workbench capabilities
  - REQ-FUNC-c2f1bd6c - View a skill explicitly in the terminal
  - REQ-SEC-b7c62a01 - Reject unavailable terminal capability writes
  - REQ-REL-c2f882f0 - Reject stale terminal capability edits
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 17c6663: 32 file(s) changed, 1302 line(s) added
- checks: errors=0 warnings=705 notes=44
- checklist: 9/9 done
