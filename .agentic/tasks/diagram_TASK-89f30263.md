# TASK-89f30263 diagrams

## Structure

Changed: document tool projection, read budgeting and grounding evaluator.
Reused: existing reference validation and model gateway.

```mermaid
flowchart LR
    result["Document result"] --> projection["Agent citation projection"]
    projection --> bounds["Bounded tool result"]
    bounds --> gateway["Model gateway"]
    bounds --> eval["Grounding A/B"]
```

## Sequence

```mermaid
sequenceDiagram
    participant T as Document tool
    participant R as Document result
    participant M as Model gateway
    T->>R: Obtain issued reference
    R-->>T: Return exact locator and bounded evidence
    T->>M: Supply locator and copyable citation
```

## State

Not drawn: this is a projection with no new lifecycle or persisted state.
