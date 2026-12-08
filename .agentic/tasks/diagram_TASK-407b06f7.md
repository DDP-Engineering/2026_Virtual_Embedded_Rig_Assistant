# TASK-407b06f7 diagrams

## Structure

```mermaid
flowchart LR
    Prompt["Canonical conflict rule"] --> Proxy["Paired evaluator"]
    Cases["Unresolved and explicit priority cases"] --> Proxy
    Proxy --> Score["Citation and decision scores"]
```

## Sequence

```mermaid
sequenceDiagram
    participant V as VERA evaluator
    participant Q as Qwen4
    V->>Q: Send reference or current conflict clause
    Q-->>V: Return cited answer
    V->>V: Score citation coverage and decision separately
```

## State

Not drawn: the rule and evaluator scoring have no persistent product state.
