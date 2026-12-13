# TASK-24208586 diagrams

Illustrates `## Design` in `TASK-24208586.md`. The Design text is authoritative.

## Structure

Markdown changes grammar lifetime. Transcript changes batch scheduling. ReactMarkdown and rehypeHighlight are reused.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed fill:#fcebeb,stroke:#a32d2d
    T["Transcript"]:::changed --> M["Markdown"]:::changed
    M --> R["ReactMarkdown"]
    R --> H["rehypeHighlight"]
```

## Sequence

```mermaid
sequenceDiagram
    participant T as Transcript
    participant M as Markdown
    participant R as ReactMarkdown
    participant H as rehypeHighlight
    T->>T: Start one interruptible chunk
    loop Each message
        T->>M: Render independent row
        M->>R: Text and plugins
        opt First render
            R->>H: Initialize language registry
        end
        R->>H: Transform this tree and file
        R-->>M: Highlighted elements
    end
```

## State

Not drawn: no change to transcript state transitions.
