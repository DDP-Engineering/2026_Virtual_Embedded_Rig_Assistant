# Scheduled tasks

## Routing

Select for scheduled tasks: `ScheduledTask`, `TaskWhen`, `nextTime`, `dueTime`, `handledUntil`, task runs,
`ScheduledTaskStore`, `scheduled-tasks.json`, `TaskScheduler`, `taskWorkbenches`, the channels `schedule.*` and
the Scheduled tasks page. Start with 05_Software/src/libraries/shared/src/scheduled-tasks.ts,
src/libraries/core/src/schedule/store.ts, src/apps/desktop/src/main/task-scheduler.ts and
src/apps/desktop/src/renderer/components/scheduled-tasks.tsx; the focused tests sit beside them.
[Application data](app-data.md) owns `FileAccess` and the folder, [sessions](sessions.md) the turns and their
limit, [workbench](workbench.md) the leases, [the desktop shell](desktop-shell.md) the notification of a
failed run. The periodic checks of updates and of the plugin catalog belong to
[updates](updates.md) and [the plugin catalog](plugins-catalog.md).

## Purpose and boundaries

A scheduled task is a prompt with a workbench, a time and the settings of its turn. Shared owns the contract
and the pure functions that answer when a task is due. Core owns the file that keeps the tasks and the history
of their runs. The desktop main process runs them: `TaskScheduler` decides when a run starts and records what
happened, without Electron, and `taskWorkbenches` runs one task in its workbench. Tasks start only while the
VERA window exists, also hidden in the tray: the scheduler pauses when the window is closed and a terminal client
keeps VERA running. The [start at sign-in](desktop-shell.md) creates that window hidden, so tasks also run after a restart. The renderer owns the page: the list of the tasks, and the editor of one task in its place.
The page never decides when a task runs; it shows `next` as the main process gives it.

## Public interface

- `scheduledTaskInputSchema` holds what the user edits: optional `id`, `name`, `enabled`, `workbench`
  (`folder`, `id`, `name`), `prompt`, `modelRef`, `reasoning`, `role` (each `null` for the default), `mode`,
  `when` and `runMissed`. `scheduledTaskSchema` requires `id` and adds `handledUntil` and `runs`.
- `taskWhenSchema`, by `kind`: `once` (`date`, `time`), `interval` (`minutes`, `from`), `days` (`time`,
  `days` as `Date.getDay()` values, 0 for Sunday, ascending). `date` is `YYYY-MM-DD` and `time` is `HH:MM`,
  local, without a zone. `from` and every other moment are ISO UTC.
- `taskRunSchema`: `id`, `sessionId` or null, `reason` (time, missed, manual), `startedAt`, `finishedAt` (null
  until the run ends), `result` (running, completed, stopped, limit, failed, interrupted, skipped) and an
  optional `VeraError`.
- `nextTime(when, after)` and `dueTime(when, handledUntil, now)` take and return `Date`, or `undefined`.
- `new ScheduledTaskStore({files, userData, now, changed})`: `list()`, `save(input)` for the user's edits,
  `record(id, change)` for `enabled`, `handledUntil` and `runs`, `delete(id)`. `changed` is called after each
  write; the desktop sends the app event `schedule.changed` from it.
- `scheduleChannels(host)` gives the handlers of `schedule.list` (tasks with `next`), `schedule.save` (`DENIED` for
  Bypass without `acknowledged`; then a check of the scheduler), `schedule.delete`, `schedule.run`,
  `schedule.workbench` (role, model, mode and irreversible commands of a workbench that need not be open) and
  `schedule.reasoning` (the levels of a model). The levels can wait for the provider of the model, so nothing else
  in the editor waits for them. The app event `schedule.show` asks the window to open the page.
- `new TaskScheduler({store, now, turns, open, failed, log})`: `start()`, `check()` for a moment when a task can
  be due before the next check (wake, a changed task), `pause()` until the next start, `runNow(id)`, `stop()`. `runNow` settles when the run is
  recorded, not when it ends; it refuses with `NOT_FOUND`, `BUSY` (the task runs, or VERA quits) or
  `TURN_LIMIT`, and records nothing then. `stop` settles when the active runs are recorded.
- `taskWorkbenches({acquire, customRoles, archived})` gives the `open` function of the scheduler. A
  `TaskWorkbench` has `start(task, title)`, which gives the session and the unawaited end of its turn,
  `archive(sessionIds)` and `release()`.
- Errors of the store: `INVALID` for a task outside the contract or beyond the 50th, `NOT_FOUND` for an unknown id,
  `INVALID` with the message key `schedule.fileDamaged` and the parameter `file` for a damaged file, and the
  error of `FileAccess` as it is.

## Invariants

- Days and dates are counted with the calendar fields of a local `Date`, never by adding 24 hours. A local time
  that a clock change skips moves forward by the length of the change, also past midnight; one that it repeats
  counts the first time only.
