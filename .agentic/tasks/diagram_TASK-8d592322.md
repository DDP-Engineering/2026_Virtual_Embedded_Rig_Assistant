# TASK-8d592322 diagrams

## Structure

Changed: the canonical rule. Added: paired grounding command and case scoring.
Reused: the CLI, model proxy and report.

```mermaid
flowchart LR
    Prompt["Canonical rule"] --> CLI["VERA CLI"]
    CLI --> Proxy["Evaluator model proxy"]
    Score["Grounding cases and scoring"] --> Proxy
    Proxy --> Report["Paired report"]
```

## Sequence

```mermaid
sequenceDiagram
    participant C as CLI
    participant P as Evaluator proxy
    participant Q as Qwen endpoint
    C->>P: Submit current native prompt
    P->>P: Restore prior rule for reference only
    P->>Q: Forward request at 64K/16K
    Q-->>C: Return answer and citations through proxy
```

## State

Not drawn: the rule has no durable state.
