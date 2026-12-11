# TASK-f4a3da0e - Interactive workbench terminal session controls

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-0a6950b0, REQ-UX-44918619, REQ-FUNC-1576f0a4
parent:
branch: master
base: e046a786c9feed844784867d39484baabe992b90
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
STATED: An engineer expects the keyboard session in a workbench to expose the same provider choices, tools, skills, plugins and manual decisions as Desktop. One terminal is one conversation.
OBSERVED: The shared profile host already handles model, reasoning, capabilities and decisions. terminal-preview.ts currently only exposes message input and turn cancellation. Redirected automation enters headless.ts.
INFERRED: Render host data through keyboard commands and submit decisions to the scoped session using its typed identity. Keep the next draft independent of decisions.
Examples: select an enabled model or choose a question answer without leaving the conversation. A redirected invocation keeps its automation contract.
Constraints: Work directly on master per the user. The coordinator makes the single authorized local commit after validation; no remote publication. Windows and Ubuntu verification by coordinator.
Success signals: Local commands do not become model messages, manual approvals require an explicit choice, model-specific reasoning and tools are inspectable, and a bare terminal in a workbench enters a session.
Unknowns: No decision-blocking questions. First-run workbench creation and release packaging belong to later packages.

## Requirement coverage

- REQ-UX-0a6950b0 — Use the terminal to select a model, set its reasoning and inspect capabilities; verify the host calls and that no slash command was sent as a prompt.
- REQ-UX-44918619 — Present and settle an identified request; check the submitted identity and confirmation and preserve the composer draft across focus changes.
- REQ-FUNC-1576f0a4 — Start from a subdirectory and observe the selected workbench; outside a workbench inspect the launch instruction and verify redirected usage.


## Design

Approach: Keep terminal commands local. Each selector queries the same typed Desktop host used by the session. Tool activity comes from the projected event stream. (REQ-UX-0a6950b0)
Interfaces and data: A decision editor has separate focus and text from the composer. Activation binds the current request ID, checks the host snapshot on submit, and preserves any draft. (REQ-UX-44918619)
Files and test seams: Terminal controls and decisions integrate with terminal-preview.ts. Fake terminal input in terminal-preview.test.ts and native PTYs exercise the public keys. index.ts dispatches a bare interactive terminal through terminal-command.ts and the Windows console helper. (REQ-FUNC-1576f0a4)
Risks: Decisions may expire or resolve in Desktop; restore focus immediately on matching settlement. Scrub displayed control sequences in host fields. Maintain the existing redirected entry point.


## Log

- 2026-12-11 frame: journal opened
- 2026-12-11 frame: completed; next specify - Interactive controls and scope accepted in shared profile batch
- 2026-12-11 specify: completed; next design - Requirements cover keyboard controls, scoped requests and workbench entry
- 2026-12-11 design: completed; next build - Scoped UI drives the existing shared session host
- 2026-12-11 build: red: terminal-preview local model selection exit 1, no scoped model request (REQ-UX-0a6950b0).
- 2026-12-11 build: red: terminal-preview answers a question exit 1, F2 did not route the identified answer (REQ-UX-44918619).
- 2026-12-11 build: red: terminal-command workbench ancestor exit 1, missing nearest workbench discovery (REQ-FUNC-1576f0a4).
- 2026-12-11 build: green: focused Vitest run in seven CLI and Desktop control, decision, prompt and session suites exit 0 (36 tests; all three requirements).
- 2026-12-11 build: completed; next validate - Implemented controls and focused regression tests (6 Done checklist item(s) left unticked)
- 2026-12-11 validate: Review fixes: literal numeric or reserved answers, visible recommendation and automatic deadline, preserve decision focus across late catalog replies. Regression tests passed with the complete candidate.
- 2026-12-11 validate: Windows and Ubuntu 24.04 WSL2 PTYs: shared profile /model and /reasoning verified on provider payload, discover_tools plus user and plugin skills, ask_user answer via F2, denied and approved write verified on disk, bare portable launch from a subfolder and guidance outside the workbench. Coordinator evidence Windows controls-CbyyXC, bare-X2cSLK; Linux controls-Ii0baK, bare-6cRYy9. Release-note check and 17 boundary tests passed.
- 2026-12-11 validate: Strict typecheck found the delayed-catalog test fixture used an ES2024 helper. Replaced that test-only helper with the supported Promise constructor; production behavior and assertions are identical.
- 2026-12-11 validate: Final packaged coexistence: Desktop starts a write request, terminal reattaches to the same session and reviews the existing pending approval via F2, approves the write, sends a second prompt and receives its reply in Desktop. Windows pending-rdfvZN; Ubuntu WSL2 pending-Npzmgy.
- 2026-12-11 validate: Final strict --run exit 0: lint, TypeScript, i18n and help passed after the fixture compatibility change. 708 advisory inventory, path, layout and requirement-link warnings, zero errors and zero promoted warnings. Milestone-wide Windows and Ubuntu verification belongs to the coordinating chat.
- 2026-12-11 validate: completed; next done - Keyboard workbench session controls validated

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-f4a3da0e.md
changed:
evidence: 36 focused Windows cases; 17 import boundaries; native keyboard flows on Windows and Ubuntu WSL2; 2 independent approvals R2; strict static checks exit 0.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-11)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-0a6950b0 - Operate a workbench session with keyboard commands
  - REQ-UX-44918619 - Resolve a pending terminal decision
  - REQ-FUNC-1576f0a4 - Open interactive chat from a workbench directory
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base e046a78: 33 file(s) changed, 1155 line(s) added
- checks: errors=0 warnings=708 notes=44
- checklist: 8/9 done; open: `report` appended
