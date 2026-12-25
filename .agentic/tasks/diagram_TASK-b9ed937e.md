# TASK-b9ed937e diagrams

Illustrates `## Design` in `TASK-b9ed937e.md`. The Design text is authoritative.

## Structure

Added: `branch-files.test.ts`. Changed: `SessionService`, `branch.ts`, `composer-images.ts`, `ArtifactStore`, `compaction.ts`,
`message-images.ts`, `runtime.ts`, `sessionEventSchema`, the reducer. Unchanged: `WriteQueue`, `readGuardedFile`, the database.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    service["SessionService.branch"]:::changed ==> queue["WriteQueue"]
    service --> branch["branch.ts"]:::changed
    service ==> images["composer-images.ts"]:::changed
    service ==> store["ArtifactStore"]:::changed
    images --> guarded["readGuardedFile"]
    images ==> folder1[(".vera/attachments")]
    store ==> folder2[(".vera/artifacts")]
    branch ==> compaction["compaction.ts"]:::changed
    branch ==> history["message-images.ts, runtime.ts: the history a turn builds"]:::changed
    branch --> db[("events, messages, tool_calls, artifacts")]
    branch --> schema["sessionEventSchema and reducer"]:::changed
    tests["branch-files.test.ts"]:::added ==> service
```

## Sequence

```mermaid
sequenceDiagram
    participant Caller
    participant SessionService
    participant WriteQueue
    participant Files as attachments and artifacts
    participant SQLite
    Caller->>SessionService: branch(id, beforeTurnId, takeMessage)
    SessionService->>SessionService: check the original
    SessionService->>WriteQueue: run
    WriteQueue->>SessionService: check the original, fix the cut
    SessionService->>SQLite: which images and artifacts lie before the cut
    SessionService->>Files: copy them into the folders of the branch
    Note over SessionService,SQLite: one transaction
    SessionService->>SessionService: check the original again
    SessionService->>SQLite: copy events, messages and capture rows, replace the image folder
    SessionService->>SQLite: artifact rows, artifact.saved, session.branched, session.updated
    alt any error
        SessionService->>Files: remove the two folders of the branch
        SessionService-->>Caller: error
    else
        SessionService-->>Caller: summary of the branch and the message left out
    end
```

## State

Not drawn: no status or lifecycle changes; a branch starts as an ordinary idle session.
