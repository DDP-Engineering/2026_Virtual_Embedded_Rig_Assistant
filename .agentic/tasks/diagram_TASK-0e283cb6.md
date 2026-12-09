# TASK-0e283cb6 diagrams

## Structure

```mermaid
flowchart LR
    Completion["Session completion"] --> Normalize["Heading citation correction"]
    Tools["Issued tool references"] --> Normalize
    Normalize --> Validate["Current citation validation"]
    Validate --> Reply["Completed reply and citation metadata"]
```

## Sequence

```mermaid
sequenceDiagram
    participant M as Model
    participant S as SessionService
    participant V as Citation validator
    M->>S: Finish reply
    S->>S: Correct repeated basename using issued refs
    S->>V: Validate completed reply
    V-->>S: Return valid and invalid citations
    S->>S: Persist and publish completed reply
```

## State

Not drawn: the correction has no state of its own.
