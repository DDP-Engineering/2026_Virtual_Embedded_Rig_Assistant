# TASK-30907d4e diagrams

Illustrates the Design in TASK-30907d4e.md.

## Structure

Changed: session reducer and SessionInspector. Reused: usage events and host openExternal.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed fill:#f9dddd,stroke:#a4262c
    Events["usage.updated"] --> Fold["SessionState reducer"]:::changed
    Fold ==> Dialog["SessionInspector"]:::changed
    Dialog ==> Open["app.openExternal"]
```

## Sequence

```mermaid
sequenceDiagram
    participant User
    participant SessionInspector
    participant openExternal
    User->>SessionInspector: Select View usage in ChatGPT
    SessionInspector->>openExternal: Open fixed ChatGPT usage URL
    openExternal-->>SessionInspector: Success or failure
```

## State

Not drawn: the dialog lifecycle and provider connection states are unchanged.
