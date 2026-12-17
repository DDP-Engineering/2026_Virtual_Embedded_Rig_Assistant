# TASK-b8a98c02 diagrams

Illustrates `## Design` in `TASK-b8a98c02.md`.

## Structure

New: GitReview, BranchReviewService. Changed: GitReader, ChangesTab, SessionService. Reused: PatchDocument, GitDiffService and SQLite.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    files["GitReview"]:::added ==> service["BranchReviewService"]:::added
    files ==> patch["PatchDocument"]
    files ==> local["GitDiffService"]
    service ==> git["GitReader"]:::changed
    changes["ChangesTab"]:::changed --> session["SessionService"]:::changed
    session --> db[("SQLite")]
```

## Sequence

```mermaid
sequenceDiagram
    participant Files as GitReview
    participant Main as BranchReviewService
    participant Git as GitReader
    Files->>Main: Open catalogue for active lease
    Main->>Git: Read local snapshotted refs and HEAD
    Git-->>Main: Labels and immutable OIDs
    Main-->>Files: Masked labels and opaque handles
    Files->>Main: Select branch handle
    Main->>Git: Compare pinned tip to pinned HEAD
    Git-->>Main: Scoped changed files
    Main-->>Files: Masked paths and comparison handle
    Files->>Main: Select file in comparison
    Main->>Git: Read exact bounded patch
    Main-->>Files: Masked patch or typed notice
```

## State

```mermaid
stateDiagram-v2
    [*] --> Catalogue
    Catalogue --> Comparison: Select issued branch
    Comparison --> Patch: Select admitted file
    Patch --> Comparison: Select another file or branch
    Comparison --> Catalogue: Refresh
    Catalogue --> Retired: Activation closes
    Comparison --> Retired: Activation closes
    Patch --> Retired: Activation closes
```
