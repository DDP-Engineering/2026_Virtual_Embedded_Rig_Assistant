# TASK-67a75a41 diagrams

Illustrates `## Design` in `TASK-67a75a41.md`. The Design text is authoritative.

## Structure

Changed: MemoryNotes, workbenchMemory, SessionsHost, SessionService, MemoryProposals and MemoryNotesRepository. Reused: useConfirmation, SessionHub and SQLite.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    ui["MemoryNotes"]:::changed --> dialog["useConfirmation"]
    ui ==> ipc["workbenchMemory"]:::changed
    ipc ==> host["SessionsHost"]:::changed
    host ==> sessions["SessionService"]:::changed
    sessions ==> proposals["MemoryProposals"]:::changed
    host ==> repo["MemoryNotesRepository"]:::changed
    proposals ==> repo
    proposals --> hub["SessionHub"]
    repo --> db[("SQLite")]
    hub --> db
```

## Sequence

```mermaid
sequenceDiagram
    participant UI as MemoryNotes
    participant IPC as workbenchMemory
    participant Reset as MemoryProposals
    participant DB as SQLite
    UI->>UI: Confirm the saved note count
    UI->>IPC: workbench.memory.reset(scope, expectedCount)
    IPC->>IPC: Verify workbench and lease
    IPC->>Reset: Reset the owning workbench
    Reset->>DB: Verify write access and count
    Reset->>DB: Delete notes and record expired receipts atomically
    DB-->>Reset: Commit
    Reset->>Reset: Release waiters and publish expirations
    Reset-->>UI: Refresh the note list
```

## State

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Expired: confirmed reset commits
    Pending --> Pending: reset rolls back or is declined
    Expired --> [*]: approval is rejected
```
