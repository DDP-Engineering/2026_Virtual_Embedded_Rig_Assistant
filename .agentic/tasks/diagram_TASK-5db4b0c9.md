# TASK-5db4b0c9 diagrams

Illustrates `## Design` in `TASK-5db4b0c9.md`. The Design text is authoritative.

## Structure

Changed terminal-preview, terminal-controls, profile-terminal, updates and service.
Added terminal-history, terminal-experience and terminal-import.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    view["terminal-preview"]:::changed ==> viewport["terminal-history"]:::added
    view --> controls["terminal-controls"]:::changed
    controls ==> panels["terminal-experience"]:::added
    panels ==> host["profile-terminal"]:::changed
    host ==> updater["updates"]:::changed
    host ==> reader["terminal-import"]:::added
    host --> sessions["service"]:::changed
```

## Sequence

```mermaid
sequenceDiagram
    participant cli as terminal-experience
    participant host as profile-terminal
    participant file as terminal-import
    participant service as service
    cli->>host: Review source
    host->>file: Validate and hash
    host-->>cli: Review with token
    cli->>host: Confirm token
    host->>file: Validate digest
    host->>service: Import transcript
    host-->>cli: New binding with history
```

## State

```mermaid
stateDiagram-v2
    [*] --> Following
    Following --> Reading: PageUp
    Reading --> Reading: Stream
    Reading --> Following: Ctrl+End or reach bottom
```