- An interval counts real minutes, so its times move on the clock when the clock changes. `from` fixes its
  rhythm and is not a start: times exist on both sides of it, so a clock that was ahead when the task was saved
  does not silence it.
- `dueTime` gives nothing while `handledUntil` is later than now. `list` repairs that state in the file. A time
  handled before the clock went back is due again when the clock reaches it a second time.
- `save`, and the repair in `list`, move `handledUntil` by themselves. `record` writes what it is given, so a
  caller can put an earlier moment back.
- The store keeps no tasks in memory: each operation waits for the one before it and reads the file again.
  Creating the store reads nothing and cannot fail.
- `runs` is in the order of recording, the newest last. A `running` run is never dropped from it. A time skipped
  during a run is therefore recorded after that run, although the run ends later.
- `scheduled-tasks.json` is `{schemaVersion: 1, tasks}` and is read strictly.
- There is one `ScheduledTaskStore` in the process: its order of changes belongs to the instance.
- The switch in the list and the editor send the whole task. Both hold a task in Bypass only after the user
  confirmed it, so both send `acknowledged`.
- The editor keeps the fields of all three kinds of time, and an interval that stays the same keeps its `from`.
- Whether a one-time task still has its time ahead is judged when the user saves or uses the switch, not when
  the page was drawn.
- A new task follows the permission mode of its workbench, with Ask for Bypass, until the user chooses a mode.
- The scheduler compares the clock with the times at each check, every 30 seconds. No timer runs to a time, so
  sleep and a changed clock need no handling of their own.
- The main process keeps the time zone that it has seen first. Whoever computes a local time there takes the
  moment from `localNow` in host-ports.ts, which makes it use the current zone. On Windows this works only in
  Electron, where Chromium keeps the zone of the process current. A page that stays open shows the next times in
  the new zone once it loads the list again.
- After a change to a zone further east, a time that already passed there counts as missed when it is later than
  `handledUntil`. A one-time task that was saved after that moment has no next time and never runs.
- The handled moment, the switch of a one-time task and the run `running` are one record, written before the
  workbench opens. Only a refusal at the turn limit takes them back, and not when the user retimed the task.
- A check decides from the list it read. The record of a start or a skip looks again whether the task is on and
  the time not handled, so an edit of the user that arrives meanwhile wins and nothing is written.
- A run never waits for its turn inside `SessionsHost.run`, which would block the user in that workbench. The
  lease is held until the turn has ended, also during an approval, so VERA installs no update meanwhile.
- The turn takes the ordinary way: `SessionService.create` with the mode of the task, then `sendConfigured`.
  A `null` role is left out, because `role: null` would mean no role instead of the role of the workbench.
- Whether a run is active is known only in memory. A stored `running` run that is not active in this process is
  recorded as `interrupted` at the next check, also when its result could not be written.
- What waits for a free turn is in memory only; the file says nothing about it, and after a restart the time is
  judged again by its delay.
- The sessions to archive are chosen when the start is recorded, before the store drops the oldest run. A
  session whose run left the history in another way, because the new run did not complete or many times were
  skipped, is never archived.

## Key behaviors

- REQ-DATA-9b92fd7f — tasks and their history stay in the application data of the user.
- REQ-DATA-9abb4cf2 — a task outside its contract is refused: name 1-40, prompt 1-100,000 and not blank,
  15-1440 minutes, at least one day, at most 50 tasks.
- REQ-DATA-39cfa6ab — the last 20 runs are kept, the active one always.
- REQ-FUNC-473a0adc — the next time of a task.
- REQ-FUNC-84655c34 — one due time after missed times.
- REQ-FUNC-00349484 — a new, retimed or enabled task counts its times from now.
- REQ-FUNC-9bbcdd9c — tasks go on after the clock was set back.
- REQ-FUNC-d973fada — a change to an unknown task is refused.
- REQ-REL-0fa4d258 — a damaged file is reported and left as it is.
- REQ-REL-cae6c3de — a failed write keeps the previous tasks.
- REQ-REL-86cdd9a9 — overlapping changes are applied one after another.
- REQ-FUNC-0bd3cf1d — checks every 30 seconds, at the start, on wake and on request.
- REQ-FUNC-6597d865 — after a change of the time zone, the times count in the new zone.
- REQ-FUNC-4738e273, REQ-FUNC-3690e274 — one run per due time; a one-time task turns off.
- REQ-FUNC-b69d40d1, REQ-FUNC-5f41b9c8 — a time more than 10 minutes ago is missed: one run, or one `skipped`
  record for a task that does not run missed times.
- REQ-FUNC-a754cfce — a time during the active run of the same task is `skipped`.
- REQ-FUNC-945270e9, REQ-REL-5efdb924 — at the turn limit a due task waits, without a record, and keeps its
  reason.
