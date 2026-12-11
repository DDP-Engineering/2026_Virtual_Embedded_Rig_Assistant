# TASK-f50a9dd4 diagrams

The [design](TASK-f50a9dd4.md#design) defines the shared session lifetime.

## Structure

The CLI host and its scoped handle are new. The headless run adapter and terminal command and renderer change. SessionService and WorkbenchService keep their existing responsibilities.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    chat["terminalCommand"]:::changed --> host["withSessionHost"]:::added
    run["runTurn"]:::changed --> host
    host --> workbench["WorkbenchService"]
    host --> core["SessionService"]
    host --> handle["CliSession"]:::added
    handle --> screen["Terminal renderer"]:::changed
```

## Sequence

```mermaid
sequenceDiagram
    actor Engineer
    participant UI as Terminal
    participant Host as CLI session host
    participant S as SessionService
    UI->>Host: Open selected workbench
    Host->>S: Create or select session
    loop Each turn
        Engineer->>UI: Submit prompt
        UI->>Host: Send on bound handle
        Host->>S: Send in same session
        S-->>UI: Projected events and completion
    end
    Engineer->>UI: Exit
    UI-->>Host: Release terminal
    Host->>S: Unsubscribe and close
    Host->>Host: Release workbench and workers
```

## State

```mermaid
stateDiagram-v2
    [*] --> Editing: open workbench
    Editing --> Running: submit
    Running --> Waiting: decision requested
    Waiting --> Running: engine settles decision
    Running --> Editing: completed or cancelled
    Waiting --> Editing: cancelled
    Editing --> Closed: exit
    Running --> Closed: exit and drain
    Waiting --> Closed: exit and drain
    Closed --> [*]
```
