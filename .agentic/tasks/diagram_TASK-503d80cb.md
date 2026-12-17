# TASK-503d80cb diagrams

Illustrates the design in [TASK-503d80cb](TASK-503d80cb.md).

## Structure

The Git panel changes. The inline form replaces the dialog. The viewer and Git service keep their interfaces.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    panel["Git panel"]:::changed --> form["Inline comparison form"]:::added
    panel -.-> dialog["Comparison dialog"]:::removed
    panel --> viewer["Document viewer"]
    panel --> git["Git comparison service"]
    form --> git
```

## Sequence

```mermaid
sequenceDiagram
    actor User
    participant Panel as Git panel
    participant Git as Git service
    participant Viewer as Document viewer
    User->>Panel: Select Compare
    Panel->>Git: Request available revisions
    Git-->>Panel: Return selectable revisions
    User->>Panel: Submit comparison
    Panel->>Git: Compare revisions
    Git-->>Panel: Return result
    User->>Panel: Select a file
    Panel->>Viewer: Open Git preview
    User->>Panel: Select Local changes
    Panel->>Viewer: Close active comparison preview if unpinned
```

## State

```mermaid
stateDiagram-v2
    [*] --> Local
    Local --> Form: Compare with no applied result
    Local --> Result: Return to applied comparison
    Form --> Result: Submit or cancel editing an applied comparison
    Form --> Local: Switch modes or cancel first comparison
    Result --> Form: Edit comparison
    Result --> Local: Local changes
```
