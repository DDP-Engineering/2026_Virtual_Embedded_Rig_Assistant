# TASK-b916533b diagrams

Illustrates `## Design` in `TASK-b916533b.md`.

## Structure

Changed: GitReview, BranchReviewService, GitReader and GitBranchPatchView. Reused: PatchDocument.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed fill:#fee2e2,stroke:#b91c1c
    files["GitReview"]:::changed ==> service["BranchReviewService"]:::changed
    service ==> git["GitReader"]:::changed
    files --> view["GitBranchPatchView"]:::changed
    view --> patch["PatchDocument"]
```

## Sequence

```mermaid
sequenceDiagram
    participant Files as GitReview
    participant Main as BranchReviewService
    participant Git as GitReader
    Files->>Main: Open commit catalogue for active lease
    Main->>Git: Enumerate bounded local HEAD history
    Main-->>Files: Masked IDs and opaque handles
    Files->>Main: Compare selected base and target handles
    Main->>Git: Compare pinned commit trees
    Main-->>Files: Masked rows and review handle
    Files->>Main: Select row via the shared patch path
    Main->>Git: Read exact bounded patch
    Main-->>Files: Masked patch or typed notice
```

## State

```mermaid
stateDiagram-v2
    [*] --> Catalogue
    Catalogue --> Comparison: Choose both issued handles
    Comparison --> Patch: Choose admitted row
    Comparison --> Catalogue: Refresh
    Catalogue --> Retired: Activation closes
    Comparison --> Retired: Activation closes
    Patch --> Retired: Activation closes
```
