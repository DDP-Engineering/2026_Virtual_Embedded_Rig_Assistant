# TASK-2219f7dc diagrams

Illustrates `## Design` in `TASK-2219f7dc.md`.

## Structure

App, GitReview and DocumentTabs change; GitReviewMenu is removed; the Git readers are reused.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    app["App"]:::changed ==> side["GitReview"]:::changed
    app -.-> menu["GitReviewMenu"]:::removed
    side --> git["Git IPC"]
    side --> tabs["DocumentTabs"]:::changed
```

## Sequence

```mermaid
sequenceDiagram
    participant U as User
    participant R as GitReview
    participant G as Git IPC
    participant D as DocumentTabs
    U->>R: Pick Compare branches and choose base
    R->>G: Request pinned comparison
    G-->>R: Changed-file rows
    U->>R: Pick a file
    R->>D: Open existing Git patch target
```

## State

```mermaid
stateDiagram-v2
    [*] --> NoReview
    NoReview --> Review: Choose a mode
    Review --> Review: Open patch; keep right panel unchanged
    Review --> Review: Switch mode or discard data on masking change
    Review --> [*]: Panel unmounts
```
