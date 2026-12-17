# TASK-048daef7 diagrams

Illustrates the Design in TASK-048daef7.md.

## Structure

Launcher added; Files, central tabs and status subscription changed; Git service reused.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    GitMenu[Changes and artifacts launcher]:::added --> Tabs[Central tabs]:::changed
    Files[Files tree]:::changed --> Status[Shared Git status subscription]:::changed
    Tabs --> Status
    Status --> Service[Existing Git services]
    Tabs --> Service
```

## Sequence

```mermaid
sequenceDiagram
    actor User
    participant Menu as Git menu
    participant Tabs as Central review
    participant Git as Existing Git service
    User->>Menu: Choose branch comparison
    Menu->>Tabs: Open transient review target
    Tabs->>Git: Request local branch catalogue
    Git-->>Tabs: Pinned tips
    User->>Tabs: Compare and select a file
    Tabs->>Git: Read pinned comparison and patch
    Git-->>Tabs: Result and selected patch
```

## State

```mermaid
stateDiagram-v2
    [*] --> Review: Choose a Git action
    Review --> Parked: Show a different tab
    Parked --> Review: Return to review
    Review --> [*]: Close or retire lease
    Parked --> [*]: Close or retire lease
```
