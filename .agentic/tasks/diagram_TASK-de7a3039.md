# TASK-de7a3039 diagrams

Illustrates Design in TASK-de7a3039.md. The Design text is authoritative.

## Structure

Added terminal-context and terminal-export. Changed terminal-controls, profile-terminal and compactNow. Reused statusDetails and exportSession.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    ui["terminal-controls"]:::changed ==> panel["terminal-context"]:::added
    panel ==> status["statusDetails"]
    panel ==> host["profile-terminal"]:::changed
    host ==> comp["compactNow"]:::changed
    host ==> port["terminal-export"]:::added
    port ==> archive["exportSession"]
```

## Sequence

```mermaid
sequenceDiagram
    participant UI as terminal-context
    participant Host as profile-terminal
    participant Service as SessionService
    UI->>Host: Confirm compact
    Host->>Service: compactNow on queue
    Service-->>Host: Completion promise
    Host-->>UI: Outcome and available reason
```

## State

```mermaid
stateDiagram-v2
    [*] --> Destination
    Destination --> Review
    Review --> Cancelled: Esc
    Review --> Writing: Enter
    Writing --> Saved
    Writing --> Refused
```
