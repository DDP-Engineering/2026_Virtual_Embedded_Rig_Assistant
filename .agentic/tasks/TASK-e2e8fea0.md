# TASK-e2e8fea0 - Suggest terminal slash commands as the operator types

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-353ec584
parent:
branch: master
base: 48ef904f5a4bcc225d2061243c1382b173632fca
opened: 2026-12-11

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

STATED: The operator wants suggestions immediately after typing "/" and filtering while typing the command name. The package specifies keyboard selection, Tab completion, Enter to invoke and Escape to dismiss.
OBSERVED: terminal-controls.ts defines the session commands. The existing composer submits those commands locally. The approval and question editor has separate decision syntax.
INFERRED: Use one command catalog for suggestions and dispatch. Only a single command name at the start of the session draft qualifies. A prompt containing a slash or command arguments keeps its existing behavior.
Example: /re offers /reasoning; approving a request or answering a question never runs a conversation command.
Success: Inspect the list, filter and choose a command with the keyboard while preserving the original draft on dismissal. Verify normal message submission and decision handling.
Constraints: Work on master. The coordinator is authorized by the user to commit the validated package. No remote publication. The coordinator verifies Windows and Ubuntu terminals.
Unknowns: No decision-blocking questions.

## Requirement coverage

- REQ-UX-353ec584 covers listing current commands by prefix and completing or invoking the selected command. Verify the list and local dispatch in the interactive editor.


## Design

OBSERVED: The pi-tui Editor supports AutocompleteProvider and handles list navigation, Tab, Enter for slash names and dismissal. Attach a prefix-only provider to the conversation editor and reuse the command catalog used by dispatch. Bind suggestions to the complete current draft and its cursor so filenames, command arguments, multiple lines and the decision editor never supply command candidates.


## Log

- 2026-12-11 frame: journal opened
- 2026-12-11 frame: completed; next specify - Framed authorized interactive command suggestions
- 2026-12-11 specify: completed; next design - Specified command prefix suggestions
- 2026-12-11 design: completed; next build - Use the existing editor completion API and local command catalog
- 2026-12-11 build: red: terminal-preview.test.ts -t lists slash commands exit 1, typing / showed no model command (REQ-UX-353ec584)
- 2026-12-11 build: green: terminal-controls and terminal-preview Vitest files exit 0, 12 tests; release notes validator exit 0
- 2026-12-11 build: completed; next validate - Implemented and verified scoped slash completion
- 2026-12-11 validate: Independent specification and implementation reviewers approved the complete product candidate. The existing project and environment descriptions remain accurate; the component guide documents slash completion.
- 2026-12-11 validate: Strict final check --strict --run exit 0: lint, TypeScript, four-language catalogs and help passed. No errors. The 704 advisory warnings concern repository inventory, paths and traceability.
- 2026-12-11 validate: Coordinator packaged PTY: Ubuntu 24.04 WSL2 slash-KEj9zm passed. Windows slash-0QN0El exercised live list, prefix filtering, Escape, arrows, Tab and Enter successfully; later model selection synchronization is independently tracked by the coordinator.
- 2026-12-11 validate: completed; next done - Scoped slash suggestions verified and reviewed

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-e2e8fea0.md
changed:
evidence: 12 focused CLI tests, 17 boundary checks, localized release note checks and strict static gate passed. Windows and Ubuntu PTYs exercised slash navigation.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-11)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-353ec584 - Discover and complete session commands by prefix
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 48ef904: 17 file(s) changed, 393 line(s) added
- checks: errors=0 warnings=704 notes=44
- checklist: 9/9 done
