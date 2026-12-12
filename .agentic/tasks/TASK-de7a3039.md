# TASK-de7a3039 - Inspect context, compact history and export local terminal sessions

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-eeaf29bd, REQ-FUNC-70479d66, REQ-UX-425cac9a, REQ-FUNC-4b814e81, REQ-REL-f5f9d89b, REQ-REL-8ea67277, REQ-UX-d753afa4, REQ-SEC-6ae68b15, REQ-SEC-f894fc2d
parent:
branch: master
base: 79bcce9ebcc05326ebcde397380ef17313db51f4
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

Problem: OBSERVED terminal-controls.ts has /status but no direct /context, /compact or /export.
Desired outcome: STATED command plan package 5 lets terminal users inspect usage, compact and export the bound session.
Actors: STATED engineers using VERA with the shared Desktop profile.
Primary scenario: STATED inspect context, compact an eligible conversation, continue and save a masked local transcript.
Examples: OBSERVED core/src/sessions/compaction-advanced.test.ts uses two short turns and recentTailTokens 0.
Counterexamples: OBSERVED core/src/agent/compaction.ts reports unavailable without a fitting prefix. Do not claim a provider failure.
In scope: STATED command catalog and package 5 acceptance, en/ro/de/fr, typed host actions and focused terminal checks.
Out of scope: STATED user defers full suites and delivery qualification. Keep compaction policy and storage unchanged.
Constraints: STATED AGENTS.md uses shared master. Coordinator is authorized for the local commit after validation. No publication.
Success signals: STATED report the actual reason, continue with summary and export with Desktop masking on Windows and Ubuntu.
Evidence: OBSERVED session-export.ts validates and scrubs Desktop archives. Service.compactNow() owns idle admission.
Assumptions: INFERRED the existing status display, compact action and native export contracts supply the projections.
Unknowns: UNKNOWN real provider outcomes. Tests use synthetic data.
Decision-blocking questions: None.
Proposed behaviors: INFERRED use explicit terminal confirmation and destination following package 3 and Desktop. Keep existing files intact.

## Requirement coverage

| Behavior | Requirement |
|---|---|
| Summarize history on demand | REQ-FUNC-eeaf29bd |
| Reuse complete session archives | REQ-FUNC-70479d66 |
| Inspect bound session context in the terminal | REQ-UX-425cac9a |
| Confirm compaction of the current terminal session | REQ-FUNC-4b814e81 |
| Explain unavailable manual compaction | REQ-REL-f5f9d89b |
| Explain refusal of a busy or unavailable terminal action | REQ-REL-8ea67277 |
| Confirm a local terminal export | REQ-UX-d753afa4 |
| Bind terminal exports to the reviewed masking choice | REQ-SEC-6ae68b15 |
| Protect existing files and application data during terminal export | REQ-SEC-f894fc2d |


## Design

### Approach

OBSERVED statusDetails projects measured budgets and unknowns. INFERRED add a terminal-context panel and reuse that projection.
OBSERVED core/src/agent/compaction.ts already distinguishes rejected request and missing candidate. INFERRED pass a reason callback on the manual path so ordinary events, thresholds, timeouts and policy do not change.
OBSERVED session-export.ts owns Desktop masking. INFERRED reuse exportSession behind a terminal-export port with an exclusive write.

### Interfaces and data

Add compact, exportOptions and export calls on the bound host. Confirmation is local. Show a reason only from the compactor and report unclassified outcomes without guessing.
Compare expected and live masking before writing. Use only a new local file outside .vera and profile storage. Reuse existing JSON and Markdown archives.

### Files and test seams

terminal-controls and terminal-context exercise keyboard actions against a fake control. profile-terminal tests the scoped protocol.
compaction-settings exercises the core branch. compaction-advanced covers service forwarding. profile-terminal tests terminal-export with real temporary destinations.

### Risks and open decisions

A summary cannot hold the host queue. Admit synchronously then await the outcome outside it.
Never forward archive bytes to the model. Preserve paths with spaces, refuse existing targets and block alias traversal.
No format changes or new provider requests on inspection.

### Requirement map

