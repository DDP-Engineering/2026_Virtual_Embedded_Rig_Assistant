# TASK-b61365ca diagrams

Illustrates `## Design` in `TASK-b61365ca.md`. The Design text is authoritative.

## Structure

Added: `branch.ts`, `session-title.ts`, `durable.test-support.ts`. Changed: `SessionService`, `EventsRepository`,
`ReferenceRuntime`, `sessionEventSchema`, the reducer. Unchanged: `SessionHub`, `TodosRepository`, the database.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    service["SessionService.branch"]:::changed ==> branch["branch.ts"]:::added
    service ==> title["session-title.ts"]:::added
    service --> hub["SessionHub"]
    service --> todos["TodosRepository"]
    service --> events["EventsRepository"]:::changed
    service --> runtime["ReferenceRuntime"]:::changed
    branch ==> db[("events, messages")]
    hub --> db
    hub --> reducer["foldSessionEvents"]:::changed
    hub --> schema["sessionEventSchema"]:::changed
    tests["branch.test.ts"]:::added ==> support["durable.test-support.ts"]:::added
```

## Sequence

```mermaid
sequenceDiagram
    participant Caller
    participant SessionService
    participant SessionHub
    participant SQLite
    Caller->>SessionService: branch(id, beforeTurnId, takeMessage)
    SessionService->>SessionHub: peek(id)
    SessionHub-->>SessionService: snapshot with history and turnId
    Note over SessionService,SQLite: one transaction
    SessionService->>SQLite: insert the session row
    SessionService->>SQLite: copy events and messages below the cut
    SessionService->>SessionHub: record withdrawn messages, session.branched, session.updated
    SessionHub->>SQLite: append the events
    SessionService-->>Caller: summary of the branch and the message left out
```

## State

Not drawn: no status or lifecycle changes; a branch starts as an ordinary idle session.
