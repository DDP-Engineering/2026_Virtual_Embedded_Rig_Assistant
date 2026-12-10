# TASK-11dd38d4 diagrams

Illustrates `## Design` in `TASK-11dd38d4.md`. The Design text is authoritative.

## Structure

Added: OpenAiRateLimits store, IPC channel, OpenAiRateLimits panel. Changed: ProviderSettings and gateway fetch. Reused: pinned Responses SDK.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    sdk["Responses SDK"] --> fetch["gateway fetch"]:::changed
    fetch ==> store["OpenAiRateLimits store"]:::added
    settings["ProviderSettings"]:::changed ==> store
    ui["OpenAiRateLimits panel"]:::added ==> channel["providers.openaiRateLimits"]:::added
    channel ==> store
```

## Sequence

```mermaid
sequenceDiagram
    participant G as gateway fetch
    participant H as OpenAI Responses HTTP
    participant S as OpenAiRateLimits store
    participant U as OpenAiRateLimits panel
    G->>S: Begin observation for model
    G->>H: Existing inference POST
    H-->>G: SSE response headers
    G->>S: Observe if entry still belongs to request
    S-->>U: App refresh for exact model
    U->>S: Read exact model through IPC
    S-->>U: Snapshot or null
```

## State

```mermaid
stateDiagram-v2
    [*] --> Unavailable
    Unavailable --> Observed: Valid field received
    Observed --> Stale: Group reset time reached
    Stale --> Observed: New response with future reset
    Observed --> Unavailable: No usable fields or credential mutation
    Stale --> Unavailable: No usable fields or credential mutation
```
