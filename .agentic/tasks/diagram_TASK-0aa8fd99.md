# TASK-0aa8fd99 diagrams

Illustrates `## Design` in `TASK-0aa8fd99.md`. The Design text is authoritative.

## Structure

New: Import chats page, local source reader. Changed: Desktop IPC, workbench leases, session service. Reused: workbench event store.

```mermaid
flowchart LR
    Page[Import chats page] --> IPC[Desktop IPC]
    IPC --> Reader[Local source reader]
    IPC --> Lease[Workbench lease]
    Lease --> Session[Session service]
    Session --> Events[Workbench event store]
```

## Sequence

```mermaid
sequenceDiagram
    participant User
    participant Page as Import chats page
    participant Host as Desktop main
    participant Workbench as Destination workbench
    User->>Page: Open Import chats
    Page->>Host: List local sources and destinations
    Host-->>Page: Metadata and selection handles
    User->>Page: Confirm destination and selection
    Page->>Host: Submit selected handles
    Host->>Workbench: Write transcript and unique source marker
    Workbench-->>Host: Import or duplicate outcome
    Host-->>Page: Per-conversation results
```

## State

```mermaid
stateDiagram-v2
    [*] --> Discovering
    Discovering --> Selectable: Metadata available
    Discovering --> Unavailable: Discovery failed
    Unavailable --> Discovering: Refresh
    Selectable --> Importing: Confirm selection
    Importing --> Results: Per-conversation outcomes
    Results --> Selectable: Change selection
```