REQ-FUNC-eeaf29bd uses existing compactNow. REQ-FUNC-70479d66 reuses existing archive formats.
REQ-UX-425cac9a — Inspect bound session context in the terminal.
REQ-FUNC-4b814e81 — Confirm compaction of the current terminal session.
REQ-REL-f5f9d89b — Explain unavailable manual compaction.
REQ-REL-8ea67277 — Explain refusal of a busy or unavailable terminal action.
REQ-UX-d753afa4 — Confirm a local terminal export.
REQ-SEC-6ae68b15 — Bind terminal exports to the reviewed masking choice.
REQ-SEC-f894fc2d — Protect existing files and application data during terminal export.

Diagrams: [diagram_TASK-de7a3039.md](diagram_TASK-de7a3039.md)


## Log

- 2026-12-12 frame: journal opened
- 2026-12-12 frame: completed; next specify
- 2026-12-12 specify: completed; next design
- 2026-12-12 design: completed; next build
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/libraries/core/src/agent/compaction-settings.test.ts src/libraries/core/src/sessions/compaction-advanced.test.ts exit 1 - seven missing context, reason, confirmation and export operations (REQ-UX-425cac9a, REQ-FUNC-4b814e81, REQ-REL-f5f9d89b, REQ-REL-8ea67277, REQ-UX-d753afa4, REQ-SEC-6ae68b15, REQ-SEC-f894fc2d)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/libraries/core/src/agent/compaction-settings.test.ts src/libraries/core/src/sessions/compaction-advanced.test.ts src/apps/cli/src/terminal-preview.test.ts src/apps/cli/src/run-args.test.ts src/apps/desktop/src/main/session-export.test.ts exit 0 - 91 Windows tests passed (REQ-UX-425cac9a, REQ-FUNC-4b814e81, REQ-REL-f5f9d89b, REQ-REL-8ea67277, REQ-UX-d753afa4, REQ-SEC-6ae68b15, REQ-SEC-f894fc2d)
- 2026-12-12 build: Coordinator Ubuntu 24.04 WSL2 91/91 targeted tests in the same seven files passed. Windows ConPTY and Ubuntu PTY passed /context, empty /compact reason and cancel without provider calls, eligible manual summary used by next request, Desktop confirmed 3 turns. Cancel export wrote nothing. Local JSON and Markdown paths with spaces, registered marker redacted, .vera and overwrite refused.
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/libraries/core/src/agent/compaction-settings.test.ts exit 0 - 51 Windows tests including missing model and unrelated lookup error distinction. npm run check:release-notes exit 0.
- 2026-12-12 build: Ubuntu targeted 51/51 changed-area rerun passed. Evolution matches design. check --task TASK-de7a3039 exit 0 with no errors and 705 advisory warnings across the repository, no new requirement or journal warnings. Release gates deferred by explicit user request.
- 2026-12-12 build: completed; next validate
- 2026-12-12 validate: Independent reviewers approved candidate against 79bcce9e. Export uses link publication on supporting filesystems and refuses unsupported destinations. npm run typecheck exit 0. No environment changes.
- 2026-12-12 validate: final: python .agentic/aegis.py check --task TASK-de7a3039 --strict --run exit 0. Lint, typecheck, i18n and help passed. No errors. 705 repository warnings are advisory, including legacy journal metadata, page sizes, required help and release files outside source globs and colocated tests linked via linked_tests rather than production affected_paths. git diff --check exit 0.
- 2026-12-12 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-de7a3039.md
changed: Context display, manual compact reason and local Desktop export, docs and tests
evidence: python .agentic/aegis.py check --task TASK-de7a3039 --strict --run exit 0. Focused Windows and Ubuntu 91/91 plus 51/51 affected rerun, both native PTYs passed.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-12)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-eeaf29bd - Compact a session on demand
  - REQ-FUNC-70479d66 - Export complete session history
  - REQ-UX-425cac9a - Inspect bound session context in the terminal
  - REQ-FUNC-4b814e81 - Confirm compaction of the current terminal session
  - REQ-REL-f5f9d89b - Explain unavailable manual compaction
  - REQ-REL-8ea67277 - Explain refusal of a busy or unavailable terminal action
  - REQ-UX-d753afa4 - Confirm a local terminal export
  - REQ-SEC-6ae68b15 - Bind terminal exports to the reviewed masking choice
  - REQ-SEC-f894fc2d - Protect existing files and application data during terminal export
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 79bcce9: 41 file(s) changed, 974 line(s) added
- checks: errors=0 warnings=705 notes=44
- checklist: 9/9 done
