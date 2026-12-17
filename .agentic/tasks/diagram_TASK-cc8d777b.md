# TASK-cc8d777b diagrams

## Structure

```mermaid
flowchart LR
  Model --> Tools[Memory tools]
  Tools --> Host[Owning session]
  Host --> Repository[Workbench notes repository]
  Host --> Hub[Session event store]
  Desktop --> IPC[Scoped proposal IPC]
  IPC --> Host
  Repository --> DB[(Workbench SQLite)]
  Hub --> DB
```

## Sequence

```mermaid
sequenceDiagram
  participant Agent
  participant Session
  participant Desktop
  participant DB
  Agent->>Session: Propose exact draft
  Session->>DB: Record proposal identity
  Session-->>Desktop: Proposal changed
  Desktop->>Session: Read exact live draft
  Desktop->>Session: Approve with proposal ID
  Session->>DB: Check revision, save note, and record receipt
  Session-->>Desktop: Approved receipt
  Session-->>Agent: Save outcome
```

## State

```mermaid
stateDiagram-v2
  [*] --> Pending
  Pending --> Approved: Exact approval and live policy
  Pending --> Rejected: User rejection
  Pending --> Expired: Stop, recovery, or policy change
  Pending --> Failed: Stale revision or failed write
  Approved --> Approved: Retry returns the recorded receipt
```
