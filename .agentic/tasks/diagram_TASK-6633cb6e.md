# Workbench memory storage

## Structure

```mermaid
flowchart LR
  S[Shared memory contract] --> W[Workbench service]
  W --> R[Memory notes repository]
  R --> D[(Workbench SQLite)]
  D --> F[Memory FTS5 index]
```

## Sequence

```mermaid
sequenceDiagram
  participant H as Owning host
  participant R as Notes repository
  participant D as Workbench database
  H->>R: Draft, actor, optional revision
  R->>H: Verify database and write ownership
  R->>D: Commit guarded note change
  D-->>R: Note and index state
  R-->>H: Canonical note
```

## State

```mermaid
stateDiagram-v2
  [*] --> Saved: Create
  Saved --> Saved: Update current revision
  Saved --> Saved: Source session deleted
  Saved --> [*]: Delete current revision
```
