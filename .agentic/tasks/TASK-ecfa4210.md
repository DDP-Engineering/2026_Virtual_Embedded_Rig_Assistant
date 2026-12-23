# TASK-ecfa4210 - Scheduled tasks page (#455)

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-c54b3990, REQ-UX-f27b4f43, REQ-UX-455da9eb, REQ-UX-070badd3, REQ-UX-db632918, REQ-UX-eb7b5b62, REQ-UX-d92e8504, REQ-UX-81ec5afa, REQ-UX-f29f9b76, REQ-UX-310c213c, REQ-UX-612b1527, REQ-UX-5e0d5ad1, REQ-UX-3bc8ac79, REQ-UX-020280fe, REQ-UX-6022f25e, REQ-UX-85e66d7e, REQ-UX-4882f2f1, REQ-SEC-36900005, REQ-UX-33b9d601, REQ-UX-264c30ae
parent:
branch: develop
base: a690a992367b755c579725a769c08d00fc415997
opened: 2026-12-23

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

Problem: OBSERVED: `ScheduledTaskStore` and `TaskScheduler` store and run tasks since a690a992, but no IPC channel and no page reaches them, so the user cannot create a task.
Desired outcome: STATED (#455): "The user creates tasks, follows them and opens their results."
Actors: The desktop user, with the mouse or the keyboard; the scheduler, which changes tasks and runs while the page is open.
Primary scenario: STATED: the user opens Scheduled tasks below Plugins, chooses New task, fills in name, workbench, prompt and time, saves, and sees the task with its next run. Later the last result opens the session of the run.
Examples: STATED: a new task for a workbench in Bypass starts in Ask. STATED: a run that ends while the page is open shows its result without reopening the page. STATED: the week starts on Sunday in English and on Monday in Romanian, German and French.
Counterexamples: STATED: an update that arrives while a task is edited does not change the edits; a link to a deleted session does not fail; the notice does not appear while no task is on.
In scope: STATED (#455): the channels `schedule.list`, `schedule.save`, `schedule.delete`, `schedule.run`, the event `schedule.changed`, the sidebar entry, list, editor, notice, the click on a failed run without a session, the mock, tests, requirements, the help page in four languages, one CHANGELOG line and one release note.
Out of scope: STATED: start at sign-in (#456), acceptance on real computers and the complete suites (#457), the version, a push, the user's untracked files in `00_Planning/`.
Constraints: STATED: the scheduler adds no second path around permissions; no explanatory text under controls; four languages; no migration; focused tests only; one local commit on `develop` instead of `master` (the user's newer instruction).
Success signals: STATED: the four "Done when" items of #455.
Evidence: OBSERVED: `renderer/App.tsx`, `components/shell.tsx`, `settings-page-header.tsx`, `role-settings.tsx`, `permission-picker.tsx`, `model-select.tsx`, `session/reasoning-picker.tsx`, `session/role-picker.tsx`; `main/index.ts`, `task-scheduler.ts`, `scheduled-runs.ts`, `session-notifications.ts`; shared `ipc.ts`, `events.ts`, `scheduled-tasks.ts`; issues #452 to #457; the hand-over notes of SCH-01 and SCH-02.
Assumptions: INFERRED from `session.reasoning.get` and `plugins.list`: both work only for a session or for the open workbench, so the editor needs one more read-only channel for a workbench that is not open.
Unknowns: none that block the work.
Decision-blocking questions: none.
Proposed behaviors: none beyond the ticket; the interpretations are under Design.

## Requirement coverage

| Requirement | Behavior | Design | Proof |
|---|---|---|---|
| REQ-UX-c54b3990 | one row per task | `TaskRow`, `whenText` | scheduled-tasks.test.ts |
| REQ-UX-f27b4f43 | sidebar entry opens the page, editor draft stays | `detour` state in `App`, `Shell` | shell.test.ts, scheduled-tasks-app.test.ts |
| REQ-UX-455da9eb | draft, Save, Cancel | `ScheduledTaskEditor` on `useSettingsDraft` | scheduled-tasks.test.ts |
| REQ-UX-070badd3 | question before edits are lost | `dirtyChanged` to `leaveSettings` | scheduled-tasks-app.test.ts |
| REQ-UX-db632918 | values of the workbench, Bypass becomes Ask | channel `schedule.workbench` | scheduled-tasks.test.ts, schedule-channels.test.ts |
| REQ-UX-eb7b5b62 | a passed one-time task is not saved as on | check at Save with `nextTime` | scheduled-tasks.test.ts |
| REQ-UX-d92e8504 | switch in the list | `schedule.save` with the stored fields | scheduled-tasks.test.ts |
| REQ-UX-81ec5afa | Run now and its refusal | `schedule.run` | scheduled-tasks.test.ts, schedule-channels.test.ts |
| REQ-UX-f29f9b76 | confirmed deletion | `useConfirmation`, `schedule.delete` | scheduled-tasks.test.ts, schedule-channels.test.ts |
| REQ-UX-310c213c | last runs | `TaskRunResult` in the editor | scheduled-tasks.test.ts |
| REQ-UX-612b1527 | session of a run | `openActivitySession` | scheduled-tasks.test.ts, scheduled-tasks-app.test.ts |
| REQ-UX-5e0d5ad1 | session gone | the same call gives `false` | scheduled-tasks.test.ts |
| REQ-UX-3bc8ac79 | current without reopening | `changed` of the store, `schedule.changed` | store.test.ts, scheduled-tasks.test.ts |
| REQ-UX-020280fe | notice about closing | `closingStops` from `App` | scheduled-tasks.test.ts |
| REQ-UX-6022f25e | first day of the week | `weekDays` | scheduled-tasks.test.ts |
| REQ-UX-85e66d7e | damaged file | `schedule.fileDamaged` in `ErrorMessage` | scheduled-tasks.test.ts |
| REQ-UX-4882f2f1 | 50 tasks | New task disabled | scheduled-tasks.test.ts |
| REQ-SEC-36900005 | Bypass needs an acknowledgement | `schedule.save` handler | schedule-channels.test.ts |
| REQ-UX-33b9d601 | confirmation for Bypass and for another workbench | `PermissionPicker`, `BypassWarning` | scheduled-tasks.test.ts |
| REQ-UX-264c30ae | failed run without a session opens the page | event `schedule.show` | session-notifications.test.ts, scheduled-tasks-app.test.ts |

## Design

**Approach.** The page is a detour like Plugins: it lies over the open workbench and gives it back unchanged. `App` therefore replaces its state `plugins: boolean` with `detour: "plugins" | "schedule" | undefined`, so that every navigation that leaves Plugins also leaves the new page (REQ-UX-f27b4f43). Rejected: a second boolean, which each of the eleven places that reset `plugins` would have to know.
`ScheduledTasks` owns the list query and which task is edited; `ScheduledTaskEditor` owns the draft with `useSettingsDraft`, whose edits are a patch over the stored values. A new run changes the stored values under the patch, so edits survive (REQ-UX-3bc8ac79), and the existing `settingsDirty` path of `App` asks before they are lost (REQ-UX-070badd3). Save is enabled and marks what is missing, as in Settings > Roles (REQ-UX-455da9eb); only for a new task it waits until the values of its workbench arrive, unless the user chose a mode.
The IPC handlers go to a module of their own, `schedule-channels.ts`, because `main/index.ts` has no test seam and the refusal of Bypass needs one (REQ-SEC-36900005).

**Interfaces and data.**
- `schedule.list` `{}` gives the tasks with `next`: the due time that still waits, otherwise `nextTime`, or null for a task that is off or has no time left. `schedule.save` takes `ScheduledTaskInput` and `acknowledged`, checks Bypass, stores, calls `TaskScheduler.check` and gives the stored task. `schedule.delete` and `schedule.run` take `{id}`.
- Two channels more than the ticket names. `schedule.reasoning` `{modelRef}` gives the levels of a model; it is separate because it can wait for the provider of the model (review round 1). `schedule.workbench` `{folder, workbenchId}` gives role, model and permission mode of a workbench and the irreversible rules of the enabled plugins. It reads `workbench.yaml` through the new `WorkbenchService.configuration` and opens nothing. Without it the editor could offer these only for the open workbench (REQ-UX-db632918, REQ-UX-33b9d601).
- `ScheduledTaskStore` gets `changed`, called after each write, as in `SettingsService`; `main/index.ts` turns it into `schedule.changed`. One store instance serves the scheduler and the channels.
- `schedule.show` is sent when a notification without a token is clicked; only a failed run without a session has none (REQ-UX-264c30ae).
- `null` for role, model or reasoning means the value of the workbench at the time of the run. The empty option names the present value. The mode is always stored; a new task takes it from the workbench until the user chooses one.
- `irreversibleRules` in shared replaces the filter that the renderer and the terminal client each had.
- `openActivitySession` in `App` gives `true`, `false` when the session is gone, and nothing when the user stays (REQ-UX-5e0d5ad1).
- `interval.from` is the moment of saving when the interval is new or changed, otherwise the stored one.

**Interpretations of the ticket.** (1) A finished one-time task is off; when it gets a time ahead, Save also turns it on, because the user changed the time to have it run. This also holds for one that the user paused before its time passed, because the two states are the same in the file. A task that is paused with times ahead stays off. (2) Its switch is disabled while its time has passed (REQ-UX-d92e8504). (3) The interval is entered in minutes or hours and stored in minutes. (4) Without a system tray there is no setting to open, so there is no notice. (5) A run does not store its workbench, so after a task moved to another workbench the older links say that the session is gone.

**Files and test seams.** New: `components/scheduled-tasks.tsx`, `scheduled-task-editor.tsx`, `scheduled-task-when.tsx`, `scheduled-task-run.tsx`, `lib/schedule-format.ts`, `main/schedule-channels.ts`; tests `scheduled-tasks.test.ts` (page with a replaced `api.invoke`), `scheduled-tasks-app.test.ts` (whole `App` on the mock API) `schedule-channels.test.ts` (real store on files in memory) and `tests/e2e/scheduled-tasks.spec.ts` (built app, scripted model). Changed: `App.tsx`, `shell.tsx`, `permission-picker.tsx`, `model-select.tsx`, `reasoning-picker.tsx`, `role-picker.tsx`, `error-message.tsx`, `help-pages.ts`, `mockApi.ts`, `styles.css`, locales; `main/index.ts`, `terminal-settings.ts`, `scheduled-runs.ts` (`folderError` exported); shared `ipc.ts`, `events.ts`, `plugins.ts`; core `schedule/store.ts`, `workbench/service.ts`; the help pages.

**Risks and open decisions.** The editor sends `acknowledged` for every save of a task in Bypass; it may, because its draft reaches Bypass, or another workbench in Bypass, only through the confirmation, and a stored task in Bypass was confirmed before. No test covers `main/index.ts`; its wiring is inspected and tried in the built application.

**Requirement map.** Each row of the table above names its decision and its test; no requirement is without design impact.

Diagrams: [diagram_TASK-ecfa4210.md](diagram_TASK-ecfa4210.md)

## Log

- 2026-12-23 frame: journal opened
- 2026-12-23 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-23 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-23 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-23 build: red: vitest run src/apps/desktop/src/main/schedule-channels.test.ts exit 1 - the module schedule-channels.ts does not exist yet (REQ-SEC-36900005, REQ-UX-db632918, REQ-UX-81ec5afa, REQ-UX-f29f9b76)
- 2026-12-23 build: green: vitest run of schedule-channels, store, task-scheduler, scheduled-runs.replay, ipc-router, profile-terminal, session-notifications exit 0, 139 passed (REQ-SEC-36900005, REQ-UX-db632918 main part, REQ-UX-81ec5afa main part, REQ-UX-f29f9b76 main part, REQ-UX-3bc8ac79 store part)
- 2026-12-23 build: green: vitest run of renderer/mocks/mockApi.test.ts and preload/bridge.test.ts exit 0 after the contract; the mock test first failed on a name clash in mockApi.ts (REQ-SEC-36900005, REQ-UX-3bc8ac79)
- 2026-12-23 build: correction: the green line for mockApi.test.ts and bridge.test.ts was written before the rerun, which still failed on the name clash; after the local constant was renamed the same command gives exit 0, 39 passed
- 2026-12-23 build: red: vitest run src/apps/desktop/src/renderer/components/scheduled-tasks.test.ts exit 1 - the module scheduled-tasks.tsx does not exist yet (the page and editor requirements of the coverage table, REQ-UX-33b9d601)
- 2026-12-23 build: green: vitest run scheduled-tasks.test.ts (38), scheduled-tasks-app.test.ts (6), shell.test.ts, help-pages.test.ts, permission-picker.test.ts and components/session: exit 0; typecheck clean
- 2026-12-23 build: green: vitest run scheduled-tasks.test.ts, scheduled-tasks-app.test.ts, shell.test.ts, help-pages.test.ts, schedule-channels.test.ts, core schedule, task-scheduler, ipc-router, mocks, preload; test:e2e scheduled-tasks.spec.ts (built app, scripted model, temporary profile); lint, typecheck, check:i18n, check:help, check:release-notes
- 2026-12-23 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-23 validate: knowledge: scheduled-tasks, renderer-foundation, ipc-boundary, desktop-shell and context/project updated with the page; requirements re-read against the tests, 17 activated, 3 revised
- 2026-12-23 validate: review round 1: (1) a passed one-time task is judged with the clock of the last render in the editor and the list; (2) the Bypass confirmation can list the commands of the previous workbench; minor: (3) workbench values wait for the model provider and Save before they arrive stores Ask, (4) a workbench recreated in the same folder cannot be chosen, (5) a locked workbench is not reported at the run, (6) Enter in a field saves for some kinds of time, (7) the editor file exceeds 400 lines, (8) heading marker, (9) REQ-UX-eb7b5b62 omits the stored time, (10) getting-started help and the notification sentence, (11) tests for no tray, the one-time form in four languages and a resumed Bypass task
- 2026-12-23 validate: returned to build - review round 1: findings 1-11 of the log
- 2026-12-23 build: red: vitest run scheduled-tasks.test.ts (11 failed), scheduled-tasks-app.test.ts and schedule-channels.test.ts (3 failed) exit 1 - the findings 1-6 of review round 1 (REQ-UX-eb7b5b62, REQ-UX-d92e8504, REQ-UX-33b9d601, REQ-UX-db632918, REQ-UX-5e0d5ad1, REQ-UX-455da9eb)
- 2026-12-23 build: green: findings 1-11 of review round 1 fixed; vitest run of 16 focused files exit 0 (223 passed), test:e2e scheduled-tasks.spec.ts exit 0, lint, typecheck, check:help, check:i18n, check:release-notes exit 0
- 2026-12-23 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-23 validate: review round 2: both approved. Remarks kept without a change: the three queries of the page use the default network mode of TanStack Query, as about 90 others in the app; a finished one-time task whose new time passes before Save is stored as off
- 2026-12-23 validate: DEVIATION validate: one sentence of the Design (when Save is enabled) corrected after round 2, without a third round - both reviewers named this exact fix; it changes no code, test or requirement
- 2026-12-23 validate: manual look (before review round 1): the page in the mock renderer at 1280, 1024 and 720 px, light and dark, in en, ro, de and fr, with the Bypass dialog - correct
- 2026-12-23 validate: final: python .agentic/aegis.py check --task TASK-ecfa4210 --strict --run exit 0; lint, typecheck, i18n and help ok; errors=0 warnings=79 notes=39. The warnings on files of this task are outside-layout (help pages) and uncovered-source (test files, help-pages.ts, shared/src/scheduled-tasks.ts). Focused tests as logged after round 1 (223 passed, e2e scheduled-tasks 1 passed), code and tests unchanged since. DEVIATION validate: the full suites were not run - the user's instruction, they run once in #457. The user authorized the local commit on develop and closing #455
- 2026-12-23 validate: completed; next done (9 Done checklist item(s) left unticked)
- 2026-12-23 done: DEVIATION validate: the verification texts of REQ-UX-5e0d5ad1, REQ-UX-33b9d601 and REQ-UX-db632918 name the tests added after round 1, corrected after round 2 without a third round - the reviewer named this fix; it changes no requirement sentence, code or test
- 2026-12-23 done: final: check --task TASK-ecfa4210 --strict --run repeated after the last edit, exit 0; summary: errors=0 warnings=79 notes=39
- 2026-12-23 done: Done checklist ticked after the report above, which still counts 0 of 9; each item is backed by the review verdicts and the final check

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-ecfa4210.md
changed: design note, diagram_TASK-ecfa4210.md
evidence: check --task TASK-ecfa4210 --strict --run exit 0; 223 focused tests and e2e scheduled-tasks passed; review round 2 approved twice
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-23)

- stage: validate; type: feature; branch: develop
- requirements:
  - REQ-UX-c54b3990 - List the scheduled tasks
  - REQ-UX-f27b4f43 - Open the scheduled tasks from the sidebar
  - REQ-UX-455da9eb - Save a task only with the editor Save
  - REQ-UX-070badd3 - Ask before unsaved task edits are lost
  - REQ-UX-db632918 - Start a new task with the values of its workbench
  - REQ-UX-eb7b5b62 - Refuse a time that is no longer ahead
  - REQ-UX-d92e8504 - Pause and resume a task in the list
  - REQ-UX-81ec5afa - Run a task at once from the list
  - REQ-UX-f29f9b76 - Delete a task after confirmation
  - REQ-UX-310c213c - Show the last runs of a task
  - REQ-UX-612b1527 - Open the session of a run
  - REQ-UX-5e0d5ad1 - Say that the session of a run is gone
  - REQ-UX-3bc8ac79 - Keep the scheduled tasks page current
  - REQ-UX-020280fe - Warn that closing the window stops the tasks
  - REQ-UX-6022f25e - Order the days of the week by language
  - REQ-UX-85e66d7e - Report a damaged task file on the page
  - REQ-UX-4882f2f1 - Stop at the largest number of tasks
  - REQ-SEC-36900005 - Confirm Full Access for a session or a scheduled task
  - REQ-UX-33b9d601 - Confirm every change to Bypass
  - REQ-UX-264c30ae - Open the session of an announced failed run
- deviations: 2 recorded
  - validate: one sentence of the Design (when Save is enabled) corrected after round 2, without a third round - both reviewers named this exact fix; it changes no code, test or requirement
  - validate: the full suites were not run - the user's instruction, they run once in #457. The user authorized the local commit on develop and closing #455
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base a690a99: 110 file(s) changed, 6859 line(s) added
- checks: errors=0 warnings=79 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
