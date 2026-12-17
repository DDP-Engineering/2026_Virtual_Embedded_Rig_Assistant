# TASK-8647fdc4 diagrams

Illustrates the Design in TASK-8647fdc4.md.

## Structure

Changed: Markdown. Added: Chat file action and its typed request. Reused: PathGuard, native dialog and desktop shell.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed fill:#ffe4e4,stroke:#9c3333
    Markdown["Markdown"]:::changed ==> IPC["session.localFile.open"]:::added
    IPC ==> Main["Chat file action"]:::added
    Main ==> Guard["PathGuard"]
    Main ==> Confirm["Native confirmation"]
    Main ==> Desktop["Desktop shell"]
```

## Sequence

```mermaid
sequenceDiagram
    participant User
    participant Chat
    participant Main
    participant Shell
    User->>Chat: Select Open in browser
    Chat->>Main: Open path in owning session
    Main->>Main: Resolve and check active grants
    Main->>User: Show canonical report path
    User->>Main: Confirm
    Main->>Main: Revalidate grants and file identity
    Main->>Shell: Open the scoped HTML file
```

## State

```mermaid
stateDiagram-v2
    [*] --> Ready
    Ready --> Confirming: scoped HTML selected
    Confirming --> Ready: cancel
    Confirming --> Rechecking: accept
    Rechecking --> Ready: opened or refused
```
