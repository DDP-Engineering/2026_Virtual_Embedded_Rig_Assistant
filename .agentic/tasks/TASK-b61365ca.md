# TASK-b61365ca - Copy a conversation up to a turn into a new session (#448)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-d4eb6db7, REQ-FUNC-b8ab045f, REQ-DATA-4d662bc2, REQ-DATA-a8302e85, REQ-FUNC-a2f4bbc0, REQ-SEC-f8c9b2e3, REQ-FUNC-2b9bc8ff, REQ-FUNC-9fb91132, REQ-DATA-d3c658b9, REQ-FUNC-2b3b35c4, REQ-FUNC-099f0d1f, REQ-FUNC-e9eb2a06, REQ-REL-a530a245, REQ-DATA-bcbb6124, REQ-FUNC-2ac15524, REQ-FUNC-4c895156, REQ-FUNC-c76b4c8f, REQ-FUNC-9a6da7bb
parent:
branch: develop
base: dc75eeac1d36f73f1c6bb9bf3d2c7a9a8e5673bc
opened: 2026-12-25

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

Problem: STATED (#447, #448): the user cannot continue an earlier point of a conversation; a session only goes on from its end. OBSERVED: `SessionService` has no operation that copies a session, and nothing links a `message.user` event to its row in `messages`.
Desired outcome: STATED (#448): "`SessionService.branch` creates a working branch of a text conversation. There is no interface yet."
Actors: The desktop user, later through the interface of #450; the model that receives the copied history.
Primary scenario: STATED (#448): the user picks a turn of a session; VERA creates a new session with everything before that turn, and returns the text and images of the turn's message. The original does not change.
Examples: STATED (#448): title `Reset circuit (2)`; a rejected prompt between two turns gives the row counts `0`, `2`, `2`; a cut before each turn of a session with tools, a queued message, a rejected prompt, a stopped turn, a plan review and a summary.
Counterexamples: STATED (#448): a turn without `history` gives `NOT_FOUND`; the end of a running session gives `BUSY`; a read-only workbench or a delegated child gives `DENIED`.
In scope: STATED (#448): changes 1 to 8, the shared test helper, tests for each "Done when" item, requirements and the component description of sessions.
Out of scope: STATED (task brief): image files, artifacts and capture evidence (#449), IPC channel, interface, CHANGELOG and release notes (#450), the database schema.
Constraints: STATED (#448): nothing is written to the original; no migration and no fallback for sessions recorded before; the core imports nothing from Electron; the note has a fixed text. STATED (task brief): work on `develop`, base `dc75eeac`; the user authorized one local commit per ticket on `develop`, made by the coordinating session, so this task leaves its candidate uncommitted; only focused tests; no Gitea write. `check` measures its diff against `master`, which is many commits behind; this change is the diff against `dc75eeac`.
Success signals: STATED (#448): the eight "Done when" items, on Windows and Linux.
Evidence: OBSERVED: `sessions/service.ts` (`create`, `writeImportedTranscript`, `startTurn`, `runTurn`, `recordRuntimeEvent`, `recover`), `sessions/hub.ts`, `agent/runtime.ts` (`userMessage`, `uniqueCallIds`), `shared/src/events.ts`, `shared/src/session-state.ts`, the repositories in `storage/repos/`, and tickets #449 and #450.
Evidence, scheduled tasks: OBSERVED: `scheduled-runs.ts` archives only sessions listed in the history of a task, and skips one with more than one user message. A branch has a new ID, so it is never in that list, and nothing is written to the original, so it does not look continued.
Assumptions: INFERRED: a background summary that runs in an idle session does not make it busy, because the copy reads only stored rows. INFERRED: an archived original can also be branched at its end, because archiving is not among the refusals of the ticket.
Unknowns: none that change the outcome.
Decision-blocking questions: none
Proposed behaviors: accepted in autopilot, each a consequence of a "Done when" item: `history` stays right when recovery adds a missing tool result; the note is not lost when the first message is rejected for its size; an empty title stays empty; a delegated child, a session being deleted and a closing workbench are refused.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| A branch holds everything before a turn, or the whole session | REQ-FUNC-d4eb6db7 | `branchCut` and `writeBranch`: `INSERT ... SELECT` below the cut |
| The message of the turn left out is returned | REQ-FUNC-b8ab045f | taken from the item with that `turnId` in the snapshot |
| The original stays as it is | REQ-DATA-4d662bc2 | only reads of the original; nothing is published to it |
| The copied history is sent unchanged, with a saved summary | REQ-DATA-a8302e85 | rows copied byte for byte; `context.compacted` is copied as an event |
| The first message tells the model about the copy | REQ-FUNC-a2f4bbc0 | `RuntimeInit.note`, used once by `send` |
| Bypass becomes Ask | REQ-SEC-f8c9b2e3 | `mode` of the new row and of `session.updated` |
| Current settings of the original | REQ-FUNC-2b9bc8ff | last `session.updated` of the branch |
| Numbered title | REQ-FUNC-9fb91132 | `branchTitle` in `session-title.ts` |
| `history` of each turn | REQ-DATA-d3c658b9 | `recordRuntimeEvent`, the review seed, `recover` |
| End of a working session: BUSY | REQ-FUNC-2b3b35c4 | check in `SessionService.branch` |
| Unknown turn: NOT_FOUND | REQ-FUNC-099f0d1f | check in `SessionService.branch` |
| Read-only workbench or delegated child: DENIED | REQ-FUNC-e9eb2a06 | check in `SessionService.branch` |
| A failure leaves nothing behind | REQ-REL-a530a245 | one `db.transaction` |
| Unique call IDs in a conversation | REQ-DATA-bcbb6124 | `uniqueCallIds` also looks in the transcript |
| Origin in the snapshot | REQ-FUNC-2ac15524 | reducer case `session.branched` |
| Only its own usage counts | REQ-FUNC-4c895156 | reducer case `session.branched` |
| Session operations include branching | REQ-FUNC-c76b4c8f (revised) | `SessionService.branch` |
| New session never opens a branch | REQ-FUNC-9a6da7bb (revised) | `session.branched` in the query of `create` |

## Design

**Approach**

- `SessionService.branch` checks the request, reads the cut from the folded snapshot of the original, and writes the new session in one transaction (REQ-REL-a530a245). The copying lives in `sessions/branch.ts`: SQLite copies the rows with `INSERT ... SELECT`, so their JSON does not change (REQ-DATA-a8302e85).
- The cut is stored when a turn starts: `turn.started` gets `history`, the number of transcript rows before the message (REQ-DATA-d3c658b9). It also always gets the existing optional `messageId`, which only delegated turns had. The reducer uses it to put `turnId` on the right user message.
  Rejected: linking the last user item, because a message queued before `turn.started` is stored would be taken instead.
- The first event left out is `message.user` of the turn, or `plan.review.submitted`, which the same transaction stores just before it (REQ-FUNC-d4eb6db7).
- Rejected: a reference from the branch to the original's rows; the ticket wants a branch that lives on after the original is deleted.

**Interfaces and data**

- `branch(id, { beforeTurnId: string | null, takeMessage: boolean }): Promise<{ session: SessionSummary, draft: { text, images } | null }>` (REQ-FUNC-b8ab045f). It is async because #449 copies files before the transaction.
- Event `session.branched { sessionId, title }`. Snapshot: `turns[].history`, `turnId` on a user item, `branchedFrom { sessionId, title, afterItemId | null }` (REQ-FUNC-2ac15524). On this event the reducer drops the recorded usage of turns and summaries and keeps the context meter (REQ-FUNC-4c895156).
- Order in the transaction: session row, copied events, copied messages, `message.withdrawn` for messages still waiting, `todos`, `session.branched`, `session.updated` with title, `idle`, model, mode (Bypass gives Ask, REQ-SEC-f8c9b2e3), reasoning, role and Advanced (REQ-FUNC-2b9bc8ff). An Advanced value that the original no longer has becomes `null`.
- Left out: `change.recorded`, `artifact.saved`, `session.imported`, an older `session.branched`; no rows of `approvals`, `changes`, `tool_calls`, `session_delegations`; no `ContextCompactor` and no `lastReads`.
- Errors: `DENIED` (REQ-FUNC-e9eb2a06), `BUSY` (REQ-FUNC-2b3b35c4; also while the session is deleted or the workbench closes), `NOT_FOUND` (REQ-FUNC-099f0d1f). A summary running in the background does not count as work: the copy reads only stored rows.
- Title (REQ-FUNC-9fb91132): the new number replaces the number that an earlier branching gave the title, while the title is unchanged since then (`EventsRepository.firstBranchTitle`). A number the user typed stays. An empty title stays empty; the first message then names the branch.
- Note (REQ-FUNC-a2f4bbc0): needed while no turn after `session.branched` has left a message in the transcript, that is, no later `turn.started` with `history` below the current number of rows. The ticket looks only for a later `turn.started`; then a first message rejected for its size would lose the note with its row.
- Tool offers: a session that used `discover_tools` offers its tools from the start. A branch keeps that only when the discovery lies before the cut; otherwise the first request would differ from the original's (REQ-DATA-a8302e85).
- Recovery (REQ-DATA-d3c658b9): when `recover` inserts a missing tool result, `history` of the later turns grows with it.

**Files and test seams**

- shared `events.ts`, `session-state.ts`: `session-state.test.ts`.
- core `sessions/branch.ts` (new), `sessions/session-title.ts` (new, `sessionTitle` moves there), `sessions/service.ts`, `storage/repos/events.ts`: `sessions/branch.test.ts` and `branch-turn.test.ts` (new), `session-title.test.ts`.
- core `agent/runtime.ts`, `agent/types.ts`: `agent/runtime-edge.test.ts`, `sessions/branch-turn.test.ts`.
- `sessions/durable.test-support.ts` (new): `durableSetup` and `scriptedGateway` from `compaction-durable.test.ts`. `sessions/branch.test-support.ts` (new): the recorded session that the branch tests share.

**Risks and open decisions**

- Copying 200 MB blocks the main process for about 2.4 seconds (measured in the ticket, accepted there).
- Turns recorded before this change have no `history` and cannot be a cut; no migration before 1.0.0.
- Images, artifacts and capture evidence still point to the original until #449.

**Requirement map**

The design column of the coverage table names the decision for each requirement. REQ-SEC-36900005, REQ-DATA-8c71b990, REQ-DATA-ec55014b and REQ-DATA-d9ca38e5 stay as they are: no design impact.

Diagrams: [diagram_TASK-b61365ca.md](diagram_TASK-b61365ca.md)

## Log

- 2026-12-25 frame: journal opened
- 2026-12-25 frame: completed; next specify - scope from the ticket and the brief (autopilot)
- 2026-12-25 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-25 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-25 build: green: vitest compaction-durable, compaction-advanced, tool-limits exit 0, 25 passed, after durableSetup and scriptedGateway moved to durable.test-support.ts (no behavior change)
- 2026-12-25 build: red: npx vitest run src/libraries/shared/src/session-state.test.ts exit 1, 6 failed 20 passed - no history, turnId or session.branched in events and snapshot (REQ-DATA-d3c658b9, REQ-FUNC-2ac15524, REQ-FUNC-4c895156)
- 2026-12-25 build: green: npx vitest run src/libraries/shared/src exit 0, 497 passed (REQ-FUNC-2ac15524, REQ-FUNC-4c895156)
- 2026-12-25 build: red: npx vitest run sessions/branch.test.ts sessions/branch-turn.test.ts exit 1, 22 failed of 22 - SessionService.branch does not exist and turn.started has no history (all requirements of this task)
- 2026-12-25 build: green: npx vitest run core/sessions, core/agent/runtime*, request-identity, steering, core/storage, shared session-state, prompt-usage, plan-review: 555 passed 1 skipped, one new test failed on model references that the schema refuses (test data corrected); then branch.test.ts and branch-turn.test.ts exit 0, 23 passed; direct desktop consumers (main sessions, scheduled-runs, task-scheduler, imports, renderer session components) and core diagnostics exit 0, 490 passed (all requirements of this task)
- 2026-12-25 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-25 validate: Linux (WSL2 Ubuntu-24.04, own clone in the home folder, setup.py): npx vitest run of the 8 new and changed test files exit 0, 114 passed
- 2026-12-25 validate: inspection, scheduled tasks: scheduled-runs.ts archive() takes its session IDs from the run history of the task and skips a session with more than one user item. A branch has a new ID that no run history holds, and branch.test.ts proves that no row of the original changes, so neither the archiving nor its check for a continued session sees the branch
- 2026-12-25 validate: test strength, in the Linux copy: 24 single faults put into branch.ts, service.ts, events.ts, runtime.ts, session-title.ts and session-state.ts, one at a time: each made at least one of the focused tests fail
- 2026-12-25 validate: measured in the Linux copy: branching a session of 10000 rows and 200 MB takes 0.7 to 1.1 s
- 2026-12-25 validate: round 1, specification review: changes_required. Blocking: (1) REQ-FUNC-9fb91132 does not say that the number of a branch is replaced, and a renamed branch 'Register map (2024)' loses the number the user typed; (2) no test for the current permission mode after the cut, the new dates and status idle after an error. Not blocking: (3) recovery boundary when the missing result is the last row before the next turn; (4) request after the original is deleted and all rows of an archived original not compared; (5) BUSY while deleting or closing untested. The reviewer's 15 extra scenarios passed
- 2026-12-25 validate: round 1, quality review: approved, no wrong behavior. Not blocking: recovery shift untested for a result missing directly before the next turn and for two results; status and dates of the new row, BUSY while deleting or closing, the plan at the cut, a cut before a copied turn in a branch and the discovery flag after a restart untested; the fallback for turn.started without messageId in memory-notes.ts is dead now
- 2026-12-25 validate: returned to build - round 1: requirement and rule of the branch title, tests for settings, dates, status, recovery boundary and refusals
- 2026-12-25 build: green, round 1 fixes: npx vitest run branch.test.ts branch-turn.test.ts session-title.test.ts exit 0, 29 passed; memory notes and core/storage exit 0, 170 passed 3 skipped; typecheck exit 0; Linux, 9 files, exit 0, 124 passed. The 9 faults no test caught in round 1 and 3 more are caught now (12 of 12)
- 2026-12-25 build: removed: the lookup in memory-notes.ts for turn.started without messageId; it served only events of earlier builds, which the pre-release policy excludes
- 2026-12-25 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-25 validate: round 2, specification review: approved, all round 1 findings resolved, 22 of 22 single faults caught, 177 focused tests pass. Its one note, a function name in the coverage table, is corrected
- 2026-12-25 validate: round 2, quality review: approved, all round 1 findings resolved, 20 of 20 single faults caught. Accepted: with a title at the length limit, numbering restarts from a low free number after (10) in a chain of branches; titles stay unique and within 60 characters
- 2026-12-25 validate: context: project.md and environment.md need no change; the operation has no channel or interface before #450. Warnings of check: 'uncovered-source' names test files and memory-notes.ts, where only code that this change made dead was removed; the other warnings are records of older tasks. No failure existed before
- 2026-12-25 validate: final: python .agentic/aegis.py check --task TASK-b61365ca --strict --run exit 0; lint, typecheck, i18n and help ok; errors=0 warnings=48 notes=39; test is not in [check] run and the full suite was not run, as the task brief asks
- 2026-12-25 validate: completed; next done

## Rulings

- RULING-001 | date=2026-12-25 | decision=A branch of a branch gets the next free number in place of the number that branching gave its title; a number the user typed stays | reason=The ticket asks for the next free number, such as Reset circuit (2), and does not name a branch of a branch; this avoids 'Reset circuit (2) (2)' and loses no text of the user. Reported to the coordinating session | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-b61365ca.md
changed: .agentic/tasks/diagram_TASK-b61365ca.md
evidence: check --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-25)

- stage: validate; type: feature; branch: develop
- requirements:
  - REQ-FUNC-d4eb6db7 - Branch a session before a turn or at its end
  - REQ-FUNC-b8ab045f - Return the message of the turn a branch leaves out
  - REQ-DATA-4d662bc2 - Leave the original session unchanged when it is branched
  - REQ-DATA-a8302e85 - Send the copied history of a branch unchanged
  - REQ-FUNC-a2f4bbc0 - Tell the model that a conversation was branched
  - REQ-SEC-f8c9b2e3 - Start the branch of a Bypass session in Ask
  - REQ-FUNC-2b9bc8ff - Give a branch the current settings of its original
  - REQ-FUNC-9fb91132 - Number the title of a branch
  - REQ-DATA-d3c658b9 - Record how many transcript rows precede a turn
  - REQ-FUNC-2b3b35c4 - Refuse to branch the end of a working session
  - REQ-FUNC-099f0d1f - Refuse to branch before an unknown turn
  - REQ-FUNC-e9eb2a06 - Refuse to branch in a read-only workbench or from a delegated session
  - REQ-REL-a530a245 - Leave no session behind when a branch fails
  - REQ-DATA-bcbb6124 - Keep tool call IDs unique within a conversation
  - REQ-FUNC-2ac15524 - Record where a branch comes from
  - REQ-FUNC-4c895156 - Count only its own usage in a branch
  - REQ-FUNC-c76b4c8f - Manage workbench sessions
  - REQ-FUNC-9a6da7bb - Reuse an unused session on New session without rapid-click duplicates
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base dc75eea: 62 file(s) changed, 4438 line(s) added
- checks: errors=0 warnings=48 notes=39
- checklist: 9/9 done
