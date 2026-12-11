# TASK-f50a9dd4 - Share the CLI session host across interactive turns

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-4ab19b1c, REQ-REL-7943ac75, REQ-UX-29f75a67
parent:
branch: master
base: b02be69096e25ea0363c8444c1b36300db6f8dc5
opened: 2026-12-11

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

Problem: STATED: the engineer wants several messages in the same terminal session.
Desired outcome: STATED: WP2 accepts a second prompt with retained context and permits cancellation.
Actors: STATED: engineer in Windows or Linux terminal.
Primary scenario: STATED: send, receive, follow up, cancel a turn, continue, exit.
Examples: OBSERVED: headless run already composes a workbench, gateway and SessionService for one turn.
Counterexamples: OBSERVED: the offline sample does not open a workbench.
In scope: STATED: WP2 lifecycle, headless contracts, isolation and platform verification.
Out of scope: STATED: subsequent packages own approval interaction, navigation and delivery refinements.
Constraints: STATED: shared master; coordinator is authorized to make one local commit after validation.
Success signals: STATED: same durable session ID, history reuse, successful send after cancel, lease release and no stale access.
Evidence: 00_Planning/vera-terminal-plan.md, package 2; 05_Software/src/apps/cli/src/run.ts.
Assumptions: INFERRED: explicit flags can select a workbench and provider until navigation is added.
Unknowns: platform receipts to be collected during validation.
Decision-blocking questions: none.
Proposed behaviors: none outstanding.

## Requirement coverage

| Accepted outcome | Requirement | Design |
| --- | --- | --- |
| Multiple turns retaining context, including a follow-up after stop | REQ-FUNC-4ab19b1c | Shared session handle |
| Release resources and invalidate access before switching | REQ-REL-7943ac75 | Bound callback lifetime |
| Offline sample without connection flags | REQ-UX-29f75a67 | Keep sample and show live invocation |

## Design

Approach: move the headless composition root into a scoped host shared by run and chat. Open it once per conversation.

Interfaces and data: provide a workbench/session-bound handle for sending, subscribing, stopping and awaiting idle. The headless adapter keeps its output, approval and exit-code contract. The terminal consumes projected events. Exit unwinds subscriptions, service, workbench and workers in the existing order.

Files and test seams: session-host.ts owns setup; args.ts and terminal-command.ts select preview or live chat; terminal-preview.ts owns the terminal. Tests exercise real replay and an injected terminal.

Risks and open decisions: reject stale handles and secret-bearing input. Keep decisions pending under the engine's normal policy; show a cancel affordance. Database ownership fences session access. No change to stored formats.

Requirement map: REQ-FUNC-4ab19b1c uses one core service for all turns. REQ-REL-7943ac75 invalidates the handle and drains acquired resources even on setup failure. REQ-UX-29f75a67 continues to cover offline preview.

## Log

- 2026-12-11 frame: journal opened
- 2026-12-11 frame: completed; next specify - WP2 scope accepted in autopilot (7 Done checklist item(s) left unticked)
- 2026-12-11 specify: completed; next design - Mapped live turns and host lifetime (7 Done checklist item(s) left unticked)
- 2026-12-11 design: completed; next build - Reuse the core session service behind a bound handle (6 Done checklist item(s) left unticked)
- 2026-12-11 build: red: terminal-command.test.ts returns 2 rather than live chat help (REQ-FUNC-4ab19b1c)
- 2026-12-11 build: Coordinator PTY checks passed on Windows PowerShell/ConPTY and Ubuntu 24.04 WSL2. Loopback server observed full first user+assistant context on follow-up; cancelled before first token and in stream, recovered in same ID; 9 stored messages and clean exit on each. Receipts terminal-session/windows-results/fixture-cKdnkE and Linux fixture-ZiIO1O.
- 2026-12-11 build: Coordinator real-model PTYs: LM Studio qwen/qwen3.8-27b recalled a fresh token on prompt 2 in Windows live-ialNVq and Linux live-kHcvSk; each recorded 4 messages, one ID and exit 0. Linux updated programmatic Replay fixture passed.
- 2026-12-11 build: Local commit authorized by user project instructions. Coordinator owns commit on master after independent verdicts and proof; base b02be69096e25ea0363c8444c1b36300db6f8dc5.
- 2026-12-11 build: green: Windows integration cli-session plus CLI pipe/ordered resume/pretty output/redirected chat (5 passed); renderer+command (8 passed); typecheck and release notes passed. Expanded focused regression group in progress.
- 2026-12-11 build: completed; next validate - Real terminal and Replay checks passed; review integrated candidate (6 Done checklist item(s) left unticked)
- 2026-12-11 validate: green: focused Windows validation selected 19 route, renderer, host, JSONL, approvals, masking and close cases; separate CLI argument and readline approval tests 16 passed. npm run typecheck and npm run check:release-notes both exit 0.
- 2026-12-11 validate: Additional PTY approval check: real write request waited for a decision on Windows and Ubuntu, Esc cancelled, no file was created, and the next prompt retained context (approval-1vE1Th, approval-axQMpK).
- 2026-12-11 validate: Final strict check first run exit 1: lint required LF in tsconfig.tools.json; typecheck/i18n/help passed. Normalize owned working files to repository LF and repeat reviews and gate.
- 2026-12-11 validate: returned to build - Apply repository LF line endings for lint
- 2026-12-11 build: completed; next validate - Restored LF; targeted formatter check exit 0 (6 Done checklist item(s) left unticked)
- 2026-12-11 validate: Linux final focused suite: complete headless cli.test.ts 54/54, 8 terminal renderer/command checks and the updated Replay host test; final-build PTY cancellation during approval plus follow-up passed on Windows approval-YcD22I and Linux approval-yioaJQ.
- 2026-12-11 validate: final: python .agentic/aegis.py check --task TASK-f50a9dd4 --strict --run exit 0. lint, typecheck, i18n and help passed. No errors or promoted warnings. Advisory findings (705) include historical stale links and journal records, document sizes, help/release paths outside layout globs, and auxiliary parser/test/config paths outside task requirement paths. Runtime proof is recorded separately.
- 2026-12-11 validate: completed; next done - Independent approvals, focused and platform validation, and strict checks passed (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-f50a9dd4.md
changed: Shared session host, live workbench TUI, tests, localized help and release notes
evidence: Strict gate exit 0; Windows and Ubuntu PTYs and Replay; real LM Studio two-turn conversations; independent review approved in round 2.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-11)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-4ab19b1c - Continue terminal turns in one workbench session
  - REQ-REL-7943ac75 - Release interactive session ownership on exit
  - REQ-UX-29f75a67 - Interact with an offline terminal preview
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base b02be69: 27 file(s) changed, 1143 line(s) added
- checks: errors=0 warnings=705 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
