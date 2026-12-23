# TASK-ecfa4210 diagrams

Illustrates `## Design` in `TASK-ecfa4210.md`. The Design text is authoritative.

## Structure

Added: `ScheduledTasks`, `ScheduledTaskEditor`, `scheduleChannels`. Changed: `App`, `Shell`, `PermissionPicker`, `ScheduledTaskStore`, `WorkbenchService`, `main/index.ts`. Unchanged: `TaskScheduler`.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    shell["Shell"]:::changed ==> app["App detour"]:::changed
    app ==> page["ScheduledTasks"]:::added
    page ==> editor["ScheduledTaskEditor"]:::added
    editor ==> picker["PermissionPicker"]:::changed
    page ==>|"schedule.*"| channels["scheduleChannels"]:::added
    editor ==>|"schedule.workbench, schedule.reasoning, schedule.save"| channels
    channels ==> store["ScheduledTaskStore"]:::changed
    channels ==>|"check, runNow"| scheduler["TaskScheduler"]
    channels ==>|"configuration"| bench["WorkbenchService"]:::changed
    scheduler --> store
    store ==>|"changed"| main["main/index.ts"]:::changed
    main ==>|"schedule.changed, schedule.show"| app
```

## Sequence

```mermaid
sequenceDiagram
    participant editor as ScheduledTaskEditor
    participant channels as scheduleChannels
    participant store as ScheduledTaskStore
    participant scheduler as TaskScheduler
    participant page as ScheduledTasks
    editor->>channels: schedule.save (acknowledged for Bypass)
    channels->>store: save
    store-->>page: schedule.changed
    page->>channels: schedule.list
    channels->>scheduler: check
    channels-->>editor: stored task
    scheduler->>store: record (run started, run ended)
    store-->>page: schedule.changed
```

## State

Not drawn: the change adds no lifecycle; the runs of a task keep the states of SCH-02.
