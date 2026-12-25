# TASK-ec04e27e diagrams

Illustrates `## Design` in `TASK-ec04e27e.md`. The Design text is authoritative.

Node map: added `prefixFingerprints`, `EventsRepository.cacheKey`, `ContextCompactor.cacheKey`; changed `writeBranch`,
`moveStoredImages`, `session.branched`, `SessionService.compactor`, `contextGateway`, `LlmRequest`, `createPiAiGateway`; unchanged pi-ai.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    write["writeBranch"]:::changed --> event[("session.branched")]:::changed
    write ==> key["EventsRepository.cacheKey"]:::added
    write --> move["moveStoredImages"]:::changed
    move ==> prefix["prefixFingerprints"]:::added
    key ==> event
    compactor["SessionService.compactor"]:::changed ==> key
    compactor ==> kept["ContextCompactor.cacheKey"]:::added
    context["SessionService.contextGateway"]:::changed ==> kept
    context --> request["LlmRequest"]:::changed
    request --> gateway["createPiAiGateway"]:::changed
    gateway --> pi["pi-ai"]
```

## Sequence

```mermaid
sequenceDiagram
    participant Service as SessionService
    participant Events as EventsRepository
    participant Gateway as createPiAiGateway
    participant Pi as pi-ai
    participant Provider
    Service->>Events: cacheKey(branch ID), once per session
    Events-->>Service: ID of the first original
    Service->>Gateway: stream with sessionId and cacheKey
    Gateway->>Pi: cacheKey as the session ID
    Pi->>Provider: prompt_cache_key and session-id
    Provider-->>Service: usage with cached tokens
```

## State

Not drawn: no lifecycle or status field changes.
