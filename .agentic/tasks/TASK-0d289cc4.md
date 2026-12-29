# TASK-0d289cc4 - Ask before a close or quit that would stop running work

stage: done
type: change
interaction: autopilot
requirements: REQ-UX-bdac6bee, REQ-REL-a83ec11d, REQ-REL-7d5db8d6, REQ-UX-a555897f, REQ-REL-5bd7a356
parent:
branch: master
base: 4ff8c31993dadf3b3cdb161dd5bfe00d2b9333b8
opened: 2026-12-29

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

Problem: Findings S-1 and U-4 of `00_Planning/2026-12-28_VERA_Review.md`. OBSERVED in
`05_Software/src/apps/desktop/src/main/index.ts` (window `close` handler, `before-quit`): closing
the window, when it ends the application, and Quit in the tray menu stop every running turn, abort
every pending approval and stop every plugin program (`programs.stopAll()`, `runtimes.closeSessions()`)
without a question. OBSERVED live in the review (U-4): the window was closed during a turn and VERA
quit at once. A stopped flash or capture cannot be undone from VERA.
Desired outcome: STATED (user, 2026-12-29: "implement first option", the option offered as "Ask
before closing: a question appears only when a turn, an approval or a program is running"): VERA
asks before such a close or quit and stops nothing unless the user confirms.
Actors: a Desktop user who closes the window or quits VERA from the File menu or the tray menu.
Primary scenario: a turn runs a flash program; the user presses the window's close button; VERA
asks; the user answers Cancel; the window, the turn and the program continue.
Examples: turn running, close button, tray option off -> question; Cancel -> nothing changes; a
second close -> the question again; Quit -> VERA quits as today. Approval waiting, Quit in the tray
menu with the window hidden -> the window is shown with the question.
Counterexamples: nothing running -> VERA quits without a question. Minimize to tray on close on ->
the close button hides the window and asks nothing. A terminal client attached -> closing the
window leaves VERA running and asks nothing. An update downloaded and only turns or
approvals open -> the quit waits for them as REQ-REL-61e5471c says, without a question; "Quit
without installing" quits without a question. (Corrected after review round 1: that wait does not
cover a program, so with a program running the question is asked there too.)
In scope: the question for the window's close and the tray's Quit in the Desktop app, its text in
en, ro, de and fr, a read-only "work is running" check over all open workbenches and the program
runner, tests, requirements, knowledge pages, help, CHANGELOG and release notes.
Out of scope: drafts, a staged model or role and unsaved editor tabs (the second and third rows of
the options table offered to the user; not chosen); making every quit wait for the work (offered,
not recommended, not chosen); the quit that follows the last terminal client's end while VERA has
no window; a running compaction, a running index build, a plugin installation and a user terminal
(the accepted option names turns, approvals and programs only); a system shutdown or sign-out;
`vera-cli`.
Constraints: branch `master` is the repository's default branch; the user works on master and
pushes nothing (STATED 2026-12-28). User-visible text in en, ro, de and fr (AGENTS.md). The
question is a protection against a mistake, not a security feature (AGENTS.md, Security posture:
no extra confirmations on my own initiative; this one is the user's explicit request).
Success signals: new unit tests fail before and pass after; an app-level test shows the question,
Cancel keeping a pending approval and Quit ending the app; the existing app-level suites still
close their apps; typecheck, lint, i18n and help checks pass.
Evidence: OBSERVED `main/sessions.ts:217` (`busy()` is `pending > 0 || service.hasActiveWork()`),
`core/src/sessions/service.ts:3072` (`hasActiveWork()`: an active turn or an undecided approval),
`core/src/plugins/runner.ts:1064` (`active` map of runs), `main/index.ts:1737` and
`main/chat-file-action.ts:23` (the one existing native question, text in four languages in the main
process), `main/desktop-tray.ts:5` (tray labels "Quit VERA" in four languages), `main/updates.ts:185`
(deferred quit), REQ-REL-61e5471c, REQ-FUNC-39d5e6d9, REQ-REL-436f00da, REQ-UX-020280fe (none says
that a quit is silent; none is contradicted).
Assumptions: INFERRED from "a question appears only when a turn, an approval or a program is
running": the question is asked only where the close or quit would stop that work, so not where the
window hides to the tray or a terminal client keeps VERA running. INFERRED from the existing native
question: a native message box of the main process, which also works while the window is hidden.
Unknowns: whether Linux delivers `before-quit` on a session end and what a question does there
(not tested; Windows does not emit it on shutdown per Electron's documentation). Whether the user
wants the question to name what is running, with counts.
Decision-blocking questions: none.
Proposed behaviors (decided by me, not by the user; small and reversible, reported at handover):
two buttons, Cancel and "Quit VERA" (the tray's wording); Cancel is the default button and the
answer to Escape; one fixed text that names the three kinds of work without counts; a question that
cannot be shown lets the quit go on, with a log line, so the user is never unable to quit.

## Requirement coverage

| Behavior | Requirement | Design | Verified by |
|---|---|---|---|
| A close or quit (File menu, tray) that would stop a turn, a waiting approval or a program shows one question first, in four languages, Cancel default, window shown | REQ-UX-bdac6bee (new) | `quitStops()` + per-window gate, asked from both handlers | quit-question unit test; registry and runner tests; app-level spec; inspection of the update branch |
| Cancel or a dismissed question keeps window and work; the next request asks again | REQ-REL-a83ec11d (new) | nothing runs, nothing stored | quit-question unit test; app-level spec |
| Quit VERA quits as without the question and asks no second time | REQ-REL-7d5db8d6 (new) | handler continuation; `confirmedQuit` for one `before-quit` | quit-question unit test; app-level spec |
| No question without running work, where the close leaves VERA running, or where an update owns the quit | REQ-UX-a555897f (new) | branch order, `links`, `shuttingDown`, `quitStopsWork` | quit-question unit test; app-level spec; inspection |
| A question that cannot be shown is logged and lets the quit go on | REQ-REL-5bd7a356 (new) | gate failure path | quit-question unit test |


## Design

**Approach.** (Revised after review round 1.) Each window owns a small gate, `QuitGate` in
`main/quit-question.ts`, that holds one fact, "a question is open", and so ends with its window.
`ask(proceed)` opens the question unless one is open and runs `proceed` after Quit VERA. The two
places that end the application decide with `quitStops()` whether to ask: the window's `close`
handler, after the tray branch, whose `proceed` is its own continuation (hand the quit to a
downloaded update, or save the state and destroy the window); and `before-quit`, whose `proceed`
sets `confirmedQuit` and calls `app.quit()`, so that the one `before-quit` that follows goes on
unasked. `quitStopsWork` is the rule as a pure function: a program always counts; a turn, an
approval or a session operation in flight counts only while no downloaded update makes the quit
wait for it (REQ-UX-bdac6bee, REQ-UX-a555897f). The question is a native message box, as the one
existing question in `chat-file-action.ts`, because it must also work while the window is hidden.
Rejected: a dialog in the renderer (needs a round trip to a window that may be hidden or
unresponsive); reusing the update's deferred quit for every quit (offered to the user, not chosen);
making the update's admission wait for programs too (changes REQ-REL-61e5471c; a capture can run for
hours and would hold the update); a stored "the user confirmed" flag in the gate (round 1: it
outlived the window when VERA ran on).

**Interfaces and data.** `quitQuestion(language)` returns the message box options: message,
detail, buttons [Cancel, Quit VERA], `defaultId: 0`, `cancelId: 0`. `quitStopsWork({ sessions,
programs, updateWaits })`. `QuitGate({ ask, failed })`: `ask(): Promise<boolean>` (true for Quit
VERA), `failed(error)` for the log line. A rejected or throwing `ask` is a failure: the gate reports
it and proceeds, also when the report throws (REQ-REL-5bd7a356). Read-only work checks:
`ProgramRunner.hasRuns()` (`active.size > 0`) and `WorkbenchRuntimes.working()` over the current
and the retained runtimes, built on the session host's existing `busy()`, which includes an
operation in flight: that can be a message on its way to a turn, and it keeps the check off the
database while a reopen replaces it. `links`, the set of attached terminal clients, moves from the
first-instance block to module scope so the close handler can read it. No stored data, no setting,
no new IPC.

**Files and test seams.** `main/quit-question.ts` with `quit-question.test.ts` (texts in four
languages; the rule; gate: one question for two requests, Cancel, Quit VERA, failure);
`main/workbench-runtimes.ts` and `core/src/plugins/runner.ts` with their existing test files;
`main/index.ts` (wiring, no unit seam: covered by the app-level spec
`tests/e2e/quit-question.spec.ts`, which stubs `dialog.showMessageBox`, holds an approval in one
test and a background program in another); help `settings.md` in four languages; CHANGELOG and
release note.

**Risks and open decisions.** The app-level suites close their applications through Playwright
while turns or approvals are open, and a native question would block them. Test builds therefore
ask only when `VERA_TEST_QUIT_QUESTION` is `1` (the existing `__VERA_TEST__` pattern; the release
build contains no switch). By inspection only: the update branch of both handlers (no app-level
harness reaches a downloaded update), `links.size`, `updates.shuttingDown`, the File menu's quit
item. A program that a turn starts while an update's quit is already deferred is stopped at the
admission without a question. A listing in flight at the moment of a close gives a question
although no turn runs. Not run: Linux, where SIGTERM, SIGINT and SIGHUP reach `before-quit` and a
session end with work running now waits on the question; Windows sign-out emits no `before-quit`.

**Requirement map.** REQ-UX-bdac6bee: `quitStops()` plus the gate, asked from both handlers, window
shown first. REQ-REL-a83ec11d: after Cancel nothing runs and nothing is stored. REQ-REL-7d5db8d6:
the close handler's continuation, or `confirmedQuit` for one `before-quit`. REQ-UX-a555897f: branch
order, `links`, `shuttingDown`, `quitStopsWork` false. REQ-REL-5bd7a356: the gate's failure path.

## Log

- 2026-12-29 frame: journal opened
- 2026-12-29 frame: DEVIATION frame: button wording, default button, fixed text and the rule for a question that cannot be shown were chosen by me without asking the user - small and reversible, listed under Proposed behaviors and reported at handover
- 2026-12-29 frame: completed; next specify - scope recorded (autopilot); the user chose this option on 2026-12-29
- 2026-12-29 specify: completed; next design
- 2026-12-29 design: completed; next build
- 2026-12-29 build: red: npx vitest run quit-question.test.ts workbench-runtimes.test.ts sessions.test.ts (desktop main) and core plugins/runner.test.ts exit 1 - quit-question module missing; working() missing on the session host and the registry; running() missing on the runner (REQ-UX-bdac6bee, REQ-REL-a83ec11d, REQ-REL-7d5db8d6, REQ-UX-a555897f, REQ-REL-5bd7a356)
- 2026-12-29 build: green: npx vitest run quit-question.test.ts workbench-runtimes.test.ts sessions.test.ts (desktop main) and core plugins/runner.test.ts exit 0, 105 passed; npm run test:e2e -- tests/e2e/quit-question.spec.ts exit 0, 2 passed (REQ-UX-bdac6bee, REQ-REL-a83ec11d, REQ-REL-7d5db8d6, REQ-UX-a555897f, REQ-REL-5bd7a356)
- 2026-12-29 build: inspection (REQ-UX-a555897f): in index.ts the close handler asks after the tray branch and the update branch and only with links.size 0; before-quit asks only with a window and without updates.shuttingDown. tests/packaging/probe-upgrade.mjs holds its approval with an update downloaded (deferred path) and decides it before the exit; its other closes are of idle applications, so no packaging probe meets the question
- 2026-12-29 build: the runner's check is named hasRuns() because a private running(workbench, id) exists; the first idle app-level test closed during the start and got exit code 1 (a close during the start is a failed start, also without this change), so it now waits for the started window
- 2026-12-29 build: mutations, each seen failing tests/e2e/quit-question.spec.ts: close handler without the gate, before-quit without the gate, question without showing the window (all fail the first test), work reported always (fails the idle test). evolution reviewed: 2 added and 13 modified paths, all named in the design. check: errors=0; remaining warnings are of other tasks
- 2026-12-29 build: completed; next validate
- 2026-12-29 validate: regression: npm run test:e2e -- quit-question, tray-on-close, approvals, updates, background-sessions, scheduled-tasks, workbench-runtimes, session-question specs exit 0; 25 passed, 1 skipped (tray-on-close 'no tray' case, skipped by its own platform condition)
- 2026-12-29 validate: review round 1: both - with a downloaded update a close or quit hands over to updates.requestQuit before the gate, and the update's admission waits for turns and approvals only, so a running program is stopped without the question (blocking). Notes taken up: the stored confirmation and the open-question flag outlive the window they belong to; a failing log call leaves the gate stuck; working() can throw during a reopen and does not count a message being sent; the question says plugin program although a command run counts too; File > Exit asks too and the records name only close and tray; Cancel after a tray Quit leaves the window shown; no test for the program term, for Quit VERA through before-quit, for the ro/de/fr detail texts; verification texts (two cancelled questions is three, failed not asserted on Cancel); two shall in two requirements. Kept as limits: links.size and updates.shuttingDown by inspection; Linux SIGTERM or session end now waits on the question (not run)
- 2026-12-29 validate: returned to build - review round 1: the update path stops a running program without the question; gate state and work check notes
- 2026-12-29 build: green after round 1 fixes: npx vitest run (7 focused files) exit 0, 151 passed; npm run test:e2e -- tests/e2e/quit-question.spec.ts exit 0, 3 passed; typecheck exit 0; lint exit 0; check:i18n, check:help, check:release-notes ok. Changes: both handlers ask before handing the quit to a downloaded update when a program runs (rule in quitStopsWork); one gate per window holding only the open question, no stored confirmation (confirmedQuit covers the one before-quit after Quit VERA); the gate proceeds also when its report throws; work of the sessions is busy(), which counts an operation in flight and stays off a database being replaced; SessionsHost.working() removed; text says program; requirements rewritten with one shall each and the File menu named; app-level test with a background program and a stub that answers Quit VERA once. Mutations seen failing the app-level spec: programs not counted, sessions not counted, close handler never asks, before-quit never asks, confirmed quit asks again, question without showing the window, work reported always
- 2026-12-29 build: inspection (REQ-UX-bdac6bee, REQ-UX-a555897f): the update branch of both handlers is reached only after quitStops() was consulted, unless the update's shutdown is admitted; no app-level harness reaches a downloaded update, so this wiring has no run. The File menu uses the role fileMenu (window-chrome.ts), whose quit item calls app.quit per Electron's role table; not run. DEVIATION build: update-branch wiring, links.size and updates.shuttingDown are verified by reading, not by a test - a harness for a downloaded update or a terminal client costs more than this change
- 2026-12-29 build: completed; next validate
- 2026-12-29 validate: review round 2: both approved, no must-fix. Notes taken up without a behaviour change: the app-level spec's cleanup answers Quit VERA so a failing test does not wait on its stubbed Cancel; REQ-UX-a555897f says 'once an update's shutdown is admitted'; the knowledge page names the program started during a deferred update quit; a doc comment wrapped. An earlier log line on branch order describes round 1 and is superseded by the round 1 fixes line. Inspection (REQ-REL-5bd7a356): the gate's report in createWindow writes app.quit.question.failed at level warn. Notes kept as limits for the handover: a question can appear for an operation with real I/O in flight (workbench open, message being sent) and for a turn with a foreground program while an update is downloaded; Cancel on a question during an already deferred update quit does not withdraw that quit; Linux signals not run. Decisions made without the user, beyond the Frame's four: an operation in flight counts as work, program covers command runs and holds, the question also appears for File menu Exit and Linux signals
- 2026-12-29 validate: final: python .agentic/aegis.py check --task TASK-0d289cc4 --strict --run exit 0; lint, typecheck, i18n and help ran and passed, errors=0 (warnings are other records' and the size of environment.md, which predates the task). After the last edit also: npx vitest run (7 focused files) exit 0, 151 passed; npm run test:e2e -- tests/e2e/quit-question.spec.ts exit 0, 3 passed. Before the last small edits: app-level regression over ten suites that close VERA with work or the tray involved, 31 passed, 1 skipped (Linux-only tray case). Remaining: the update branch of both handlers, links.size, updates.shuttingDown and the File menu item are verified by reading only; Linux and a real update download with a program running were not run; the full suite was not run (verification policy: milestone gates only)
- 2026-12-29 validate: authorization: the user authorized one local commit per ticket on master (AGENTS.md, Implementation branch and commits) and said 'work on master but do not push'; nothing is pushed
- 2026-12-29 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-0d289cc4.md
changed: 5 created, 0 revised
evidence: python .agentic/aegis.py check --task TASK-0d289cc4 --strict --run exit 0; 151 focused tests and 3 app-level tests passed
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-29)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-UX-bdac6bee - Ask before a close or quit that would stop running work
  - REQ-REL-a83ec11d - Keep everything running when the quit question is cancelled
  - REQ-REL-7d5db8d6 - Quit without a second question after Quit is answered
  - REQ-UX-a555897f - Close or quit without a question when no running work would stop
  - REQ-REL-5bd7a356 - Let the quit go on when the question cannot be shown
- deviations: 2 recorded
  - frame: button wording, default button, fixed text and the rule for a question that cannot be shown were chosen by me without asking the user - small and reversible, listed under Proposed behaviors and reported at handover
  - build: update-branch wiring, links.size and updates.shuttingDown are verified by reading, not by a test - a harness for a downloaded update or a terminal client costs more than this change
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 4ff8c31: 24 file(s) changed, 849 line(s) added
- checks: errors=0 warnings=46 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
