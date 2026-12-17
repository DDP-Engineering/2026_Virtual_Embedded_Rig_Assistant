# TASK-5d325d88 diagrams

Illustrates the Design in TASK-5d325d88.md.

## Structure

Changed: Composer, session send IPC, SessionService. Reused: staged admission and SQLite.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed fill:#ffe4e4,stroke:#9c3333
    Composer["Composer"]:::changed ==>|optional draft configuration| IPC["session.send"]:::changed
    IPC ==> Service["SessionService"]:::changed
    Service ==>|configured turn| Admission["Staged admission"]
    Admission --> DB["SQLite"]
```

## Sequence

```mermaid
sequenceDiagram
    participant User
    participant Composer
    participant Core as SessionService
    User->>Composer: Edit text and next-turn settings during streaming
    Core-->>Composer: Active turn ends
    User->>Composer: Send
    Composer->>Core: Admit text and selected settings together
    Core-->>Composer: Accepted turn and message IDs
```

## State

```mermaid
stateDiagram-v2
    [*] --> Editable
    Editable --> WaitingForIdle: active turn and changes staged
    WaitingForIdle --> Editable: turn ends or settings restored
    Editable --> Sending: explicit Send
    Sending --> Editable: admitted or rejected
```
