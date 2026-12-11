# TASK-b052d69e diagrams

## Structure

New provider and navigation panels and provider handler. Updated terminal control and profile transport. Existing Desktop services.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    Control:::changed ==> Panels:::added
    Panels ==> Transport:::changed
    Transport ==> Owners
    Transport ==> ProviderHandler:::added
    ProviderHandler ==> ProviderSettings
    ProviderHandler ==> ChatgptAuth
```

## Sequence

```mermaid
sequenceDiagram
    Terminal->>Host: Choose session
    Host->>Workbench: Acquire candidate lease
    Workbench-->>Host: Resolve session
    Host-->>Terminal: Bind and replay decisions
    Host->>Workbench: Release old lease
```

## State

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Setup
    Setup --> Active: Save or cancel
    Active --> Switching
    Switching --> Active: Bind or retain on failure
```
