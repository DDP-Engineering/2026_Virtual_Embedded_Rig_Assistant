# TASK-0f1bbf25 diagrams

Illustrates `## Design` in `TASK-0f1bbf25.md`.

## Structure

Changed: SessionInspector, ProviderSettings. Added: MiniMaxQuota, quota IPC, host transport. Unchanged: saved credential store, provider service.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    Inspector[SessionInspector]:::changed --> Panel[MiniMaxQuota]:::added --> IPC[Quota IPC]:::added
    IPC --> Settings[ProviderSettings]:::changed
    Settings --> Store[Credential store]
    Settings --> Transport[Host quota transport]:::added --> Service[International MiniMax]
```

## Sequence

```mermaid
sequenceDiagram
    participant UI as MiniMaxQuota
    participant Host as ProviderSettings / host quota transport
    participant Service as International MiniMax
    UI->>Host: Saved connection ID and observation UUID
    Host->>Host: Resolve saved key and revision
    Host->>Service: Fixed bounded GET
    Service-->>Host: Quota response
    Host->>Host: Validate and recheck scope
    Host-->>UI: Normalized windows or generic failure
    UI->>UI: Apply only the current result
```

## State

```mermaid
stateDiagram-v2
    [*] --> Loading: Open eligible connection
    Loading --> Loaded: Current result accepted
    Loading --> Failed: Current request fails
    Failed --> Loading: Retry
    Failed --> Loading: Eligible scope changes
    Loaded --> Loading: Eligible scope changes and clear values
    Loading --> Loading: Eligible scope changes and ignore old result
    Loaded --> [*]: Close or switch away
    Loading --> [*]: Close or switch away
    Failed --> [*]: Close or switch away
```
