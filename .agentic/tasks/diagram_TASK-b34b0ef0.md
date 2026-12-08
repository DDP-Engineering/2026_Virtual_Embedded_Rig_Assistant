# TASK-b34b0ef0 diagrams

The task design is authoritative.

## Structure

Changed: live session composition and agent runtime. Added: turn-local offer.
Reused: the authorized registry and model gateway.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    host["Live session composition"]:::changed --> run["Agent runtime"]:::changed
    registry["Authorized tool registry"] --> run
    run --> offers["Turn-local offer"]:::added
    run --> gateway["Model gateway"]
```

## Sequence

```mermaid
sequenceDiagram
    participant R as Agent runtime
    participant O as Turn-local offer
    participant M as Model gateway
    R->>O: Select eligible definitions
    R->>M: Send starter schemas and discovery
    M-->>R: Request discovery
    R->>O: Publish discovery result
    R->>M: Send expanded eligible schemas and names
    M-->>R: Call the specialist tool
    R->>R: Check current availability and permissions
```

## State

```mermaid
stateDiagram-v2
    [*] --> Compact: Start live turn
    Compact --> Expanded: Publish successful discovery
    Compact --> [*]: Finish turn
    Expanded --> [*]: Finish turn
```
