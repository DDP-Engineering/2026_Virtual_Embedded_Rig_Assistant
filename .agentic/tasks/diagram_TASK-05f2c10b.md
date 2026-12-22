# TASK-05f2c10b diagrams

Illustrates `## Design` in `TASK-05f2c10b.md`. The Design text is authoritative.

Classes: added = `TaskScheduler`, `taskWorkbenches`; changed = `main/index.ts`, `SessionNotifications`, `workbench-runtimes.ts` (`sameWorkbench`); unchanged = `ScheduledTaskStore`, `TurnLimit`, `SessionsHost`, `SessionService`.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    index["main/index.ts: showDesktop, resume, before-quit"]:::changed
    scheduler["TaskScheduler"]:::added
    runner["taskWorkbenches"]:::added
    store["ScheduledTaskStore"]
    turns["TurnLimit"]
    runtimes["WorkbenchRuntimes, sameWorkbench"]:::changed
    host["SessionsHost.run"]
    service["SessionService"]
    notices["SessionNotifications.runFailed"]:::changed
    index ==> scheduler
    scheduler ==> store
    scheduler ==> turns
    scheduler ==> runner
    scheduler ==> notices
    runner ==> runtimes
    runner ==> host
    host --> service
```

## Sequence

```mermaid
sequenceDiagram
    participant Scheduler as TaskScheduler
    participant Store as ScheduledTaskStore
    participant Bench as TaskWorkbench
    participant Host as SessionsHost
    Scheduler->>Store: list
    Store-->>Scheduler: tasks
    Note over Scheduler: a task is due and a turn is free
    Scheduler->>Store: record handledUntil and the run (running)
    Store-->>Scheduler: task, older completed runs
    Scheduler->>Bench: open (lease)
    Scheduler->>Bench: start(task, title)
    Bench->>Host: run: create, rename, prepare, send
    Host-->>Bench: session, end of the turn (pending)
    Bench-->>Scheduler: sessionId, end
    Scheduler->>Store: record sessionId
    Note over Scheduler,Host: the turn runs, also while an approval waits
    Host-->>Scheduler: end: completed, stopped, limit or failed
    Scheduler->>Store: record the result
    Scheduler->>Bench: archive(older sessions), only after completed
    Scheduler->>Bench: release
```

## State

```mermaid
stateDiagram-v2
    state "waiting for a turn (memory only)" as waiting
    [*] --> waiting: due at the turn limit
    waiting --> running: a turn is free
    [*] --> running: due, or run at once
    [*] --> skipped: a run is active, or missed and runMissed is off
    running --> waiting: TURN_LIMIT, the run is taken back
    running --> completed: end
    running --> stopped: aborted, or VERA quits
    running --> limit: limit
    running --> failed: error, or it cannot start
    running --> interrupted: found by a later process
```
