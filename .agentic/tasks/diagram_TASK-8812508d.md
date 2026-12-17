# TASK-8812508d diagrams

Illustrates the design in [TASK-8812508d](TASK-8812508d.md).

## Structure

Added: MemorySettings, MemoryNotes, MemoryProposalCard and workbenchMemory. Changed: WorkbenchConfigForm and SessionWorkspace. Reused: MemoryNotesRepository and session memory routes.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    settings["MemorySettings"]:::added
    config["WorkbenchConfigForm"]:::changed --> notes["MemoryNotes"]:::added
    notes --> host["workbenchMemory"]:::added --> repository["MemoryNotesRepository"]
    chat["SessionWorkspace"]:::changed --> card["MemoryProposalCard"]:::added
    card --> session["session.memory routes"]
```

## Sequence

```mermaid
sequenceDiagram
    participant Notes as MemoryNotes
    participant Host as workbenchMemory
    participant Repo as MemoryNotesRepository
    Notes->>Host: Activate owned page and revision
    Host->>Repo: Read or mutate scoped note
    Repo-->>Host: Current note or conflict
    Host-->>Notes: Projected result
```

## State

```mermaid
stateDiagram-v2
    [*] --> Pending: Memory proposal
    Pending --> Approved: Save exact draft
    Pending --> Rejected: Reject
    Pending --> Expired: Authorization revoked
    Pending --> Failed: Stale or refused write
```
