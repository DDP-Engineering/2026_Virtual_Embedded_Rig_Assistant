# TASK-a89d9dfa diagrams

The design in TASK-a89d9dfa.md owns the boundaries. The prompt, evaluation harness
and CLI timing observer change. The document tools and model are reused.

## Structure

```mermaid
flowchart LR
    Prompt["Canonical prompt"]:::changed --> Evaluator["Paired evaluator"]:::changed
    Evaluator --> Qwen["Qwen4"]
    Qwen --> Documents["Document tools"]
    Evaluator --> Timing["CLI timing observer"]:::changed
    classDef changed fill:#faeeda,stroke:#854f0b
```

## Sequence

```mermaid
sequenceDiagram
    participant E as Evaluator
    participant V as VERA CLI
    participant Q as Qwen4
    E->>V: Same case in both arms
    V->>E: Canonical model request
    E->>Q: Forward selected citation rule
    Q-->>V: Tool calls and assistant answer
    V-->>E: Streamed text, citations and completion
```

## State

Not drawn: the change adds no application state or lifecycle.
