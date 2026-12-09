# TASK-e901a13f diagrams

The design in TASK-e901a13f.md owns these boundaries. Changed components are the
prompt builder and paired evaluator. The model and document tools are reused.

## Structure

```mermaid
flowchart LR
    Prompt["Canonical prompt builder"]:::changed --> AB["Paired grounding evaluator"]:::changed
    AB --> Model["Qwen4"]
    Model --> Docs["Document tools"]
    classDef changed fill:#faeeda,stroke:#854f0b
```

## Sequence

```mermaid
sequenceDiagram
    participant E as Evaluator
    participant V as VERA CLI
    participant Q as Qwen4
    E->>V: Same task and tools in both arms
    V->>E: Canonical request
    E->>Q: Forward request with the selected search rule
    Q-->>V: Tool calls and cited answer
    V-->>E: Events and usage
```

## State

Not drawn: the change adds no application state or lifecycle.
