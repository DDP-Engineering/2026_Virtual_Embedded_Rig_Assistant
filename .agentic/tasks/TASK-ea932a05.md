# TASK-ea932a05 - Sign in to a ChatGPT subscription from terminal chat

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-e29b6c46, REQ-FUNC-4ab19b1c
parent:
branch: master
base: 4006634d5b5efb60579525a80b3b3ecb76a8f06f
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

Problem: STATED: terminal chat needs the ChatGPT subscription authentication already offered in Desktop.
Desired outcome: STATED: the user signs in and sends several messages in one terminal session on Windows and Linux.
Actors: STATED: engineer using VERA TUI and a ChatGPT subscription.
Primary scenario: STATED: open terminal chat, authorize in the system browser, send two prompts in the same workbench session.
Examples: OBSERVED: Desktop authenticates through the pinned pi-ai OAuth provider and discovers subscription models through the core gateway.
Counterexamples: OBSERVED: headless automation currently takes explicit API keys or Replay input.
In scope: STATED: interactive ChatGPT sign-in, model selection, Windows and Linux validation and a user-visible Windows launch.
Out of scope: INFERRED: changing headless authentication or reading credentials from another application.
Constraints: STATED: work directly on master; the coordinator is authorized to make the local validated commit.
Success signals: STATED: the terminal enters a workbench conversation after authorization; follow-up requests share the same session.
Evidence: desktop chatgpt-auth.ts, core llm/providers.ts, cli terminal-command.ts and session-host.ts.
Assumptions: INFERRED: the existing CLI in-memory credential policy applies for the life of this interactive session.
Unknowns: the account catalog and availability of interactive user consent at handover.
Decision-blocking questions: none.
Proposed behaviors: none outstanding.

## Requirement coverage

| Outcome | Requirement |
|---|---|
| Subscription login, cancellation and credential lifetime | REQ-FUNC-e29b6c46 |
| Follow-ups retain workbench context | REQ-FUNC-4ab19b1c |


## Design

Approach: share Desktop's provider login and callback cleanup with the CLI; the CLI opens the system browser while masking terminal input. A user may paste the final redirect and press Enter; the SDK validates origin, path and state. During sign-in drop keyboard events outside the hidden callback and cancel keys. Transfer raw input to pi-tui without toggling Windows console mode.
Interfaces and data: interactive chat accepts provider chatgpt with an optional catalog model; store OAuth in the existing in-memory store and supply the CLI settings installation ID. Workbench turns use the existing core gateway and service.
Failure behavior: reject unsupported flags before login, allow only the provider authorization URL, abort on cancellation, timeout or browser failure and wait for listener shutdown. Select only a catalog entry returned for the signed-in account.
Verification: CLI option tests, injected browser and login lifecycle tests, existing Desktop OAuth tests, interactive Windows and Linux platform checks. The user completes account consent.
Risks and open decisions: callback port can be occupied. The CLI has no protected persistent vault; closing the process discards subscription credentials.
Diagrams: [terminal subscription flow](diagram_TASK-ea932a05.md).


## Log

- 2026-12-11 frame: journal opened
- 2026-12-11 frame: completed; next specify - User authorized interactive subscription development on master. (7 Done checklist item(s) left unticked)
- 2026-12-11 specify: completed; next design - Subscription and multi-turn requirements recorded. (7 Done checklist item(s) left unticked)
- 2026-12-11 design: completed; next build - Shared provider login with process-local storage and catalog selection. (6 Done checklist item(s) left unticked)
- 2026-12-11 build: Red: terminal-chatgpt.test.ts failed to load the missing OAuth terminal integration.
- 2026-12-11 build: Green: Windows npm test -- terminal-chatgpt.test.ts terminal-preview.test.ts terminal-command.test.ts chatgpt-auth.test.ts open-external.test.ts credentials.test.ts host-ports.test.ts cli-session.test.ts (8 files, 50 tests). Release notes check and git diff --check passed.
- 2026-12-11 build: Windows ConPTY and Ubuntu 24.04 WSL2 PTY passed automatic and hidden manual callback with actual SDK loopback and synthetic transport: each conversation had two prompts, one session ID, four SQLite messages, exit 0. Esc, Ctrl+C and occupied port returned safely; launcher restored shell. Receipts under 05_Software/test-outputs/terminal-chatgpt/windows-results and Linux /home/dpasare/vera-tui-chatgpt.bMoBHdgp/results. Live account consent is performed by user.
- 2026-12-11 build: completed; next validate - Implementation and platform proofs complete; user authorized coordinator's local master commit. (6 Done checklist item(s) left unticked)
- 2026-12-11 validate: Both independent reviewers approved round 1. Tooling import-boundary suite also passed 17/17; Windows typecheck exit 0.
- 2026-12-11 validate: Final strict --run exit 0: lint, typecheck, i18n and help passed; 0 errors, 705 advisory warnings. Layout rules flag documentation outside code globs and non-requirement test paths; no strict promotion. Live sign-in is reserved for the user's browser.
- 2026-12-11 validate: completed; next done - Validated implementation handed to coordinator for authorized local commit and Windows launch. (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-ea932a05.md
changed: ChatGPT subscription browser login, model catalog, hidden fallback, platform input handling, localized help and tests.
evidence: Independent reviews approved R1; Windows and Ubuntu PTYs and focused tests passed; final strict gate passed.
issues: User completes live account consent in the Windows browser.
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-11)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-e29b6c46 - Authorize terminal chat with a ChatGPT subscription
  - REQ-FUNC-4ab19b1c - Continue terminal turns in one workbench session
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 4006634: 32 file(s) changed, 632 line(s) added
- checks: errors=0 warnings=705 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
