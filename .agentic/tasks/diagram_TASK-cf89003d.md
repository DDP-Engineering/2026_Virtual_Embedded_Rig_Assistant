# TASK-cf89003d diagrams

Illustrates `## Design` in `TASK-cf89003d.md`. The Design text is authoritative.

## Structure

New modules are openCapabilities and terminalCapabilities. The dispatcher, protocol, owner and service change.

```mermaid
flowchart LR
   classDef added fill:#e1f5ee,stroke:#0f6e56
   classDef changed fill:#faeeda,stroke:#854f0b
   classDef removed stroke-dasharray:4 3
   cli["terminalControl"]:::changed ==> picker["openCapabilities"]:::added
   picker ==> schema["terminalCallSchema"]:::changed
   schema --> owner["BoundSession"]:::changed
   owner ==> host["terminalCapabilities"]:::added
   host ==> service["WorkbenchService"]:::changed
```

## Sequence

```mermaid
sequenceDiagram
    participant cli as openCapabilities
    participant host as terminalCapabilities
    participant wb as WorkbenchService
    cli->>host: Request workbench catalog
    host-->>cli: Selection and metadata
    cli->>host: Change selected capability
    host->>wb: Validate and save selection
    wb-->>host: Workbench result
    host-->>cli: Updated selection or conflict
```

## State

```mermaid
stateDiagram-v2
   [*] --> Catalog
   Catalog --> Actions: Enter
   Actions --> Catalog: Escape or save
   Catalog --> [*]: Escape
```
