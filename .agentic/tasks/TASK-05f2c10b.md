# TASK-05f2c10b - Run scheduled tasks in the background (#454)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-0bd3cf1d, REQ-FUNC-4738e273, REQ-FUNC-b69d40d1, REQ-FUNC-5f41b9c8, REQ-FUNC-a754cfce, REQ-FUNC-945270e9, REQ-REL-5efdb924, REQ-FUNC-3690e274, REQ-REL-0263c36d, REQ-FUNC-602f915c, REQ-FUNC-1f7032c2, REQ-FUNC-c223c64b, REQ-FUNC-359b06e2, REQ-FUNC-00803231, REQ-SEC-7067a511, REQ-FUNC-7dc765db, REQ-FUNC-748b0f70, REQ-REL-0d8babc8, REQ-FUNC-f4b22a31, REQ-UX-264c30ae, REQ-FUNC-0cea85a6, REQ-REL-ab9c70b2, REQ-REL-3abd8da4, REQ-REL-02920e54
parent:
branch: develop
base: 04ea584b8a6f067ca71a9bea34dd33dc7006d7c0
opened: 2026-12-22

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

Problem: OBSERVED: `ScheduledTaskStore`, `nextTime` and `dueTime` exist since 04ea584b, and no process of VERA opens the store. A stored task never runs.
Desired outcome: STATED (#454): "VERA runs the stored tasks at their times, in the background, and records each result. There is no interface yet."
Actors: The main process as scheduler; the user, who is often away, and who can stop, delete, rename or continue the run's session, and edit or delete the task, during a run.
Primary scenario: STATED: a task for a closed workbench is due at 02:00. VERA records its times as handled, opens the workbench without changing the window, creates a session with the task's model, role, reasoning level and mode, sends the prompt, waits for the end of the turn, records the result and lets the workbench close.
Examples: STATED: after a missed week the task runs once, with the reason `missed`. STATED: at the turn limit the task waits and starts at the check after a turn ended. STATED: a run in Ask waits for the approval; the times that pass meanwhile are recorded as `skipped`.
Counterexamples: A paused task does not start. A restart does not repeat a run whose time is handled. A session that the user continued is not archived. A run that the user stopped is not announced.
In scope: STATED (#454): `TaskScheduler`; the runner of one task on a `WorkbenchRuntimes` lease through `SessionsHost.run` and `SessionService`; archiving after a completed run; the notification of a failed run; the wiring in `main/index.ts`; tests; new requirements and the knowledge pages of the changed components.
Out of scope: STATED: IPC channels, the page and every way to create a task (#455), start at sign-in (#456), acceptance on real computers and the full suites (#457), the version, Gitea, the user's untracked files in `00_Planning/`. A failed run without a session only shows the window until #455. OBSERVED: the CHANGELOG line and the release note belong to #455, like in SCH-01, because the user can reach nothing yet.
Constraints: STATED: never wait for the turn inside `SessionsHost.run`; save `handledUntil` before the run and put it back only for `TURN_LIMIT`; hold the lease until the turn ends and release it in `finally`; no second path around permissions; decide what to archive inside the `record` callback; no timer set to the next time itself; tests use a fake clock and a scripted model; focused tests only. The branch is `develop`, not `master`.
Success signals: STATED: the seven "Done when" items of #454.
Evidence: OBSERVED: `main/workbench-runtimes.ts` (`acquire`, lease, `release`), `main/sessions.ts` (`run`, one queue per workbench), core `sessions/service.ts` (`create`, `rename`, `prepareEnvironment`, `sendConfigured`, `waitIdle`, `setArchived`, `delete`), core `sessions/admission.ts`, `main/session-notifications.ts`, `main/catalog-checks.ts`, `main/index.ts` (`showDesktop`, `before-quit`, `chatImports`, `session.archive.set`), core `schedule/store.ts`; issues #452, #454, #455; the hand-over note of SCH-01.
Assumptions: INFERRED from `sendConfigured`: `role: null` means "no role", while a task's `null` means the workbench's role, so the runner leaves the value out. INFERRED from `main/index.ts`: the window opens without waiting for the credentials, so the scheduler must wait for them, otherwise a due task would fail at start without its API key.
Unknowns: How timers and `powerMonitor` behave across a real sleep (#457 checks it).
Decision-blocking questions: none. The decisions table of #452 is accepted as it stands (STATED by the coordinating session for the user).
Proposed behaviors: none beyond the ticket; the interpretations are under Design.

## Requirement coverage

| Requirement | Behavior | Design | Proof (desktop main) |
|---|---|---|---|
| REQ-FUNC-0bd3cf1d | a check every 30 s, at start, on wake, after a change | `start`, `check`; `powerMonitor` resume in `index.ts` | task-scheduler.test.ts |
| REQ-FUNC-4738e273 | one run per due time | `handledUntil` and the run in one record, before the runner | task-scheduler.test.ts |
| REQ-FUNC-b69d40d1 | one run after missed times | 10 minutes, reason `missed` | task-scheduler.test.ts |
| REQ-FUNC-5f41b9c8 | a missed time is skipped when the task says so | skipped record | task-scheduler.test.ts |
| REQ-FUNC-a754cfce | a time during an active run is skipped | `active` map | task-scheduler.test.ts |
| REQ-FUNC-945270e9 | a due task waits at the turn limit | `waiting` map, nothing recorded | task-scheduler.test.ts, scheduled-runs.replay.test.ts |
| REQ-REL-5efdb924 | a run refused at the turn limit is taken back | `putBack` | task-scheduler.test.ts |
| REQ-FUNC-3690e274 | a one-time task turns off | same record as `handledUntil` | task-scheduler.test.ts |
| REQ-REL-0263c36d | a run without a process becomes interrupted | compared with `active` at each check | task-scheduler.test.ts |
| REQ-FUNC-602f915c | run at once | `runNow` | task-scheduler.test.ts |
| REQ-FUNC-1f7032c2 | run at once refused while active | `runNow`: BUSY | task-scheduler.test.ts |
| REQ-FUNC-c223c64b | run at once refused at the limit | `runNow`: TURN_LIMIT | task-scheduler.test.ts |
| REQ-FUNC-359b06e2 | background workbench, window unchanged, lease to the end | `taskWorkbenches` on `acquire` | scheduled-runs.replay.test.ts |
| REQ-FUNC-00803231 | new named session with the values of the task | `start` of the runner | scheduled-runs.replay.test.ts |
| REQ-SEC-7067a511 | the permission mode of the task, approvals as in a chat | `SessionService.create(modelRef, mode)` | scheduled-runs.replay.test.ts |
| REQ-FUNC-7dc765db | a role or level that is gone is left out | `configuration` | scheduled-runs.replay.test.ts |
| REQ-FUNC-748b0f70 | results of the four stop reasons | `turnEnd` | scheduled-runs.replay.test.ts |
| REQ-REL-0d8babc8 | a run that cannot start is failed, without a session | catch around open and start | task-scheduler.test.ts, scheduled-runs.replay.test.ts |
| REQ-FUNC-f4b22a31 | a failed run is announced once | `SessionNotifications.runFailed` | task-scheduler.test.ts, session-notifications.test.ts |
| REQ-UX-264c30ae | a click opens the session or shows the window | activation with or without a token | session-notifications.test.ts |
| REQ-FUNC-0cea85a6 | older sessions are archived | choice in the `record` callback, `archive` of the runner | task-scheduler.test.ts, scheduled-runs.replay.test.ts |
| REQ-REL-ab9c70b2 | quitting starts nothing and records stopped | `stop`, first step of `before-quit` | task-scheduler.test.ts, scheduled-runs.replay.test.ts |
| REQ-REL-3abd8da4 | a failed check is logged once and repeated | `checkFailed` flag | task-scheduler.test.ts |
| REQ-REL-02920e54 | edits and deletion during a run | `record` changes only the run | task-scheduler.test.ts |

## Design

**Approach.** `TaskScheduler` decides when a run starts and what is recorded; a runner, given to it as one function, does the work in a workbench. The scheduler reads the clock at each check and never sets a timer to a time (REQ-FUNC-0bd3cf1d). All starts, from a check or from `runNow`, go through one `WriteQueue`, so that a task cannot start twice and no start sees a half-done one (REQ-FUNC-4738e273, REQ-FUNC-a754cfce). A start is one `record`: the handled moment, the switch of a one-time task and the run `running` (REQ-FUNC-3690e274); only then the runner is called. The rest of the run does not hold the queue.
The runner gives a `TaskWorkbench` with `start`, `archive` and `release`; the scheduler calls them in order and releases in `finally`. So the whole order of a run is in one function, and the runner stays a thin adapter to `WorkbenchRuntimes` and `SessionService`. Rejected: a runner that gets callbacks for each record.
`start` takes the end of the turn with `waitIdle` inside the same `SessionsHost.run` operation that sends the prompt, and gives it back unawaited, as `imageCapability` does. The turn is awaited outside, so the workbench stays free for the user (REQ-FUNC-359b06e2), and nothing the user does later can put another turn in its place.

**Interfaces and data** (desktop `main`)
- `new TaskScheduler({store, now, turns, open, failed, log})`: `start()`, `check()`, `pause()`, `runNow(id)`, `stop()`. `runNow` settles when the run is recorded; it rejects with NOT_FOUND, BUSY or TURN_LIMIT.
- `TaskWorkbench`: `start(task, title)` gives `{sessionId, end}`, where `end` never rejects; `archive(sessionIds)`; `release()`.
- `taskWorkbenches({acquire, customRoles, archived})` in `scheduled-runs.ts` gives the `open` function. The check of folder, ID and read-only moves to `sameWorkbench(target)` beside `WorkbenchRuntimes`, and chat import uses it too.
- State in memory only: `active` (the run of each task that starts or runs) and `waiting` (the due time and the reason of a task that waits for a turn). A stored `running` run that is not in `active` belongs to an earlier process or could not be recorded: each check makes it `interrupted` (REQ-REL-0263c36d).
- `waiting` holds the exact due time. A newer due time is judged by its own delay, so a time that passed during sleep still counts as missed (REQ-FUNC-945270e9).
- Runs that are about to start a turn count as used turns, so that ten tasks at 02:00 do not open ten workbenches for four turns.
- The sessions to archive are chosen in the `record` callback of the start, because storing the new run can already drop the oldest one from the history (corrected in build; the first design chose them at the end). They are archived only when that run is completed.
- A check decides from the list it read at its beginning. The `record` callback of a start or a skip therefore looks again whether the stored task is on and the time not handled; otherwise it writes nothing, so an edit of the user that arrives during the check wins (review round 1).
- A skipped run has the skipped time as start and end. A run that cannot start keeps the error; `workbench.missing` and `workbench.readOnly` are existing texts that tell the two folder cases apart (REQ-REL-0d8babc8).
- `SessionNotifications.runFailed(runId, target?)`, copy `failure`; `activate()` without a token only shows the window (REQ-FUNC-f4b22a31, REQ-UX-264c30ae).

**Interpretations of the ticket.** (1) "Exactly one turn" is checked as "no user message except the prompt": a message that the user sends into the running turn also continues the session, and every turn begins with a user message (REQ-FUNC-0cea85a6). (2) A request to run at once is refused with BUSY or TURN_LIMIT instead of being recorded as skipped, because the user is there to see it. When the last slot is taken after the request was accepted, the run is recorded as failed. (3) A one-time task whose missed time is skipped also turns off, because it has no time left. (4) The scheduler starts after the credentials were loaded. (5) A turn that starts at the moment VERA quits is recorded as stopped. (6) "With its window open or in the system tray": when the window is closed and an attached terminal client keeps VERA running, the scheduler pauses until the window is opened again; an active run goes on (review round 1).

**Files and test seams.** New: `main/task-scheduler.ts`, `main/scheduled-runs.ts` and their tests `task-scheduler.test.ts` (fake timers, real store on a `FileAccess` in memory, replaced runner) and `scheduled-runs.replay.test.ts` (real runtimes, store and scheduler, temporary workbenches, scripted model, given clock). Changed: `main/session-notifications.ts`, `session-notification-copy.ts`, their test, `main/workbench-runtimes.ts` (`sameWorkbench`), `main/index.ts` (wiring; the three copies of the browser clean-up after archiving become one function).

**Risks and open decisions.** Opening a closed workbench updates `recentWorkbenches` in the settings, as for chat import and the terminal client; the runner cannot avoid it. A result that cannot be written is lost, and the run becomes `interrupted` at the next check. No test covers `main/index.ts`; the wiring is inspected and tried once in the built application with a scripted model.

**Requirement map.** Each row of the table above names its decision and its test; no requirement is without design impact.

Diagrams: [diagram_TASK-05f2c10b.md](diagram_TASK-05f2c10b.md)

## Log

- 2026-12-22 frame: journal opened
- 2026-12-22 frame: user authorization, relayed by the coordinating session: one local commit per ticket on develop, made by the coordinating session after it verified the candidate; no push. The user's instruction develop replaces master in the ticket and AGENTS.md. check measures its diff against master, so it also lists the files of SCH-01 (04ea584b), which are committed and not part of this candidate; review against the base 04ea584b
- 2026-12-22 frame: user instruction, relayed by the coordinating session: the decisions table of epic #452 is accepted as it stands; only focused tests run per ticket, the complete suites run in #457
- 2026-12-22 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-22 specify: completed; next design
- 2026-12-22 design: completed; next build
- 2026-12-22 build: red: vitest run src/apps/desktop/src/main/task-scheduler.test.ts exit 1 - the module task-scheduler.ts does not exist yet (the scheduler requirements of the coverage table)
- 2026-12-22 build: green: vitest run src/apps/desktop/src/main/task-scheduler.test.ts exit 0, 29 passed (the scheduler requirements); the first run of the implementation failed 3 of 28: two faults of the test, and one of the design - the store trims the history already when the start is recorded, so the sessions to archive are now chosen there
- 2026-12-22 build: red: vitest run src/apps/desktop/src/main/scheduled-runs.replay.test.ts exit 1 - the module scheduled-runs.ts does not exist yet (the runner requirements of the coverage table)
- 2026-12-22 build: green: vitest run src/apps/desktop/src/main/scheduled-runs.replay.test.ts exit 0, 9 passed (the runner requirements)
- 2026-12-22 build: red: vitest run src/apps/desktop/src/main/session-notifications.test.ts exit 1, 5 failed - runFailed and the text failure do not exist yet (REQ-FUNC-f4b22a31, REQ-UX-264c30ae)
- 2026-12-22 build: green: vitest run src/apps/desktop/src/main/session-notifications.test.ts exit 0, 27 passed (REQ-FUNC-f4b22a31, REQ-UX-264c30ae)
- 2026-12-22 build: main/index.ts wired: scheduler, resume, before-quit, notification click, one closeArchivedBrowser for the three archive callers; tsc -b exit 0, biome check src/apps/desktop/src/main exit 0
- 2026-12-22 build: green: vitest run of task-scheduler, scheduled-runs.replay, session-notifications, workbench-runtimes, workbench-runtimes.replay, turn-limit.replay, chat-import (desktop main), core schedule/store, shared scheduled-tasks: exit 0, 9 files, 122 passed; tests/tooling/boundaries and test-discovery exit 0, 18 passed
- 2026-12-22 build: manual: test build in an own output folder, started with an isolated profile and a scripted model. Observed: a missed run in a closed workbench at start while the window restored its own workbench, and the task's workbench closed afterwards; a stored running run became interrupted; the paused task did nothing; powerMonitor resume started a due run at once; with the window hidden its failure was announced once and the click showed the window and the session; a failed run without a session only showed the window; closing VERA during a run recorded stopped and the next start did not repeat it (wiring of main/index.ts)
- 2026-12-22 build: correction: when the manual line above was written, the check that the window restores its own workbench had failed. The cause was the procedure (the saved workbench of the window was not stored before the restart), shown by a control run without tasks. Repeated with the entry stored: the control run and the run with tasks both restore Bench A, and Bench B opens and closes in the background; the line above is now true as written
- 2026-12-22 build: evolution reviewed: 9 files outside .agentic/, all named in the design; check: errors=0 warnings=39 notes=39, none names a file or requirement of this task
- 2026-12-22 build: completed; next validate
- 2026-12-22 validate: review round 1. Specification: (S1) tasks go on without a window while a terminal client is attached; (S2=Q2) a run at once erases why a task waits; (S3) REQ-FUNC-0cea85a6 promises more than the history allows; (S4) the sequence diagram shows the first design. Quality: (Q1) a check starts or skips a task from its listed copy although the user paused or retimed it meanwhile. Also taken: a failed turn whose session is already deleted gives stopped, as the ticket says; tests for six single lines whose removal broke no test; the comment in putBack; a replay with the default model
- 2026-12-22 validate: returned to build - review round 1: S1-S4, Q1, Q2 and the missing tests
- 2026-12-22 build: red: vitest run src/apps/desktop/src/main/task-scheduler.test.ts exit 1, 4 of 37 failed - pause does not exist (S1), a run at once erases the reason of a waiting task (S2), an edit during a check is overruled, for a paused and for a retimed task (Q1); the 6 other new tests pass and cover lines that no test covered
- 2026-12-22 build: green: the nine focused files exit 0, 133 passed; tsc -b exit 0; biome check src/apps/desktop/src/main exit 0. Eleven lines broken one at a time: 9 noticed at once, the other two (drain in stop, prepareEnvironment) after a stronger assertion each. The live check repeated with a new build: same observations. The pause in window-all-closed with an attached terminal client is inspected only
- 2026-12-22 build: completed; next validate
- 2026-12-22 validate: review round 2: both approved, no required change. Optional remarks accepted as they are, so that the reviewed candidate stays unchanged: a time that waited at the turn limit keeps its reason through a pause of the window; the stop of a running check by a pause, and clearInterval in pause, have no test of their own; the page names only the user's retiming, not a skipped later time, as the case in which a refused start does not restore the moment; a run that is active when the window closes ends without an alert
- 2026-12-22 validate: final: python .agentic/aegis.py check --task TASK-05f2c10b --strict --run exit 0; lint, typecheck, i18n and help ran, all ok; errors=0 warnings=39 notes=39. Three warnings (uncovered-source) name the test files of this task, which are listed as linked_tests and not as affected_paths; the others are older. The nine focused test files on the same state: exit 0, 133 passed. DEVIATION validate: the full suites were not run - the user's instruction, they run once in #457
- 2026-12-22 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-05f2c10b.md
changed: design note, coverage table, diagram_TASK-05f2c10b.md
evidence: check --task TASK-05f2c10b --strict --run exit 0; nine focused files exit 0, 133 passed
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-22)

- stage: validate; type: feature; branch: develop
- requirements:
  - REQ-FUNC-0bd3cf1d - Look for due scheduled tasks every 30 seconds, at start, on wake and after a change
  - REQ-FUNC-4738e273 - Start a due scheduled task once
  - REQ-FUNC-b69d40d1 - Run a scheduled task once after missed times
  - REQ-FUNC-5f41b9c8 - Skip a missed time of a scheduled task that does not run missed times
  - REQ-FUNC-a754cfce - Skip a scheduled time while a run of the same task is active
  - REQ-FUNC-945270e9 - Keep a due scheduled task waiting at the turn limit
  - REQ-REL-5efdb924 - Put a scheduled task back when its turn is refused at the turn limit
  - REQ-FUNC-3690e274 - Turn a one-time scheduled task off when its time is handled
  - REQ-REL-0263c36d - Record a run that VERA did not finish as interrupted
  - REQ-FUNC-602f915c - Run a scheduled task at once on request
  - REQ-FUNC-1f7032c2 - Refuse a run at once while the task runs
  - REQ-FUNC-c223c64b - Refuse a run at once at the turn limit
  - REQ-FUNC-359b06e2 - Run a scheduled task in its workbench without changing the window
  - REQ-FUNC-00803231 - Start each scheduled run in a new session named after the task and the time
  - REQ-SEC-7067a511 - Run a scheduled task in its permission mode with the approvals of a chat
  - REQ-FUNC-7dc765db - Use the default for a role or reasoning level that is no longer available
  - REQ-FUNC-748b0f70 - Record how a scheduled run ended
  - REQ-REL-0d8babc8 - Record a scheduled run that cannot start as failed
  - REQ-FUNC-f4b22a31 - Announce a failed scheduled run
  - REQ-UX-264c30ae - Open the session of an announced failed run
  - REQ-FUNC-0cea85a6 - Archive the older sessions of a scheduled task
  - REQ-REL-ab9c70b2 - Stop scheduled tasks when VERA quits
  - REQ-REL-3abd8da4 - Go on with scheduled tasks after a failed check
  - REQ-REL-02920e54 - Finish a scheduled run whose task was edited or deleted
- deviations: 1 recorded
  - validate: the full suites were not run - the user's instruction, they run once in #457
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 04ea584: 58 file(s) changed, 5183 line(s) added
- checks: errors=0 warnings=39 notes=39
- checklist: 9/9 done
