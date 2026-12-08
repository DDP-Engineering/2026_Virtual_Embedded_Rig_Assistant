# TASK-700c01cb diagrams

## Structure

```mermaid
flowchart LR
    Prompt["Canonical citation instruction"] --> Model["Model"]
    Tools["Issued document citations"] --> Model
    Model --> Validator["Existing citation validation"]
```

## Sequence

```mermaid
sequenceDiagram
    participant V as VERA
    participant Q as Model
    participant T as Document tool
    V->>Q: Send canonical citation guidance
    Q->>T: Retrieve document
    T-->>Q: Return complete citation
    Q-->>V: Copy and check citation in reply
    V->>V: Validate issued source and location
```

## State

Not drawn: the rule has no durable state.
