# TASK-326e752e diagrams

Illustrates the Design in TASK-326e752e.md.

## Structure

Changed: NotificationControls and SessionNotifications. Added: sample player. Reused: app subscription.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed fill:#ffe4e4,stroke:#9c3333
    Settings["NotificationControls"]:::changed ==>|preview| Player["Sample player"]:::added
    Main["SessionNotifications"]:::changed ==>|play event| Subscription["App subscription"]
    Subscription ==>|sound ID| Player
```

## Sequence

```mermaid
sequenceDiagram
    participant Main as SessionNotifications
    participant Native as Native notice
    participant App as Renderer
    Main->>Native: Show eligible silent notice
    Native-->>Main: First show callback
    Main->>App: Play saved sound ID when enabled
    App->>App: Play local library sample
```

## State

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Playing: valid sample requested
    Playing --> Playing: replace sample
    Playing --> Idle: end or playback failure
```