- REQ-FUNC-602f915c, REQ-FUNC-1f7032c2, REQ-FUNC-c223c64b — a run at once, and when it is refused.
- REQ-FUNC-359b06e2, REQ-FUNC-00803231, REQ-SEC-7067a511 — a new session in the workbench of the task, beside
  the window, in the permission mode of the task.
- REQ-FUNC-7dc765db — a role or reasoning level that no longer exists gives the default.
- REQ-FUNC-748b0f70, REQ-REL-0d8babc8, REQ-REL-0263c36d — the result of each run, with the error of a failed one.
  `workbench.missing` and `workbench.readOnly` are the message keys for the folder of the task.
- REQ-FUNC-f4b22a31, REQ-UX-264c30ae — a failed run is announced once; a click opens its session.
- REQ-FUNC-0cea85a6 — after a completed run, the sessions of the completed runs in the history that are older
  than the newest ten are archived, except one with another message of the user.
- REQ-REL-ab9c70b2 — nothing starts while VERA quits, and an active run is recorded as `stopped`.
- REQ-REL-3abd8da4, REQ-REL-02920e54 — a file that cannot be read, or an edited or deleted task, stops neither
  the scheduler nor a run. A repeated failure of the check is logged once.

- REQ-UX-f27b4f43, REQ-UX-070badd3 — the sidebar opens the page as a detour, like Plugins; unsaved edits ask.
- REQ-UX-c54b3990, REQ-UX-3bc8ac79, REQ-UX-85e66d7e, REQ-UX-4882f2f1 — the list, kept current; the damaged file by
  name; the limit of tasks.
- REQ-UX-9af57ff9 — a time skipped during a run does not take the place of that run in the list.
- REQ-UX-d92e8504, REQ-UX-81ec5afa, REQ-UX-f29f9b76 — switch, Run now, Delete with a confirmation.
- REQ-UX-455da9eb, REQ-UX-db632918, REQ-UX-6022f25e, REQ-UX-eb7b5b62 — the draft of the editor, its proposed
  values, the order of the days, a one-time task in the past.
- REQ-UX-33b9d601, REQ-SEC-36900005 — Bypass, or another workbench for a task in Bypass, is confirmed; the main
  process denies a save without it.
- REQ-UX-310c213c, REQ-UX-612b1527, REQ-UX-5e0d5ad1 — the last runs, their sessions, and a session that is gone.
- REQ-UX-020280fe — the notice while closing the window would end VERA, not shown without a system tray.

## Files

Paths below are relative to 05_Software.

- src/libraries/shared/src/scheduled-tasks.ts — contract, limits and the two time functions.
- src/libraries/shared/src/scheduled-tasks.test.ts — times in Europe/Bucharest and America/Nuuk, the limits.
- src/libraries/core/src/schedule/store.ts — the file, its order of changes and its repair after a clock change.
- src/libraries/core/src/schedule/store.test.ts — the store with a replaced `FileAccess` and clock.
- src/apps/desktop/src/main/task-scheduler.ts — when a run starts, its record, the order of its steps.
- src/apps/desktop/src/main/task-scheduler.test.ts — fake timers, the real store, a replaced workbench.
- src/apps/desktop/src/main/scheduled-runs.ts — one run on a workbench lease, and archiving.
- src/apps/desktop/src/main/scheduled-runs.replay.test.ts — scheduler, runtimes and sessions with a scripted
  model in temporary workbenches.
- src/apps/desktop/src/main/index.ts — start with the window after the credentials, wake, notification, quit.
- src/apps/desktop/src/main/host-ports.ts and its test — the clock, and the time zone after a change.
- src/apps/desktop/src/main/schedule-channels.ts and its test — the handlers of the page.
- src/apps/desktop/src/renderer/components/scheduled-tasks.tsx — the page and its list.
- src/apps/desktop/src/renderer/components/scheduled-task-editor.tsx — the editor and the last runs.
- src/apps/desktop/src/renderer/components/scheduled-task-when.tsx — the fields of the time and their draft.
- src/apps/desktop/src/renderer/components/scheduled-task-run.tsx — the result of a run and the errors of a task.
  A `running` run whose session waits for the user shows Needs approval or Needs answer (REQ-UX-50fa7c93); the page
  takes that from the session activity of `App`, the stored result stays `running`.
- src/apps/desktop/src/renderer/lib/schedule-format.ts — times in words, in the interface language.
- src/apps/desktop/src/renderer/components/scheduled-tasks.test.ts — list and editor with a replaced API;
  scheduled-tasks-app.test.ts — the page in the whole app with the mock API (renderer/mocks/schedule.ts).
- tests/e2e/scheduled-tasks.spec.ts — the built app with a scripted model.
- help/{en,ro,de,fr}/scheduled-tasks.md — the help page, also opened by F1 on the page.
