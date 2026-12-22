# Scheduled tasks

## Routing

Select for scheduled tasks: `ScheduledTask`, `TaskWhen`, `nextTime`, `dueTime`, `handledUntil`, task runs,
`ScheduledTaskStore`, `scheduled-tasks.json`. Start with
05_Software/src/libraries/shared/src/scheduled-tasks.ts and src/libraries/core/src/schedule/store.ts; the
focused tests sit beside them. [Application data](app-data.md) owns `FileAccess` and the folder,
[sessions](sessions.md) the turns. The periodic checks of updates and of the plugin catalog belong to
[updates](updates.md) and [the plugin catalog](plugins-catalog.md).

## Purpose and boundaries

A scheduled task is a prompt with a workbench, a time and the settings of its turn. Shared owns the contract
and the pure functions that answer when a task is due. Core owns the file that keeps the tasks and the history
of their runs. The library stores tasks and answers questions about them; it starts no turn, and no process of
VERA opens the store.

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
- `new ScheduledTaskStore({files, userData, now})`: `list()`, `save(input)` for the user's edits,
  `record(id, change)` for `enabled`, `handledUntil` and `runs`, `delete(id)`.
- Errors: `INVALID` for a task outside the contract or beyond the 50th, `NOT_FOUND` for an unknown id,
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
- `runs` is in the order of recording, the newest last. A `running` run is never dropped from it.
- `scheduled-tasks.json` is `{schemaVersion: 1, tasks}` and is read strictly.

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

## Files

Paths below are relative to 05_Software.

- src/libraries/shared/src/scheduled-tasks.ts — contract, limits and the two time functions.
- src/libraries/shared/src/scheduled-tasks.test.ts — times in Europe/Bucharest and America/Nuuk, the limits.
- src/libraries/core/src/schedule/store.ts — the file, its order of changes and its repair after a clock change.
- src/libraries/core/src/schedule/store.test.ts — the store with a replaced `FileAccess` and clock.
