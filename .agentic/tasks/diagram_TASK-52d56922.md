# TASK-52d56922 diagrams

Illustrates `## Design` in `TASK-52d56922.md`. The Design text is authoritative.

Classes: added = `scheduled-tasks.ts`, `ScheduledTaskStore`, `scheduled-tasks.json`; unchanged = `FileAccess`, reused schemas.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    schemas["session, providers, settings schemas"]
    contract["shared scheduled-tasks.ts: schemas, nextTime, dueTime"]:::added
    store["core ScheduledTaskStore"]:::added
    files["FileAccess"]
    file[("scheduled-tasks.json")]:::added
    contract ==> schemas
    store ==> contract
    store ==> files
    files ==> file
```

## Sequence

```mermaid
sequenceDiagram
    participant Caller
    participant Store as ScheduledTaskStore
    participant Files as FileAccess
    Caller->>Store: save, record or delete
    Note over Store: waits for the change before it
    Store->>Files: read scheduled-tasks.json
    Files-->>Store: content
    alt content is damaged
        Store-->>Caller: INVALID, schedule.fileDamaged
    else content is valid
        Store->>Files: writeAtomic with the changed list
        Files-->>Store: written, or the write's error
        Store-->>Caller: the task, or the error
    end
```

## State

Not drawn: the results of a run are only stored here; #454 owns their transitions.
